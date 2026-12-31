// Demos of chats coming, going, and moving around.

import { demo, WATCH_MS } from './demo.js';
import { chatOn, lastingChat, needChatsOnItems, newChat, putOn } from './helpers/chats.js';
import { itemInView } from './helpers/items.js';
import { Person } from './helpers/person.js';
import { onSample } from './helpers/sample';
import { find } from './helpers/screen.js';

const group = 'Chats';

const chatStarts = demo({
  id: 'chat-starts',
  label: 'A new chat starts an item',
  description: 'It goes from the people and chats to its first item.',
  group,
  setup: (stage) => onSample(stage, async (sample) => {
    needChatsOnItems(stage);
    const { noggin } = sample;
    return { noggin, chat: await newChat(sample), item: await itemInView(stage, noggin, { status: 'pending' }) };
  }),
  async play(stage, { noggin, chat, item }) {
    await noggin.edit({ key: item, status: 'in_progress', by: chat.id });
    await stage.wait(WATCH_MS);
  },
});

const chatMoves = demo({
  id: 'chat-moves',
  label: 'A chat goes to another item',
  description: 'It goes from the item it was on to the one it starts.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => {
    needChatsOnItems(stage);
    const from = await itemInView(stage, noggin);
    const chat = await chatOn(stage, noggin, from);
    return { noggin, chat, item: await itemInView(stage, noggin, { status: 'pending', besides: from }) };
  }),
  async play(stage, { noggin, chat, item }) {
    await noggin.edit({ key: item, status: 'in_progress', by: chat.id });
    await stage.wait(WATCH_MS);
  },
});

const chatAdds = demo({
  id: 'chat-adds',
  label: 'A chat adds an item',
  description: 'The new item comes from where the chat is.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => {
    const item = await itemInView(stage, noggin);
    return { noggin, item, chat: await chatOn(stage, noggin, item) };
  }),
  async play(stage, { noggin, item, chat }) {
    await noggin.add({ title: 'Try it with a long address', placement: { kind: 'after', anchor: item }, by: chat.id });
    await stage.wait(WATCH_MS);
  },
});

const newChatAdds = demo({
  id: 'new-chat-adds',
  label: 'A new chat adds an item',
  description: "It isn't on any item yet, so the new item comes from the people and chats.",
  group,
  setup: (stage) => onSample(stage, async (sample) => {
    const { noggin } = sample;
    return { noggin, chat: await newChat(sample), item: await itemInView(stage, noggin) };
  }),
  async play(stage, { noggin, item, chat }) {
    await noggin.add({ title: 'Look at last year', placement: { kind: 'after', anchor: item }, by: chat.id });
    await stage.wait(WATCH_MS);
  },
});

const chatDeletes = demo({
  id: 'chat-deletes',
  label: "A chat deletes the item it's on",
  description: 'The item goes away, and the chat goes back to the one it was on before.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => {
    needChatsOnItems(stage);
    const before = await itemInView(stage, noggin);
    const chat = await chatOn(stage, noggin, before);
    const item = await itemInView(stage, noggin, { besides: before, freesNothing: true });
    await putOn(stage, noggin, item, chat);
    return { noggin, item, chat };
  }),
  async play(stage, { noggin, item, chat }) {
    await noggin.delete({ key: item, by: chat.id });
    await stage.wait(WATCH_MS);
  },
});

const chatGoesQuiet = demo({
  id: 'chat-goes-quiet',
  label: 'A chat goes quiet',
  description: 'It has done nothing for 10 minutes, so it goes from its item back to the people and chats.',
  group,
  setup: (stage) => onSample(stage, async (sample) => {
    needChatsOnItems(stage);
    return { live: sample.live, chat: await lastingChat(stage, sample) };
  }),
  async play(stage, { live, chat }) {
    live.set(new Map([[chat.id, { lastActivityAt: new Date(Date.now() - 10 * 60_000 + 600).toISOString() }]]));
    await stage.wait(600 + WATCH_MS);
  },
});

const chatArchived = demo({
  id: 'chat-archived',
  label: 'A chat is archived',
  description: 'It goes from its item back to the people and chats.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => {
    needChatsOnItems(stage);
    return { noggin, chat: await chatOn(stage, noggin, await itemInView(stage, noggin)) };
  }),
  async play(stage, { noggin, chat }) {
    await noggin.archiveCollaborator({ id: chat.id, archived: true });
    await stage.wait(WATCH_MS);
  },
});

const startNewChat = demo({
  id: 'start-new-chat',
  label: 'Start a new chat from an item',
  description: 'The new chat goes from the item to the people and chats.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => ({ noggin, item: await itemInView(stage, noggin) })),
  async play(stage, { noggin, item }) {
    const before = noggin.collaborators.length;
    await new Person(stage).choose(item, 'Start new session');
    await find(stage, () => noggin.collaborators.length > before, 'the new chat', 5000);
    await stage.wait(WATCH_MS);
  },
});

export const CHATS = [chatStarts, chatMoves, chatAdds, newChatAdds, chatDeletes, chatGoesQuiet, chatArchived, startNewChat];
