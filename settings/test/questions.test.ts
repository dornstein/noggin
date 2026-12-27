import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { openFileNotificationStore } from '../src/notifications-file-store.ts';
import { createMemoryNotificationStore } from '../src/notifications.ts';
import { giveAnswer, releaseQuestions, waitForAnswer } from '../src/questions.ts';

const chat = { nogginUri: 'file:///C:/repo/.noggin.yaml', itemKey: 'i-1', collaboratorId: 'agent:copilot/c1' };
const ask = (store: ReturnType<typeof createMemoryNotificationStore>, summary = 'Which color?', wait = 'conv-1') => store.post({ ...chat, summary, wait });
const RED = { values: { color: 'red' } };

describe('questions', () => {
  it('gives the answer to the waiting call, and takes the question down', async () => {
    const store = createMemoryNotificationStore();
    const { id } = await ask(store);
    const waiting = waitForAnswer(store, id);
    expect(await giveAnswer(store, id, RED)).toBe(true);
    expect(await waiting).toEqual({ kind: 'answered', answer: RED });
    expect(store.list()).toEqual([]);
  });

  it('works when the user answers in another process', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-questions-'));
    const file = path.join(dir, 'notifications.json');
    const [asking, answering] = [openFileNotificationStore({ path: file }), openFileNotificationStore({ path: file })];
    try {
      const { id } = await ask(asking);
      const waiting = waitForAnswer(asking, id);
      expect(await giveAnswer(answering, id, RED)).toBe(true);
      expect(await waiting).toEqual({ kind: 'answered', answer: RED });
    } finally {
      asking.dispose();
      answering.dispose();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('hands the answer back when nobody takes it, leaving an ordinary notification', async () => {
    const store = createMemoryNotificationStore();
    const { id, updatedAt } = await ask(store);
    expect(await giveAnswer(store, id, RED, { takenWithinMs: 20 })).toBe(false);
    // The same `updatedAt`, so a reply to it still counts as answering it.
    expect(store.get(id)).toMatchObject({ summary: 'Which color?', updatedAt });
    expect(store.get(id)).not.toHaveProperty('wait');
    expect(store.get(id)).not.toHaveProperty('answer');
    expect(await giveAnswer(store, id, RED)).toBe(false);
  });

  it('stops waiting when the user dismisses it, the call is cancelled, or the caller has to go on', async () => {
    const store = createMemoryNotificationStore();
    const dismissed = await ask(store);
    const first = waitForAnswer(store, dismissed.id);
    await store.dismiss({ id: dismissed.id });
    expect(await first).toEqual({ kind: 'dismissed' });

    const cancelled = await ask(store);
    expect(await waitForAnswer(store, cancelled.id, { cancelled: AbortSignal.abort() })).toEqual({ kind: 'cancelled' });
    expect(store.list()).toEqual([]);

    const released = await ask(store);
    const stop = new AbortController();
    const last = waitForAnswer(store, released.id, { released: stop.signal });
    stop.abort();
    expect(await last).toEqual({ kind: 'released' });
    expect(store.get(released.id)).not.toHaveProperty('wait');
  });

  it("keeps every waiting question: they don't replace others, and nothing replaces or clears them", async () => {
    const store = createMemoryNotificationStore();
    await store.post({ ...chat, summary: 'Ordinary' });
    await ask(store, 'First');
    await ask(store, 'Second', 'conv-2');
    await store.post({ ...chat, summary: 'Newer' });
    expect(store.list().map((n) => n.summary)).toEqual(['First', 'Second', 'Newer']);
    await store.dismiss({ collaboratorId: chat.collaboratorId, keepWaiting: true });
    expect(store.list().map((n) => n.summary)).toEqual(['First', 'Second']);
    // The first one's process restarted.
    await releaseQuestions(store, 'conv-1');
    expect(store.list().map((n) => n.wait)).toEqual([undefined, 'conv-2']);
  });
});

describe('fields', () => {
  it('keeps what it knows about each question, and says what is wrong with one it would drop', async () => {
    const store = createMemoryNotificationStore();
    const fields = [
      { name: 'size', type: 'multiselect', label: 'Sizes', description: 'All that apply', options: [{ value: 's', label: 'Small' }, { value: 'm' }], default: ['s'] },
      { name: 'ok', type: 'boolean', default: false },
      { name: 'count', type: 'number', default: 3 },
    ] as const;
    expect((await store.post({ ...chat, summary: 'Setup', fields })).fields).toEqual(fields);

    const post = (bad: unknown) => store.post({ ...chat, summary: 'x', fields: bad as typeof fields });
    await expect(post([{ name: 'a', type: 'select', options: [] }])).rejects.toThrow('field 1 is a select, so it needs `options`');
    await expect(post([{ name: 'a', type: 'text' }, { name: 'a', type: 'text' }])).rejects.toThrow('field 2 has the same `name`');
    await expect(post([{ name: 'a', type: 'date' }])).rejects.toThrow('field 1 needs a `type`');
    expect(store.list()).toHaveLength(1);
  });
});
