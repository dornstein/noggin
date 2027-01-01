import type { ChangeEvent, Noggin } from '@noggin/engine';
import type { ItemActivity } from '../../activity';
import { itemFor, prerequisitesOf } from '../../treeOps';
import type { NogginNode } from '../../types';
import { parseHiddenStates, statesHiding } from '../collaboratorFilter';
import { flowRowOf } from '../flowView';
import { atPace } from '../pace';
import { stateLabelOf, stateOf, type ItemState } from '../StateGlyph';
import { takeChatLaunch, takeSkillLaunch } from './launches';
import { aboutRow, entryOfRow, idOfRow, lineUp, Page, type Look, type Placed, type RowLook } from './look';
import { clamp, type Box, type Color, type Point } from './math';
import { movedKeys, movesBetween, slideAway, slideRow, SLIDE_MS, type Moves } from './moves';
import { keepFinding, leaveField, leaveGhost, leaveWords, Masks, place, react } from './page';
import type { Arrive, Journey, Leave, Stage } from './stage';

/** What the list is showing. */
export interface Scene {
  noggin: Noggin;
  /** Tells whether a collaborator is the person at this screen. */
  isYou: (id: string | undefined) => boolean;
  /** Names the view and what it's narrowed to. Nothing moves when the user changes what they're looking at. */
  showing: string;
  /** The view shows who is on each item. */
  hasChips: boolean;
  nodes: readonly NogginNode[];
  /** What the view lists, in the order it lists it. */
  listed: () => readonly NogginNode[];
  activity: ItemActivity;
  hiddenStates: readonly string[];
  peeking: boolean;
  cards: readonly CardShown[];
}

/** A card a chat has on an item, or on the whole noggin. */
export interface CardShown {
  id: string;
  /** The same for whatever one chat has to show in one place. */
  cardKey: string;
  by: string;
  isRunning: boolean;
  /** The item the user started it from, or null when they started it on the whole noggin. */
  startedFrom?: string | null | undefined;
}

type Player = Pick<Stage, 'play' | 'release' | 'reveal'>;
type Source = NonNullable<Arrive['from']>;

/** Where an item is in the outline. */
interface Place {
  node: NogginNode;
  parent: Place | null;
}


/** The side of the list something out of sight is on. */
interface Edge {
  y: number;
  isBelow: boolean;
}

/** A chip in the list that shows who did something. One above a group of changes isn't on a row. */
interface Shown {
  chip: Placed;
  row: RowLook | null;
}

/** What the user typed, and where they typed it. */
interface Typed {
  input: HTMLElement;
  box: Box;
  text: string;
  font: string;
  at: number;
  /** A copy of the field. It stays while there's nothing else to show for what was typed. */
  field: { el: HTMLElement; box: Box; rowY: number; /** The row above it. */ below: string | undefined } | null;
  /** The item that was already there without a title, when it's not a new one. */
  key: string | undefined;
}

/** An item with no title yet, and the one the user added it from. */
interface Blank {
  key: string;
  from: string;
  row: RowLook | null;
}

const QUIET_MS = 800;
const PENDING_MS = 1500;
const RESTART_MS = 500;
const SETTLED_MS = 480;
const MOST_ITEMS = 6;
const MOST_POURED = 8;

const GREEN: Color = [0.35, 0.78, 0.4];
const PLAIN: Color = [0.62, 0.68, 0.76];

const middle = (b: Box): Point => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
/** Where a row's own things start, past its indent. */
const startOf = (row: RowLook) => row.icon?.x0 ?? row.words.x0;

function placesOf(nodes: readonly NogginNode[]): Map<string, Place> {
  const places = new Map<string, Place>();
  const walk = (list: readonly NogginNode[], parent: Place | null) => {
    for (const node of list) {
      if (node.linkTo) continue;
      const place = { node, parent };
      places.set(node.key, place);
      walk(node.children, place);
    }
  };
  walk(nodes, null);
  return places;
}

function hidingStates(place: Place, hidden: ReturnType<typeof parseHiddenStates>): Set<ItemState> {
  const lineage: NogginNode[] = [];
  for (let at: Place | null = place; at; at = at.parent) lineage.unshift(at.node);
  return statesHiding(lineage, hidden);
}

/** The item each person or chat is on. */
function targetsOf(activity: ItemActivity): Map<string, string> {
  const newest = new Map<string, { key: string; at: string }>();
  for (const [mapKey, row] of activity) {
    const at = row.at ?? '';
    const known = newest.get(row.by);
    if (!known || at > known.at) newest.set(row.by, { key: row.targetKey ?? mapKey, at });
  }
  return new Map([...newest].map(([by, { key }]) => [by, key]));
}

const sameCards = (a: Scene['cards'], b: Scene['cards']) => (
  a.length === b.length && a.every((card, i) => card.id === b[i]!.id)
);

/** True for one that wasn't there in any form. Work that's handed to its chat, or goes on after an answer, was. */
const isNewCard = (card: CardShown, was: Scene['cards']) => (
  !was.some((old) => old.id === card.id || (card.isRunning && old.cardKey === card.cardKey))
);

/**
 * Notices what just changed in the list, and shows where it came from or went.
 * The page already shows the change; this only covers it for a moment.
 */
export class Moments {
  private readonly page: Page;
  private scene: Scene | null = null;
  private shown: Scene | null = null;
  private before: Look | null = null;
  private quietUntil = 0;
  private queued = false;
  private settledTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly added = new Map<string, number>();
  private readonly removed = new Map<string, number>();
  private readonly moved = new Map<string, number>();
  private readonly renamed = new Map<string, number>();
  /** The item the user just dropped somewhere else. */
  private dropped: { key: string; at: number } | null = null;
  private readonly startedAt = new Map<string, number>();
  private slides: Animation[] = [];
  private typed: Typed | null = null;
  private field: string | null = null;
  /** The last item the user was naming, as it looked with the field in it. */
  private naming: { key: string; el: HTMLElement } | null = null;
  /** The item the user is adding another from. */
  private origin: { key: string; at: number } | null = null;

  constructor(
    root: HTMLElement,
    private readonly layer: HTMLElement,
    private readonly stage: Player,
    private readonly isStill: () => boolean,
  ) {
    this.page = new Page(root, layer);
  }

  /** The list is about to show this, or already does. */
  update(scene: Scene): void {
    this.scene = scene;
    this.queue();
  }

  /** The noggin changed, and the page doesn't show it yet. */
  changed(event: ChangeEvent): void {
    this.remember();
    const now = performance.now();
    for (const change of event) {
      if (change.kind === 'added') this.added.set(change.key, now);
      else if (change.kind === 'removed') {
        this.removed.set(change.key, now);
        this.renamed.delete(change.key);
      } else if (change.kind === 'updated' && change.fields.includes('title')) {
        const item = this.scene && itemFor(this.scene.noggin, change.key);
        if (item && !this.scene!.isYou(item.lastChangedBy)) this.renamed.set(change.key, now);
        else this.renamed.delete(change.key);
      }
    }
    for (const key of movedKeys(event)) this.moved.set(key, now);
  }

  /** The user is adding what they typed into `input`, or giving it to the blank item with this key. */
  addingTyped(input: HTMLInputElement | HTMLTextAreaElement, key?: string): void {
    const box = this.page.box(input);
    const text = input.value.trim();
    if (!box || !text) return;
    const style = getComputedStyle(input);
    const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const pen = document.createElement('canvas').getContext('2d');
    if (pen) pen.font = font;
    const x0 = box.x0 + (parseFloat(style.paddingLeft) || 0);
    const width = pen ? pen.measureText(text).width : box.x1 - x0;
    this.dropTyped();
    const shell = this.isStill() ? null : input.closest<HTMLElement>('.noggin-phantom-child, .noggin-row-rename');
    const shellBox = this.page.box(shell);
    const { rows } = this.page.look();
    const at = rows.findIndex(({ el }) => shell && el.contains(shell));
    const typed: Typed = {
      input, box: { ...box, x0, x1: Math.min(box.x1, x0 + Math.max(24, width)) }, text, font, at: performance.now(), key,
      field: shell && shellBox && {
        el: leaveField(this.layer, shell, shellBox, font), box: shellBox,
        rowY: rows[at]?.box.y0 ?? shellBox.y0, below: rows[at - 1]?.id,
      },
    };
    this.typed = typed;
    setTimeout(() => { if (this.typed === typed) this.dropTyped(); }, PENDING_MS);
  }

