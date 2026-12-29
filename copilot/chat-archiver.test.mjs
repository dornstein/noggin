import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openStateDb } from '../settings/src/state-db.ts';
import { createChatArchiver, takenByArchiving } from './chat-archiver.mjs';
import { bridgesOver } from './test-bridges.mjs';

const link = (session, chat) => `agent-host-session://ahp-session/${session}${chat ? `?chat=${chat}` : ''}`;
// Noggins hear of each other's requests within 250 ms.
const timing = { graceMs: 600, checkMs: 10, claimMs: 600 };

let dir;
let host;
let noggins;
let databases;

/** VS Code, as far as archiving goes: chats, and each one's rule about itself. */
function createHost() {
  const archived = new Set();
  const sessions = new Set();
  const helpers = [];
  let onSessionCreated = () => {};
  const isOwn = (target, self) => (target.includes('?chat=') ? target === self.link : target === link(self.session));
  return {
    archived,
    helpers,
    sessions,
    whenSessionCreated: (run) => { onSessionCreated = run; },
    canCreate: true,
    async execute(self, name, args) {
      if (name === 'archive_chat') {
        if (isOwn(args.chat, self)) throw new Error('Invalid archive_chat input: refusing to archive the chat this tool runs in.');
        archived.add(args.chat);
        return `Archived ${args.chat}.`;
      }
      if (name === 'delete_session') {
        if (args.session === link(self.session)) throw new Error('Invalid delete_session input: refusing to delete the current session.');
        if (!sessions.delete(args.session)) throw new Error('session must match the URI of a known session');
        return 'Deleted.';
      }
      if (name === 'create_session') {
        if (!this.canCreate || args.model === 'gpt-5.4-nano') throw new Error('not available');
        const id = `helper${helpers.length + 1}`;
        helpers.push(id);
        sessions.add(link(id));
        onSessionCreated(id);
        return { resultType: 'success', textResultForLlm: `New session created (${link(id)}).` };
      }
      throw new Error(`Unknown tool ${name}`);
    },
  };
}

const openRequests = () => {
  const db = openStateDb({ path: path.join(dir, 'state.db') });
  databases.push(db);
  return db.archiveRequests;
};

/** A chat's noggin: its own process, sharing the database. */
function noggin(session, chat, { start = true, ...overrides } = {}) {
  const self = { session, link: link(session, chat) };
  const onArchived = vi.fn(async () => {});
  const archiver = createChatArchiver({
    id: `${session}/${chat ?? 'main'}`,
    getStore: (() => {
      const store = openRequests();
      return () => store;
    })(),
    vscode: bridgesOver({ rpc: { tools: { execute: async ({ name, arguments: args }) => host.execute(self, name, args) } } }).vscode,
    onArchived,
    timing,
    ...overrides,
  });
  if (start) archiver.start();
  noggins.push(archiver);
  return { ...archiver, self, onArchived };
}

