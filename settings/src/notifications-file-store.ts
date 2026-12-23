// Machine-wide file-backed NotificationStore (`~/.noggin/notifications.json`,
// or `$NOGGIN_HOME/notifications.json`) shared across all local noggin hosts
// (Copilot extension, Electron desktop, MCP server, CLI).
//
// Concurrency & ordering guarantees:
//   1. In-process strict FIFO promise queue (`enqueue`) so rapid local calls
//      never reorder or interleave.
//   2. Cross-process advisory directory lock (`withFileLock`, 10s timeout +
//      stale-PID reclamation) wrapping read -> mutate -> seq++ -> atomic write,
//      so parallel agents in separate processes never clobber each other.
//   3. Strict monotonic `seq` on the document and every notification guarantees
//      total ordering even when multiple processes write within the same ms.
//   4. Durable atomic writes (`fsyncSync` on a unique temp file + Windows-safe
//      `renameWithRetry` on transient EPERM/EBUSY/EACCES) and `readFileWithRetry`.
//   5. Live cross-process watching via `fs.watch` + low-overhead `statSync`
//      fallback poll so external notifications arrive promptly on all OSes.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { withFileLock } from './file-lock.ts';
import {
  applyDismissNotifications,
  applyPatchNotificationIdentity,
  applyPostNotification,
  emptyNotificationsDocument,
  filterNotifications,
  sanitizeNotificationsDocument,
  type DismissNotificationInput,
  type ListNotificationsFilter,
  type NogginNotification,
  type NotificationDisposable,
  type NotificationsDocument,
  type NotificationStore,
  type PatchNotificationIdentityInput,
  type PostNotificationInput,
} from './notifications.ts';

const TRANSIENT_FS_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const DEFAULT_LOCK_TIMEOUT_MS = 10_000;
const DEFAULT_POLL_INTERVAL_MS = 500;
const WATCH_DEBOUNCE_MS = 35;

/** @public Options for {@link openFileNotificationStore}. */
export interface FileNotificationStoreOptions {
  /** Override notifications file path. Default: {@link defaultNotificationsPath}. */
  path?: string;
  /** Watch for external process updates while listeners are attached. Default: true. */
  watch?: boolean;
  /** Fallback stat poll interval in ms while listeners are attached. Default: 500ms. */
  pollIntervalMs?: number;
  /** Advisory lock wait timeout in ms. Default: 10000ms. */
  lockTimeoutMs?: number;
  /** Non-fatal error callback (watch/read errors). */
  onError?: (error: Error) => void;
}

/** @public A file-backed {@link NotificationStore}. */
export interface FileNotificationStore extends NotificationStore {
  readonly path: string;
}

/** @public `$NOGGIN_HOME/notifications.json`, or `~/.noggin/notifications.json`. */
export function defaultNotificationsPath(
  env: Record<string, string | undefined> = process.env,
): string {
  const home = env.NOGGIN_HOME?.trim() || path.join(os.homedir(), '.noggin');
  return path.resolve(home, 'notifications.json');
}

function spinSleep(ms: number): void {
  const until = Date.now() + ms;
  while (Date.now() < until) { /* brief synchronous backoff inside lock */ }
}

export function readFileWithRetry(filePath: string): string | null {
  const MAX_ATTEMPTS = 10;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      return fs.readFileSync(filePath, 'utf8');
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code ?? '';
      if (code === 'ENOENT') return null;
      if (!TRANSIENT_FS_CODES.has(code) || attempt === MAX_ATTEMPTS - 1) throw err;
      spinSleep(5 + Math.floor(Math.random() * 15));
    }
  }
  return null;
}

function renameWithRetry(from: string, to: string): void {
  const MAX_ATTEMPTS = 12;
  let lastErr: unknown;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException | null)?.code ?? '';
      if (!TRANSIENT_FS_CODES.has(code) || attempt === MAX_ATTEMPTS - 1) throw err;
      spinSleep(8 + Math.floor(Math.random() * 20));
    }
  }
  throw lastErr;
}

export function writeAtomicSync(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmp, 'w', 0o600);
    fs.writeFileSync(fd, content, 'utf8');
    try { fs.fsyncSync(fd); } catch { /* some virtual filesystems don't support fsync */ }
    fs.closeSync(fd);
    fd = null;
    renameWithRetry(tmp, filePath);
  } catch (err) {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw err;
  }
}

function statFingerprint(filePath: string): string | null {
  try {
    const s = fs.statSync(filePath);
    return `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}`;
  } catch {
    return null;
  }
}

