import { keyFromRowId } from '../../treeOps';
import { parseColor, resolveColor } from './page';
import type { Box, Color } from './math';

/** Something on the page, and where it was. */
export interface Placed {
  el: HTMLElement;
  box: Box;
}

export interface RowLook extends Placed {
  /** Empty for a heading outside Flow. No heading has a key. */
  id: string;
  /** The item it shows. */
  key: string;
  /** Its own key. A link's isn't the key of the item it shows. */
  entry: string;
  /** Set on a field the user types a new item into: the item it goes in or beside. It has no key. */
  addingFrom: string | null;
  /** Where its words start and end. */
  words: { x0: number; x1: number };
  titleBox: Box | null;
  icon: Box | null;
  /** A copy of its icon, for once the page shows another. */
  iconCopy: HTMLElement | null;
  /** The chats and people on it. */
  chips: ReadonlyMap<string, Placed>;
  /** What's inside it is listed under it. */
  isOpen: boolean;
}

/** Where everything was at one moment. */
export interface Look {
  /** The part of the list in sight. */
  body: Box;
  /** How far down the list is scrolled. */
  scrolled: number;
  /** The rows in sight, top to bottom. */
  rows: readonly RowLook[];
  /** The people and chats in the noggin's own list of them. */
  strip: ReadonlyMap<string, Placed>;
  cards: ReadonlyMap<string, Placed & { isInList: boolean }>;
}

/** How things were, had the list already been where it is now. */
export function lineUp(before: Look, after: Look): Look {
  const by = after.body.y0 - before.body.y0 - (after.scrolled - before.scrolled);
  if (Math.abs(by) < 0.5) return before;
  const shift = <T extends Placed>(placed: T): T => ({ ...placed, box: shiftBox(placed.box, by) });
  return {
    ...before,
    rows: before.rows.map((row) => ({
      ...shift(row),
      icon: row.icon && shiftBox(row.icon, by),
      chips: new Map([...row.chips].map(([id, chip]) => [id, shift(chip)])),
    })),
    cards: new Map([...before.cards].map(([id, card]) => [id, card.isInList ? shift(card) : card])),
  };
}

const shiftBox = (box: Box, by: number): Box => ({ ...box, y0: box.y0 + by, y1: box.y1 + by });

const FIELD = '.noggin-tree-body .noggin-phantom-child';
const ROWS = `.noggin-tree-body [data-item-key], .noggin-tree-body [data-flow-group], ${FIELD}`;
const HEADINGS = '[data-orient-role], .noggin-orient-group-header, .noggin-orient-scope-pill';
const addingFrom = (el: HTMLElement) => (el.matches(FIELD) ? el.dataset.addingFrom ?? null : null);
export const idOfRow = (el: HTMLElement) => (
  el.dataset.rowId ?? el.dataset.itemKey ?? el.dataset.flowGroup ?? `adding:${addingFrom(el) ?? ''}`
);
export const entryOfRow = (el: HTMLElement) => (el.dataset.rowId ? keyFromRowId(el.dataset.rowId) : el.dataset.itemKey ?? '');
/** What journeys about a row are called. */
export const aboutRow = (row: { id: string; entry: string }) => (row.entry ? `item:${row.entry}` : row.id);

/** Reads where things are, measured from the top left of `layer`. */
export class Page {
  private scroller: HTMLElement | null = null;

  constructor(readonly root: HTMLElement, readonly layer: HTMLElement) {}

  box(el: Element | null | undefined): Box | null {
    return el?.isConnected ? this.boxAt(el.getBoundingClientRect()) : null;
  }

  /** Somewhere in the window. */
  boxAt(r: DOMRect): Box | null {
    if (r.width <= 0 || r.height <= 0) return null;
    const o = this.layer.getBoundingClientRect();
    return { x0: r.left - o.left, x1: r.right - o.left, y0: r.top - o.top, y1: r.bottom - o.top };
  }

  /** A row's box, without the note and the cards under its title. */
  rowBox(el: HTMLElement | null): Box | null {
    const box = this.box(el);
    const line = box && this.box(el!.querySelector(':scope > .noggin-row-line'));
    return line ? { ...box, y0: Math.min(box.y0, line.y0), y1: line.y1 } : box;
  }