let requests;
/** Waits its turn, so it's never an old answer. */
const pending = () => (requests ??= openRequests()).mutate((all) => ({ requests: all, result: all }));
const settled = () => vi.waitFor(async () => expect(await pending()).toEqual([]), { timeout: 5_000 });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-archive-'));
  host = createHost();
  noggins = [];
  databases = [];
  requests = undefined;
});
afterEach(() => {
  noggins.forEach((n) => n.stop());
  databases.forEach((db) => db.dispose());
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('takenByArchiving', () => {
  const inRepo = { hostSessionId: 's1', workingDirectory: 'C:\\repo', projectPath: 'C:\\repo' };
  const main = { ...inRepo, hostChatId: 's1', isMain: true };
  const nested = (hostChatId, more) => ({ ...inRepo, hostChatId, isMain: false, ...more });

  it('counts each open nested chat of that session once, and says whether it has a worktree', () => {
    expect(takenByArchiving([main, nested('other', { hostSessionId: 's2' })], 's1')).toEqual({ nestedChats: 0, worktree: false });
    const chats = [
      { ...main, isWorktree: true },
      nested('a'), nested('a'), nested('b'), nested('done', { isArchived: true }),
    ];
    expect(takenByArchiving(chats, 's1')).toEqual({ nestedChats: 2, worktree: true });
  });

  it('says nothing when VS Code hasn\'t said, or it isn\'t a main chat', () => {
    expect(takenByArchiving([], 's1')).toBeUndefined();
    expect(takenByArchiving([{ ...main, projectPath: undefined }], 's1')).toBeUndefined();
    expect(takenByArchiving([main, nested('a')], 'a')).toBeUndefined();
  });
});

describe('createChatArchiver', () => {
  it('archives another chat itself, and says why when VS Code won\'t', async () => {
    const a = noggin('s1', 'a');
    const target = { chat: link('s1', 'b'), collaboratorId: 'agent:copilot/b', nogginUri: 'file:///n' };
    expect(await a.archive(target)).toEqual({ archived: true });
    expect(a.onArchived).toHaveBeenCalledWith(target);

    host.execute = async () => ({ resultType: 'failure', error: 'no such chat' });
    expect(await a.archive(target)).toEqual({ archived: false, reason: 'no such chat' });
    expect(await pending()).toEqual([]);
  });

  it('has exactly one of the other running noggins archive the chat that asked', async () => {
    const others = [noggin('s1', 'b'), noggin('s2'), noggin('s3')];
    const a = noggin('s1', 'a');
    const target = { chat: a.self.link, collaboratorId: 'agent:copilot/a', nogginUri: 'file:///n' };

    expect(await a.archive(target)).toEqual({ archived: false, pending: true });
    await settled();

    expect(host.archived).toEqual(new Set([a.self.link]));
    expect(others.flatMap((n) => n.onArchived.mock.calls)).toEqual([[target]]);
    expect(host.helpers).toEqual([]);
  });

  it('starts one helper when no other noggin is running, and leaves no trace of it', async () => {
    host.whenSessionCreated((id) => { noggin(id); });
    const a = noggin('s1', 'a');
    await Promise.all([a.archive({ chat: a.self.link }), a.archive({ chat: a.self.link })]);
    await settled();

    expect(host.archived).toEqual(new Set([a.self.link]));
    expect(host.helpers).toHaveLength(1);
    expect(host.sessions.size).toBe(0);
  });

  it('still deletes the helper when the same chat is asked for again while that\'s being done', async () => {
    host.whenSessionCreated((id) => { noggin(id); });
    const a = noggin('s1', 'a');
    const execute = host.execute;
    let again;
    host.execute = function run(self, name, args) {
      if (name === 'delete_session') again ??= a.archive({ chat: a.self.link });
      return execute.call(this, self, name, args);
    };
    await a.archive({ chat: a.self.link });
    await vi.waitFor(() => expect(again).toBeDefined(), { timeout: 5_000 });
    await again;
    await settled();
    expect(host.sessions.size).toBe(0);
  });

  it('archives a whole session from inside it, which its own chats can\'t do', async () => {
    host.execute = ((execute) => function run(self, name, args) {
      // Refused for every chat of the session, not only the main one.
      if (name === 'archive_chat' && args.chat === link('s1') && self.session === 's1') {
        throw new Error('Invalid archive_chat input: refusing to archive the main session of the current session, which would archive the current session.');
      }
      return execute.call(this, self, name, args);
    })(host.execute);
    noggin('s1', 'b');
    host.whenSessionCreated((id) => { noggin(id); });
    const main = noggin('s1');

    await main.archive({ chat: link('s1') });
    await settled();
    expect(host.archived).toEqual(new Set([link('s1')]));
    expect(host.sessions.size).toBe(0);
  });

  it('waits for the next noggin when a helper can\'t be started', async () => {
    host.canCreate = false;
    const a = noggin('s1', 'a');
    await a.archive({ chat: a.self.link });
    await vi.waitFor(async () => expect((await pending())[0]).not.toHaveProperty('helper'), { timeout: 5_000 });
    a.stop();
    expect(host.archived.size).toBe(0);

    noggin('s2');
    await settled();
    expect(host.archived).toEqual(new Set([a.self.link]));
  });

  it('takes over from a noggin that went away partway through', async () => {
    const a = noggin('s1', 'a', { timing: { ...timing, graceMs: 60_000 } });
    noggin('s2', undefined, { vscode: bridgesOver(new Promise(() => {})).vscode });
    await a.archive({ chat: a.self.link });
    await vi.waitFor(async () => expect((await pending())[0].claim?.by).toBe('s2/main'), { timeout: 5_000 });

    noggin('s3');
    await settled();
    expect(host.archived).toEqual(new Set([a.self.link]));
  });

  it('deletes a helper whose chat was archived by someone else, even if the one that started it has gone', async () => {
    const a = noggin('s1', 'a');
    await a.archive({ chat: a.self.link });
    await vi.waitFor(() => expect(host.sessions.size).toBe(1), { timeout: 5_000 });
    await vi.waitFor(async () => expect((await pending())[0].helper.link).toBeTruthy(), { timeout: 5_000 });
    a.stop();

    noggin('s2');
    await settled();
    expect(host.archived).toEqual(new Set([a.self.link]));
    expect(host.sessions.size).toBe(0);
  });

  it('drops the request when the user goes back to the chat', async () => {
    const a = noggin('s1', 'a', { timing: { ...timing, graceMs: 60_000 } });
    await a.archive({ chat: a.self.link });
    await a.cancel((r) => r.chat === a.self.link);
    expect(await pending()).toEqual([]);

    noggin('s2');
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(host.archived.size).toBe(0);
  });
});
