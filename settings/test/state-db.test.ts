import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openDatabase, type SqliteDatabase } from '../../engine/providers/sqlite.mjs';
import { giveAnswer, waitForAnswer } from '../src/questions.ts';
import { declareRunning } from '../src/requests.ts';
import { openStateDb, type StateDb, type StateDbOptions } from '../src/state-db.ts';

const worker = fileURLToPath(new URL('./state-db-worker.mjs', import.meta.url));
const onWindows = process.platform === 'win32';

let dir: string;
let file: string;
let toClose: (() => void)[];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-state-'));
  file = path.join(dir, 'state.db');
  toClose = [];
});
afterEach(() => {
  for (const close of toClose) close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

/** Each one is like another process: they share nothing but the file. */
function open(opts: StateDbOptions = {}): StateDb & { errors: Error[] } {
  const errors: Error[] = [];
  const state = openStateDb({ path: file, onError: (error) => errors.push(error), ...opts });
  toClose.push(() => state.dispose());
  return Object.assign(state, { errors });
}

/** The file, without noggin's code. */
function openRaw(): SqliteDatabase {
  const db = openDatabase(file);
  toClose.push(() => { try { db.close(); } catch { /* closed by the test */ } });
  return db;
}

function startWorker(opts: object) {
  // Without its warning that running TypeScript is experimental in Node 22.
  const args = ['--disable-warning=ExperimentalWarning', worker, JSON.stringify({ path: file, ...opts })];
  const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const messages: { saved?: string; frozen?: boolean }[] = [];
  let problems = '';
  child.stderr.on('data', (data) => { problems += data; });
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    // A killed process can leave half a line.
    try { messages.push(JSON.parse(line)); } catch { /* never reported */ }
  });
  const ended = new Promise<{ code: number | null; problems: string }>((resolve) => {
    child.on('close', (code) => resolve({ code, problems }));
  });
  return { child, messages, ended };
}

const NOGGIN = 'file:///c:/repo/.noggin.yaml';
const card = { nogginUri: NOGGIN, collaboratorId: 'agent:copilot/c1', summary: 'Ready?' };
const request = (id: string) => ({ id, chat: 'link', requestedAt: 1, requestedBy: 'c', refusedBy: ['c'] });
const addRequest = (state: StateDb, id: string) => state.archiveRequests.mutate((all) => ({ requests: [...all, request(id)], result: undefined }));
const summaries = (state: StateDb) => state.cards.list().map((n) => n.summary);

