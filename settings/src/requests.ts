// Requests tied to an item, shown as `'running'` cards.
//
// A request is one thing a chat was asked to do. Its card goes up when the
// request is sent, is claimed by the chat that receives it, and is settled when
// that chat has nothing left in progress. A request sent from the noggin always
// ends in something the user can see: if the chat didn't post a result, settling
// says so, on the notification the chat already has there or in one of its own.
// That stays up until the chat takes on something new there, and work the chat
// then declares is owed an ending too.
//
// A chat can have several requests in progress. What it says and posts belongs to
// the one it's on, which only its own process knows (copilot/request-tracker.mjs).
//
// Each step is one locked read-modify-write, so the chat itself and a canvas
// watching it from another process can both settle the same request safely.

import {
  isSameNotificationScope,
  replaceNotifications,
  type NogginNotification,
  type NogginRunState,
  type NotificationStore,
} from './notifications.ts';

type Store = Pick<NotificationStore, 'mutate'>;

/** The collaborator id of a card whose chat doesn't exist yet: `agent:<harness>/pending-<launch>`. */
export const isPendingCollaborator = (collaboratorId: string) => /^agent:[^/]+\/pending-/.test(collaboratorId);

/** Markers are unique and all the same length, so one is never part of another. */
export const REQUEST_MARKER_PREFIX = 'nr-';

/** @public How a request's work ended. `'stopped'`: by the user. */
export type RequestOutcome = 'ended' | 'failed' | 'stopped';

const FINISHED = 'Finished without posting a result';
const SEEMS_STOPPED = 'Seems to have stopped without posting a result';
const NEVER_STARTED = 'No sign this chat has started';
const FAILED = 'Failed';

/** The chat behind a card. */
export interface RequestChat {
  /** The chat doesn't know its own Host Chat yet, so `collaboratorId` will change. */
  readonly provisional?: boolean;
  readonly conversationId?: string;
  readonly collaboratorId: string;
  readonly collaboratorName?: string;
  readonly sessionLink?: string;
  readonly isNestedSession?: boolean;
}

const isRunning = (n: NogginNotification) => n.kind === 'running';
/** `message` is the one this running card is about. */
export const isFor = (n: NogginNotification, message: string) => {
  const request = n.run?.request;
  return Boolean(request) && (message === request
    || (request!.startsWith(REQUEST_MARKER_PREFIX) && message.includes(request!)));
};
/** Running cards for what `chat` is working on now, not for requests it hasn't picked up yet. */
export const isWorkOf = (n: NogginNotification, chat: Pick<RequestChat, 'collaboratorId' | 'conversationId'>) => isWorking(n) && (
  n.collaboratorId === chat.collaboratorId
  || (chat.conversationId !== undefined && n.run?.conversationId === chat.conversationId)
);
const isAnswered = (n: NogginNotification, by: NogginNotification) => (
  !isRunning(n) && n.id === by.run?.answers?.id && n.updatedAt === by.run.answers.updatedAt
);
const isWorking = (n: NogginNotification) => isRunning(n) && n.run?.phase !== 'starting';
const runOf = (n: NogginNotification): NogginRunState => n.run ?? { origin: 'item' };
/** `message` is the one whose ending this notification tells the user about. */
export const isEndingOf = (n: NogginNotification, message: string) => Boolean(n.ended) && isFor({ ...n, run: n.ended!.run }, message);
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

const identityOf = ({ provisional: _provisional, conversationId: _conversationId, ...identity }: RequestChat) => identity;

function withRun(n: NogginNotification, patch: Partial<NogginRunState>, seq: number): NogginNotification {
  const run = Object.fromEntries(
    Object.entries({ ...runOf(n), ...patch }).filter(([, v]) => v !== undefined && v !== false),
  ) as unknown as NogginRunState;
  return { ...n, run, seq, updatedAt: new Date().toISOString() };
}

/** Without what they say about an earlier request in `scope`, now that the chat is on something new there. */
function withoutEndings(
  notifications: readonly NogginNotification[],
  scope: Pick<NogginNotification, 'nogginUri' | 'itemKey' | 'collaboratorId'>,
  seq: number,
): NogginNotification[] {
  return notifications.flatMap((n) => {
    if (!n.ended || !isSameNotificationScope(n, scope)) return [n];
    const { ended: _ended, automatic, ...rest } = n;
    return automatic ? [] : [{ ...rest, seq }];
  });
}

