// Saves what this chat is doing, for the canvases of every chat on this
// machine. Only its own: what VS Code says about other chats is never saved.
// See docs/plans/2026-12-live-chat-details-in-database.md.

import path from 'node:path';

/** @import { CollaboratorChanges, CollaboratorStore } from '../settings/src/collaborators.ts' */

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
 * @param {object} deps
 * @param {() => CollaboratorStore} deps.getStore
 * @param {() => { id: string | null, host?: string, workspace?: string | null, worktree?: boolean, branch?: string | null }} deps.getChat
 *   This chat as known right now. No `host` until it's known.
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

  const folder = ({ host, workspace, worktree, branch }) => (host && workspace
    ? { host, workspace, ...(worktree === undefined ? {} : { worktree }), ...(branch ? { branch } : {}) }
    : null);

  return {
    /** @param {CollaboratorChanges} activity  What a tool call did. */
    used(activity) {
      const chat = getChat();
      if (chat.id) void save(chat.id, { ...activity, ...folder(chat) });
    },
    /** Call whenever the folder or branch may have changed. Doesn't count as activity. */
    folderMayHaveChanged() {
      const chat = getChat();
      const changes = folder(chat);
      if (chat.id && changes) void save(chat.id, changes);
    },
  };
}
