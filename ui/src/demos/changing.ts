// Demos of what happens to items that are already there.

import { demo, WATCH_MS } from './demo.js';
import { YOU, chatOn, needChatsOnItems, putOn } from './helpers/chats.js';
import { itemInView, needOrder, needTyping, type ItemNeed } from './helpers/items.js';
import { Person } from './helpers/person.js';
import { onSample } from './helpers/sample';
import { showState, stateButton } from './helpers/states.js';
import type { DemoApp } from './app.js';
import type { Stage } from './framework.js';
import { itemFor } from '../treeOps';

const group = 'Changing items';

/** An item to change, with you on another one that's also in view. */
const youElsewhere = (stage: Stage<DemoApp>, need: ItemNeed) => onSample(stage, async ({ noggin }) => {
  needChatsOnItems(stage);
  const before = await itemInView(stage, noggin);
  await putOn(stage, noggin, before, YOU);
  return { item: await itemInView(stage, noggin, { ...need, besides: before }) };
});

const renameItem = demo({
  id: 'rename-item',
  label: 'Rename an item',
  description: 'You were on another item. Watch your icon when you rename this one.',
  group,
  async setup(stage) {
    const ready = await youElsewhere(stage, {});
    needTyping(stage, ready.item, 'rename an item');
    return ready;
  },
  async play(stage, { item }) {
    const you = new Person(stage);
    await you.choose(item, 'Rename');
    await you.type('A much better name');
    await you.press('Enter');
    await stage.wait(WATCH_MS);
  },
});

const chatRenamesItem = demo({
  id: 'chat-renames-item',
  label: 'A chat renames an item',
  description: 'Watch the new title replace the old one where it is.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => {
    const item = await itemInView(stage, noggin);
    return { noggin, item, chat: await chatOn(stage, noggin, item) };
  }),
  async play(stage, { noggin, item, chat }) {
    await noggin.edit({
      key: item, by: chat.id,
      title: itemFor(noggin, item)?.title === 'The new title' ? 'Another title' : 'The new title',
    });
    await stage.wait(WATCH_MS);
  },
});

const startItem = demo({
  id: 'start-item',
  label: 'Start an item',
  description: 'Mark an item In progress. Watch the icon beside it change.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => ({
    item: await itemInView(stage, noggin, { status: 'pending' }),
  })),
  async play(stage, { item }) {
    await new Person(stage).choose(item, 'In progress');
    await stage.wait(WATCH_MS);
  },
});

const moveItem = demo({
  id: 'move-item',
  label: 'Move an item',
  description: "Use an item's menu to make it the last one. It slides there.",
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => {
    const item = await itemInView(stage, noggin);
    needOrder(stage, item);
    await itemInView(stage, noggin, { after: item });
    return { item };
  }),
  async play(stage, { item }) {
    await new Person(stage).choose(item, 'Move to last');
    await stage.wait(WATCH_MS);
  },
});

const finishFrees = demo({
  id: 'finish-frees',
  label: 'Finish an item another is waiting for',
  description: 'A chat finishes an item, and the one waiting for it can start.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => {
    const item = await itemInView(stage, noggin, { status: 'in_progress' });
    await itemInView(stage, noggin, { waitsFor: item });
    return { noggin, item, chat: await chatOn(stage, noggin, item) };
  }),
  async play(stage, { noggin, item, chat }) {
    await noggin.done({ key: item, force: true, by: chat.id });
    await stage.wait(WATCH_MS);
  },
});

const finishHidden = demo({
  id: 'finish-hidden',
  label: 'Finish an item while done items are hidden',
  description: 'It goes to the button that shows done items.',
  group,
  setup: (stage) => onSample(stage, async (sample) => {
    await showState(stage, sample, 'done', false);
    return { item: await itemInView(stage, sample.noggin, { freesNothing: true }) };
  }),
  async play(stage, { item }) {
    await new Person(stage).choose(item, 'Done');
    await stage.wait(WATCH_MS);
  },
});

const hideDone = demo({
  id: 'hide-done',
  label: 'Hide done items',
  description: 'They go to the button that shows them again.',
  group,
  setup: (stage) => onSample(stage, async (sample) => {
    await showState(stage, sample, 'done', true);
    await itemInView(stage, sample.noggin, { status: 'done' });
  }),
  async play(stage) {
    await new Person(stage).clickOn(() => stateButton('done'), 'the button for done items');
    await stage.wait(WATCH_MS);
  },
});

const showDone = demo({
  id: 'show-done',
  label: 'Show done items',
  description: 'They come out of the button you press.',
  group,
  setup: (stage) => onSample(stage, async (sample) => {
    await showState(stage, sample, 'done', true);
    await itemInView(stage, sample.noggin, { status: 'done' });
    await showState(stage, sample, 'done', false);
  }),
  async play(stage) {
    await new Person(stage).clickOn(() => stateButton('done'), 'the button for done items');
    await stage.wait(WATCH_MS);
  },
});

const deleteItem = demo({
  id: 'delete-item',
  label: 'Delete an item',
  description: 'You were on another item. Watch your icon, and the space the item leaves.',
  group,
  setup: (stage) => youElsewhere(stage, { freesNothing: true }),
  async play(stage, { item }) {
    await new Person(stage).choose(item, 'Delete');
    await stage.wait(WATCH_MS);
  },
});

export const CHANGING = [renameItem, chatRenamesItem, startItem, moveItem, finishFrees, finishHidden, hideDone, showDone, deleteItem];