  private dropTyped(): void {
    this.typed?.field?.el.remove();
    this.typed = null;
  }

  /** The user can see what they type, even into a field that's still arriving. */
  readonly typing = (event: Event): void => {
    const about = event.target instanceof Element ? this.page.aboutRowOf(event.target) : null;
    if (about) this.stage.reveal(about);
  };

  /** The user is adding a blank item from this one. */
  addingFrom(key: string): void {
    this.origin = { key, at: performance.now() };
  }

  /** The user dropped the item with this key in another place. */
  dropping(key: string): void {
    this.dropped = { key, at: performance.now() };
  }

  /** Takes note of where everything is, while the page still shows how things were. */
  readonly remember = (): void => {
    this.before = this.page.look();
    const row = this.page.rowBeingNamed();
    if (row) this.naming = { key: row.dataset.itemKey ?? '', el: row.cloneNode(true) as HTMLElement };
  };

  /** The page may have changed. */
  readonly queue = (): void => {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.process();
    });
  };

  dispose(): void {
    clearTimeout(this.settledTimer);
    this.dropTyped();
    this.scene = null;
  }

  private rememberOnceSettled(): void {
    clearTimeout(this.settledTimer);
    this.settledTimer = setTimeout(this.remember, atPace(SETTLED_MS));
  }

  private process(): void {
    const { scene, shown } = this;
    if (!scene) return;
    this.shown = scene;
    const now = performance.now();
    for (const pending of [this.added, this.removed, this.moved, this.renamed]) {
      for (const [key, at] of pending) if (now - at > PENDING_MS) pending.delete(key);
    }
    if (this.typed && now - this.typed.at > PENDING_MS) this.dropTyped();
    if (this.origin && now - this.origin.at > PENDING_MS) this.origin = null;
    if (this.dropped && now - this.dropped.at > PENDING_MS) this.dropped = null;
    this.rememberOnceSettled();
    const [oldField, field] = [this.field, this.page.fieldId()];
    this.field = field;

    if (!shown || shown.noggin !== scene.noggin || shown.showing !== scene.showing) this.quietUntil = now + QUIET_MS;
    if (!shown || now < this.quietUntil || this.isStill()) {
      this.added.clear();
      this.removed.clear();
      this.moved.clear();
      this.renamed.clear();
      this.dropTyped();
      return;
    }
    const isSame = scene === shown || (scene.nodes === shown.nodes && scene.activity === shown.activity
      && scene.hiddenStates === shown.hiddenStates && sameCards(scene.cards, shown.cards));
    if (isSame && field === oldField && this.added.size === 0 && this.removed.size === 0) return;

    const before = this.before;
    const after = this.page.look();
    this.before = after;
    if (before) new Change(this.page, this.layer, this, shown, scene, lineUp(before, after), after).play(oldField, field);
  }

  // What a change needs from here.

  /** How a blank item looked while the user was naming it. For a moment before it goes, it has no field. */
  blankLook(key: string): HTMLElement | null {
    return this.naming?.key === key ? this.naming.el : null;
  }

  takeAdded(rows: readonly RowLook[]): RowLook[] {
    return rows.filter((row, i) => this.added.has(row.entry) && rows.findIndex((r) => r.entry === row.entry) === i)
      .filter((row) => this.added.delete(row.entry));
  }

  takeRemoved(rows: readonly RowLook[], isGone: (entry: string) => boolean): RowLook[] {
    const gone = rows.filter((row) => this.removed.has(row.entry) && isGone(row.entry));
    gone.forEach((row) => this.removed.delete(row.entry));
    return gone;
  }

  takeRename(key: string): boolean {
    return this.renamed.delete(key);
  }

  /** What was moved, and what the user carried somewhere. */
  takeMoved(): { keys: Set<string>; carried: string | null } {
    const keys = new Set(this.moved.keys());
    const carried = this.dropped?.key ?? null;
    this.moved.clear();
    this.dropped = null;
    return { keys, carried };
  }

  /** What the user just typed, once it's an item. */
  takeTyped(titleOf: (key: string) => string | undefined): { key: string; typed: Typed } | null {
    const { typed } = this;
    const key = typed && (typed.key ? [typed.key] : [...this.added.keys()]).find((k) => titleOf(k) === typed.text);
    if (!key) return null;
    this.typed = null;
    this.added.delete(key);
    return { key, typed };
  }

  /** The user typed something that isn't an item yet, and a copy of where they did is still there. */
  get isTypedWaiting(): boolean {
    return !!this.typed?.field;
  }

  /** The blank item the user just added, and the one they added it from. It stays pending until its row is in sight. */
  takeBlank(rows: readonly RowLook[], titleOf: (key: string) => string | undefined): Blank | null {
    const { origin } = this;
    const key = origin && [...this.added.keys()].find((k) => titleOf(k) === '');
    if (!key) return null;
    const row = rows.find((r) => r.key === key) ?? null;
    if (row) {
      this.origin = null;
      this.added.delete(key);
    }
    return { key, from: origin.key, row };
  }

  /**
   * Rows that have a new place move there from where they were. One that's below
   * something that's leaving waits for it to be gone.
   */
  slide(
    before: Look, isNew: (key: string) => boolean, leaving: readonly { y: number; goneAt: number }[],
    moved: Moves['came'] | undefined,
  ): void {
    this.slides.forEach((slide) => slide.cancel());
    this.slides = [];
    const old = new Map(before.rows.map((row) => [row.id, row.box.y0]));
    // Only in a tree does all of a row move with it.
    const rows = this.page.rowElements().filter((el) => el.closest('[role="treeitem"]'))
      .flatMap((el) => {
        const box = isNew(entryOfRow(el) || idOfRow(el)) ? null : this.page.rowBox(el);
        return box ? [{ el, y: box.y0 }] : [];
      })
      .sort((a, b) => a.y - b.y);
    const most = before.body.y1 - before.body.y0;
    const movedBy = (el: HTMLElement) => moved?.get(idOfRow(el));
    const shiftOf = ({ el, y }: (typeof rows)[number]) => {
      const was = old.get(idOfRow(el));
      return was === undefined ? undefined : was - y;
    };
    // One that wasn't in sight came along with the row above it.
    let by = (moved && rows.filter(({ el }) => !movedBy(el)).map(shiftOf).find((shift) => shift !== undefined)) ?? 0;
    const moves = rows.flatMap((row) => {
      const { el, y } = row;
      const treeItem = el.closest<HTMLElement>('[role="treeitem"]') ?? el;
      const own = movedBy(el);
      if (own) return Math.max(...own.map(Math.abs)) < 2 ? [] : [{ el: treeItem, by: own, delay: 0, isOver: true }];
      by = shiftOf(row) ?? by;
      if (Math.abs(by) < 2 || Math.abs(by) > most) return [];
      const delay = Math.max(0, ...leaving.filter((l) => l.y < y + by).map((l) => l.goneAt)) * 1000;
      return [{ el: treeItem, by: [0, by] as Point, delay, isOver: false }];
    });
    for (const { el, by: from, ...how } of moves) {
      const slide = slideRow(el, from, how);
      if (slide) this.slides.push(slide);
    }
  }

  /** Something that keeps changing just changes: nobody could follow it. */
  play(journey: Journey): void {
    const now = performance.now();
    const last = this.startedAt.get(journey.about);
    this.startedAt.set(journey.about, now);
    if (this.startedAt.size > 200) this.startedAt.clear();
    if (last !== undefined && now - last < atPace(RESTART_MS)) {
      this.stage.release(journey.about);
      journey.end();
    } else {
      this.stage.play(journey);
    }
  }
}

/** One change to the page, and everything that moves because of it. */
class Change {
  private readonly places: Map<string, Place>;
  private readonly wereAt: Map<string, Place>;
  private readonly right: number;
  private readonly leavers: { y: number; goneAt: number }[] = [];

