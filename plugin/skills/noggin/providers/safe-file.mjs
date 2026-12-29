// AUTO-SYNCED FROM engine/providers/safe-file.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// Saves a file so that no change is lost or half made, whichever processes
// are saving it, and whenever they're killed. Knows nothing about what's in
// the file. The design is in docs/plans/2026-12-reliable-saving.md, under
// "Saving a file"; the step numbers here are the ones there.
//
// Node only. Used by the file provider and the settings file.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { isBusy, isCantOpen, openDatabase, pause, takeTurn } from './sqlite.mjs';

export const SAVE_TIMEOUT_MS = 30_000;
/** How long a file can stay empty or missing before that's taken as final. */
const SETTLE_MS = 3000;
/** How long a file someone else wrote has to stay the same before it's read. */
const QUIET_MS = 100;
/** How long Windows can refuse access for reasons that pass, such as a virus scan. */
const DENIED_GRACE_MS = 1000;

const WINDOWS_PASSING_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

/**
 * `reason` is one of:
 * - `empty`, `gone`: the file stayed that way for `SETTLE_MS`
 * - `held`: another process has the lock
 * - `denied`: the file or its folder can't be read or written
 * - `timeout`: anything else that took too long
 */
export class SafeFileError extends Error {
  constructor(reason, message, cause) {
    super(message, cause ? { cause } : undefined);
    this.name = 'SafeFileError';
    this.reason = reason;
  }
}

const now = () => performance.now();
const isPassing = (error) => process.platform === 'win32' && WINDOWS_PASSING_CODES.has(error?.code);
const denied = (error) => new SafeFileError('denied', error.message, error);

function sameBytes(a, b) {
  return a === null || b === null ? a === b : a.equals(b);
}

// ── What's on disk ──────────────────────────────────────────────────────────

/** Changes whenever the file is written or replaced. Null when it's missing. */
export function fileStamp(file) {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? stampOf(stat) : null;
}

const stampOf = (stat) => `${stat.mtimeNs}:${stat.size}:${stat.dev}:${stat.ino}`;