  body(): Box {
    return this.box(this.root.querySelector('.noggin-tree-body')) ?? { x0: 0, x1: 0, y0: 0, y1: 0 };
  }

  private scrolled(row: HTMLElement | undefined): number {
    if (!this.scroller?.isConnected) {
      this.scroller = null;
      for (let at = row?.parentElement; at && at !== this.root; at = at.parentElement) {
        if (at.scrollHeight <= at.clientHeight || !/auto|scroll/.test(getComputedStyle(at).overflowY)) continue;
        this.scroller = at;
        break;
      }
    }
    return this.scroller?.scrollTop ?? 0;
  }

  rowElements(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>(ROWS)];
  }

  /** The field the user types a new item into, whether or not it's in sight. */
  fieldId(): string | null {
    const el = this.root.querySelector<HTMLElement>(FIELD);
    return el && idOfRow(el);
  }

  /** The row of the item whose title the user is typing. */
  rowBeingNamed(): HTMLElement | null {
    return this.root.querySelector('.noggin-row-rename')?.closest<HTMLElement>(ROWS) ?? null;
  }

  /** What journeys about the row that has `el` in it are called. */
  aboutRowOf(el: Element): string | null {
    const row = el.closest<HTMLElement>(ROWS);
    return row && aboutRow({ id: idOfRow(row), entry: entryOfRow(row) });
  }

  rowWithId(id: string): HTMLElement | null {
    return this.rowElements().find((el) => idOfRow(el) === id) ?? null;
  }

  isInSight(box: Box | null, body = this.body()): box is Box {
    if (!box) return false;
    const middle = (box.y0 + box.y1) / 2;
    return middle > body.y0 && middle < body.y1;
  }

  chipOnRow(by: string): HTMLElement | null {
    return this.find('.noggin-tree-body [data-attention-by]', (el) => el.dataset.attentionBy === by);
  }

  /** The headings in sight of the groups of changes someone made. */
  changesHeadings(by: string): Placed[] {
    const body = this.body();
    return [...this.root.querySelectorAll<HTMLElement>('.noggin-tree-body [data-changes-by]')].flatMap((el) => {
      const box = el.dataset.changesBy === by ? this.box(el) : null;
      return this.isInSight(box, body) ? [{ el, box }] : [];
    });
  }

  /** Where someone is listed. With a card at the top, they're listed on that. */
  chipInStrip(by: string): HTMLElement | null {
    const all = [...this.root.querySelectorAll<HTMLElement>('.noggin-collaborators [data-collaborator-tab-id]')]
      .filter((el) => el.dataset.collaboratorTabId === by && this.box(el));
    return all.find((el) => !el.closest('.noggin-notif-card')) ?? all[0] ?? null;
  }

  stripOverflow(): HTMLElement | null {
    return this.find('.noggin-collaborators [data-collaborator-overflow]', (el) => this.box(el) !== null);
  }

  card(id: string): HTMLElement | null {
    return this.find('.noggin-notif-card[data-notification-id]', (el) => el.dataset.notificationId === id);
  }

  stateButton(state: string): HTMLElement | null {
    return this.find('button[data-state-filter]', (el) => el.dataset.stateFilter === state && this.box(el) !== null);
  }

  title(row: HTMLElement): HTMLElement | null {
    return row.querySelector('.noggin-item-title-anchor > .title, :scope > .title, .noggin-slice-title');
  }

  words(row: HTMLElement, box: Box): { x0: number; x1: number } {
    const title = row.querySelector('.noggin-item-title-anchor > .title')
      ?? row.querySelector('.title, .noggin-slice-title')
      ?? row.querySelector('.noggin-item-title-anchor');
    if (!title) return { x0: box.x0, x1: box.x1 };
    const range = document.createRange();
    range.selectNodeContents(title);
    const r = range.getBoundingClientRect?.();
    if (!r?.width) return { x0: box.x0, x1: box.x1 };
    const left = this.layer.getBoundingClientRect().left;
    return { x0: r.left - left, x1: Math.min(r.right - left, box.x1) };
  }

  icon(row: HTMLElement): HTMLElement | null {
    return row.querySelector<HTMLElement>('.noggin-state, .done-icon, .noggin-quick-add-state-btn');
  }

  private copyOfIcon(row: HTMLElement): HTMLElement | null {
    const icon = this.icon(row) ?? row.querySelector<HTMLElement>('.noggin-timeline-mark');
    if (!icon) return null;
    const copy = icon.cloneNode(true) as HTMLElement;
    copy.style.color = getComputedStyle(icon).color;
    copy.style.clipPath = '';
    return copy;
  }

  look(): Look {
    const body = this.body();
    const rows: RowLook[] = [];
    const elements = this.rowElements();
    for (const el of elements) {
      const box = this.rowBox(el);
      if (!this.isInSight(box, body)) continue;
      const chips = new Map<string, Placed>();
      for (const chip of el.querySelectorAll<HTMLElement>('[data-attention-by]')) {
        const chipBox = this.box(chip);
        if (chipBox) chips.set(chip.dataset.attentionBy!, { el: chip, box: chipBox });
      }
      rows.push({
        el, box, chips, id: idOfRow(el), key: el.dataset.itemKey ?? '', entry: entryOfRow(el), addingFrom: addingFrom(el),
        words: this.words(el, box), titleBox: this.box(this.title(el)), icon: this.box(this.icon(el)), iconCopy: this.copyOfIcon(el),
        isOpen: el.closest('[role="treeitem"]')?.getAttribute('aria-expanded') === 'true',
      });
    }
    // Someone on an item that's folded away is shown on the heading it's under.
    for (const chip of this.root.querySelectorAll<HTMLElement>('.noggin-tree-body [data-attention-by]')) {
      const el = !chip.closest('[data-item-key]') && chip.closest<HTMLElement>(HEADINGS);
      const box = el ? this.box(el) : null;
      const chipBox = this.box(chip);
      if (!el || !chipBox || !this.isInSight(box, body)) continue;
      const known = rows.find((row) => row.el === el);
      const chips = new Map([...(known?.chips ?? []), [chip.dataset.attentionBy!, { el: chip, box: chipBox }]]);
      if (known) known.chips = chips;
      else rows.push({ el, box, chips, id: '', key: '', entry: '', addingFrom: null, words: box, titleBox: null, icon: null, iconCopy: null, isOpen: false });
    }
    rows.sort((a, b) => a.box.y0 - b.box.y0);
    const strip = new Map<string, Placed>();
    for (const el of this.root.querySelectorAll<HTMLElement>('.noggin-collaborators [data-collaborator-tab-id]')) {
      const by = el.dataset.collaboratorTabId!;
      const box = this.box(el);
      if (box && (!strip.has(by) || !el.closest('.noggin-notif-card'))) strip.set(by, { el, box });
    }
    const cards = new Map<string, Placed & { isInList: boolean }>();
    for (const el of this.root.querySelectorAll<HTMLElement>('.noggin-notif-card[data-notification-id]')) {
      const box = this.box(el);
      if (box) cards.set(el.dataset.notificationId!, { el, box, isInList: el.closest('.noggin-tree-body') !== null });
    }
    return { body, scrolled: this.scrolled(elements[0]), rows, strip, cards };
  }

  /** The color someone's chips have here. */
  chipColor(chip: HTMLElement | null | undefined): Color | null {
    return chip ? resolveColor(this.layer, chip.style.getPropertyValue('--noggin-chip-color').trim()) : null;
  }

  /** The color an item's state has here. */
  stateColor(row: HTMLElement | null | undefined): Color | null {
    const icon = row?.isConnected ? this.icon(row) : null;
    return icon ? parseColor(getComputedStyle(icon).color) : null;
  }

  private find(selector: string, is: (el: HTMLElement) => boolean): HTMLElement | null {
    return [...this.root.querySelectorAll<HTMLElement>(selector)].find(is) ?? null;
  }
}
