import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { describe, expect, it, vi } from 'vitest';

import { startCanvasServer } from './canvas-server.mjs';
import { createStalenessMonitor } from './staleness.mjs';

describe('canvas-server attachment endpoints', () => {
  it('normalizes dropped file:// URIs relative to enclosing git root and resolves open requests', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-att-'));
    const assetsDir = path.join(tmp, 'assets');
    const repoRoot = path.join(tmp, 'repo');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.mkdirSync(path.join(repoRoot, '.git'), { recursive: true });
    fs.mkdirSync(path.join(repoRoot, 'src'), { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'index.html'), '<!doctype html><html></html>', 'utf8');
    const targetFile = path.join(repoRoot, 'src', 'auth.ts');
    fs.writeFileSync(targetFile, 'export const ok = true;\n', 'utf8');
    const nogginLocation = url.pathToFileURL(path.join(repoRoot, '.noggin.yaml')).href;

    const openAttachment = vi.fn().mockResolvedValue({ opened: true, status: 200 });
    const server = await startCanvasServer({
      location: nogginLocation,
      assetsDir,
      openAttachment,
    });

    try {
      const normRes = await fetch(`${server.url}attachments/normalize`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target: url.pathToFileURL(targetFile).href }),
      });
      expect(normRes.status).toBe(200);
      expect(await normRes.json()).toEqual({ target: 'src/auth.ts' });

      const openFileRes = await fetch(`${server.url}attachments/open`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target: 'src/auth.ts' }),
      });
      expect(openFileRes.status).toBe(200);
      expect(await openFileRes.json()).toEqual({ opened: true });
      expect(openAttachment).toHaveBeenLastCalledWith({ kind: 'file', path: path.resolve(targetFile) });

      const openUrlRes = await fetch(`${server.url}attachments/open`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target: 'https://github.com/dornstein/noggin' }),
      });
      expect(openUrlRes.status).toBe(200);
      expect(openAttachment).toHaveBeenLastCalledWith({ kind: 'url', url: 'https://github.com/dornstein/noggin' });
    } finally {
      server.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('reports staleness in GET config and pushes a stale SSE event when the bundle changes on disk', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-stale-'));
    const assetsDir = path.join(tmp, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    const bundle = path.join(assetsDir, 'canvas.js');
    fs.writeFileSync(path.join(assetsDir, 'index.html'), '<!doctype html><html></html>', 'utf8');
    fs.writeFileSync(bundle, '/* v1 */', 'utf8');
    const nogginLocation = url.pathToFileURL(path.join(tmp, '.noggin.yaml')).href;

    const staleness = createStalenessMonitor({ files: [bundle], pollIntervalMs: 15 });
    const server = await startCanvasServer({
      location: nogginLocation,
      assetsDir,
      staleness,
    });

    const ac = new AbortController();
    try {
      const beforeCfg = await (await fetch(`${server.url}config`)).json();
      expect(beforeCfg).toEqual({ location: nogginLocation, stale: false });

      const sseRes = await fetch(`${server.url}rpc/events`, { signal: ac.signal });
      const reader = sseRes.body.getReader();
      const decoder = new TextDecoder();
      let received = '';
      const readUntil = async (needle) => {
        const deadline = Date.now() + 2000;
        while (!received.includes(needle)) {
          if (Date.now() > deadline) throw new Error(`Timed out waiting for ${needle}; got: ${received}`);
          const { value, done } = await reader.read();
          if (done) break;
          received += decoder.decode(value, { stream: true });
        }
      };

      await readUntil('event: hello');

      const future = Date.now() / 1000 + 5;
      fs.writeFileSync(bundle, '/* v2-updated */', 'utf8');
      fs.utimesSync(bundle, future, future);

      await readUntil('event: stale');

      const afterCfg = await (await fetch(`${server.url}config`)).json();
      expect(afterCfg).toEqual({ location: nogginLocation, stale: true });
    } finally {
      ac.abort();
      server.close();
      staleness.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
