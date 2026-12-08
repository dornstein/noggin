// Detects when the running plugin bundle on disk has been replaced by a newer
// build (e.g. via `copilot plugin update noggin`).
//
// Uses a stat-only poll + SHA-256 hash comparison rather than `fs.watch`:
//   - Holds zero persistent directory handles (on Windows, `fs.watch` on the
//     plugin folder can cause `os error 32` during plugin updates and breaks
//     when the directory is deleted and recreated).
//   - Ignores transient ENOENT/EPERM while an update is swapping files.
//   - Avoids false positives when a reinstall rewrites identical bytes with a
//     newer mtime.
//   - Polls only while at least one listener is subscribed (i.e. while a
//     canvas is open) and stops permanently once staleness latches.

import crypto from 'node:crypto';
import fs from 'node:fs';

const DEFAULT_POLL_INTERVAL_MS = 10_000;

function hashFile(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function snapshotFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    return { path: filePath, size: stat.size, mtimeMs: stat.mtimeMs, hash: hashFile(filePath) };
  } catch {
    return null;
  }
}

/**
 * Create a staleness monitor for the given file paths.
 * @param {{ files: readonly string[], pollIntervalMs?: number }} opts
 */
export function createStalenessMonitor({ files, pollIntervalMs = DEFAULT_POLL_INTERVAL_MS }) {
  const entries = files.map(snapshotFile).filter(Boolean);
  const listeners = new Set();
  let stale = false;
  let timer = null;

  function stopTimer() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function startTimer() {
    if (timer || stale || entries.length === 0 || pollIntervalMs <= 0) return;
    timer = setInterval(() => { check(); }, pollIntervalMs);
    timer.unref?.();
  }

  function markStale() {
    if (stale) return;
    stale = true;
    stopTimer();
    for (const listener of [...listeners]) {
      try { listener(); } catch { /* swallow */ }
    }
  }

  function check() {
    if (stale) return true;
    for (const entry of entries) {
      let stat;
      try { stat = fs.statSync(entry.path); }
      catch { continue; }
      if (!stat.isFile()) continue;
      if (stat.size === entry.size && stat.mtimeMs === entry.mtimeMs) continue;

      let nextHash;
      try { nextHash = hashFile(entry.path); }
      catch { continue; }

      if (nextHash !== entry.hash) {
        markStale();
        return true;
      }
      // Identical bytes with a new mtime (e.g. no-op reinstall): refresh stat
      // so subsequent ticks stay on the stat-only fast path.
      entry.size = stat.size;
      entry.mtimeMs = stat.mtimeMs;
    }
    return false;
  }

  return {
    isStale: () => stale,
    check,
    subscribe(listener) {
      if (stale) {
        queueMicrotask(() => { try { listener(); } catch { /* swallow */ } });
        return () => {};
      }
      listeners.add(listener);
      startTimer();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) stopTimer();
      };
    },
    dispose() {
      stopTimer();
      listeners.clear();
    },
  };
}