  constructor(
    private readonly page: Page,
    private readonly layer: HTMLElement,
    private readonly moments: Moments,
    private readonly was: Scene,
    private readonly is: Scene,
    private readonly before: Look,
    private readonly after: Look,
  ) {
    this.places = placesOf(is.nodes);
    this.wereAt = was.nodes === is.nodes ? this.places : placesOf(was.nodes);
    this.right = layer.clientWidth || after.body.x1;
  }

  play(oldField: string | null, field: string | null): void {
    const isKnown = new Set(this.before.rows.map((row) => row.entry));
    const titleOf = (key: string) => this.places.get(key)?.node.title;
    const typed = this.moments.takeTyped(titleOf);
    const blank = this.moments.takeBlank(this.after.rows, titleOf);
    const isNew = this.moments.takeAdded(this.after.rows).filter((row) => !isKnown.has(row.entry));
    const links = isNew.filter((row) => row.entry !== row.key);
    const added = isNew.filter((row) => !links.includes(row) && !row.el.querySelector('input, textarea'));
    const newKeys = new Set(isNew.map((row) => row.entry));
    const replacing = typed && this.rowReplacing(typed.key, typed.typed);
    if (typed && !replacing) newKeys.add(typed.key);
    if (blank) newKeys.add(blank.key);
    const removed = this.moments.takeRemoved(
      this.before.rows, (entry) => !this.places.has(entry) && !this.after.rows.some((row) => row.entry === entry),
    );
    const isReflowed = newKeys.size > 0 || removed.length > 0 || replacing;
    this.chats(added, removed);
    if (replacing) this.replaceField(replacing, typed.typed.field!);
    else if (typed) this.itemTyped(typed.key, typed.typed);
    if (blank?.row) this.growsOutOf(blank.row, blank.from);
    if (field !== oldField) {
      this.fieldClosed(oldField, typed !== null);
      const opened = field ? this.after.rows.find((row) => row.id === field) : undefined;
      if (opened) {
        newKeys.add(opened.id);
        this.growsOutOf(opened, opened.addingFrom!);
      }
    }
    for (const row of links) this.growsOutOf(row, row.key);
    this.itemsAdded(added);
    this.itemsRemoved(removed);
    const hidden = this.statesHidden();
    for (const key of hidden) newKeys.add(key);
    const moved = this.was.nodes === this.is.nodes ? undefined : this.itemsMoved(hidden);
    this.statesChanged(newKeys, this.itemsFreed(), moved);
    this.titlesChanged();
    const isCarded = this.cards();
    if (isReflowed || isCarded || moved || newKeys.size > 0 || this.leavers.length > 0) {
      const rows = replacing ? [{ ...replacing, box: typed.typed.field!.box }, ...this.before.rows] : this.before.rows;
      this.moments.slide({ ...this.before, rows }, (key) => newKeys.has(key), this.leavers, moved);
    }
  }

  private titlesChanged(): void {
    if (this.places === this.wereAt) return;
    const names = new Map<string, string>();
    for (const [key, { node }] of this.places) {
      const old = this.wereAt.get(key)?.node;
      if (old && old.title !== node.title && this.moments.takeRename(key)) {
        names.set(key, old.title);
      }
    }

    if (!names.size) return;
    const before = new Map(this.before.rows.map((row) => [row.id, row.titleBox]));
    const rows = this.after.rows.flatMap((row) => {
      const oldBox = before.get(row.id);
      return names.has(row.key) && oldBox && row.titleBox && !row.el.dataset.pulseItem ? [{ row, oldBox }] : [];
    });
    for (const { row, oldBox } of rows.slice(0, MOST_ITEMS)) {
      const find = keepFinding(() => row.el.isConnected ? row.el : this.page.rowWithId(row.id));
      const title = () => {
        const el = find();
        return el && this.page.title(el);
      };
      const el = title();
      const at = this.page.box(el);
      if (!el || !at) continue;
      const previous = { ...at, x1: at.x0 + oldBox.x1 - oldBox.x0, y1: at.y0 + oldBox.y1 - oldBox.y0 };
      const masks = new Masks();
      const old = el.cloneNode(false) as HTMLElement;
      old.textContent = names.get(row.key) || '(untitled)';
      const style = getComputedStyle(el);
      for (const prop of ['font', 'line-height', 'color', 'white-space', 'overflow', 'text-overflow', 'text-decoration']) {
        old.style.setProperty(prop, style.getPropertyValue(prop));
      }
      const ghost = masks.keep(leaveGhost(this.layer, old, previous));
      let reaction: Animation | undefined;
      let started = false;
      this.moments.play({
        about: `title:${row.id}`, r: 5.8, color: this.colorOfRow(row),
        replace: {
          box: () => {
            const box = this.page.box(title());
            return this.page.isInSight(box) ? { ...box, x1: Math.max(box.x1, box.x0 + previous.x1 - previous.x0) } : null;
          },
          dur: 0.42,
          show: (x) => {
            const current = title();
            const box = this.page.box(current);
            if (!current || !box) return;
            const dx = box.x0 - at.x0;
            masks.clip(current, box, { L: box.x0, R: Math.max(x, box.x0) });
            masks.clip(ghost, previous, { L: Math.max(x - dx, previous.x0), R: previous.x1 });
            ghost.style.transform = `translate(${dx}px, ${box.y0 - at.y0}px)`;
            if (!started && Number.isFinite(x)) {
              started = true;
              reaction = react(current.closest<HTMLElement>('.noggin-row-line') ?? row.el, 'tint');
            }
          },
        },
        end: () => {
          reaction?.cancel();
          masks.clear();
        },
      });
    }
  }

  /** Rows below `box` keep their places until what was in it has left. */
  private hold(box: Box, delay: number, dur: number): void {
    this.leavers.push({ y: box.y0, goneAt: delay + dur * 0.9 });
  }

  /** Things moved to another place in the list, with everything inside them. Returns how far each of their rows came. */
  private itemsMoved(hidden: readonly string[]): Moves['came'] | undefined {
    const { was, is, before, after } = this;
    const { keys, carried } = this.moments.takeMoved();
    const listing = ({ nodes, listed }: Scene, { rows }: Look) => ({
      nodes,
      listed: listed(),
      spots: rows.filter((row) => row.el.closest('[role="treeitem"]'))
        .map((row) => ({ id: row.id, x: startOf(row), y0: row.box.y0, y1: row.box.y1, isOpen: row.isOpen })),
    });
    const moves = movesBetween(listing(was, before), listing(is, after), before.body, keys, carried);
    for (const row of moves ? before.rows : []) {
      const y = moves!.went.get(row.id);
      if (y !== undefined && !hidden.includes(row.entry)) slideAway(this.layer, row.el, row.box, y);
    }
    return moves?.came;
  }
  // ─── Chats going to, between, and from items ─────────────────────

  private chats(added: RowLook[], removed: RowLook[]): void {
    const was = targetsOf(this.was.activity);
    const is = targetsOf(this.is.activity);
    for (const by of new Set([...was.keys(), ...is.keys()])) {
      // The user is already where they do something, so nothing brings them there.
      if (this.is.isYou(by)) continue;
      const from = was.get(by);
      const to = is.get(by);
      const oldRow = this.before.rows.find((row) => row.chips.has(by));
      const wasDeleted = oldRow !== undefined && removed.includes(oldRow);
      if (from === to && !wasDeleted) continue;

      if (to && !from && takeChatLaunch(to)) {
        this.chatLaunched(by, to);
        continue;
      }
      if (!this.is.hasChips) continue;
      const newRow = to && from !== to ? this.after.rows.find((row) => row.chips.has(by)) : undefined;
      // It's shown on a folded parent of both.
      if (oldRow && newRow && (oldRow.el === newRow.el || (oldRow.id && oldRow.id === newRow.id))) continue;
      if (newRow) {
        this.chatArrives(by, newRow, from, oldRow, takeFrom(added, newRow), wasDeleted);
      } else if (oldRow) {
        this.chatGoes(by, oldRow, to && from !== to ? to : undefined, wasDeleted);
      } else if (to && !from) {
        this.chatStartsOutOfSight(by, to);
      }
      if (wasDeleted) takeFrom(removed, oldRow);
    }
  }

