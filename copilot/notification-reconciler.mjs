// Reconciles cards with what the Host says about their chats:
//   1. Archived / deleted Host Chat or Host Session: its cards go away. This is
//      decoupled from `doc.collaborators` so read-only nested chats (`explain`,
//      `status`, `validate`), read-only noggins, non-focused noggins, and
//      deleted Agent Host sessions clear reliably without touching
//      non-Agent-Host (CLI / basic MCP) notifications.
//   2. A running card whose chat isn't running: settled as ended. Each chat
//      settles its own (request-tracker.mjs); this covers one that can't, say
//      because VS Code closed partway through.
//   3. A chat waiting for the user to answer something in it: its running cards
//      say so.
//
// A chat starting work never clears its notifications: the user may not have
// answered them.
//
// Kept free of the Copilot SDK so it can be unit-tested directly.

import {
  PENDING_COLLABORATOR_PREFIX,
  isFor,
  setBlocked,
  settleRequests,
} from '../settings/src/requests.ts';
import {
  collaboratorIdForHostChat,
  extractHostChatId,
  extractHostSessionId,
  isStatusInputNeeded,
} from './chat-title.mjs';

const AGENT_HOST_LINK_RE = /^(?:agent-host-session:|ahp-session:)/i;
const DEFAULT_MISSING_GRACE_MS = 30_000;
const DEFAULT_PROBE_TTL_MS = 45_000;
const MAX_PROBES_PER_CYCLE = 8;
// The Host can call a chat idle in the seconds between two of its messages, and
// for up to a minute after sending it one.
const SETTLE_AFTER_IDLE_MS = 10_000;
const SETTLE_UNSTARTED_AFTER_IDLE_MS = 120_000;
// Longer than this between two looks (the computer slept, or nothing was
// watching) and the chat may have been busy in between.
const MAX_LOOK_GAP_MS = 15_000;
// The Host accepts a message within seconds, and one that fails to send takes its
// own card down, so by now whatever was sending it is gone. Likewise, a chat
// learns which Host Chat it is within seconds.
const ABANDONED_MS = 600_000;

export function isAgentHostSessionLink(link) {
  return typeof link === 'string' && AGENT_HOST_LINK_RE.test(link.trim());
}

function matchChatForNotification(notification, { byCollabId, byOpenLink, byChatId }) {
  if (notification.collaboratorId && byCollabId.has(notification.collaboratorId)) {
    return byCollabId.get(notification.collaboratorId);
  }
  if (notification.sessionLink) {
    if (byOpenLink.has(notification.sessionLink)) {
      return byOpenLink.get(notification.sessionLink);
    }
    const chatId = extractHostChatId(notification.sessionLink);
    if (chatId && byChatId.has(chatId)) {
      return byChatId.get(chatId);
    }
  }
  return undefined;
}

function indexHostChats(chats) {
  const byCollabId = new Map();
  const byOpenLink = new Map();
  const byChatId = new Map();
  for (const chat of chats ?? []) {
    if (!chat) continue;
    const cid = collaboratorIdForHostChat(chat);
    if (cid && !byCollabId.has(cid)) byCollabId.set(cid, chat);
    if (chat.openLink && !byOpenLink.has(chat.openLink)) byOpenLink.set(chat.openLink, chat);
    if (chat.hostChatId && !byChatId.has(chat.hostChatId)) byChatId.set(chat.hostChatId, chat);
  }
  return { byCollabId, byOpenLink, byChatId };
}

