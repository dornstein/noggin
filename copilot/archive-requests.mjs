// Chats waiting for another chat's noggin to archive them
// (`~/.noggin/archive-requests.json`, or `$NOGGIN_HOME/archive-requests.json`).
//
// Kept apart from notifications.json: a chat still running an older noggin
// rewrites that file without the fields it doesn't know.

import fs from 'node:fs';
import path from 'node:path';

import { withFileLock } from '../settings/src/file-lock.ts';
import {
  defaultNotificationsPath,
  readFileWithRetry,
  writeAtomicSync,
} from '../settings/src/notifications-file-store.ts';

const FORMAT = 'noggin-archive-requests';
const VERSION = 1;
const LOCK_TIMEOUT_MS = 10_000;
const POLL_MS = 1_000;

/**
 * @typedef {object} ArchiveRequest
 * @property {string} id
 * @property {string} chat  Link of the chat to archive.
 * @property {string} [collaboratorId]
 * @property {string} [nogginUri]
 * @property {number} requestedAt
 * @property {string} requestedBy  Conversation id of the noggin that asked.
 * @property {string[]} refusedBy  Noggins that can't archive it, starting with the one that asked.
 * @property {{ by: string, at: number }} [claim]  The noggin working on it.
 * @property {boolean} [done]  Archived or cancelled; only the helper is left to delete.
 * @property {{ link?: string, at: number, refusedBy?: string[] }} [helper]
 */

export function defaultArchiveRequestsPath(env = process.env) {
  return path.join(path.dirname(defaultNotificationsPath(env)), 'archive-requests.json');
}

function parse(text) {
  if (text === null) return [];
  const doc = JSON.parse(text);
  if (doc?.format !== FORMAT || doc.version !== VERSION || !Array.isArray(doc.requests)) return [];
  return doc.requests.filter((r) => typeof r?.id === 'string' && typeof r.chat === 'string' && Number.isFinite(r.requestedAt) && Array.isArray(r.refusedBy));
}

export function openArchiveRequestStore({ path: filePath = defaultArchiveRequestsPath(), onError = () => {} } = {}) {
  const fileName = path.basename(filePath);
  const listeners = new Set();
  let watcher;
  let pollTimer;
  let lastSeen;

  const fingerprint = () => {
    const stat = fs.statSync(filePath, { throwIfNoEntry: false });
    return stat ? `${stat.ino}:${stat.size}:${stat.mtimeMs}` : '';
  };
  const check = () => {
    let now;
    try { now = fingerprint(); } catch { return; }
    if (now === lastSeen) return;
    lastSeen = now;
    for (const listener of listeners) listener();
  };

  return {
    /** @returns {ArchiveRequest[]} */
    list() {
      try {
        return parse(readFileWithRetry(filePath));
      } catch (error) {
        onError(error);
        return [];
      }
    },
    /**
     * One locked read-modify-write. `change` gets the requests and returns
     * `{ requests, result }`; nothing is written if it returns the same array.
     */
    mutate(change) {
      return withFileLock(filePath, () => {
        const before = parse(readFileWithRetry(filePath));
        const { requests, result } = change(before);
        if (requests !== before) {
          writeAtomicSync(filePath, `${JSON.stringify({ format: FORMAT, version: VERSION, requests }, null, 2)}\n`);
        }
        return result;
      }, LOCK_TIMEOUT_MS);
    },
    onDidChange(listener) {
      listeners.add(listener);
      if (!pollTimer) {
        lastSeen = fingerprint();
        try {
          fs.mkdirSync(path.dirname(filePath), { recursive: true });
          watcher = fs.watch(path.dirname(filePath), (_event, name) => {
            if (!name || name.toString() === fileName) check();
          });
          watcher.on('error', onError);
          watcher.unref();
        } catch (error) {
          onError(error);
        }
        // Not every file system reports changes.
        pollTimer = setInterval(check, POLL_MS);
        pollTimer.unref();
      }
      return {
        dispose() {
          listeners.delete(listener);
          if (listeners.size > 0) return;
          clearInterval(pollTimer);
          pollTimer = undefined;
          watcher?.close();
          watcher = undefined;
        },
      };
    },
  };
}
