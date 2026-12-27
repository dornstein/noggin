// Takes each protection out of the code that saves, one at a time, and checks
// that a test notices. Run it after changing that code or its tests:
//
//   node scripts/check-protections.mjs [part of a name]

import { spawn } from 'node:child_process';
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
  tests: ['test/safe-file.test.mjs'],
  protections: [
    { what: 'waiting for the lock', from: "    db.exec('BEGIN IMMEDIATE');\n    // Without", to: '    return true;\n    // Without' },
    { what: 'the write that makes the lock count', from: "    db.exec('PRAGMA user_version = 1');\n", to: '' },
    { what: 'checking lock.db after getting the lock', from: '        if (fileId(file) !== id) break;\n', to: '', only: 'posix' },
    { what: 'checking lock.db before swapping in', from: '      if (!lock.isOurs()) return null;\n', to: '', only: 'posix' },
    { what: 'releasing the lock when a save fails', from: '    } finally {\n      lock.release();\n    }', to: '    } finally {}' },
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

const GROUPS = [SAVING_FILES];

function applies({ only }) {
  return !only || only === (onWindows ? 'windows' : 'posix');
}

/** A copy of the package beside the real one, so it finds the same dependencies. */
function copyWithout({ package: name, file }, { what, from, to }) {
  const dir = fs.mkdtempSync(path.join(root, name, 'node_modules', '.protection-'));
  for (const entry of fs.readdirSync(path.join(root, name))) {
    if (!['node_modules', 'dist', '.protections'].includes(entry)) {
      fs.cpSync(path.join(root, name, entry), path.join(dir, entry), { recursive: true });
    }
  }
  const target = path.join(dir, file);
  const code = fs.readFileSync(target, 'utf8').replaceAll('\r\n', '\n');
  if (code.split(from).length !== 2) throw new Error(`"${what}" isn't in ${file} exactly once. Update this script.`);
  fs.writeFileSync(target, code.replace(from, () => to));
  return dir;
}

/** The first test that fails, or null. */
async function firstFailure(dir, tests) {
  for (const test of tests) {
    const child = spawn(process.execPath, ['--test-timeout=20000', '--test-reporter=tap', test], { cwd: dir });
    const failed = await new Promise((resolve) => {
      let output = '';
      const read = (data) => {
        output += data;
        const found = /^\s*not ok \d+ - (.*)$/m.exec(output);
        if (!found) return;
        resolve(found[1]);
        child.kill('SIGKILL');
      };
      child.stdout.on('data', read);
      child.stderr.on('data', read);
      child.on('close', (code) => resolve(code === 0 ? null : `it stopped: ${output.slice(-300)}`));
    });
    if (failed) return failed;
  }
  return null;
}

const wanted = process.argv[2] ?? '';
const jobs = GROUPS.flatMap((group) => group.protections.filter(applies).filter(({ what }) => what.includes(wanted)).map((protection) => ({ group, protection })));
let unnoticed = 0;

async function work() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { group, protection } = job;
    const dir = copyWithout(group, protection);
    try {
      const failed = await firstFailure(dir, group.tests);
      if (!failed) unnoticed += 1;
      console.log(failed ? `${protection.what}\n    noticed by: ${failed}` : `${protection.what}\n    NOT NOTICED`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    }
  }
}

await Promise.all(Array.from({ length: Math.max(1, Math.floor(os.availableParallelism() / 4)) }, work));
if (unnoticed > 0) {
  console.error(`\n${unnoticed} can be removed without a test failing.`);
  process.exitCode = 1;
}
