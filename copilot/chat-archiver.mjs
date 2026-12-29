// Archives any chat, including the one asking.
//
// VS Code's `archive_chat` refuses the chat that calls it, and the session that
// chat is in. So a noggin asks for the archive itself first, and when VS Code
// refuses for that reason, it leaves a request in the database for a
// noggin in another chat. If none is running, it starts a short-lived helper
// chat, whose noggin picks the request up like any other. Whoever is left
// deletes the helper.
//
// VS Code's rule keeps an agent from archiving the conversation it's in.
// Requests come only from the user's clicks, so never offer this as a tool.
//
// Free of the Copilot SDK so it can be unit-tested directly.

import { randomUUID } from 'node:crypto';

const HELPER_TITLE = 'Noggin: archiving a chat';
const HELPER_PROMPT = 'noggin started this chat to archive another one, and will delete it in a moment. There is nothing to do. Reply with just: ok';
const HELPER_MODEL = 'gpt-5.4-nano';

const DEFAULT_TIMING = {
  /** How long running noggins get to take a request before a helper is started. */
  graceMs: 2_000,
  checkMs: 500,
  /** A noggin that hasn't finished by then is taken to be gone. */
  claimMs: 30_000,
  /** A helper that hasn't been used by then isn't going to be. */
  helperMs: 5 * 60_000,
  /** The user has moved on by then. */
  requestMs: 24 * 60 * 60_000,
};

/**
 * What archiving a main chat takes with it. Undefined when VS Code hasn't said,
 * which isn't the same as nothing.
 *
 * @param {object[]} chats  The chats VS Code lists. One can be there twice.
 * @param {string | null | undefined} hostChatId
 * @returns {{ nestedChats: number, worktree: boolean } | undefined}
 */
export function takenByArchiving(chats, hostChatId) {
  const main = chats.find((c) => c.hostChatId === hostChatId);
  if (!main?.isMain || !main.workingDirectory || !main.projectPath) return undefined;
  const nested = chats.filter((c) => c.hostSessionId === main.hostSessionId && !c.isMain && !c.isArchived);
  return { nestedChats: new Set(nested.map((c) => c.hostChatId)).size, worktree: Boolean(main.isWorktree) };
}

/**
 * @param {object} deps
 * @param {string} deps.id  This noggin's conversation id.
 * @param {() => import('../settings/src/state-db.ts').ArchiveRequestStore} deps.getStore
 * @param {Pick<ReturnType<typeof import('./vscode-bridge/bridge.mjs').createVsCodeBridge>, 'archiveChat' | 'deleteSession' | 'startChat'>} deps.vscode
 * @param {(target: { chat: string, collaboratorId?: string, nogginUri?: string }) => Promise<void>} [deps.onArchived]
 *   Runs in the noggin that did it.
 * @param {(message: string) => void} [deps.log]
 * @param {Partial<typeof DEFAULT_TIMING>} [deps.timing]
 */
