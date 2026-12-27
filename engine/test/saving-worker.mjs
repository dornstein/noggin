// Run by safe-file.test.mjs and saving-stress.test.mjs as a separate process,
// so it can be killed or frozen partway through saving.
//
//   node saving-worker.mjs '{"file": "...", "mode": "..."}'

import { saveFile } from '../providers/safe-file.mjs';
import { openFileNoggin } from '../providers/file.mjs';

const freeze = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

export const append = (line) => (bytes) => ({ next: `${bytes ?? ''}${line}\n`, value: line });

const MODES = {
  /** Die at one of the steps of a save. */
  async die({ file, step, line }) {
    await saveFile(file, append(line), {
      onStep: (at) => { if (at === step) process.kill(process.pid, 'SIGKILL'); },
    });
  },

  /** Stop dead while holding the lock, then carry on. */
  async freeze({ file, step, line, forMs, timeoutMs }) {
    try {
      await saveFile(file, append(line), {
        deadline: performance.now() + timeoutMs,
        onStep: (at) => {
          if (at !== step) return;
          say({ frozen: process.pid });
          freeze(forMs);
        },
      });
      say({ saved: line });
    } catch (error) {
      say({ failed: error.message });
    }
  },

  /** Add lines one after another, reporting each once it's saved. */
  async addLines({ file, name, count }) {
    for (let i = 0; i < count; i += 1) {
      await saveFile(file, append(`${name}-${i}`));
      say({ saved: i });
    }
  },

  /** Add items to a noggin one after another, reporting each once it's saved. */
  async addItems({ file, name, count }) {
    const noggin = await openFileNoggin(file, { pollIntervalMs: 0 });
    say({ ready: name });
    for (let i = 0; i < count; i += 1) {
      const title = `${name}-${i}`;
      await noggin.add({ title, by: 'user' });
      say({ saved: title });
    }
    await noggin.dispose();
    say({ finished: name });
  },
};

if (process.argv[2]?.startsWith('{')) {
  const { mode, ...opts } = JSON.parse(process.argv[2]);
  await MODES[mode](opts);
}
