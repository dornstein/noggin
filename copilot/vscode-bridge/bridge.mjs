// Everything noggin asks of VS Code: its chats, and showing things in its window.
//
// VS Code offers its chats to Copilot as tools, so those calls go through the
// `callTool` that $copilot-bridge gives this. Pass a `signal` to cancel one:
// copilot-bridge/bridge.mjs says what that does.
//
// VS Code won't archive, delete or message the chat that asks, nor the session
// it's in. That error has the code `own-chat`.
//
// Never read another chat (`get_session_context`). Reading one wakes it and
// starts its extensions. Only `renameChat` may, for a chat VS Code has unloaded.
//
// Knows nothing about noggins.

import { randomUUID } from 'node:crypto';

import { cancelable, unavailable } from '../copilot-bridge/bridge.mjs';
import { expandHostChats, mergeSessions, parseAttachments, parseSession, parseSessions } from './chats.mjs';

/** `create_session` and `rename_chat` reject longer titles. */
const MAX_TITLE_CHARS = 200;

const OWN_CHAT_REFUSAL = /refusing to (?:archive|delete|send a message to the current chat)/i;
/** What `rename_chat` says of a chat VS Code has unloaded: a nested one, then a session's main one. */
const UNLOADED = /must target a known chat|cannot persist .* for unknown session/i;
const RENAMED = /^Renamed chat to "(.+)"\.$/s;
const CHAT_LINK = /agent-host-session:\/\/[^\s)"'\]>]*[^\s)"'\]>.]/i;

const trimmed = (value) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

function readStartedChat(text) {
  try {
    const { sessionId, session, openLink } = JSON.parse(text);
    const link = trimmed(openLink);
    const id = trimmed(sessionId) ?? trimmed(session) ?? link;
    return { ...(id ? { sessionId: id } : {}), ...(link ? { openLink: link } : {}) };
  } catch {
    const link = CHAT_LINK.exec(text)?.[0];
    return link ? { sessionId: link, openLink: link } : {};
  }
}

/**
 * @param {object} deps
 * @param {(name: string, args: object, options?: { signal?: AbortSignal }) => Promise<string>} deps.callTool
 * @param {(name: string) => Promise<boolean | undefined>} deps.hasTool
 * @param {() => Promise<{ getHost: () => object }>} deps.importHost  VS Code's own module. Rejects where there isn't one.
 * @param {number} [deps.graceMs]
 */
