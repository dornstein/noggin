import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openStateDb } from '../settings/src/state-db.ts';
import { startCanvasServer } from './canvas-server.mjs';
import { formatCanvasTitle } from './canvas-title.mjs';
import { createCanvasTools } from './canvas-tools.mjs';
import { openPanelState } from './host-state.mjs';
import { connectPanel } from './test-panel.mjs';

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

describe("canvas-server's page", () => {
  let assetsDir;
  let server;
  const onHostStateChanged = vi.fn();
  const onVisibilityChanged = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();
    assetsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-page-'));
    server = await startCanvasServer({ assetsDir, onHostStateChanged, onVisibilityChanged });
  });

  afterEach(() => {
    server.close();
    fs.rmSync(assetsDir, { recursive: true, force: true });
  });

  it('reports what it has open and whether it can be seen, and hears what else is opened', async () => {
    const stack = { panes: [{ uri: 'file:///c:/a.noggin.yaml', expanded: true, weight: 1 }], focusedUri: 'file:///c:/a.noggin.yaml' };
    const page = await connectPanel(server.url);
    expect(server.isClientVisible()).toBe(false);
    await page.request('visibility', { visible: true });
    expect(server.isClientVisible()).toBe(true);
    await page.request('visibility', { visible: false });
    expect(server.isClientVisible()).toBe(false);
    expect(onVisibilityChanged.mock.calls).toEqual([[true], [false]]);

    await page.request('stack.save', stack);
    expect(onHostStateChanged).toHaveBeenCalledWith(stack);
    server.setHostState(stack);
    await vi.waitFor(() => expect(page.updates).toEqual([['stack', stack]]));
    page.close();
  });

  it('counts as there while hidden or still loading, but not once its tab is closed', async () => {
    expect(await server.hasPage(10)).toBe(false);
    const loading = server.hasPage(5_000);
    const page = await connectPanel(server.url);
    expect(await loading).toBe(true);
    await page.request('visibility', { visible: false });
    expect(await server.hasPage(0)).toBe(true);
    page.close();
    await vi.waitFor(async () => expect(await server.hasPage(0)).toBe(false));
  });

  it('is still visible when it reloads and reports before the old page has gone', async () => {
    const oldPage = await connectPanel(server.url);
    await oldPage.request('visibility', { visible: true });
    const newPage = await connectPanel(server.url);
    await newPage.request('visibility', { visible: true });
    oldPage.close();
    await newPage.request('visibility', { visible: true });
    expect(server.isClientVisible()).toBe(true);
    newPage.close();
    await vi.waitFor(() => expect(server.isClientVisible()).toBe(false));
    expect(onVisibilityChanged.mock.calls).toEqual([[true], [false]]);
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

    const db = openStateDb({ path: path.join(tmp, 'state.db') });
    const chatStore = openPanelState({ chat: db.chat('nested-conv') });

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
      db.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('still updates stack and reports canvasOpenError if auto-open fails', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-tools-err-'));
    const yamlFile = path.join(tmp, '.noggin.yaml');
    fs.writeFileSync(yamlFile, 'schemaVersion: 1\ntitle: Solo\nitems: []\n', 'utf8');
    const uri = url.pathToFileURL(yamlFile).href;
    const db = openStateDb({ path: path.join(tmp, 'state.db') });
    const store = openPanelState({ chat: db.chat('s1') });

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
      db.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
