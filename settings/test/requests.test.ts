import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createMemoryNotificationStore, type NogginRunState } from '../src/notifications.ts';
import { claimRequest, declareRunning, hideRunning, settleRequests, updateRun, withdrawRequest } from '../src/requests.ts';

const nogginUri = 'file:///C:/repo/.noggin.yaml';
const chat = { collaboratorId: 'agent:copilot/c1', sessionLink: 'agent-host-session://x?chat=c1', isNestedSession: true };

async function sent(run: Partial<NogginRunState> = {}, itemKey = 'i-1', collaboratorId = 'agent:copilot/pending-plan-1') {
  const store = createMemoryNotificationStore();
  const card = await store.post({
    kind: 'running',
    nogginUri,
    itemKey,
    collaboratorId,
    skillName: 'plan',
    run: { origin: 'item', phase: 'starting', request: 'nr-1', ...run },
  });
  return { store, card };
}
const claim = (store: Parameters<typeof claimRequest>[0], message = 'do it nr-1 please') => claimRequest(store, { message, chat });
const notifications = (store: ReturnType<typeof createMemoryNotificationStore>) => store.list().filter((n) => n.kind !== 'running');

beforeEach(() => vi.useFakeTimers({ now: 1_800_000_000_000 }));
afterEach(() => vi.useRealTimers());

