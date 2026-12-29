// What every noggin process on this machine shares besides settings: cards,
// what each chat has open, chats waiting to be archived, and what each
// collaborator is doing. One SQLite file, `~/.noggin/state.db`, or in
// `$NOGGIN_HOME`. The design is in
// docs/plans/2026-12-reliable-saving.md, under "The database"; the step
// numbers here are the ones there.
//
// Node only: import it from `@noggin/settings/state-db`. Noggins appear here
// only as URIs, never as paths.
//
// Nothing but SQLite may open the file. On Mac and Linux, closing it anywhere
// else in the process drops SQLite's locks.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  isBusy,
  isCantOpen,
  isDamaged,
  openDatabase,
  pause,
  takeTurn,
  type SqliteDatabase,
} from '../../engine/providers/sqlite.mjs';
import {
  applyCollaboratorChanges,
  type CollaboratorDetails,
  type CollaboratorStore,
} from './collaborators.ts';
import { isNogginUri } from './normalize.ts';
import {
  applyDismissNotifications,
  applyPatchNotificationIdentity,
  applyPostNotification,
  emptyNotificationsDocument,
  filterNotifications,
  NOTIFICATIONS_FORMAT,
  NOTIFICATIONS_VERSION,
  sanitizeNotificationsDocument,
  type NotificationDisposable,
  type NotificationsDocument,
  type NotificationStore,
} from './notifications.ts';

const LAYOUT_VERSION = 1;
const LAYOUT = `
  CREATE TABLE cards (id TEXT PRIMARY KEY, card TEXT NOT NULL) STRICT;
  CREATE TABLE chats (
    conversation TEXT PRIMARY KEY,
    noggin_uri   TEXT,
    opened_at    INTEGER,
    host_chat    TEXT,
    host_session TEXT,
    is_main      INTEGER
  ) STRICT;
  CREATE TABLE archive_requests (id TEXT PRIMARY KEY, request TEXT NOT NULL) STRICT;
  CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT;
  PRAGMA user_version = ${LAYOUT_VERSION};
`;

/**
 * Added after version 1 was in use. The first save makes it: with a new version
 * number, noggins that don't know the table would refuse the whole database.
 */
const COLLABORATORS_LAYOUT = 'CREATE TABLE IF NOT EXISTS collaborators (id TEXT PRIMARY KEY, details TEXT NOT NULL) STRICT';

const BUSY_TIMEOUT_MS = 30_000;
const POLL_MS = 250;
/** How long Windows can refuse access for reasons that pass, such as a virus scan. */
const DENIED_GRACE_MS = 1000;
const WINDOWS_PASSING_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

/**
 * `code` is one of:
 * - `busy`: other processes kept it busy for too long
 * - `damaged`: it isn't a database noggin can read, or has a different layout
 * - `unusable`: it can't be opened or written
 * - `closed`: this process has closed it
 */
export class StateDbError extends Error {
  readonly code: 'busy' | 'damaged' | 'unusable' | 'closed';

  constructor(code: StateDbError['code'], message: string, cause?: unknown) {
    super(message, cause ? { cause } : undefined);
    this.name = 'StateDbError';
    this.code = code;
  }
}

/** A chat waiting for another chat's noggin to archive it. */
export interface ArchiveRequest {
  readonly id: string;
  /** Link of the chat to archive. */
  readonly chat: string;
  readonly collaboratorId?: string;
  readonly nogginUri?: string;
  readonly requestedAt: number;
  /** Conversation id of the noggin that asked. */
  readonly requestedBy: string;
  /** Noggins that can't archive it, starting with the one that asked. */
  readonly refusedBy: readonly string[];
  /** The noggin working on it. */
  readonly claim?: { readonly by: string; readonly at: number };
  /** Archived or cancelled; only the helper is left to delete. */
  readonly done?: boolean;
  readonly helper?: { readonly link?: string; readonly at: number; readonly refusedBy?: readonly string[] };
}

export interface ArchiveRequestStore {
  list(): ArchiveRequest[];
  /** One all-or-nothing change. Return the same `requests` to change nothing. */
  mutate<T>(change: (requests: ArchiveRequest[]) => { requests: ArchiveRequest[]; result: T }): Promise<T>;
  onDidChange(listener: () => void): NotificationDisposable;
}

/** What a chat has open, and which VS Code chat it is. */
export interface ChatRecord {
  /** `''`: the user closed it. Null: it has never had one open. */
  readonly nogginUri: string | null;
  readonly openedAt: number | null;
  /** These three are null until noggin finds out. */
  readonly hostChatId: string | null;
  readonly hostSessionId: string | null;
  readonly isMain: boolean | null;
}

