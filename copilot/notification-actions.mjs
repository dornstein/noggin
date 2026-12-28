// What the buttons on a notification card do: reply, close the item, archive
// the chat, dismiss.
//
// Free of the Copilot SDK so it can be unit-tested directly.

import { verbs } from '../engine/noggin-api.mjs';
import { cleanNotificationAnswer } from '../settings/src/notifications.ts';
import { giveAnswer } from '../settings/src/questions.ts';
import { hideRunning, resolveAnswered, updateRun, withdrawRequest } from '../settings/src/requests.ts';
import { answerMessageText, cardReplyMessage, replyCardSummary } from './card-messages.mjs';

const MAX_RECENT_NOTIFICATIONS = 32;

function isNestedChatLink(link) {
  return typeof link === 'string' && /[?&]chat=[^&#]+/i.test(link);
}

function assertToolSuccess(result, fallbackMessage) {
  if (typeof result !== 'string' && result?.resultType && result.resultType !== 'success') {
    throw new Error(String(result.error || result.textResultForLlm || fallbackMessage));
  }
}

/**
 * @param {object} deps
 * @param {() => import('../settings/src/notifications.ts').NotificationStore} deps.getStore
 * @param {() => Promise<object>} deps.getSession  The SDK session: `send`, and `rpc.tools.execute` for the Host's tools.
 * @param {() => { collaboratorId?: string | null, sessionLink?: string }} deps.getSelf  This chat.
 * @param {(uri: string) => Promise<import('../engine/noggin-api.mjs').Noggin>} deps.openNoggin
 * @param {(collaboratorId: string) => string | null} [deps.findChatLink]
 * @param {(chatLink: string) => boolean} [deps.isReplyRefused]  TEMPORARY (vscode#351856): see refused-replies.mjs.
 * @param {Set<string>} [deps.sending]  Holds a reply's card id while the reply is being delivered.
 * @param {() => void} [deps.onRunning]  A card went up for a reply.
 * @param {ReturnType<typeof import('./chat-archiver.mjs').createChatArchiver>['archive']} deps.archiveChat
 */
export function createNotificationActions({
  getStore,
  getSession,
  getSelf,
  openNoggin,
  archiveChat,
  findChatLink = () => null,
  isReplyRefused = () => false,
  sending = new Set(),
  onRunning = () => {},
}) {
  // Cards that have just gone, for an action the user had already started on one.
  const recent = new Map();

  function remember(notifications) {
    for (const n of notifications) {
      if (!n?.id) continue;
      recent.delete(n.id);
      recent.set(n.id, n);
      while (recent.size > MAX_RECENT_NOTIFICATIONS) recent.delete(recent.keys().next().value);
    }
  }

  async function act({ id, seq, action, replyText, answer: rawAnswer, answering, allowRecentlyDismissed = false }) {
    const store = getStore();
    let notification = store.get(id);
    if (notification) {
      remember([notification]);
    } else if (action === 'reply' || (allowRecentlyDismissed && action === 'archive_session')) {
      notification = recent.get(id) ?? null;
    }
    if (!notification) {
      const err = new Error(`Unknown notification '${id}'`);
      err.status = 404;
      throw err;
    }

    const expectedSeq = typeof seq === 'number' && Number.isInteger(seq) && seq >= 0 ? seq : notification.seq;

    if (action === 'dismiss' && notification.kind === 'running') {
      await hideRunning(store, id);
      return { ok: true, id, action, dismissed: true };
    }
    if (action === 'dismiss') {
      await store.dismiss({ id, expectedSeq });
      return { ok: true, id, action, dismissed: true };
    }

    const answer = cleanNotificationAnswer({ ...rawAnswer, ...(typeof replyText === 'string' ? { text: replyText } : {}) });
    if (action === 'reply' && answer && await giveAnswer(store, id, answer)) {
      return { ok: true, id, action, dismissed: true };
    }
    /** After one of the other actions: a call waiting on this hears which. */
    const takeDown = async () => {
      if (store.get(id)?.wait) {
        if (!await giveAnswer(store, id, { action })) await store.dismiss({ id });
      } else {
        await store.dismiss({ id, expectedSeq });
      }
    };

    const s = await getSession();
    const self = getSelf();
    const targetLink = notification.sessionLink ?? findChatLink(notification.collaboratorId);
    const isSelfSession = Boolean(
      (self.collaboratorId && notification.collaboratorId === self.collaboratorId)
      || (targetLink && self.sessionLink && targetLink === self.sessionLink),
    );

    if (action === 'reply') {
      const text = answer ? answerMessageText(answer) : '';
      if (!text) {
        const err = new Error('replyText or answer is required for reply action');
        err.status = 400;
        throw err;
      }
      const canReachPeer = targetLink && typeof s?.rpc?.tools?.execute === 'function';
      if (!isSelfSession && !canReachPeer) {
        const err = new Error('Could not reach the originating session to deliver this reply.');
        err.status = 409;
        throw err;
      }
      // TEMPORARY (vscode#351856): see refused-replies.mjs. The card says this already,
      // unless the other chat was tied to an account just now.
      if (!isSelfSession && isReplyRefused(targetLink)) {
        const err = new Error('A bug in VS Code keeps this answer from getting there. Answer in the chat that asked.');
        err.status = 409;
        err.code = 'reply-refused';
        throw err;
      }
      // The question the user saw, which a newer one may have replaced since.
      const summary = typeof answering === 'string' && answering.trim() ? answering.trim() : notification.summary;
      const answers = notification.summary === summary ? { id, updatedAt: notification.updatedAt } : undefined;
      const message = cardReplyMessage({ summary, itemKey: notification.itemKey, text });
      const running = await store.post({
        kind: 'running',
        nogginUri: notification.nogginUri,
        ...(notification.itemKey ? { itemKey: notification.itemKey } : {}),
        collaboratorId: notification.collaboratorId,
        ...(notification.collaboratorName ? { collaboratorName: notification.collaboratorName } : {}),
        ...(targetLink ? { sessionLink: targetLink } : {}),
        ...(typeof notification.isNestedSession === 'boolean' ? { isNestedSession: notification.isNestedSession } : {}),
        ...(notification.skillName ? { skillName: notification.skillName } : {}),
        ...(notification.startedForSkill ? { startedForSkill: true } : {}),
        summary: replyCardSummary(text),
        run: { origin: 'item', phase: 'starting', request: message, ...(answers ? { answers } : {}) },
      });
      onRunning();
      sending.add(running.id);
      try {
        if (isSelfSession) {
          await s.send({ prompt: message, displayPrompt: message });
        } else {
          const res = await s.rpc.tools.execute({
            name: 'send_message',
            arguments: { session: targetLink, message, delivery: 'queue' },
          });
          assertToolSuccess(res, 'Could not deliver reply to the originating session.');
        }
      } catch (error) {
        // The connection can break after the message got through.
        if (await withdrawRequest(store, running.id).catch(() => true)) throw error;
      } finally {
        sending.delete(running.id);
      }
      await updateRun(store, running.id, { delivered: true }).catch(() => {});
      if (answers) await resolveAnswered(store, answers);
      return { ok: true, id, action, dismissed: true };
    }

    const closeTargetItem = async () => {
      if (!notification.itemKey) return false;
      const noggin = await openNoggin(notification.nogginUri);
      if (!noggin || noggin.readOnly) {
        const err = new Error('This noggin is read-only and cannot be modified.');
        err.status = 400;
        throw err;
      }
      try {
        await verbs.done(noggin, { key: notification.itemKey, by: 'user' });
      } catch (error) {
        if (error?.code === 'open-descendants' || error?.code === 'open-prerequisites') {
          const err = new Error(error.message || 'Item has open subitems or prerequisites.');
          err.status = 409;
          err.code = error.code;
          throw err;
        }
        throw error;
      }
      return true;
    };

    const archiveTarget = async () => {
      // A link without a chat id means the whole session, so it has to match what the card says it's from.
      if (!targetLink || notification.isNestedSession !== isNestedChatLink(targetLink)) {
        return { archived: false, reason: "noggin doesn't know which chat this came from." };
      }
      return archiveChat({
        chat: targetLink,
        collaboratorId: notification.collaboratorId,
        nogginUri: notification.nogginUri,
      });
    };

    const postArchiveRetryCard = async (reason) => {
      // The chat may have asked something new meanwhile. The warning says enough then.
      const latest = store.get(id);
      if (latest && latest.updatedAt !== notification.updatedAt) return null;
      return store.post({
        nogginUri: notification.nogginUri,
        ...(notification.itemKey ? { itemKey: notification.itemKey } : {}),
        collaboratorId: notification.collaboratorId,
        ...(notification.collaboratorName ? { collaboratorName: notification.collaboratorName } : {}),
        ...(targetLink ? { sessionLink: targetLink } : {}),
        ...(typeof notification.isNestedSession === 'boolean' ? { isNestedSession: notification.isNestedSession } : {}),
        summary: `Item closed — archive ${notification.isNestedSession ? 'chat' : 'session'}`,
        body: reason,
        choices: [{ id: 'retry-archive', action: 'archive_session', primary: true }],
        allowReply: false,
      });
    };

    if (action === 'close_item') {
      if (!notification.itemKey) {
        const err = new Error('This notification is not linked to a noggin item.');
        err.status = 400;
        throw err;
      }
      await closeTargetItem();
      await takeDown();
      return { ok: true, id, action, dismissed: true };
    }

    if (action === 'archive_session') {
      const outcome = await archiveTarget();
      if (!outcome.archived && !outcome.pending) {
        const reason = outcome.reason || 'Could not archive the originating session.';
        if (allowRecentlyDismissed) {
          const retryNotification = await postArchiveRetryCard(reason);
          return {
            ok: true,
            id: retryNotification?.id ?? id,
            action,
            dismissed: false,
            ...(retryNotification ? { notification: retryNotification } : {}),
            warning: `Item closed. ${reason}`,
          };
        }
        const err = new Error(reason);
        err.status = 409;
        throw err;
      }
      await takeDown();
      return { ok: true, id, action, dismissed: true };
    }

    if (action === 'close_and_archive') {
      await closeTargetItem();
      const outcome = await archiveTarget();
      if (outcome.archived || outcome.pending) {
        await takeDown();
        return { ok: true, id, action, dismissed: true };
      }
      const reason = outcome.reason || 'Could not archive the originating session.';
      const retryNotification = await postArchiveRetryCard(reason);
      return {
        ok: true,
        id: retryNotification?.id ?? id,
        action,
        dismissed: false,
        ...(retryNotification ? { notification: retryNotification } : {}),
        warning: `Item closed. ${reason}`,
      };
    }

    const err = new Error(`Unknown notification action '${action}'`);
    err.status = 400;
    throw err;
  }

  return { act, remember };
}
