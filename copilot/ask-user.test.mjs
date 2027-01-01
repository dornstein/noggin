import { describe, expect, it, vi } from 'vitest';

import { openMemoryNoggin } from '../engine/providers/memory.mjs';
import { verbs } from '../engine/noggin-api.mjs';
import { TOOLS } from '../mcp/tools.mjs';
import { createMemoryNotificationStore } from '../settings/src/notifications.ts';
import { createAskUserTool, joinWithAskUser, notificationFrom } from './ask-user.mjs';
import { createNotificationActions } from './notification-actions.mjs';
import { createQuestionWaiter } from './question-waiter.mjs';
import { bridgesOver } from './test-bridges.mjs';

const OPEN = 'file:///C:/work/.noggin.yaml';
const COLOR = {
  message: 'Which color?\n\nFor the header.',
  requestedSchema: { properties: { color: { type: 'string', enum: ['red', 'blue'], default: 'blue' } } },
};

function setup(over = {}) {
  const deps = {
    isEnabled: () => true,
    isAutopilot: async () => false,
    getOpenNoggin: async () => OPEN,
    getWorkingItem: () => ({ nogginUri: OPEN, itemKey: 'i-1' }),
    isNestedChat: () => false,
    isCanvasOpen: async () => true,
    openCanvas: vi.fn(async () => true),
    notify: vi.fn(async () => 'User responded: red'),
    openForm: vi.fn(async () => ({ action: 'accept', content: { color: 'red' } })),
    ...over,
  };
  return { ...deps, ask: createAskUserTool(deps).handler };
}

describe('notificationFrom', () => {
  it('maps every kind of field the built-in tool takes', () => {
    const { fields, wait } = notificationFrom({
      message: 'Setup',
      requestedSchema: {
        properties: {
          color: { type: 'string', title: 'Color', description: 'Of the header', enum: ['r', 'b'], enumNames: ['Red', 'b'], default: 'b' },
          plan: { type: 'string', oneOf: [{ const: 'a', title: 'Plan A' }] },
          sizes: { type: 'array', items: { type: 'string', enum: ['S', 'M'] }, default: ['S'] },
          tags: { type: 'array', items: { anyOf: [{ const: 't', title: 'Tag' }] } },
          ok: { type: 'boolean', default: false },
          name: { type: 'string', default: 'Ann' },
          count: { type: 'integer', default: 3 },
          ratio: { type: 'number' },
        },
      },
    });
    expect(wait).toBe(true);
    expect(fields).toEqual([
      { name: 'color', type: 'select', label: 'Color', description: 'Of the header', options: [{ value: 'r', label: 'Red' }, { value: 'b' }], default: 'b' },
      { name: 'plan', type: 'select', options: [{ value: 'a', label: 'Plan A' }] },
      { name: 'sizes', type: 'multiselect', options: [{ value: 'S' }, { value: 'M' }], default: ['S'] },
      { name: 'tags', type: 'multiselect', options: [{ value: 't', label: 'Tag' }] },
      { name: 'ok', type: 'boolean', default: false },
      { name: 'name', type: 'text', default: 'Ann' },
      { name: 'count', type: 'number', default: 3 },
      { name: 'ratio', type: 'number' },
    ]);
  });

  it('puts the first line in the headline as plain text, and loses nothing', () => {
    const split = (message) => {
      const { summary, body } = notificationFrom({ message, requestedSchema: { properties: {} } });
      return [summary, body];
    };
    expect(split('## Pick a **name**\n\nIt shows in `the menu`.')).toEqual(['Pick a name', 'It shows in `the menu`.']);
    expect(split('Is [this](https://x.y) right?')).toEqual(['Is this right?', 'Is [this](https://x.y) right?']);
  });
});

