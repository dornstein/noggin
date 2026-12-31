// Moving an item: which one moved, and how rows get to their new places.

import type { ChangeEvent } from '@noggin/engine';
import type { NogginNode } from '../../types';
import { baseRowId, flowRowOf, isFlowGroupRow } from '../flowView';
import { atPace } from '../pace';
import type { Box, Point } from './math';
import { leaveGhost } from './page';

export const SLIDE_MS = 420;
const EASING = 'cubic-bezier(0.25, 0.1, 0.2, 1)';

/** A row in sight: where it is, and where its own things start, past its indent. */
export interface Spot {
  id: string;
  x: number;
  y0: number;
  y1: number;
  isOpen: boolean;
}

/** What the list showed at one moment. */
export interface Listing {
  nodes: readonly NogginNode[];
  /** What the view lists, in the order it lists it. */
  listed: readonly NogginNode[];
  /** The rows in sight, top to bottom. */
  spots: readonly Spot[];
}

/** How far the rows of what moved go. */
export interface Moves {
  /** How far each one came, by its row's id. */
  came: ReadonlyMap<string, Point>;
  /** How far down each one that's no longer in sight went, by the id its row had. */
  went: ReadonlyMap<string, number>;
}

/** The keys of what was moved. Whatever only made room for it is reported as moved too, so this tells them apart. */
export function movedKeys(event: ChangeEvent): string[] {
  const moves = event.flatMap((change) => (change.kind === 'moved' ? [change] : []));
  const hasHistory = new Set(event.flatMap((change) => (
    change.kind === 'updated' && change.fields.includes('history') ? [change.key] : []
  )));
  const moved = moves.filter(({ key, from, to }) => from.parentKey !== to.parentKey || hasHistory.has(key));
  if (moved.length > 0 || event.some(({ kind }) => kind === 'added' || kind === 'removed')) return moved.map(({ key }) => key);
  // A link has no history. It went further than what it passed.
  const distance = ({ from, to }: (typeof moves)[number]) => Math.abs(from.position - to.position);
  return [...moves].sort((a, b) => distance(b) - distance(a)).slice(0, 1).map(({ key }) => key);
}

function readListing({ nodes, listed, spots }: Listing) {
  const outer = new Map<string, string>();
  const note = (list: readonly NogginNode[], parent?: string) => {
    for (const node of list) {
      if (parent) outer.set(node.id, parent);
      note(node.children, node.id);
    }
  };
  note(nodes);

  /** The row that's an item's own. In Flow, that's the one in the group for its state. */
  const own = new Map<string, string>();
  const order = new Map<string, number>();
  const rowAround = new Map<string, string>();
  const walk = (list: readonly NogginNode[], parent?: string) => {
    for (const node of list) {
      order.set(node.id, order.size);
      if (parent) rowAround.set(node.id, parent);
      if ((flowRowOf(node)?.role ?? 'member') === 'member') own.set(baseRowId(node.id), node.id);
      walk(node.children, node.id);
    }
  };
  walk(listed);

  const inSight = new Map(spots.map((spot) => [spot.id, spot]));
  /** Where something that isn't in sight is: in a row that is, or past the top or the bottom. */
  const whereIs = (id: string): Spot | 'above' | 'below' | null => {
    let shown: string | undefined = id;
    while (shown && !own.has(shown)) shown = outer.get(shown);
    if (!shown) return null;
    const row = own.get(shown)!;
    for (let at: string | undefined = row; at; at = rowAround.get(at)) {
      const spot = inSight.get(at);
      if (!spot) continue;
      // In an open one, it's only further down.
      if (!spot.isOpen || (at === row && shown !== id)) return spot;
      break;
    }
    const seen = spots.flatMap((spot) => order.get(spot.id) ?? []);
    if (seen.length === 0) return null;
    const i = order.get(row)!;
    return i < Math.min(...seen) ? 'above' : i > Math.max(...seen) ? 'below' : null;
  };
  return { own, order, inSight, whereIs };
}

/**
 * How the rows of the items with these keys got to where they are, with everything
 * inside them. In Flow, an item whose state changed went to another group.
 * The user has already carried `carried` there.
 */
