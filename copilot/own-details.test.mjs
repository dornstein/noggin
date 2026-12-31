import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { openStateDb } from '../settings/src/state-db.ts';
import { createOwnAttachments, createOwnDetails, createOwnFolder } from './own-details.mjs';

const ID = 'agent:copilot/chat-1';
const READING = { nogginUri: 'file:///c:/work/.noggin.yaml', key: 'i-1', at: '2026-12-28T10:00:00.000Z' };
const USED = { seenAt: '2026-12-28T10:00:00.000Z' };

let dir;
let state;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-own-details-'));
  state = openStateDb({ path: path.join(dir, 'state.db') });
});
afterEach(() => {
  state.dispose();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

const rows = () => state.collaborators.list();
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

function detailsOf(chat) {
  return createOwnDetails({ getStore: () => state.collaborators, getChat: () => chat });
}

describe('the folder this chat works in', () => {
  const FIX = { workingDirectory: 'C:\\app.worktrees\\fix', projectPath: 'C:\\app', project: 'app', isWorktree: true, branch: 'fix' };

  it('comes with what VS Code says about it, however it is written', () => {
    const folder = createOwnFolder();
    folder.hostSays(FIX);
    folder.chatIsIn('c:\\app.worktrees\\fix', 'fix-2');
    expect(folder.get()).toEqual({ path: FIX.workingDirectory, projectPath: 'C:\\app', projectName: 'app', isWorktree: true, branch: 'fix-2' });
    folder.hostSays({ ...FIX, branch: undefined });
    folder.chatStartedIn(FIX.workingDirectory, 'fix');
    folder.chatStartedIn('C:\\elsewhere', 'other');
    expect(folder.get()).toMatchObject({ path: FIX.workingDirectory, branch: 'fix-2' });
  });

  it('is saved with nothing left over from the folder before it', async () => {
    const folder = createOwnFolder();
    const details = createOwnDetails({
      getStore: () => state.collaborators,
      getChat: () => {
        const { path: workspace, isWorktree: worktree, branch } = folder.get();
        return { id: ID, host: 'vscode', workspace, worktree, branch };
      },
    });
    folder.hostSays(FIX);
    details.used(USED);
    await vi.waitFor(() => expect(rows()).toEqual([{ id: ID, ...USED, host: 'vscode', workspace: FIX.workingDirectory, worktree: true, branch: 'fix' }]));

    folder.chatIsIn('C:\\notes', null);
    folder.hostSays(FIX);
    details.mayHaveChanged();
    await vi.waitFor(() => expect(rows()).toEqual([{ id: ID, ...USED, host: 'vscode', workspace: 'C:\\notes' }]));
  });
});

describe('saving what this chat is doing', () => {
  it('saves the time, reading, and folder when noggin is used', async () => {
    const chat = { id: ID, host: 'vscode', workspace: 'C:\\work', worktree: true, branch: 'fix' };
    detailsOf(chat).used({ ...USED, reading: READING });
    await vi.waitFor(() => expect(rows()).toEqual([{ ...chat, ...USED, reading: READING }]));
  });

  it('leaves out the folder until the host is known, and saves nothing for an unknown chat', async () => {
    detailsOf({ id: ID, host: undefined, workspace: 'C:\\work', branch: 'fix' }).used(USED);
    detailsOf({ id: null, host: 'vscode', workspace: 'C:\\work' }).used(USED);
    await vi.waitFor(() => expect(rows()).toEqual([{ id: ID, ...USED }]));
    await settle();
    expect(rows()).toHaveLength(1);
  });

  it('saves a new branch without the chat looking active', async () => {
    const chat = { id: ID, host: 'vscode', workspace: 'C:\\work', branch: 'main' };
    const details = detailsOf(chat);
    details.mayHaveChanged();
    await settle();
    expect(rows()).toEqual([]);

    details.used(USED);
    chat.branch = 'fix';
    details.mayHaveChanged();
    await vi.waitFor(() => expect(rows()[0]?.branch).toBe('fix'));
    expect(rows()[0].seenAt).toBe(USED.seenAt);
  });

  it('writes nothing for an idle chat, however often it is checked', async () => {
    const chat = { id: ID, host: 'vscode', workspace: 'C:\\work', branch: 'main' };
    const details = createOwnDetails({
      getStore: () => state.collaborators,
      getChat: () => ({ ...chat, attachments: [{ kind: 'page', target: 'https://example.com', role: 'output' }] }),
    });
    details.used(USED);
    await vi.waitFor(() => expect(rows()).toHaveLength(1));
    const changed = vi.fn();
    state.collaborators.onDidChange(changed);
    const { mtimeMs } = fs.statSync(state.path);
    for (let i = 0; i < 5; i += 1) details.mayHaveChanged();
    await settle();
    expect(changed).not.toHaveBeenCalled();
    expect(fs.statSync(state.path).mtimeMs).toBe(mtimeMs);
  });

  it('saves what was made before noggin was first used, once the chat is known', async () => {
    const attachments = [{ kind: 'page', target: 'https://example.com', role: 'output' }];
    const chat = { id: ID, host: 'vscode', attachments: undefined };
    const details = detailsOf(chat);
    chat.attachments = attachments;
    details.mayHaveChanged();
    await settle();
    expect(rows()).toEqual([]);

    details.used(USED);
    await vi.waitFor(() => expect(rows()).toEqual([{ id: ID, ...USED, host: 'vscode', attachments }]));
    chat.attachments = undefined;
    details.mayHaveChanged();
    chat.attachments = [];
    details.mayHaveChanged();
    await vi.waitFor(() => expect(rows()).toEqual([{ id: ID, ...USED, host: 'vscode' }]));
  });

  it('keeps the last list when reading it fails, and says so once', async () => {
    const list = [{ kind: 'page', target: 'https://example.com', role: 'output' }];
    const read = vi.fn().mockRejectedValue(new Error('no such tool')).mockResolvedValueOnce(list);
    const log = vi.fn();
    const attachments = createOwnAttachments({ read, log });
    expect(attachments.get()).toBeUndefined();
    for (let i = 0; i < 3; i += 1) await attachments.refresh();
    expect(attachments.get()).toBe(list);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it('never throws, and says once that it can’t save', async () => {
    const log = vi.fn();
    const failing = { save: vi.fn(async () => { throw new Error('the disk is full'); }) };
    const details = createOwnDetails({ getStore: () => failing, getChat: () => ({ id: ID }), log });
    details.used(USED);
    details.used(USED);
    await settle();
    expect(failing.save).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledTimes(1);
  });
});