describe('ask_user', () => {
  it('asks on the item the chat is working on, and returns what noggin_notify does', async () => {
    const { ask, notify, openForm } = setup();
    const invocation = { agentId: 'helper' };
    expect(await ask(COLOR, invocation)).toBe('User responded: red');
    expect(notify).toHaveBeenCalledWith({
      noggin: OPEN,
      itemKey: 'i-1',
      summary: 'Which color?',
      body: 'For the header.',
      fields: [{ name: 'color', type: 'select', options: [{ value: 'red' }, { value: 'blue' }], default: 'blue' }],
      wait: true,
    }, invocation);
    expect(openForm).not.toHaveBeenCalled();
  });

  it.each([
    ['in the open noggin when the item is in another', { getWorkingItem: () => ({ nogginUri: 'file:///C:/other.yaml', itemKey: 'i-9' }) }, { noggin: OPEN }],
    ['in the noggin a nested chat works in, without opening a panel', { isNestedChat: () => true, isCanvasOpen: async () => false, getWorkingItem: () => ({ nogginUri: 'file:///C:/other.yaml', itemKey: 'i-9' }) }, { noggin: 'file:///C:/other.yaml', itemKey: 'i-9' }],
  ])('asks %s', async (_where, over, place) => {
    const { ask, notify, openCanvas } = setup(over);
    await ask(COLOR, {});
    const { noggin, itemKey } = notify.mock.calls[0][0];
    expect({ noggin, ...(itemKey ? { itemKey } : {}) }).toEqual(place);
    expect(openCanvas).not.toHaveBeenCalled();
  });

  it('opens the panel when it\'s closed', async () => {
    const { ask, notify, openCanvas } = setup({ isCanvasOpen: async () => false });
    await ask(COLOR, {});
    expect(openCanvas).toHaveBeenCalledWith(OPEN);
    expect(notify).toHaveBeenCalled();
  });

  it('opens a closed panel once for questions asked together, and again if it\'s closed later', async () => {
    const { ask, notify, openCanvas } = setup({ isCanvasOpen: async () => false });
    await Promise.all([ask(COLOR, {}), ask(COLOR, {})]);
    expect(openCanvas).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledTimes(2);
    await ask(COLOR, {});
    expect(openCanvas).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the setting is off', { isEnabled: () => false }],
    ['the chat is on autopilot', { isAutopilot: async () => true }],
    ['there is no noggin', { getOpenNoggin: async () => null }],
    ['the panel can\'t be opened', { isCanvasOpen: async () => false, openCanvas: async () => false }],
    ['the card can\'t be put up', { notify: async () => ({ resultType: 'failure', error: 'busy' }) }],
  ])('passes the form on unchanged when %s', async (_when, over) => {
    const { ask, openForm } = setup(over);
    expect(await ask(COLOR, {})).toBe('User responded: red');
    expect(openForm).toHaveBeenCalledWith({ message: COLOR.message, requestedSchema: { type: 'object', ...COLOR.requestedSchema } });
  });

  it('words the form\'s other results as the built-in tool does', async () => {
    const inChat = (response) => setup({ isEnabled: () => false, openForm: async () => response }).ask(COLOR, {});
    expect(await inChat({ action: 'cancel' })).toBe('User cancelled the request.');
    expect(await inChat({ action: 'decline' })).toMatch(/^The user is not available to respond/);
    expect(await inChat({ action: 'accept' })).toBe('User accepted but provided no values.');
    expect(await inChat({ action: 'accept', content: { a: ['S', 'M'], b: false, c: '' } })).toBe('User responded: a=S, M, b=false, c=');
    expect(await setup().ask({ requestedSchema: COLOR.requestedSchema }, {})).toMatchObject({ resultType: 'failure', error: 'Invalid input: "message": Required' });
  });
});

