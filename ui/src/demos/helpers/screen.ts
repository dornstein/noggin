// Finding things on the screen.

import { baseRowId } from '../../internal/flowView.js';
import type { Stage } from '../framework.js';

/** Waits for something to be there. `what` is how to say it when it never is. */
export async function find<T>(stage: Stage<unknown>, look: () => T | null | undefined, what: string, ms = 1500): Promise<T> {
  for (const end = Date.now() + ms; ;) {
    const found = look();
    if (found) return found;
    if (Date.now() >= end) throw new Error(`Couldn't find ${what}.`);
    await stage.wait(16);
  }
}

const ROW_VISIBLE_PX = 14;

/** The rows of items that are in view, from the top. */
export function rowsInView(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('.noggin-tree-body')].flatMap((body) => {
    const { top, bottom } = body.getBoundingClientRect();
    return [...body.querySelectorAll<HTMLElement>('[data-item-key]')].filter((row) => {
      const box = row.getBoundingClientRect();
      return box.height > 0 && box.top >= top && box.top + ROW_VISIBLE_PX < bottom;
    });
  });
}

/** An item's own row, rather than a link to it. */
export const rowOf = (itemKey: string): HTMLElement | undefined =>
  rowsInView().find(({ dataset }) => (
    dataset.itemKey === itemKey && (dataset.rowId === undefined || baseRowId(dataset.rowId) === itemKey)
  ));

/** Waits for something to be in view, scrolling to look for it. Null when there's nowhere it is. */
export async function scrollTo<T>(stage: Stage<unknown>, look: () => T | null | undefined): Promise<T | null> {
  const lookFor = async (ms: number) => {
    for (const end = Date.now() + ms; Date.now() < end;) {
      const found = look();
      if (found) return found;
      await stage.wait(16);
    }
    return null;
  };
  const here = await lookFor(400);
  if (here) return here;
  let scroller = rowsInView()[0]?.parentElement;
  while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) {
    scroller = scroller.parentElement;
  }
  if (!scroller) return null;
  const was = scroller.scrollTop;
  for (let top = 0; top < scroller.scrollHeight - scroller.clientHeight * 2 / 3; top += scroller.clientHeight / 3) {
    scroller.scrollTop = top;
    const found = await lookFor(80);
    if (found) return found;
  }
  scroller.scrollTop = was;
  return null;
}
