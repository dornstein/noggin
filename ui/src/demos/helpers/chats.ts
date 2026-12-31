// Chats for demos to use. What one does is a real change under its name.

import type { Collaborator, Noggin } from '@noggin/engine';
import type { Stage } from '../framework.js';
import type { Sample } from './sample';
import { find, rowOf, scrollTo } from './screen.js';

/** A chat on the sample noggin whose last change was so long ago that it only shows on its item while it's working. */
export const QUIET_CHAT = 'agent:copilot/demo-photos';

const NAMES = ['Photo shoot', 'Launch party', 'Store pages', 'Press list', 'Gift wrapping'];

const isChat = ({ id, archived }: Collaborator) => id.startsWith('agent:') && !archived;

/** A chat the noggin doesn't know yet. */
export const strangerTo = (noggin: Noggin): { id: string; name: string } => ({
  id: `agent:copilot/demo-${crypto.randomUUID()}`,
  name: NAMES[noggin.collaborators.length % NAMES.length]!,
});

/** Ends the demo here in a view where nobody is on any item. */
export function needChatsOnItems(stage: Stage<unknown>): void {
  if (document.querySelector('.noggin-pulse-burst')) stage.cannotPlay("This view doesn't show who's on each item. Try Natural.");
}

/** Whether it's on the item's row, or on the heading of the changes it's listed under. */
const isOn = (id: string, itemKey: string): boolean => {
  const row = rowOf(itemKey);
  return !!row?.querySelector(`[data-attention-by="${CSS.escape(id)}"]`)
    || !!row?.closest('.noggin-pulse-burst')?.querySelector(`[data-changes-by="${CSS.escape(id)}"]`);
};

/** Puts someone on an item in view, if that's not where they are. */
export async function putOn(stage: Stage<unknown>, noggin: Noggin, itemKey: string, { id, name }: Pick<Collaborator, 'id' | 'name'>): Promise<void> {
  if (isOn(id, itemKey)) return;
  await noggin.note({ key: itemKey, text: 'Looking at this', by: id, ...(name ? { byName: name } : {}) });
  await find(stage, () => isOn(id, itemKey), `${name ?? 'you'} on the item`);
}

export const YOU = { id: 'user' };

/** A chat that's on this item, which one joins if there's none. */
export async function chatOn(stage: Stage<unknown>, noggin: Noggin, itemKey: string): Promise<Pick<Collaborator, 'id' | 'name'>> {
  const chats = noggin.collaborators.filter((chat) => isChat(chat) && chat.id !== QUIET_CHAT);
  const chat = chats.find(({ id }) => isOn(id, itemKey))
    ?? chats.find(({ id }) => document.querySelector(`.noggin-tree-body [data-attention-by="${CSS.escape(id)}"]`) === null)
    ?? chats[0]
    ?? strangerTo(noggin);
  await putOn(stage, noggin, itemKey, chat);
  return chat;
}

/** A chat that's working, but hasn't touched anything here yet. */
export async function newChat({ noggin, live }: Sample): Promise<Pick<Collaborator, 'id' | 'name'>> {
  const touched = new Set(noggin.items.flatMap((entry) => ('linkTo' in entry ? [] : [entry.lastChangedBy, ...entry.history.map(({ by }) => by)])));
  let chat: Pick<Collaborator, 'id' | 'name'> | undefined = noggin.collaborators.find((each) => isChat(each) && !touched.has(each.id));
  if (!chat) {
    chat = strangerTo(noggin);
    // A noggin gets to know a chat when it changes something. This leaves nothing else behind.
    const { addedKeys: [blank] } = await noggin.add({ title: '', by: chat.id, byName: chat.name });
    await noggin.delete({ key: blank!, by: 'user' });
  }
  live.set(new Map([[chat.id, { busy: true }]]));
  return chat;
}

/** The chat that did something long ago and is still working on it, and its item. */
export async function lastingChat(stage: Stage<unknown>, { noggin, live }: Sample): Promise<{ id: string; item: string }> {
  live.set(new Map([[QUIET_CHAT, { busy: true }]]));
  const item = await scrollTo(stage, () => {
    const key = noggin.items.find((entry) => 'lastChangedBy' in entry && entry.lastChangedBy === QUIET_CHAT)?.key;
    return key && isOn(QUIET_CHAT, key) ? key : null;
  });
  return { id: QUIET_CHAT, item: item ?? stage.cannotPlay('The chat this needs is gone. Start over to bring it back.') };
}

/** The chat asks something, on an item or about the whole noggin. Returns the card's id. */
export async function ask(
  stage: Stage<unknown>,
  { cards, uri }: Sample,
  chat: Pick<Collaborator, 'id' | 'name'>,
  itemKey: string | undefined,
  question: string,
  answers: readonly string[],
): Promise<string> {
  const id = cards.add({
    nogginUri: uri,
    ...(itemKey ? { itemKey } : {}),
    collaboratorId: chat.id,
    ...(chat.name ? { collaboratorName: chat.name } : {}),
    summary: question,
    choices: answers.map((label) => ({ id: label, label, action: 'reply' })),
  });
  await stage.wait(2200);
  return id;
}
