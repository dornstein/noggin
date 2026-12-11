import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { describe, expect, it, vi } from 'vitest';

import { startCanvasServer } from './canvas-server.mjs';
import { openCanvasHostStateStore, discoverWorkspaceNoggins } from './host-state.mjs';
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

  it('exposes canReload and invokes reloadExtensions via POST reload, surfacing async failures over SSE', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-reload-'));
    const assetsDir = path.join(tmp, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'index.html'), '<!doctype html><html></html>', 'utf8');
    const nogginLocation = url.pathToFileURL(path.join(tmp, '.noggin.yaml')).href;

    let failNext = true;
    const reloadExtensions = vi.fn(async () => {
      if (failNext) {
        failNext = false;
        throw new Error('reload rejected');
      }
    });
    const server = await startCanvasServer({
      location: nogginLocation,
      assetsDir,
      reloadExtensions,
    });
    const serverNoReload = await startCanvasServer({
      location: nogginLocation,
      assetsDir,
    });

    const ac = new AbortController();
    try {
      const cfg = await (await fetch(`${server.url}config`)).json();
      expect(cfg).toEqual({ location: nogginLocation, stale: false, canReload: true });

      const unsupported = await fetch(`${serverNoReload.url}reload`, { method: 'POST' });
      expect(unsupported.status).toBe(501);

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

      // First call rejects -> returns 202 and broadcasts reload-error over SSE.
      const res1 = await fetch(`${server.url}reload`, { method: 'POST' });
      expect(res1.status).toBe(202);
      await readUntil('event: reload-error');
      expect(received).toContain('reload rejected');
      expect(reloadExtensions).toHaveBeenCalledTimes(1);

      // After failure resets the in-flight guard, a retry invokes reloadExtensions again.
      const res2 = await fetch(`${server.url}reload`, { method: 'POST' });
      expect(res2.status).toBe(202);
      await vi.waitFor(() => expect(reloadExtensions).toHaveBeenCalledTimes(2));
    } finally {
      ac.abort();
      server.close();
      serverNoReload.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('discovers workspace noggins, persists Canvas Host stack, resolves/creates noggins, and pushes SSE open/workspace events', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-multi-'));
    const assetsDir = path.join(tmp, 'assets');
    const wsDir = path.join(tmp, 'repo');
    const nestedDir = path.join(wsDir, 'packages', 'auth');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.mkdirSync(nestedDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'index.html'), '<!doctype html><html></html>', 'utf8');
    const rootYaml = path.join(wsDir, '.noggin.yaml');
    const nestedYaml = path.join(nestedDir, '.noggin.yaml');
    fs.writeFileSync(rootYaml, 'schemaVersion: 1\ntitle: Root\nitems: []\n', 'utf8');
    fs.writeFileSync(nestedYaml, 'schemaVersion: 1\nitems: []\n', 'utf8');

    const hostState = openCanvasHostStateStore({ filePath: path.join(tmp, 'canvas-state.json') });
    await hostState.ensureOpen(url.pathToFileURL(rootYaml).href, { autoCollapse: true });
    await hostState.ensureOpen(url.pathToFileURL(nestedYaml).href, { autoCollapse: false });
    // Re-ensuring rootYaml keeps its existing position (index 1) rather than moving it to top.
    const ensured = await hostState.ensureOpen(url.pathToFileURL(rootYaml).href, { autoCollapse: true });
    expect(ensured.panes.map((p) => p.uri)).toEqual([
      url.pathToFileURL(nestedYaml).href,
      url.pathToFileURL(rootYaml).href,
    ]);
    expect(ensured.panes.map((p) => p.expanded)).toEqual([false, true]);

    const discovered = discoverWorkspaceNoggins(wsDir);
    expect(discovered.map((d) => d.uri)).toEqual([
      url.pathToFileURL(rootYaml).href,
      url.pathToFileURL(nestedYaml).href,
    ]);
    expect(discovered[0].title).toBe('Root');

    const server = await startCanvasServer({
      workspacePath: wsDir,
      hostState,
      assetsDir,
    });
    const ac = new AbortController();
    try {
      const wsRes = await (await fetch(`${server.url}workspace/noggins`)).json();
      expect(wsRes.workspacePath).toBe(wsDir);
      expect(wsRes.noggins).toHaveLength(2);

      const resolvedRes = await (await fetch(`${server.url}noggin/resolve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ input: 'packages/auth/.noggin.yaml' }),
      })).json();
      expect(resolvedRes.uri).toBe(url.pathToFileURL(nestedYaml).href);

      const createdRes = await (await fetch(`${server.url}noggin/create`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filename: 'release.noggin.yaml', title: 'Release' }),
      })).json();
      expect(createdRes.uri).toBe(url.pathToFileURL(path.join(wsDir, 'release.noggin.yaml')).href);
      expect(fs.existsSync(path.join(wsDir, 'release.noggin.yaml'))).toBe(true);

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
      server.openNoggin(createdRes.uri);
      await readUntil('event: open-noggin');
      expect(received).toContain(createdRes.uri);

      server.setWorkspace(nestedDir, { ensureUri: url.pathToFileURL(nestedYaml).href });
      await readUntil('event: workspace');
      expect(received).toContain('ensureUri');
    } finally {
      ac.abort();
      server.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('isolates pane state per owning root session, syncs shared root-session peers, and flags workspaceChanged only across folders', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-switch-'));
    const assetsDir = path.join(tmp, 'assets');
    const wsA = path.join(tmp, 'repo-a');
    const wsB = path.join(tmp, 'repo-b');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.mkdirSync(wsA, { recursive: true });
    fs.mkdirSync(wsB, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'index.html'), '<!doctype html><html></html>', 'utf8');
    const yamlA = path.join(wsA, '.noggin.yaml');
    const yamlB = path.join(wsB, '.noggin.yaml');
    fs.writeFileSync(yamlA, 'schemaVersion: 1\ntitle: Repo A\nitems: []\n', 'utf8');
    fs.writeFileSync(yamlB, 'schemaVersion: 1\ntitle: Repo B\nitems: []\n', 'utf8');
    const uriA = url.pathToFileURL(yamlA).href;
    const uriB = url.pathToFileURL(yamlB).href;

    const stateFile = path.join(tmp, 'canvas-state.json');
    const storeRootA = openCanvasHostStateStore({ filePath: stateFile, sessionKey: 'root-a' });
    const storeRootAChild = openCanvasHostStateStore({ filePath: stateFile, sessionKey: 'root-a' });
    const storeRootA2 = openCanvasHostStateStore({ filePath: stateFile, sessionKey: 'root-a2' });
    const storeRootB = openCanvasHostStateStore({ filePath: stateFile, sessionKey: 'root-b' });

    await storeRootA.ensureOpen(uriA, { autoCollapse: true });
    await storeRootA2.ensureOpen(uriA, { autoCollapse: true });
    await storeRootB.ensureOpen(uriB, { autoCollapse: true });

    const serverA = await startCanvasServer({ workspacePath: wsA, hostState: storeRootA, assetsDir });
    const serverA2 = await startCanvasServer({ workspacePath: wsA, hostState: storeRootA2, assetsDir });
    const serverB = await startCanvasServer({ workspacePath: wsB, hostState: storeRootB, assetsDir });
    const ac = new AbortController();
    try {
      const sseRes = await fetch(`${serverA.url}rpc/events`, { signal: ac.signal });
      const reader = sseRes.body.getReader();
      const decoder = new TextDecoder();
      let received = '';
      const readUntil = async (needle) => {
        const deadline = Date.now() + 2500;
        while (!received.includes(needle)) {
          if (Date.now() > deadline) throw new Error(`Timed out waiting for ${needle}; got: ${received}`);
          const { value, done } = await reader.read();
          if (done) break;
          received += decoder.decode(value, { stream: true });
        }
      };

      await readUntil('event: hello');

      // First activation in wsA records lastActiveWorkspace without triggering a change cue.
      const actA1 = await (await fetch(`${serverA.url}session/activate`, { method: 'POST' })).json();
      expect(actA1.workspaceChanged).toBe(false);
      expect(actA1.panes.map((p) => p.uri)).toEqual([uriA]);

      // Switching to a different root session in the SAME workspace (wsA) has workspaceChanged: false.
      const actA2 = await (await fetch(`${serverA2.url}session/activate`, { method: 'POST' })).json();
      expect(actA2.workspaceChanged).toBe(false);

      // Switching to root-b in wsB reports workspaceChanged: true and leaves root-a's panes completely isolated.
      const actB = await (await fetch(`${serverB.url}session/activate`, { method: 'POST' })).json();
      expect(actB.workspaceChanged).toBe(true);
      expect(actB.panes.map((p) => p.uri)).toEqual([uriB]);

      // Mutating root-b's stack (closing all panes) never touches root-a.
      await storeRootB.write({ panes: [], focusedUri: null });
      expect(storeRootA.read().panes.map((p) => p.uri)).toEqual([uriA]);
      expect(storeRootB.hasSession()).toBe(true);
      expect(storeRootB.read().panes).toEqual([]);

      // Returning to root-a (wsB -> wsA) reports workspaceChanged: true without mutating root-a's panes.
      const actABack = await (await fetch(`${serverA.url}session/activate`, { method: 'POST' })).json();
      expect(actABack.workspaceChanged).toBe(true);
      expect(actABack.panes.map((p) => [p.uri, p.expanded])).toEqual([[uriA, true]]);

      // A nested chat sharing root-a's sessionKey DOES sync its stack change to serverA over SSE.
      await storeRootAChild.ensureOpen(uriB, { autoCollapse: false });
      await readUntil('event: host-state');
      expect(received).toContain(uriB);
      expect(storeRootA.read().panes.map((p) => p.uri)).toEqual([uriB, uriA]);
      expect(storeRootA2.read().panes.map((p) => p.uri)).toEqual([uriA]);
    } finally {
      ac.abort();
      serverA.close();
      serverA2.close();
      serverB.close();
      storeRootA.dispose();
      storeRootAChild.dispose();
      storeRootA2.dispose();
      storeRootB.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('seeds a new nested Host Chat pane stack from its Host Session root chat and keeps subsequent edits isolated', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-seed-'));
    const stateFile = path.join(tmp, 'canvas-state.json');
    const uri1 = url.pathToFileURL(path.join(tmp, 'a.noggin.yaml')).href;
    const uri2 = url.pathToFileURL(path.join(tmp, 'b.noggin.yaml')).href;
    const uri3 = url.pathToFileURL(path.join(tmp, 'c.noggin.yaml')).href;

    const mainChat = openCanvasHostStateStore({
      filePath: stateFile,
      sessionKey: 'conv-main',
      hostSessionKey: 'host-session-1',
      isMainHostChat: true,
    });
    const nestedChatA = openCanvasHostStateStore({
      filePath: stateFile,
      sessionKey: 'conv-nested-a',
      hostSessionKey: 'host-session-1',
      isMainHostChat: false,
    });
    const nestedChatB = openCanvasHostStateStore({
      filePath: stateFile,
      sessionKey: 'conv-nested-b',
      hostSessionKey: 'host-session-1',
      isMainHostChat: false,
    });

    try {
      // Main Host Chat opens two panes; its saves mirror into rootSeeds['host-session-1'].
      await mainChat.ensureOpen(uri1, { autoCollapse: false });
      await mainChat.ensureOpen(uri2, { autoCollapse: false });
      expect(mainChat.read().panes.map((p) => p.uri)).toEqual([uri2, uri1]);

      // First open in nestedChatA copies the root chat's open panes.
      const seededA = await nestedChatA.seedFromRootIfEmpty('host-session-1');
      expect(seededA.seeded).toBe(true);
      expect(seededA.panes.map((p) => p.uri)).toEqual([uri2, uri1]);

      // Editing nestedChatA stays completely isolated from mainChat and rootSeeds.
      await nestedChatA.ensureOpen(uri3, { autoCollapse: true });
      expect(nestedChatA.read().panes.map((p) => p.uri)).toEqual([uri3, uri2, uri1]);
      expect(mainChat.read().panes.map((p) => p.uri)).toEqual([uri2, uri1]);

      // Re-calling seedFromRootIfEmpty on nestedChatA is a no-op once it has its own stack.
      const reseedA = await nestedChatA.seedFromRootIfEmpty('host-session-1');
      expect(reseedA.seeded).toBe(false);
      expect(reseedA.panes.map((p) => p.uri)).toEqual([uri3, uri2, uri1]);

      // A second nested chat copies from mainChat's root seed (NOT nestedChatA's edits).
      const seededB = await nestedChatB.seedFromRootIfEmpty('host-session-1');
      expect(seededB.seeded).toBe(true);
      expect(seededB.panes.map((p) => p.uri)).toEqual([uri2, uri1]);
    } finally {
      mainChat.dispose();
      nestedChatA.dispose();
      nestedChatB.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('exposes canRunSkills and dispatches POST skills/run for whole-noggin and item-scoped skills', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-skills-'));
    const assetsDir = path.join(tmp, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'index.html'), '<!doctype html><html></html>', 'utf8');
    const nogginUri = url.pathToFileURL(path.join(tmp, '.noggin.yaml')).href;

    const runSkill = vi.fn(async ({ skillName }) => {
      if (skillName === 'bad') {
        const err = new Error("Unknown noggin skill 'bad'");
        err.status = 400;
        throw err;
      }
      return { skillName };
    });
    const server = await startCanvasServer({ location: nogginUri, assetsDir, runSkill });
    const serverWithoutSkills = await startCanvasServer({ location: nogginUri, assetsDir });

    try {
      const cfg = await (await fetch(`${server.url}config`)).json();
      expect(cfg.canRunSkills).toBe(true);
      const cfgOff = await (await fetch(`${serverWithoutSkills.url}config`)).json();
      expect(cfgOff.canRunSkills).toBeUndefined();

      const resOff = await fetch(`${serverWithoutSkills.url}skills/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ skillName: 'progress-report' }),
      });
      expect(resOff.status).toBe(501);

      const resMissing = await fetch(`${server.url}skills/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nogginUri }),
      });
      expect(resMissing.status).toBe(400);

      const resWhole = await fetch(`${server.url}skills/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nogginUri, skillName: 'progress-report' }),
      });
      expect(resWhole.status).toBe(200);
      expect(await resWhole.json()).toEqual({ ok: true, skill: 'progress-report' });
      expect(runSkill).toHaveBeenLastCalledWith({
        nogginUri,
        skillName: 'progress-report',
        itemKey: undefined,
        itemLabel: undefined,
      });

      const resItem = await fetch(`${server.url}skills/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          nogginUri,
          skillName: 'decompose',
          itemKey: 'i-123',
          itemLabel: '33.3 Increment 2',
        }),
      });
      expect(resItem.status).toBe(200);
      expect(runSkill).toHaveBeenLastCalledWith({
        nogginUri,
        skillName: 'decompose',
        itemKey: 'i-123',
        itemLabel: '33.3 Increment 2',
      });

      const resBad = await fetch(`${server.url}skills/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nogginUri, skillName: 'bad' }),
      });
      expect(resBad.status).toBe(400);
      expect(await resBad.json()).toEqual({ ok: false, error: "Unknown noggin skill 'bad'" });
    } finally {
      server.close();
      serverWithoutSkills.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('exposes canRunWorkflows, GET workflows, POST skills/run mode+extraInstructions, and POST workflows/action', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-wf-'));
    const assetsDir = path.join(tmp, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'index.html'), '<!doctype html><html></html>', 'utf8');
    const nogginUri = url.pathToFileURL(path.join(tmp, '.noggin.yaml')).href;

    const sampleRun = {
      runId: 'wf-1',
      collaboratorId: 'workflow:copilot/wf-1',
      nogginUri,
      skillName: 'progress-report',
      status: 'running',
      createdAt: '2026-12-10T14:00:00.000Z',
      updatedAt: '2026-12-10T14:00:05.000Z',
    };
    const workflows = {
      canRunWorkflows: () => true,
      listRuns: vi.fn(() => [sampleRun]),
      pause: vi.fn(async () => ({ ...sampleRun, status: 'paused' })),
      resume: vi.fn(async () => ({ ...sampleRun, status: 'running' })),
      cancel: vi.fn(async () => ({ ...sampleRun, status: 'cancelled' })),
      archive: vi.fn(async () => ({ ...sampleRun, status: 'cancelled', archived: true, unread: false })),
      restore: vi.fn(async () => ({ ...sampleRun, archived: undefined })),
      markRead: vi.fn(async () => ({ ...sampleRun, unread: false })),
      sendToChat: vi.fn(async () => ({ ok: true })),
    };
    const runSkill = vi.fn(async (req) => ({
      skillName: req.skillName,
      mode: req.mode,
      run: sampleRun,
    }));

    const server = await startCanvasServer({ location: nogginUri, assetsDir, runSkill, workflows });
    try {
      const cfg = await (await fetch(`${server.url}config`)).json();
      expect(cfg.canRunSkills).toBe(true);
      expect(cfg.canRunWorkflows).toBe(true);

      const listRes = await (await fetch(`${server.url}workflows`)).json();
      expect(listRes.runs).toHaveLength(1);
      expect(listRes.runs[0].runId).toBe('wf-1');

      const runRes = await (await fetch(`${server.url}skills/run`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          nogginUri,
          skillName: 'progress-report',
          mode: 'workflow',
          extraInstructions: 'Short bullets',
        }),
      })).json();
      expect(runRes.ok).toBe(true);
      expect(runRes.mode).toBe('workflow');
      expect(runRes.run.runId).toBe('wf-1');
      expect(runSkill).toHaveBeenCalledWith({
        nogginUri,
        skillName: 'progress-report',
        itemKey: undefined,
        itemLabel: undefined,
        mode: 'workflow',
        extraInstructions: 'Short bullets',
      });

      for (const action of ['pause', 'resume', 'cancel', 'mark-read', 'send-to-chat', 'archive', 'restore']) {
        const res = await fetch(`${server.url}workflows/action`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action, runId: 'wf-1' }),
        });
        expect(res.status).toBe(200);
      }
      expect(workflows.pause).toHaveBeenCalledWith('wf-1');
      expect(workflows.resume).toHaveBeenCalledWith('wf-1');
      expect(workflows.cancel).toHaveBeenCalledWith('wf-1');
      expect(workflows.markRead).toHaveBeenCalledWith('wf-1');
      expect(workflows.sendToChat).toHaveBeenCalledWith('wf-1');
      expect(workflows.archive).toHaveBeenCalledWith('wf-1');
      expect(workflows.restore).toHaveBeenCalledWith('wf-1');
    } finally {
      server.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
