// Takes each protection out of the code that saves, one at a time, and checks
// that a test notices. Run it after changing that code or its tests:
//
//   node scripts/check-protections.mjs [part of a name]

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const onWindows = process.platform === 'win32';

/** `only` names the systems where it makes a difference that a test can see. */
const SAVING_FILES = {
  package: 'engine',
  file: 'providers/safe-file.mjs',
  test: ['--test-timeout=20000', '--test-reporter=tap', 'test/safe-file.test.mjs'],
  protections: [
    { what: 'waiting for the lock', from: "    db.exec('BEGIN IMMEDIATE');\n    // Without", to: '    return true;\n    // Without' },
    { what: 'the write that makes the lock count', from: "    db.exec('PRAGMA user_version = 1');\n", to: '' },
    { what: 'letting others have a turn at the file', from: 'await takeTurn(folder, deadline, stopSignal())', to: '() => {}' },
    { what: 'giving up in time while waiting for its turn at the file', from: 'await takeTurn(folder, deadline, stopSignal())', to: 'await takeTurn(folder, deadline + 60_000, stopSignal())' },
    { what: 'stopping a canceled save while it waits its turn at the file', from: 'await takeTurn(folder, deadline, stopSignal())', to: 'await takeTurn(folder, deadline)' },
    { what: 'stopping a canceled save while it waits for the lock', from: '          signal?.throwIfAborted();\n          await pause(folder);', to: '          await pause(folder);' },
    { what: 'stopping a canceled save before swapping in', from: '      signal?.throwIfAborted();\n      try {', to: '      try {' },
    { what: "not saying a save was canceled when it's saved", from: '(attempted ? undefined : signal)', to: 'signal' },
    { what: "letting the next one go when a save couldn't get the lock", from: '      lock?.release();\n      endTurn();\n', to: '      if (lock) { lock.release(); endTurn(); }\n' },
    { what: 'checking lock.db before swapping in', from: '      if (!lock.isOurs()) return null;\n', to: '', only: 'posix' },
    { what: 'releasing the lock when a save fails', from: '    } finally {\n      lock?.release();\n', to: '    } finally {\n' },
    { what: 'one lock however the path is written', from: 'const real = realFile(file); // 1', to: 'const real = path.resolve(file);' },
    { what: 'reading again before swapping in', from: '!version || !sameBytes(current.bytes, version.madeFrom)', to: '!version' },
    { what: 'checking the file did not change while it was read', from: '    if (fileStamp(real) !== stamp) return null;\n', to: '' },
    { what: 'waiting while someone is still writing', from: ' && !isQuiet(stat, stamp)', to: ' && false' },
    { what: 'not trusting an empty file', from: '(stat ? stat.size === 0n : wasSavedBefore())', to: '(stat ? false : wasSavedBefore())' },
    { what: 'not trusting a missing file', from: '(stat ? stat.size === 0n : wasSavedBefore())', to: '(stat ? stat.size === 0n : false)' },
    { what: 'refusing to replace a file that is gone', from: "      if (hadContents && !missingIsNew) throw new SafeFileError('gone', 'The file is gone.');\n", to: '' },
    { what: 'remembering the file had something in it', from: '    hadContents = true;\n', to: '' },
    { what: 'noticing that a failed rename worked', from: 'if (attempted && sameBytes(current.bytes, attempted.bytes)) return finish(attempted);', to: '' },
    { what: 'giving up after the time limit', from: '      if (now() >= deadline) {\n        const why', to: '      if (false) {\n        const why' },
    { what: 'saying "saved" when last-save fails', from: "try { fs.writeFileSync(path.join(folder, 'last-save'), stamp); } catch { /* it's read the slow way */ }", to: "fs.writeFileSync(path.join(folder, 'last-save'), stamp);" },
    { what: 'flushing to disk', from: '        fs.fsyncSync(fd);\n', to: '' },
    { what: 'swapping in with a rename', from: 'fs.renameSync(version.path, real); // 7', to: 'fs.writeFileSync(real, version.bytes);' },
    { what: 'keeping permissions', from: 'fs.fchmodSync(fd, mode & 0o7777)', to: 'fs.fchmodSync(fd, 0o644)', only: 'posix' },
    { what: 'refusing a read-only file', from: '        if (current.bytes) checkWritable(real);\n', to: '' },
    { what: 'cleaning up after killed processes', from: "        if (name.startsWith('next-')) removeIfPossible(path.join(folder, name));\n", to: '' },
    { what: 'trying again when Windows refuses for a moment', from: 'if (isPassing(error) && now() - deniedSince < DENIED_GRACE_MS) return null;', to: '', only: 'windows' },
    { what: 'trying the rename again when the file is open', from: 'else if (!isPassing(error)) throw denied(error);', to: 'else throw denied(error);', only: 'windows' },
    { what: 'waiting for a file that is open elsewhere', from: '!openElsewhere || now() >= deadline', to: 'true', only: 'windows' },
  ],
};

