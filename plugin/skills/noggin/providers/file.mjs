// AUTO-SYNCED FROM engine/providers/file.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// File provider for noggin.
//
// Importing this module side-effect-registers a provider under the
// `file://` scheme in the engine's registry. After the import,
// `openNoggin('file:///abs/path.yaml')` works.
//
// Hosts that have a raw filesystem path (file dialog result, CLI
// argument) can either:
//   - convert it to a `file://` URI and call `openNoggin`, or
//   - call the {@link openFileNoggin} factory below, which accepts
//     bare paths (absolute, relative, or `~`-prefixed) directly.
//
// The provider implements the `Noggin` interface from `../noggin-api.mjs`:
// it owns the file, exposes accessors over a deep-frozen in-memory
// document, and provides a single `apply(ops)` method that delegates
// to the engine's shared `applyOps()` after taking a cross-process
// advisory lock. All verb logic lives in `verbs.*` and never reaches
// this file.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';

import {
  applyOps,
  bindNogginVerbs,
  providers,
  freezeDocument,
  documentsEqual,
  diffDocuments,
  normalizeDocument,
  NogginError,
  SCHEMA_VERSION,
  resolvePath,
  tryResolvePath,
  pathOf,
  // tree helpers exposed via the noggin accessors below — re-implement here
  // (not exported by the engine) so the provider has them locally:
} from '../noggin-api.mjs';
import { fromYaml, toYaml } from '../serializers/yaml.mjs';

// ── Provider ─────────────────────────────────────────────────────────────────

const DEFAULT_LOCK_TIMEOUT = 5000;
/** Editors and git can leave a file empty or missing for a moment while they save it. */
const EMPTY_FILE_WAIT_MS = 3000;
/**
 * Poll interval (ms) for the safety-net stat-based reload. The
 * `fs.watch` path is the fast case; polling covers filesystems where
 * `fs.watch` is unreliable or silently drops events (network shares,
 * some containers, editors that rename-then-write in unusual ways).
 * The check is a single `fs.statSync` when nothing has changed, and
 * a full re-read + diff only when the mtime moves.
 */
const DEFAULT_POLL_INTERVAL_MS = 2000;
/**
 * On Windows, a long-lived `fs.watch` on a noggin's folder can leave the
 * event loop spinning (most of a CPU core, with no JavaScript running)
 * until the watcher is closed. Watching noggins poll at this interval
 * there instead.
 */
const WINDOWS_WATCH_POLL_INTERVAL_MS = 250;

/** @public Registered for the `file://` scheme. */
export const fileProvider = {
  scheme: 'file',
  async open(location, opts) {
    // Preserve the original URI (as passed to openNoggin) so
    // describe()/where can return a round-trippable, human-readable
    // form (e.g. `~/.noggin.yaml` stays unexpanded). Falls back to
    // the resolved path for callers that bypass openNoggin.
    const original = (opts && typeof opts.location === 'string' && opts.location) || String(location || '');

    // Resolve to a real filesystem path. If the caller went through
    // `openNoggin('file://...')`, `location` here is the post-scheme
    // portion — on Windows that's a WHATWG-style path like
    // `/C:/Users/u/x.yaml` which `path.resolve` would garble into
    // `C:\C:\Users\u\x.yaml`. Route the original URI through
    // `url.fileURLToPath` when we can, which handles the drive-letter
    // strip, percent-decoding, and forward-to-back slashes correctly.
    // Bare paths (from `openFileNoggin`) skip the URL path and are
    // resolved directly.
    const filePath = resolveFilePath(location, original);
    if (!filePath) throw new NogginError('location required', { code: 'no-location', exitCode: 2 });
    const noggin = new FileNoggin(path.resolve(filePath), { ...opts, _originalLocation: original });
    await noggin._init();
    return noggin;
  },
};

providers.register(fileProvider);