/** @public Open the machine-wide notifications file store (needn't exist yet). */
export function openFileNotificationStore(
  opts: FileNotificationStoreOptions = {},
): FileNotificationStore {
  const resolvedPath = path.resolve(opts.path ?? defaultNotificationsPath());
  const fileName = path.basename(resolvedPath);
  const dirPath = path.dirname(resolvedPath);
  const lockTimeoutMs = opts.lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;
  const watchEnabled = opts.watch !== false;
  const pollIntervalMs = opts.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const onError = opts.onError;

  let writeTail: Promise<unknown> = Promise.resolve();
  const listeners = new Set<(notifications: readonly NogginNotification[]) => void>();
  let watcher: fs.FSWatcher | null = null;
  let watchTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let lastFingerprint: string | null = statFingerprint(resolvedPath);
  let lastSeenSeq = -1;
  let lastSeenJson = '';
  let lastGoodDoc: NotificationsDocument = emptyNotificationsDocument();
  let disposed = false;

  /**
   * Read the store file.
   * - `strict: true` (inside mutation lock): never silently replaces a corrupted
   *   or unreadable existing file with empty state; throws so concurrent writers
   *   cannot wipe persisted notifications.
   * - `strict: false` (read/watch path): returns `lastGoodDoc` on transient
   *   parse/read error and reports via `onError`.
   */
  function readDocSync(strict: boolean): NotificationsDocument {
    try {
      const text = readFileWithRetry(resolvedPath);
      if (text === null) {
        const empty = emptyNotificationsDocument();
        lastGoodDoc = empty;
        return empty;
      }
      const parsed = JSON.parse(text);
      const clean = sanitizeNotificationsDocument(parsed);
      if (clean.seq >= lastGoodDoc.seq || lastGoodDoc.notifications.length === 0) {
        lastGoodDoc = clean;
      }
      return clean;
    } catch (err) {
      if (strict) throw err;
      onError?.(err instanceof Error ? err : new Error(String(err)));
      return lastGoodDoc;
    }
  }

  function emitDoc(doc: NotificationsDocument): void {
    if (disposed) return;
    // Never emit backwards relative to an already-observed monotonic sequence
    // unless the file was genuinely deleted/reset to empty.
    if (doc.seq < lastSeenSeq && doc.notifications.length > 0) return;
    const json = JSON.stringify(doc.notifications);
    if (doc.seq === lastSeenSeq && json === lastSeenJson) return;
    lastSeenSeq = doc.seq;
    lastSeenJson = json;
    const snap = [...doc.notifications];
    for (const listener of [...listeners]) {
      try { listener(snap); } catch { /* listener error shouldn't break watch */ }
    }
  }

  function writeDocSync(doc: NotificationsDocument): NotificationsDocument {
    const clean = sanitizeNotificationsDocument(doc);
    const json = JSON.stringify(clean, null, 2) + '\n';
    writeAtomicSync(resolvedPath, json);
    lastFingerprint = statFingerprint(resolvedPath);
    lastGoodDoc = clean;
    emitDoc(clean);
    return clean;
  }

  function refreshFromDisk(): void {
    if (disposed || listeners.size === 0) return;
    const fp = statFingerprint(resolvedPath);
    lastFingerprint = fp;
    emitDoc(readDocSync(false));
  }

  function ensureWatching(): void {
    if (disposed || !watchEnabled) return;
    if (!watcher) {
      try {
        fs.mkdirSync(dirPath, { recursive: true });
        const initial = readDocSync(false);
        lastSeenSeq = initial.seq;
        lastSeenJson = JSON.stringify(initial.notifications);
        lastFingerprint = statFingerprint(resolvedPath);
        watcher = fs.watch(dirPath, (_eventType, changedName) => {
          const name = changedName ? changedName.toString() : '';
          if (name && name !== fileName) return;
          if (watchTimer) clearTimeout(watchTimer);
          watchTimer = setTimeout(() => {
            watchTimer = null;
            refreshFromDisk();
          }, WATCH_DEBOUNCE_MS);
          watchTimer.unref?.();
        });
        watcher.on('error', (err) => {
          onError?.(err instanceof Error ? err : new Error(String(err)));
        });
        watcher.unref?.();
      } catch (err) {
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    }
    if (!pollTimer && pollIntervalMs > 0) {
      pollTimer = setInterval(() => {
        const next = statFingerprint(resolvedPath);
        if (next === lastFingerprint) return;
        lastFingerprint = next;
        emitDoc(readDocSync(false));
      }, pollIntervalMs);
      pollTimer.unref?.();
    }
  }

  function stopWatching(): void {
    if (watchTimer) {
      clearTimeout(watchTimer);
      watchTimer = null;
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (watcher) {
      try { watcher.close(); } catch { /* ignore */ }
      watcher = null;
    }
  }

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = writeTail.then(() => task());
    writeTail = next.catch(() => {});
    return next;
  }

  return {
    path: resolvedPath,
    list(filter?: ListNotificationsFilter): NogginNotification[] {
      const doc = readDocSync(false);
      return filterNotifications(doc.notifications, filter);
    },
    get(id: string): NogginNotification | null {
      if (!id) return null;
      return readDocSync(false).notifications.find((n) => n.id === id) ?? null;
    },
    async post(input: PostNotificationInput): Promise<NogginNotification> {
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync(true);
        const { doc: nextDoc, notification } = applyPostNotification(doc, input);
        if (nextDoc !== doc) {
          writeDocSync(nextDoc);
        }
        return notification;
      }, lockTimeoutMs));
    },
    async dismiss(input: DismissNotificationInput): Promise<{ dismissedIds: string[] }> {
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync(true);
        const { doc: nextDoc, dismissedIds } = applyDismissNotifications(doc, input);
        if (dismissedIds.length > 0) {
          writeDocSync(nextDoc);
        }
        return { dismissedIds };
      }, lockTimeoutMs));
    },
    async patchIdentity(input: PatchNotificationIdentityInput): Promise<{ updatedIds: string[] }> {
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync(true);
        const { doc: nextDoc, updatedIds } = applyPatchNotificationIdentity(doc, input);
        if (updatedIds.length > 0) {
          writeDocSync(nextDoc);
        }
        return { updatedIds };
      }, lockTimeoutMs));
    },
    async mutate<T>(change: (doc: NotificationsDocument) => { doc: NotificationsDocument; result: T }): Promise<T> {
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync(true);
        const { doc: nextDoc, result } = change(doc);
        if (nextDoc !== doc) writeDocSync(nextDoc);
        return result;
      }, lockTimeoutMs));
    },
    onDidChange(listener): NotificationDisposable {
      listeners.add(listener);
      ensureWatching();
      return {
        dispose() {
          listeners.delete(listener);
          if (listeners.size === 0) stopWatching();
        },
      };
    },
    dispose() {
      disposed = true;
      listeners.clear();
      stopWatching();
    },
  };
}