  private chatArrives(
    by: string, row: RowLook, from: string | undefined, oldRow: RowLook | undefined, isNew: boolean, wasDeleted: boolean,
  ): void {
    const masks = new Masks();
    const color = this.page.chipColor(row.chips.get(by)?.el) ?? PLAIN;
    const chip = keepFinding(() => this.page.chipOnRow(by));
    // A new item comes with the chat. Any other was there already, so only the chip arrives.
    const land = isNew ? this.landing(masks, row, chip, true) : this.landingChip(masks, row, chip);
    const to = (box: Box): Point => {
      const at = this.page.box(chip());
      return at ? middle(at) : [Math.min(row.words.x1 + 12, box.x1 - 12), middle(box)[1]];
    };
    if (oldRow) {
      this.moments.play({
        about: `chat:${by}`, color, r: 8.6,
        leave: wasDeleted ? this.leaving(masks, oldRow, by) : this.leavingChip(masks, oldRow, by),
        arrive: {
          ...land, to, start: 0, fly: 0.42,
          via: (a, b) => {
            // Next door, a wide bend would be most of the way.
            const bend = Math.min(48, 12 + Math.abs(b[1] - a[1]) * 0.6);
            return this.path(a, b, [a[0] + bend, -19], [b[0] + bend, -29]);
          },
        },
        end: masks.clear,
      });
      return;
    }
    const edge = from && this.edgeTowards(from);
    const source = edge ? this.outOfEdge(edge, () => row.box.x1) : this.outOfStrip(by, () => this.page.rowBox(row.el));
    if (!source) return;
    this.moments.play({
      about: `chat:${by}`, color, r: 8.6,
      arrive: {
        ...land, to, from: source, fly: 0.52,
        via: (a, b) => this.path(a, b, [a[0] + (b[0] - a[0]) * 0.02, 33], [b[0], -79]),
      },
      end: masks.clear,
    });
  }

  /** A chat leaves a row for one that's out of sight, or for good. */
  private chatGoes(by: string, oldRow: RowLook, to: string | undefined, wasDeleted: boolean): void {
    const masks = new Masks();
    const edge = to && this.edgeTowards(to);
    this.moments.play({
      about: `chat:${by}`, r: 8.6,
      color: this.page.chipColor(oldRow.chips.get(by)?.el) ?? PLAIN,
      leave: wasDeleted ? this.leaving(masks, oldRow, by) : this.leavingChip(masks, oldRow, by),
      ...(edge ? { arrive: this.intoEdge(edge) } : to ? {} : this.intoStrip(by)),
      end: masks.clear,
    });
  }

  private chatStartsOutOfSight(by: string, to: string): void {
    const edge = this.edgeTowards(to);
    const source = edge && this.outOfStrip(by, () => ({ x0: 0, x1: this.right, y0: edge.y, y1: edge.y }));
    if (!edge || !source) return;
    this.moments.play({
      about: `chat:${by}`, r: 7.1, color: this.page.chipColor(this.page.chipInStrip(by)) ?? PLAIN,
      arrive: { ...this.intoEdge(edge), from: source },
      end: () => {},
    });
  }

  /** A chat that was started from an item turns up. */
  private chatLaunched(by: string, itemKey: string): void {
    const row = this.after.rows.find((r) => r.key === itemKey);
    const chip = keepFinding(() => this.page.chipInStrip(by) ?? this.page.stripOverflow());
    if (!row || !chip()) return;
    const masks = new Masks();
    const isNew = !this.before.strip.has(by) && this.after.strip.has(by);
    this.moments.play({
      about: `chat:${by}`, r: 9.3, color: this.page.chipColor(this.page.chipInStrip(by)) ?? PLAIN,
      arrive: {
        from: () => {
          const box = this.page.rowBox(row.el) ?? row.box;
          return { at: [row.words.x0 + (row.words.x1 - row.words.x0) * 0.7, middle(box)[1]], source: box };
        },
        box: () => this.page.box(chip()),
        to: middle,
        via: (a, b) => this.path(a, b, [a[0] + 36, -64], [b[0] + 29, -71]),
        fly: 0.62, start: 0.14, hold: 0.06, clear: 0.34, splash: false,
        show: (v) => {
          const el = chip();
          if (el && isNew && masks.mark(el, 'data-effect-wait', v < 0.08) && v >= 0.08) react(el, 'spring');
        },
      },
      end: masks.clear,
    });
  }

  // ─── Items ───────────────────────────────────────────────────────

  private itemsAdded(rows: readonly RowLook[]): void {
    rows.forEach((row, i) => {
      const masks = new Masks();
      const item = itemFor(this.is.noggin, row.key);
      const by = item?.createdBy ?? item?.lastChangedBy;
      const land = this.landing(masks, row, () => null, true);
      const to = (box: Box): Point => [row.words.x0 + (row.words.x1 - row.words.x0) * 0.55, middle(box)[1]];
      const maker = by ? this.chipNear(by, row.box, this.before.rows) : null;
      const source = i < MOST_ITEMS && by
        ? (maker ? this.outOfChip(maker, row.box, (i - (rows.length - 1) / 2) * 5) : this.outOfStrip(by, () => this.page.rowBox(row.el)))
        : null;
      if (!source) {
        row.el.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
        return;
      }
      const isNear = maker?.row && maker.row.key === this.places.get(row.key)?.parent?.node.key;
      this.moments.play({
        about: `item:${row.key}`, r: 7.1, delay: i * 0.26,
        color: this.colorOf(by!, maker),
        arrive: {
          ...land, to, from: source, fly: maker ? 0.36 : 0.48,
          ...(isNear ? { side: 'near' as const } : {}),
          via: maker
            ? (a, b) => this.path(a, b, [a[0] + 24 + i * 4, 9], [b[0] + 44, -24])
            : (a, b) => this.path(a, b, [a[0] + (b[0] - a[0]) * 0.02, 33], [b[0], -79]),
        },
        end: masks.clear,
      });
    });
  }

  /** What the user typed becomes an item. When they can't see it, it shows where it went. */
  private itemTyped(key: string, { input, box: was, text, font, field }: Typed): void {
    const row = this.after.rows.find((r) => r.key === key);
    if (field) this.hold(field.box, 0, 0.3);
    const masks = new Masks();
    if (field) masks.keep(field.el);
    const inside = row ? null : this.intoWhatHides(masks, key);
    const edge = row || inside ? null : this.edgeTowards(key);
    if (!row && !inside && !edge) {
      masks.clear();
      return;
    }
    // The new row may have pushed the input down.
    const y0 = this.page.box(input)?.y0 ?? was.y0;
    const box = field?.box ?? { ...was, y0, y1: y0 + was.y1 - was.y0 };
    const words = field?.el ?? masks.keep(leaveWords(this.layer, text, font, box));
    const from = was.x0 + (was.x1 - was.x0) * 0.6;
    this.moments.play({
      about: `item:${key}`, r: 8.6, color: this.stateColorOf(this.places.get(key)),
      leave: { box: () => box, x: () => from, dur: 0.3, show: (span) => masks.clip(words, box, span) },
      arrive: row ? {
        ...this.landing(masks, row, () => null, true),
        to: (at) => [row.words.x0 + (row.words.x1 - row.words.x0) * 0.55, middle(at)[1]],
        via: (a, b) => this.path(a, b, [a[0] + 43, -71], [b[0] + 11, a[1] - b[1] > 140 ? 68 : -68], true),
        start: 0, fly: 0.46,
      } : inside ?? {
        ...this.intoEdge(edge!, clamp(from + 110, 20, this.right - 20)),
        via: (a, b) => (edge!.isBelow
          ? [[a[0] + 10, b[1] - 100], [b[0], b[1] - 90]]
          : this.path(a, b, [a[0] + 20, 60], [b[0], -60])),
      },
      end: masks.clear,
    });
  }