export interface ChatStore {
  /** Null if the chat has no row, or it hasn't been read yet. */
  read(): ChatRecord | null;
  /** Reads it, waiting if other processes are busy. Fails if it can't be read in time. */
  whenRead(timeoutMs?: number): Promise<ChatRecord | null>;
  /** `''` when the user closes it. */
  setNoggin(uri: string): Promise<void>;
  /**
   * For a chat that's opening the panel. Keeps what it has open, or that the
   * user closed it. Otherwise opens what its session's main chat has open, or
   * else the fallback. Returns what's open now.
   */
  setFirstNoggin(opts: { hostSessionId?: string | null; fallbackUri?: string | null; timeoutMs?: number }): Promise<string | null>;
  /** Only for what noggin has found out, never a guess. */
  setHostChat(chat: { hostChatId: string; hostSessionId: string; isMain: boolean }): Promise<void>;
  onDidChange(listener: (chat: ChatRecord | null) => void): NotificationDisposable;
}

export interface CardStore extends NotificationStore {
  /** Reads the cards, waiting if other processes are busy. Fails if they can't be read in time. */
  whenRead(timeoutMs?: number): Promise<void>;
}

export interface StateDb {
  readonly path: string;
  readonly cards: CardStore;
  readonly archiveRequests: ArchiveRequestStore;
  readonly collaborators: CollaboratorStore;
  chat(conversation: string): ChatStore;
  dispose(): void;
}

export interface StateDbOptions {
  /** Default: {@link defaultStateDbPath}. */
  path?: string;
  /** Called when a read fails for another reason than being busy. Reads give what was last read. */
  onError?: (error: Error) => void;
  /** How long a change can take, from when it's asked for. It waits while other processes are busy. Default: 30 s. */
  busyTimeoutMs?: number;
}

/** `$NOGGIN_HOME/state.db`, or `~/.noggin/state.db`. */
export function defaultStateDbPath(env: Record<string, string | undefined> = process.env): string {
  const home = env.NOGGIN_HOME?.trim() || path.join(os.homedir(), '.noggin');
  return path.resolve(home, 'state.db');
}

const now = () => performance.now();