/**
 * @public
 * Convenience: open a file-backed noggin from a raw filesystem path
 * without going through the URI registry. The path may be absolute
 * (`/abs/p.yaml`), relative (`./p.yaml`), or `~`-prefixed
 * (`~/.noggin.yaml`); the provider expands `~` and resolves relative
 * paths against `process.cwd()` exactly as it does for the post-`file://`
 * portion of a URI.
 *
 * This is the right entry point for hosts whose user input is a real
 * OS path (file dialogs, drop targets, CLI argv). Hosts that work
 * with URIs end-to-end should prefer `openNoggin('file://...')`.
 */
export async function openFileNoggin(filePath, opts) {
  return fileProvider.open(filePath, opts);
}

// ── Attachment target normalization & resolution ─────────────────────────────

const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]+:/;
const WIN_DRIVE_RE = /^[a-zA-Z]:[/\\]/;

function isNonFileUrl(value) {
  return URL_SCHEME_RE.test(value) && !/^file:/i.test(value);
}

function toLocalNogginDir(nogginLocation) {
  if (typeof nogginLocation !== 'string' || !nogginLocation.trim()) return null;
  const trimmed = nogginLocation.trim();
  if (/^file:\/\//i.test(trimmed)) {
    try { return path.dirname(url.fileURLToPath(trimmed)); }
    catch { return null; }
  }
  if (URL_SCHEME_RE.test(trimmed)) return null;
  return path.dirname(path.resolve(expandHome(trimmed)));
}