  /** The item, when it's right where the user typed it. */
  private rowReplacing(key: string, { field, box }: Typed): RowLook | null {
    const i = field ? this.after.rows.findIndex((r) => r.key === key) : -1;
    const row = this.after.rows[i];
    if (!row) return null;
    const isSameSpot = Math.abs(middle(row.box)[1] - middle(box)[1]) < box.y1 - box.y0;
    return isSameSpot || this.after.rows[i - 1]?.id === field!.below ? row : null;
  }

  /** The item replaces the field the user typed it into, which moves with it if the rows do. */
  private replaceField(row: RowLook, field: NonNullable<Typed['field']>): void {
    const masks = new Masks();
    masks.keep(field.el);
    const find = keepFinding(() => (row.el.isConnected ? row.el : this.page.rowWithId(row.id)));
    const { box } = field;
    const moved = () => {
      const at = this.page.rowBox(find());
      return at && { at, by: at.y0 - field.rowY };
    };
    this.moments.play({
      about: aboutRow(row), r: 7.1, color: this.stateColorOf(this.places.get(row.key)),
      replace: {
        box: () => {
          const to = moved();
          return to && this.page.isInSight(to.at) ? { ...box, y0: box.y0 + to.by, y1: box.y1 + to.by } : null;
        },
        dur: 0.42,
        show: (x) => {
          const el = find();
          const at = this.page.box(el);
          if (el && at) masks.clip(el, at, { L: at.x0, R: x < box.x1 ? Math.max(x, box.x0) : at.x1 });
          masks.clip(field.el, box, { L: Math.max(x, box.x0), R: box.x1 });
          field.el.style.transform = `translateY(${moved()?.by ?? 0}px)`;
        },
      },
      end: masks.clear,
    });
  }

  /** What was typed takes its place, once that's an item. With nothing typed, it goes the way a removed item does. */
  private fieldClosed(id: string | null, isTaken: boolean): void {
    const row = id && !isTaken ? this.before.rows.find((r) => r.id === id) : undefined;
    if (!row || !this.page.isInSight(row.box, this.after.body)) return;
    if (this.moments.isTypedWaiting) {
      this.leavers.push({ y: row.box.y0, goneAt: PENDING_MS / 1000 });
      return;
    }
    const masks = new Masks();
    this.moments.play({
      about: aboutRow(row), r: 7.9, color: this.colorOfRow(row),
      leave: this.leaving(masks, row, null),
      end: masks.clear,
    });
  }

  /** For a link, `from` is the item it shows. For something the user is about to type, it's the item they're adding it from. */
  private growsOutOf(row: RowLook, from: string): void {
    const source = this.outOfItem(from, row);
    if (!source) return;
    const masks = new Masks();
    this.moments.play({
      about: aboutRow(row), r: 7.1, color: this.colorOfRow(row), delay: this.untilReached(from),
      arrive: {
        ...this.landing(masks, row, () => null, true),
        from: source, side: 'near', fly: 0.36,
        to: (box) => [row.words.x0 + (row.words.x1 - row.words.x0) * 0.55, middle(box)[1]],
        via: (a, b) => this.path(a, b, [a[0] + 24, 9], [b[0] + 44, -24]),
      },
      end: masks.clear,
    });
  }

  /** The button that hides a new item's state, or the item it's folded into. */
  private intoWhatHides(masks: Masks, key: string): Arrive | null {
    const place = this.places.get(key);
    if (!place || this.page.rowElements().some((el) => el.dataset.itemKey === key)) return null;
    const [state] = this.is.peeking ? [] : hidingStates(place, parseHiddenStates(this.is.hiddenStates));
    if (state && this.page.stateButton(state)) return this.intoStateButton(state, 0);
    const holder = this.holding(place);
    if (!holder) return null;
    const land = this.landing(masks, holder, () => null, false);
    let isIn = false;
    return {
      ...land,
      to: (box) => [holder.icon ? middle(holder.icon)[0] : holder.words.x0, middle(box)[1]],
      via: (a, b) => this.path(a, b, [a[0] + 43, -71], [b[0] + 60, a[1] - b[1] > 140 ? 68 : -68], true),
      start: 0, fly: 0.46,
      show: (v, span) => {
        land.show?.(v, span);
        const icon = v >= 0 && !isIn ? this.page.icon(holder.el) : null;
        if (!icon) return;
        isIn = true;
        react(icon, 'swell');
      },
    };
  }

  /** The row in sight that a new item is folded into. */
  private holding(place: Place): RowLook | null {
    const { rows } = this.after;
    // Whoever added it is on it now, so the view shows them on what it's folded into.
    const by = itemFor(this.is.noggin, place.node.key)?.createdBy;
    const isOnIt = by && targetsOf(this.is.activity).get(by) === place.node.key;
    const marked = isOnIt ? rows.find((row) => row.chips.has(by)) : undefined;
    if (marked) return marked;
    for (let at = place.parent; at; at = at.parent) {
      const row = rows.find((r) => r.key === at!.node.key);
      // In an open one, it's only further down.
      if (row) return row.isOpen ? null : row;
    }
    return null;
  }

  private itemsRemoved(rows: readonly RowLook[]): void {
    rows.slice(0, MOST_ITEMS).forEach((row, i) => {
      const masks = new Masks();
      this.hold(row.box, i * 0.05, 0.34);
      this.moments.play({
        about: aboutRow(row), r: 7.9, delay: i * 0.05,
        color: this.stateColorOf(this.wereAt.get(row.key)),
        leave: this.leaving(masks, row, null),
        end: masks.clear,
      });
    });
  }

  /** Rows go into the button that hides their state, and come back out of it. Returns all of them. */
  private statesHidden(): string[] {
    const { was, is, places, wereAt } = this;
    if (was.peeking || is.peeking || (was.nodes === is.nodes && was.hiddenStates === is.hiddenStates)) return [];
    const [hidWas, hidIs] = [parseHiddenStates(was.hiddenStates), parseHiddenStates(is.hiddenStates)];
    const missingFrom = (rows: readonly RowLook[]) => (row: RowLook) => !rows.some((r) => r.key === row.key);

    const gone = this.before.rows.filter(missingFrom(this.after.rows)).flatMap((row) => {
      const [a, b] = [wereAt.get(row.key), places.get(row.key)];
      if (!a || !b || hidingStates(a, hidWas).size > 0) return [];
      const [state] = hidingStates(b, hidIs);
      return state ? [{ row, state }] : [];
    });
    gone.slice(0, MOST_POURED).forEach(({ row, state }, i) => {
      if (!this.page.stateButton(state)) return;
      const masks = new Masks();
      this.hold(row.box, i * 0.085, 0.3);
      const ghost = masks.keep(leaveGhost(this.layer, row.el, row.box));
      const box = { ...row.box, x0: row.icon?.x0 ?? row.box.x0, x1: Math.min(row.box.x1, row.words.x1 + 6) };
      this.moments.play({
        about: aboutRow(row), r: 7.9, delay: i * 0.085, color: this.stateColorOf(places.get(row.key)),
        leave: {
          box: () => box, x: (b) => b.x1 - 4, dur: 0.3,
          show: (span) => masks.clip(ghost, row.box, span),
        },
        arrive: this.intoStateButton(state, i),
        end: masks.clear,
      });
    });

    const back = this.after.rows.filter(missingFrom(this.before.rows)).flatMap((row) => {
      const [a, b] = [wereAt.get(row.key), places.get(row.key)];
      if (!a || !b || hidingStates(b, hidIs).size > 0) return [];
      const [state] = hidingStates(a, hidWas);
      return state ? [{ row, state }] : [];
    });
    back.slice(0, MOST_POURED).forEach(({ row, state }, i) => {
      const button = keepFinding(() => this.page.stateButton(state));
      if (!button()) return;
      const masks = new Masks();
      this.moments.play({
        about: aboutRow(row), r: 7.9, delay: i * 0.07, color: this.stateColorOf(places.get(row.key)),
        arrive: {
          ...this.landing(masks, row, () => null, true),
          from: () => {
            const box = this.page.box(button());
            return box && { at: middle(box), source: box };
          },
          to: (box) => [Math.min(row.words.x1, box.x1 - 8), middle(box)[1]],
          via: (a, b) => this.path(a, b, [a[0] - 79, -7 + i * 6], [b[0] + 93, -24], true),
          start: 0.04, fly: 0.44, hold: 0.06, clear: 0.34, splash: false,
        },
        end: masks.clear,
      });
    });
    return [...gone, ...back].map(({ row }) => row.entry);
  }

