import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openStateDb } from '../settings/src/state-db.ts';
import { startCanvasServer } from './canvas-server.mjs';
import { openPanelState, discoverWorkspaceNoggins } from './host-state.mjs';
import { pickSaveFileNative } from './os-dialogs.mjs';
import { createStalenessMonitor } from './staleness.mjs';
import { connectPanel } from './test-panel.mjs';

const uriOf = (file) => url.pathToFileURL(file).href;

vi.mock('./os-dialogs.mjs', async (importOriginal) => ({
  ...(await importOriginal()),
  pickSaveFileNative: vi.fn(),
}));

describe('canvas-server', () => {
  let tmp;
  let assetsDir;
  let cleanups;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-canvas-'));
    assetsDir = path.join(tmp, 'assets');
    fs.mkdirSync(assetsDir);
    fs.writeFileSync(path.join(assetsDir, 'index.html'), '<!doctype html><html></html>', 'utf8');
    cleanups = [];
  });

  afterEach(() => {
    for (const cleanup of cleanups.reverse()) cleanup();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  async function start(options = {}) {
    const server = await startCanvasServer({ assetsDir, ...options });
    cleanups.push(() => server.close());
    const connect = async () => {
      const panel = await connectPanel(server.url);
      cleanups.push(() => panel.close());
      return panel;
    };
    return { server, connect, panel: await connect() };
  }

  it('stores an attachment relative to the git root, and opens it from there', async () => {
    const repoRoot = path.join(tmp, 'repo');
    fs.mkdirSync(path.join(repoRoot, '.git'), { recursive: true });
    fs.mkdirSync(path.join(repoRoot, 'src'));
    const targetFile = path.join(repoRoot, 'src', 'auth.ts');
    fs.writeFileSync(targetFile, 'export const ok = true;\n', 'utf8');
    const noggin = uriOf(path.join(repoRoot, '.noggin.yaml'));
    const openAttachment = vi.fn();
    const { panel } = await start({ openAttachment });

    expect(await panel.request('attachment.normalize', { target: uriOf(targetFile), noggin })).toBe('src/auth.ts');
    await panel.request('attachment.open', { target: 'src/auth.ts', noggin });
    expect(openAttachment.mock.lastCall[0]).toEqual({ kind: 'file', path: path.resolve(targetFile) });
    await panel.request('attachment.open', { target: 'https://github.com/dornstein/noggin' });
    expect(openAttachment.mock.lastCall[0]).toEqual({ kind: 'url', url: 'https://github.com/dornstein/noggin' });
  });

  it('opens files in the host editor when it has one, and says when a file is missing', async () => {
    const file = path.join(tmp, '.noggin.yaml');
    fs.writeFileSync(file, 'items: []\n', 'utf8');
    const openInEditor = vi.fn();
    const { panel } = await start({ openInEditor });

    await panel.request('attachment.open', { target: uriOf(file) });
    expect(openInEditor.mock.lastCall[0]).toBe(file);
    await expect(panel.request('attachment.open', { target: uriOf(path.join(tmp, 'gone.md')) }))
      .rejects.toThrow(/File not found: .*gone\.md/);
  });

  it('only writes Markdown to a file chosen in the save dialog', async () => {
    const { panel } = await start();
    const chosen = path.join(tmp, 'export.md');
    const text = '# Café\n\n## 1 ✓ Done\n';
    pickSaveFileNative.mockResolvedValueOnce(null).mockResolvedValueOnce(chosen);
    expect(await panel.request('markdown.save', { text })).toBe(false);
    expect(fs.existsSync(chosen)).toBe(false);
    expect(await panel.request('markdown.save', { text })).toBe(true);
    expect(pickSaveFileNative).toHaveBeenLastCalledWith(expect.objectContaining({
      title: 'Export to Markdown', defaultFilename: 'noggin.md', defaultExt: 'md',
    }));
    expect(fs.readFileSync(chosen, 'utf8')).toBe(text);

    pickSaveFileNative.mockResolvedValueOnce(chosen);
    await expect(panel.request('markdown.save', { text: '# Different', sourceUri: uriOf(chosen) }))
      .rejects.toThrow('Choose a different file');
    expect(fs.readFileSync(chosen, 'utf8')).toBe(text);
  });

  it('gives the keyboard back only for a panel that opened by itself', async () => {
    const asked = await start();
    expect(await asked.panel.request('config')).toMatchObject({ returnKeyboardMs: 0 });

    const returnKeyboard = vi.fn(async () => {});
    const { panel } = await start({ returnKeyboard });
    const { returnKeyboardMs } = await panel.request('config');
    expect(returnKeyboardMs).toBeGreaterThan(0);
    await panel.request('keyboard.return');
    expect(returnKeyboard).toHaveBeenCalledTimes(1);

    // Reloading the page later, the user has it open for themselves.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + returnKeyboardMs + 1);
    cleanups.push(() => vi.restoreAllMocks());
    expect(await panel.request('config')).toMatchObject({ returnKeyboardMs: 0 });
  });

  it('says when the bundle on disk is newer', async () => {
    const bundle = path.join(assetsDir, 'canvas.js');
    fs.writeFileSync(bundle, '/* v1 */', 'utf8');
    const staleness = createStalenessMonitor({ files: [bundle], pollIntervalMs: 15 });
    cleanups.push(() => staleness.dispose());
    const { panel } = await start({ staleness });
    expect(await panel.request('config')).toMatchObject({ stale: false });

    const future = Date.now() / 1000 + 5;
    fs.writeFileSync(bundle, '/* v2-updated */', 'utf8');
    fs.utimesSync(bundle, future, future);

    await vi.waitFor(() => expect(panel.updates).toContainEqual(['stale', null]), 2000);
    expect(await panel.request('config')).toMatchObject({ stale: true });
  });

  it('reloads once however many pages ask, tells each why it failed, and can try again', async () => {
    const reloads = [];
    const reloadExtensions = vi.fn(() => new Promise((resolve, reject) => { reloads.push({ resolve, reject }); }));
    const { panel, connect } = await start({ reloadExtensions });
    const other = await connect();
    expect(await panel.request('config')).toMatchObject({ canReload: true });

    const failures = Promise.all([panel, other].map((page) => page.request('reload').catch((error) => error.message)));
    await panel.request('config');
    await other.request('config');
    expect(reloads).toHaveLength(1);
    reloads[0].reject(new Error('reload rejected'));
    expect(await failures).toEqual(['reload rejected', 'reload rejected']);

    const again = panel.request('reload');
    await vi.waitFor(() => expect(reloads).toHaveLength(2));
    reloads[1].resolve();
    await again;
  });

  it('finds, resolves and creates noggins in the workspace, and says when it changes', async () => {
    const wsDir = path.join(tmp, 'repo');
    const nestedDir = path.join(wsDir, 'packages', 'auth');
    fs.mkdirSync(nestedDir, { recursive: true });
    const rootYaml = path.join(wsDir, '.noggin.yaml');
    const nestedYaml = path.join(nestedDir, '.noggin.yaml');
    fs.writeFileSync(rootYaml, 'schemaVersion: 1\ntitle: Root\nitems: []\n', 'utf8');
    fs.writeFileSync(nestedYaml, 'schemaVersion: 1\nitems: []\n', 'utf8');
    fs.writeFileSync(path.join(nestedDir, 'other.noggin.yaml'), 'services:\n  web: {}\n', 'utf8');
    const discovered = await discoverWorkspaceNoggins(wsDir);
    expect(discovered.map((d) => d.uri)).toEqual([uriOf(rootYaml), uriOf(nestedYaml)]);
    expect(discovered[0].title).toBe('Root');

    const { server, panel } = await start({ workspacePath: wsDir });
    const found = await panel.request('workspace.noggins');
    expect(found).toEqual({ workspacePath: wsDir, noggins: discovered });
    expect(await panel.request('noggin.resolve', { input: 'packages/auth/.noggin.yaml' })).toBe(uriOf(nestedYaml));

    const created = path.join(wsDir, 'release.noggin.yaml');
    expect(await panel.request('noggin.create', { filename: 'release.noggin.yaml', title: 'Release' })).toBe(uriOf(created));
    expect(fs.existsSync(created)).toBe(true);

    server.openNoggin(uriOf(created));
    server.setWorkspace(nestedDir, { ensureUri: uriOf(nestedYaml) });
    await vi.waitFor(() => expect(panel.updates).toEqual([
      ['openNoggin', { uri: uriOf(created) }],
      ['workspace', { workspacePath: nestedDir, ensureUri: uriOf(nestedYaml) }],
    ]));
  });

  it("reads and saves its own chat's noggin, and tells the page when it changes elsewhere", async () => {
    const uriA = 'file:///c:/a.noggin.yaml';
    const uriB = 'https://example.com/b.noggin.yaml';
    const db = openStateDb({ path: path.join(tmp, 'state.db') });
    const elsewhere = openStateDb({ path: path.join(tmp, 'state.db') });
    cleanups.push(() => db.dispose(), () => elsewhere.dispose());
    const { panel } = await start({ hostState: openPanelState({ chat: db.chat('chat-1') }) });

    await panel.request('stack.save', { panes: [{ uri: uriA, expanded: true, weight: 1 }], focusedUri: uriA });
    expect(db.chat('chat-1').read().nogginUri).toBe(uriA);

    await elsewhere.chat('chat-2').setNoggin('file:///c:/another-chats.noggin.yaml');
    await elsewhere.chat('chat-1').setNoggin(uriB);
    await vi.waitFor(() => expect(panel.updates).toContainEqual(['stack', expect.objectContaining({ focusedUri: uriB })]), 2000);
    expect(JSON.stringify(panel.updates)).not.toContain('another-chats');
    expect((await panel.request('stack.read')).focusedUri).toBe(uriB);
  });

  it('runs skills, starts sessions and renames chats where it can, and passes on why one failed', async () => {
    const nogginUri = uriOf(path.join(tmp, '.noggin.yaml'));
    const runSkill = vi.fn(async ({ skillName }) => {
      if (skillName === 'bad') throw new Error("Unknown noggin skill 'bad'");
      return { skillName, backend: 'vscode', fallback: true, fallbackFrom: 'nested', fallbackReason: 'Ran here instead.' };
    });
    const startNewSession = vi.fn(async () => ({ sessionId: 'ahp-session:/top-2' }));
    const renameChat = vi.fn(async () => {});
    const { panel } = await start({
      runSkill,
      startNewSession,
      renameChat,
      skillCapabilities: { canRunInNestedSession: () => true, canStartNewSession: () => true, canRenameChats: () => true },
    });
    const { panel: plain } = await start();
    const flags = { canRunSkills: true, canRunInNestedSession: true, canStartNewSession: true, canRenameChats: true };
    expect(await panel.request('config')).toMatchObject(flags);
    expect(await plain.request('config')).toMatchObject({
      canRunSkills: false, canRunInNestedSession: false, canStartNewSession: false, canRenameChats: false,
    });

    const run = { nogginUri, skillName: 'decompose', mode: 'nested', itemKey: 'i-123', itemLabel: '33.3 Increment 2' };
    expect(await panel.request('skill.run', run))
      .toEqual({ fallback: true, fallbackFrom: 'nested', fallbackReason: 'Ran here instead.' });
    expect(runSkill.mock.lastCall[0]).toEqual(run);
    await expect(panel.request('skill.run', { ...run, skillName: 'bad' })).rejects.toThrow("Unknown noggin skill 'bad'");

    const session = { nogginUri, itemKey: 'i-1', itemLabel: '33.11 Skills UX' };
    await panel.request('session.start', session);
    expect(startNewSession.mock.lastCall[0]).toEqual(session);

    const rename = { nogginUri, collaboratorId: 'agent:copilot/c1', name: 'Quick rename' };
    await panel.request('chat.rename', rename);
    expect(renameChat.mock.lastCall[0]).toEqual(rename);
  });

  it('passes a cancel on to the work, and reports it as canceled', async () => {
    let started;
    const runSkill = (_params, { signal }) => new Promise((_, reject) => {
      started = true;
      signal.addEventListener('abort', () => reject(signal.reason));
    });
    const { panel } = await start({ runSkill });
    const cancel = new AbortController();
    const run = panel.request('skill.run', { skillName: 'report', mode: 'nested' }, { signal: cancel.signal });
    await vi.waitFor(() => expect(started).toBe(true));
    cancel.abort();
    await expect(run).rejects.toMatchObject({ code: 'rpc.canceled' });
  });

  it('lists notifications and acts on them', async () => {
    const sample = { id: 'ntf-1', seq: 1, collaboratorId: 'agent:copilot/c1', summary: 'Ready to wrap up?' };
    const notifications = {
      list: () => [sample],
      act: vi.fn(async () => { throw Object.assign(new Error('Answer there.'), { code: 'reply-refused' }); }),
    };
    const { panel } = await start({ notifications });
    expect((await panel.request('config')).notifications).toEqual([sample]);

    const reply = { id: 'ntf-1', seq: 1, action: 'reply', replyText: 'Looks good!' };
    await expect(panel.request('notification.act', reply)).rejects.toMatchObject({ code: 'reply-refused', message: 'Answer there.' });
    expect(notifications.act.mock.lastCall[0]).toEqual(reply);
  });

  it('tells a page how long VS Code has kept noggin waiting, now and as it changes', async () => {
    const listeners = new Set();
    const waiting = { waitingMs: 2_000, ageMs: 9_000 };
    const vscodeWait = {
      read: () => waiting,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const { panel } = await start({ vscodeWait });
    expect(await panel.request('config')).toMatchObject({ vscodeWait: waiting });
    for (const listener of listeners) listener(null);
    await vi.waitFor(() => expect(panel.updates).toContainEqual(['vscodeWait', null]));
  });

  it("sends the agent's todos only to a page that's watching them", async () => {
    const listeners = new Set();
    const agentTodos = {
      subscribe(listener) {
        listeners.add(listener);
        listener({ todos: [{ id: 'a' }], dependencies: [] });
        return () => listeners.delete(listener);
      },
    };
    const { panel, connect } = await start({ agentTodos });
    const other = await connect();
    await panel.request('todos.watch', { on: true });
    await vi.waitFor(() => expect(panel.updates).toEqual([['todos', { todos: [{ id: 'a' }], dependencies: [] }]]));
    expect(other.updates).toEqual([]);

    await panel.request('todos.watch', { on: false });
    expect(listeners.size).toBe(0);
    await other.request('todos.watch', { on: true });
    expect(listeners.size).toBe(1);
    other.close();
    await vi.waitFor(() => expect(listeners.size).toBe(0));
  });
});
