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
// document, and saves changes through `transact(plan)`. How a file is
// saved without losing anything is in `safe-file.mjs`. All verb logic
// lives in `verbs.*` and never reaches this file.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';

import {
  bindNogginVerbs,
  providers,
  freezeDocument,
  diffDocuments,
  normalizeDocument,
  NogginError,
  SCHEMA_VERSION,
  resolvePath,
  tryResolvePath,
  pathOf,
  runTransactionPlan,
  // tree helpers exposed via the noggin accessors below — re-implement here
  // (not exported by the engine) so the provider has them locally:
} from '../noggin-api.mjs';
import { fromYaml, toYaml } from '../serializers/yaml.mjs';
import { createReader, fileStamp, readFileSafely, SafeFileError, SAVE_TIMEOUT_MS, saveFile } from './safe-file.mjs';

// ── Provider ─────────────────────────────────────────────────────────────────

/**
 * Poll interval (ms) for the safety-net stat-based reload. The
 * `fs.watch` path is the fast case; polling covers filesystems where
 * `fs.watch` is unreliable or silently drops events (network shares,
 * some containers, editors that rename-then-write in unusual ways).
 * The check is a single `fs.statSync` when nothing has changed, and
 * a full re-read + diff only when the file has been written.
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
    // What the caller typed, for describe(): `~/.noggin.yaml` stays as it is.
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

/**
 * @public
 * Save a new noggin at `filePath`, and return its URI. An existing file is
 * left alone, unless `replace` is set. `from` copies any open noggin,
 * whatever its provider.
 */
export async function createFileNoggin(filePath, { title, from, replace = false } = {}) {
  const resolved = resolveFilePath(filePath, filePath);
  if (!resolved) throw new NogginError('location required', { code: 'no-location', exitCode: 2 });
  const file = path.resolve(resolved);
  const uri = url.pathToFileURL(file).href;
  if (!replace && fs.existsSync(file)) return uri;

  const doc = { schemaVersion: SCHEMA_VERSION, items: [] };
  if (from) {
    const { items, title: fromTitle, instructions, skills, collaborators, deleted } = from;
    Object.assign(doc, structuredClone({ title: fromTitle, instructions, skills, collaborators, deleted, items }));
  }
  if (title !== undefined) doc.title = title;
  const contents = toYaml(normalizeDocument(doc));
  try {
    await saveFile(file, (bytes) => ({ next: bytes === null || replace ? contents : null }), { anyContents: replace });
  } catch (e) {
    throw fileProblem(e, file, { saving: true });
  }
  return uri;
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
    // The same URI however the noggin was opened, so whatever is kept
    // about it elsewhere stays with it.
    this.location = url.pathToFileURL(filePath).href;
    this.sourceUri = this.location;
    this._describe = (typeof opts._originalLocation === 'string' && opts._originalLocation) || filePath;
    this.readOnly = false;
    /** @type {any} */
    this._doc = { schemaVersion: SCHEMA_VERSION, items: [] };
    /** @type {Set<() => void>} */
    this._changeListeners = new Set();
    /** @type {Set<(err: any) => void>} */
    this._errorListeners = new Set();
    this._watcher = null;
    this._reloadTimer = null;
    this._pollTimer = null;
    /** The version of the file we last looked at, loaded or rejected.
     *  The poll re-reads the file when it's no longer this one. */
    this._lastStamp = null;
    /** Dedupes repeated reload errors for the same version/code/message
     *  (duplicate fs.watch events or transient I/O poll retries). */
    this._lastErrorKey = null;
    /** The reader for a reload that's waiting for the file to settle. */
    this._reader = null;
    this._disposed = false;
    this._tail = Promise.resolve();
    this._watchOnInit = opts.watch === true;
    this._saveTimeoutMs = opts.lockTimeout || SAVE_TIMEOUT_MS;
    this._settleMs = opts.emptyFileWaitMs;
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
    try {
      const { bytes, stamp } = await readFileSafely(this.file, { settleMs: this._settleMs, timeoutMs: this._saveTimeoutMs });
      this._doc = parseDocument(bytes);
      this._lastStamp = stamp;
    } catch (e) {
      throw fileProblem(e, this.file);
    }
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
    return this._describe;
  }

  // ── The single mutator ──────────────────────────────────────────────
  transact(plan) {
    if (typeof plan !== 'function') {
      return Promise.reject(new NogginError('transact requires a plan function', { code: 'invalid-op', exitCode: 2 }));
    }
    const deadline = performance.now() + this._saveTimeoutMs;
    return this._enqueue(async () => {
      const prevHandleDoc = this._doc;
      const change = (bytes) => {
        let before;
        try { before = parseDocument(bytes); }
        catch (e) { throw fileProblem(e, this.file, { saving: true }); }
        const done = runTransactionPlan(before, plan);
        return { next: done.after === before ? null : toYaml(done.after), value: done };
      };
      let saved;
      try {
        saved = await saveFile(this.file, change, {
          deadline, hadContents: hasContents(prevHandleDoc), settleMs: this._settleMs,
        });
      } catch (e) {
        throw e instanceof SafeFileError ? fileProblem(e, this.file, { saving: true }) : e;
      }
      const done = saved.value;
      this._lastStamp = saved.stamp;
      this._reader = null;
      this._show(done.after);
      return done;
    });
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
   * on the tracked file; if it's a different version from the last
   * known one, schedules a full reload. The reload path is idempotent
   * with the watcher — both funnel through `_maybeReload`, which is
   * serialised via the mutation queue.
   *
   * Runs unconditionally (unless disabled with `pollIntervalMs: 0`)
   * because it's the safety net for filesystems where `fs.watch`
   * silently drops events.
   */
  _startPoll() {
    if (typeof setInterval !== 'function') return;
    this._pollTimer = setInterval(() => {
      if (this._disposed) return;
      if (stampOrProblem(this.file) === this._lastStamp) return;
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
    // file would otherwise reset the debounce forever and the reload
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
      this._reader ??= createReader(this.file, { hadContents: hasContents(this._doc), settleMs: this._settleMs });
      const stamp = stampOrProblem(this.file);
      let next;
      try {
        const found = this._reader.attempt();
        if (!found) { this._scheduleReload(); return; }
        this._reader = null;
        this._lastStamp = found.stamp;
        next = parseDocument(found.bytes);
      } catch (e) {
        this._reader = null;
        // A file that can't be read may become readable without changing, so
        // keep trying it. The rest stay wrong until someone changes the file.
        if (e.reason !== 'denied') this._lastStamp = stamp;
        const problem = fileProblem(e, this.file);
        const errorKey = `${stamp}:${problem.code}:${problem.message}`;
        if (errorKey !== this._lastErrorKey) {
          this._lastErrorKey = errorKey;
          this._fireError(problem);
        }
        return;
      }
      this._show(next);
    });
  }

  /** Take on contents that were read without a problem. */
  _show(next) {
    const problemOver = this._lastErrorKey !== null;
    const changes = diffDocuments(this._doc, next);
    this._lastErrorKey = null;
    this._doc = next;
    if (changes.length > 0 || problemOver) this._fireChange(changes);
  }
}