describe('changes', () => {
  it('are made in the order they were asked for', async () => {
    const state = open();
    await Promise.all([
      ...Array.from({ length: 20 }, (_, i) => state.cards.post({ ...card, itemKey: 'i-1', summary: `step ${i + 1}` })),
      ...Array.from({ length: 10 }, (_, i) => state.cards.post({ ...card, itemKey: `i-peer-${i}` })),
    ]);
    const list = state.cards.list();
    expect(list).toHaveLength(11);
    expect(list.find((n) => n.itemKey === 'i-1')?.summary).toBe('step 20');
    expect(new Set(list.map((n) => n.seq)).size).toBe(11);
  });

  it("aren't disturbed by reads at the same time, not even their own", async () => {
    const state = open();
    let isDone = false;
    const posting = state.cards.post(card).finally(() => { isDone = true; });
    let reads = 0;
    // A read wherever this process could fit one in.
    while (!isDone) {
      state.cards.list();
      state.chat('c').read();
      reads += 1;
      await (reads % 100 === 0 ? sleep(0) : null);
    }
    await posting;
    const seen = await state.cards.mutate((doc) => ({
      doc: { ...doc, notifications: [] },
      result: [summaries(state), state.chat('c').read()],
    }));
    expect(seen).toEqual([['Ready?'], null]);
    expect(open().cards.list()).toEqual([]);
    expect(state.errors).toEqual([]);
  });

  it('are undone when they fail, and the next one works', async () => {
    const state = open();
    await state.cards.post(card);
    await expect(state.cards.mutate(() => { throw new Error('no thanks'); })).rejects.toThrow('no thanks');
    expect(await state.cards.dismiss({ collaboratorId: card.collaboratorId })).toMatchObject({ dismissedIds: [expect.any(String)] });
    expect(open().cards.list()).toEqual([]);
  });

  it('are undone when writing fails partway, and say why', async () => {
    const state = open();
    await state.cards.post(card);
    openRaw().exec("CREATE TRIGGER no_more BEFORE UPDATE ON counters BEGIN SELECT RAISE(ABORT, 'the disk is full'); END");
    await expect(state.cards.post({ ...card, summary: 'Second', replace: false })).rejects.toThrow(/state\.db: .*the disk is full/);
    expect(summaries(open())).toEqual(['Ready?']);
    expect(summaries(state)).toEqual(['Ready?']);
  });

  it('leave rows they don\'t touch exactly as they were', async () => {
    const state = open();
    const { id } = await state.cards.post({ ...card, collaboratorId: 'agent:copilot/newer' });
    const raw = openRaw();
    const fromNewer = JSON.stringify({ ...state.cards.get(id), somethingNew: { a: 1 } });
    raw.prepare('UPDATE cards SET card = ? WHERE id = ?').run(fromNewer, id);
    raw.prepare('INSERT INTO cards (id, card) VALUES (?, ?)').run('unreadable', '{');
    await state.cards.post(card);
    expect(raw.prepare('SELECT card FROM cards WHERE id = ?').get(id)).toEqual({ card: fromNewer });
    expect(raw.prepare('SELECT card FROM cards WHERE id = ?').get('unreadable')).toEqual({ card: '{' });
    expect(state.cards.list()).toHaveLength(2);
  });

  it('are refused for anything but a noggin\'s URI', async () => {
    const state = open();
    for (const uri of ['C:\\repo\\.noggin.yaml', '~/.noggin.yaml', '.noggin.yaml', '/home/me/.noggin.yaml']) {
      await expect(state.cards.post({ ...card, nogginUri: uri })).rejects.toThrow('URI');
      await expect(declareRunning(state.cards, { nogginUri: uri, itemKey: 'i-1', chat: { collaboratorId: card.collaboratorId } })).rejects.toThrow('URI');
      await expect(state.chat('c').setNoggin(uri)).rejects.toThrow('URI');
      await expect(state.chat('c').setFirstNoggin({ fallbackUri: uri })).rejects.toThrow('URI');
    }
    for (const uri of ['https://example.com/n', 'memory://n', NOGGIN]) {
      await state.cards.post({ ...card, nogginUri: uri });
      await state.chat('c').setNoggin(uri);
    }
    expect(state.cards.list().map((n) => n.nogginUri)).toEqual(['https://example.com/n', 'memory://n', NOGGIN]);
    expect(fs.readdirSync(dir)).toEqual(['state.db']);
  });
});

describe('noticing changes from other processes', () => {
  it('tells every listener once, and only about what it listens to', async () => {
    const [here, there] = [open(), open()];
    await there.cards.post(card);
    const told = { cards: [] as string[][], requests: 0, chat: [] as (string | null | undefined)[] };
    here.cards.onDidChange((list) => told.cards.push(list.map((n) => n.summary)));
    here.archiveRequests.onDidChange(() => { told.requests += 1; });
    here.chat('c1').onDidChange((chat) => told.chat.push(chat?.nogginUri));

    await there.cards.post({ ...card, summary: 'From there' });
    await vi.waitFor(() => expect(told.cards).toEqual([['From there']]));
    await here.cards.post({ ...card, summary: 'From here' });
    expect(told.cards).toEqual([['From there'], ['From here']]);
    await addRequest(there, 'r1');
    await there.chat('c1').setNoggin(NOGGIN);
    await there.chat('c2').setNoggin('memory://other');
    await vi.waitFor(() => expect(told).toMatchObject({ requests: 1, chat: [NOGGIN] }));
    await sleep(600);
    expect(told).toEqual({ cards: [['From there'], ['From here']], requests: 1, chat: [NOGGIN] });
  });

  it('misses nothing that changes while it is reading', async () => {
    const [here, there] = [open(), open()];
    await there.cards.post(card);
    const raw = openRaw();
    const seen: string[] = [];
    here.cards.onDidChange((list) => {
      seen.push(...list.map((n) => n.summary));
      if (seen.length === 1) raw.exec("UPDATE cards SET card = json_set(card, '$.summary', 'Third')");
    });
    await there.cards.post({ ...card, summary: 'Second' });
    await vi.waitFor(() => expect(seen).toEqual(['Second', 'Third']), 2000);
  });

  it('works for a chat that waits for an answer given in another window', async () => {
    const RED = { values: { color: 'red' } };
    const [asking, answering] = [open(), open()];
    const { id } = await asking.cards.post({ ...card, wait: 'conversation-1' });
    const waiting = waitForAnswer(asking.cards, id);
    expect(await giveAnswer(answering.cards, id, RED)).toBe(true);
    expect(await waiting).toEqual({ kind: 'answered', answer: RED });
  });
});