export function createChatArchiver({ id, getStore, vscode, onArchived = async () => {}, log = () => {}, timing }) {
  const { graceMs, checkMs, claimMs, helperMs, requestMs } = { ...DEFAULT_TIMING, ...timing };
  let working = false;
  let changed = false;
  let recheckTimer;
  let subscription;

  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms).unref?.(); });
  const isClaimed = (request) => Boolean(request.claim) && Date.now() - request.claim.at < claimMs;
  const isCurrent = (request) => Date.now() - request.requestedAt < requestMs;

  async function reportArchived({ chat, collaboratorId, nogginUri }) {
    await onArchived({ chat, collaboratorId, nogginUri }).catch((error) => {
      log(`couldn't tidy up after archiving a chat: ${error?.message ?? error}`);
    });
  }

  /** Change one request. `patch` returns its replacement, or null to remove it. */
  const update = (requestId, patch) => getStore().mutate((requests) => {
    const found = requests.find((r) => r.id === requestId);
    if (!found) return { requests, result: null };
    const next = patch(found);
    return {
      requests: requests.flatMap((r) => (r !== found ? [r] : next ? [next] : [])),
      result: next,
    };
  });

  const finished = ({ claim: _claim, ...request }) => (request.helper ? { ...request, done: true } : null);

  // ── Doing what other noggins asked for ─────────────────────────────

  /** What this noggin could do about a request right now. */
  function jobFor(request) {
    if (isClaimed(request) || !isCurrent(request)) return null;
    if (!request.done && !request.refusedBy.includes(id)) return 'archive';
    const { helper } = request;
    const isLeftover = request.done || (helper && Date.now() - helper.at > helperMs);
    return helper?.link && isLeftover && !helper.refusedBy?.includes(id) ? 'delete helper' : null;
  }

  const claimNext = () => getStore().mutate((requests) => {
    const request = requests.find(jobFor);
    if (!request) return { requests, result: null };
    return {
      requests: requests.filter(isCurrent).map((r) => (r === request ? { ...r, claim: { by: id, at: Date.now() } } : r)),
      result: { job: jobFor(request), request },
    };
  });

  async function perform({ job, request }) {
    if (job === 'archive') {
      try {
        await vscode.archiveChat(request.chat);
      } catch (error) {
        log(`couldn't archive a chat for another one: ${error?.message ?? error}`);
        await update(request.id, ({ claim: _claim, ...r }) => ({ ...r, refusedBy: [...r.refusedBy, id] }));
        return;
      }
      // Before the request is over, because then a helper gets deleted, and its noggin with it.
      await reportArchived(request);
      await update(request.id, finished);
      return;
    }
    try {
      await vscode.deleteSession(request.helper.link);
    } catch (error) {
      if (error?.code !== 'own-chat') log(`couldn't delete a helper chat: ${error?.message ?? error}`);
      await update(request.id, ({ claim: _claim, ...r }) => ({
        ...r, helper: { ...r.helper, refusedBy: [...(r.helper?.refusedBy ?? []), id] },
      }));
      return;
    }
    await update(request.id, ({ claim: _claim, helper: _helper, ...r }) => (r.done ? null : r));
  }

  async function work() {
    changed = true;
    if (working) return;
    working = true;
    try {
      while (changed) {
        changed = false;
        // Most changes are nothing to do with this noggin, so look before changing anything.
        while (getStore().list().some(jobFor)) {
          const next = await claimNext();
          if (!next) break;
          await perform(next);
        }
      }
    } catch (error) {
      log(`couldn't handle archive requests: ${error?.message ?? error}`);
    } finally {
      working = false;
    }
    // Come back for anything whose noggin might not finish, and for leftover helpers.
    clearTimeout(recheckTimer);
    if (getStore().list().some(isCurrent)) {
      recheckTimer = setTimeout(() => { void work(); }, claimMs);
      recheckTimer.unref?.();
    }
  }

  // ── Asking ─────────────────────────────────────────────────────────

  async function startHelper(requestId) {
    // Marked first, so asking twice can't start two.
    const at = Date.now();
    let isMine = false;
    await update(requestId, (r) => {
      isMine = !r.done && !r.helper;
      return isMine ? { ...r, helper: { at } } : r;
    });
    if (!isMine) return;
    const create = (model) => vscode.startChat({ title: HELPER_TITLE, prompt: HELPER_PROMPT, model });
    try {
      const { openLink: link } = await create(HELPER_MODEL).catch(() => create());
      if (!link) throw new Error('VS Code returned no link to it');
      await update(requestId, (r) => ({ ...r, helper: { ...r.helper, link } }));
    } catch (error) {
      log(`couldn't start a helper chat, so archiving waits for another chat: ${error?.message ?? error}`);
      await update(requestId, ({ helper: _helper, ...r }) => (r.done ? null : r));
    }
  }

  async function seeThrough(requestId) {
    try {
      for (;;) {
        await wait(checkMs);
        const request = getStore().list().find((r) => r.id === requestId);
        if (!request || request.done || request.helper) return;
        if (Date.now() - request.requestedAt >= graceMs && !isClaimed(request)) {
          await startHelper(requestId);
          return;
        }
      }
    } catch (error) {
      log(`couldn't see an archive request through: ${error?.message ?? error}`);
    }
  }

  /**
   * Archive a chat the user asked to. `pending` means another noggin will.
   *
   * @param {{ chat: string, collaboratorId?: string, nogginUri?: string }} target
   * @param {{ signal?: AbortSignal }} [options]  Canceling it rejects.
   * @returns {Promise<{ archived: true } | { archived: false, pending: true } | { archived: false, reason: string }>}
   */
  async function archive({ chat, collaboratorId, nogginUri }, { signal } = {}) {
    try {
      await vscode.archiveChat(chat, { signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      if (error?.code !== 'own-chat') return { archived: false, reason: String(error?.message ?? error) };
      const requestId = await getStore().mutate((requests) => {
        const existing = requests.find((r) => r.chat === chat && !r.done);
        if (existing) return { requests, result: existing.id };
        const request = {
          id: randomUUID(),
          chat,
          ...(collaboratorId ? { collaboratorId } : {}),
          ...(nogginUri ? { nogginUri } : {}),
          requestedAt: Date.now(),
          requestedBy: id,
          refusedBy: [id],
        };
        return { requests: [...requests, request], result: request.id };
      });
      void seeThrough(requestId);
      return { archived: false, pending: true };
    }
    await reportArchived({ chat, collaboratorId, nogginUri });
    return { archived: true };
  }

  /** Drop requests the user has gone back on, by using the chat again. */
  async function cancel(isFor) {
    const concerns = (r) => !r.done && isFor(r);
    if (!getStore().list().some(concerns)) return;
    await getStore().mutate((requests) => ({
      requests: requests.flatMap((r) => (concerns(r) ? [finished(r)].filter(Boolean) : [r])),
    }));
  }

  return {
    archive,
    cancel,
    /** Start doing what other noggins ask for. */
    start() {
      subscription ??= getStore().onDidChange(() => { void work(); });
      void work();
      // Asked for before this chat's extension was reloaded.
      for (const r of getStore().list()) if (r.requestedBy === id && isCurrent(r)) void seeThrough(r.id);
    },
    stop() {
      clearTimeout(recheckTimer);
      subscription?.dispose();
      subscription = undefined;
    },
  };
}
