// Follows this chat's own requests through the runtime's session events, and
// keeps their cards honest (settings/src/requests.ts):
//   - `user.message` starts a request, and claims the card that's waiting for it.
//   - `session.idle` ends every request in progress. The runtime sends it only
//     when no background agent or attached shell is left running.
//
// Requests can overlap: the user can send another message while one is waiting
// for background work. When that work finishes, the runtime wakes the agent for
// the request that started it, so what the agent then says and posts belongs to
// that request, not to the newer one.
//
// A chat waiting for the user to answer something in it is marked from the
// Host's status instead (notification-reconciler.mjs): the runtime doesn't
// reliably send an event when a permission request is resolved.
//
// Free of the Copilot SDK so it can be unit-tested directly.

import { claimRequest, declareRunning, identifyRequests, markPosted, settleRequests } from '../settings/src/requests.ts';

/**
 * @param {object} deps
 * @param {() => import('../settings/src/notifications.ts').NotificationStore} deps.getStore
 * @param {() => import('../settings/src/requests.ts').RequestChat | null} deps.getChat  This chat, as known right now.
 * @param {(message: string) => void} [deps.logWarning]
 */
export function createRequestTracker({
  getStore,
  getChat,
  logWarning = () => {},
}) {
  /** Requests in progress, oldest first: `{ cardIds, lastMessage, lastError }`. */
  let requests = [];
  /** The one the agent is on. */
  let current = null;
  /** Between turns, waiting for background work. */
  let isWaiting = true;
  /** Background shell or agent id -> the request that started it. */
  const startedBy = new Map();
  /** What `resume` picked up, whose message may still arrive as an event too: `{ request, prompt }`. */
  let resumed = null;
  let tail = Promise.resolve();

  // In event order, so a request can't be settled before it's claimed.
  const enqueue = (what, run) => {
    tail = tail.then(run).catch((error) => {
      logWarning(`noggin: couldn't ${what} running card: ${error?.message ?? error}`);
    });
    return tail;
  };

  const claim = (request, message, isNew) => enqueue('claim', async () => {
    const chat = getChat();
    const card = chat && message ? await claimRequest(getStore(), { message, chat, isNew }) : null;
    if (card) request.cardIds.add(card.id);
  });

  function begin(message, { isNew = true } = {}) {
    const request = { cardIds: new Set(), lastMessage: '', lastError: '' };
    requests.push(request);
    current = request;
    isWaiting = false;
    return claim(request, message, isNew);
  }

  const idsExcept = (request) => requests.filter((r) => r !== request).flatMap((r) => [...r.cardIds]);

  function end({ aborted = false } = {}) {
    const ended = requests;
    const stopped = aborted ? current : null;
    requests = [];
    current = null;
    isWaiting = true;
    resumed = null;
    startedBy.clear();
    return enqueue('settle', async () => {
      for (const request of ended) {
        const { cardIds, lastMessage, lastError } = request;
        if (cardIds.size === 0) continue;
        // Stopping is about what the agent was on, not older work it was waiting for.
        const outcome = request === stopped ? 'stopped' : (lastError ? 'failed' : 'ended');
        await settleRequests(getStore(), { ids: [...cardIds], outcome, body: lastError || lastMessage });
      }
      // Any from before this chat was cut off.
      await settleRequests(getStore(), { chat: getChat(), outcome: 'ended' });
    });
  }

  /** Pick up where this chat's log leaves off: the extension may start after its request did. */
  function resume({ prompt, reply }) {
    if (!prompt) return tail;
    // Its work may be long over, so a card that's gone stays gone.
    const done = begin(prompt, { isNew: false });
    current.lastMessage = reply ?? '';
    resumed = { request: current, prompt };
    return done;
  }

  function handle(event) {
    if (!event) return tail;
    const data = event.data ?? {};
    if (event.type === 'subagent.started') {
      if (event.agentId && current) startedBy.set(event.agentId, current);
      return tail;
    }
    // Subagents run inside this chat's request.
    if (event.agentId) return tail;
    switch (event.type) {
      case 'user.message':
        // Steering adds to the request in progress.
        if (data.delivery === 'steering') return tail;
        if (resumed && resumed.prompt === data.content) {
          const { request, prompt } = resumed;
          resumed = null;
          return claim(request, prompt, true);
        }
        return begin(String(data.content ?? ''));
      case 'session.idle':
        return end({ aborted: data.aborted === true });
      case 'assistant.idle':
        isWaiting = true;
        return tail;
      case 'assistant.turn_start':
        isWaiting = false;
        return tail;
      case 'tool.execution_complete': {
        const shellId = data.result?.structuredContent?.shellId;
        if (shellId && current && !startedBy.has(shellId)) startedBy.set(shellId, current);
        return tail;
      }
      case 'system.notification':
        // One that arrives partway through a turn doesn't change what the turn is about.
        if (isWaiting) current = startedBy.get(data.kind?.shellId ?? data.kind?.agentId) ?? current;
        return tail;
      case 'assistant.message':
        if (current && typeof data.content === 'string' && data.content.trim()) {
          current.lastMessage = data.content;
          current.lastError = '';
        }
        return tail;
      case 'session.error':
        // Other extensions report their own trouble this way.
        if (current && data.errorType !== 'notification') current.lastError = String(data.message ?? 'Unknown error');
        return tail;
      default:
        return tail;
    }
  }

  /** Call once this chat knows which Host Chat it is, before it posts anything as that chat. */
  function identified() {
    return enqueue('identify', async () => {
      const chat = getChat();
      if (chat && !chat.provisional) await identifyRequests(getStore(), chat);
    });
  }

  /**
   * The agent posted a result, which is about what it's on. That's the answer to
   * a card on the same item, on one of the items it's `within`, or on the whole noggin.
   */
  function posted({ nogginUri, itemKey, within = [] }) {
    const request = current;
    return enqueue('update', async () => {
      if (!request) return;
      const ids = getStore().list()
        .filter((n) => request.cardIds.has(n.id) && n.nogginUri === nogginUri)
        .filter((n) => !n.itemKey || n.itemKey === itemKey || within.includes(n.itemKey))
        .map((n) => n.id);
      if (ids.length > 0) await markPosted(getStore(), ids);
    });
  }

  /** The agent says it's working on something. Unlike the rest, this throws: the agent is waiting to hear. */
  function declare(input) {
    const request = current;
    const done = tail.then(async () => {
      const card = await declareRunning(getStore(), { ...input, otherIds: idsExcept(request) });
      request?.cardIds.add(card.id);
      return card;
    });
    tail = done.catch(() => {});
    return done;
  }

  /** Cards for this chat's requests other than the one the agent is on. */
  const otherCardIds = () => idsExcept(current);

  return { handle, identified, posted, declare, otherCardIds, resume };
}
