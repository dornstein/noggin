// The promises made in docs/plans/2026-12-reliable-saving.md about saving a
// file: nothing reported as saved is lost, and the file is always complete.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { readFileSafely, saveFile } from '../providers/safe-file.mjs';
import { openDatabase, pause, takeTurn } from '../providers/sqlite.mjs';
import { waitFor } from './provider-fixtures.mjs';
import { startWorker, withFolder } from './saving-helpers.mjs';
import { append } from './saving-worker.mjs';

const onWindows = process.platform === 'win32';
const lines = (file) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
const within = (ms) => performance.now() + ms;
const LONG_AGO = new Date('2020-01-01');

/** A file noggin has saved once, containing `first`. */
const withFile = (run) => withFolder(async (dir) => {
  const file = path.join(dir, 'file.txt');
  await saveFile(file, append('first'));
  await run({ dir, file, folder: `${file}.saving` });
});

/** `instead` gets the real function, already given its arguments, and the arguments. */
async function withReplaced(name, instead, run) {
  const real = fs[name];
  fs[name] = (...args) => instead(() => real(...args), ...args);
  try { await run(); } finally { fs[name] = real; }
}

/** Do something else the first time a function is used on `file`. */
const onceFor = (file, instead) => {
  let done = false;
  return (real, first, ...rest) => {
    if (done || first !== file) return real();
    done = true;
    return instead(real, first, ...rest);
  };
};

