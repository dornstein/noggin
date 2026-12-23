import { describe, expect, it } from 'vitest';
import { openMemoryNoggin } from '../engine/providers/memory.mjs';
import { TOOLS } from '../mcp/tools.mjs';
import { createMemoryNotificationStore } from '../settings/src/notifications.ts';
import { declareRunning } from '../settings/src/requests.ts';
import { cardReplyMessage, waitingCardsReminder } from './card-messages.mjs';
import { createRequestTracker } from './request-tracker.mjs';

const nogginUri = 'file:///C:/repos/noggin/.noggin.yaml';
const chat = { collaboratorId: 'agent:copilot/me' };

const event = (type, data = {}, agentId) => ({ type, data, ...(agentId ? { agentId } : {}) });
const user = (content, extra) => event('user.message', { content, ...extra });
const says = (content) => event('assistant.message', { content });
const idle = (data) => event('session.idle', data);

async function setup(deps = {}) {
  const store = createMemoryNotificationStore();
  const card = await store.post({
    kind: 'running', nogginUri, itemKey: 'i-1', ...chat, skillName: 'plan',
    run: { origin: 'item', phase: 'starting', request: 'nr-1' },
  });
  const tracker = createRequestTracker({ getStore: () => store, getChat: () => chat, ...deps });
  const play = async (...events) => { for (const e of events) await tracker.handle(e); };
  return { store, card, tracker, play };
}

describe('createRequestTracker', () => {
  it('follows a request from its message, through a pause for background work, to its last message', async () => {
    const { store, card, play } = await setup();
    await play(user('something typed first'), says('ok'), idle());
    expect(store.get(card.id).run.phase).toBe('starting');

    await play(user('run nr-1'), says('waiting on the build'), event('assistant.idle'));
    expect(store.get(card.id).run.phase).toBeUndefined();
    await play(event('system.notification'), says('Split into two items.'), says(''), idle());
    expect(store.list()).toEqual([expect.objectContaining({ summary: 'ended without an update', body: 'Split into two items.' })]);
  });

  it("ignores subagents and steering, which are part of the request in progress", async () => {
    const { store, play } = await setup();
    await play(user('run nr-1'), says('The answer.'));
    await play(user('look here', { delivery: 'steering' }), event('assistant.message', { content: 'subagent chatter' }, 'sub-1'), event('session.idle', {}, 'sub-1'));
    expect(store.list()).toHaveLength(1);
    await play(idle());
    expect(store.list()[0]).toMatchObject({ body: 'The answer.' });
  });

  it('tells apart an error, one the runtime recovered from, and the user stopping it', async () => {
    const failed = await setup();
    await failed.play(user('nr-1'), says('Starting.'), event('session.error', { message: 'Quota exceeded' }), idle());
    expect(failed.store.list()[0]).toMatchObject({ summary: 'failed', body: 'Quota exceeded' });

    const recovered = await setup();
    await recovered.play(user('nr-1'), event('session.error', { message: 'Rate limited' }), says('Done anyway.'), idle());
    expect(recovered.store.list()[0]).toMatchObject({ summary: 'ended without an update', body: 'Done anyway.' });

    const stopped = await setup();
    await stopped.play(user('nr-1'), says('Starting.'), idle({ aborted: true }));
    expect(stopped.store.list()).toEqual([]);
  });

  it('keeps overlapping requests apart: a wake-up belongs to the request that started the work', async () => {
    const { store, play } = await setup();
    await store.post({ kind: 'running', nogginUri, itemKey: 'i-2', ...chat, run: { origin: 'item', phase: 'starting', request: 'nr-2' } });
    const wake = (kind) => event('system.notification', { kind });
    await play(
      user('nr-1'), event('tool.execution_complete', { result: { structuredContent: { shellId: 's1' } } }), says('Building.'), event('assistant.idle'),
      user('nr-2'), says('Here is the other thing.'), event('assistant.idle'),
      wake({ type: 'shell_completed', shellId: 's1' }), event('assistant.turn_start'), says('The build passed.'), event('assistant.idle'), idle(),
    );
    expect(store.list().map((n) => [n.itemKey, n.body])).toEqual([['i-1', 'The build passed.'], ['i-2', 'Here is the other thing.']]);
  });

  it("doesn't blame the request for another extension's trouble", async () => {
    const { store, play } = await setup();
    await play(user('nr-1'), says('All done.'), event('session.error', { errorType: 'notification', message: 'Some Console: could not start' }), idle());
    expect(store.list()[0]).toMatchObject({ summary: 'ended without an update', body: 'All done.' });
  });

  it("picks up a request that began before it was listening, once, even if its message then arrives too", async () => {
    const { store, tracker, play } = await setup();
    await tracker.resume({ prompt: 'nr-1', reply: 'Halfway.' });
    await play(user('nr-1'), idle());
    expect(store.list()).toEqual([expect.objectContaining({ summary: 'ended without an update', body: 'Halfway.' })]);
  });
});

describe('waitingCardsReminder', () => {
  const waiting = [
    { itemKey: 'i-1', summary: 'Split it?' },
    { summary: 'Weekly report ready' },
    { kind: 'running', itemKey: 'i-2', summary: '' },
  ];

  it("lists what's waiting when the user types, and stays quiet for card replies, runtime notices, and nothing waiting", () => {
    const text = waitingCardsReminder('actually, do the other thing', waiting);
    expect(text).toContain('item `i-1`: "Split it?"');
    expect(text).toContain('noggin-level: "Weekly report ready"');
    expect(text).not.toContain('i-2');
    expect(waitingCardsReminder(cardReplyMessage({ summary: 'Split it?', itemKey: 'i-1', text: 'Yes' }), waiting)).toBe('');
    expect(waitingCardsReminder('<system_notification>\nShell done', waiting)).toBe('');
    expect(waitingCardsReminder('hi', [waiting[2]])).toBe('');
  });
});

describe('noggin_notify running', () => {
  const notify = TOOLS.find((t) => t.name === 'noggin_notify');

  it('shows the item as running, clears an answered notification with it, and leaves running cards out of a plain dismiss', async () => {
    const noggin = await openMemoryNoggin();
    const store = createMemoryNotificationStore();
    const key = (await noggin.add({ by: 'user', title: 'Ship it' })).targetKey;
    const ctx = { notifications: store, declareRunning: (input) => declareRunning(store, input) };
    const call = (input, c = ctx) => notify.handler({ itemKey: key, ...input }, noggin, chat.collaboratorId, undefined, 'My chat', c);
    const shape = () => store.list().map((n) => [n.kind ?? 'notification', n.summary, n.skillName]);

    await call({ summary: 'Which one?' });
    await call({ running: true, dismiss: true, summary: 'Building', skill: 'build' });
    expect(shape()).toEqual([['running', 'Building', 'build']]);
    await call({ dismiss: true });
    expect(shape()).toEqual([['running', 'Building', 'build']]);

    await expect(call({ running: true, itemKey: undefined })).rejects.toThrow('itemKey');
    await expect(call({ running: true, itemKey: 'i-nope' })).rejects.toThrow('not found');
    // Hosts that can't tell when work ends would leave it up forever.
    const elsewhere = createMemoryNotificationStore();
    expect(await call({ running: true }, { notifications: elsewhere })).toEqual({ kind: 'running-unsupported' });
    expect(elsewhere.list()).toEqual([]);
    await noggin.dispose();
  });
});