export function createNotificationReconciler({
  getStore,
  probeHostSessionById,
  graceMs = DEFAULT_MISSING_GRACE_MS,
  probeTtlMs = DEFAULT_PROBE_TTL_MS,
  isSending = () => false,
  readRequest = () => ({}),
  now = () => Date.now(),
}) {
  /** Running card id -> how long its chat has been idle: `{ seq, since, last }`. */
  const sawIdle = new Map();
  const probedAt = new Map();

  /**
   * @param {readonly object[]} allChats
   * @param {{ polledAt?: number }} [opts]  When the Host was asked, so its answer isn't used against newer cards.
   */
  async function reconcileWithHostChats(allChats, { polledAt = now() } = {}) {
    const store = getStore();
    const cards = store.list();
    const cardIds = new Set(cards.map((n) => n.id));
    for (const id of sawIdle.keys()) if (!cardIds.has(id)) sawIdle.delete(id);
    if (cards.length === 0) return { dismissedIds: [], settledIds: [] };

    const index = indexHostChats(allChats);
    const nowMs = now();
    const staleEntries = new Map();
    const settle = { ended: [], abandoned: [], stopped: [] };
    const toProbe = new Map();
    const blocked = new Map();

    const reconcileWithChat = (n, chat, maxGapMs = MAX_LOOK_GAP_MS) => {
      if (n.kind !== 'running') {
        if (chat.isArchived) staleEntries.set(n.id, n.seq);
        return;
      }
      const inputNeeded = isStatusInputNeeded(chat.status);
      if (chat.isArchived) {
        settle.stopped.push(n);
      } else if (chat.busy || inputNeeded) {
        sawIdle.delete(n.id);
        blocked.set(n.collaboratorId, inputNeeded);
      } else if (Date.parse(n.updatedAt) < polledAt) {
        const seen = sawIdle.get(n.id);
        const isSameIdle = seen && seen.seq === n.seq && polledAt - seen.last <= maxGapMs;
        const since = isSameIdle ? seen.since : polledAt;
        sawIdle.set(n.id, { seq: n.seq, since, last: polledAt });
        const needed = n.run?.phase === 'starting' ? SETTLE_UNSTARTED_AFTER_IDLE_MS : SETTLE_AFTER_IDLE_MS;
        if (polledAt - since >= needed) settle.ended.push(n);
      }
    };

    for (const n of cards) {
      const isUndelivered = n.kind === 'running' && n.run?.request && !n.run.delivered;
      if (isUndelivered || (n.collaboratorId.startsWith(PENDING_COLLABORATOR_PREFIX) && !n.sessionLink)) {
        // The Host can't say anything about this one.
        if (!isSending(n.id) && nowMs - Date.parse(n.updatedAt) >= ABANDONED_MS) (isUndelivered ? settle.abandoned : settle.ended).push(n);
        continue;
      }
      const chat = matchChatForNotification(n, index);
      if (chat) {
        reconcileWithChat(n, chat);
        continue;
      }

      if (!isAgentHostSessionLink(n.sessionLink) || typeof probeHostSessionById !== 'function') {
        continue;
      }
      const hsId = extractHostSessionId(n.sessionLink);
      if (!hsId) continue;
      const lastProbe = probedAt.get(hsId);
      if (lastProbe !== undefined && nowMs - lastProbe < probeTtlMs) continue;
      let list = toProbe.get(hsId);
      if (!list) {
        if (toProbe.size >= MAX_PROBES_PER_CYCLE) continue;
        list = [];
        toProbe.set(hsId, list);
      }
      list.push(n);
    }

    if (toProbe.size > 0) {
      const entries = [...toProbe.entries()];
      for (const [hsId] of entries) probedAt.set(hsId, nowMs);
      const probeResults = await Promise.all(
        entries.map(async ([hsId, list]) => {
          const chats = await probeHostSessionById(hsId).catch(() => null);
          return { list, chats };
        }),
      );
      for (const { list, chats } of probeResults) {
        if (!Array.isArray(chats)) continue;
        const probeIndex = indexHostChats(chats);
        for (const n of list) {
          const chat = matchChatForNotification(n, probeIndex);
          if (chat) {
            reconcileWithChat(n, chat, probeTtlMs * 2);
            continue;
          }
          const stampMs = Date.parse(n.updatedAt || n.createdAt);
          if (Number.isFinite(stampMs) && nowMs - stampMs >= graceMs) {
            if (n.kind === 'running') settle.ended.push(n);
            else staleEntries.set(n.id, n.seq);
          }
        }
      }
    }

    for (const [collaboratorId, isBlocked] of blocked) await setBlocked(store, collaboratorId, isBlocked);
    const settledIds = [];
    const settleCard = async (n, outcome, body) => {
      settledIds.push(...(await settleRequests(store, { entries: [{ id: n.id, seq: n.seq }], outcome, isInferred: true, body })).settledIds);
    };
    for (const n of settle.stopped) await settleCard(n, 'stopped');
    for (const n of settle.abandoned) await settleCard(n, 'failed', 'It never reached its chat.');
    for (const n of settle.ended) {
      const said = n.run?.conversationId ? readRequest(n.run.conversationId, (prompt) => isFor(n, prompt)).reply : undefined;
      await settleCard(n, 'ended', said);
    }
    const { dismissedIds } = staleEntries.size === 0 ? { dismissedIds: [] } : await store.dismiss({
      entries: [...staleEntries.entries()].map(([id, seq]) => ({ id, seq })),
    });
    return { dismissedIds, settledIds };
  }

  return { reconcileWithHostChats };
}