  /**
   * The icon for an item's new state replaces its old one. An item that was freed waits until
   * that reaches it, and one that goes to another group until it's there.
   */
  private statesChanged(
    newKeys: ReadonlySet<string>, freedAt: ReadonlyMap<string, number>, moved: Moves['came'] | undefined,
  ): void {
    const { places, wereAt } = this;
    if (places === wereAt) return;
    const replacing = this.after.rows.flatMap((row, i, rows) => {
      const [old, now] = [wereAt.get(row.key)?.node, places.get(row.key)?.node];
      if (!old || !now || newKeys.has(row.entry) || stateLabelOf(old) === stateLabelOf(now)) return [];
      // In Pulse an item has a row for each time it changed, the latest one first.
      if (row.el.dataset.pulseItem && rows.findIndex((r) => r.key === row.key) !== i) return [];
      const icon = keepFinding(() => {
        const el = row.el.isConnected ? row.el : this.page.rowWithId(row.id);
        return el && this.page.icon(el);
      });
      const [el, at] = [icon(), this.page.box(icon())];
      const had = (this.before.rows.find((r) => r.id === row.id) ?? this.before.rows.find((r) => r.key === row.key))?.iconCopy;
      if (!el || !at || el.matches('.noggin-work-indicator')) return [];
      if (had?.className === el.className && had.textContent === el.textContent) return [];
      return [{ row, icon, at, had }];
    });
    for (const { row, icon, at, had } of replacing.slice(0, MOST_POURED)) {
      const masks = new Masks();
      // Drawn over the page, the old icon would trail behind a row that slides, so it goes in the row.
      const inRow = row.el.closest<HTMLElement>('[role="treeitem"]');
      const inBox = this.page.box(inRow);
      const ghost = had && masks.keep(leaveGhost(inRow ?? this.layer, had, inBox ? {
        x0: at.x0 - inBox.x0, x1: at.x1 - inBox.x0, y0: at.y0 - inBox.y0, y1: at.y1 - inBox.y0,
      } : at));
      ghost?.classList.add('noggin-state');
      const slides = moved?.get(row.id)?.some((by) => Math.abs(by) >= 2);
      this.moments.play({
        about: `state:${row.id}`, r: 3.6, color: this.stateColorOf(places.get(row.key)),
        delay: freedAt.get(row.entry) ?? Math.max(this.untilReached(row.key), slides ? SLIDE_MS / 1000 : 0),
        replace: {
          box: () => this.page.box(icon()),
          dur: 0.42,
          show: (x) => {
            const el = icon();
            const box = this.page.box(el);
            if (el && box) masks.clip(el, box, { L: box.x0, R: Math.max(x, box.x0) });
            if (!ghost) return;
            const [dx, dy] = box ? [box.x0 - at.x0, box.y0 - at.y0] : [0, 0];
            masks.clip(ghost, at, { L: Math.max(x - dx, at.x0), R: at.x1 });
            if (!inRow) ghost.style.transform = `translate(${dx}px, ${dy}px)`;
          },
        },
        end: masks.clear,
      });
    }
  }

  /** Finishing an item lets the ones that waited for it start. Returns when that reaches each of them. */
  private itemsFreed(): Map<string, number> {
    const freedAt = new Map<string, number>();
    const { was, is, places, wereAt } = this;
    if (was.nodes === is.nodes) return freedAt;
    const finished = [...places.values()].filter(({ node }) => {
      const old = wereAt.get(node.key);
      return node.status === 'done' && old && old.node.status !== 'done';
    });
    for (const { node } of finished) {
      const freed = this.after.rows.filter((row) => {
        const [old, now] = [wereAt.get(row.key)?.node, places.get(row.key)?.node];
        return old?.waiting && now && !now.waiting && now.status !== 'done' && !now.archived
          && prerequisitesOf(is.noggin, row.key).some((p) => p.key === node.key);
      });
      if (freed.length === 0) continue;
      const color = this.stateColorOf(places.get(node.key));
      const from = this.outOfFinished(places.get(node.key)!);
      if (!from) continue;
      // It's seen to be done first.
      const isShown = this.after.rows.some((row) => row.key === node.key && this.page.icon(row.el));
      const start = isShown ? this.untilReached(node.key) + 0.3 : 0;
      freed.slice(0, MOST_ITEMS).forEach((row, i) => {
        const far = Math.abs(middle(row.box)[1] - (from()?.at[1] ?? 0));
        const reach = (a: Point, b: Point) => Math.max(a[0], b[0]) + 43 + far * 0.4;
        const delay = start + i * 0.1;
        const fly = 0.5 + far * 0.0011;
        freedAt.set(row.entry, delay + fly);
        this.moments.play({
          about: `freed:${row.entry}`, r: 7.9, delay, color,
          arrive: {
            from: () => {
              const at = from();
              return at && (i === 0 ? at : { at: at.at });
            },
            box: () => {
              const box = this.page.rowBox(row.el);
              return box && this.contentOf(row, box);
            },
            to: (box) => [box.x1, middle(box)[1]],
            via: (a, b) => this.path(a, b, [reach(a, b), 3], [reach(a, b), -3]),
            fly, side: 'far',
          },
          end: () => {},
        });
      });
    }
    return freedAt;
  }

  /** An item that has just been finished, wherever the view shows it now. */
  private outOfFinished(place: Place): Source | null {
    const { key } = place.node;
    const isIt = (row: RowLook) => row.key === key;
    const now = this.after.rows.find(isIt);
    const old = this.before.rows.find(isIt);
    // One whose state is hidden is still on its way to the button that hides it.
    const isHiding = hidingStates(place, parseHiddenStates(this.is.hiddenStates)).size > 0;
    const row = now ?? (isHiding ? old : undefined);
    if (row) {
      return () => {
        const box = this.contentOf(row, (now && this.page.rowBox(now.el)) ?? row.box);
        return { at: [box.x1, middle(box)[1]], source: box };
      };
    }
    const edge = this.edgeTowards(key);
    if (edge) return this.outOfEdge(edge, () => this.right);
    return old ? () => ({ at: [old.words.x1, middle(old.box)[1]] }) : null;
  }

  // ─── Cards ───────────────────────────────────────────────────────

