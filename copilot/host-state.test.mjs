import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openStateDb } from '../settings/src/state-db.ts';
import { openPanelState } from './host-state.mjs';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite');

const A = 'file:///c:/a.noggin.yaml';
const B = 'https://example.com/b.noggin.yaml';
const C = 'file:///c:/c.noggin.yaml';

let dir;
let opened;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-panel-'));
  opened = [];
});
afterEach(() => {
  opened.forEach((o) => o());
  fs.rmSync(dir, { recursive: true, force: true });
});

const dbPath = () => path.join(dir, 'state.db');

/** One chat's noggin: its own connection to the shared database. */
function open(conversation, options = {}) {
  const errors = [];
  const db = openStateDb({ path: dbPath(), onError: (error) => errors.push(error), ...options.db });
  opened.push(() => db.dispose());
  const chat = db.chat(conversation);
  const panel = openPanelState({ chat, onError: (error) => errors.push(error), waitMs: options.waitMs });
  return { ...panel, chat, errors, uri: () => panel.read().focusedUri };
}

/** Keep the database busy, as another process does while it saves. */
function holdDatabase() {
  const db = new DatabaseSync(dbPath());
  db.exec('BEGIN EXCLUSIVE');
  const release = () => { if (db.isOpen) { db.exec('ROLLBACK'); db.close(); } };
  opened.unshift(release);
  return release;
}

describe('openPanelState', () => {
  it('keeps one noggin open per chat, each chat with its own, and remembers it for the next process', async () => {
    const one = open('one');
    const two = open('two');
    expect(one.hasOpened()).toBe(false);
    expect(await one.ensureOpen(A)).toEqual({ panes: [{ uri: A, expanded: true, weight: 1 }], focusedUri: A });
    expect((await one.ensureOpen(B)).panes.map((p) => p.uri)).toEqual([B]);
    await two.ensureOpen(A);
    expect((await one.write({ panes: [{ uri: A }, { uri: C }], focusedUri: C })).panes.map((p) => p.uri)).toEqual([C]);

    expect(open('one').uri()).toBe(C);
    expect(open('two').uri()).toBe(A);
    await expect(one.ensureOpen('C:\\a.noggin.yaml')).rejects.toThrow(/URI/);
    expect(one.uri()).toBe(C);
  });

  it('closes only what is open, and stays closed', async () => {
    const chat = open('one');
    expect((await chat.close([], { all: true })).closed).toEqual([]);
    expect(chat.hasOpened()).toBe(false);
    await chat.ensureOpen('file:///C:/a.noggin.yaml');
    expect((await chat.close([C])).closed).toEqual([]);
    expect(await chat.close([A])).toEqual({ panes: [], focusedUri: null, closed: ['file:///C:/a.noggin.yaml'] });

    const next = open('one');
    expect(next.hasOpened()).toBe(true);
    expect((await next.openFirst({ hostSessionId: null, workspaceUri: A })).focusedUri).toBeNull();
  });

  it("starts a new nested chat on the noggin its session's main chat has open, then leaves it alone", async () => {
    const main = open('main');
    await main.ensureOpen(A);
    // Which chat this is may only be learned after its panel opened.
    await main.chat.setHostChat({ hostChatId: 'h-main', hostSessionId: 's1', isMain: true });
    await main.ensureOpen(B);

    const nested = open('nested');
    expect((await nested.openFirst({ hostSessionId: 's1', workspaceUri: C })).focusedUri).toBe(B);
    await main.ensureOpen(A);
    expect((await nested.openFirst({ hostSessionId: 's1', workspaceUri: C })).focusedUri).toBe(B);

    expect((await open('elsewhere').openFirst({ hostSessionId: 's2', workspaceUri: C })).focusedUri).toBe(C);
    const nothing = open('nothing');
    expect((await nothing.openFirst({ hostSessionId: 's2', workspaceUri: null })).focusedUri).toBeNull();
    expect(nothing.hasOpened()).toBe(false);
  });

  it('tells of changes made elsewhere, and not of its own', async () => {
    const here = open('one');
    const elsewhere = open('one');
    const told = vi.fn();
    const subscription = here.onDidChange((stack) => told(stack.focusedUri));
    await here.ensureOpen(A);
    await elsewhere.ensureOpen(B);
    await vi.waitFor(() => expect(told).toHaveBeenCalled(), { timeout: 3_000 });
    await here.ensureOpen(C);
    await elsewhere.ensureOpen(A);
    await vi.waitFor(() => expect(told).toHaveBeenCalledTimes(2), { timeout: 3_000 });
    expect(told.mock.calls).toEqual([[B], [A]]);
    subscription.dispose();
  });

  it('shows a choice at once while the database is busy, and saves it when it can', async () => {
    const chat = open('one', { waitMs: 50 });
    await chat.ensureOpen(A);
    const release = holdDatabase();
    const start = Date.now();
    expect((await chat.ensureOpen(B)).focusedUri).toBe(B);
    expect(Date.now() - start).toBeLessThan(1_000);
    expect(chat.uri()).toBe(B);
    release();
    await vi.waitFor(() => expect(open('one').uri()).toBe(B), { timeout: 3_000 });
    expect(chat.errors).toEqual([]);
  });

  it("opens on the workspace's noggin while the database is busy, then on the main chat's", async () => {
    const main = open('main');
    await main.ensureOpen(A);
    const nested = open('nested', { waitMs: 50 });
    const told = vi.fn();
    nested.onDidChange((stack) => told(stack.focusedUri));
    const release = holdDatabase();
    expect((await nested.openFirst({ hostSessionId: 's1', workspaceUri: C })).focusedUri).toBe(C);
    release();
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    // It's not a choice, so it isn't saved as one.
    expect(open('nested').uri()).toBeNull();
    expect([nested.uri(), nested.hasOpened()]).toEqual([C, false]);

    await main.chat.setHostChat({ hostChatId: 'h-main', hostSessionId: 's1', isMain: true });
    expect((await nested.openFirst({ hostSessionId: 's1', workspaceUri: C })).focusedUri).toBe(A);
    expect(told.mock.calls).toEqual([[A]]);
    expect(open('nested').uri()).toBe(A);
  });

  it.each([
    ['damaged', () => fs.writeFileSync(dbPath(), 'not a database '.repeat(500))],
    ['impossible to create', () => fs.mkdirSync(dbPath())],
    ['read-only', async () => {
      await open('other').ensureOpen(A);
      fs.chmodSync(dbPath(), 0o444);
      opened.push(() => fs.chmodSync(dbPath(), 0o644));
    }],
  ])('works for as long as it runs with a database that is %s, and says so', async (_what, breakIt) => {
    await breakIt();
    const chat = open('one', { waitMs: 500 });
    expect((await chat.openFirst({ hostSessionId: 's1', workspaceUri: A })).focusedUri).toBe(A);
    expect((await chat.ensureOpen(B)).focusedUri).toBe(B);
    expect(chat.uri()).toBe(B);
    expect((await chat.close([B])).closed).toEqual([B]);
    expect(chat.hasOpened()).toBe(true);
    expect(chat.errors.length).toBeGreaterThan(0);
    expect(chat.errors.every((error) => error.message.includes(dbPath()))).toBe(true);
  });

  it('keeps showing its noggin when the database is deleted', async () => {
    const chat = open('one');
    await chat.ensureOpen(A);
    opened.pop()();
    const next = open('one');
    expect(next.uri()).toBe(A);
    opened.pop()();
    fs.rmSync(dbPath());
    expect(next.uri()).toBe(A);
  });
});
