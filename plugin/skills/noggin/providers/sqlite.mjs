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
