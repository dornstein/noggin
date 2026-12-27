// Shared by the tests that save from several processes.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const worker = fileURLToPath(new URL('./saving-worker.mjs', import.meta.url));

/** `messages` fills up as the worker reports. `ended` resolves when it exits. */
export function startWorker(opts) {
  const child = spawn(process.execPath, [worker, JSON.stringify(opts)], { stdio: ['ignore', 'pipe', 'pipe'] });
  const messages = [];
  let problems = '';
  child.stderr.on('data', (data) => { problems += data; });
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    // A killed process can leave half a line.
    try { messages.push(JSON.parse(line)); } catch { /* never reported */ }
  });
  const ended = new Promise((resolve) => {
    child.on('close', (code, signal) => resolve({ code, signal, problems }));
  });
  return { child, messages, ended };
}

export async function withFolder(run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-saving-'));
  try {
    return await run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}