describe('saving a file', () => {
  it('returns what the change said, and leaves nothing behind but the lock folder', () => withFile(async ({ dir, file, folder }) => {
    const saved = await saveFile(file, append('second'));
    assert.equal(saved.value, 'second');
    assert.deepEqual(lines(file), ['first', 'second']);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['file.txt', 'file.txt.saving']);
    assert.deepEqual(fs.readdirSync(folder).sort(), ['.gitignore', 'holder', 'last-save', 'lock.db']);
    assert.equal(fs.readFileSync(path.join(folder, '.gitignore'), 'utf8'), '*\n');
  }));

  it('leaves the file alone when nothing changed, or the change fails', () => withFile(async ({ file }) => {
    const before = fs.statSync(file, { bigint: true });
    assert.equal((await saveFile(file, () => ({ next: null, value: 'same' }))).value, 'same');
    await assert.rejects(saveFile(file, () => { throw new Error('no good'); }), /no good/);
    const after = fs.statSync(file, { bigint: true });
    assert.deepEqual([after.mtimeNs, after.ino], [before.mtimeNs, before.ino]);
    await saveFile(file, append('second'));
    assert.deepEqual(lines(file), ['first', 'second']);
  }));

  it('keeps every change when many are made at once in one process', () => withFile(async ({ file }) => {
    const added = Array.from({ length: 25 }, (_, i) => `line-${i}`);
    await Promise.all(added.map((line) => saveFile(file, append(line))));
    assert.deepEqual(lines(file).sort(), ['first', ...added].sort());
  }));

  it('uses one lock for a file however it is written', () => withFile(async ({ dir, file }) => {
    const other = path.join(dir, 'link.txt');
    try { fs.symlinkSync(file, other); } catch (error) { if (error.code !== 'EPERM') throw error; }
    if (fs.existsSync(other)) {
      await saveFile(other, append('through the link'));
      assert.ok(fs.lstatSync(other).isSymbolicLink());
      assert.equal(fs.existsSync(`${other}.saving`), false);
    }
    const upper = path.join(dir, 'FILE.txt');
    if (fs.existsSync(upper)) await saveFile(upper, append('in capitals'));
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name.endsWith('.saving')), ['file.txt.saving']);
    assert.equal(lines(file)[0], 'first');
  }));

  it('creates the file a dangling link points to', { skip: onWindows }, () => withFolder(async (dir) => {
    const target = path.join(dir, 'real', 'file.txt');
    fs.mkdirSync(path.dirname(target));
    fs.symlinkSync(path.join('real', 'file.txt'), path.join(dir, 'link.txt'));
    await saveFile(path.join(dir, 'link.txt'), append('first'));
    assert.deepEqual(lines(target), ['first']);
  }));

  it('keeps the file private if it was', { skip: onWindows }, () => withFile(async ({ file }) => {
    fs.chmodSync(file, 0o600);
    await saveFile(file, append('second'));
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  }));

  it('says so at once when the file is read-only', () => withFile(async ({ file }) => {
    fs.chmodSync(file, 0o444);
    const started = performance.now();
    await assert.rejects(saveFile(file, append('second')), { reason: 'denied', message: 'The file is read-only.' });
    assert.ok(performance.now() - started < 2000);
    assert.deepEqual(lines(file), ['first']);
    fs.chmodSync(file, 0o644);
  }));

  it('refuses a folder', () => withFolder(async (dir) => {
    await assert.rejects(saveFile(dir, append('x')), { reason: 'denied', message: "It isn't a file." });
    fs.rmSync(`${dir}.saving`, { recursive: true, force: true });
  }));

  it('still reports the change as saved when writing last-save fails', () => withFile(async ({ file, folder }) => {
    const lastSave = path.join(folder, 'last-save');
    fs.rmSync(lastSave);
    fs.mkdirSync(lastSave);
    assert.equal((await saveFile(file, append('second'))).value, 'second');
    await saveFile(file, append('third'));
    assert.deepEqual(lines(file), ['first', 'second', 'third']);
  }));

  it('notices when a rename that failed had worked after all', () => withFile(async ({ file }) => {
    // Network folders do this: the reply is lost, and asking again finds nothing to rename.
    for (const code of onWindows ? ['EPERM', 'ENOENT'] : ['ENOENT']) {
      let failed = false;
      await withReplaced('renameSync', (rename) => {
        rename();
        if (failed) return;
        failed = true;
        throw Object.assign(new Error(`${code}: it only looked that way`), { code });
      }, async () => { assert.equal((await saveFile(file, append(code))).value, code); });
    }
    assert.deepEqual(lines(file), onWindows ? ['first', 'EPERM', 'ENOENT'] : ['first', 'ENOENT']);
  }));

  it('is on disk before it replaces the old version', () => withFile(async ({ file }) => {
    const happened = [];
    const note = (what) => (real) => { happened.push(what); return real(); };
    await withReplaced('fsyncSync', note('flushed'), () => withReplaced('renameSync', note('swapped in'), () => saveFile(file, append('second'))));
    assert.deepEqual(happened, ['flushed', 'swapped in']);
  }));

  it('does not save without the lock when lock.db is read-only', () => withFile(async ({ file, folder }) => {
    fs.chmodSync(path.join(folder, 'lock.db'), 0o444);
    await assert.rejects(saveFile(file, append('second')), { reason: 'denied' });
    fs.chmodSync(path.join(folder, 'lock.db'), 0o644);
    assert.deepEqual(lines(file), ['first']);
  }));

  it('tries again when Windows refuses for a moment', { skip: !onWindows }, () => withFile(async ({ file }) => {
    const real = fs.realpathSync.native(file);
    const refuse = onceFor(real, () => { throw Object.assign(new Error('EPERM: a virus scan'), { code: 'EPERM' }); });
    await withReplaced('readFileSync', refuse, () => saveFile(file, append('second')));
    assert.deepEqual(lines(file), ['first', 'second']);
  }));
});

