// AUTO-SYNCED FROM engine/providers/sqlite.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// The SQLite that comes with Node, loaded the first time it's needed.
//
// Node only. Nothing that runs in a browser may import this.

const BUSY = 5;
const LOCKED = 6;
const CORRUPT = 11;
const CANT_OPEN = 14;
const NOT_A_DATABASE = 26;

let sqlite = null;

function loadSqlite() {
  if (sqlite) return sqlite;
  const { emitWarning } = process;
  // Node 22 and 24 print "SQLite is an experimental feature" on first use.
  process.emitWarning = (warning, ...rest) => {
    if (!/SQLite/.test(String(warning?.message ?? warning))) emitWarning.call(process, warning, ...rest);
  };
  try {
    sqlite = process.getBuiltinModule?.('node:sqlite') ?? null;
  } finally {
    process.emitWarning = emitWarning;
  }
  if (!sqlite) throw new Error(`noggin needs Node 22.16 or later, and this is ${process.version}`);
  return sqlite;
}

/** Open a database. A busy one reports so at once: callers do their own waiting. */
export function openDatabase(file) {
  const { DatabaseSync } = loadSqlite();
  return new DatabaseSync(file);
}

// ── Taking turns ────────────────────────────────────────────────────────────

const PAUSE_MIN_MS = 5;
const PAUSE_MAX_MS = 15;
const TURN_MS = 100;
const LONG_WAIT_MS = 200;
const STEP_BACK = 8;
const FREE_TRIES = 5;
/**
 * file -> this process's line for it: where the line ends, when the one at the
 * front first tried and how long it has waited for other processes, when the last
 * one left, since when it's been saving without a break, until when it lets other
 * processes go first, and how many times in a row it was free at the first try.
 */
const turns = new Map();

/**
 * How long to wait between tries. Random, so that nobody's always first.
 *
 * Pass `file` when waiting for other processes to unlock it. After a long wait,
 * a process tries less often for as long as that wait was, or until nobody else
 * seems to be there: the file was free at the first try five times in a row.
 * Without that, who's next is pure luck, and on a slow disk someone can be
 * unlucky for 30 seconds.
 */
export async function pause(file) {
  const turn = turns.get(file);
  const times = turn && performance.now() < turn.stepBackUntil ? STEP_BACK : 1;
  const ms = times * (PAUSE_MIN_MS + Math.random() * (PAUSE_MAX_MS - PAUSE_MIN_MS));
  await new Promise((resolve) => { setTimeout(resolve, ms); });
  if (turn) turn.waited = performance.now() - turn.began;
}

/**
 * Call this before locking `file`, and what it returns after unlocking it,
 * whatever happened in between. Everything in this process that saves the file
 * stands in one line for it, in the order it called this. Null if it's still in
 * line at `deadline`. Check the time again after locking: only then is it clear
 * whether another process was to blame. Throws the reason if `signal` is aborted
 * while it's in line.
 *
 * Other processes only look in now and then, so one that saves without a break
 * would beat them every time. After a while, this makes it wait too.
 */
export async function takeTurn(file, deadline, signal) {
  const turn = turns.get(file) ?? { last: Promise.resolve(), began: 0, waited: 0, left: -Infinity, since: 0, stepBackUntil: 0, free: 0 };
  turns.set(file, turn);
  const before = turn.last;
  let leave;
  const left = new Promise((resolve) => { leave = resolve; });
  turn.last = before.then(() => left);
  if (!await isDoneBy(before, deadline, signal)) {
    leave();
    signal?.throwIfAborted();
    return null;
  }
  const front = performance.now();
  if (front - turn.left > PAUSE_MAX_MS) {
    turn.since = front;
  } else if (front - turn.since > TURN_MS || front < turn.stepBackUntil) {
    await pause(file);
    turn.since = performance.now();
  }
  turn.began = performance.now();
  turn.waited = 0;
  return () => {
    turn.left = performance.now();
    turn.free = turn.waited === 0 ? turn.free + 1 : 0;
    if (turn.free >= FREE_TRIES) turn.stepBackUntil = 0;
    else if (turn.waited > LONG_WAIT_MS) turn.stepBackUntil = turn.left + turn.waited;
    leave();
  };
}

function isDoneBy(promise, deadline, signal) {
  let timer;
  let stop;
  const late = new Promise((resolve) => {
    stop = () => resolve(false);
    timer = setTimeout(stop, Math.max(0, deadline - performance.now()));
    signal?.addEventListener('abort', stop);
    if (signal?.aborted) stop();
  });
  return Promise.race([promise.then(() => true), late]).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  });
}

// ── What went wrong ─────────────────────────────────────────────────────────

const resultCode = (error) => (typeof error?.errcode === 'number' ? error.errcode & 0xff : null);

/** Whether another connection has the database locked. */
export function isBusy(error) {
  const code = resultCode(error);
  return code === BUSY || code === LOCKED;
}

export function isCantOpen(error) {
  return resultCode(error) === CANT_OPEN;
}

export function isDamaged(error) {
  const code = resultCode(error);
  return code === CORRUPT || code === NOT_A_DATABASE;
}
