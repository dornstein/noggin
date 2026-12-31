// Demos of cards: what chats tell and ask you.

import type { DemoApp } from './app.js';
import { demo, WATCH_MS } from './demo.js';
import type { Stage } from './framework.js';
import { ask, chatOn, newChat } from './helpers/chats.js';
import { itemInView } from './helpers/items.js';
import { Person } from './helpers/person.js';
import { onSample } from './helpers/sample';

const group = 'Cards';
const QUESTION = 'Keep expired cards, or drop them?';
const ANSWERS = ['Keep them', 'Drop them'];

/** An item with a chat on it, and no cards. */
const chatOnItem = (stage: Stage<DemoApp>) => onSample(stage, async (sample) => {
  sample.cards.clear();
  const item = await itemInView(stage, sample.noggin);
  return { sample, item, chat: await chatOn(stage, sample.noggin, item) };
});

const skillOnItem = demo({
  id: 'skill-on-item',
  label: 'Run a skill on an item',
  description: 'The card that shows it running comes out of the item.',
  group,
  setup: (stage) => onSample(stage, async ({ noggin, cards }) => {
    cards.clear();
    return { item: await itemInView(stage, noggin) };
  }),
  async play(stage, { item }) {
    await new Person(stage).choose(item, 'Run skill status');
    await stage.wait(WATCH_MS);
  },
});

const skillOnNoggin = demo({
  id: 'skill-on-noggin',
  label: 'Run a skill on the whole noggin',
  description: 'The card that shows it running comes out of the skill you picked in the menu.',
  group,
  setup: (stage) => onSample(stage, async ({ cards }) => cards.clear()),
  async play(stage) {
    const you = new Person(stage);
    await you.clickOn(() => document.querySelector<HTMLElement>('button.noggin-skills-trigger'), "the noggin's skills");
    await you.pick('status');
    await stage.wait(WATCH_MS);
  },
});

const chatAsks = demo({
  id: 'chat-asks',
  label: 'A chat asks about an item',
  description: 'The card comes from where the chat is.',
  group,
  setup: chatOnItem,
  async play(stage, { sample, item, chat }) {
    await ask(stage, sample, chat, item, QUESTION, ANSWERS);
  },
});

const newChatAsks = demo({
  id: 'new-chat-asks',
  label: 'A new chat asks about an item',
  description: "It isn't on any item yet, so the card comes from the people and chats.",
  group,
  setup: (stage) => onSample(stage, async (sample) => {
    sample.cards.clear();
    return { sample, chat: await newChat(sample), item: await itemInView(stage, sample.noggin) };
  }),
  async play(stage, { sample, item, chat }) {
    await ask(stage, sample, chat, item, 'Should I start on this?', ['Yes', 'Not yet']);
  },
});

const asksWholeNoggin = demo({
  id: 'asks-whole-noggin',
  label: 'A chat asks about the whole noggin',
  description: 'The card comes from the people and chats.',
  group,
  setup: chatOnItem,
  async play(stage, { sample, chat }) {
    await ask(stage, sample, chat, undefined, 'Shall I tidy up what was finished last week?', ['Yes', 'Leave it']);
  },
});

const answerQuestion = demo({
  id: 'answer-question',
  label: "Answer a chat's question",
  description: 'A chat asks something about an item, and you answer it there.',
  group,
  setup: chatOnItem,
  async play(stage, { sample, item, chat }) {
    const question = await ask(stage, sample, chat, item, QUESTION, ANSWERS);
    await new Person(stage).answer(question, 'Drop them');
    await stage.wait(WATCH_MS);
  },
});

const dismissCard = demo({
  id: 'dismiss-card',
  label: 'Dismiss a card',
  description: 'The card goes back to the chat it came from.',
  group,
  setup: chatOnItem,
  async play(stage, { sample, item, chat }) {
    const question = await ask(stage, sample, chat, item, QUESTION, ANSWERS);
    await new Person(stage).dismiss(question);
    await stage.wait(WATCH_MS);
  },
});

const questionWithdrawn = demo({
  id: 'question-withdrawn',
  label: 'A chat takes back its question',
  description: 'The card goes back to the chat by itself.',
  group,
  setup: chatOnItem,
  async play(stage, { sample, item, chat }) {
    sample.cards.remove(await ask(stage, sample, chat, item, QUESTION, ANSWERS));
    await stage.wait(WATCH_MS);
  },
});

export const CARDS = [skillOnItem, skillOnNoggin, chatAsks, newChatAsks, asksWholeNoggin, answerQuestion, dismissCard, questionWithdrawn];