describe('a process that stops while saving', () => {
  for (const step of [1, 2, 3, 4, 5, 6, 7, 8]) {
    it(`killed at step ${step}: the file is complete, and the next save works by itself`, () => withFile(async ({ file, folder }) => {
      const { signal, problems } = await startWorker({ mode: 'die', file, step, line: 'second' }).ended;
      assert.ok(onWindows || signal === 'SIGKILL', problems);
      const expected = step >= 7 ? ['first', 'second'] : ['first'];
      assert.deepEqual(lines(file), expected);

      const started = performance.now();
      await saveFile(file, append('third'));
      assert.ok(performance.now() - started < 5000);
      assert.deepEqual(lines(file), [...expected, 'third']);
      assert.deepEqual(fs.readdirSync(folder).filter((name) => name.startsWith('next-')), []);
    }));
  }

  it('frozen while it has the lock: others say who has it, and nothing is overwritten', () => withFile(async ({ file }) => {
    const { messages, ended } = startWorker({
      mode: 'freeze', file, step: 6, line: 'late', forMs: 2500, timeoutMs: 1500,
    });
    const { frozen } = await waitFor(() => messages[0], { label: 'the worker has the lock', timeoutMs: 10_000 });
    await assert.rejects(saveFile(file, append('blocked'), { deadline: within(400) }), (error) => {
      assert.equal(error.reason, 'held');
      assert.match(error.message, new RegExp(`^Process ${frozen} \\(${path.parse(process.execPath).name}\\) has had the file locked since \\d\\d:\\d\\d\\.$`));
      return true;
    });
    // Waits for the lock, and has it as soon as the frozen process carries on and gives up.
    await saveFile(file, append('next'));
    await ended;
    assert.deepEqual(messages[1], { failed: 'It took too long.' });
    assert.deepEqual(lines(file), ['first', 'next']);
  }));

  it('saving without a break: the lock is free for others now and then', () => withFile(async ({ file, folder }) => {
    let timesFree = 0;
    const other = setInterval(() => {
      const db = openDatabase(path.join(folder, 'lock.db'));
      try { db.exec('BEGIN IMMEDIATE'); timesFree += 1; } catch { /* taken */ } finally { db.close(); }
    }, 1);
    const until = within(500);
    while (performance.now() < until) await saveFile(file, append('again'));
    clearInterval(other);
    assert.ok(timesFree >= 2, `${timesFree} times`);
  }));

  it('saving without a break in two places at once: another process still gets the lock', () => withFile(async ({ file }) => {
    const slowly = (line) => (bytes) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); return append(line)(bytes); };
    const other = startWorker({ mode: 'addLines', file, name: 'other', count: 3 });
    const until = within(8000);
    const keepSaving = async (line) => {
      while (other.messages.length < 3 && performance.now() < until) await saveFile(file, slowly(line));
    };
    await Promise.all([keepSaving('a'), keepSaving('b')]);
    assert.equal(other.messages.length, 3);
    assert.equal((await other.ended).problems, '');
  }));

  const haveWaited = async (file, ms) => {
    const leave = await takeTurn(file, within(5000));
    const until = within(ms);
    while (performance.now() < until) await pause(file);
    leave();
  };

  it('after a long wait, it tries less often for a while, so that others go first', async () => {
    await haveWaited('some file', 400);
    (await takeTurn('some file', within(5000)))();
    const started = performance.now();
    await pause('some file');
    await pause('some file');
    assert.ok(performance.now() - started > 75);
  });

  it('after a long wait, it stops holding back when nobody else is there', async () => {
    await haveWaited('a quiet file', 2500);
    const started = performance.now();
    for (let i = 0; i < 45; i += 1) (await takeTurn('a quiet file', within(5000)))();
    assert.ok(performance.now() - started < 2000);
  });

  it('a save that is out of time does not blame whoever saved last', () => withFile(async ({ file }) => {
    await saveFile(file, append('second'));
    await assert.rejects(saveFile(file, append('late'), { deadline: within(-1) }), { reason: 'timeout' });
    assert.deepEqual(lines(file), ['first', 'second']);
  }));

  it('a save that gives up while it waits its turn says so in time, and does not hold up the next', () => withFile(async ({ file, folder }) => {
    const other = openDatabase(path.join(folder, 'lock.db'));
    other.exec('BEGIN IMMEDIATE; PRAGMA user_version = 1');
    const patient = saveFile(file, append('patient'));
    const asked = performance.now();
    await assert.rejects(saveFile(file, append('hasty'), { deadline: within(200) }), { reason: 'held' });
    assert.ok(performance.now() - asked < 1000);
    const last = saveFile(file, append('last'));
    other.exec('ROLLBACK');
    other.close();
    await Promise.all([patient, last]);
    assert.deepEqual(lines(file), ['first', 'patient', 'last']);
  }));
});