function fileId(file) {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.dev}:${stat.ino}` : null;
}

/** Follows links, and uses names as they are on disk, for as much of the path as exists. */
export function realFile(file) {
  const rest = [];
  let at = path.resolve(file);
  for (let links = 0; ;) {
    try {
      return path.join(fs.realpathSync.native(at), ...rest);
    } catch (error) {
      if (error.code !== 'ENOENT') return path.join(at, ...rest);
    }
    const link = readLink(at);
    if (link !== null && links < 40) {
      links += 1;
      at = path.resolve(path.dirname(at), link);
      continue;
    }
    const parent = path.dirname(at);
    if (parent === at) return path.join(at, ...rest);
    rest.unshift(path.basename(at));
    at = parent;
  }
}

function readLink(file) {
  try { return fs.readlinkSync(file); } catch { return null; }
}

const lockFolder = (real) => `${real}.saving`;

function createIfMissing(file, text) {
  try { fs.writeFileSync(file, text, { flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
}

// ── Is it safe to read yet? ─────────────────────────────────────────────────

/**
 * `attempt()` returns `{ bytes, stamp }` when it's safe to read, with null
 * bytes for a file that doesn't exist yet, or null to ask again shortly.
 * It never waits, so a watcher can use it without holding anything up.
 *
 * - `hadContents`: the caller has seen something in this file before.
 * - `missingIsNew`: a file that stays missing means a new one, even so.
 * - `anyContents`: the caller is replacing the file whatever is in it.
 */
export function createReader(file, opts = {}) {
  return readerFor(realFile(file), opts);
}

function readerFor(real, { hadContents = false, missingIsNew = false, anyContents = false, settleMs = SETTLE_MS } = {}) {
  const folder = lockFolder(real);
  const folderWasThere = fs.existsSync(folder);
  let unsettledSince = null;
  let deniedSince = null;
  let quiet = null;

  const isLastSave = (stamp) => {
    try { return fs.readFileSync(path.join(folder, 'last-save'), 'utf8') === stamp; } catch { return false; }
  };
  const isQuiet = (stat, stamp) => {
    const age = Date.now() - Number(stat.mtimeMs);
    if (age >= QUIET_MS) return true;
    if (quiet?.stamp !== stamp) quiet = { stamp, since: now() };
    return now() - quiet.since >= QUIET_MS;
  };
  const wasSavedBefore = () => hadContents || folderWasThere || fs.existsSync(path.join(folder, 'last-save'));

  function look() {
    const stat = fs.statSync(real, { bigint: true, throwIfNoEntry: false });
    if (stat && !stat.isFile()) throw new SafeFileError('denied', "It isn't a file.");
    if (!anyContents && (stat ? stat.size === 0n : wasSavedBefore())) {
      unsettledSince ??= now();
      if (now() - unsettledSince < settleMs) return null;
      if (stat) throw new SafeFileError('empty', 'The file is empty.');
      if (hadContents && !missingIsNew) throw new SafeFileError('gone', 'The file is gone.');
    }
    if (!stat) return { bytes: null, stamp: null };
    unsettledSince = null;
    const stamp = stampOf(stat);
    if (!anyContents && !isLastSave(stamp) && !isQuiet(stat, stamp)) return null;
    const bytes = fs.readFileSync(real);
    if (fileStamp(real) !== stamp) return null;
    hadContents = true;
    return { bytes, stamp };
  }

  return {
    attempt() {
      try {
        const found = look();
        deniedSince = null;
        return found;
      } catch (error) {
        if (error instanceof SafeFileError) throw error;
        if (error.code === 'ENOENT') return null;
        deniedSince ??= now();
        if (isPassing(error) && now() - deniedSince < DENIED_GRACE_MS) return null;
        throw denied(error);
      }
    },
  };
}

async function readWhenSafe(reader, deadline, signal) {
  for (;;) {
    signal?.throwIfAborted();
    try {
      const found = reader.attempt();
      if (found) return found;
      if (now() >= deadline) throw new SafeFileError('timeout', 'Another program was still changing the file.');
    } catch (error) {
      const openElsewhere = error.cause?.code === 'EBUSY';
      if (!openElsewhere || now() >= deadline) throw error;
    }
    await pause();
  }
}

/** Read a file once it's safe to. */
export function readFileSafely(file, opts = {}) {
  return readWhenSafe(createReader(file, opts), now() + (opts.timeoutMs ?? SAVE_TIMEOUT_MS));
}

// ── The lock ────────────────────────────────────────────────────────────────
//
// The lock is a SQLite write that's started and never finished. The operating
// system drops it if the process ends. Nothing else may open lock.db: on Mac
// and Linux, closing a file drops every lock this process has on it.

async function takeLock(folder, deadline, signal) {
  const file = path.join(folder, 'lock.db');
  let deniedSince = null;
  for (;;) {
    let db = null;
    let taken = false;
    try {
      fs.mkdirSync(folder, { recursive: true });
      createIfMissing(path.join(folder, '.gitignore'), '*\n');
      createIfMissing(file, '');
      const id = fileId(file);
      db = openDatabase(file);
      db.exec('PRAGMA journal_mode = MEMORY');
      // If the file is replaced while we wait, others are waiting on the new one.
      while (id !== null && fileId(file) === id) {
        if (!tryLock(db)) {
          if (now() >= deadline) throw heldError(folder);
          signal?.throwIfAborted();
          await pause(folder);
          continue;
        }
        writeHolder(folder);
        taken = true;
        return {
          isOurs: () => fileId(file) === id,
          release() {
            try { db.exec('ROLLBACK'); } catch { /* closing releases it too */ }
            db.close();
          },
        };
      }
    } catch (error) {
      if (error instanceof SafeFileError) throw error;
      signal?.throwIfAborted();
      const folderWentAway = error.code === 'ENOENT' || (isCantOpen(error) && !fs.existsSync(folder));
      if (!folderWentAway && !isBusy(error)) {
        deniedSince ??= now();
        const mayPass = isPassing(error) || (process.platform === 'win32' && isCantOpen(error));
        if (!mayPass || now() - deniedSince >= DENIED_GRACE_MS) throw cantLock(file, error);
      }
    } finally {
      if (!taken) db?.close();
    }
    if (now() >= deadline) throw new SafeFileError('timeout', 'The lock folder keeps going away.');
    await pause();
  }
}

function cantLock(file, error) {
  return new SafeFileError('denied', error.path ? error.message : `Couldn't lock ${file}: ${error.message}`, error);
}

function tryLock(db) {
  try {
    db.exec('BEGIN IMMEDIATE');
    // Without a write, SQLite lets everyone in when lock.db is read-only.
    db.exec('PRAGMA user_version = 1');
    return true;
  } catch (error) {
    if (!isBusy(error)) throw error;
    if (db.isTransaction) db.exec('ROLLBACK');
    return false;
  }
}

function writeHolder(folder) {
  const holder = { pid: process.pid, name: path.parse(process.execPath).name, since: Date.now() };
  try { fs.writeFileSync(path.join(folder, 'holder'), JSON.stringify(holder)); } catch { /* only used in messages */ }
}

function heldError(folder) {
  try {
    const { pid, name, since } = JSON.parse(fs.readFileSync(path.join(folder, 'holder'), 'utf8'));
    const time = new Date(since).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    return new SafeFileError('held', `Process ${pid} (${name}) has had the file locked since ${time}.`);
  } catch {
    return new SafeFileError('held', 'Another process has had the file locked for too long.');
  }
}

