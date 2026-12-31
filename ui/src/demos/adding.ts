// Demos of adding items yourself.

import { demo, WATCH_MS } from './demo.js';
import { YOU, needChatsOnItems, putOn } from './helpers/chats.js';
import { foldedItem, itemInView, needTyping } from './helpers/items.js';
import { Person } from './helpers/person.js';
import { onSample, type Sample } from './helpers/sample';
import { showState } from './helpers/states.js';

const group = 'Adding items';
/** Before typing into something that has just come up. */
const SEE_IT_ARRIVE_MS = 800;

const fromMenu = (id: string, label: string, description: string, command: string, title: string) => demo({
  id,
  label,
  description,
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => {
    const item = await itemInView(stage, noggin);
    if (command !== 'Add inside') needTyping(stage, item);
    return { item };
  }),
  async play(stage, { item }) {
    const you = new Person(stage);
    await you.choose(item, command);
    await stage.wait(SEE_IT_ARRIVE_MS);
    await you.type(title);
    await you.press('Enter');
    await stage.wait(WATCH_MS);
  },
});

const addAbove = fromMenu('add-above', 'Add an item above another', "Use an item's menu to add a new item right before it.", 'Add above', 'Pick a date');
const addBelow = fromMenu('add-below', 'Add an item below another', "Use an item's menu to add a new item right after it.", 'Add below', 'Book the photographer');
const addInside = fromMenu('add-inside', 'Add an item inside another', "Use an item's menu to add a new item under it.", 'Add inside', 'Draw a first version');

const addInsideKeys = demo({
  id: 'add-inside-keys',
  label: 'Add an item inside another with the keyboard',
  description: 'Press Ctrl+Enter on an item to add a new item under it.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => {
    const item = await itemInView(stage, noggin);
    needTyping(stage, item);
    return { item };
  }),
  async play(stage, { item }) {
    const you = new Person(stage);
    await you.select(item);
    await you.press('Enter', { ctrlKey: true });
    await stage.wait(SEE_IT_ARRIVE_MS);
    await you.type('Ask two people to try it');
    await you.press('Enter');
    await stage.wait(WATCH_MS);
  },
});

const addLast = demo({
  id: 'add-last',
  label: 'Add an item last',
  description: 'Press Ctrl+End on an item to add a new item after all the ones next to it.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => {
    const item = await itemInView(stage, noggin);
    needTyping(stage, item);
    await itemInView(stage, noggin, { after: item });
    return { item };
  }),
  async play(stage, { item }) {
    const you = new Person(stage);
    await you.select(item);
    await you.press('End', { ctrlKey: true });
    await stage.wait(SEE_IT_ARRIVE_MS);
    await you.type('Clean up afterwards');
    await you.press('Enter');
    await stage.wait(WATCH_MS);
  },
});

const cancelAdd = demo({
  id: 'cancel-add',
  label: 'Change your mind about a new item',
  description: 'Start adding an item, then press Escape. The blank item goes away.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => {
    needChatsOnItems(stage);
    const before = await itemInView(stage, noggin);
    needTyping(stage, before);
    await putOn(stage, noggin, before, YOU);
    return { item: await itemInView(stage, noggin, { besides: before }) };
  }),
  async play(stage, { item }) {
    const you = new Person(stage);
    await you.choose(item, 'Add below');
    await stage.wait(SEE_IT_ARRIVE_MS);
    await you.press('Escape');
    await stage.wait(WATCH_MS);
  },
});

const justAdd = ({ settings }: Sample) => settings.override('quickAdd.action', 'add');

const quickAdd = demo({
  id: 'quick-add',
  label: 'Quick add an item',
  description: 'Type in quick add. The words become an item.',
  group,
  setup: (stage) => onSample(stage, async (sample) => justAdd(sample)),
  async play(stage) {
    await new Person(stage).quickAdd('Order the stickers');
    await stage.wait(WATCH_MS);
  },
});

const quickAddNextTo = (id: string, label: string, description: string, as: 'Add as child' | 'Add as peer', title: string) => demo({
  id,
  label,
  description,
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => ({ item: await itemInView(stage, noggin) })),
  async play(stage, { item }) {
    const you = new Person(stage);
    await you.select(item);
    await you.quickAdd(title, { as });
    await stage.wait(WATCH_MS);
  },
});

const quickAddChild = quickAddNextTo('quick-add-child', 'Quick add inside the selected item', 'Select an item, type in quick add, and add it as a child.', 'Add as child', 'Find the old notes');
const quickAddPeer = quickAddNextTo('quick-add-peer', 'Quick add after the selected item', 'Select an item, type in quick add, and add it as a peer.', 'Add as peer', 'Check with the store');

const quickAddHidden = demo({
  id: 'quick-add-hidden',
  label: "Quick add an item you've hidden",
  description: 'Drafts are hidden, and you add one. The words go to the button that shows drafts.',
  group,
  setup: (stage) => onSample(stage, async (sample) => {
    justAdd(sample);
    await showState(stage, sample, 'draft', false);
  }),
  async play(stage) {
    await new Person(stage).quickAdd('A song for the video?', { state: 'Draft' });
    await stage.wait(WATCH_MS);
  },
});

const quickAddFolded = demo({
  id: 'quick-add-folded',
  label: 'Quick add into a folded item',
  description: "An item's own items are folded away, and you add one more. The words go into it.",
  group,
  setup: (stage) => onSample(stage, async () => ({ item: await foldedItem(stage) })),
  async play(stage, { item }) {
    const you = new Person(stage);
    await you.select(item);
    await you.quickAdd('Send the invitations', { as: 'Add as child' });
    await stage.wait(WATCH_MS);
  },
});

const pasteLink = demo({
  id: 'paste-link',
  label: 'Paste a link to an item',
  description: 'Copy a reference to an item, then paste a link to it below another.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin }) => {
    const original = await itemInView(stage, noggin);
    return { original, item: await itemInView(stage, noggin, { besides: original }) };
  }),
  async play(stage, { original, item }) {
    const you = new Person(stage);
    await you.choose(original, 'Copy reference');
    await you.choose(item, 'Paste link below');
    await stage.wait(WATCH_MS);
  },
});

export const ADDING = [
  addAbove, addBelow, addLast, addInside, addInsideKeys, cancelAdd,
  quickAdd, quickAddChild, quickAddPeer, quickAddHidden, quickAddFolded, pasteLink,
];