// ── File I/O ─────────────────────────────────────────────────────────────────

function parseDocument(bytes) {
  return freezeDocument(bytes === null
    ? { schemaVersion: SCHEMA_VERSION, items: [] }
    : normalizeDocument(fromYaml(bytes.toString('utf8'))));
}

function hasContents(doc) {
  return Boolean(doc.items?.length || doc.title || doc.instructions || doc.skills?.length || doc.collaborators?.length || doc.deleted?.length);
}

const WHAT_TO_DO = {
  empty: ' Delete it to start a new noggin.',
  gone: ' Open it again to start a new noggin.',
};

/** What's wrong with the file, as the person should see it. */
function fileProblem(error, file, { saving = false } = {}) {
  const { code = 'io', exitCode = 2, data } = error instanceof NogginError ? error
    : error.reason === 'held' ? { code: 'lock-timeout', exitCode: 1 }
    : error.reason === 'gone' ? { code: 'no-file' }
    : {};
  const what = error instanceof NogginError ? `The file isn't a noggin this version can read: ${error.message}` : error.message;
  const message = `${saving ? 'NOT saved. ' : ''}${what}${WHAT_TO_DO[error.reason] ?? ''}`;
  return new NogginError(message, { code, exitCode, data: { ...data, path: file } });
}

/** For noticing that something about the file is different. Never throws. */
function stampOrProblem(file) {
  try { return fileStamp(file); } catch (error) { return String(error.code); }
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

// ── Tree helpers (local copies — engine exports are noggin-shaped) ──────────

function findByKey(items, key) {
  if (!key) return null;
  return items.find((f) => f.key === key) || null;
}

function childrenOfImpl(items, parentKey) {
  return items.filter((f) => (f.parentKey ?? null) === (parentKey ?? null));
}