describe('noggin_notify with wait', () => {
  const notify = TOOLS.find((t) => t.name === 'noggin_notify');
  const me = 'agent:copilot/c1';

  async function chat() {
    const noggin = await openMemoryNoggin();
    await verbs.add(noggin, { title: 'Header', by: 'user' });
    const store = createMemoryNotificationStore();
    const held = { items: [], steeringMessages: [] };
    const waiter = createQuestionWaiter({ getStore: () => store, getPendingItems: async () => held });
    const send = vi.fn(async () => {});
    const actions = createNotificationActions({
      getStore: () => store,
      ...bridgesOver({ send }),
      getSelf: () => ({ collaboratorId: me }),
      openNoggin: async () => noggin,
      getPerson: async () => ({ id: 'person:email/me@example.com', name: 'Me' }),
      archiveChat: async () => ({ archived: true }),
    });
    const post = (input, ctx = { waitAs: 'conv-1' }) => notify.handler(
      { itemKey: noggin.items[0].key, summary: 'Setup', wait: true, ...input }, noggin, me, undefined, undefined, { notifications: store, ...ctx },
    );
    const ask = async (input, invocation) => {
      const wait = await waiter.prepare(invocation);
      const { notification } = await post(input);
      return { id: notification.id, result: wait(notification.id) };
    };
    return { noggin, store, held, waiter, actions, send, post, ask };
  }

  it('returns the answers, a typed message, and which button was clicked, without sending the chat anything', async () => {
    const { noggin, actions, send, ask } = await chat();
    const form = await ask({ fields: [{ name: 'color', type: 'text' }, { name: 'sizes', type: 'text' }] });
    await actions.act({ id: form.id, action: 'reply', answer: { values: { color: 'red', sizes: ['S', 'M'] }, text: 'Thanks' } });
    expect(await form.result).toBe('User responded: color=red, sizes=S, M\n\nThe user added: Thanks');

    const done = await ask({ choices: [{ action: 'close_item' }] });
    await actions.act({ id: done.id, action: 'close_item' });
    expect(await done.result).toBe('The user clicked "Done" instead of answering. That\'s done: the item is closed.');
    expect(noggin.items[0]).toMatchObject({ status: 'done', lastChangedBy: 'person:email/me@example.com' });

    const dismissed = await ask({});
    await actions.act({ id: dismissed.id, action: 'dismiss' });
    expect(await dismissed.result).toBe('User cancelled the request.');
    expect(send).not.toHaveBeenCalled();
  });

  it('returns when the user types in the chat, and an answer after that is a message', async () => {
    const { store, held, waiter, actions, send, ask } = await chat();
    held.items = [{ id: 'q-0', kind: 'message' }];
    const { id, result } = await ask({ fields: [{ name: 'color', type: 'text' }, { name: 'size', type: 'text' }] });
    const helper = await ask({}, { agentId: 'helper' });
    let isBack = false;
    void result.then(() => { isBack = true; });
    // One that was there before, and a slash command, aren't about this.
    held.items = [{ id: 'c-1', kind: 'command' }];
    waiter.messagesChanged();
    await new Promise((r) => { setTimeout(r, 20); });
    expect(isBack).toBe(false);

    held.steeringMessages = ['Never mind'];
    waiter.messagesChanged();
    expect(await result).toMatch(/^The user sent a message in the chat instead of answering/);
    expect(store.get(helper.id).wait).toBe('conv-1');

    await actions.act({ id, action: 'reply', answer: { values: { color: 'red', size: 'S' } } });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ prompt: expect.stringMatching(/"Setup".*:\n\ncolor: red\nsize: S$/s) }));
    expect(store.list().filter((n) => n.kind !== 'running').map((n) => n.id)).toEqual([helper.id]);
  });

  it('counts a reply as sent when nothing can be saved after that', async () => {
    const { store, actions, send, post } = await chat();
    const { notification } = await post({ wait: false, fields: [{ name: 'color', type: 'text' }] });
    send.mockImplementation(async () => { vi.spyOn(store, 'mutate').mockRejectedValue(new Error('database is locked')); });
    expect(await actions.act({ id: notification.id, action: 'reply', replyText: 'red' })).toMatchObject({ ok: true });
    expect(send).toHaveBeenCalledOnce();
  });

  it('says so where the host can\'t wait', async () => {
    const { store, post } = await chat();
    const data = await post({}, {});
    expect(notify.format(data)).toContain('This host can\'t wait for the answer');
    expect(store.list()[0]).not.toHaveProperty('wait');
  });
});

describe('joinWithAskUser', () => {
  const askUser = { name: 'ask_user' };

  it('joins without the replacement when another extension already has it', async () => {
    const join = vi.fn(async (extra) => {
      if (extra.length) throw new Error('External tool name clash: ask_user already registered by another connection');
      return 'session';
    });
    const log = vi.fn();
    expect(await joinWithAskUser(join, askUser, log)).toBe('session');
    expect(join.mock.calls).toEqual([[[askUser]], [[]]]);
    expect(log).toHaveBeenCalledOnce();
  });

  it('doesn\'t retry other failures', async () => {
    const join = vi.fn(async () => { throw new Error('connection closed'); });
    await expect(joinWithAskUser(join, askUser, () => {})).rejects.toThrow('connection closed');
    expect(join).toHaveBeenCalledOnce();
  });
});
