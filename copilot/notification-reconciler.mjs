// Stale-notification reconciler for chat/session lifecycle events:
//   1. Handled in chat (self): clears pending `kind: 'notification'` cards
//      immediately when the user submits a prompt in the originating Host Chat.
//   2. Handled in chat (peer fallback): clears pending `kind: 'notification'`
//      cards when a peer Host Chat transitions from observed `idle` to `busy`.
//   3. Archived / deleted Host Chat or Host Session: decoupled from
//      `doc.collaborators` so read-only nested chats (`explain`, `status`,
//      `validate`), read-only noggins, non-focused noggins, and deleted
//      Agent Host sessions clear reliably without touching non-Agent-Host
//      (CLI / basic MCP) notifications.
//
// Kept free of the Copilot SDK so it can be unit-tested directly.

import {
  collaboratorIdForHostChat,
  extractHostChatId,
  extractHostSessionId,
} from './chat-title.mjs';

const AGENT_HOST_LINK_RE = /^(?:agent-host-session:|ahp-session:)/i;
const DEFAULT_MISSING_GRACE_MS = 30_000;
const DEFAULT_PROBE_TTL_MS = 45_000;
const MAX_PROBES_PER_CYCLE = 8;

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
  now = () => Date.now(),
}) {
  // Tracks `notificationId -> seq` observed while the originating peer Host Chat
  // was `idle`. Keying by `seq` ensures an in-place replacement posted while
  // the peer is still finishing its turn isn't mistaken for an older idle card.
  const sawIdle = new Map();
  const probedAt = new Map();

  async function clearHandledBySelf(collaboratorId) {
    if (!collaboratorId) return { dismissedIds: [] };
    const store = getStore();
    return store.dismiss({ collaboratorId, kind: 'notification' });
  }

  async function reconcileWithHostChats(allChats, { selfCollaboratorId } = {}) {
    const store = getStore();
    const pending = store.list().filter((n) => n.kind !== 'running');
    const pendingById = new Map(pending.map((n) => [n.id, n.seq]));
    for (const [id, seq] of [...sawIdle.entries()]) {
      if (pendingById.get(id) !== seq) sawIdle.delete(id);
    }
    if (pending.length === 0) return { dismissedIds: [] };

    const index = indexHostChats(allChats);
    const nowMs = now();
    const staleEntries = new Map();
    const toProbe = new Map();

    for (const n of pending) {
      const chat = matchChatForNotification(n, index);
      if (chat) {
        if (chat.isArchived) {
          staleEntries.set(n.id, n.seq);
          continue;
        }
        if (selfCollaboratorId && n.collaboratorId === selfCollaboratorId) {
          continue;
        }
        if (!chat.busy) {
          sawIdle.set(n.id, n.seq);
        } else if (sawIdle.get(n.id) === n.seq) {
          staleEntries.set(n.id, n.seq);
        }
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
            if (chat.isArchived) staleEntries.set(n.id, n.seq);
            continue;
          }
          const stampMs = Date.parse(n.updatedAt || n.createdAt);
          if (Number.isFinite(stampMs) && nowMs - stampMs >= graceMs) {
            staleEntries.set(n.id, n.seq);
          }
        }
      }
    }

    if (staleEntries.size === 0) return { dismissedIds: [] };
    for (const id of staleEntries.keys()) sawIdle.delete(id);
    return store.dismiss({
      entries: [...staleEntries.entries()].map(([id, seq]) => ({ id, seq })),
    });
  }

  return {
    clearHandledBySelf,
    reconcileWithHostChats,
  };
}