/** Change one running card's state. Does nothing if it has already been settled. */
export function updateRun(
  store: Store,
  id: string,
  patch: Partial<NogginRunState>,
): Promise<NogginNotification | null> {
  return store.mutate((doc) => {
    const found = doc.notifications.find((n) => n.id === id && isRunning(n));
    if (!found) return { doc, result: null };
    const next = withRun(found, patch, doc.seq + 1);
    return {
      doc: replaceNotifications(doc, doc.notifications.map((n) => (n === found ? next : n)), doc.seq + 1),
      result: next,
    };
  });
}

/** The chat has the answer to a notification, so that's dealt with, unless it has changed since. */
export function resolveAnswered(store: Store, answered: { readonly id: string; readonly updatedAt: string }): Promise<void> {
  return store.mutate((doc) => {
    const kept = doc.notifications.filter((n) => isRunning(n) || n.id !== answered.id || n.updatedAt !== answered.updatedAt);
    return {
      doc: kept.length === doc.notifications.length ? doc : replaceNotifications(doc, kept, doc.seq + 1),
      result: undefined,
    };
  });
}

/**
 * Take a card down without ending it in a notification: its request couldn't be
 * delivered. Leaves one its chat has already picked up, whatever the sender was
 * told, and returns false.
 */
export function withdrawRequest(store: Store, id: string): Promise<boolean> {
  return store.mutate((doc) => {
    const found = doc.notifications.find((n) => n.id === id && isRunning(n));
    if (!found || isWorking(found)) return { doc, result: false };
    return { doc: replaceNotifications(doc, doc.notifications.filter((n) => n !== found), doc.seq + 1), result: true };
  });
}

/** Hide a chat's running cards on one item (or on the noggin): the UI shows them as one. */
export function hideRunning(store: Store, id: string): Promise<void> {
  return store.mutate((doc) => {
    const seq = doc.seq + 1;
    const found = doc.notifications.find((n) => n.id === id && isRunning(n));
    if (!found) return { doc, result: undefined };
    return {
      doc: replaceNotifications(doc, doc.notifications.map((n) => (
        isRunning(n) && !n.run?.hidden && isSameNotificationScope(n, found) ? { ...n, run: { ...runOf(n), hidden: true }, seq } : n
      )), seq),
      result: undefined,
    };
  });
}

/** The chat posted a result on one of these cards' own items. */
export function markPosted(store: Store, ids: readonly string[]): Promise<void> {
  return store.mutate((doc) => {
    const seq = doc.seq + 1;
    let changed = false;
    const next = doc.notifications.map((n) => {
      if (!ids.includes(n.id) || !isRunning(n) || n.run?.posted) return n;
      changed = true;
      return { ...n, run: { ...runOf(n), posted: true }, seq };
    });
    return { doc: changed ? replaceNotifications(doc, next, seq) : doc, result: undefined };
  });
}

/**
 * Which chat running cards belong to, once that's known: the card with this
 * `id`, or every card its conversation has claimed.
 */
export function identifyRequests(
  store: Store,
  chat: Partial<RequestChat> & Pick<NogginNotification, 'startedForSkill'>,
  id?: string,
): Promise<void> {
  return store.mutate((doc) => {
    const known = Object.fromEntries(Object.entries(chat).filter(([k, v]) => v !== undefined && k !== 'provisional' && k !== 'conversationId'));
    const seq = doc.seq + 1;
    let changed = false;
    const next = doc.notifications.map((n) => {
      const isTheirs = id ? n.id === id : chat.conversationId !== undefined && n.run?.conversationId === chat.conversationId;
      if (!isRunning(n) || !isTheirs || Object.entries(known).every(([k, v]) => n[k as keyof NogginNotification] === v)) return n;
      changed = true;
      return { ...n, ...known, seq };
    });
    return { doc: changed ? replaceNotifications(doc, next, seq) : doc, result: undefined };
  });
}

/**
 * A chat received `message`: if a waiting card's request is in it, the chat is
 * now working on it. A chat that doesn't know its own identity yet leaves the
 * card's as it is, and fills it in later (`identifyRequests`). One whose
 * extension restarted gets back the card it already had.
 *
 * Someone may have given up on the request by now. With `isNew`, the chat only
 * just got the message, so the card comes back.
 */