  /** A card comes from where it was started: the item, the menu, or its chat. It goes back to its chat. True when one came or went. */
  private cards(): boolean {
    const { was, is } = this;
    let isMoved = false;
    if (sameCards(was.cards, is.cards)) return isMoved;
    for (const card of is.cards) {
      const { id, by, startedFrom } = card;
      const placed = this.after.cards.get(id);
      if (!placed || !isNewCard(card, was.cards)) continue;
      isMoved = true;
      if (placed.isInList && !this.page.isInSight(placed.box, this.after.body)) {
        if (startedFrom) this.cardStartsOutOfSight(id, startedFrom, placed.box);
        continue;
      }
      const find = keepFinding(() => this.page.card(id));
      const box = () => this.page.box(find());
      const sender = startedFrom || !placed.isInList ? null : this.chipNear(by, placed.box, this.before.rows);
      const source = startedFrom ? this.outOfItem(startedFrom)
        : (startedFrom === null && this.outOfMenu(placed.box))
          || (sender ? this.outOfChip(sender, placed.box) : this.outOfStrip(by, box));
      if (!source) continue;
      // It's right under its item, so it comes out where the words end and hops over into the open.
      const hop = (startedFrom || sender) && (source()?.at[0] ?? 0) + 64;
      const masks = new Masks();
      this.moments.play({
        about: `card:${id}`, r: 10.7,
        // A chat often gets to the item just before its card does.
        delay: sender?.chip.el.hasAttribute('data-effect-wait') ? 0.55 : 0,
        color: startedFrom
          ? this.stateColorOf(this.places.get(startedFrom))
          : this.colorOf(by, sender),
        arrive: {
          from: source, box,
          to: (at) => [hop ? clamp(hop, at.x0 + 40, at.x1 - 40) : at.x0 + (at.x1 - at.x0) * 0.3, middle(at)[1]],
          via: startedFrom
            ? (a, b) => this.path(a, b, [a[0] + 22, -20], [b[0] - 4, -56])
            : (a, b) => this.shortPath(a, b, [a[0], 43], [b[0], -86]),
          fly: startedFrom ? 0.4 : sender ? this.flyBetween(sender, placed.box) : 0.52, hold: 0.16, clear: 0.55,
          show: (v, span) => {
            const el = find();
            const at = this.page.box(el);
            if (el && at) masks.clip(el, at, v < 0 ? { L: at.x0, R: at.x0 } : span);
          },
        },
        end: masks.clear,
      });
    }
    for (const { id, by, isRunning } of was.cards) {
      const card = this.before.cards.get(id);
      if (isRunning || is.cards.some((c) => c.id === id) || !card) continue;
      isMoved = true;
      const masks = new Masks();
      if (card.isInList) this.hold(card.box, 0, 0.36);
      const sender = card.isInList ? this.chipNear(by, card.box, this.after.rows) : null;
      const ghost = masks.keep(leaveGhost(this.layer, card.el, card.box));
      this.moments.play({
        about: `card:${id}`, r: 10, color: this.colorOf(by, sender),
        leave: {
          box: () => card.box,
          x: (box) => box.x0 + (box.x1 - box.x0) * 0.4,
          y: (box) => box.y0 + (box.y1 - box.y0) * 0.3,
          dur: 0.36,
          show: (span) => masks.clip(ghost, card.box, span),
        },
        ...(sender ? { arrive: this.intoChip(sender, card.box) } : this.intoStrip(by)),
        end: masks.clear,
      });
    }
    return isMoved;
  }

  /** A card started from an item in sight that landed where it can't be seen. */
  private cardStartsOutOfSight(id: string, key: string, box: Box): void {
    const { body } = this.after;
    const isSeen = this.before.rows.some((row) => row.key === key);
    const source = isSeen && this.outOfItem(key);
    if (!source) return;
    const isBelow = middle(box)[1] > middle(body)[1];
    this.moments.play({
      about: `card:${id}`, r: 7.1, color: this.stateColorOf(this.places.get(key)),
      arrive: { ...this.intoEdge({ y: isBelow ? body.y1 - 4 : body.y0 + 4, isBelow }), from: source },
      end: () => {},
    });
  }

  // ─── Shared pieces ───────────────────────────────────────────────

  /** How long until a chat that's on its way to an item gets there. It does before it does anything to it. */
  private untilReached(key: string): number {
    return this.after.rows.some((row) => row.key === key && row.el.querySelector('[data-effect-wait]')) ? 0.55 : 0;
  }

  /** The part of a row that has something in it. */
  private contentOf(row: RowLook, box: Box): Box {
    const end = Math.max(row.words.x1, ...[...row.chips.values()].map((chip) => chip.box.x1));
    return { ...box, x0: (row.icon?.x0 ?? row.words.x0) - 3, x1: Math.min(end + 6, box.x1) };
  }

  /** Lights up the row it lands on, and shows what was waiting for it. */
  private landing(masks: Masks, row: RowLook, chip: () => HTMLElement | null, isNew: boolean): Pick<Arrive, 'box' | 'show'> {
    const find = keepFinding(() => (row.el.isConnected ? row.el : this.page.rowWithId(row.id)));
    return {
      box: () => {
        const box = this.page.rowBox(find());
        return this.page.isInSight(box) ? box : null;
      },
      show: (v, span) => {
        const el = find();
        if (el) {
          masks.mark(el, 'data-effect-plain', v < 0);
          if (v >= 0) masks.mark(el, 'data-effect-landed', true);
          const box = isNew ? this.page.box(el) : null;
          if (box) masks.clip(el, box, v < 0 ? { L: box.x0, R: box.x0 } : span);
        }
        const chipEl = chip();
        if (chipEl && masks.mark(chipEl, 'data-effect-wait', v < 0.08) && v >= 0.08) react(chipEl, 'spring');
      },
    };
  }

  /** Opens out into just the chip, on a row that was there already. */
  private landingChip(masks: Masks, row: RowLook, chip: () => HTMLElement | null): Pick<Arrive, 'box' | 'show'> {
    const find = keepFinding(() => (row.el.isConnected ? row.el : this.page.rowWithId(row.id)));
    return {
      box: () => {
        const box = this.page.box(chip());
        return this.page.isInSight(box) ? box : null;
      },
      show: (v, span) => {
        const [el, chipEl] = [find(), chip()];
        if (el) {
          masks.mark(el, 'data-effect-plain', v < 0);
          if (v >= 0) masks.mark(el, 'data-effect-landed', true);
        }
        if (!chipEl) return;
        masks.mark(chipEl, 'data-effect-wait', v < 0);
        const box = v < 0 ? null : this.page.box(chipEl);
        if (box) masks.clip(chipEl, box, span);
      },
    };
  }

  /** Just the chip draws together, wherever its row is by now. */
  private leavingChip(masks: Masks, row: RowLook, by: string): Leave {
    const chip = row.chips.get(by)!;
    const find = keepFinding(() => (row.el.isConnected ? row.el : this.page.rowWithId(row.id)));
    const ghost = masks.keep(leaveGhost(this.layer, chip.el, chip.box));
    const box = (): Box => {
      const now = this.page.rowBox(find()) ?? row.box;
      const [x, y] = [now.x0 - row.box.x0, now.y0 - row.box.y0];
      return { x0: chip.box.x0 + x, x1: chip.box.x1 + x, y0: chip.box.y0 + y, y1: chip.box.y1 + y };
    };
    return {
      box,
      x: (at) => middle(at)[0],
      dur: 0.34,
      show: (span) => {
        const at = box();
        place(ghost, at);
        masks.clip(ghost, at, span);
      },
    };
  }

  /** What's on a row that's gone draws together where `by`'s chip was. */
  private leaving(masks: Masks, row: RowLook, by: string | null): Leave {
    const chip = by === null ? undefined : row.chips.get(by);
    const look = (this.wereAt.get(row.key)?.node.title === '' && this.moments.blankLook(row.key)) || row.el;
    const ghost = masks.keep(leaveGhost(this.layer, look, row.box));
    this.hold(row.box, 0, 0.34);
    const offset = chip ? middle(chip.box)[0] - row.box.x0 : Math.min(row.words.x1, row.box.x1) - row.box.x0 - 6;
    return {
      box: () => row.box,
      x: (box) => box.x0 + offset,
      dur: 0.34,
      show: (span) => masks.clip(ghost, row.box, span),
    };
  }

  private outOfStrip(by: string, toward: () => Box | null): Source | null {
    const find = keepFinding(() => this.page.chipInStrip(by) ?? this.page.stripOverflow());
    const old = this.before.strip.get(by)?.box;
    const el = find();
    if (el) react(el, 'swell');
    else if (!old) return null;
    return () => {
      const box = this.page.box(find()) ?? old;
      if (!box) return null;
      const isBelow = (toward()?.y0 ?? Infinity) >= box.y0;
      return { at: [middle(box)[0], isBelow ? box.y1 - 4 : box.y0 + 4], source: box };
    };
  }

  /** What the user picked in a menu to run a skill on the whole noggin. The menu has closed by now. */
  private outOfMenu(toward: Box): Source | null {
    const picked = takeSkillLaunch(this.is.noggin.location);
    const source = picked && this.page.boxAt(picked);
    if (!source) return null;
    const isBelow = middle(toward)[1] >= middle(source)[1];
    return () => ({ at: [middle(source)[0], isBelow ? source.y1 - 4 : source.y0 + 4], source });
  }