describe('stopping a save', () => {
  const reason = new Error('changed my mind');

  for (const step of [1, 2, 3, 4, 5, 6, 7, 8]) {
    it(`at step ${step}: it's ${step >= 7 ? 'too late, and reported as saved' : 'as if it was never asked for'}`, () => withFile(async ({ file }) => {
      const stopping = new AbortController();
      const saving = saveFile(file, append('second'), {
        signal: stopping.signal, onStep: (at) => { if (at === step) stopping.abort(reason); },
      });
      if (step >= 7) assert.equal((await saving).value, 'second');
      else await assert.rejects(saving, reason);
      const expected = step >= 7 ? ['first', 'second'] : ['first'];
      assert.deepEqual(lines(file), expected);
      await saveFile(file, append('third'));
      assert.deepEqual(lines(file), [...expected, 'third']);
    }));
  }

  it('while it waits for the lock, or its turn: it stops at once, and does not hold up the next', () => withFile(async ({ file, folder }) => {
    const other = openDatabase(path.join(folder, 'lock.db'));
    other.exec('BEGIN IMMEDIATE; PRAGMA user_version = 1');
    const saves = ['has its turn', 'in line'].map((line) => {
      const stopping = new AbortController();
      return { stopping, saving: saveFile(file, append(line), { signal: stopping.signal, deadline: within(5000) }) };
    });
    const next = saveFile(file, append('next'));
    await sleep(50);
    const asked = performance.now();
    for (const { stopping, saving } of saves.reverse()) {
      stopping.abort(reason);
      await assert.rejects(saving, reason);
    }
    assert.ok(performance.now() - asked < 1000);
    other.exec('ROLLBACK');
    other.close();
    await next;
    assert.deepEqual(lines(file), ['first', 'next']);
  }));

  it('after a rename that failed: it says what really happened', () => withFile(async ({ file }) => {
    for (const worked of onWindows ? [true, false] : [true]) {
      const stopping = new AbortController();
      const line = worked ? 'worked after all' : 'failed';
      await withReplaced('renameSync', (rename) => {
        if (worked) rename();
        stopping.abort(reason);
        const code = onWindows ? 'EPERM' : 'ENOENT';
        throw Object.assign(new Error(code), { code });
      }, async () => {
        const saving = saveFile(file, append(line), { signal: stopping.signal });
        if (worked) assert.equal((await saving).value, line);
        else await assert.rejects(saving, reason);
      });
    }
    assert.deepEqual(lines(file), ['first', 'worked after all']);
  }));
});

