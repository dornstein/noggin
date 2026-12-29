// Questions a tool call is waiting on: notifications with `wait` set.
//
// Whoever the user answers (a canvas, possibly in another process) writes the
// answer onto the notification, and the waiting call takes it and removes the
// notification. Each step is one locked read-modify-write. If nobody takes the
// answer, because the call's process died, the answer is handed back to be sent
// as a message instead.

import {
  replaceNotifications,
  type NogginNotification,
  type NogginNotificationAnswer,
  type NotificationStore,
} from './notifications.ts';

type Store = Pick<NotificationStore, 'mutate' | 'get' | 'onDidChange' | 'dismiss'>;

/** @public How waiting for an answer ended. */
export type QuestionOutcome =
  | { readonly kind: 'answered'; readonly answer: NogginNotificationAnswer }
  /** The user took the notification down without answering. */
  | { readonly kind: 'dismissed' }
  /** Stopped waiting. The notification stays up, and its answer will be a message. */
  | { readonly kind: 'released' }
  /** The call was cancelled, so the notification is gone. */
  | { readonly kind: 'cancelled' };

const TAKEN_WITHIN_MS = 4_000;
const RETRY_MS = 500;

/** Nobody is waiting any more. Everything else about the notification stays, so a reply to it still counts as one. */
function withoutWait(n: NogginNotification, seq: number): NogginNotification {
  const { wait: _wait, answer: _answer, ...rest } = n;
  return { ...rest, seq };
}

function release(store: Store, isIncluded: (n: NogginNotification) => boolean): Promise<NogginNotification[]> {
  return store.mutate((doc) => {
    const seq = doc.seq + 1;
    const found = doc.notifications.filter((n) => n.wait && isIncluded(n));
    return {
      doc: found.length === 0 ? doc : replaceNotifications(doc, doc.notifications.map((n) => (found.includes(n) ? withoutWait(n, seq) : n)), seq),
      result: found,
    };
  });
}

/**
 * Hand the user's answer to the call that's waiting for it. False when nothing
 * is waiting, or nothing took it in time: send it as a message instead.
 */
export async function giveAnswer(
  store: Store,
  id: string,
  answer: NogginNotificationAnswer,
  { takenWithinMs = TAKEN_WITHIN_MS }: { readonly takenWithinMs?: number } = {},
): Promise<boolean> {
  const isGiven = await store.mutate((doc) => {
    const found = doc.notifications.find((n) => n.id === id && n.wait);
    if (!found) return { doc, result: false };
    if (found.answer) throw new Error('This has just been answered somewhere else.');
    const seq = doc.seq + 1;
    return {
      doc: replaceNotifications(doc, doc.notifications.map((n) => (n === found ? { ...n, answer, seq } : n)), seq),
      result: true,
    };
  });
  if (!isGiven) return false;

  const isPending = () => Boolean(store.get(id)?.wait);
  if (isPending()) {
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        subscription.dispose();
        resolve();
      };
      const timer = setTimeout(done, takenWithinMs);
      const subscription = store.onDidChange(() => { if (!isPending()) done(); });
      if (!isPending()) done();
    });
  }
  if (!store.get(id)) return true;
  // Under the lock, so the call can't take it after this has given up on it.
  await release(store, (n) => n.id === id);
  return !store.get(id);
}

/** Take a question's answer, and the question with it. Null while there isn't one. */
function takeAnswer(store: Store, id: string): Promise<QuestionOutcome | null> {
  return store.mutate<QuestionOutcome | null>((doc) => {
    const found = doc.notifications.find((n) => n.id === id);
    if (!found) return { doc, result: { kind: 'dismissed' } };
    if (!found.answer) return { doc, result: null };
    return {
      doc: replaceNotifications(doc, doc.notifications.filter((n) => n !== found), doc.seq + 1),
      result: { kind: 'answered', answer: found.answer },
    };
  });
}

/**
 * Wait until the user deals with a question.
 *
 * @param stop.cancelled  Aborts when nobody wants the answer any more: the question comes down.
 * @param stop.released   Aborts when the caller can't wait any longer: the question stays up.
 */
export function waitForAnswer(
  store: Store,
  id: string,
  { cancelled, released }: { readonly cancelled?: AbortSignal; readonly released?: AbortSignal } = {},
): Promise<QuestionOutcome> {
  return new Promise((resolve) => {
    let isSettled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const settle = (outcome: QuestionOutcome) => {
      if (isSettled) return;
      isSettled = true;
      clearTimeout(retry);
      subscription.dispose();
      cancelled?.removeEventListener('abort', step);
      released?.removeEventListener('abort', step);
      resolve(outcome);
    };

    async function step() {
      if (isSettled) return;
      try {
        // An answer that's already there wins over stopping.
        const card = store.get(id);
        const outcome = !card || card.answer ? await takeAnswer(store, id) : null;
        if (outcome) return settle(outcome);
        if (cancelled?.aborted) {
          await store.dismiss({ id });
          return settle({ kind: 'cancelled' });
        }
        if (released?.aborted) {
          await release(store, (n) => n.id === id);
          return settle({ kind: 'released' });
        }
      } catch {
        // The database was busy.
        clearTimeout(retry);
        if (!isSettled) retry = setTimeout(step, RETRY_MS);
      }
    }

    const subscription = store.onDidChange(() => { void step(); });
    cancelled?.addEventListener('abort', step);
    released?.addEventListener('abort', step);
    void step();
  });
}

/** Call when a conversation's process starts: nothing it was waiting on before is still being waited on. */
export async function releaseQuestions(store: Store, conversationId: string): Promise<void> {
  await release(store, (n) => n.wait === conversationId);
}
