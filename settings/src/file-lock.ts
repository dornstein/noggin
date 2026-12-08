// Cross-process advisory file lock (mkdir-based, with stale reclamation).
// Matches the algorithm in @noggin/engine's file provider while keeping
// @noggin/settings zero-dependency.

import fs from 'node:fs';
import path from 'node:path';

import { NogginSettingsError } from './errors.ts';

const LOCK_SUFFIX = '.lock';
const RECLAIM_SUFFIX = '.reclaim';
const DEFAULT_LOCK_TIMEOUT_MS = 5_000;
const STALE_AFTER_MS = 30_000;
const RETRYABLE_MKDIR_CODES = new Set(['EEXIST', 'EPERM', 'EACCES', 'EBUSY']);
const RETRYABLE_RM_CODES = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOTEMPTY']);

type LockInspection =
  | { kind: 'gone' }
  | { kind: 'live' }
  | { kind: 'orphan'; mtimeMs: number }
  | { kind: 'stale-pid'; pid: number; ts: number; token: string };

export async function withFileLock<T>(
  filePath: string,
  task: () => T | Promise<T>,
  timeoutMs = DEFAULT_LOCK_TIMEOUT_MS,
): Promise<T> {
  const lockDir = filePath + LOCK_SUFFIX;
  const deadline = Date.now() + timeoutMs;
  const ownerToken = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  let acquired = false;
  while (!acquired) {
    try {
      fs.mkdirSync(lockDir);
      acquired = true;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code ?? '';
      if (code === 'ENOENT') {
        fs.mkdirSync(path.dirname(lockDir), { recursive: true });
        continue;
      }
      if (!RETRYABLE_MKDIR_CODES.has(code)) {
        throw new NogginSettingsError('settings-io', `couldn't lock ${filePath}: ${(err as Error)?.message ?? err}`, { cause: err });
      }
      if (reclaimIfStale(lockDir)) continue;
      if (Date.now() >= deadline) {
        throw new NogginSettingsError('settings-io', `could not acquire lock on ${filePath} within ${timeoutMs}ms`);
      }
      await sleep(15 + Math.floor(Math.random() * 35));
    }
  }
  writeHeartbeat(lockDir, ownerToken);
  try {
    return await task();
  } finally {
    removeDirWithRetry(lockDir);
  }
}

function writeHeartbeat(lockDir: string, ownerToken: string): void {
  const pidPath = path.join(lockDir, 'pid');
  const tmpPath = path.join(lockDir, `pid.tmp-${ownerToken}`);
  try {
    fs.writeFileSync(tmpPath, `${process.pid}\n${Date.now()}\n${ownerToken}\n`, 'utf8');
    fs.renameSync(tmpPath, pidPath);
  } catch {
    try { fs.rmSync(tmpPath, { force: true }); } catch { /* ignore */ }
  }
}

function inspectLock(lockDir: string): LockInspection {
  let pidFile: string;
  try {
    pidFile = fs.readFileSync(path.join(lockDir, 'pid'), 'utf8');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code !== 'ENOENT') return { kind: 'live' };
    try {
      const stat = fs.statSync(lockDir);
      if (Date.now() - stat.mtimeMs >= STALE_AFTER_MS) {
        return { kind: 'orphan', mtimeMs: stat.mtimeMs };
      }
      return { kind: 'live' };
    } catch (statErr) {
      return (statErr as NodeJS.ErrnoException | null)?.code === 'ENOENT'
        ? { kind: 'gone' }
        : { kind: 'live' };
    }
  }
  const [pidStr = '', tsStr = '', token = ''] = pidFile.split(/\r?\n/);
  if (!/^\d+$/.test(pidStr) || !/^\d+$/.test(tsStr)) {
    try {
      const stat = fs.statSync(lockDir);
      if (Date.now() - stat.mtimeMs >= STALE_AFTER_MS) {
        return { kind: 'orphan', mtimeMs: stat.mtimeMs };
      }
    } catch (statErr) {
      if ((statErr as NodeJS.ErrnoException | null)?.code === 'ENOENT') return { kind: 'gone' };
    }
    return { kind: 'live' };
  }
  const pid = Number(pidStr);
  const ts = Number(tsStr);
  if (!Number.isFinite(pid) || pid <= 0 || !Number.isFinite(ts) || ts <= 0) return { kind: 'live' };
  if (Date.now() - ts < STALE_AFTER_MS && isAlive(pid)) return { kind: 'live' };
  return { kind: 'stale-pid', pid, ts, token };
}

function reclaimIfStale(lockDir: string): boolean {
  const first = inspectLock(lockDir);
  if (first.kind === 'gone') return true;
  if (first.kind === 'live') return false;

  const reclaimDir = lockDir + RECLAIM_SUFFIX;
  try {
    fs.mkdirSync(reclaimDir);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | null)?.code ?? '';
    if (RETRYABLE_MKDIR_CODES.has(code)) {
      try {
        const stat = fs.statSync(reclaimDir);
        if (Date.now() - stat.mtimeMs >= STALE_AFTER_MS) removeDirWithRetry(reclaimDir);
      } catch { /* ignore */ }
    }
    return false;
  }

  try {
    const second = inspectLock(lockDir);
    if (second.kind === 'gone') return true;
    if (second.kind === 'live') return false;
    if (first.kind === 'stale-pid') {
      if (second.kind !== 'stale-pid' || second.pid !== first.pid || second.ts !== first.ts || second.token !== first.token) {
        return false;
      }
    } else if (second.kind !== 'orphan') {
      return false;
    }
    return removeDirWithRetry(lockDir);
  } finally {
    removeDirWithRetry(reclaimDir);
  }
}

function removeDirWithRetry(dirPath: string): boolean {
  const MAX_ATTEMPTS = 6;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return true;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code ?? '';
      if (code === 'ENOENT') return true;
      if (!RETRYABLE_RM_CODES.has(code) || attempt === MAX_ATTEMPTS - 1) return false;
      spinSleep(5 + Math.floor(Math.random() * 10));
    }
  }
  return false;
}

function isAlive(pid: number): boolean {
  if (pid === process.pid) return true;
  try { process.kill(pid, 0); return true; }
  catch (err) { return (err as NodeJS.ErrnoException | null)?.code === 'EPERM'; }
}

function spinSleep(ms: number): void {
  const until = Date.now() + ms;
  while (Date.now() < until) { /* brief synchronous wait */ }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