function findGitRoot(startDir) {
  let dir = path.resolve(startDir);
  while (true) {
    try {
      if (fs.existsSync(path.join(dir, '.git'))) return dir;
    } catch { /* ignore unreadable dirs */ }
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function isWithinDir(dir, targetPath) {
  const rel = path.relative(dir, targetPath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function stripSurroundingQuotes(value) {
  let s = typeof value === 'string' ? value.trim() : '';
  if (s.length >= 2) {
    const first = s[0];
    const last = s[s.length - 1];
    if ((first === '"' && last === '"') || (first === '\'' && last === '\'')) {
      s = s.slice(1, -1).trim();
    }
  }
  return s;
}

/**
 * @public
 * Normalize a raw dropped/typed attachment target for storage on an item:
 *   - Matching surrounding quotes (e.g. Windows "Copy as path") are stripped.
 *   - Non-`file:` URLs (`https://...`, `vscode://...`, …) stay as given.
 *   - Local files inside the enclosing git repo (or, outside a repo, the
 *     noggin file's own directory) become POSIX relative paths from that root.
 *   - Other local files under the user's home directory become `~/...`.
 *   - All other local files become `file:///...` URIs.
 *   - Already-relative paths stay normalized with POSIX slashes.
 */
export function normalizeAttachmentTarget(rawTarget, nogginLocation) {
  const trimmed = stripSurroundingQuotes(rawTarget);
  if (!trimmed) return '';
  if (isNonFileUrl(trimmed)) return trimmed;

  let absPath = null;
  if (/^file:\/\//i.test(trimmed)) {
    try { absPath = url.fileURLToPath(trimmed); }
    catch { return trimmed; }
  } else if (trimmed === '~' || trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    absPath = path.resolve(expandHome(trimmed));
  } else if (path.isAbsolute(trimmed) || WIN_DRIVE_RE.test(trimmed)) {
    absPath = path.resolve(trimmed);
  } else {
    // Already a relative path (e.g. typed `docs/plans/auth.md`).
    return trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
  }

  const nogginDir = toLocalNogginDir(nogginLocation);
  if (nogginDir) {
    const anchorDir = findGitRoot(nogginDir) ?? nogginDir;
    if (isWithinDir(anchorDir, absPath)) {
      return toPosix(path.relative(anchorDir, absPath));
    }
  }

  const home = path.resolve(os.homedir());
  if (isWithinDir(home, absPath)) {
    return `~/${toPosix(path.relative(home, absPath))}`;
  }
  if (path.relative(home, absPath) === '') return '~';

  return url.pathToFileURL(absPath).href;
}

/**
 * @public
 * Resolve a stored attachment target against `nogginLocation` for opening.
 * Returns `{ kind: 'url', url }` for non-`file:` URLs, or `{ kind: 'file', path }`
 * with an absolute local filesystem path.
 */
export function resolveAttachmentTarget(target, nogginLocation) {
  const trimmed = stripSurroundingQuotes(target);
  if (isNonFileUrl(trimmed)) return { kind: 'url', url: trimmed };
  if (/^file:\/\//i.test(trimmed)) {
    return { kind: 'file', path: url.fileURLToPath(trimmed) };
  }
  if (trimmed === '~' || trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return { kind: 'file', path: path.resolve(expandHome(trimmed)) };
  }
  if (path.isAbsolute(trimmed) || WIN_DRIVE_RE.test(trimmed)) {
    return { kind: 'file', path: path.resolve(trimmed) };
  }
  const nogginDir = toLocalNogginDir(nogginLocation);
  const anchorDir = nogginDir ? (findGitRoot(nogginDir) ?? nogginDir) : process.cwd();
  return { kind: 'file', path: path.resolve(anchorDir, trimmed) };
}

// ── Internals ────────────────────────────────────────────────────────────────

class FileNoggin {
  constructor(filePath, opts = {}) {
    this.file = filePath;
    // `location` is the canonical, round-trippable string the user/agent
    // passed to openNoggin — `~/.noggin.yaml`, `./.noggin.yaml`,
    // `file:///abs/path.yaml`, or a bare absolute path. `file` is the
    // resolved absolute filesystem path used for I/O.
    this.location = (typeof opts._originalLocation === 'string' && opts._originalLocation) || filePath;
    this.readOnly = false;
    this.sourceUri = url.pathToFileURL(filePath).href;
    /** @type {any} */
    this._doc = { schemaVersion: SCHEMA_VERSION, items: [] };
    /** @type {Set<() => void>} */
    this._changeListeners = new Set();
    /** @type {Set<(err: any) => void>} */
    this._errorListeners = new Set();
    this._watcher = null;
    this._reloadTimer = null;
    this._pollTimer = null;
    /** mtime (ms) of the file the last time we observed it (loaded
     *  or rejected for invalid content). Compared against
     *  `fs.statSync(...).mtimeMs` inside the poll to skip a full
     *  re-read when the file hasn't moved. */
    this._lastMtimeMs = 0;
    /** Dedupes repeated reload errors for the same mtime/code/message
     *  (duplicate fs.watch events or transient I/O poll retries). */
    this._lastErrorKey = null;
    this._disposed = false;
    this._tail = Promise.resolve();
    this._watchOnInit = opts.watch === true;
    this._lockTimeout = opts.lockTimeout || DEFAULT_LOCK_TIMEOUT;
    this._emptyFileWaitMs = opts.emptyFileWaitMs ?? EMPTY_FILE_WAIT_MS;
    this._unreadableSince = null;
    const isWindows = process.platform === 'win32';
    this._pollIntervalMs = typeof opts.pollIntervalMs === 'number'
      ? opts.pollIntervalMs
      : (isWindows && this._watchOnInit ? WINDOWS_WATCH_POLL_INTERVAL_MS : DEFAULT_POLL_INTERVAL_MS);
    // With polling turned off, the watcher is all there is.
    if (isWindows && this._pollIntervalMs > 0) this._watchOnInit = false;

    this.onDidChange = (handler) => {
      this._changeListeners.add(handler);
      return { dispose: () => this._changeListeners.delete(handler) };
    };
    this.onDidError = (handler) => {
      this._errorListeners.add(handler);
      return { dispose: () => this._errorListeners.delete(handler) };
    };

    // Attach bound verb methods (push/add/move/…) so consumers can
    // call `noggin.add(opts)` instead of `verbs.add(noggin, opts)`.
    bindNogginVerbs(this);
  }

  async _init() {
    // Bad files surface as a thrown error so callers fail fast.
    // (The watcher path below stays best-effort.)
    this._doc = freezeDocument(loadDocument(this.file));
    this._lastMtimeMs = currentMtimeMs(this.file);
    if (this._watchOnInit) this._startWatch();
    // Polling always runs (unless explicitly disabled) — it's the
    // safety net for filesystems where `fs.watch` misses events.
    // See DEFAULT_POLL_INTERVAL_MS for the trade-off.
    if (this._pollIntervalMs > 0) this._startPoll();
    return this;
  }

  // ── Read accessors ──────────────────────────────────────────────────
  get items() { return this._doc.items; }
  get roots() { return childrenOfImpl(this._doc.items, null); }
  get title() { return this._doc.title ?? ''; }
  get instructions() { return this._doc.instructions ?? ''; }
  get skills() { return this._doc.skills ?? []; }
  get collaborators() { return this._doc.collaborators ?? []; }
  get deleted() { return this._doc.deleted ?? []; }

  findByKey(key) { return findByKey(this._doc.items, key); }
  childrenOf(parentKey) { return childrenOfImpl(this._doc.items, parentKey || null); }
  pathOf(item) { return pathOf({ items: this._doc.items }, item); }
  resolvePath(p) {
    return resolvePath({ items: this._doc.items }, p);
  }
  tryResolvePath(p) {
    return tryResolvePath({ items: this._doc.items }, p);
  }

  describe() {
    return this.location;
  }

  // ── The single mutator ──────────────────────────────────────────────
  transact(plan) {
    if (typeof plan !== 'function') {
      return Promise.reject(new NogginError('transact requires a plan function', { code: 'invalid-op', exitCode: 2 }));
    }
    return this._enqueue(() => this._runLocked(async () => {
      const prevHandleDoc = this._doc;
      await waitForContents(this.file, hasContents(prevHandleDoc), this._emptyFileWaitMs);
      const preTx = freezeDocument(loadDocument(this.file));
      this._lastErrorKey = null;
      const planned = plan(preTx);
      const ops = planned && Array.isArray(planned.ops) ? planned.ops : null;
      if (!ops) throw new NogginError('transact plan must return { ops }', { code: 'invalid-op', exitCode: 2 });

      let next = preTx;
      if (ops.length > 0) {
        const working = applyOps(structuredClone(preTx), ops);
        if (!documentsEqual(preTx, working)) {
          saveDocument(this.file, working);
          // Refresh our mtime snapshot so the safety-net poll doesn't
          // trip and re-read the file just because we wrote it.
          this._lastMtimeMs = currentMtimeMs(this.file);
          next = freezeDocument(working);
        }
      }

      const handleChanges = diffDocuments(prevHandleDoc, next);
      const txChanges = diffDocuments(preTx, next);
      this._doc = next;
      // Skip the listener fan-out if the transaction produced no
      // observable change for this handle. Subscribers expect
      // `changes.length > 0`; firing empty arrays violates the contract
      // pinned by the empty-diff test.
      if (handleChanges.length > 0) this._fireChange(handleChanges);
      const value = typeof planned.result === 'function' ? planned.result(next) : undefined;
      return { value, before: preTx, after: next, changes: txChanges };
    }));
  }

  // ── Lifecycle ───────────────────────────────────────────────────────
  async dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this._reloadTimer) { clearTimeout(this._reloadTimer); this._reloadTimer = null; }
    if (this._pollTimer) { clearInterval(this._pollTimer); this._pollTimer = null; }
    if (this._watcher) { try { this._watcher.close(); } catch { /* ignore */ } this._watcher = null; }
    this._changeListeners.clear();
    this._errorListeners.clear();
    try { await this._tail; } catch { /* swallow */ }
  }

  // ── Internals ───────────────────────────────────────────────────────

  _enqueue(task) {
    const prev = this._tail;
    const next = prev.then(() => task());
    this._tail = next.catch(() => {});
    return next;
  }

  async _runLocked(task) {
    return withFileLock(this.file, this._lockTimeout, task);
  }

  _fireChange(event) {
    for (const h of this._changeListeners) {
      try { h(event); } catch { /* listener errors don't propagate */ }
    }
  }
  _fireError(err) {
    for (const h of this._errorListeners) {
      try { h(err); } catch { /* swallow */ }
    }
  }

  _startWatch() {
    const dir = path.dirname(this.file);
    if (!fs.existsSync(dir)) return;
    try {
      this._watcher = fs.watch(dir, { persistent: false }, (_event, name) => {
        if (!name) { this._scheduleReload(); return; }
        if (path.basename(this.file) === name) this._scheduleReload();
      });
      // On Windows, deleting a watched directory emits an EPERM error on the
      // FSWatcher; close it cleanly so it never crashes or hangs shutdown.
      this._watcher.on('error', () => {
        try { this._watcher?.close(); } catch { /* ignore */ }
        this._watcher = null;
      });
    } catch { /* best-effort */ }
  }

  /**
   * Same-tab / same-process drift poll. Runs a cheap `fs.statSync`
   * on the tracked file; if the mtime moved since the last known
   * value, schedules a full reload. The reload path is idempotent
   * with the watcher — both funnel through `_maybeReload`, which is
   * serialised via the mutation queue + advisory lock.
   *
   * Runs unconditionally (unless disabled with `pollIntervalMs: 0`)
   * because it's the safety net for filesystems where `fs.watch`
   * silently drops events. The stat is one `int` compare on the
   * happy path.
   */
  _startPoll() {
    if (typeof setInterval !== 'function') return;
    this._pollTimer = setInterval(() => {
      if (this._disposed) return;
      const mtime = currentMtimeMs(this.file);
      if (mtime === this._lastMtimeMs) return;
      this._scheduleReload();
    }, this._pollIntervalMs);
    if (this._pollTimer && typeof this._pollTimer.unref === 'function') {
      this._pollTimer.unref();
    }
  }

  _scheduleReload() {
    // Coalesce: if a reload is already pending, leave the existing
    // timer alone. Repeated triggers from a burst of watcher events
    // OR from the safety-net poll ticking on top of an already-drifted
    // mtime would otherwise reset the debounce forever and the reload
    // would never fire.
    if (this._reloadTimer) return;
    this._reloadTimer = setTimeout(() => {
      this._reloadTimer = null;
      if (this._disposed) return;
      void this._maybeReload();
    }, 50);
    if (this._reloadTimer && typeof this._reloadTimer.unref === 'function') {
      this._reloadTimer.unref();
    }
  }

  _maybeReload() {
    return this._enqueue(() => {
      if (this._disposed) return;
      // Snapshot mtime before reading so a write landing mid-read
      // keeps a newer mtime than what we record and isn't missed.
      const mtime = currentMtimeMs(this.file);
      let next;
      try {
        const missing = missingContents(this.file, hasContents(this._doc));
        if (missing) {
          this._unreadableSince ??= Date.now();
          if (Date.now() - this._unreadableSince < this._emptyFileWaitMs) {
            this._scheduleReload();
            return;
          }
          throw missing;
        }
        this._unreadableSince = null;
        next = loadDocument(this.file);
      }
      catch (e) {
        if (e instanceof NogginError) {
          // Record mtime for content errors so the safety-net poll
          // doesn't re-read and re-fire onDidError every interval for
          // an unchanged broken file. Leave `_lastMtimeMs` alone on
          // `io` errors so transient locks retry and recover once
          // released, while `_lastErrorKey` suppresses duplicate fires.
          if (e.code !== 'io') this._lastMtimeMs = mtime;
          const errorKey = `${mtime}:${e.code}:${e.message}`;
          if (errorKey !== this._lastErrorKey) {
            this._lastErrorKey = errorKey;
            this._fireError(e);
          }
        }
        return;
      }
      // Update our mtime snapshot regardless of whether the doc's
      // structural content changed — a save that produced the same
      // logical document (e.g. re-order-preserving formatter run)
      // still moves mtime, and we don't want to re-fire for it
      // forever.
      this._lastMtimeMs = mtime;
      this._lastErrorKey = null;
      if (documentsEqual(this._doc, next)) return;
      const before = this._doc;
      const frozen = freezeDocument(next);
      const changes = diffDocuments(before, frozen);
      this._doc = frozen;
      this._fireChange(changes);
    });
  }
}

// ── File I/O ─────────────────────────────────────────────────────────────────

function readFileWithRetry(filePath) {
  const TRANSIENT = new Set(['EPERM', 'EBUSY', 'EACCES']);
  const MAX_ATTEMPTS = 6;
  let lastErr;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try { return fs.readFileSync(filePath, 'utf8'); }
    catch (err) {
      lastErr = err;
      if (!err || !TRANSIENT.has(err.code)) throw err;
      if (attempt === MAX_ATTEMPTS - 1) break;
      spinSleep(5 + Math.floor(Math.random() * 15));
    }
  }
  throw lastErr;
}

function loadDocument(filePath) {
  if (!fs.existsSync(filePath)) {
    return { schemaVersion: SCHEMA_VERSION, items: [] };
  }
  let raw;
  try { raw = readFileWithRetry(filePath); }
  catch (e) {
    throw new NogginError(`failed to read file: ${e.message}`, { code: 'io', exitCode: 2, data: { path: filePath, detail: e.message } });
  }
  try {
    return normalizeDocument(fromYaml(raw));
  } catch (e) {
    if (e instanceof NogginError && (e.code === 'invalid-document' || e.code === 'unsupported-schema')) {
      throw new NogginError(e.message, { code: e.code, exitCode: e.exitCode, data: { ...(e.data || {}), path: filePath } });
    }
    throw e;
  }
}

function hasContents(doc) {
  return Boolean(doc.items?.length || doc.title || doc.instructions || doc.skills?.length || doc.collaborators?.length || doc.deleted?.length);
}

/**
 * An empty file, or a missing one that had something in it, is taken to be
 * partway through being saved by someone else. It never means the noggin is
 * now empty, so saving over it would replace the whole noggin.
 */
function missingContents(filePath, hadContents) {
  const stat = fs.statSync(filePath, { throwIfNoEntry: false });
  if (stat ? stat.size > 0 : !hadContents) return null;
  return new NogginError(
    stat
      ? 'NOT saved. The file is empty. Delete it to start a new noggin.'
      : 'NOT saved. The file is gone. Open it again to start a new noggin.',
    { code: 'io', exitCode: 2, data: { path: filePath } },
  );
}

async function waitForContents(filePath, hadContents, waitMs) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const missing = missingContents(filePath, hadContents);
    if (!missing) return;
    if (Date.now() >= deadline) throw missing;
    await sleep(25);
  }
}

