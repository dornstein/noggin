import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { createStalenessMonitor } from './staleness.mjs';

describe('createStalenessMonitor', () => {
  it('ignores identical-byte rewrites and missing files during swap, then latches when content changes', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-stale-'));
    const bundle = path.join(dir, 'extension.mjs');
    try {
      fs.writeFileSync(bundle, 'export const v = 1;\n', 'utf8');
      const monitor = createStalenessMonitor({ files: [bundle], pollIntervalMs: 0 });

      expect(monitor.isStale()).toBe(false);
      expect(monitor.check()).toBe(false);

      // Same bytes with a newer mtime (e.g. no-op reinstall): not stale.
      const future = Date.now() / 1000 + 5;
      fs.writeFileSync(bundle, 'export const v = 1;\n', 'utf8');
      fs.utimesSync(bundle, future, future);
      expect(monitor.check()).toBe(false);
      expect(monitor.isStale()).toBe(false);

      // Transient removal during directory replacement: not stale.
      fs.rmSync(bundle);
      expect(monitor.check()).toBe(false);

      // Recreated with different bytes: latches stale.
      fs.writeFileSync(bundle, 'export const v = 2;\n', 'utf8');
      expect(monitor.check()).toBe(true);
      expect(monitor.isStale()).toBe(true);

      // Stays latched even if reverted.
      fs.writeFileSync(bundle, 'export const v = 1;\n', 'utf8');
      expect(monitor.check()).toBe(true);

      monitor.dispose();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('polls while subscribed and notifies listeners once when a monitored file changes', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-stale-poll-'));
    const bundle = path.join(dir, 'canvas.js');
    try {
      fs.writeFileSync(bundle, '/* v1 */', 'utf8');
      const monitor = createStalenessMonitor({ files: [bundle], pollIntervalMs: 15 });
      const onStale = vi.fn();
      const unsub = monitor.subscribe(onStale);

      const future = Date.now() / 1000 + 5;
      fs.writeFileSync(bundle, '/* v2-longer */', 'utf8');
      fs.utimesSync(bundle, future, future);

      await vi.waitFor(() => expect(onStale).toHaveBeenCalledTimes(1), { timeout: 1000 });
      // Wait a few more intervals to confirm it latched and doesn't repeat.
      await new Promise((r) => setTimeout(r, 60));
      expect(onStale).toHaveBeenCalledTimes(1);

      unsub();
      monitor.dispose();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
