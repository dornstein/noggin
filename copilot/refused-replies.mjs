// TEMPORARY: tells when VS Code would refuse an answer given from this chat, so
// the card can say so. It's here because of a bug in VS Code. Take it out when
// that's fixed:
//
//   https://github.com/microsoft/vscode/issues/351856
//
// Everything that belongs to it is tagged `vscode#351856`.
//
// WHAT GOES WRONG
//   A card can be answered from any chat's noggin panel. If the chat that asked
//   is another one, noggin sends it the answer with VS Code's `send_message`
//   tool. The tool says it was delivered, and then VS Code sometimes refuses to
//   start the turn. The question is gone from the noggin by then, and the chat
//   never hears the answer. All the user sees is "No sign this chat has started",
//   two minutes later. First seen on 28 Dec 2026, in VS Code 1.152.0-insider.
//
// WHY
//   VS Code ties a session to a GitHub account (its "credential principal") once
//   a message reaches it over a remote connection. From then on it refuses every
//   turn that comes without that account's credentials. `send_message` passes on
//   the credentials of the session it's called from, and a session that isn't
//   tied has none:
//
//     answered from    asked by      result
//     not tied         not tied      works
//     tied             not tied      works
//     tied             tied          works
//     not tied         tied          REFUSED
//
//   The tie belongs to the whole Host Session, so its nested chats share it, and
//   answering in the asking chat's own panel always works. Answers to a tool call
//   that's waiting (`wait`, `ask_user`), Done and Dismiss don't go through
//   `send_message`, so they work too.
//
// WHAT WE DO
//   Say so on the card, in place of the way to answer, and offer to open the chat
//   that asked. We check again when an answer is sent, before the question is
//   taken down, so one is never lost.
//   We decided against getting the answer there another way, such as the asking
//   chat picking it up from state.db: that's a lot to build and keep reliable for
//   a bug that isn't ours. (A message that steers a turn already underway gets
//   past VS Code's check, but the chat that asked has usually stopped to wait.)
//
// HOW WE CAN TELL
//   No tool says it. But VS Code saves the tie in the session's own database, as
//   the key `vscode.credentialPrincipal`. That's private to VS Code, so:
//   - We only look whether the key is there, never at its value. Two sessions
//     tied to different accounts would therefore look fine here.
//   - It can move or change at any time. Whenever we can't tell, we say nothing,
//     and answering works as it would without this file.
//
// WHEN TO TAKE IT OUT
//   When the issue is closed and the fix is in the VS Code versions people use,
//   Stable as well as Insiders. Don't leave it in: we can't tell that VS Code is
//   fixed, so we'd be blocking answers that would work.
//   To check a fix, make `isRefused` return false. Find a tied session: one with
//   the key in its database. (Ours seems to have been tied by a message sent to it
//   from outside VS Code, as the GitHub mobile app does.) Have it ask something
//   with noggin_notify, and answer from the noggin panel of a session that isn't
//   tied. If it starts on the answer, it's fixed.
//   Then delete this file and its test, `ui/src/internal/RefusedReplyNotice.tsx`,
//   and what `git grep "vscode#351856"` finds.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { extractHostSessionId } from './vscode-bridge/chats.mjs';

/** Where VS Code, on this kind of machine or in a remote window, may keep its sessions. */
function defaultSessionRoots() {
  const home = os.homedir();
  const appData = process.platform === 'win32' ? process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming')
    : process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support')
      : process.env.XDG_CONFIG_HOME ?? path.join(home, '.config');
  return [
    path.join(appData, 'Code - Insiders'),
    path.join(appData, 'Code'),
    path.join(home, '.vscode-server-insiders', 'data'),
    path.join(home, '.vscode-server', 'data'),
  ].map((dir) => path.join(dir, 'agentSessionData'));
}

/** Whether a session is tied to an account, or undefined if we can't tell. */
function readIsTied(root, hostSessionId) {
  let db;
  try {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    db = new DatabaseSync(path.join(root, hostSessionId, 'session.db'), { readOnly: true });
    return db.prepare("SELECT 1 FROM session_metadata WHERE key = 'vscode.credentialPrincipal'").get() !== undefined;
  } catch {
    return undefined;
  } finally {
    db?.close();
  }
}

/**
 * @param {object} deps
 * @param {() => string | undefined} deps.getHostSessionId  The session this chat is in, once it's known.
 * @param {(collaboratorId: string) => string | null} [deps.findChatLink]
 * @param {string[]} [deps.sessionRoots]
 */
export function createRefusedReplies({ getHostSessionId, findChatLink = () => null, sessionRoots = defaultSessionRoots() }) {
  /** Answers for one moment: it asks VS Code's files about each session once. */
  function snapshot() {
    const own = getHostSessionId();
    // The other chats are in the same VS Code as this one.
    const root = own && sessionRoots.find((dir) => fs.existsSync(path.join(dir, own, 'session.db')));
    const tied = new Map();
    const isTied = (id) => {
      if (!tied.has(id)) tied.set(id, readIsTied(root, id));
      return tied.get(id);
    };
    return (chatLink) => {
      const target = extractHostSessionId(chatLink);
      if (!root || !target || target === own) return false;
      return isTied(own) === false && isTied(target) === true;
    };
  }

  function mark(cards) {
    const isRefused = snapshot();
    return cards.map((card) => (
      card.kind !== 'running' && !card.wait && isRefused(card.sessionLink ?? findChatLink(card.collaboratorId))
        ? { ...card, replyRefused: true }
        : card
    ));
  }

  /**
   * The same cards, with the ones VS Code would refuse an answer to marked
   * `replyRefused`. That's never saved: it depends on which chat is looking.
   *
   * @template {{ list: () => object[], onDidChange: (listener: (cards: object[]) => void) => () => void }} T
   * @param {T} source
   * @returns {T & { recheck: () => void }}
   */
  function markCards(source) {
    const listeners = new Set();
    const refusedIn = (cards) => cards.filter((card) => card.replyRefused).map((card) => card.id).join();
    let toldRefused = '';
    const markToTell = (cards) => {
      const marked = mark(cards);
      toldRefused = refusedIn(marked);
      return marked;
    };
    return {
      ...source,
      list: () => mark(source.list()),
      onDidChange: (listener) => {
        listeners.add(listener);
        const stop = source.onDidChange((cards) => listener(markToTell(cards)));
        return () => {
          listeners.delete(listener);
          stop();
        };
      },
      /** A session can be tied, or this one become known, while its cards stay the same. */
      recheck: () => {
        if (listeners.size === 0) return;
        const before = toldRefused;
        const cards = markToTell(source.list());
        if (toldRefused !== before) for (const listener of listeners) listener(cards);
      },
    };
  }

  return {
    /** Whether VS Code would refuse a message sent from this chat to that one. */
    isRefused: (chatLink) => snapshot()(chatLink),
    markCards,
  };
}