// ── Saving ──────────────────────────────────────────────────────────────────

/**
 * Change a file. `change(bytes)` gets what's in it, or null if it doesn't
 * exist, and returns `{ next, value }`: the new contents, or null to leave
 * the file alone, and anything the caller wants back. It may be run more than
 * once, and only its last run is saved. If it throws, nothing is saved.
 *
 * Aborting `signal` stops it if the change isn't saved yet: it throws the
 * signal's reason, and the file is as it was. After that, it finishes as usual.
 *
 * `deadline` is on the `performance.now()` clock. `onStep` is for tests.
 */
export async function saveFile(file, change, { deadline = now() + SAVE_TIMEOUT_MS, signal, onStep, ...readerOpts } = {}) {
  const real = realFile(file); // 1
  const folder = lockFolder(real);
  const reader = readerFor(real, readerOpts);
  /** The last version whose rename failed, in case it worked after all. */
  let attempted = null;
  /** After a failed rename, it can't stop until it has seen whether that worked. */
  const stopSignal = () => (attempted ? undefined : signal);
  await onStep?.(1);

  for (;;) {
    const endTurn = await takeTurn(folder, deadline, stopSignal()); // 2
    if (!endTurn) throw heldError(folder);
    let lock = null;
    try {
      lock = await takeLock(folder, deadline, stopSignal());
      await onStep?.(2);
      const saved = await saveWithLock(lock);
      if (saved) {
        await onStep?.(8);
        return saved;
      }
    } finally {
      lock?.release();
      endTurn();
    }
    if (now() >= deadline) throw new SafeFileError('timeout', 'The lock folder keeps going away.');
    await pause();
  }

  /** Null if the lock was lost, because someone deleted its folder. */
  async function saveWithLock(lock) {
    let version = null;
    for (;;) {
      const current = await readWhenSafe(reader, deadline, stopSignal()); // 3, and 6 once there's a version
      if (attempted && sameBytes(current.bytes, attempted.bytes)) return finish(attempted);
      signal?.throwIfAborted();

      if (!version || !sameBytes(current.bytes, version.madeFrom)) {
        await onStep?.(3);
        if (current.bytes) checkWritable(real);
        const { next, value } = change(current.bytes); // 4
        await onStep?.(4);
        if (next === null) return { value, bytes: current.bytes, stamp: current.stamp };
        version = writeNext(Buffer.from(next), value, current.bytes); // 5
        if (!version) return null;
        await onStep?.(5);
        continue;
      }

      if (!lock.isOurs()) return null;
      await onStep?.(6);
      if (now() >= deadline) {
        const why = attempted ? `Another program has the file open. (${attempted.error.message})` : 'It took too long.';
        throw new SafeFileError('timeout', why);
      }
      signal?.throwIfAborted();
      try {
        fs.renameSync(version.path, real); // 7
      } catch (error) {
        attempted = { ...version, error };
        if (error.code === 'ENOENT') version = null;
        else if (!isPassing(error)) throw denied(error);
        await pause();
        continue;
      }
      await onStep?.(7);
      return finish(version);
    }
  }

  function writeNext(bytes, value, madeFrom) {
    const next = path.join(folder, `next-${crypto.randomBytes(6).toString('hex')}`);
    try {
      for (const name of fs.readdirSync(folder)) {
        if (name.startsWith('next-')) removeIfPossible(path.join(folder, name));
      }
      const mode = fs.statSync(real, { throwIfNoEntry: false })?.mode;
      const fd = fs.openSync(next, 'wx', mode === undefined ? 0o666 : 0o600);
      try {
        fs.writeFileSync(fd, bytes);
        if (mode !== undefined && process.platform !== 'win32') fs.fchmodSync(fd, mode & 0o7777);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      return { path: next, bytes, value, madeFrom, stamp: fileStamp(next) };
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      removeIfPossible(next);
      throw denied(error);
    }
  }

  function finish({ bytes, value, stamp }) { // 8
    // The change is saved by now. This is only a shortcut for the next read.
    try { fs.writeFileSync(path.join(folder, 'last-save'), stamp); } catch { /* it's read the slow way */ }
    return { value, bytes, stamp };
  }
}

function removeIfPossible(file) {
  try { fs.rmSync(file, { force: true }); } catch { /* the next save tries again */ }
}

function checkWritable(file) {
  try { fs.accessSync(file, fs.constants.W_OK); }
  catch (error) {
    if (error.code !== 'ENOENT') throw new SafeFileError('denied', 'The file is read-only.', error);
  }
}