const WAITING = {
  package: 'engine',
  file: 'providers/sqlite.mjs',
  test: ['--test-timeout=20000', '--test-reporter=tap', 'test/safe-file.test.mjs'],
  protections: [
    { what: 'letting others go first after a long wait', from: 'const STEP_BACK = 8;', to: 'const STEP_BACK = 1;' },
    { what: 'going back to normal when nobody else is there', from: '    if (turn.free >= FREE_TRIES) turn.stepBackUntil = 0;\n    else if (', to: '    if (' },
  ],
};

const DATABASE = {
  package: 'settings',
  file: 'src/state-db.ts',
  test: ['node_modules/vitest/vitest.mjs', 'run', '--bail=1', '--reporter=tap-flat', 'test/state-db.test.ts'],
  protections: [
    { what: 'letting nobody else read or write during a change', from: "db.exec('BEGIN EXCLUSIVE');", to: "db.exec('BEGIN');" },
    { what: 'letting others have a turn at the database', from: 'await takeTurn(file, deadline)', to: '() => {}' },
    { what: 'giving up in time while waiting for its turn at the database', from: 'await takeTurn(file, deadline)', to: 'await takeTurn(file, deadline + 60_000)' },
    { what: 'checking state.db after getting the lock', from: 'if (fileId(file) === connection!.id) {', to: 'if (true) {', only: 'posix' },
    { what: 'leaving a database with another layout alone', from: 'if (version === LAYOUT_VERSION) return true;', to: 'if (version !== 0) return true;' },
    { what: "leaving a database that isn't noggin's alone", from: "version === 0 && db.prepare('SELECT count(*) AS n FROM sqlite_schema').get()?.n === 0", to: 'version === 0' },
    { what: 'noting the version before reading', from: 'if (isUpToDate) seenVersion = version;', to: "if (isUpToDate) seenVersion = connect()?.prepare('PRAGMA data_version').get()?.data_version;" },
    { what: "leaving rows a change didn't touch alone", from: 'if (old.get(row.id) !== text) put.run(row.id, text);', to: 'put.run(row.id, text);' },
    { what: 'undoing a change that failed', from: '      undo(db);\n      throw error;', to: '      throw error;' },
    { what: "undoing a change that couldn't be written", from: '      undo(db);\n      disconnect();\n      throw explain(error);\n    }\n    view.last', to: '      throw explain(error);\n    }\n    view.last' },
    { what: 'letting go of a damaged database', from: '      if (!isBusy(error)) disconnect();\n      throw error;', to: '      throw error;', only: 'windows' },
    { what: 'waiting for a busy database', from: '        if (!isBusy(error)) {\n          disconnect();\n          deniedSince', to: '        {\n          disconnect();\n          deniedSince' },
    { what: 'giving up on a busy database after the time limit', from: '      if (now() >= deadline) throw tooBusy(timeoutMs);\n      let locked', to: '      let locked' },
    { what: 'not making a change whose time ran out while it waited its turn', from: '      if (now() >= deadline) throw tooBusy(timeoutMs);\n      let locked', to: '      if (deniedSince !== null && now() >= deadline) throw tooBusy(timeoutMs);\n      let locked' },
    { what: 'reading during a change without disturbing it', from: '    if (connection?.db.isTransaction) return view.table.read(connection.db);\n', to: '' },
    { what: 'counting the time limit from when a change was asked for', from: 'return await whenLocked(timeoutMs, deadline, ', to: 'return await whenLocked(timeoutMs, now() + timeoutMs, ' },
    { what: 'not making a change that got the database too late', from: 'if (locked && now() < deadline) return', to: 'if (locked) return' },
    { what: 'trying the database again when Windows refuses for a moment', from: 'if (!mayPass || now() - deniedSince >= DENIED_GRACE_MS) throw', to: 'throw', only: 'windows' },
    { what: "telling this process's own listeners", from: '    tell(view, outcome.state);\n', to: '' },
    { what: 'showing what was last read while busy', from: '      return view.last;', to: '      return view.table.empty;' },
    { what: 'saying what is wrong only once', from: 'if (isNews && !isDisposed)', to: 'if (!isDisposed)' },
    { what: 'not creating the database to read it', from: '      if (!create) return null;\n', to: '' },
    { what: 'keeping the database private', from: "'wx', 0o600", to: "'wx', 0o644", only: 'posix' },
    { what: "refusing what isn't a noggin's URI", from: "        if (uri !== '') requireNogginUri(uri);\n", to: '' },
    { what: "refusing cards for what isn't a noggin's URI", from: '        if (!alreadyThere.has(nogginUri)) requireNogginUri(nogginUri);\n', to: '' },
  ],
};