describe('while another process is busy', () => {
  /** Holds the database until the returned function is called. */
  function hold() {
    const raw = openRaw();
    raw.exec('BEGIN EXCLUSIVE');
    return () => raw.exec('COMMIT');
  }

  it('reads give what was last read, and changes wait their turn', async () => {
    const state = open();
    await state.cards.post(card);
    const release = hold();
    expect(summaries(state)).toEqual(['Ready?']);
    const posting = state.cards.post({ ...card, summary: 'Later' });
    await sleep(100);
    expect(summaries(state)).toEqual(['Ready?']);
    release();
    await posting;
    expect(summaries(open())).toEqual(['Later']);
    expect(state.errors).toEqual([]);
  });

  it('changes that had to wait are still made in the order they were asked for', async () => {
    const state = open();
    await state.cards.post(card);
    const ids = Array.from({ length: 12 }, (_, i) => `r${i}`);
    const release = hold();
    const adding = ids.map((id) => addRequest(state, id));
    await sleep(100);
    release();
    await Promise.all(adding);
    expect(open().archiveRequests.list().map((r) => r.id)).toEqual(ids);
  });

  it('a first read can wait, and says so when it runs out of time', async () => {
    await open().chat('c1').setNoggin(NOGGIN);
    const release = hold();
    const state = open();
    let isTold = false;
    state.chat('c1').onDidChange(() => { isTold = true; });
    expect(state.chat('c1').read()).toBeNull();
    await expect(state.chat('c1').whenRead(50)).rejects.toMatchObject({ code: 'busy' });
    const reading = state.chat('c1').whenRead(5000);
    release();
    expect(await reading).toMatchObject({ nogginUri: NOGGIN });
    await vi.waitFor(() => expect(isTold).toBe(true));
  });

  it('a change gives up after the time limit, changes nothing, and does not stop the next one', async () => {
    await open().cards.post(card);
    const release = hold();
    const state = open({ busyTimeoutMs: 100 });
    await expect(state.cards.post({ ...card, summary: 'Never' })).rejects.toMatchObject({ code: 'busy', message: expect.stringContaining('state.db') });
    release();
    await state.cards.post({ ...card, summary: 'Next', replace: false });
    expect(summaries(open())).toEqual(['Ready?', 'Next']);
  });

  it('the time limit counts from when a change was asked for, not from its turn', async () => {
    await open().cards.post(card);
    const release = hold();
    const state = open({ busyTimeoutMs: 400 });
    const asked = performance.now();
    const results = await Promise.allSettled(['a', 'b', 'c', 'd'].map((id) => addRequest(state, id)));
    const tookMs = performance.now() - asked;
    release();
    expect(results.map((r) => r.status === 'rejected' && r.reason.code)).toEqual(['busy', 'busy', 'busy', 'busy']);
    expect(tookMs).toBeLessThan(800);
    expect(open().archiveRequests.list()).toEqual([]);
  });

  it('a change that got its turn late does not get more time to wait for the other process', async () => {
    await open().cards.post(card);
    const release = hold();
    const state = open({ busyTimeoutMs: 1500 });
    const first = expect(addRequest(state, 'first')).rejects.toMatchObject({ code: 'busy' });
    await sleep(500);
    const asked = performance.now();
    // Its turn comes after a second, when the first gives up.
    await expect(addRequest(state, 'second')).rejects.toMatchObject({ code: 'busy' });
    expect(performance.now() - asked).toBeLessThan(2100);
    await first;
    release();
  });

  it('a change that ran out of time while waiting its turn is not made after all', async () => {
    const state = open({ busyTimeoutMs: 100 });
    const slow = state.cards.mutate((doc) => {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
      return { doc, result: 'made' };
    });
    const late = state.chat('c').setNoggin(NOGGIN);
    expect(await slow).toBe('made');
    await expect(late).rejects.toMatchObject({ code: 'busy' });
    expect(open().chat('c').read()).toBeNull();
  });

  it('waits for one that is frozen, and does not wait for one that died', async () => {
    const state = open();
    const dying = startWorker({ mode: 'die' });
    await dying.ended;
    await state.cards.post(card);

    const frozen = startWorker({ mode: 'freeze', forMs: 1500 });
    await vi.waitFor(() => expect(frozen.messages).toContainEqual({ frozen: true }), 10_000);
    await addRequest(state, 'after');
    expect((await frozen.ended).problems).toBe('');
    expect(state.archiveRequests.list().map((r) => r.id)).toEqual(['frozen', 'after']);
  }, 20_000);

  it('gets a turn now and then when one makes changes without a break', async () => {
    const state = open();
    await addRequest(state, 'first');
    const raw = openRaw();
    let timesFree = 0;
    const other = setInterval(() => {
      try { raw.exec('BEGIN EXCLUSIVE; ROLLBACK'); timesFree += 1; } catch { /* taken */ }
    }, 1);
    const until = performance.now() + 500;
    while (performance.now() < until) await state.cards.mutate((doc) => ({ doc: { ...doc, seq: doc.seq + 1 }, result: undefined }));
    clearInterval(other);
    expect(timesFree).toBeGreaterThanOrEqual(2);
  });

  it('gets a turn even when one makes changes without a break in two places at once', async () => {
    const [a, b] = [open(), open()];
    await addRequest(a, 'first');
    const other = startWorker({ mode: 'change', name: 'other', cards: 'other', count: 3 });
    const until = performance.now() + 8000;
    const keepChanging = async (state: StateDb) => {
      while (other.messages.length < 4 && performance.now() < until) {
        await state.cards.mutate((doc) => {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
          return { doc: { ...doc, seq: doc.seq + 1 }, result: undefined };
        });
      }
    };
    await Promise.all([keepChanging(a), keepChanging(b)]);
    expect(other.messages.slice(1)).toEqual([{ saved: 'other-0' }, { saved: 'other-1' }, { saved: 'other-2' }]);
    expect(await other.ended).toEqual({ code: 0, problems: '' });
  }, 20_000);

  it('a change with less time gives up in time, even behind one with more', async () => {
    await open().cards.post(card);
    const release = hold();
    const state = open();
    const patient = addRequest(state, 'patient');
    const asked = performance.now();
    await expect(state.chat('c').setFirstNoggin({ fallbackUri: NOGGIN, timeoutMs: 200 })).rejects.toMatchObject({ code: 'busy' });
    expect(performance.now() - asked).toBeLessThan(1000);
    const last = addRequest(state, 'last');
    release();
    await Promise.all([patient, last]);
    expect(open().archiveRequests.list().map((r) => r.id)).toEqual(['patient', 'last']);
    expect(open().chat('c').read()).toBeNull();
  });

  it('a change that got the database too late is not made after all', async () => {
    const state = open({ busyTimeoutMs: 200 });
    await addRequest(state, 'first');
    const everyDatabase = Object.getPrototypeOf(openRaw()) as SqliteDatabase;
    const { exec } = everyDatabase;
    const slowLock = vi.spyOn(everyDatabase, 'exec').mockImplementation(function (this: SqliteDatabase, sql: string) {
      exec.call(this, sql);
      if (sql === 'BEGIN EXCLUSIVE') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
    });
    await expect(addRequest(state, 'late')).rejects.toMatchObject({ code: 'busy' });
    slowLock.mockRestore();
    await addRequest(state, 'next');
    expect(open().archiveRequests.list().map((r) => r.id)).toEqual(['first', 'next']);
  });
});

