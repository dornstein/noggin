import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { describe, expect, it, vi } from 'vitest';

import { startCanvasServer } from './canvas-server.mjs';
import { createCanvasTools } from './canvas-tools.mjs';
import { openCanvasHostStateStore } from './host-state.mjs';

function makeSettings(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get: (id) => map.get(id),
    set: vi.fn(async (id, val) => { map.set(id, val); }),
  };
}

function makeResolveLocation(root) {
  return (location, wsRoot = root) => {
    const loc = String(location ?? '').trim();
    if (/^file:\/\//i.test(loc)) return url.pathToFileURL(url.fileURLToPath(loc)).href;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(loc)) return loc;
    return url.pathToFileURL(path.resolve(wsRoot ?? process.cwd(), loc)).href;
  };
}

describe('host-state ensureOpen options & close', () => {
  it('supports expanded, collapseOthers, position reordering, and close / close all', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-host-state-'));
    const store = openCanvasHostStateStore({ filePath: path.join(tmp, 'canvas-state.json'), sessionKey: 's1' });
    const uriA = url.pathToFileURL(path.join(tmp, 'a.noggin.yaml')).href;
    const uriB = url.pathToFileURL(path.join(tmp, 'b.noggin.yaml')).href;
    const uriC = url.pathToFileURL(path.join(tmp, 'c.noggin.yaml')).href;

    try {
      await store.ensureOpen(uriA, { autoCollapse: false });
      await store.ensureOpen(uriB, { autoCollapse: false, position: 'bottom' });
      const withC = await store.ensureOpen(uriC, { expanded: false, position: '1' });

      expect(withC.panes.map((p) => [p.uri, p.expanded])).toEqual([
        [uriA, true],
        [uriC, false],
        [uriB, true],
      ]);
      // Opening uriC collapsed should not steal focus from expanded uriB.
      expect(withC.focusedUri).toBe(uriB);

      // Reorder existing uriB to top and collapse siblings.
      const moved = await store.ensureOpen(uriB, { position: 'top', collapseOthers: true });
      expect(moved.panes.map((p) => [p.uri, p.expanded])).toEqual([
        [uriB, true],
        [uriA, false],
        [uriC, false],
      ]);
      expect(moved.focusedUri).toBe(uriB);

      // Invalid position rejects cleanly.
      await expect(store.ensureOpen(uriA, { position: 'middle' })).rejects.toThrow(/Invalid position/i);

      // Closing the focused pane falls back cleanly to remaining panes.
      const afterCloseB = await store.close(uriB);
      expect(afterCloseB.closed).toEqual([uriB]);
      expect(afterCloseB.panes.map((p) => p.uri)).toEqual([uriA, uriC]);
      expect(afterCloseB.focusedUri).toBe(uriA);

      // Closing a URI that isn't open is a no-op.
      const noop = await store.close(uriB);
      expect(noop.closed).toEqual([]);
      expect(noop.panes.map((p) => p.uri)).toEqual([uriA, uriC]);

      // Close all clears the stack.
      const cleared = await store.close([], { all: true });
      expect(cleared.closed).toEqual([uriA, uriC]);
      expect(cleared.panes).toEqual([]);
      expect(cleared.focusedUri).toBeNull();
    } finally {
      store.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('canvas-server setHostState SSE broadcast', () => {
  it('pushes host-state events immediately for in-process mutations', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-sse-'));
    const assetsDir = path.join(tmp, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'index.html'), '<!doctype html><html></html>', 'utf8');
    const uriA = url.pathToFileURL(path.join(tmp, '.noggin.yaml')).href;

    const server = await startCanvasServer({ assetsDir });
    const ac = new AbortController();
    try {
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
      server.setHostState({ panes: [{ uri: uriA, expanded: true, weight: 1 }], focusedUri: uriA });
      await readUntil('event: host-state');
      expect(received).toContain(uriA);
    } finally {
      ac.abort();
      server.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('canvas state tools (noggin_list, noggin_open, noggin_close)', () => {
  it('lists open panes with metadata, opens/reorders/auto-opens canvas, and closes panes', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-tools-'));
    const wsDir = path.join(tmp, 'workspace');
    fs.mkdirSync(path.join(wsDir, 'sub'), { recursive: true });

    const rootYaml = path.join(wsDir, '.noggin.yaml');
    const subYaml = path.join(wsDir, 'sub', 'work.noggin.yaml');
    const externalYaml = path.join(tmp, 'outside.noggin.yaml');
    fs.writeFileSync(rootYaml, 'schemaVersion: 1\ntitle: Root\nitems:\n  - key: k1\n    parentKey: null\n    title: One\n    status: done\n    createdAt: "2026-01-01T00:00:00Z"\n    notes: []\n', 'utf8');
    fs.writeFileSync(subYaml, 'schemaVersion: 1\ntitle: Sub\nitems: []\n', 'utf8');
    fs.writeFileSync(externalYaml, 'schemaVersion: 1\ntitle: Outside\nitems: []\n', 'utf8');

    const rootUri = url.pathToFileURL(rootYaml).href;
    const subUri = url.pathToFileURL(subYaml).href;
    const externalUri = url.pathToFileURL(externalYaml).href;

    const stateFile = path.join(tmp, 'canvas-state.json');
    const mainStore = openCanvasHostStateStore({
      filePath: stateFile,
      sessionKey: 'main-conv',
      hostSessionKey: 'host-1',
      isMainHostChat: true,
    });
    const chatStore = openCanvasHostStateStore({
      filePath: stateFile,
      sessionKey: 'nested-conv',
      hostSessionKey: 'host-1',
      isMainHostChat: false,
    });

    await mainStore.ensureOpen(rootUri, { autoCollapse: false });

    const settings = makeSettings({ 'panes.autoCollapseOnOpen': true, recents: [rootUri] });
    let canvasOpen = false;
    const ensureCanvasOpen = vi.fn(async () => {
      canvasOpen = true;
      return { opened: true };
    });
    const broadcastHostState = vi.fn();
    const openNoggin = vi.fn(async (uri) => {
      if (uri.includes('missing')) throw new Error('ENOENT');
      const title = uri === subUri ? 'Sub' : uri === externalUri ? 'Outside' : 'Root';
      return { location: uri, title };
    });

    const toolList = createCanvasTools({
      getHostState: async () => chatStore,
      getHostSessionId: () => 'host-1',
      getWorkspaceRoot: async () => wsDir,
      resolveLocation: makeResolveLocation(wsDir),
      openNoggin,
      getSettings: () => settings,
      isCanvasOpen: async () => canvasOpen,
      ensureCanvasOpen,
      broadcastHostState,
    });
    const byName = Object.fromEntries(toolList.map((t) => [t.name, t.handler]));

    try {
      // Initial list before canvas is open.
      const listBefore = JSON.parse(await byName.noggin_list({}));
      expect(listBefore.canvasOpen).toBe(false);
      expect(listBefore.workspacePath).toBe(wsDir);
      expect(listBefore.openPanes).toEqual([]);
      expect(listBefore.workspaceNoggins.map((n) => n.uri)).toEqual([rootUri, subUri]);
      expect(listBefore.recents).toEqual([rootUri]);

      // Opening a relative path seeds from root chat, updates recents, broadcasts SSE, and auto-opens canvas.
      const openSub = JSON.parse(await byName.noggin_open({ noggin: 'sub/work.noggin.yaml' }));
      expect(openSub.uri).toBe(subUri);
      expect(openSub.title).toBe('Sub');
      expect(openSub.canvasOpen).toBe(true);
      expect(openSub.focusedUri).toBe(subUri);
      expect(openSub.openPanes).toEqual([
        { uri: subUri, expanded: true, focused: true },
        { uri: rootUri, expanded: false, focused: false },
      ]);
      expect(ensureCanvasOpen).toHaveBeenCalledTimes(1);
      expect(broadcastHostState).toHaveBeenCalledTimes(1);
      expect(settings.get('recents')).toEqual([subUri, rootUri]);

      // Open an external noggin without collapsing siblings at the bottom.
      await byName.noggin_open({ noggin: externalUri, collapseOthers: false, position: 'bottom' });
      const listAfter = JSON.parse(await byName.noggin_list({}));
      expect(listAfter.canvasOpen).toBe(true);
      expect(listAfter.openPanes.map((p) => ({ uri: p.uri, title: p.title, expanded: p.expanded, focused: p.focused }))).toEqual([
        { uri: subUri, title: 'Sub', expanded: true, focused: false },
        { uri: rootUri, title: 'Root', expanded: false, focused: false },
        { uri: externalUri, title: 'Outside', expanded: true, focused: true },
      ]);
      expect(listAfter.openPanes[1].itemsDone).toBe(1);
      expect(listAfter.openPanes[1].itemsTotal).toBe(1);

      // Opening a missing file returns a failure result without mutating stack.
      const badOpen = await byName.noggin_open({ noggin: 'missing.noggin.yaml' });
      expect(badOpen.resultType).toBe('failure');
      expect(badOpen.error).toContain('ENOENT');

      // Closing without arguments fails cleanly.
      const badClose = await byName.noggin_close({});
      expect(badClose.resultType).toBe('failure');

      // Close two panes by path + URI.
      const closeRes = JSON.parse(await byName.noggin_close({
        noggin: 'sub/work.noggin.yaml',
        noggins: [externalUri],
      }));
      expect(closeRes.closed).toEqual([subUri, externalUri]);
      expect(closeRes.focusedUri).toBe(rootUri);
      expect(closeRes.openPanes).toEqual([{ uri: rootUri, expanded: false, focused: true }]);

      // Close all remaining panes.
      const closeAll = JSON.parse(await byName.noggin_close({ all: true }));
      expect(closeAll.closed).toEqual([rootUri]);
      expect(closeAll.focusedUri).toBeNull();
      expect(closeAll.openPanes).toEqual([]);
    } finally {
      mainStore.dispose();
      chatStore.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('still updates stack and reports canvasOpenError if auto-open fails', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-tools-err-'));
    const yamlFile = path.join(tmp, '.noggin.yaml');
    fs.writeFileSync(yamlFile, 'schemaVersion: 1\ntitle: Solo\nitems: []\n', 'utf8');
    const uri = url.pathToFileURL(yamlFile).href;
    const store = openCanvasHostStateStore({ filePath: path.join(tmp, 'canvas-state.json'), sessionKey: 's1' });

    const tools = createCanvasTools({
      getHostState: async () => store,
      getWorkspaceRoot: async () => tmp,
      resolveLocation: makeResolveLocation(tmp),
      openNoggin: async () => ({ location: uri, title: 'Solo' }),
      getSettings: () => makeSettings(),
      isCanvasOpen: async () => false,
      ensureCanvasOpen: async () => ({ opened: false, error: 'canvas unsupported' }),
      broadcastHostState: () => {},
    });
    const openHandler = tools.find((t) => t.name === 'noggin_open').handler;

    try {
      const res = JSON.parse(await openHandler({ noggin: uri }));
      expect(res.canvasOpen).toBe(false);
      expect(res.canvasOpenError).toBe('canvas unsupported');
      expect(res.openPanes).toEqual([{ uri, expanded: true, focused: true }]);
    } finally {
      store.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
