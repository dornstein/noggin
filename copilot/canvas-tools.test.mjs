import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { describe, expect, it, vi } from 'vitest';

import { startCanvasServer } from './canvas-server.mjs';
import { formatCanvasTitle } from './canvas-title.mjs';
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

describe('formatCanvasTitle', () => {
  it('uses explicit noggin title, clean path/folder fallbacks, and default when empty', () => {
    const ws = path.join(os.tmpdir(), 'noggin-title-ws');
    const rootUri = url.pathToFileURL(path.join(ws, '.noggin.yaml')).href;
    const subUri = url.pathToFileURL(path.join(ws, 'sub', 'work.noggin.yaml')).href;
    expect(formatCanvasTitle({})).toBe('Noggin');
    expect(formatCanvasTitle({ uri: rootUri, title: '  My Plan  ' })).toBe('My Plan');
    expect(formatCanvasTitle({ uri: rootUri, workspacePath: ws })).toBe('noggin-title-ws');
    expect(formatCanvasTitle({ uri: subUri, workspacePath: ws })).toBe('sub/work.noggin.yaml');
    expect(formatCanvasTitle({ uri: 'https://example.com/plans/roadmap.yaml' })).toBe('roadmap.yaml');
  });
});

describe('host-state single open noggin per chat & close', () => {
  it('keeps strictly one open noggin per chat, sanitizes legacy multi-pane state, and closes cleanly', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-host-state-'));
    const store = openCanvasHostStateStore({ filePath: path.join(tmp, 'canvas-state.json'), sessionKey: 's1' });
    const uriA = url.pathToFileURL(path.join(tmp, 'a.noggin.yaml')).href;
    const uriB = url.pathToFileURL(path.join(tmp, 'b.noggin.yaml')).href;
    const uriC = url.pathToFileURL(path.join(tmp, 'c.noggin.yaml')).href;

    try {
      const withA = await store.ensureOpen(uriA);
      expect(withA.panes.map((p) => p.uri)).toEqual([uriA]);
      expect(withA.focusedUri).toBe(uriA);

      // Opening another noggin replaces the previous one rather than stacking.
      const withB = await store.ensureOpen(uriB);
      expect(withB.panes.map((p) => p.uri)).toEqual([uriB]);
      expect(withB.focusedUri).toBe(uriB);

      // Legacy multi-pane writes are sanitized down to the single focused noggin.
      const written = await store.write({
        panes: [
          { uri: uriA, expanded: false, weight: 1 },
          { uri: uriC, expanded: true, weight: 1 },
        ],
        focusedUri: uriC,
      });
      expect(written.panes.map((p) => p.uri)).toEqual([uriC]);
      expect(written.focusedUri).toBe(uriC);

      // Closing a non-open URI is a no-op.
      const noop = await store.close(uriA);
      expect(noop.closed).toEqual([]);
      expect(noop.focusedUri).toBe(uriC);

      // Closing the open noggin leaves an empty stack.
      const afterCloseC = await store.close(uriC);
      expect(afterCloseC.closed).toEqual([uriC]);
      expect(afterCloseC.panes).toEqual([]);
      expect(afterCloseC.focusedUri).toBeNull();

      // Close all clears the open noggin as well.
      await store.ensureOpen(uriA);
      const cleared = await store.close([], { all: true });
      expect(cleared.closed).toEqual([uriA]);
      expect(cleared.panes).toEqual([]);
      expect(cleared.focusedUri).toBeNull();
    } finally {
      store.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('canvas-server setHostState SSE broadcast & visibility tracking', () => {
  it('pushes host-state events, invokes onHostStateChanged, and tracks page visibility', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-sse-'));
    const assetsDir = path.join(tmp, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'index.html'), '<!doctype html><html></html>', 'utf8');
    const uriA = url.pathToFileURL(path.join(tmp, '.noggin.yaml')).href;
    const onHostStateChanged = vi.fn();

    const onVisibilityChanged = vi.fn();
    const server = await startCanvasServer({ assetsDir, onHostStateChanged, onVisibilityChanged });
    const ac = new AbortController();
    try {
      expect(server.isClientVisible()).toBe(false);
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
      await fetch(`${server.url}visibility`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ visible: true }),
      });
      expect(server.isClientVisible()).toBe(true);

      await fetch(`${server.url}visibility`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ visible: false }),
      });
      expect(server.isClientVisible()).toBe(false);
      expect(onVisibilityChanged.mock.calls).toEqual([[true], [false]]);

      await fetch(`${server.url}host-state`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ panes: [{ uri: uriA, expanded: true, weight: 1 }], focusedUri: uriA }),
      });
      expect(onHostStateChanged).toHaveBeenCalledWith(expect.objectContaining({ focusedUri: uriA }));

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
  it('enforces one open noggin per chat, notifies title sync, and closes cleanly', async () => {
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
    const chatStore = openCanvasHostStateStore({
      filePath: stateFile,
      sessionKey: 'nested-conv',
      hostSessionKey: 'host-1',
      isMainHostChat: false,
    });

    const settings = makeSettings({ recents: [rootUri] });
    let canvasOpen = false;
    const ensureCanvasOpen = vi.fn(async () => {
      canvasOpen = true;
      return { opened: true };
    });
    const broadcastHostState = vi.fn();
    const onNogginChanged = vi.fn();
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
      onNogginChanged,
    });
    const byName = Object.fromEntries(toolList.map((t) => [t.name, t.handler]));

    try {
      // Initial list before canvas is open.
      const listBefore = JSON.parse(await byName.noggin_list({}));
      expect(listBefore.canvasOpen).toBe(false);
      expect(listBefore.workspacePath).toBe(wsDir);
      expect(listBefore.activeUri).toBeNull();
      expect(listBefore.activeNoggin).toBeNull();
      expect(listBefore.openNoggins).toEqual([]);
      expect(listBefore.workspaceNoggins.map((n) => n.uri)).toEqual([rootUri, subUri]);
      expect(listBefore.recents).toEqual([rootUri]);

      // Opening a relative path sets it as the single open noggin, updates recents, broadcasts SSE, and reveals the canvas.
      const openSub = JSON.parse(await byName.noggin_open({ noggin: 'sub/work.noggin.yaml' }));
      expect(openSub.uri).toBe(subUri);
      expect(openSub.title).toBe('Sub');
      expect(openSub.canvasOpen).toBe(true);
      expect(openSub.activeUri).toBe(subUri);
      expect(openSub.openNoggins).toEqual([{ uri: subUri, active: true }]);
      expect(ensureCanvasOpen).toHaveBeenCalledWith({ reveal: true, uri: subUri });
      expect(broadcastHostState).toHaveBeenCalledTimes(1);
      expect(onNogginChanged).toHaveBeenLastCalledWith(subUri);
      expect(settings.get('recents')).toEqual([subUri, rootUri]);

      // Opening another noggin replaces the previous one (strictly 1 open noggin per chat).
      await byName.noggin_open({ noggin: externalUri });
      const listAfter = JSON.parse(await byName.noggin_list({}));
      expect(listAfter.canvasOpen).toBe(true);
      expect(listAfter.activeUri).toBe(externalUri);
      expect(listAfter.activeNoggin).toEqual({
        uri: externalUri,
        title: 'Outside',
        itemsDone: 0,
        itemsTotal: 0,
      });
      expect(listAfter.openNoggins).toEqual([
        { uri: externalUri, title: 'Outside', active: true, itemsDone: 0, itemsTotal: 0 },
      ]);

      // Opening a missing file returns a failure result without mutating state.
      const badOpen = await byName.noggin_open({ noggin: 'missing.noggin.yaml' });
      expect(badOpen.resultType).toBe('failure');
      expect(badOpen.error).toContain('ENOENT');

      // Closing a non-matching URI leaves the open noggin untouched.
      const missClose = JSON.parse(await byName.noggin_close({ noggin: 'sub/work.noggin.yaml' }));
      expect(missClose.closed).toEqual([]);
      expect(missClose.activeUri).toBe(externalUri);

      // Closing without arguments closes the chat's single open noggin and resets the title.
      const closeCurrent = JSON.parse(await byName.noggin_close({}));
      expect(closeCurrent.closed).toEqual([externalUri]);
      expect(closeCurrent.activeUri).toBeNull();
      expect(closeCurrent.openNoggins).toEqual([]);
      expect(onNogginChanged).toHaveBeenLastCalledWith(null);
    } finally {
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
      expect(res.activeUri).toBe(uri);
      expect(res.openNoggins).toEqual([{ uri, active: true }]);
    } finally {
      store.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

it('still knows a reloaded page is visible when it reports before the old one has gone', async () => {
  const assetsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-reload-'));
  const onVisibilityChanged = vi.fn();
  const server = await startCanvasServer({ assetsDir, onVisibilityChanged });
  const oldPage = new AbortController();
  const newPage = new AbortController();
  try {
    await fetch(`${server.url}rpc/events`, { signal: oldPage.signal });
    await fetch(`${server.url}visibility`, { method: 'POST', body: JSON.stringify({ visible: true }) });
    oldPage.abort();
    await vi.waitFor(() => expect(server.isClientVisible()).toBe(false));
    await fetch(`${server.url}rpc/events`, { signal: newPage.signal });
    expect(server.isClientVisible()).toBe(true);
    server.close();
    expect(onVisibilityChanged.mock.calls).toEqual([[true], [false], [true], [false]]);
  } finally {
    newPage.abort();
    server.close();
    fs.rmSync(assetsDir, { recursive: true, force: true });
  }
});
