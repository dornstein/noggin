// Keeps each collaborator archived exactly when its chat is.
//
// This copies the chat's current state rather than reacting to it changing, so
// it doesn't matter what changed it, how often, or whether noggin was running.
//
// A collaborator whose chat VS Code doesn't list is left alone, because that
// chat may belong to a command-line agent, another computer, or another copy
// of VS Code. Only a chat this process has seen open can be known to be deleted.
//
// Free of the Copilot SDK so it can be unit-tested directly.

import { normalizeHarness } from './vscode-bridge/chats.mjs';

const MAX_LOOKUPS = 12;
const CHAT_ID = /^agent:copilot\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

/** The collaborator a VS Code chat is on every noggin: `agent:<harness>/<hostChatId>`. */
export function collaboratorIdForHostChat(hostChat) {
  const id = hostChat?.hostChatId?.trim();
  return id ? `agent:${normalizeHarness(hostChat.harness) ?? 'copilot'}/${id}` : null;
}

/**
 * Save a chat on a noggin before it has used it. Changes nothing if it's there
 * already, or the noggin can't be written.
 *
 * @param {import('../engine/noggin-api.mjs').Noggin} noggin
 * @param {{ id: string, name?: string }} chat
 * @returns {Promise<boolean>} Whether it was added.
 */
export async function addCollaborator(noggin, { id, name }) {
  if (noggin.readOnly) return false;
  let added = false;
  await noggin.transact((doc) => {
    added = !doc.collaborators?.some((c) => c.id === id);
    return { ops: added ? [{ type: 'recordCollaborator', id, at: new Date().toISOString(), ...(name ? { name } : {}) }] : [] };
  });
  return added;
}

/**
 * @param {object} deps
 * @param {(hostSessionId: string) => Promise<object[] | null>} deps.lookUpSession
 *   Every chat of a session: [] when the session doesn't exist, null when VS Code couldn't say.
 * @param {(collaboratorIds: string[]) => void} [deps.onArchived]
 */
export function createCollaboratorSync({ lookUpSession, onArchived = () => {} }) {
  /** Collaborator id -> its chat, as VS Code last described it. */
  const chats = new Map();
  const deleted = new Set();
  const lookedUp = new Set();
  let looks = 0;
  /** `noggin + collaborator` -> the look that first found it archived with its chat open. */
  const wronglyArchived = new Map();

  function learn(found) {
    for (const chat of found) {
      const id = collaboratorIdForHostChat(chat);
      if (!id) continue;
      chats.set(id, chat);
      deleted.delete(id);
    }
  }

  /**
   * Take in the chats VS Code lists now. Open chats that it no longer lists
   * were archived with their session, or deleted, so those are looked up.
   *
   * @param {object[]} listed
   * @returns {Promise<object[]>} `listed`, and the ones that were looked up.
   */
  async function look(listed) {
    looks += 1;
    learn(listed);
    const listedIds = new Set(listed.map(collaboratorIdForHostChat));
    const missing = [...chats].filter(([id, chat]) => !chat.isArchived && !listedIds.has(id));
    const sessionIds = [...new Set(missing.map(([, chat]) => chat.hostSessionId))].slice(0, MAX_LOOKUPS);
    const results = await Promise.all(sessionIds.map(async (sessionId) => {
      const found = await lookUpSession(sessionId);
      if (!found) return [];
      const foundIds = new Set(found.map(collaboratorIdForHostChat));
      for (const [id, chat] of missing) {
        if (chat.hostSessionId !== sessionId || foundIds.has(id)) continue;
        chats.delete(id);
        deleted.add(id);
      }
      learn(found);
      return found;
    }));
    return [...listed, ...results.flat()];
  }

  /** Look up the chats of collaborators that VS Code hasn't listed, once each. */
  async function identify(noggin) {
    const unknown = (noggin.collaborators ?? [])
      .filter((c) => !chats.has(c.id) && !deleted.has(c.id) && !lookedUp.has(c.id) && CHAT_ID.test(c.id))
      .slice(0, MAX_LOOKUPS);
    await Promise.all(unknown.map(async ({ id }) => {
      lookedUp.add(id);
      learn(await lookUpSession(CHAT_ID.exec(id)[1]) ?? []);
    }));
  }

  /** What would make `collaborators` match their chats. */
  function changesFor(collaborators, location, titles) {
    const ops = [];
    for (const c of collaborators ?? []) {
      const chat = chats.get(c.id);
      const key = `${location}\0${c.id}`;
      const isArchived = c.archived === true;
      const isWronglyArchived = isArchived && chat?.isArchived === false;
      if (!isWronglyArchived) wronglyArchived.delete(key);
      if (!isArchived && (chat?.isArchived || deleted.has(c.id))) {
        ops.push({ type: 'archiveCollaborator', id: c.id, archived: true });
      } else if (isWronglyArchived) {
        // VS Code's answer may be from just before the chat was archived. The next one can't be.
        if (!wronglyArchived.has(key)) wronglyArchived.set(key, looks);
        else if (looks > wronglyArchived.get(key)) ops.push({ type: 'archiveCollaborator', id: c.id, archived: false });
      }
      const title = titles?.get(c.id);
      if (title && title !== c.name && !isArchived && !chat?.isArchived) {
        ops.push({ type: 'recordCollaborator', id: c.id, at: new Date().toISOString(), name: title });
      }
    }
    return ops;
  }

  /**
   * @param {import('../engine/noggin-api.mjs').Noggin} noggin
   * @param {ReadonlyMap<string, string>} [titles]  Collaborator id -> its chat's title.
   */
  async function copyTo(noggin, titles) {
    // Usually there's nothing to do, so look before taking the file's lock.
    if (changesFor(noggin.collaborators, noggin.location, titles).length === 0) return;
    let archived = [];
    await noggin.transact((doc) => {
      const ops = changesFor(doc.collaborators, noggin.location, titles);
      archived = ops.filter((op) => op.archived === true).map((op) => op.id);
      return { ops };
    });
    if (archived.length > 0) onArchived(archived);
  }

  return {
    look,
    identify,
    copyTo,
    /** A deleted chat's collaborator is archived once. After that it's one without a chat. */
    forgetDeleted: () => deleted.clear(),
    chatOf: (collaboratorId) => chats.get(collaboratorId),
  };
}