describe('requests', () => {
  it("is claimed only by the chat whose message contains it, which takes over a card that has no chat yet", async () => {
    const { store, card } = await sent();
    expect(await claim(store, 'something the user typed')).toBeNull();
    const claimed = await claim(store);
    expect(claimed).toMatchObject({ id: card.id, createdAt: card.createdAt, ...chat, run: { origin: 'item', request: 'nr-1' } });
    expect(claimed!.run!.phase).toBeUndefined();
    // Its extension restarted partway through: it gets the same card back.
    expect(await claim(store)).toEqual(claimed);
  });

  it("matches a reply only to its exact message, and clears the question it answers once the chat has it", async () => {
    const store = createMemoryNotificationStore();
    const question = await store.post({ nogginUri, itemKey: 'i-1', ...chat, summary: 'Split it?' });
    const reply = (request: string) => store.post({
      kind: 'running', nogginUri, itemKey: 'i-1', ...chat, run: { origin: 'item', phase: 'starting', request, answers: { id: question.id, updatedAt: question.updatedAt } },
    });
    const yes = await reply('Re: Split it? Yes');
    const longer = await reply('Re: Split it? Yes, both halves');
    expect(await claim(store, 'Re: Split it? Yes, both halves')).toMatchObject({ id: longer.id });
    expect(store.list().map((n) => n.id)).toEqual([yes.id, longer.id]);
  });

  it('ends in a notification with the last message when the chat posted nothing', async () => {
    const { store } = await sent();
    await claim(store);
    await settleRequests(store, { chat, outcome: 'ended', body: 'Split into two items.' });
    expect(store.list()).toEqual([expect.objectContaining({
      ...chat, itemKey: 'i-1', skillName: 'plan', summary: 'Finished without posting a result', body: 'Split into two items.', allowReply: true,
    })]);
    expect(store.list()[0]!.kind).toBeUndefined();
    // Another process noticing the same thing later changes nothing.
    await settleRequests(store, { chat, outcome: 'ended' });
    expect(store.list()).toHaveLength(1);
  });

  it('adds nothing when the chat has posted a result', async () => {
    const { store } = await sent();
    await claim(store);
    const posted = await store.post({ nogginUri, itemKey: 'i-2', collaboratorId: chat.collaboratorId, summary: 'Plan ready' });
    await updateRun(store, store.list()[0]!.id, { posted: true });
    await settleRequests(store, { chat, outcome: 'ended' });
    expect(store.list().map((n) => n.id)).toEqual([posted.id]);

    const again = await sent();
    await claim(again.store);
    vi.advanceTimersByTime(1000);
    const question = await again.store.post({ nogginUri, itemKey: 'i-1', collaboratorId: chat.collaboratorId, summary: 'Which one?' });
    await settleRequests(again.store, { chat, outcome: 'ended' });
    expect(again.store.list()).toEqual([question]);
  });

  it("says so on what's already waiting there, until the chat is on something new", async () => {
    const { store } = await sent();
    const question = await store.post({ nogginUri, itemKey: 'i-1', collaboratorId: chat.collaboratorId, summary: 'Which one?' });
    vi.advanceTimersByTime(1000);
    const card = await claim(store);
    await settleRequests(store, { chat, outcome: 'ended', body: 'Looked around.' });
    expect(store.list()).toEqual([{
      ...question,
      seq: expect.any(Number),
      ended: expect.objectContaining({ id: card!.id, summary: 'Finished without posting a result', body: 'Looked around.' }),
    }]);

    // That work is owed an ending as well, though the agent put its card up itself.
    await declareRunning(store, { nogginUri, itemKey: 'i-1', chat, summary: 'Trying again' });
    expect(notifications(store)).toEqual([{ ...question, seq: expect.any(Number) }]);
    vi.advanceTimersByTime(1000);
    await settleRequests(store, { chat, outcome: 'ended' });
    expect(store.list()).toEqual([expect.objectContaining({ id: question.id, ended: expect.objectContaining({ status: 'Trying again' }) })]);
  });

  it("brings the card back when the chat gets a request someone had given up on, but not for one it had long finished", async () => {
    const { store, card } = await sent();
    await settleRequests(store, { ids: [card.id], outcome: 'ended', isInferred: true });
    expect(store.list()).toEqual([expect.objectContaining({ automatic: true, summary: 'No sign this chat has started' })]);
    expect(await claim(store)).toBeNull();
    const back = await claimRequest(store, { message: 'do it nr-1 please', chat, isNew: true });
    expect(store.list()).toEqual([back]);
    expect(back).toMatchObject({ id: card.id, kind: 'running', createdAt: card.createdAt, skillName: 'plan', run: { origin: 'item', request: 'nr-1' } });
  });

  it('keeps two chats sent the same words apart', async () => {
    const store = createMemoryNotificationStore();
    const other = { collaboratorId: 'agent:copilot/c2', sessionLink: 'agent-host-session://x?chat=c2' };
    for (const who of [other, chat]) await store.post({ kind: 'running', nogginUri, itemKey: 'i-1', ...who, run: { origin: 'item', phase: 'starting', request: 'Yes' } });
    expect(await claim(store, 'Yes')).toMatchObject(chat);
    expect(store.list({ collaboratorId: other.collaboratorId })[0]!.run!.phase).toBe('starting');
  });

  it('leaves a card alone that has changed since the caller looked, or that its chat has picked up', async () => {
    const { store, card } = await sent();
    const claimed = await claim(store);
    await settleRequests(store, { entries: [{ id: card.id, seq: card.seq }], outcome: 'ended' });
    expect(await withdrawRequest(store, card.id)).toBe(false);
    expect(store.list()).toEqual([claimed]);
  });

  it('hides everything a chat is doing on an item at once', async () => {
    const { store } = await sent();
    const claimed = await claim(store);
    await store.post({ kind: 'running', nogginUri, itemKey: 'i-1', ...chat, run: { origin: 'item', phase: 'starting', request: 'nr-2' } });
    await hideRunning(store, claimed!.id);
    expect(store.list().map((n) => n.run!.hidden)).toEqual([true, true]);
  });

  it("reports a silent ending once the question it was about is answered", async () => {
    const store = createMemoryNotificationStore();
    const question = await store.post({ nogginUri, itemKey: 'i-1', ...chat, summary: 'Split it?' });
    const reply = await store.post({
      kind: 'running', nogginUri, itemKey: 'i-1', ...chat,
      run: { origin: 'item', phase: 'starting', delivered: true, request: 'Re: yes', answers: { id: question.id, updatedAt: question.updatedAt } },
    });
    await settleRequests(store, { ids: [reply.id], outcome: 'ended' });
    expect(store.list().map((n) => n.summary)).toEqual(['No sign this chat has started']);
  });

  it('reports a failure, still reports for a hidden card, and says nothing when the user stopped it', async () => {
    const failed = await sent();
    const claimed = await claim(failed.store);
    await updateRun(failed.store, claimed!.id, { hidden: true });
    await settleRequests(failed.store, { chat, outcome: 'failed', body: 'Rate limited' });
    expect(notifications(failed.store)).toEqual([expect.objectContaining({ summary: 'Failed', body: 'Rate limited' })]);

    const stopped = await sent();
    await claim(stopped.store);
    await settleRequests(stopped.store, { chat, outcome: 'stopped' });
    expect(stopped.store.list()).toEqual([]);
  });

  it("leaves a queued request up when the chat's current one ends, and can withdraw one that was never delivered", async () => {
    const { store } = await sent();
    await claim(store);
    const queued = await store.post({
      kind: 'running', nogginUri, itemKey: 'i-1', ...chat, summary: 'You: yes', run: { origin: 'item', phase: 'starting', request: 'nr-2' },
    });
    await settleRequests(store, { chat, outcome: 'stopped' });
    expect(store.list().map((n) => n.id)).toEqual([queued.id]);
    await withdrawRequest(store, queued.id);
    expect(store.list()).toEqual([]);
  });

  it("lets the agent say what it's doing on its request's card, or name the item for a typed request", async () => {
    const { store, card } = await sent();
    await claim(store);
    const updated = await declareRunning(store, { nogginUri, itemKey: 'i-1', chat, summary: 'Comparing\ntwo approaches' });
    expect(updated).toMatchObject({ id: card.id, createdAt: card.createdAt, summary: 'Comparing two approaches', skillName: 'plan' });

    await declareRunning(store, { nogginUri, itemKey: 'i-2', chat });
    await declareRunning(store, { nogginUri, itemKey: 'i-3', chat, skillName: 'build' });
    expect(store.list().map((n) => [n.itemKey, n.skillName, n.run!.origin])).toEqual([['i-1', 'plan', 'item'], ['i-3', 'build', 'agent']]);

    // Typed work is answered in the chat, so it ends without a notification.
    await store.post({ nogginUri, collaboratorId: 'agent:copilot/other', summary: 'Unrelated' });
    await updateRun(store, card.id, { posted: true });
    await settleRequests(store, { chat, outcome: 'ended', body: 'Done.' });
    expect(store.list().map((n) => n.summary)).toEqual(['Unrelated']);
  });

  it('keeps the skill name through a whole exchange', async () => {
    const { store } = await sent();
    await claim(store);
    const question = { nogginUri, itemKey: 'i-1', collaboratorId: chat.collaboratorId };
    expect(await store.post({ ...question, summary: 'Split it?' })).toMatchObject({ skillName: 'plan' });
    await settleRequests(store, { chat, outcome: 'ended' });
    expect(await store.post({ ...question, summary: 'Which half first?' })).toMatchObject({ skillName: 'plan' });
  });

  it('remembers that the chat was started for its skill, but not for another skill it runs later', async () => {
    const store = createMemoryNotificationStore();
    const run = { origin: 'item', phase: 'starting', request: 'nr-1' } as const;
    await store.post({ kind: 'running', nogginUri, itemKey: 'i-1', collaboratorId: 'agent:copilot/pending-plan-1', skillName: 'plan', startedForSkill: true, run });
    await claim(store);
    const card = { nogginUri, itemKey: 'i-1', collaboratorId: chat.collaboratorId };
    expect(await store.post({ ...card, summary: 'Split it?' })).toMatchObject({ skillName: 'plan', startedForSkill: true });
    expect((await store.post({ ...card, skillName: 'build', summary: 'Built' })).startedForSkill).toBeUndefined();
    expect(await declareRunning(store, { ...card, chat, skillName: 'build' })).toMatchObject({ skillName: 'build', startedForSkill: false });
  });
});
