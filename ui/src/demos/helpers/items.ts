// Items for demos to use.

import { isLink, type Item, type Noggin } from '@noggin/engine';
import type { Stage } from '../framework.js';
import { QUIET_CHAT } from './chats.js';
import { rowOf, rowsInView, scrollTo } from './screen.js';

export interface ItemNeed {
  readonly status?: 'pending' | 'in_progress' | 'done';
  /** The key of an item it waits for, which stays in view. Without this, it waits for nothing. */
  readonly waitsFor?: string;
  /** The key of another item, which stays in view. */
  readonly besides?: string;
  /** The same, for one that's before it in the same place. */
  readonly after?: string;
  /** Nothing waits for it, so finishing or deleting it changes no other item. */
  readonly freesNothing?: boolean;
}

const TITLES = ['Compare prices', 'Check the old links', 'Ask for photos', 'Plan the rehearsal', 'Thank the testers'];

const NOT_ALL_HERE = 'Not everything this needs fits in this view. Try Natural, or a taller panel.';

/**
 * The key of an item in view with nothing under it, which is added if there's none.
 * The quiet chat's item is left alone: once it's changed, that chat is nowhere.
 */
export async function itemInView(stage: Stage<unknown>, noggin: Noggin, need: ItemNeed = {}): Promise<string> {
  const { status, waitsFor, after, freesNothing } = need;
  const other = waitsFor ?? after ?? need.besides;
  const simple = () => rowsInView()
    .map((row) => noggin.findByKey(row.dataset.itemKey!))
    .filter((entry): entry is Item => (
      !!entry && !isLink(entry) && entry.key !== other && entry.lastChangedBy !== QUIET_CHAT && !noggin.items.some(({ parentKey }) => parentKey === entry.key)
    ));
  const isDone = (key: string) => {
    const entry = noggin.findByKey(key);
    return !entry || isLink(entry) || entry.status === 'done';
  };
  const isLater = (item: Item, than: string) => {
    const keys = noggin.items.filter(({ parentKey }) => parentKey === item.parentKey).map(({ key }) => key);
    return keys.includes(than) && keys.indexOf(item.key) > keys.indexOf(than);
  };
  const isWanted = (item: Item) => (
    !item.paused && !item.archived
    && (status ? item.status === status : item.status !== 'done')
    && (waitsFor ? item.after?.includes(waitsFor) : !item.after?.some((key) => !isDone(key)))
    && (!after || isLater(item, after))
    && (!freesNothing || !noggin.items.some((entry) => !isLink(entry) && entry.status !== 'done' && entry.after?.includes(item.key)))
  );
  const inView = (isIt: (item: Item) => unknown) => (
    other && !rowOf(other) ? undefined : simple().find(isIt)?.key
  );

  const beside = other ?? simple()[0]?.key;
  const found = await scrollTo(stage, () => inView(isWanted));
  if (found) return found;

  const { addedKeys: [added] } = await noggin.add({
    title: TITLES[noggin.items.length % TITLES.length]!,
    ...(status ? { status } : {}),
    ...(beside ? { placement: { kind: 'after', anchor: beside } } : {}),
    ...(waitsFor ? { prerequisites: [waitsFor] } : {}),
    by: 'user',
  });
  return await scrollTo(stage, () => inView(({ key }) => key === added)) ?? stage.cannotPlay(NOT_ALL_HERE);
}

const inTree = (itemKey: string) => rowOf(itemKey)?.closest<HTMLElement>('[role="treeitem"]');

/** Ends the demo here in a view where items aren't typed right in the tree. */
export function needTyping(stage: Stage<unknown>, itemKey: string, what = 'add an item with the keyboard'): void {
  if (!inTree(itemKey)) stage.cannotPlay(`You can't ${what} in this view. Try Natural.`);
}

/** Ends the demo here in a view that has its own order. */
export function needOrder(stage: Stage<unknown>, itemKey: string): void {
  if (!inTree(itemKey)) stage.cannotPlay("This view doesn't keep items in your order. Try Natural.");
}

/** The key of an item in view whose items are folded away, which is folded if it isn't. */
export async function foldedItem(stage: Stage<unknown>): Promise<string> {
  const rows = () => rowsInView().filter((row) => row.closest('[role="treeitem"][aria-expanded]') && row.closest('[role="treeitem"]')!.querySelector('.twisty'));
  const isFolded = (row: HTMLElement) => row.closest('[aria-expanded]')!.ariaExpanded === 'false';
  const row = await scrollTo(stage, () => rows().find(isFolded) ?? rows().at(-1));
  if (!row) return stage.cannotPlay("This view doesn't fold items away. Try Natural.");
  const key = row.dataset.itemKey!;
  if (!isFolded(row)) row.closest('[role="treeitem"]')!.querySelector<HTMLElement>('.twisty')!.click();
  return await scrollTo(stage, () => rows().find((each) => each.dataset.itemKey === key && isFolded(each)))
    ? key
    : stage.cannotPlay(NOT_ALL_HERE);
}