  /** An item's row, or a link to it if that's all there is in sight, or the side of the list it's on. */
  private outOfItem(key: string, toward?: RowLook): Source | null {
    const find = (rows: readonly RowLook[]) => (
      rows.find((r) => r.entry === key) ?? rows.find((r) => r.key === key && r.id !== toward?.id)
    );
    const row = find(this.after.rows);
    const old = find(this.before.rows);
    // One that's suddenly somewhere else is left from where it was, to lead the eye there. In a tree it slides.
    if (old && (!row || (!row.el.closest('[role="treeitem"]') && Math.abs(row.box.y0 - old.box.y0) > 48))) {
      return () => ({ at: [old.words.x1, middle(old.box)[1]] });
    }
    if (!row) {
      const edge = this.edgeTowards(key);
      return edge && this.outOfEdge(edge, () => this.right);
    }
    return () => {
      const source = this.contentOf(row, this.page.rowBox(row.el) ?? row.box);
      const isAbove = toward !== undefined && middle(toward.box)[1] < source.y0;
      return { at: [source.x1 - 12, isAbove ? source.y0 + 4 : source.y1 - 4], source };
    };
  }

  /**
   * The chip in the list that shows someone closest to `box`. One above it comes
   * first: that's the heading it's under, or the item it belongs to.
   */
  private chipNear(by: string, box: Box, rows: readonly RowLook[]): Shown | null {
    const shown: Shown[] = this.page.changesHeadings(by).map((chip) => ({ chip, row: null }));
    for (const row of rows) {
      const chip = row.chips.get(by);
      if (chip) shown.push({ chip, row });
    }
    const above = (s: Shown) => middle(box)[1] - middle(s.chip.box)[1];
    const away = (s: Shown) => (above(s) >= 0 ? above(s) : 1e6 - above(s));
    return shown.sort((a, b) => away(a) - away(b))[0] ?? null;
  }

  private outOfChip(shown: Shown, toward: Box, shift = 0): Source {
    const { chip } = shown;
    if (chip.el.isConnected) react(chip.el, 'swell');
    const isBelow = middle(toward)[1] >= middle(chip.box)[1];
    return () => {
      const source = this.boxOf(shown);
      return { at: [middle(source)[0] + shift, isBelow ? source.y1 - 4 : source.y0 + 4], source };
    };
  }

  private intoChip(shown: Shown, from: Box): Arrive {
    let isIn = false;
    return {
      box: () => this.boxOf(shown),
      to: middle,
      via: (a, b) => this.shortPath(a, b, [a[0] + 29, 79], [b[0] + 43, -93]),
      start: 0, fly: this.flyBetween(shown, from), hold: 0.04, clear: 0.3, splash: false,
      show: (v) => {
        if (v < 0 || isIn) return;
        isIn = true;
        if (shown.chip.el.isConnected) react(shown.chip.el, 'swell');
      },
    };
  }

  /** Where a chip is now. One that has left its row is where it was on it. */
  private boxOf({ chip, row }: Shown): Box {
    if (!row) return this.page.box(chip.el) ?? chip.box;
    const dy = (this.page.rowBox(row.el)?.y0 ?? row.box.y0) - row.box.y0;
    return { ...chip.box, y0: chip.box.y0 + dy, y1: chip.box.y1 + dy };
  }

  private flyBetween({ chip }: Shown, box: Box): number {
    return clamp(0.34 + Math.abs(middle(box)[1] - middle(chip.box)[1]) * 0.0005, 0.36, 0.5);
  }

  private colorOf(by: string, shown: Shown | null): Color {
    return this.page.chipColor(shown?.chip.el ?? this.before.strip.get(by)?.el ?? this.page.chipInStrip(by)) ?? PLAIN;
  }

  /** The `i`th to go into the button that hides this state. */
  private intoStateButton(state: ItemState, i: number): Arrive {
    const button = keepFinding(() => this.page.stateButton(state));
    let isIn = false;
    return {
      box: () => this.page.box(button()),
      to: middle,
      via: (a, b) => this.path(a, b, [a[0] + 86, -43 + i * 9], [b[0] - 93, (a[1] - b[1]) * 0.25], true),
      start: 0, fly: 0.46, hold: 0.02, clear: 0.24, splash: false, flash: 0.7,
      show: (v) => {
        const el = button();
        if (v < 0 || isIn || !el) return;
        isIn = true;
        react(el, 'swell');
      },
    };
  }

  private intoStrip(by: string): { arrive?: Arrive } {
    const find = keepFinding(() => this.page.chipInStrip(by) ?? this.page.stripOverflow());
    if (!find()) return {};
    let isIn = false;
    return {
      arrive: {
        box: () => this.page.box(find()),
        to: middle,
        via: (a, b) => this.path(a, b, [a[0] + 29, 79], [b[0] + 43, -93]),
        start: 0, fly: 0.5, hold: 0.04, clear: 0.3, splash: false,
        show: (v) => {
          const el = find();
          if (v < 0 || isIn || !el) return;
          isIn = true;
          react(el, 'swell');
        },
      },
    };
  }

  /** The side of the list an item that's out of sight is on. */
  private edgeTowards(key: string): Edge | null {
    const { rows, body } = this.after;
    if (rows.some((row) => row.entry === key)) return null;
    const edge = (isBelow: boolean) => ({ y: isBelow ? body.y1 - 4 : body.y0 + 4, isBelow });
    const box = this.page.box(this.page.rowElements().find((el) => entryOfRow(el) === key));
    if (box) return edge(middle(box)[1] > middle(body)[1]);

    // A long list only has the rows near the ones in sight on the page.
    const inSight = new Set(rows.map((row) => row.id));
    for (const scene of [this.is, this.was]) {
      let [at, first, last, i] = [-1, -1, -1, 0];
      const walk = (nodes: readonly NogginNode[]) => {
        for (const node of nodes) {
          // Flow repeats an item above the ones inside it; the row that's its own is the one that counts.
          if (node.key === key && !node.linkTo && (at < 0 || flowRowOf(node)?.role === 'member')) at = i;
          if (inSight.has(node.id)) {
            if (first < 0) first = i;
            last = i;
          }
          i++;
          walk(node.children);
        }
      };
      walk(scene.listed());
      if (at >= 0 && first >= 0) return at < first ? edge(false) : at > last ? edge(true) : null;
    }
    return null;
  }

  private outOfEdge(edge: Edge, x: () => number): Source {
    return () => ({ at: [Math.min(x() - 24, this.right * 0.6), edge.y] });
  }

  private intoEdge(edge: Edge, x = this.right * 0.5): Arrive {
    return {
      box: () => ({ x0: x - 14, x1: x + 14, y0: edge.y - 3, y1: edge.y + 3 }),
      to: () => [x, edge.y],
      via: (a, b) => this.path(a, b, [a[0] + 20, 20], [b[0], -40]),
      start: 0, fly: 0.42, hold: 0.02, clear: 0.24, splash: false,
    };
  }

  private colorOfRow(row: RowLook): Color {
    return row.key ? this.stateColorOf(this.places.get(row.key)) : this.page.stateColor(row.el) ?? PLAIN;
  }

  private stateColorOf(place: Place | undefined): Color {
    if (!place) return PLAIN;
    const state = stateOf(place.node);
    const row = this.after.rows.find((r) => r.key === place.node.key)?.el ?? this.page.stateButton(state);
    return this.page.stateColor(row) ?? (state === 'done' ? GREEN : PLAIN);
  }

  /**
   * The two points that bend a path. Each `y` is how far on towards the target
   * the bend is, so a path that goes up is the mirror image of one that goes down.
   */
  private path(a: Point, b: Point, first: Point, second: Point, isUpright = false): [Point, Point] {
    const way = isUpright || b[1] >= a[1] ? 1 : -1;
    const x = (at: number) => clamp(at, 5, this.right - 5);
    return [[x(first[0]), a[1] + first[1] * way], [x(second[0]), b[1] + second[1] * way]];
  }

  /** A path whose bends get smaller when it has less far to go. */
  private shortPath(a: Point, b: Point, first: Point, second: Point): [Point, Point] {
    const most = Math.abs(b[1] - a[1]) * 0.5;
    return this.path(a, b, [first[0], Math.min(first[1], most)], [second[0], Math.max(second[1], -most)]);
  }
}

function takeFrom(rows: RowLook[], row: RowLook): boolean {
  const i = rows.findIndex((r) => r.id === row.id);
  if (i >= 0) rows.splice(i, 1);
  return i >= 0;
}