export function claimRequest(
  store: Store,
  { message, chat, isNew = false }: { readonly message: string; readonly chat: RequestChat; readonly isNew?: boolean },
): Promise<NogginNotification | null> {
  return store.mutate((doc) => {
    const seq = doc.seq + 1;
    // Two chats can be sent the same words.
    const isAnothers = (n: NogginNotification) => !chat.provisional && n.collaboratorId !== chat.collaboratorId
      && !isPendingCollaborator(n.collaboratorId)
      && Boolean(n.sessionLink) && Boolean(chat.sessionLink) && n.sessionLink !== chat.sessionLink;
    const candidates = doc.notifications.filter((n) => !isAnothers(n));
    const matches = candidates.filter((n) => isRunning(n) && isFor(n, message));
    const waiting = matches.find((n) => n.run?.phase === 'starting');
    const gaveUp = !waiting && matches.length === 0 && isNew ? candidates.find((n) => isEndingOf(n, message)) : undefined;
    const found = waiting ?? (gaveUp && endedCard(gaveUp));
    if (!found) return { doc, result: matches.at(-1) ?? null };
    const identified = isPendingCollaborator(found.collaboratorId) && !chat.provisional
      ? { ...found, ...identityOf(chat) }
      : found;
    const next = withRun(identified, {
      phase: undefined, delivered: true, conversationId: chat.conversationId, pickedUpAt: new Date().toISOString(),
    }, seq);
    const kept = doc.notifications.filter((n) => n !== waiting && !isAnswered(n, found));
    return {
      doc: replaceNotifications(doc, [...withoutEndings(withoutEndings(kept, found, seq), next, seq), next], seq),
      result: next,
    };
  });
}

/** The running card of the request whose ending `n` tells the user about. */
function endedCard(n: NogginNotification): NogginNotification {
  const { id, startedAt, status, run } = n.ended!;
  const { nogginUri, itemKey, collaboratorId, collaboratorName, sessionLink, isNestedSession, skillName, startedForSkill } = n;
  return {
    id,
    seq: n.seq,
    kind: 'running',
    nogginUri,
    ...(itemKey ? { itemKey } : {}),
    collaboratorId,
    ...(collaboratorName ? { collaboratorName } : {}),
    ...(sessionLink ? { sessionLink } : {}),
    ...(isNestedSession !== undefined ? { isNestedSession } : {}),
    ...(skillName ? { skillName } : {}),
    ...(startedForSkill ? { startedForSkill } : {}),
    summary: status ?? '',
    run,
    allowReply: false,
    createdAt: startedAt,
    updatedAt: n.updatedAt,
  };
}

/**
 * The agent says it's working on an item, or on the noggin as a whole without
 * an `itemKey`. Updates the card if its request is already tied to that;
 * otherwise ties the request to it, moving the card from anything the agent
 * named before.
 */
