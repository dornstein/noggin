// Saves what this chat is doing, for the canvases of every chat on this
// machine. Only its own: what VS Code says about other chats is never saved.
// See docs/plans/2026-12-live-chat-details-in-database.md and
// docs/plans/2026-12-chat-artifacts-on-collaborators.md.

import path from 'node:path';

/** @import { CollaboratorAttachment, CollaboratorChanges, CollaboratorStore } from '../settings/src/collaborators.ts' */

const folderKey = (folder) => path.normalize(folder).replace(/[\\/]+$/, '').toLowerCase();

/**
 * The folder this chat works in, and what's known about it. The chat and VS
 * Code can each name a different one. The chat's wins, and what's known about
 * one folder is never kept for another.
 */
export function createOwnFolder() {
  /** @type {{ path?: string, projectPath?: string, projectName?: string, isWorktree?: boolean, branch?: string }} */
  let known = {};
  let isFromChat = false;
  const isKnown = (folder) => Boolean(known.path && folderKey(known.path) === folderKey(folder));

  return {
    get: () => known,
    /** @param {string | null | undefined} folder  Null when the chat no longer says. */
    chatIsIn(folder, branch) {
      isFromChat = Boolean(folder);
      if (!folder) return;
      if (!isKnown(folder)) known = { path: folder };
      if (branch) known = { ...known, branch };
    },
    /** Where the chat started. Only fills in what nothing else has said. */
    chatStartedIn(folder, branch) {
      if (folder && !known.path) known = { path: folder };
      if (folder && branch && !known.branch && isKnown(folder)) known = { ...known, branch };
    },
    hostSays({ workingDirectory, projectPath, project, isWorktree, branch }) {
      if (!workingDirectory || (isFromChat && !isKnown(workingDirectory))) return;
      if (!isKnown(workingDirectory)) known = { path: workingDirectory };
      known = {
        ...known,
        isWorktree: Boolean(isWorktree),
        ...(projectPath ? { projectPath } : {}),
        ...(project ? { projectName: project } : {}),
        ...(branch ? { branch } : {}),
      };
    },
  };
}

/**
 * What this chat made or looked at, as last read. A read that fails changes
 * nothing, so it can't empty what's saved.
 *
 * @param {object} deps
 * @param {() => Promise<CollaboratorAttachment[]>} deps.read
 * @param {(message: string) => void} [deps.log]
 */
export function createOwnAttachments({ read, log = console.error }) {
  /** @type {CollaboratorAttachment[] | undefined} */
  let known;
  let lastError;
  return {
    /** Undefined until it's been read. */
    get: () => known,
    /** Never throws. */
    async refresh() {
      try {
        known = await read();
        lastError = undefined;
      } catch (error) {
        if (error.message !== lastError) log(`noggin: couldn't read this chat's artifacts and references: ${error.message}`);
        lastError = error.message;
      }
    },
  };
}

/**
 * @param {object} deps
 * @param {() => CollaboratorStore} deps.getStore
 * @param {() => { id: string | null, host?: string, workspace?: string | null, worktree?: boolean, branch?: string | null, attachments?: CollaboratorAttachment[] }} deps.getChat
 *   This chat as known right now. No `host` or `attachments` until they're known.
 * @param {(message: string) => void} [deps.log]
 */
export function createOwnDetails({ getStore, getChat, log = console.error }) {
  let lastError;

  /** Never throws, and nothing waits for it: this mustn't get in the way of the chat. */
  async function save(id, changes) {
    try {
      await getStore().save(id, changes);
      lastError = undefined;
    } catch (error) {
      if (error.message !== lastError) log(`noggin: couldn't save what this chat is doing: ${error.message}`);
      lastError = error.message;
    }
  }

  /** What the host's own views would say about this chat. */
  const fromHost = ({ host, workspace, worktree, branch, attachments }) => (host && (workspace || attachments)
    ? {
      host,
      ...(workspace ? { workspace, ...(worktree === undefined ? {} : { worktree }), ...(branch ? { branch } : {}) } : {}),
      ...(attachments ? { attachments } : {}),
    }
    : null);

  return {
    /** @param {CollaboratorChanges} activity  What a tool call did. */
    used(activity) {
      const chat = getChat();
      if (chat.id) void save(chat.id, { ...activity, ...fromHost(chat) });
    },
    /** Call whenever the folder, branch, or attachments may have changed. Doesn't count as activity. */
    mayHaveChanged() {
      const chat = getChat();
      const changes = fromHost(chat);
      if (chat.id && changes) void save(chat.id, changes);
    },
  };
}
