// Works out which of its Host Session's chats this noggin is running in.
//
// VS Code doesn't tell an extension. But its `send_message` tool refuses to
// send to the chat that calls it, so asking it to cancel a message that doesn't
// exist gets one answer from the chat's own noggin and another from every other
// chat's. Nothing is sent or cancelled, and no chat is woken.
//
// Never read other chats to find out (`get_session_context`). Reading a chat
// wakes it and starts its extensions, whose noggin would then do the same.
//
// The answer is kept in `~/.noggin/own-chats.json` (or `$NOGGIN_HOME`), by
// conversation, so each conversation asks once.
//
// Free of the Copilot SDK so it can be unit-tested directly.

import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { withFileLock } from '../settings/src/file-lock.ts';
import {
  defaultNotificationsPath,
  readFileWithRetry,
  writeAtomicSync,
} from '../settings/src/notifications-file-store.ts';
import { expandHostChats, extractHostChatId } from './chat-title.mjs';

const FORMAT = 'noggin-own-chats';
const VERSION = 1;
const MAX_REMEMBERED = 500;
const LOCK_TIMEOUT_MS = 10_000;
const ASK_TIMEOUT_MS = 10_000;
const FIRST_RETRY_MS = 30_000;
const MAX_RETRY_MS = 10 * 60_000;

const OWN_CHAT_REFUSAL = /refusing to send a message to the current chat/i;

export function defaultOwnChatsPath(env = process.env) {
  return path.join(path.dirname(defaultNotificationsPath(env)), 'own-chats.json');
}

function readRemembered(filePath) {
  const text = readFileWithRetry(filePath);
  if (text === null) return {};
  let doc;
  try { doc = JSON.parse(text); } catch { return {}; }
  if (doc?.format !== FORMAT || doc.version !== VERSION || !doc.chats || typeof doc.chats !== 'object') return {};
  return Object.fromEntries(Object.entries(doc.chats)
    .filter(([, entry]) => typeof entry?.hostChatId === 'string' && Number.isFinite(entry.at)));
}

/** @returns {'own' | 'other' | 'unknown'} */
function readAnswer(result) {
  const text = typeof result === 'string' ? result : result?.textResultForLlm;
  if (typeof result !== 'string' && result?.resultType !== 'success') {
    return OWN_CHAT_REFUSAL.test(`${result?.error ?? ''} ${text ?? ''}`) ? 'own' : 'unknown';
  }
  try {
    const answer = JSON.parse(text);
    return answer?.action === 'rejected' && answer.reason === 'messageNotFound' ? 'other' : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** The chat this is most likely to be first: one that's working, then one that's open. */
function likeliestFirst(chats) {
  const rank = (chat) => (chat.isArchived ? 2 : chat.busy ? 0 : 1);
  return [...chats].sort((a, b) => rank(a) - rank(b));
}

/**
 * @param {object} deps
 * @param {() => Promise<object>} deps.getSession  The SDK session.
 * @param {() => string | undefined} deps.getConversationId
 * @param {(chat: object) => void | Promise<void>} deps.onFound  Runs before anyone in `wait` goes on.
 * @param {string} [deps.filePath]
 * @param {(error: unknown) => void} [deps.onError]
 * @param {() => number} [deps.now]
 * @param {number} [deps.askTimeoutMs]
 */
export function createOwnChatFinder({
  getSession,
  getConversationId,
  onFound,
  filePath = defaultOwnChatsPath(),
  onError = () => {},
  now = Date.now,
  askTimeoutMs = ASK_TIMEOUT_MS,
}) {
  /** Ids of chats that answered they're another chat. That can't change. */
  const others = new Set();
  /** Chat id -> when to ask again, after an answer that didn't settle it. */
  const retries = new Map();
  let remembered;
  let search = null;

  function rememberedChatId() {
    const conversationId = getConversationId();
    if (!conversationId) return undefined;
    if (!remembered) {
      try {
        remembered = readRemembered(filePath);
      } catch (error) {
        remembered = {};
        onError(error);
      }
    }
    return remembered[conversationId]?.hostChatId;
  }

  async function remember(chat) {
    const conversationId = getConversationId();
    if (!conversationId) return;
    const entry = { hostChatId: chat.hostChatId, at: now() };
    remembered = { ...remembered, [conversationId]: entry };
    await withFileLock(filePath, () => {
      const chats = Object.entries({ ...readRemembered(filePath), [conversationId]: entry })
        .sort(([, a], [, b]) => b.at - a.at)
        .slice(0, MAX_REMEMBERED);
      writeAtomicSync(filePath, `${JSON.stringify({ format: FORMAT, version: VERSION, chats: Object.fromEntries(chats) }, null, 2)}\n`);
    }, LOCK_TIMEOUT_MS);
  }

  /** In other modes VS Code may ask the user to approve each question. */
  async function canAsk(session) {
    try {
      return (await session.rpc.permissions.getMode())?.mode === 'allow-all';
    } catch {
      return false;
    }
  }

  async function ask(session, chat) {
    let timer;
    try {
      return readAnswer(await Promise.race([
        session.rpc.tools.execute({
          name: 'send_message',
          arguments: { session: chat.openLink, operation: 'cancel', messageId: randomUUID(), expectedRevision: 1 },
        }),
        new Promise((resolve) => { timer = setTimeout(resolve, askTimeoutMs); }),
      ]));
    } catch (error) {
      return OWN_CHAT_REFUSAL.test(String(error?.message ?? error)) ? 'own' : 'unknown';
    } finally {
      clearTimeout(timer);
    }
  }

  async function find(chats) {
    const candidates = likeliestFirst(chats)
      .filter((chat) => chat.openLink && !others.has(chat.hostChatId) && !(retries.get(chat.hostChatId)?.at > now()));
    if (candidates.length === 0) return null;
    const session = await getSession();
    for (const chat of candidates) {
      // The user can change the mode partway through.
      if (!await canAsk(session)) return null;
      const answer = await ask(session, chat);
      if (answer === 'own') return chat;
      if (answer === 'other') {
        others.add(chat.hostChatId);
        continue;
      }
      const delay = Math.min((retries.get(chat.hostChatId)?.delay ?? FIRST_RETRY_MS / 2) * 2, MAX_RETRY_MS);
      retries.set(chat.hostChatId, { at: now() + delay, delay });
    }
    return null;
  }

  return {
    /**
     * This chat, if that can be told without asking; otherwise null.
     *
     * @param {object} hostSession  From `readHostSession`.
     * @param {string} [currentId]  What it was last known to be.
     */
    known(hostSession, currentId) {
      const chats = expandHostChats(hostSession);
      if (chats.length <= 1) return chats[0] ?? null;
      const marked = chats.find((c) => c.isCurrent);
      if (marked) return marked;
      const { currentChat } = hostSession;
      const markedId = currentChat && extractHostChatId(currentChat, hostSession.hostSessionId);
      const byId = (id) => (id ? chats.find((c) => c.hostChatId === id) : undefined);
      return byId(markedId) ?? byId(currentId) ?? byId(rememberedChatId()) ?? null;
    },

    /** Start asking, unless it's already under way. Nobody has to wait for it. */
    search(chats) {
      search ??= (async () => {
        const chat = await find(chats);
        if (!chat) return;
        await onFound(chat);
        void remember(chat).catch(onError);
      })().catch(onError).finally(() => { search = null; });
    },

    /** Wait for a search that's under way, but no longer than `ms`. */
    async wait(ms) {
      if (!search) return;
      let timer;
      await Promise.race([search, new Promise((resolve) => { timer = setTimeout(resolve, ms); })]);
      clearTimeout(timer);
    },
  };
}