export function declareRunning(
  store: Store,
  { nogginUri, itemKey, chat, summary, skillName, otherIds = [] }: {
    readonly nogginUri: string;
    readonly itemKey?: string;
    readonly chat: RequestChat;
    readonly summary?: string;
    readonly skillName?: string;
    /** Cards for the chat's other requests, which this isn't about. */
    readonly otherIds?: readonly string[];
  },
): Promise<NogginNotification> {
  return store.mutate((doc) => {
    const seq = doc.seq + 1;
    const now = new Date().toISOString();
    const said = {
      ...(summary && oneLine(summary) ? { summary: oneLine(summary) } : {}),
      ...(skillName && oneLine(skillName) ? { skillName: oneLine(skillName) } : {}),
    };
    const scope = { nogginUri, itemKey, collaboratorId: chat.collaboratorId };
    const others = withoutEndings(doc.notifications, scope, seq);
    // The user was told the last work here ended without a result, so they're owed one now.
    const isOwed = doc.notifications.some((n) => n.ended && isSameNotificationScope(n, scope));
    const statusAt = said.summary !== undefined ? { statusAt: now } : {};
    const current = doc.notifications.filter((n) => isWorking(n) && isSameNotificationScope(n, scope) && !otherIds.includes(n.id)).at(-1);
    if (current) {
      const isOtherSkill = said.skillName !== undefined && said.skillName !== current.skillName;
      const next: NogginNotification = {
        ...current,
        ...said,
        ...(isOtherSkill ? { startedForSkill: false } : {}),
        run: { ...runOf(current), ...(isOwed ? { origin: 'item' } : {}), ...statusAt },
        seq,
        updatedAt: now,
      };
      return { doc: replaceNotifications(doc, others.map((n) => (n === current ? next : n)), seq), result: next };
    }
    const card: NogginNotification = {
      id: `ntf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      seq,
      kind: 'running',
      nogginUri,
      ...(itemKey ? { itemKey } : {}),
      ...identityOf(chat),
      summary: '',
      ...said,
      run: { origin: isOwed ? 'item' : 'agent', ...statusAt },
      allowReply: false,
      createdAt: now,
      updatedAt: now,
    };
    const kept = others.filter((n) => !(
      isRunning(n) && n.collaboratorId === chat.collaboratorId && runOf(n).origin === 'agent' && !otherIds.includes(n.id)
    ));
    return { doc: replaceNotifications(doc, [...kept, card], seq), result: card };
  });
}

/** The chat is waiting for the user to answer something in it, or no longer is. */
export function setBlocked(store: Store, collaboratorId: string, blocked: boolean): Promise<void> {
  return store.mutate((doc) => {
    const seq = doc.seq + 1;
    let changed = false;
    const next = doc.notifications.map((n) => {
      if (!isWorking(n) || n.collaboratorId !== collaboratorId || (n.run?.phase === 'blocked') === blocked) return n;
      changed = true;
      return withRun(n, { phase: blocked ? 'blocked' : undefined }, seq);
    });
    return { doc: changed ? replaceNotifications(doc, next, seq) : doc, result: undefined };
  });
}

/**
 * Work has ended: take down the cards for everything a chat was working on
 * (requests it hasn't picked up yet stay), plus any `ids` and `entries`. For
 * each request sent from the noggin that produced no result, say so, unless the
 * user stopped it or the chat has posted there since it picked it up. If something older from the
 * chat is still waiting there, that's where it's said.
 */
export function settleRequests(
  store: Store,
  { chat, ids = [], entries = [], outcome, isInferred = false, body }: {
    readonly chat?: Pick<RequestChat, 'collaboratorId' | 'conversationId'> | null;
    readonly ids?: readonly string[];
    /** Only if it hasn't changed since the caller looked. */
    readonly entries?: readonly { readonly id: string; readonly seq: number }[];
    readonly outcome: RequestOutcome;
    /** The chat looks idle, but didn't say itself that its work ended. */
    readonly isInferred?: boolean;
    /** What the chat last said, or the error. */
    readonly body?: string;
  },
): Promise<{ settledIds: string[] }> {
  return store.mutate((doc) => {
    const settled = doc.notifications.filter((n) => isRunning(n) && (
      ids.includes(n.id) || entries.some((e) => e.id === n.id && e.seq === n.seq) || (chat && isWorkOf(n, chat))
    ));
    if (settled.length === 0) return { doc, result: { settledIds: [] } };

    let seq = doc.seq + 1;
    // A reply that never got through hasn't answered anything.
    const answers = settled.filter((card) => card.run?.delivered);
    const next = doc.notifications.filter((n) => !settled.includes(n) && !answers.some((card) => isAnswered(n, card)));
    for (const card of outcome === 'stopped' ? [] : settled) {
      const { origin, posted } = runOf(card);
      if (origin !== 'item' || posted) continue;
      const here = next.filter((n) => !isRunning(n) && isSameNotificationScope(n, card));
      const since = card.run?.pickedUpAt ?? card.createdAt;
      if (here.some((n) => !n.automatic && n.updatedAt >= since)) continue;
      const { kind: _kind, run, summary: status, ...rest } = card;
      const now = new Date().toISOString();
      const summary = outcome === 'failed' ? FAILED
        : !isWorking(card) ? NEVER_STARTED
        : isInferred ? SEEMS_STOPPED : FINISHED;
      const said = { summary, ...(body?.trim() ? { body: body.trim() } : {}) };
      const ended = { id: card.id, startedAt: card.createdAt, ...(status ? { status } : {}), run: run ?? runOf(card), endedAt: now, ...said };
      seq += 1;
      const older = here.at(-1);
      if (older && !older.automatic) {
        next[next.indexOf(older)] = { ...older, ended, seq };
        continue;
      }
      next.splice(0, next.length, ...next.filter((n) => n !== older), {
        ...rest,
        id: `${card.id}-end`,
        seq,
        ...said,
        ended,
        automatic: true,
        allowReply: true,
        createdAt: now,
        updatedAt: now,
      });
    }
    return { doc: replaceNotifications(doc, next, seq), result: { settledIds: settled.map((n) => n.id) } };
  });
}