const GROUPS = [SAVING_FILES, WAITING, DATABASE];

function applies({ only }) {
  return !only || only === (onWindows ? 'windows' : 'posix');
}

/** A copy of the package beside the real one, so it finds the same packages and dependencies. */
function copyWithout({ package: name, file }, protection) {
  const dir = fs.mkdtempSync(path.join(root, '.protection-'));
  for (const entry of fs.readdirSync(path.join(root, name))) {
    if (!['node_modules', 'dist', '.protections'].includes(entry)) {
      fs.cpSync(path.join(root, name, entry), path.join(dir, entry), { recursive: true });
    }
  }
  fs.symlinkSync(path.join(root, name, 'node_modules'), path.join(dir, 'node_modules'), 'junction');
  if (!protection) return dir;
  const { what, from, to } = protection;
  const target = path.join(dir, file);
  const code = fs.readFileSync(target, 'utf8').replaceAll('\r\n', '\n');
  if (code.split(from).length !== 2) throw new Error(`"${what}" isn't in ${file} exactly once. Update this script.`);
  fs.writeFileSync(target, code.replace(from, () => to));
  return dir;
}

/** False if something still has it in use, which says nothing about the protections. */
function remove(dir) {
  try {
    // The link first, so nothing can follow it into the real dependencies.
    fs.rmSync(path.join(dir, 'node_modules'), { force: true });
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    return true;
  } catch {
    return false;
  }
}

/** With the processes it started, which would keep its folder in use. */
function killAll(child) {
  if (onWindows) spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)]);
  else try { process.kill(-child.pid, 'SIGKILL'); } catch { /* they've all ended */ }
}

/** The first test that fails, or null. With `why`, everything is run and what went wrong is included. */
function firstFailure(dir, test, { why = false } = {}) {
  const child = spawn(process.execPath, test, { cwd: dir, detached: !onWindows });
  let isKilled = false;
  return new Promise((resolve) => {
    let output = '';
    const read = (data) => {
      output += data;
      const found = /^\s*not ok \d+ - (.*)$/m.exec(output);
      if (!found || isKilled || why) return;
      isKilled = true;
      killAll(child);
      resolve(found[1]);
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.on('close', (code) => {
      const failure = /^\s*not ok \d+ - [^]{0,3000}/m.exec(output);
      resolve(code === 0 ? null : failure?.[0] ?? `it stopped: ${output.slice(-300)}`);
    });
  });
}

const wanted = process.argv[2] ?? '';
const jobs = GROUPS.flatMap((group) => {
  const protections = group.protections.filter(applies).filter(({ what }) => what.includes(wanted));
  // First with everything in place: tests that always fail would notice anything.
  return protections.length ? [null, ...protections].map((protection) => ({ group, protection })) : [];
});
let unnoticed = 0;
const stillInUse = [];

async function work() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { group, protection } = job;
    const dir = copyWithout(group, protection);
    try {
      const failed = await firstFailure(dir, group.test, { why: !protection });
      if (!protection) {
        if (failed) throw new Error(`The ${group.package} tests fail with every protection in place: ${failed}`);
        continue;
      }
      if (!failed) unnoticed += 1;
      console.log(failed ? `${protection.what}\n    noticed by: ${failed}` : `${protection.what}\n    NOT NOTICED`);
    } finally {
      if (!remove(dir)) stillInUse.push(dir);
    }
  }
}

await Promise.all(Array.from({ length: Math.max(1, Math.floor(os.availableParallelism() / 4)) }, work));
for (const dir of stillInUse) if (!remove(dir)) console.warn(`Couldn't delete ${dir}: something still has it in use.`);
if (unnoticed > 0) {
  console.error(`\n${unnoticed} can be removed without a test failing.`);
  process.exitCode = 1;
}