export function movesBetween(
  was: Listing, is: Listing, body: Pick<Box, 'y0' | 'y1'>, keys: ReadonlySet<string>, carried: string | null,
): Moves | null {
  if (keys.size === 0 && !is.listed.some(isFlowGroupRow)) return null;
  const [old, now] = [readListing(was), readListing(is)];

  /** What went together. Each item in it has true when all its rows went, not only its own. */
  const blocks: { key: string; items: Map<string, boolean> }[] = [];
  const walk = (list: readonly NogginNode[], around: (typeof blocks)[number] | null, isInside: boolean) => {
    for (const node of list) {
      const [a, b] = [old.own.get(node.id), now.own.get(node.id)];
      const isMoved = isInside || keys.has(node.key);
      const isRegrouped = a !== undefined && b !== undefined && a !== b;
      let block = around;
      if (isRegrouped || (isMoved && !isInside)) {
        block = { key: node.key, items: new Map() };
        blocks.push(block);
      }
      // A group for what's set aside shows nothing inside its items.
      if (block && (isMoved || isRegrouped || (a === undefined) !== (b === undefined))) block.items.set(node.id, isMoved);
      walk(node.children, block, isMoved);
    }
  };
  walk(is.nodes, null, false);
  if (blocks.length === 0) return null;

  const distance = (spots: readonly Spot[], place: ReturnType<typeof now.whereIs>): number | null => {
    const [first, last] = [spots[0], spots.at(-1)];
    if (!first || !last || !place) return null;
    if (place === 'above') return body.y0 - last.y1;
    return (place === 'below' ? body.y1 : place.y0) - first.y0;
  };
  const came = new Map<string, Point>();
  const went = new Map<string, number>();
  for (const { key, items } of blocks) {
    const isIts = (row: string, { own }: typeof now) => {
      const item = baseRowId(row);
      return items.has(item) && (items.get(item) === true || own.get(item) === row);
    };
    /** The row on one side for a row on the other, when it's in sight. */
    const pairOf = (row: string, from: typeof now, to: typeof now) => {
      const item = baseRowId(row);
      const pair = from.own.get(item) === row ? to.own.get(item) : row;
      return pair === undefined ? undefined : to.inSight.get(pair);
    };
    for (const row of now.order.keys()) if (isIts(row, now)) came.set(row, [0, 0]);
    if (key === carried) continue;

    const are = is.spots.filter(({ id }) => isIts(id, now));
    const known = new Map(are.flatMap((spot): [string, Point][] => {
      const pair = pairOf(spot.id, now, old);
      return pair ? [[spot.id, [pair.x - spot.x, pair.y0 - spot.y0]]] : [];
    }));
    // One that wasn't in sight came along with the others, or from where it was.
    const [first] = known.values();
    let by: Point = first ?? [0, (are[0] && distance(are, old.whereIs(baseRowId(are[0].id)))) ?? 0];
    for (const { id } of are) {
      by = known.get(id) ?? by;
      came.set(id, by);
    }
    const gone = was.spots.filter(({ id }) => isIts(id, old) && !pairOf(id, old, now));
    const far = first ? -first[1] : gone[0] && distance(gone, now.whereIs(baseRowId(gone[0].id)));
    if (typeof far === 'number') for (const { id } of gone) went.set(id, far);
  }
  return { came, went };
}

/** Slides a row to its place from this far away. One that was moved passes over the others. */
export function slideRow(
  row: HTMLElement, [x, y]: Point, { delay = 0, isOver = false } = {},
): Animation | undefined {
  const look = isOver ? { zIndex: 31, backgroundColor: 'var(--noggin-canvas-bg)' } : {};
  return row.animate?.(
    [{ transform: `translate3d(${x}px, ${y}px, 0)`, ...look }, { transform: 'translate3d(0, 0, 0)', ...look }],
    { duration: SLIDE_MS, delay, fill: 'backwards', easing: EASING },
  );
}

/** Slides a copy of a row away from where it was, for one that's no longer in sight. */
export function slideAway(layer: HTMLElement, row: HTMLElement, box: Box, y: number): void {
  const copy = leaveGhost(layer, row, box);
  copy.style.backgroundColor = 'var(--noggin-canvas-bg)';
  copy.animate?.(
    [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.5 }, { transform: `translate3d(0, ${y}px, 0)`, opacity: 0 }],
    { duration: SLIDE_MS, fill: 'forwards', easing: EASING },
  );
  setTimeout(() => copy.remove(), atPace(SLIDE_MS));
}