/** Millisecond mtime of `filePath`, or 0 if missing / unreadable.
 *  Never throws — the caller uses this inside a poll and treats
 *  transient stat failures as "no change to notice." */
function currentMtimeMs(filePath) {
  try {
    return fs.statSync(filePath).mtimeMs;
  } catch {
    return 0;
  }
}

function saveDocument(filePath, doc) {
  normalizeDocument(doc);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, toYaml(doc), 'utf8');
  renameWithRetry(tmp, filePath);
}

// Atomic-rename retry. On POSIX `rename(2)` is genuinely atomic and
// happy even if another handle is open on the destination — the
// directory entry just flips. On Windows the call can fail with
// EPERM/EBUSY/EACCES if any process has a handle open on the dest
// during the rename: a sibling FileNoggin watcher re-reading after a
// write, Windows Defender scanning the file, the Search indexer,
// etc. The contention windows are sub-millisecond and clear quickly,
// so retry a few times with tiny backoff before giving up. Matches
// what every cross-platform "atomic write" library does
// (write-file-atomic, proper-lockfile, graceful-fs).
function renameWithRetry(from, to) {
  const TRANSIENT = new Set(['EPERM', 'EBUSY', 'EACCES']);
  const MAX_ATTEMPTS = 6;
  let lastErr;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try { fs.renameSync(from, to); return; }
    catch (err) {
      lastErr = err;
      if (!err || !TRANSIENT.has(err.code)) throw err;
      if (attempt === MAX_ATTEMPTS - 1) break;
      // Tiny synchronous wait. saveDocument is already inside the
      // file lock + the per-noggin promise queue; nobody is racing
      // for this thread.
      spinSleep(5 + Math.floor(Math.random() * 15));
    }
  }
  throw lastErr;
}