describe('someone else changing the file while it is being saved', () => {
  const HAPPENS = {
    'emptied, then written': async (file) => {
      const before = fs.readFileSync(file);
      fs.writeFileSync(file, '');
      setTimeout(() => fs.writeFileSync(file, `${before}edit\n`), 200);
    },
    'removed, then written': async (file) => {
      const before = fs.readFileSync(file);
      fs.rmSync(file);
      setTimeout(() => fs.writeFileSync(file, `${before}edit\n`), 200);
    },
    'replaced': async (file) => {
      fs.writeFileSync(`${file}.git`, `${fs.readFileSync(file)}edit\n`);
      fs.renameSync(`${file}.git`, file);
    },
    'written in two goes': async (file) => {
      const before = fs.readFileSync(file);
      fs.writeFileSync(file, before.subarray(0, 3));
      setTimeout(() => fs.writeFileSync(file, `${before}edit\n`), 40);
    },
  };
  for (const [what, happen] of Object.entries(HAPPENS)) {
    for (const step of [1, 2, 3, 4, 5]) {
      it(`${what}, at step ${step}: both changes are kept`, () => withFile(async ({ file }) => {
        let done = false;
        await saveFile(file, append('ours'), {
          onStep: async (at) => {
            if (at !== step || done) return;
            done = true;
            await happen(file);
          },
        });
        assert.deepEqual(lines(file), ['first', 'edit', 'ours']);
      }));
    }
  }

  it('keeps an edit made during the read itself', () => withFile(async ({ file }) => {
    const real = fs.realpathSync.native(file);
    const editAfterwards = onceFor(real, (read) => {
      const bytes = read();
      fs.writeFileSync(real, 'first\nedit\n');
      return bytes;
    });
    await withReplaced('readFileSync', editAfterwards, () => saveFile(file, (bytes) => {
      assert.equal(bytes.toString(), 'first\nedit\n');
      return append('ours')(bytes);
    }));
    assert.deepEqual(lines(file), ['first', 'edit', 'ours']);
  }));

  it('keeps an edit that has an old date on it', () => withFile(async ({ file }) => {
    let done = false;
    await saveFile(file, append('ours'), {
      onStep: (at) => {
        if (at !== 5 || done) return;
        done = true;
        fs.writeFileSync(file, 'first\nedit\n');
        fs.utimesSync(file, LONG_AGO, LONG_AGO);
      },
    });
    assert.deepEqual(lines(file), ['first', 'edit', 'ours']);
  }));

  it('keeps an edit made while another program has the file open', { skip: !onWindows }, () => withFile(async ({ file }) => {
    const script = '$f = [IO.File]::Open($args[0], "Open", "ReadWrite", "ReadWrite"); "open"; Start-Sleep -Milliseconds 700;'
      + ' $f.SetLength(0); $b = [Text.Encoding]::UTF8.GetBytes("first`nedit`n"); $f.Write($b, 0, $b.Length); $f.Flush();'
      + ' Start-Sleep -Milliseconds 700; $f.Close()';
    const editor = spawn('powershell', ['-NoProfile', '-Command', `& { ${script} } '${file}'`]);
    await new Promise((resolve) => { editor.stdout.once('data', resolve); });
    await saveFile(file, append('ours'));
    assert.deepEqual(lines(file), ['first', 'edit', 'ours']);
  }));

  it('waits for a program that has the file to itself', { skip: !onWindows }, () => withFile(async ({ file }) => {
    const script = `$f = [IO.File]::Open('${file}', "Open", "Read", "None"); "open"; Start-Sleep -Milliseconds 1700; $f.Close()`;
    const other = spawn('powershell', ['-NoProfile', '-Command', script]);
    await new Promise((resolve) => { other.stdout.once('data', resolve); });
    await saveFile(file, append('ours'));
    assert.deepEqual(lines(file), ['first', 'ours']);
  }));

  it('says why when another program never lets go of the file', { skip: !onWindows }, () => withFile(async ({ file }) => {
    const fd = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${file}', "Open", "Read", "ReadWrite"); "open"; Start-Sleep 20`]);
    try {
      await new Promise((resolve) => { fd.stdout.once('data', resolve); });
      await assert.rejects(saveFile(file, append('ours'), { deadline: within(600) }), {
        reason: 'timeout', message: /^Another program has the file open\. \(E/,
      });
    } finally {
      fd.kill();
      await new Promise((resolve) => { fd.once('close', resolve); });
    }
    assert.deepEqual(lines(file), ['first']);
  }));
});

describe('an empty or missing file', () => {
  const settleMs = 200;

  it('is never taken for a new one when it is empty', () => withFile(async ({ file }) => {
    fs.writeFileSync(file, '');
    await assert.rejects(saveFile(file, append('ours'), { settleMs }), { reason: 'empty' });
    assert.equal(fs.statSync(file).size, 0);
  }));

  it('is not taken for a new one when there was something in it', () => withFile(async ({ file }) => {
    fs.rmSync(file);
    await assert.rejects(saveFile(file, append('ours'), { settleMs, hadContents: true }), { reason: 'gone' });
    await assert.rejects(readFileSafely(file, { settleMs, hadContents: true }), { reason: 'gone' });
    assert.equal(fs.existsSync(file), false);
  }));

  it('goes missing for good partway through a save', () => withFile(async ({ file }) => {
    await assert.rejects(saveFile(file, append('ours'), {
      settleMs, onStep: (at) => { if (at === 5) fs.rmSync(file, { force: true }); },
    }), { reason: 'gone' });
    assert.equal(fs.existsSync(file), false);
  }));

  it('is a new one after a wait, when it had been saved before', () => withFile(async ({ file }) => {
    fs.rmSync(file);
    const started = performance.now();
    await saveFile(file, append('new'), { settleMs });
    assert.ok(performance.now() - started >= settleMs);
    assert.deepEqual(lines(file), ['new']);
  }));

  it('is a new one after a wait, when the caller said it would be', () => withFile(async ({ file }) => {
    fs.rmSync(file);
    await saveFile(file, append('new'), { settleMs, hadContents: true, missingIsNew: true });
    assert.deepEqual(lines(file), ['new']);
  }));

  it('is a new one at once, when it had never been saved', () => withFolder(async (dir) => {
    const file = path.join(dir, 'not', 'there', 'file.txt');
    const started = performance.now();
    await saveFile(file, append('new'), { settleMs: 5000 });
    assert.ok(performance.now() - started < 2500);
    assert.deepEqual(lines(file), ['new']);
  }));
});

describe('reading a file someone else is writing', () => {
  it('waits until it has stayed the same', () => withFolder(async (dir) => {
    const file = path.join(dir, 'file.txt');
    fs.writeFileSync(file, 'half');
    let writes = 0;
    const timer = setInterval(() => {
      writes += 1;
      fs.appendFileSync(file, '.');
      if (writes === 5) clearInterval(timer);
    }, 40);
    const { bytes } = await readFileSafely(file);
    assert.equal(bytes.toString(), 'half.....');
  }));

  it('reads one dated in the future once it has stayed the same', () => withFolder(async (dir) => {
    const file = path.join(dir, 'file.txt');
    fs.writeFileSync(file, 'later');
    fs.utimesSync(file, new Date('2100-01-01'), new Date('2100-01-01'));
    const started = performance.now();
    assert.equal((await readFileSafely(file)).bytes.toString(), 'later');
    assert.ok(performance.now() - started >= 95);
  }));

  it('does not wait for one noggin wrote', () => withFile(async ({ file }) => {
    await saveFile(file, append('second'));
    const started = performance.now();
    await readFileSafely(file);
    assert.ok(performance.now() - started < 60);
  }));
});

describe('deleting the lock folder while it is in use', () => {
  const removeFolder = (folder) => {
    // Windows keeps the files that are open.
    try { fs.rmSync(folder, { recursive: true, force: true }); } catch (error) { if (!onWindows) throw error; }
  };
  for (const step of [1, 2, 3, 4, 5, 6]) {
    it(`at step ${step}: the change is kept`, () => withFile(async ({ file, folder }) => {
      let done = false;
      await saveFile(file, append('second'), {
        onStep: (at) => {
          if (at !== step || done) return;
          done = true;
          removeFolder(folder);
        },
      });
      await saveFile(file, append('third'));
      assert.deepEqual(lines(file), ['first', 'second', 'third']);
    }));

    it(`at step ${step}, with someone else saving at once: both changes are kept`, () => withFile(async ({ file, folder }) => {
      let other = null;
      await saveFile(file, append('ours'), {
        onStep: async (at) => {
          if (at !== step || other) return;
          removeFolder(folder);
          other = startWorker({ mode: 'addLines', file, name: 'theirs', count: 1 });
          // With a new lock.db the other process can finish now. On Windows it's waiting for ours.
          await Promise.race([other.ended, sleep(onWindows ? 400 : 10_000)]);
        },
      });
      assert.equal((await other.ended).problems, '');
      assert.deepEqual(lines(file).sort(), ['first', 'ours', 'theirs-0']);
    }));
  }

  it('waits for whoever has the new lock before swapping in', { skip: onWindows && 'it cannot be deleted' }, () => withFile(async ({ file, folder }) => {
    let other = null;
    await saveFile(file, append('ours'), {
      onStep: async (at) => {
        if (at !== 5 || other) return;
        removeFolder(folder);
        other = startWorker({ mode: 'freeze', file, step: 2, line: 'theirs', forMs: 300, timeoutMs: 10_000 });
        await waitFor(() => other.messages[0], { label: 'the other process has the new lock', timeoutMs: 10_000 });
      },
    });
    assert.equal((await other.ended).problems, '');
    assert.deepEqual(lines(file), ['first', 'theirs', 'ours']);
  }));
});
