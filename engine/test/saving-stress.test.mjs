// Many processes saving one noggin at once, while others are killed: every
// change reported as saved has to be there at the end.

import { it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { openFileNoggin } from '../providers/file.mjs';
import { waitFor } from './provider-fixtures.mjs';
import { startWorker, withFolder } from './saving-helpers.mjs';

// CI runs the full size, which takes about a minute.
const FULL = Boolean(process.env.NOGGIN_FULL_STRESS);
const WORKERS = FULL ? 16 : 8;
const CHANGES = FULL ? 50 : 12;

it(`${WORKERS} processes make ${CHANGES} changes each while others are killed`, { timeout: 240_000 }, () => withFolder(async (dir) => {
  const file = path.join(dir, '.noggin.yaml');
  const workers = Array.from({ length: WORKERS }, (_, i) => startWorker({ mode: 'addItems', file, name: `w${i}`, count: CHANGES }));

  let working = true;
  const killed = [];
  const killing = (async () => {
    // On a fast machine, the others can be done before the third.
    while (working || killed.length < 3) {
      const victim = startWorker({ mode: 'addItems', file, name: `k${killed.length}`, count: 1000 });
      killed.push(victim);
      await waitFor(() => victim.messages.length > 0, { label: 'the process to kill has started', timeoutMs: 20_000 });
      await sleep(Math.random() * 300);
      victim.child.kill('SIGKILL');
      await victim.ended;
    }
  })();

  for (const worker of workers) {
    const { code, problems } = await worker.ended;
    assert.equal(code, 0, problems);
  }
  working = false;
  await killing;

  const saved = (list) => list.flatMap(({ messages }) => messages.filter((m) => m.saved).map((m) => m.saved));
  const reported = [...saved(workers), ...saved(killed)];
  assert.equal(saved(workers).length, WORKERS * CHANGES);

  const noggin = await openFileNoggin(file, { pollIntervalMs: 0 });
  const titles = noggin.items.map((item) => item.title);
  await noggin.dispose();
  assert.equal(new Set(titles).size, titles.length, 'nothing was added twice');
  const there = new Set(titles);
  assert.deepEqual(reported.filter((title) => !there.has(title)), []);
  // A process killed after its change was saved never got to report it.
  assert.ok(titles.length - reported.length <= killed.length);
}));