/** Changes when the file is replaced by another. Null when there's none. */
function fileId(file: string): string | null {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.dev}:${stat.ino}` : null;
}

// ── Tables ──────────────────────────────────────────────────────────────────

/** Some rows, as the rest of noggin sees them. */
interface Table<S> {
  readonly empty: S;
  read(db: SqliteDatabase): S;
  /** Write the rows that differ. */
  write(db: SqliteDatabase, before: S, after: S): void;
  /** What listeners are told about. */
  visible(state: S): unknown;
}

function parseJson(text: unknown): unknown {
  try { return JSON.parse(String(text)); } catch { return null; }
}

/** Rows the change didn't touch keep their text, with any fields this noggin doesn't know. */
function writeJsonRows(
  db: SqliteDatabase,
  { table, column }: { table: string; column: string },
  before: readonly { readonly id: string }[],
  after: readonly { readonly id: string }[],
): void {
  const old = new Map(before.map((row) => [row.id, JSON.stringify(row)]));
  const put = db.prepare(`INSERT INTO ${table} (id, ${column}) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET ${column} = excluded.${column}`);
  for (const row of after) {
    const text = JSON.stringify(row);
    if (old.get(row.id) !== text) put.run(row.id, text);
    old.delete(row.id);
  }
  const remove = db.prepare(`DELETE FROM ${table} WHERE id = ?`);
  for (const id of old.keys()) remove.run(id);
}

const cardsTable: Table<NotificationsDocument> = {
  empty: emptyNotificationsDocument(),
  read: (db) => sanitizeNotificationsDocument({
    format: NOTIFICATIONS_FORMAT,
    version: NOTIFICATIONS_VERSION,
    seq: db.prepare("SELECT value FROM counters WHERE name = 'cards'").get()?.value,
    notifications: db.prepare('SELECT id, card FROM cards').all()
      .map(({ id, card }) => ({ ...(parseJson(card) as object | null), id })),
  }),
  write(db, before, after) {
    writeJsonRows(db, { table: 'cards', column: 'card' }, before.notifications, after.notifications);
    if (after.seq !== before.seq) {
      db.prepare("INSERT INTO counters (name, value) VALUES ('cards', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(after.seq);
    }
  },
  visible: (doc) => doc.notifications,
};

function isArchiveRequest(raw: unknown): raw is ArchiveRequest {
  const r = raw as Partial<ArchiveRequest> | null;
  return typeof r?.id === 'string' && typeof r.chat === 'string' && Number.isFinite(r.requestedAt) && Array.isArray(r.refusedBy);
}

const archiveRequestsTable: Table<ArchiveRequest[]> = {
  empty: [],
  read: (db) => db.prepare('SELECT id, request FROM archive_requests ORDER BY rowid').all()
    .map(({ id, request }) => ({ ...(parseJson(request) as object | null), id }))
    .filter(isArchiveRequest),
  write: (db, before, after) => writeJsonRows(db, { table: 'archive_requests', column: 'request' }, before, after),
  visible: (requests) => requests,
};

function isCollaboratorDetails(raw: unknown): raw is CollaboratorDetails {
  const r = raw as Partial<CollaboratorDetails> | null;
  return typeof r?.id === 'string' && Number.isFinite(Date.parse(String(r.seenAt)));
}

const collaboratorsTable: Table<readonly CollaboratorDetails[]> = {
  empty: [],
  read(db) {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'collaborators'").get()) return [];
    return db.prepare('SELECT id, details FROM collaborators ORDER BY rowid').all()
      .map(({ id, details }) => ({ ...(parseJson(details) as object | null), id }))
      .filter(isCollaboratorDetails);
  },
  write(db, before, after) {
    db.exec(COLLABORATORS_LAYOUT);
    writeJsonRows(db, { table: 'collaborators', column: 'details' }, before, after);
  },
  visible: (collaborators) => collaborators,
};

const NEW_CHAT: ChatRecord = { nogginUri: null, openedAt: null, hostChatId: null, hostSessionId: null, isMain: null };

const chatTable = (conversation: string): Table<ChatRecord | null> => ({
  empty: null,
  read(db) {
    const row = db.prepare('SELECT * FROM chats WHERE conversation = ?').get(conversation);
    if (!row) return null;
    return {
      nogginUri: row.noggin_uri as string | null,
      openedAt: row.opened_at as number | null,
      hostChatId: row.host_chat as string | null,
      hostSessionId: row.host_session as string | null,
      isMain: row.is_main === null ? null : row.is_main === 1,
    };
  },
  write(db, before, after) {
    if (!after || JSON.stringify(before) === JSON.stringify(after)) return;
    db.prepare(`
      INSERT INTO chats (conversation, noggin_uri, opened_at, host_chat, host_session, is_main) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (conversation) DO UPDATE SET noggin_uri = excluded.noggin_uri, opened_at = excluded.opened_at,
        host_chat = excluded.host_chat, host_session = excluded.host_session, is_main = excluded.is_main
    `).run(
      conversation, after.nogginUri, after.openedAt, after.hostChatId, after.hostSessionId,
      after.isMain === null ? null : Number(after.isMain),
    );
  },
  visible: (chat) => chat,
});

/** A table, as this process last read it. */
interface View<S> {
  readonly table: Table<S>;
  readonly listeners: Set<(state: S) => void>;
  /** What was last read. */
  last: S;
  /** What listeners were last told, as JSON. Null when they've been told nothing. */
  told: string | null;
  /** The last error reported, until a read works again. */
  reported: string | null;
}

// ── The file ────────────────────────────────────────────────────────────────

/** Open the machine's shared state. The file needn't exist yet. */
export function openStateDb({ path: givenPath, onError = () => {}, busyTimeoutMs = BUSY_TIMEOUT_MS }: StateDbOptions = {}): StateDb {
  const file = path.resolve(givenPath ?? defaultStateDbPath());
  const views = new Set<View<unknown>>();
  const chats = new Map<string, ChatStore>();
  let connection: { readonly db: SqliteDatabase; readonly id: string | null } | null = null;
  /** SQLite's count of other processes' changes, as of the last time every listener was up to date. */
  let seenVersion: unknown = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let isDisposed = false;

  function disconnect(): void {
    if (!connection) return;
    const { db } = connection;
    connection = null;
    seenVersion = null;
    try { db.close(); } catch { /* there's nothing left to do with it */ }
  }

  /** Null if there's no file, unless `create` is set. */
  function connect({ create = false } = {}): SqliteDatabase | null {
    if (isDisposed) throw new StateDbError('closed', `noggin has closed ${file}.`);
    let id = fileId(file);
    if (connection && connection.id === id) return connection.db;
    disconnect();
    if (id === null) {
      if (!create) return null;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      try { fs.closeSync(fs.openSync(file, 'wx', 0o600)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
      id = fileId(file);
    }
    connection = { db: openDatabase(file), id };
    return connection.db;
  }

  /** False if it's new and has no tables yet. */
  function hasLayout(db: SqliteDatabase): boolean {
    const version = db.prepare('PRAGMA user_version').get()?.user_version;
    if (version === LAYOUT_VERSION) return true;
    if (version === 0 && db.prepare('SELECT count(*) AS n FROM sqlite_schema').get()?.n === 0) return false;
    throw startAgain(`it has a different layout (${String(version)}, and this noggin uses ${LAYOUT_VERSION})`);
  }

  function startAgain(why: string, cause?: unknown): StateDbError {
    return new StateDbError('damaged', `noggin can't use ${file}: ${why}. Close noggin everywhere (every chat and app), then delete that file. Your noggins and settings aren't in it.`, cause);
  }

  function explain(error: unknown): Error {
    if (error instanceof StateDbError) return error;
    if (isDamaged(error)) return startAgain("it's damaged", error);
    const reason = error instanceof Error ? error.message : String(error);
    return new StateDbError('unusable', `noggin can't use ${file}: ${reason}`, error);
  }

  const tooBusy = (ms: number) => new StateDbError('busy', `Other noggin processes have kept ${file} busy for ${Math.round(ms / 1000)} seconds.`);

  // ── Reading ──

  /** Throws if it's busy or can't be used. */
  function readNow<S>(view: View<S>): S {
    // Called by a change, which mustn't be interrupted by a transaction of its own.
    if (connection?.db.isTransaction) return view.table.read(connection.db);
    let state = view.table.empty;
    try {
      const db = connect();
      if (db) {
        db.exec('BEGIN');
        try {
          if (hasLayout(db)) state = view.table.read(db);
        } finally {
          if (db.isTransaction) db.exec('ROLLBACK');
        }
      }
    } catch (error) {
      if (!isBusy(error)) disconnect();
      throw error;
    }
    view.last = state;
    view.reported = null;
    return state;
  }

  /** What's in it now, or what was last read if that can't be told. */
  function read<S>(view: View<S>): S {
    try {
      return readNow(view);
    } catch (error) {
      if (!isBusy(error)) reportOnce(view, explain(error));
      return view.last;
    }
  }

  function reportOnce(view: View<any>, error: Error): void {
    const isNews = ![...views].some((v) => v.reported === error.message);
    view.reported = error.message;
    if (isNews && !isDisposed) onError(error);
  }

  async function readWhenFree<S>(view: View<S>, timeoutMs = busyTimeoutMs): Promise<S> {
    const deadline = now() + timeoutMs;
    for (;;) {
      try {
        return readNow(view);
      } catch (error) {
        if (!isBusy(error)) throw explain(error);
        if (now() >= deadline) throw tooBusy(timeoutMs);
      }
      await pause();
    }
  }

  // ── Changing ──

  /**
   * Steps 1 and 2, then `work` in a transaction nobody else can read or write
   * during. Nothing may be awaited between the two: this process's own reads use
   * the same connection.
   */
  async function whenLocked<T>(timeoutMs: number, deadline: number, work: (db: SqliteDatabase) => T): Promise<T> {
    let deniedSince: number | null = null;
    for (;;) {
      if (now() >= deadline) throw tooBusy(timeoutMs);
      let locked: SqliteDatabase | null = null;
      try {
        const db = connect({ create: true })!;
        db.exec('BEGIN EXCLUSIVE');
        if (fileId(file) === connection!.id) {
          if (!hasLayout(db)) db.exec(LAYOUT);
          locked = db;
        } else {
          disconnect();
        }
      } catch (error) {
        if (!isBusy(error)) {
          disconnect();
          deniedSince ??= now();
          const mayPass = process.platform === 'win32'
            && (isCantOpen(error) || WINDOWS_PASSING_CODES.has((error as NodeJS.ErrnoException).code ?? ''));
          if (!mayPass || now() - deniedSince >= DENIED_GRACE_MS) throw explain(error);
        }
      }
      if (locked && now() < deadline) return work(locked);
      if (locked) undo(locked);
      await pause(file);
    }
  }

  function undo(db: SqliteDatabase): void {
    try { if (db.isTransaction) db.exec('ROLLBACK'); } catch { disconnect(); }
  }

  /** Changes are made in the order they're asked for. `change` returns the same state to change nothing. */
  async function mutate<S, T>(
    view: View<S>,
    change: (state: S, db: SqliteDatabase) => { state: S; result: T },
    timeoutMs = busyTimeoutMs,
  ): Promise<T> {
    const deadline = now() + timeoutMs;
    const endTurn = await takeTurn(file, deadline);
    if (!endTurn) throw tooBusy(timeoutMs);
    try {
      return await whenLocked(timeoutMs, deadline, (db) => makeChange(db, view, change));
    } finally {
      endTurn();
    }
  }

  function makeChange<S, T>(db: SqliteDatabase, view: View<S>, change: (state: S, db: SqliteDatabase) => { state: S; result: T }): T {
    let outcome: { state: S; result: T };
    let before: S;
    try {
      before = view.table.read(db); // 3
    } catch (error) {
      undo(db);
      disconnect();
      throw explain(error);
    }
    try {
      outcome = change(before, db);
    } catch (error) {
      undo(db);
      throw error;
    }
    try {
      if (outcome.state !== before) view.table.write(db, before, outcome.state);
      db.exec('COMMIT'); // 4
    } catch (error) {
      undo(db);
      disconnect();
      throw explain(error);
    }
    view.last = outcome.state; // 5
    tell(view, outcome.state);
    return outcome.result;
  }

  // ── Listening ──

  function tell<S>(view: View<S>, state: S): void {
    if (view.listeners.size === 0) return;
    const json = JSON.stringify(view.table.visible(state));
    if (json === view.told) return;
    view.told = json;
    for (const listener of [...view.listeners]) {
      try { listener(state); } catch (error) { onError(error instanceof Error ? error : new Error(String(error))); }
    }
  }

  function poll(): void {
    let version: unknown = null;
    try {
      // Noted before reading, so a change made meanwhile is found next time.
      version = connect()?.prepare('PRAGMA data_version').get()?.data_version ?? 'no file';
      if (version === seenVersion) return;
    } catch (error) {
      if (isBusy(error)) return;
      disconnect();
    }
    let isUpToDate = version !== null;
    for (const view of views) {
      if (view.listeners.size === 0) continue;
      try {
        tell(view, readNow(view));
      } catch (error) {
        isUpToDate = false;
        if (!isBusy(error)) reportOnce(view, explain(error));
      }
    }
    if (isUpToDate) seenVersion = version;
  }

  function listen<S>(view: View<S>, listener: (state: S) => void): NotificationDisposable {
    if (view.listeners.size === 0) {
      try {
        view.told = JSON.stringify(view.table.visible(readNow(view)));
      } catch (error) {
        // Whatever the first read that works finds is news.
        view.told = null;
        seenVersion = null;
        if (!isBusy(error)) reportOnce(view, explain(error));
      }
    }
    view.listeners.add(listener);
    if (!pollTimer && !isDisposed) {
      pollTimer = setInterval(poll, POLL_MS);
      pollTimer.unref();
    }
    return {
      dispose() {
        view.listeners.delete(listener);
        stopPollingIfIdle();
      },
    };
  }

  function stopPollingIfIdle(): void {
    if (!pollTimer || [...views].some((view) => view.listeners.size > 0)) return;
    clearInterval(pollTimer);
    pollTimer = null;
  }

  function viewOf<S>(table: Table<S>): View<S> {
    const view: View<S> = { table, listeners: new Set(), last: table.empty, told: null, reported: null };
    views.add(view as View<unknown>);
    return view;
  }

  // ── What the rest of noggin uses ──

  const cardsView = viewOf(cardsTable);
  const mutateCards = <T>(change: (doc: NotificationsDocument) => { doc: NotificationsDocument; result: T }): Promise<T> => (
    mutate(cardsView, (before) => {
      const { doc, result } = change(before);
      if (doc === before) return { state: before, result };
      const after = sanitizeNotificationsDocument(doc);
      const alreadyThere = new Set(before.notifications.map((n) => n.nogginUri));
      for (const { nogginUri } of after.notifications) {
        if (!alreadyThere.has(nogginUri)) requireNogginUri(nogginUri);
      }
      return { state: after, result };
    })
  );

  const cards: CardStore = {
    list: (filter) => filterNotifications(read(cardsView).notifications, filter),
    get: (id) => read(cardsView).notifications.find((n) => n.id === id) ?? null,
    post: (input) => mutateCards((doc) => {
      const { doc: next, notification } = applyPostNotification(doc, input);
      return { doc: next, result: notification };
    }),
    dismiss: (input) => mutateCards((doc) => {
      const { doc: next, dismissedIds } = applyDismissNotifications(doc, input);
      return { doc: next, result: { dismissedIds } };
    }),
    patchIdentity: (input) => mutateCards((doc) => {
      const { doc: next, updatedIds } = applyPatchNotificationIdentity(doc, input);
      return { doc: next, result: { updatedIds } };
    }),
    mutate: mutateCards,
    onDidChange: (listener) => listen(cardsView, (doc) => listener([...doc.notifications])),
    async whenRead(timeoutMs) { await readWhenFree(cardsView, timeoutMs); },
    dispose() {
      cardsView.listeners.clear();
      stopPollingIfIdle();
    },
  };

  const requestsView = viewOf(archiveRequestsTable);
  const archiveRequests: ArchiveRequestStore = {
    list: () => [...read(requestsView)],
    mutate: (change) => mutate(requestsView, (before) => {
      const { requests, result } = change(before);
      return { state: requests, result };
    }),
    onDidChange: (listener) => listen(requestsView, () => listener()),
  };

  const collaboratorsView = viewOf(collaboratorsTable);
  let savesUnderway = 0;
  const collaborators: CollaboratorStore = {
    list: () => [...read(collaboratorsView)],
    async save(id, changes) {
      if (changes.reading) requireNogginUri(changes.reading.nogginUri);
      const apply = (rows: readonly CollaboratorDetails[]) => applyCollaboratorChanges(rows, id, changes);
      if (savesUnderway === 0) {
        const rows = read(collaboratorsView);
        if (apply(rows) === rows) return;
      }
      savesUnderway += 1;
      try {
        await mutate(collaboratorsView, (rows) => ({ state: apply(rows), result: undefined }));
      } finally {
        savesUnderway -= 1;
      }
    },
    onDidChange: (listener) => listen(collaboratorsView, () => listener()),
  };

  function openChat(conversation: string): ChatStore {
    const view = viewOf(chatTable(conversation));
    const withNoggin = (chat: ChatRecord | null, uri: string): ChatRecord => {
      if (chat?.nogginUri === uri) return chat;
      return { ...(chat ?? NEW_CHAT), nogginUri: uri, openedAt: Date.now() };
    };
    return {
      read: () => read(view),
      whenRead: (timeoutMs) => readWhenFree(view, timeoutMs),
      async setNoggin(uri) {
        if (uri !== '') requireNogginUri(uri);
        await mutate(view, (chat) => ({ state: withNoggin(chat, uri), result: undefined }));
      },
      async setFirstNoggin({ hostSessionId = null, fallbackUri = null, timeoutMs }) {
        if (fallbackUri) requireNogginUri(fallbackUri);
        return mutate(view, (chat, db) => {
          if (chat && chat.nogginUri !== null) return { state: chat, result: chat.nogginUri };
          const main = db.prepare(`
            SELECT noggin_uri FROM chats
            WHERE host_session = ? AND is_main = 1 AND noggin_uri <> '' AND conversation <> ?
            ORDER BY opened_at DESC LIMIT 1
          `).get(hostSessionId ?? chat?.hostSessionId ?? null, conversation);
          const uri = (main?.noggin_uri as string | undefined) ?? fallbackUri;
          return { state: uri ? withNoggin(chat, uri) : chat, result: uri || null };
        }, timeoutMs);
      },
      async setHostChat({ hostChatId, hostSessionId, isMain }) {
        const isSame = (chat: ChatRecord | null) => chat?.hostChatId === hostChatId
          && chat.hostSessionId === hostSessionId && chat.isMain === isMain;
        if (isSame(read(view))) return;
        await mutate(view, (chat) => ({
          state: isSame(chat) ? chat : { ...(chat ?? NEW_CHAT), hostChatId, hostSessionId, isMain },
          result: undefined,
        }));
      },
      onDidChange: (listener) => listen(view, listener),
    };
  }

  return {
    path: file,
    cards,
    archiveRequests,
    collaborators,
    chat(conversation) {
      let chat = chats.get(conversation);
      if (!chat) {
        chat = openChat(conversation);
        chats.set(conversation, chat);
      }
      return chat;
    },
    dispose() {
      isDisposed = true;
      for (const view of views) view.listeners.clear();
      stopPollingIfIdle();
      disconnect();
    },
  };
}

function requireNogginUri(uri: string): void {
  if (!isNogginUri(uri)) throw new Error(`a noggin's URI is needed here, not '${uri}'`);
}
