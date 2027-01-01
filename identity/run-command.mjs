// Runs the command-line tools that know which accounts are set up here.

import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const LIMIT_MS = 20_000;

/** Apps opened from the Mac's Dock don't get the PATH that a terminal has. */
function withUsualFolders(env) {
  if (process.platform === 'win32') return env;
  const folders = (env.PATH ?? '').split(path.delimiter);
  const missing = ['/opt/homebrew/bin', '/usr/local/bin'].filter((folder) => !folders.includes(folder));
  return { ...env, PATH: [...folders, ...missing].filter(Boolean).join(path.delimiter) };
}

function stop(child, viaShell) {
  if (viaShell && process.platform === 'win32' && child.pid) {
    // Killing the shell alone would leave what it started running.
    spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
  } else {
    child.kill();
  }
}

/**
 * What a command printed, or undefined if it isn't installed, failed, or took
 * too long. Rejects only when canceled.
 *
 * It runs in the home folder, not the noggin's: Windows looks for a program in
 * the current folder first, so one planted beside a noggin would run instead.
 */
export function runCommand(command, args, { env, signal } = {}) {
  signal?.throwIfAborted();
  // The Entra tool is a batch file on Windows, which only the shell can run.
  // Its arguments are all fixed text.
  const viaShell = process.platform === 'win32' && command === 'az';
  return new Promise((resolve, reject) => {
    const options = {
      cwd: os.homedir(),
      env: withUsualFolders({ ...process.env, ...env }),
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true,
      shell: viaShell,
    };
    let child;
    try {
      child = viaShell ? spawn([command, ...args].join(' '), options) : spawn(command, args, options);
    } catch {
      resolve(undefined);
      return;
    }
    const chunks = [];
    const timer = setTimeout(() => { stop(child, viaShell); finish(undefined); }, LIMIT_MS);
    const onAbort = () => { stop(child, viaShell); finish(undefined, signal.reason); };
    let isFinished = false;
    function finish(output, error) {
      if (isFinished) return;
      isFinished = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve(output);
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.on('error', () => finish(undefined));
    child.on('close', (code) => finish(code === 0 ? Buffer.concat(chunks).toString('utf8') : undefined));
  });
}