function spinSleep(ms) {
  const until = Date.now() + ms;
  // eslint-disable-next-line no-empty
  while (Date.now() < until) {}
}

function expandHome(p) {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** Convert a provider `location` (may be a bare path or the
 *  post-`file://` remainder from `parseLocation`) into a real
 *  filesystem path. When we have the original URI, prefer Node's
 *  `url.fileURLToPath` — it's the only correct way to unwind
 *  Windows drive-letter WHATWG paths like `/C:/Users/u/x.yaml`
 *  (which `path.resolve` would garble to `C:\C:\Users\u\x.yaml`),
 *  percent-decoded segments, and UNC hosts. Falls back to the
 *  bare-path handling for `openFileNoggin` callers who never had
 *  a URI to begin with. */
function resolveFilePath(location, original) {
  const orig = String(original || '');
  if (orig.startsWith('file://')) {
    try {
      return url.fileURLToPath(orig);
    } catch {
      // If the URI is malformed (rare — the caller synthesised it
      // wrong), fall through to the bare-path path which at least
      // won't throw further up the stack.
    }
  }
  return expandHome(String(location || ''));
}

// ── Cross-process advisory lock (mkdir-based, with stale detection) ─────────

const LOCK_SUFFIX = '.lock';
const RECLAIM_SUFFIX = '.reclaim';
const STALE_AFTER_MS = 30_000;
const RETRYABLE_MKDIR_CODES = new Set(['EEXIST', 'EPERM', 'EACCES', 'EBUSY']);
const RETRYABLE_RM_CODES = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY']);

async function withFileLock(filePath, timeout, task) {
  const lockDir = filePath + LOCK_SUFFIX;
  const deadline = Date.now() + timeout;
  const ownerToken = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  let acquired = false;
  while (!acquired) {
    try { fs.mkdirSync(lockDir); acquired = true; }
    catch (err) {
      if (err && err.code === 'ENOENT') {
        fs.mkdirSync(path.dirname(lockDir), { recursive: true });
        continue;
      }
      if (!err || !RETRYABLE_MKDIR_CODES.has(err.code)) throw err;
      if (reclaimIfStale(lockDir)) continue;
      if (Date.now() >= deadline) {
        const e = new NogginError(
          `could not acquire lock on ${filePath} within ${timeout}ms`,
          { code: 'lock-timeout', exitCode: 1 },
        );
        throw e;
      }
      await sleep(15 + Math.floor(Math.random() * 35));
    }
  }
  writeHeartbeat(lockDir, ownerToken);
  try { return await task(); }
  finally { removeDirWithRetry(lockDir); }
}

function writeHeartbeat(lockDir, ownerToken) {
  const pidPath = path.join(lockDir, 'pid');
  const tmpPath = path.join(lockDir, `pid.tmp-${ownerToken}`);
  try {
    fs.writeFileSync(tmpPath, `${process.pid}\n${Date.now()}\n${ownerToken}\n`, 'utf8');
    fs.renameSync(tmpPath, pidPath);
  } catch {
    try { fs.rmSync(tmpPath, { force: true }); } catch { /* ignore */ }
  }
}

function inspectLock(lockDir) {
  let pidFile;
  try {
    pidFile = fs.readFileSync(path.join(lockDir, 'pid'), 'utf8');
  } catch (err) {
    if (!err || err.code !== 'ENOENT') return { kind: 'live' };
    try {
      const stat = fs.statSync(lockDir);
      if (Date.now() - stat.mtimeMs >= STALE_AFTER_MS) {
        return { kind: 'orphan', mtimeMs: stat.mtimeMs };
      }
      return { kind: 'live' };
    } catch (statErr) {
      return statErr && statErr.code === 'ENOENT' ? { kind: 'gone' } : { kind: 'live' };
    }
  }
  const [pidStr = '', tsStr = '', token = ''] = pidFile.split(/\r?\n/);
  if (!/^\d+$/.test(pidStr) || !/^\d+$/.test(tsStr)) {
    try {
      const stat = fs.statSync(lockDir);
      if (Date.now() - stat.mtimeMs >= STALE_AFTER_MS) {
        return { kind: 'orphan', mtimeMs: stat.mtimeMs };
      }
    } catch (statErr) {
      if (statErr && statErr.code === 'ENOENT') return { kind: 'gone' };
    }
    return { kind: 'live' };
  }
  const pid = Number(pidStr);
  const ts = Number(tsStr);
  if (!Number.isFinite(pid) || pid <= 0 || !Number.isFinite(ts) || ts <= 0) return { kind: 'live' };
  if (Date.now() - ts < STALE_AFTER_MS && isAlive(pid)) return { kind: 'live' };
  return { kind: 'stale-pid', pid, ts, token };
}

function reclaimIfStale(lockDir) {
  const first = inspectLock(lockDir);
  if (first.kind === 'gone') return true;
  if (first.kind === 'live') return false;

  // Serialize stale-lock removal behind a short-lived `.reclaim` guard and
  // re-verify the lock identity inside it, so a waiter that observed a
  // short-lived process exit can never delete a fresh holder's new lock.
  const reclaimDir = lockDir + RECLAIM_SUFFIX;
  try {
    fs.mkdirSync(reclaimDir);
  } catch (err) {
    if (err && RETRYABLE_MKDIR_CODES.has(err.code)) {
      try {
        const stat = fs.statSync(reclaimDir);
        if (Date.now() - stat.mtimeMs >= STALE_AFTER_MS) removeDirWithRetry(reclaimDir);
      } catch { /* ignore */ }
    }
    return false;
  }

  try {
    const second = inspectLock(lockDir);
    if (second.kind === 'gone') return true;
    if (second.kind === 'live') return false;
    if (first.kind === 'stale-pid') {
      if (second.kind !== 'stale-pid' || second.pid !== first.pid || second.ts !== first.ts || second.token !== first.token) {
        return false;
      }
    } else if (second.kind !== 'orphan') {
      return false;
    }
    return removeDirWithRetry(lockDir);
  } finally {
    removeDirWithRetry(reclaimDir);
  }
}

function removeDirWithRetry(dirPath) {
  const MAX_ATTEMPTS = 6;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return true;
    } catch (err) {
      if (err && err.code === 'ENOENT') return true;
      if (!err || !RETRYABLE_RM_CODES.has(err.code) || attempt === MAX_ATTEMPTS - 1) return false;
      spinSleep(5 + Math.floor(Math.random() * 10));
    }
  }
  return false;
}

function isAlive(pid) {
  if (pid === process.pid) return true;
  try { process.kill(pid, 0); return true; }
  catch (err) { return !!(err && err.code === 'EPERM'); }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// ── Tree helpers (local copies — engine exports are noggin-shaped) ──────────

function findByKey(items, key) {
  if (!key) return null;
  return items.find((f) => f.key === key) || null;
}

function childrenOfImpl(items, parentKey) {
  return items.filter((f) => (f.parentKey ?? null) === (parentKey ?? null));
}