export function createVsCodeBridge({ callTool, hasTool, importHost, graceMs }) {
  async function callOnChat(name, args, options) {
    try {
      return await callTool(name, args, options);
    } catch (error) {
      const isOwnChat = OWN_CHAT_REFUSAL.test(`${error?.message ?? error} ${error?.toolText ?? ''}`);
      throw isOwnChat ? Object.assign(new Error(error?.message ?? String(error)), { code: 'own-chat' }) : error;
    }
  }

  /** Run one of VS Code's own commands in this chat's window. It has no cancel for this. */
  const runCommand = (cannot, command, args, { signal } = {}) => cancelable(async () => {
    const { getHost } = await importHost().catch((error) => { throw unavailable(cannot, error); });
    await getHost().commands.execute(command, ...args);
  }, { signal, graceMs });

  const listSessions = async (args, options) => parseSessions(await callTool('list_sessions', args, options));

  return {
    /** The session this chat is in, with its chats. */
    readSession: async (options) => parseSession(await callTool('get_current_session', {}, options)),

    /**
     * What this chat made or looked at, such as pull requests and files, newest
     * first. VS Code gives a chat only its own list. Fails when VS Code can't
     * say, rather than saying there are none.
     */
    readOwnAttachments: async (options) => parseAttachments(await callTool('list_artifacts_and_references', {}, options)),

    /**
     * Every chat that isn't archived, in any workspace, plus the archived ones
     * of `workspace` unless `includeArchived` is false. Fails when VS Code
     * can't say which chats there are, rather than saying there are none.
     */
    async readChats({ workspace, includeArchived = true } = {}, options) {
      const folder = trimmed(workspace);
      const [active, all] = await Promise.all([
        listSessions({}, options),
        folder && includeArchived ? listSessions({ workspace: folder, includeArchived: true }, options).catch(() => []) : [],
      ]);
      const byId = new Map();
      // The fuller list goes first: the other leaves archived chats out of a session that isn't archived.
      for (const chat of mergeSessions([...all, ...active]).flatMap(expandHostChats)) {
        if (!byId.has(chat.hostChatId)) byId.set(chat.hostChatId, chat);
      }
      return [...byId.values()];
    },

    /** One session's chats, archived or not. Empty when it was deleted, and null when VS Code couldn't say. */
    async lookUpSession(hostSessionId, options) {
      const id = trimmed(hostSessionId);
      if (!id) return null;
      try {
        return (await listSessions({ session: `ahp-session:/${id}` }, options)).flatMap(expandHostChats);
      } catch {
        return null;
      }
    },

    /**
     * Whether a chat is the one asking. VS Code doesn't say, but it refuses to
     * message that one, so this cancels a message that doesn't exist. Nothing
     * is sent or canceled, and no chat is woken.
     *
     * @returns {Promise<boolean | undefined>} Undefined when the answer didn't settle it.
     */
    async isOwnChat(chatLink, options) {
      try {
        const answer = JSON.parse(await callOnChat('send_message', {
          session: chatLink, operation: 'cancel', messageId: randomUUID(), expectedRevision: 1,
        }, options));
        return answer?.action === 'rejected' && answer.reason === 'messageNotFound' ? false : undefined;
      } catch (error) {
        return error?.code === 'own-chat' ? true : undefined;
      }
    },

    /**
     * Start a chat, in this session when `nested`.
     *
     * @returns {Promise<{ sessionId?: string, openLink?: string }>}
     */
    async startChat({ title, prompt, nested = false, workspace, model }, options) {
      return readStartedChat(await callTool('create_session', {
        title: title.length > MAX_TITLE_CHARS ? `${title.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…` : title,
        prompt,
        relationship: nested ? 'currentSession' : 'independent',
        // Without `worktree: false`, VS Code can put the session in a new git worktree.
        ...(workspace ? { workspace, worktree: false } : {}),
        ...(model ? { model } : {}),
      }, options));
    },

    /**
     * Send another chat a message. Canceling takes it back unless that chat has
     * started on it. That needs the message's id, so the sending itself is
     * never cut short: a message could stay behind that nobody can take back.
     */
    sendMessage(chatLink, message, { signal } = {}) {
      return cancelable(async () => {
        const text = await callOnChat('send_message', { session: chatLink, message, delivery: 'queue' });
        if (!signal?.aborted) return;
        const { messageId, revision } = JSON.parse(text);
        const answer = JSON.parse(await callTool('send_message', {
          session: chatLink, operation: 'cancel', messageId, expectedRevision: revision,
        }));
        if (answer.action === 'cancelled') throw signal.reason;
      }, { signal, graceMs });
    },

    /** Archive a chat, or its whole session when it's the main one. */
    async archiveChat(chatLink, options) {
      await callOnChat('archive_chat', { chat: chatLink }, options);
    },

    /** Whether `renameChat` works here. Undefined when that isn't known yet. */
    canRenameChats: () => hasTool('rename_chat'),

    /**
     * Rename a chat, and its session too when it's the main one. VS Code can't
     * rename a chat it has unloaded, so this wakes that one first by reading it.
     * That adds nothing to the chat, but starts its session's extensions.
     *
     * @returns {Promise<string>} The chat's name now. VS Code may tidy the one it's given.
     */
    async renameChat(chatLink, title, options) {
      const rename = async () => {
        const answer = await callTool('rename_chat', { chat: chatLink, title: title.slice(0, MAX_TITLE_CHARS) }, options);
        return RENAMED.exec(answer.trim())?.[1] ?? title;
      };
      try {
        return await rename();
      } catch (error) {
        if (!UNLOADED.test(`${error?.message ?? error} ${error?.toolText ?? ''}`)) throw error;
      }
      await callTool('get_session_context', { session: chatLink, detail: 'summary', transcriptLimit: 1 }, options);
      return rename();
    },

    async deleteSession(sessionLink, options) {
      await callOnChat('delete_session', { session: sessionLink }, options);
    },

    /**
     * Show a chat or a file in this chat's window. The `code` command line also
     * opens files, but took over 20 seconds in the Agents window.
     */
    open: (link, options) => runCommand("VS Code can't be asked to open things from here.", '_workbench.open', [link], options),

    /** Put the keyboard in the message box of the chat the user was last in. */
    focusMessageBox: (options) => runCommand("VS Code can't be asked to move the keyboard from here.", 'workbench.action.chat.focusInput', [], options),
  };
}