describe('a file that', () => {
  it("doesn't exist is only created by a change, in a folder that needn't exist", async () => {
    file = path.join(dir, 'new', 'state.db');
    const state = open();
    expect(state.cards.list()).toEqual([]);
    expect(await state.chat('c').whenRead()).toBeNull();
    expect(fs.existsSync(path.dirname(file))).toBe(false);
    await state.chat('c').setNoggin(NOGGIN);
    expect(open().chat('c').read()).toMatchObject({ nogginUri: NOGGIN });
    if (!onWindows) expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  it.each([
    ['is damaged', () => fs.writeFileSync(file, 'not a database, and long enough to have a header'.repeat(50)), 'damaged'],
    ['has another layout', () => { const db = openRaw(); db.exec('CREATE TABLE other (a); PRAGMA user_version = 2'); db.close(); }, 'different layout'],
    ['belongs to something else', () => { const db = openRaw(); db.exec('CREATE TABLE other (a)'); db.close(); }, 'different layout'],
  ])('%s is left alone, with what to do about it, and works once it is deleted', async (_what, make, why) => {
    make();
    const before = fs.readFileSync(file);
    const state = open();
    let told = 0;
    state.cards.onDidChange(() => { told += 1; });
    expect(state.cards.list()).toEqual([]);
    await expect(state.cards.whenRead()).rejects.toMatchObject({ code: 'damaged' });
    await expect(state.cards.post(card)).rejects.toThrow(/Close noggin everywhere .* delete that file/);
    await sleep(600);
    expect(state.errors.map((e) => e.message)).toEqual([expect.stringContaining(why)]);
    expect(fs.readFileSync(file).equals(before)).toBe(true);

    fs.rmSync(file);
    await state.cards.post(card);
    expect(summaries(open())).toEqual(['Ready?']);
    expect(told).toBe(1);
  });

  it('is read-only can still be read, and changes say why they failed', async () => {
    await open().cards.post(card);
    fs.chmodSync(file, 0o444);
    try {
      const state = open();
      expect(summaries(state)).toEqual(['Ready?']);
      await expect(state.cards.post({ ...card, summary: 'No' })).rejects.toMatchObject({ code: 'unusable', message: expect.stringMatching(/state\.db: .*readonly/) });
      expect(summaries(state)).toEqual(['Ready?']);
    } finally {
      fs.chmodSync(file, 0o644);
    }
  });

  it.runIf(onWindows)('is refused for a moment is tried again', async () => {
    await open().cards.post(card);
    const state = open();
    const statSync = fs.statSync;
    let refusals = 3;
    const spy = vi.spyOn(fs, 'statSync').mockImplementation(((...args: Parameters<typeof statSync>) => {
      if (args[0] === file && refusals > 0) {
        refusals -= 1;
        throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
      }
      return statSync(...args);
    }) as typeof statSync);
    try {
      await state.cards.post({ ...card, summary: 'Second' });
    } finally {
      spy.mockRestore();
    }
    expect(refusals).toBe(0);
  });

  // Windows doesn't allow it.
  it.skipIf(onWindows)('is deleted or replaced while in use is noticed', async () => {
    const [here, other] = [open(), open()];
    await here.cards.post(card);
    const told: string[][] = [];
    here.cards.onDidChange((list) => told.push(list.map((n) => n.summary)));
    fs.rmSync(file);
    await vi.waitFor(() => expect(told).toEqual([[]]), 2000);
    await other.cards.post({ ...card, summary: 'New file' });
    await vi.waitFor(() => expect(told).toEqual([[], ['New file']]), 2000);

    // Replaced while a change is waiting for the old one.
    const raw = openRaw();
    raw.exec('BEGIN EXCLUSIVE');
    const posting = here.cards.post({ ...card, summary: 'Waited' });
    await sleep(50);
    fs.rmSync(file);
    await posting;
    raw.exec('COMMIT');
    expect(summaries(open())).toEqual(['Waited']);
  });

  it.skipIf(onWindows)('is deleted right before a change locks it is noticed', async () => {
    const state = open();
    await state.cards.post(card);
    const connections: SqliteDatabase = Object.getPrototypeOf(openRaw());
    const { exec } = connections;
    vi.spyOn(connections, 'exec').mockImplementationOnce(function (this: SqliteDatabase, sql) {
      expect(sql).toBe('BEGIN EXCLUSIVE');
      fs.rmSync(file);
      exec.call(this, sql);
    });
    await state.cards.post({ ...card, summary: 'In the new file' });
    vi.restoreAllMocks();
    expect(summaries(open())).toEqual(['In the new file']);
  });
});

describe('what a chat has open', () => {
  const main = { hostSessionId: 's1', isMain: true };
  const nested = { hostSessionId: 's1', isMain: false };

  it('starts as what the main chat of its session has open', async () => {
    const state = open();
    await state.chat('main').setNoggin('file:///main.yaml');
    await state.chat('main').setHostChat({ hostChatId: 's1', ...main });
    await state.chat('elsewhere').setNoggin('file:///elsewhere.yaml');
    await state.chat('elsewhere').setHostChat({ hostChatId: 's2', hostSessionId: 's2', isMain: true });
    await state.chat('sibling').setNoggin('file:///sibling.yaml');
    await state.chat('sibling').setHostChat({ hostChatId: 'n1', ...nested });

    const first = (id: string, hostSessionId?: string) => open().chat(id).setFirstNoggin({ hostSessionId, fallbackUri: NOGGIN });
    expect(await first('by session', 's1')).toBe('file:///main.yaml');
    await state.chat('by its row').setHostChat({ hostChatId: 'n2', ...nested });
    expect(await first('by its row')).toBe('file:///main.yaml');
    expect(state.chat('by its row').read()).toMatchObject({ nogginUri: 'file:///main.yaml', openedAt: expect.any(Number), hostChatId: 'n2', isMain: false });
    expect(await first('no session')).toBe(NOGGIN);
    expect(await first('main in another session', 's3')).toBe(NOGGIN);

    // It's a copy: what the main chat opens next doesn't change it.
    await state.chat('main').setNoggin('file:///next.yaml');
    expect(state.chat('by session').read()?.nogginUri).toBe('file:///main.yaml');
  });

  it('uses the one opened last if a session has two main chats, and neither if they are closed', async () => {
    const state = open();
    for (const id of ['a', 'b']) {
      await state.chat(id).setHostChat({ hostChatId: 's1', ...main });
      await state.chat(id).setNoggin(`file:///${id}.yaml`);
      await sleep(5);
    }
    expect(await state.chat('n1').setFirstNoggin({ hostSessionId: 's1' })).toBe('file:///b.yaml');
    await state.chat('b').setNoggin('');
    expect(await state.chat('n2').setFirstNoggin({ hostSessionId: 's1' })).toBe('file:///a.yaml');
    await state.chat('a').setNoggin('');
    expect(await state.chat('n3').setFirstNoggin({ hostSessionId: 's1' })).toBeNull();
    expect(state.chat('n3').read()).toBeNull();
  });

  it('stays what the user chose, including nothing', async () => {
    const state = open();
    await state.chat('c').setNoggin(NOGGIN);
    expect(await state.chat('c').setFirstNoggin({ fallbackUri: 'file:///other.yaml' })).toBe(NOGGIN);
    await state.chat('c').setNoggin('');
    expect(await state.chat('c').setFirstNoggin({ fallbackUri: 'file:///other.yaml' })).toBe('');
    await state.chat('c').setHostChat({ hostChatId: 'h', ...main });
    expect(state.chat('c').read()).toMatchObject({ nogginUri: '', hostChatId: 'h', isMain: true });
  });
});

describe('what a collaborator is doing', () => {
  const at = (seconds: number) => new Date(Date.UTC(2026, 11, 28) + seconds * 1000).toISOString();
  const reading = (key: string, seconds: number) => ({ nogginUri: NOGGIN, key, at: at(seconds) });
  const only = (state: StateDb) => {
    expect(state.collaborators.list()).toHaveLength(1);
    return state.collaborators.list()[0];
  };

  it('can be saved in a database from before noggin kept it, without touching the rest', async () => {
    const before = open();
    await before.cards.post(card);
    await before.chat('c').setNoggin(NOGGIN);
    const raw = openRaw();
    const rest = () => JSON.stringify([
      raw.prepare("SELECT sql FROM sqlite_schema WHERE tbl_name <> 'collaborators'").all(),
      raw.prepare('PRAGMA user_version').get(), raw.prepare('SELECT * FROM cards').all(), raw.prepare('SELECT * FROM chats').all(),
    ]);
    const was = rest();

    const state = open();
    let told = 0;
    state.collaborators.onDidChange(() => { told += 1; });
    expect(state.collaborators.list()).toEqual([]);
    await before.collaborators.save('a', { seenAt: at(0) });
    await vi.waitFor(() => expect(told).toBe(1));
    expect(state.collaborators.list()).toEqual([{ id: 'a', seenAt: at(0) }]);
    expect(rest()).toBe(was);
    expect(state.errors).toEqual([]);
  });

  it('keeps what a save leaves out, and never goes back in time', async () => {
    const state = open();
    await state.collaborators.save('a', { host: 'vscode', workspace: '/w', branch: 'b' });
    expect(state.collaborators.list()).toEqual([]);

    await state.collaborators.save('a', { seenAt: at(1), host: 'vscode', workspace: '/w', worktree: true, branch: 'b' });
    await state.collaborators.save('a', { seenAt: at(3), reading: reading('i-1', 3) });
    await state.collaborators.save('a', { seenAt: at(2), reading: reading('i-2', 2) });
    await state.collaborators.save('a', { branch: 'ignored without its folder' });
    expect(only(state)).toEqual({ id: 'a', seenAt: at(3), host: 'vscode', workspace: '/w', worktree: true, branch: 'b', reading: reading('i-1', 3) });
  });

  it('keeps the branch of the same folder when it is not given, and replaces all of it for another folder or host', async () => {
    const state = open();
    const folder = () => { const { host, workspace, worktree, branch } = only(state); return { host, workspace, worktree, branch }; };
    await state.collaborators.save('a', { seenAt: at(0), host: 'vscode', workspace: '/w', worktree: true, branch: 'b' });
    await state.collaborators.save('a', { host: 'vscode', workspace: '/w' });
    expect(folder()).toEqual({ host: 'vscode', workspace: '/w', worktree: true, branch: 'b' });
    await state.collaborators.save('a', { host: 'vscode', workspace: '/w', worktree: false, branch: 'c' });
    expect(folder()).toEqual({ host: 'vscode', workspace: '/w', branch: 'c' });
    await state.collaborators.save('a', { host: 'copilot-cli', workspace: '/w' });
    expect(folder()).toEqual({ host: 'copilot-cli', workspace: '/w' });
    await state.collaborators.save('a', { host: 'copilot-cli', workspace: '/w', branch: 'c' });
    await state.collaborators.save('a', { host: 'copilot-cli', workspace: '/other' });
    expect(folder()).toEqual({ host: 'copilot-cli', workspace: '/other' });
  });

  it('keeps what a collaborator made or looked at, as one list from one host', async () => {
    const state = open();
    const page = { kind: 'page', target: 'https://example.com', label: 'Docs', role: 'reference' } as const;
    const commit = { kind: 'commit', target: '0123abc' } as const;
    await state.collaborators.save('a', { host: 'vscode', attachments: [page] });
    expect(state.collaborators.list()).toEqual([]);

    await state.collaborators.save('a', { seenAt: at(0), host: 'vscode', attachments: [page] });
    await state.collaborators.save('a', { host: 'vscode', workspace: '/w', branch: 'b' });
    expect(only(state)).toEqual({ id: 'a', seenAt: at(0), host: 'vscode', workspace: '/w', branch: 'b', attachments: [page] });
    await state.collaborators.save('a', { host: 'vscode', attachments: [commit, page] });
    expect(only(state)).toMatchObject({ workspace: '/w', branch: 'b', attachments: [commit, page] });
    await state.collaborators.save('a', { host: 'copilot-cli', workspace: '/w' });
    expect(only(state)).toEqual({ id: 'a', seenAt: at(0), host: 'copilot-cli', workspace: '/w' });
    await state.collaborators.save('a', { host: 'vscode', attachments: [page] });
    expect(only(state)).toEqual({ id: 'a', seenAt: at(0), host: 'vscode', attachments: [page] });
    await state.collaborators.save('a', { host: 'vscode', attachments: [] });
    expect(only(state)).toEqual({ id: 'a', seenAt: at(0), host: 'vscode' });
  });

  it('is only written when it differs, and keeps fields from a newer noggin', async () => {
    const state = open();
    await state.collaborators.save('a', { seenAt: at(0), host: 'vscode', workspace: '/w' });
    const raw = openRaw();
    raw.exec("UPDATE collaborators SET details = json_set(details, '$.somethingNew', 1)");
    raw.exec('CREATE TRIGGER count AFTER UPDATE ON collaborators BEGIN INSERT INTO archive_requests VALUES (random(), 0); END');
    await state.collaborators.save('a', { seenAt: at(0), host: 'vscode', workspace: '/w' });
    expect(raw.prepare('SELECT count(*) AS n FROM archive_requests').get()).toEqual({ n: 0 });
    // The second one asks for what's there now, but not for what will be when its turn comes.
    await Promise.all(['/x', '/w'].map((workspace) => state.collaborators.save('a', { host: 'vscode', workspace })));
    expect(only(state)).toEqual({ id: 'a', seenAt: at(0), host: 'vscode', workspace: '/w', somethingNew: 1 });
  });

  it('loses nothing when processes save at once, in the same row or in others', async () => {
    await open().collaborators.save('shared', { seenAt: at(0) });
    const workers = ['folder', 'reading'].map((detail) => startWorker({ mode: 'save', name: detail, detail, count: 15 }));
    for (const { ended } of workers) expect(await ended).toEqual({ code: 0, problems: '' });
    const rows = new Map(open().collaborators.list().map((row) => [row.id, row]));
    expect(rows.size).toBe(3);
    expect(rows.get('shared')).toMatchObject({ seenAt: at(0), workspace: '/14', reading: { key: 'i-14' } });
    expect(rows.get('folder')).toMatchObject({ workspace: '/14' });
    expect(rows.get('reading')).toMatchObject({ reading: { key: 'i-14' } });
  }, 20_000);
});

// CI runs the full size.
const FULL = Boolean(process.env.NOGGIN_FULL_STRESS);
const WORKERS = FULL ? 16 : 6;
const CHANGES = FULL ? 50 : 15;

it(`${WORKERS} processes make ${CHANGES} changes each while others are killed`, async () => {
  const workers = Array.from({ length: WORKERS }, (_, i) => startWorker({ mode: 'change', name: `w${i}`, cards: `w${i}`, count: CHANGES }));
  let working = true;
  const killed: ReturnType<typeof startWorker>[] = [];
  const killing = (async () => {
    // On a fast machine, the others can be done before the third.
    while (working || killed.length < 3) {
      const victim = startWorker({ mode: 'change', name: `k${killed.length}`, cards: 'k', count: 1000 });
      killed.push(victim);
      await vi.waitFor(() => expect(victim.messages.length).toBeGreaterThan(0), 20_000);
      await sleep(Math.random() * 200);
      victim.child.kill('SIGKILL');
      await victim.ended;
    }
  })();
  for (const { ended } of workers) expect(await ended).toEqual({ code: 0, problems: '' });
  working = false;
  await killing;

  const savedBy = (list: typeof workers) => list.flatMap(({ messages }) => messages.flatMap((m) => m.saved ?? []));
  const reported = [...savedBy(workers), ...savedBy(killed)];
  expect(savedBy(workers)).toHaveLength(WORKERS * CHANGES);

  const state = open();
  const there = state.archiveRequests.list().map((r) => r.id);
  expect(new Set(there).size).toBe(there.length);
  const missing = new Set(reported);
  for (const id of there) missing.delete(id);
  expect([...missing]).toEqual([]);
  // A process killed after its change was saved never got to report it.
  expect(there.length - reported.length).toBeLessThanOrEqual(killed.length);

  const cards = state.cards.list();
  const both = (name: string) => cards.filter((n) => n.id.startsWith(`${name}-`)).map((n) => n.summary);
  workers.forEach((_, i) => expect(both(`w${i}`)).toEqual([`w${i}-${CHANGES - 1}`, `w${i}-${CHANGES - 1}`]));
  const [a, b] = both('k');
  expect(a).toBe(b);
  // The counter went up once for every change to the cards.
  const { seq } = await state.cards.mutate((doc) => ({ doc, result: doc }));
  expect(seq).toBeGreaterThanOrEqual(there.length);
  expect(seq).toBeLessThanOrEqual(there.length + killed.length);
}, 240_000);
