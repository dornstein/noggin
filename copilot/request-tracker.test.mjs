import { describe, expect, it, vi } from 'vitest';
import { openMemoryNoggin } from '../engine/providers/memory.mjs';
import { TOOLS } from '../mcp/tools.mjs';
import { createMemoryNotificationStore } from '../settings/src/notifications.ts';
import { declareRunning } from '../settings/src/requests.ts';
import { cardReplyGuidance, cardReplyMessage, createProgressReminder, FIRST_STATUS_MS, PROGRESS_INTERVAL_MS, replyCardSummary, waitingCardsReminder } from './card-messages.mjs';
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
    expect(store.list()).toEqual([expect.objectContaining({ summary: 'Finished without posting a result', body: 'Split into two items.' })]);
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
    expect(failed.store.list()[0]).toMatchObject({ summary: 'Failed', body: 'Quota exceeded' });

    const recovered = await setup();
    await recovered.play(user('nr-1'), event('session.error', { message: 'Rate limited' }), says('Done anyway.'), idle());
    expect(recovered.store.list()[0]).toMatchObject({ summary: 'Finished without posting a result', body: 'Done anyway.' });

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

  it("counts progress and results only for the request they're about", async () => {
    const { store, card, tracker, play } = await setup();
    const second = await store.post({ kind: 'running', nogginUri, itemKey: 'i-1', ...chat, run: { origin: 'item', phase: 'starting', request: 'nr-2' } });
    await play(
      user('nr-1'), event('tool.execution_complete', { result: { structuredContent: { shellId: 's1' } } }), event('assistant.idle'),
      user('nr-2'),
    );
    await tracker.declare({ nogginUri, itemKey: 'i-1', chat, summary: 'On the second' });
    expect(tracker.otherCardIds()).toEqual([card.id]);
    await play(event('assistant.idle'), event('system.notification', { kind: { shellId: 's1' } }), event('assistant.turn_start'));
    await tracker.declare({ nogginUri, itemKey: 'i-1', chat, summary: 'On the first' });
    expect([store.get(card.id).summary, store.get(second.id).summary]).toEqual(['On the first', 'On the second']);

    // Somewhere else, so it doesn't answer this item. Then on part of it, which does.
    await tracker.posted({ nogginUri, itemKey: 'i-9' });
    expect(store.get(card.id).run.posted).toBeUndefined();
    await tracker.posted({ nogginUri, itemKey: 'i-1-1', within: ['i-1'] });
    expect([store.get(card.id).run.posted, store.get(second.id).run.posted]).toEqual([true, undefined]);
  });

  it("doesn't blame the request for another extension's trouble", async () => {
    const { store, play } = await setup();
    await play(user('nr-1'), says('All done.'), event('session.error', { errorType: 'notification', message: 'Some Console: could not start' }), idle());
    expect(store.list()[0]).toMatchObject({ summary: 'Finished without posting a result', body: 'All done.' });
  });

  it("picks up a request that began before it was listening, once, even if its message then arrives too", async () => {
    const { store, tracker, play } = await setup();
    await tracker.resume({ prompt: 'nr-1', reply: 'Halfway.' });
    await play(user('nr-1'), idle());
    expect(store.list()).toEqual([expect.objectContaining({ summary: 'Finished without posting a result', body: 'Halfway.' })]);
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

describe('cardReplyGuidance', () => {
  it("asks for progress on the card of the reply that arrived, and on nothing else", () => {
    const message = cardReplyMessage({ summary: 'Split it?', itemKey: 'i-1', text: 'Yes' });
    const card = (request, itemKey) => ({ kind: 'running', nogginUri, itemKey, run: { origin: 'item', phase: 'starting', request } });
    const cards = [card('another reply', 'i-2'), card(message, 'i-1')];
    expect(cardReplyGuidance(message, cards)).toContain('`itemKey: "i-1"`');
    expect(cardReplyGuidance('typed by the user', cards)).toBe('');
    expect(cardReplyGuidance(message, [cards[0]])).toBe('');
  });
});

describe('createProgressReminder', () => {
  async function remind({ run = {}, ...card } = {}, { isOther = false, isAsking = false } = {}) {
    const store = createMemoryNotificationStore();
    const posted = await store.post({ kind: 'running', nogginUri, itemKey: 'i-1', ...chat, summary: 'Reading the notes', run: { origin: 'item', ...run }, ...card });
    if (isAsking) await store.post({ nogginUri, itemKey: 'i-1', ...chat, summary: 'Which one?', wait: 'c-1' });
    const start = Date.parse(posted.updatedAt);
    let time = start;
    const reminder = createProgressReminder({ getStore: () => store, getChat: () => ({ ...chat, conversationId: 'c-1' }), getOtherIds: () => (isOther ? [posted.id] : []), now: () => time });
    return { store, at: (intervals) => { time = start + intervals * PROGRESS_INTERVAL_MS; return reminder(); } };
  }

  it('comes due when the card has gone too long without an update, then again only after as long', async () => {
    const { at } = await remind();
    expect(at(0.9)).toBe('');
    const text = at(1);
    expect(text).toContain(nogginUri);
    expect(text).toContain('`itemKey: "i-1"`');
    expect(at(1)).toBe('');
    expect(at(1.9)).toBe('');
    expect(at(2)).not.toBe('');
  });

  it.each(['', replyCardSummary('yes')])('comes due much sooner while the card says nothing about the work (%j), but only once', async (summary) => {
    const { store, at } = await remind({ summary });
    const first = FIRST_STATUS_MS / PROGRESS_INTERVAL_MS;
    expect(at(first * 0.9)).toBe('');
    expect(at(first)).toContain("doesn't say what you're doing yet");
    expect(at(first + 0.9)).toBe('');
    expect(at(first + 1)).not.toBe('');
    // The next request starts afresh, however recent the last reminder.
    await store.dismiss({ id: store.list()[0].id });
    await store.post({ kind: 'running', nogginUri, itemKey: 'i-2', ...chat, run: { origin: 'item' } });
    expect(at(first + 1.5)).toContain('i-2');
  });

  it('starts over when the agent posts progress', async () => {
    vi.useFakeTimers();
    try {
      const { store, at } = await remind();
      vi.advanceTimersByTime(0.8 * PROGRESS_INTERVAL_MS);
      await declareRunning(store, { nogginUri, itemKey: 'i-1', chat, summary: 'Half done' });
      expect(at(1.7)).toBe('');
      expect(at(1.8)).not.toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it("knows its card by conversation, and says so when the card isn't about one item", async () => {
    const { at } = await remind({ collaboratorId: 'agent:copilot/earlier-id', itemKey: undefined, run: { conversationId: 'c-1' } });
    expect(at(1)).toContain('no `itemKey`');
  });

  it.each([
    ['not picked up yet', { run: { phase: 'starting' } }],
    ['waiting for the user', { run: { phase: 'blocked' } }],
    ["for another of the chat's requests", {}, { isOther: true }],
    ['behind a question the agent is waiting on', {}, { isAsking: true }],
    ['hidden by the user', { run: { hidden: true } }],
    ["another chat's", { collaboratorId: 'agent:copilot/other' }],
  ])('says nothing about a card that is %s', async (_name, card, options) => {
    expect((await remind(card, options)).at(5)).toBe('');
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

    await expect(call({ running: true, itemKey: 'i-nope' })).rejects.toThrow('not found');
    // Hosts that can't tell when work ends would leave it up forever.
    const elsewhere = createMemoryNotificationStore();
    expect(await call({ running: true }, { notifications: elsewhere })).toEqual({ kind: 'running-unsupported' });
    expect(elsewhere.list()).toEqual([]);
    await noggin.dispose();
  });

  it("updates the card of work on the noggin as a whole, without an item", async () => {
    const noggin = await openMemoryNoggin();
    const store = createMemoryNotificationStore();
    const card = await store.post({ kind: 'running', nogginUri: noggin.location, ...chat, skillName: 'status', run: { origin: 'item' } });
    const ctx = { notifications: store, declareRunning: (input) => declareRunning(store, input) };
    await notify.handler({ running: true, summary: 'Read half the items' }, noggin, chat.collaboratorId, undefined, 'My chat', ctx);
    expect(store.list()).toEqual([expect.objectContaining({ id: card.id, skillName: 'status', summary: 'Read half the items' })]);
    await noggin.dispose();
  });
});
