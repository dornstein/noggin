// Requests tied to an item, shown as `'running'` cards.
//
// A request is one thing a chat was asked to do. Its card goes up when the
// request is sent, is claimed by the chat that receives it, and is settled when
// that chat has nothing left in progress. A request sent from the noggin always
// ends in a notification: if the chat didn't post one, settling posts it.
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

/** Collaborator ids for cards whose chat doesn't exist yet start with this. */
export const PENDING_COLLABORATOR_PREFIX = 'agent:copilot/pending-';

/** Markers are unique and all the same length, so one is never part of another. */
export const REQUEST_MARKER_PREFIX = 'nr-';

/** @public How a request's work ended. `'stopped'`: by the user. */
export type RequestOutcome = 'ended' | 'failed' | 'stopped';

const OUTCOME_SUMMARY = { ended: 'ended without an update', failed: 'failed' } as const;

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
const isAnswered = (n: NogginNotification, by: NogginNotification) => (
  !isRunning(n) && n.id === by.run?.answers?.id && n.updatedAt === by.run.answers.updatedAt
);
const isWorking = (n: NogginNotification) => isRunning(n) && n.run?.phase !== 'starting';
const runOf = (n: NogginNotification): NogginRunState => n.run ?? { origin: 'item' };
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

const identityOf = ({ provisional: _provisional, conversationId: _conversationId, ...identity }: RequestChat) => identity;

function withRun(n: NogginNotification, patch: Partial<NogginRunState>, seq: number): NogginNotification {
  const run = Object.fromEntries(
    Object.entries({ ...runOf(n), ...patch }).filter(([, v]) => v !== undefined && v !== false),
  ) as unknown as NogginRunState;
  return { ...n, run, seq, updatedAt: new Date().toISOString() };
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

/** Take a card down without ending it in a notification: its request was never delivered. */
export function withdrawRequest(store: Store, id: string): Promise<void> {
  return store.mutate((doc) => {
    const kept = doc.notifications.filter((n) => !(n.id === id && isRunning(n)));
    return {
      doc: kept.length === doc.notifications.length ? doc : replaceNotifications(doc, kept, doc.seq + 1),
      result: undefined,
    };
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
 */
export function claimRequest(
  store: Store,
  { message, chat }: { readonly message: string; readonly chat: RequestChat },
): Promise<NogginNotification | null> {
  return store.mutate((doc) => {
    const matches = doc.notifications.filter((n) => isRunning(n) && isFor(n, message));
    const found = matches.find((n) => n.run?.phase === 'starting');
    if (!found) return { doc, result: matches.at(-1) ?? null };
    const identified = found.collaboratorId.startsWith(PENDING_COLLABORATOR_PREFIX) && !chat.provisional
      ? { ...found, ...identityOf(chat) }
      : found;
    const next = withRun(identified, { phase: undefined, delivered: true, conversationId: chat.conversationId }, doc.seq + 1);
    return {
      doc: replaceNotifications(doc, doc.notifications
        .filter((n) => !isAnswered(n, found))
        .map((n) => (n === found ? next : n)), doc.seq + 1),
      result: next,
    };
  });
}

/**
 * The agent says it's working on an item. Updates the card if its request is
 * already tied to that item; otherwise ties the request to it, moving the card
 * from any item the agent named before.
 */
export function declareRunning(
  store: Store,
  { nogginUri, itemKey, chat, summary, skillName }: {
    readonly nogginUri: string;
    readonly itemKey: string;
    readonly chat: RequestChat;
    readonly summary?: string;
    readonly skillName?: string;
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
    const current = doc.notifications.filter((n) => isWorking(n) && isSameNotificationScope(n, scope)).at(-1);
    if (current) {
      const isOtherSkill = said.skillName !== undefined && said.skillName !== current.skillName;
      const next = { ...current, ...said, ...(isOtherSkill ? { startedForSkill: false } : {}), seq, updatedAt: now };
      return {
        doc: replaceNotifications(doc, doc.notifications.map((n) => (n === current ? next : n)), seq),
        result: next,
      };
    }
    const card: NogginNotification = {
      id: `ntf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      seq,
      kind: 'running',
      nogginUri,
      itemKey,
      ...identityOf(chat),
      summary: '',
      ...said,
      run: { origin: 'agent' },
      allowReply: false,
      createdAt: now,
      updatedAt: now,
    };
    const kept = doc.notifications.filter((n) => !(
      isRunning(n) && n.collaboratorId === chat.collaboratorId && runOf(n).origin === 'agent'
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
 * (requests it hasn't picked up yet stay), plus any `ids`. Each
 * request sent from the noggin that produced no notification gets one, unless
 * the user stopped it or the chat already has one waiting there.
 */
export function settleRequests(
  store: Store,
  { chat, ids = [], outcome, body }: {
    readonly chat?: Pick<RequestChat, 'collaboratorId' | 'conversationId'> | null;
    readonly ids?: readonly string[];
    readonly outcome: RequestOutcome;
    /** What the chat last said, or the error. */
    readonly body?: string;
  },
): Promise<{ settledIds: string[] }> {
  return store.mutate((doc) => {
    const isTheirs = (n: NogginNotification) => Boolean(chat) && (
      n.collaboratorId === chat!.collaboratorId
      || (chat!.conversationId !== undefined && n.run?.conversationId === chat!.conversationId)
    );
    const settled = doc.notifications.filter((n) => isRunning(n) && (ids.includes(n.id) || (isWorking(n) && isTheirs(n))));
    if (settled.length === 0) return { doc, result: { settledIds: [] } };

    let seq = doc.seq + 1;
    const next = doc.notifications.filter((n) => !settled.includes(n));
    for (const card of outcome === 'stopped' ? [] : settled) {
      const { origin, posted } = runOf(card);
      if (origin !== 'item' || posted) continue;
      if (next.some((n) => !isRunning(n) && isSameNotificationScope(n, card) && !isAnswered(n, card))) continue;
      const { kind: _kind, run: _run, ...rest } = card;
      const now = new Date().toISOString();
      seq += 1;
      next.push({
        ...rest,
        id: `${card.id}-end`,
        seq,
        summary: OUTCOME_SUMMARY[outcome as 'ended' | 'failed'],
        ...(body?.trim() ? { body: body.trim() } : {}),
        allowReply: true,
        createdAt: now,
        updatedAt: now,
      });
    }
    return { doc: replaceNotifications(doc, next, seq), result: { settledIds: settled.map((n) => n.id) } };
  });
}
