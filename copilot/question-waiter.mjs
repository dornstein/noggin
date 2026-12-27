// Waits for the user's answer to a question in the noggin, for the tool call
// that asked it (`noggin_notify` with `wait`, and `ask_user`).
//
// While a call waits, the runtime holds back anything the user types in the
// chat. So as soon as they send something there, the call has to return for
// the agent to see it. The question stays up, in case it still matters.
//
// Free of the Copilot SDK so it can be unit-tested directly.

import { waitForAnswer } from '../settings/src/questions.ts';
import { answerResultText } from './card-messages.mjs';

/** The user's messages the runtime is holding back. Null when it can't say. */
async function heldMessages(getPendingItems) {
  try {
    const { items = [], steeringMessages = [], inFlightSteeringCount = 0 } = await getPendingItems();
    return {
      queued: items.filter((item) => item.kind === 'message').map((item) => item.id),
      steering: steeringMessages.length - inFlightSteeringCount,
    };
  } catch {
    return null;
  }
}

/**
 * @param {object} deps
 * @param {() => import('../settings/src/notifications.ts').NotificationStore} deps.getStore
 * @param {() => Promise<object>} deps.getPendingItems  The runtime's `queue.pendingItems`.
 */
export function createQuestionWaiter({ getStore, getPendingItems }) {
  const watching = new Set();

  /** Call when the runtime says the messages it's holding back changed. */
  function messagesChanged() {
    for (const look of [...watching]) void look();
  }

  /**
   * Call before the question goes up, so nothing the user sends from then on
   * is missed. Then wait with what this returns.
   */
  async function prepare(invocation) {
    let before = await heldMessages(getPendingItems);

    return async function wait(id) {
      const sent = new AbortController();
      const look = async () => {
        const now = await heldMessages(getPendingItems);
        if (!now || !before || now.steering > before.steering || now.queued.some((q) => !before.queued.includes(q))) sent.abort();
        else before = now;
      };
      // What the user types goes to the main agent, so a helper agent goes on waiting.
      if (!invocation?.agentId) {
        watching.add(look);
        if (before) void look();
      }
      void invocation?.reportProgress?.('Waiting for your answer in the noggin').catch(() => {});
      try {
        const outcome = await waitForAnswer(getStore(), id, { cancelled: invocation?.signal, released: sent.signal });
        switch (outcome.kind) {
          case 'answered': return answerResultText(outcome.answer);
          case 'released': return 'The user sent a message in the chat instead of answering. It comes next. The question is still up in the noggin, and an answer there will arrive as a message.';
          default: return 'User cancelled the request.';
        }
      } finally {
        watching.delete(look);
      }
    };
  }

  return { prepare, messagesChanged };
}
