// What the drawn animations notice, and that they leave the page as they found it.
// jsdom can't draw, so a stand-in for the drawing collects what it's asked to play.

import { useEffect, useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import type { NogginDocument } from '@noggin/engine';
import { createBrowserSettingsStore } from '@noggin/settings/browser';

import { createNogginActions } from '../actions';
import type { Animations } from '../internal/animations';
import { noteSkillLaunch, takeSkillLaunch } from '../internal/effects/launches';
import type { Journey } from '../internal/effects/stage';
import { NogginNotificationsProvider, type NogginNotification } from '../NogginNotificationsProvider';
import { NogginTree } from '../NogginTree';
import { NogginSettingsProvider } from '../settings';
import { projectTree } from '../treeOps';
import { withBy } from './withBy';

const { played, drawing } = vi.hoisted(() => ({ played: [] as Journey[], drawing: { works: true } }));

vi.mock('../internal/effects/stage', () => ({
  canDrawEffects: () => drawing.works,
  warmUpEffects: () => {},
  Stage: class {
    play(journey: Journey) {
      journey.arrive?.show?.(-Infinity, { L: 0, R: 0 });
      journey.replace?.show(-Infinity);
      played.push(journey);
    }
    release() {}
    reveal(about: string) { played.filter((journey) => journey.about === about).forEach((journey) => journey.end()); }
    finish() { played.splice(0).forEach((journey) => journey.end()); }
  },
}));

const ROW = 28;
const TOP = 100;
const HEIGHT = 420;
const AGENT = 'agent:copilot/s1';

const item = (key: string, title: string, more: object = {}) => ({
  key, parentKey: null, title, status: 'pending', createdAt: '2026-01-01T00:00:00Z', history: [], ...more,
});

const rect = (left: number, top: number, width: number, height: number) => ({
  left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {},
}) as DOMRect;

const ROWS = '.noggin-tree-body :is([data-item-key], [data-flow-group], .noggin-phantom-child)';

/** Lays the list out as a column of rows, with the chats in a strip above it. */
function layOut(this: HTMLElement): DOMRect {
  const row = this.closest(ROWS);
  if (row) {
    const top = TOP + [...document.querySelectorAll(ROWS)].indexOf(row) * ROW;
    if (this === row || this.matches('.noggin-row-line')) return rect(0, top, 600, ROW);
    return this.matches('[data-attention-by]') ? rect(300, top + 6, 80, 16) : rect(40, top + 4, 200, 20);
  }
  if (this.matches('[data-changes-by]')) return rect(20, TOP + 2, 80, 16);
  if (this.matches('.noggin-tree-body, .noggin-attention-flight-layer:not(.noggin-attention-flight-layer--root)')) return rect(0, TOP, 600, HEIGHT);
  if (this.matches('[data-collaborator-tab-id]')) return rect(200, 40, 80, 17);
  if (this.matches('[data-collaborator-overflow]')) return rect(290, 40, 60, 17);
  if (this.matches('button[data-state-filter]')) return rect(400, 70, 20, 20);
  if (this.matches('.noggin-quick-add-input')) return rect(20, TOP + HEIGHT + 20, 400, 24);
  return rect(0, 0, 600, 600);
}

let ahead = 0;
let animate: ReturnType<typeof vi.fn>;

beforeEach(() => {
  ahead = 0;
  played.length = 0;
  drawing.works = true;
  const now = performance.now.bind(performance);
  vi.spyOn(performance, 'now').mockImplementation(() => now() + ahead);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(layOut);
  animate = vi.fn(() => ({ onfinish: null, oncancel: null, cancel() {} }));
  HTMLElement.prototype.animate = animate as unknown as HTMLElement['animate'];
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as Partial<HTMLElement>).animate;
});

async function open(items: object[], animations: Animations = 'neuron', view = 'natural') {
  const noggin = await openMemoryNoggin({
    initialDocument: { schemaVersion: 1, collaborators: [{ id: AGENT, name: 'Pilot', color: 0 }], items } as unknown as NogginDocument,
  });
  const data = new Map<string, string>();
  const store = createBrowserSettingsStore({
    storage: { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } } as Storage,
  });
  await store.set('ui.animations', animations);
  await store.set('tree.view', view, noggin.location);
  const actions = createNogginActions(withBy(noggin, 'user'));
  let setCards: (cards: NogginNotification[]) => void = () => {};
  function App() {
    const [nodes, setNodes] = useState(() => projectTree(noggin));
    const [cards, set] = useState<NogginNotification[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [renamingId, setRenamingId] = useState<string | null>(null);
    setCards = set;
    useEffect(() => {
      const changes = noggin.onDidChange(() => setNodes(projectTree(noggin)));
      return () => changes.dispose();
    }, []);
    return (
      <NogginSettingsProvider store={store}>
        <NogginNotificationsProvider notifications={cards} onAction={() => {}}>
          <NogginTree
            nodes={nodes} fileId={noggin.location} actions={actions} selectedId={selectedId} onSelect={setSelectedId}
            renamingId={renamingId} onRequestRename={setRenamingId} onRenameEnd={() => setRenamingId(null)}
            listWidth={600} listHeight={HEIGHT}
          />
        </NogginNotificationsProvider>
      </NogginSettingsProvider>
    );
  }
  const { unmount } = render(<App />);
  // Nothing moves while the list is still settling in.
  await act(async () => {});
  ahead += 2000;
  animate.mockClear();
  return { noggin, store, unmount, show: (...cards: NogginNotification[]) => act(async () => setCards(cards)) };
}

const about = () => played.map((journey) => journey.about);
/** Where each row slides from and whether it's over the others, and how far each copy of one that's no longer in sight goes. */
const slides = () => Object.fromEntries(animate.mock.calls.flatMap(([keyframes], i): [string, unknown][] => {
  const el = animate.mock.contexts[i] as HTMLElement;
  const { transform } = keyframes.at(-1);
  if (el.matches('.noggin-effect-ghost')) return transform ? [[`copy of ${el.querySelector('.title')?.textContent}`, transform]] : [];
  const row = el.matches('[role="treeitem"]') && el.querySelector<HTMLElement>('[data-row-id], [data-flow-group]');
  return row ? [[(row.dataset.rowId ?? row.dataset.flowGroup)!, [keyframes[0].transform, keyframes[0].zIndex !== undefined]]] : [];
}));
const down = (rows: number) => `translate3d(0px, ${ROW * rows}px, 0)`;
const isOnItsWay = () => document.querySelectorAll('[data-effect-wait], [data-effect-plain], [data-effect-landed], .noggin-effect-ghost').length > 0;

describe('drawn animations', () => {
  it('plays only what the user chose, and Simple when this machine can\'t draw', async () => {
    const addOne = async (animations: Animations) => {
      played.length = 0;
      const { noggin, unmount } = await open([item('a', 'Alpha'), item('b', 'Beta')], animations);
      await act(async () => { await noggin.add({ by: AGENT, title: 'Gamma', placement: { kind: 'after', anchor: 'a' } }); });
      const outcome = { journey: played.length > 0, legacyGlide: document.querySelector('.noggin-item-enter-wash') !== null, moved: animate.mock.calls.length > 0 };
      unmount();
      return outcome;
    };
    expect(await addOne('droplet')).toMatchObject({ journey: true, legacyGlide: false });
    expect(await addOne('simple')).toEqual({ journey: true, legacyGlide: false, moved: true });
    expect(await addOne('off')).toEqual({ journey: false, legacyGlide: false, moved: false });
    drawing.works = false;
    expect(await addOne('neuron')).toEqual({ journey: true, legacyGlide: false, moved: true });
  });

  it.each(['neuron', 'simple'] as const)('shows a chat coming from the strip, going from item to item, and going back, and leaves the page as it was (%s)', async (animations) => {
    const { noggin } = await open([item('a', 'Alpha'), item('b', 'Beta')], animations);
    await act(async () => { await noggin.note({ by: AGENT, key: 'a', text: 'Looking' }); });
    expect(about()).toEqual([`chat:${AGENT}`]);
    expect(played[0]!.leave).toBeUndefined();
    expect(played[0]!.arrive!.from!()!.source).toEqual({ x0: 200, x1: 280, y0: 40, y1: 57 });

    ahead += 2000;
    await act(async () => { await noggin.note({ by: AGENT, key: 'b', text: 'Looking' }); });
    expect(about()).toEqual([`chat:${AGENT}`, `chat:${AGENT}`]);
    // Only the chip, from one row to the other.
    expect(played[1]!.leave!.box()).toEqual({ x0: 300, x1: 380, y0: TOP + 6, y1: TOP + 22 });
    expect(played[1]!.arrive!.box()).toEqual({ x0: 300, x1: 380, y0: TOP + ROW + 6, y1: TOP + ROW + 22 });
    expect(document.querySelectorAll('.noggin-effect-ghost')).toHaveLength(1);
    expect(isOnItsWay()).toBe(true);

    act(() => { played.splice(0).forEach((journey) => journey.end()); });
    expect(isOnItsWay()).toBe(false);

    ahead += 2000;
    await act(async () => { await noggin.archiveCollaborator({ id: AGENT }); });
    expect(about()).toEqual([`chat:${AGENT}`]);
    expect(played[0]!.leave!.box()).toMatchObject({ y0: TOP + ROW + 6, y1: TOP + ROW + 22 });
    // An archived chat has no chip of its own up there.
    expect(played[0]!.arrive!.box()).toEqual({ x0: 290, x1: 350, y0: 40, y1: 57 });
    act(() => { played.splice(0).forEach((journey) => journey.end()); });
    expect(isOnItsWay()).toBe(false);
  });

  it.each(['neuron', 'simple'] as const)('slides a moved item and what\'s inside it over the rows it passes (%s)', async (animations) => {
    const { noggin } = await open([
      item('a', 'Alpha'), item('b', 'Beta'), item('b1', 'Inside', { parentKey: 'b' }), item('c', 'Gamma'), item('d', 'Delta'),
    ], animations);
    await act(async () => { await noggin.move({ by: AGENT, key: 'b', placement: { kind: 'after', anchor: 'c' } }); });
    expect(slides()).toEqual({ c: [down(2), false], b: [down(-1), true], b1: [down(-1), true] });

    ahead += 2000;
    animate.mockClear();
    await act(async () => { await noggin.edit({ by: AGENT, key: 'a', title: 'Alpha again' }); });
    expect(slides()).toEqual({});
  });

  it.each(['neuron', 'simple'] as const)('slides a moved item to and from where it\'s out of sight (%s)', async (animations) => {
    const { noggin } = await open([
      item('a', 'Alpha'), item('b', 'Beta'), item('b1', 'Inside', { parentKey: 'b' }), item('c', 'Gamma'),
      ...Array.from({ length: 30 }, (_, i) => item(`z${i}`, `Filler ${i}`)),
    ], animations);
    const move = async (key: string, kind: 'after' | 'before' | 'into', anchor: string) => {
      ahead += 2000;
      animate.mockClear();
      await act(async () => { await noggin.move({ by: AGENT, key, placement: { kind, anchor } }); });
      return slides();
    };
    expect(await move('a', 'after', 'z28')).toMatchObject({ 'copy of Alpha': `translate3d(0, ${HEIGHT}px, 0)`, b: [down(1), false] });
    expect(await move('a', 'before', 'b')).toMatchObject({ a: [down(HEIGHT / ROW), true], b: [down(-1), false] });

    await act(async () => { fireEvent.click(document.querySelector('[data-item-key="b"] .twisty')!); });
    expect(document.querySelector('[data-item-key="b1"]')).toBeNull();
    expect(await move('c', 'into', 'b')).toMatchObject({ 'copy of Gamma': `translate3d(0, ${-ROW}px, 0)` });
    expect(await move('c', 'after', 'b')).toMatchObject({ c: [down(-1), true] });
  });

  it.each(['neuron', 'simple'] as const)('slides an item to its new group in Flow, and what it hides along with it (%s)', async (animations) => {
    const { noggin } = await open([
      item('a', 'Alpha'), item('b', 'Beta'), item('b1', 'Inside', { parentKey: 'b' }), item('c', 'Gamma', { status: 'in_progress' }),
    ], animations, 'flow');
    await act(async () => { await noggin.edit({ by: AGENT, key: 'b', status: 'in_progress' }); });
    // It's still shown in Ready, around what's inside it.
    expect(slides()).toMatchObject({ 'in_progress|b': [down(-3), true], 'in_progress|c': [down(-1), false], 'flow:done': [down(-1), false] });
    expect(Object.keys(slides())).not.toContain('ready|b');
    if (animations === 'neuron') {
      expect(document.querySelector('[role="treeitem"]:has([data-row-id="in_progress|b"]) > .noggin-effect-ghost')).toHaveTextContent('○');
      expect(played.find((journey) => journey.about === 'state:in_progress|b')!.delay).toBeGreaterThan(0.4);
    }

    ahead += 2000;
    animate.mockClear();
    await act(async () => { await noggin.edit({ by: AGENT, key: 'b', paused: true }); });
    expect(slides()).toMatchObject({ 'paused|b': [down(-1), true], 'copy of Inside': `translate3d(0, ${ROW}px, 0)`, 'in_progress|c': [down(3), false] });
  });

  it.each(['neuron', 'simple'] as const)('slides rows the user scrolled to from where they were (%s)', async (animations) => {
    const { noggin } = await open(Array.from({ length: 60 }, (_, i) => item(`i${i}`, `Item ${i}`)), animations);
    const list = [...document.querySelectorAll<HTMLElement>('.noggin-tree-body *')].find((el) => el.style.overflow === 'auto')!;
    Object.defineProperty(list, 'scrollHeight', { value: 5000 });
    await act(async () => { fireEvent.scroll(list, { target: { scrollTop: 800 } }); });
    expect(document.querySelector('[data-item-key="i0"]')).toBeNull();
    const [first] = [...document.querySelectorAll<HTMLElement>('[data-item-key]')].map((el) => Number(el.dataset.itemKey!.slice(1)));
    const [a, b, c] = [first! + 5, first! + 6, first! + 7].map((i) => `i${i}`);
    ahead += 2000;
    await act(async () => { await noggin.move({ by: AGENT, key: a!, placement: { kind: 'after', anchor: c! } }); });
    expect(slides()).toEqual({ [a!]: [down(-2), true], [b!]: [down(1), false], [c!]: [down(1), false] });
  });

  it('gathers a removed item up, but not one the view still lists', async () => {
    const items = [item('a', 'Alpha'), item('b', 'Beta')];
    const natural = await open(items);
    await act(async () => { await natural.noggin.delete({ by: 'user', key: 'a' }); });
    expect(about()).toEqual(['item:a']);
    expect(document.querySelector('.noggin-effect-ghost')).toHaveTextContent('Alpha');
    natural.unmount();
    expect(document.querySelector('.noggin-effect-ghost')).toBeNull();

    played.length = 0;
    const timeline = await open([]);
    await act(async () => { await timeline.store.set('tree.view', 'timeline', timeline.noggin.location); });
    await act(async () => { await timeline.noggin.add({ by: 'user', title: 'Gamma' }); });
    ahead += 2000;
    played.length = 0;
    const key = timeline.noggin.items[0]!.key;
    await act(async () => { await timeline.noggin.delete({ by: 'user', key }); });
    expect(document.querySelector(`[data-item-key="${key}"]`)).not.toBeNull();
    expect(about()).toEqual([]);
  });

  it('brings the user\'s own icon nowhere, whatever they do and wherever they last were', async () => {
    const items = [item('a', 'Alpha'), item('b', 'Beta'), item('c', 'Gamma')];
    for (const animations of ['neuron', 'simple'] as const) {
      const seen: Record<string, string[]> = {};
      const { noggin, unmount } = await open(items, animations);
      const by = 'user';
      const changes = {
        first: () => noggin.note({ by, key: 'c', text: 'Mine' }),
        rename: () => noggin.edit({ by, key: 'a', title: 'Better' }),
        note: () => noggin.note({ by, key: 'b', text: 'Mine' }),
        start: () => noggin.edit({ by, key: 'a', status: 'in_progress' }),
        move: () => noggin.move({ by, key: 'c', placement: { kind: 'before', anchor: 'a' } }),
        delete: () => noggin.delete({ by, key: 'c' }),
      };
      for (const [name, change] of Object.entries(changes)) {
        ahead += 2000;
        played.length = 0;
        await act(async () => { await change(); });
        seen[name] = [...about(), ...[...document.querySelectorAll('.noggin-attention-flight-chip')].map(() => 'icon')];
      }
      expect(document.querySelector('[data-attention-by="user"]')).not.toBeNull();
      expect(seen).toEqual({
        first: [], rename: [], note: [], start: ['state:a'], move: [], delete: ['item:c'],
      });
      unmount();
    }
  });

  it('turns an item\'s old state icon into its new one, once whatever changed it gets there', async () => {
    const { noggin, unmount } = await open([
      item('a', 'Alpha'), item('b', 'Beta', { after: ['a'] }), item('c', 'Gamma', { notes: [] }),
    ]);
    const replaced = () => played.filter((journey) => journey.replace);
    const ghosts = () => [...document.querySelectorAll('.noggin-effect-ghost.done-icon')].map((ghost) => ghost.textContent);
    await act(async () => { await noggin.edit({ by: 'user', key: 'a', status: 'in_progress' }); });
    expect(replaced().map((journey) => [journey.about, journey.delay])).toEqual([['state:a', 0]]);
    expect(ghosts()).toEqual(['○']);
    expect(document.querySelector<HTMLElement>('[data-row-id="a"] .done-icon')!.style.clipPath).toContain('100%');
    act(() => { played.splice(0).forEach((journey) => journey.end()); });
    expect(ghosts()).toEqual([]);
    expect(document.querySelector<HTMLElement>('[data-row-id="a"] .done-icon')!.style.clipPath).toBe('');

    // A chat gets to the item, finishes it, and that frees the other one.
    ahead += 2000;
    await act(async () => { await noggin.done({ by: AGENT, key: 'a' }); });
    const delays = Object.fromEntries(played.map((journey) => [journey.about, journey.delay ?? 0]));
    expect(delays['state:a']).toBeGreaterThan(0);
    expect(delays['freed:b']).toBeGreaterThan(delays['state:a']!);
    expect(delays['state:b']).toBeGreaterThan(delays['freed:b']!);
    expect(ghosts()).toEqual(['◑', '⊖']);

    // Nothing is replaced that only looks the same as it did.
    ahead += 2000;
    act(() => { played.splice(0).forEach((journey) => journey.end()); });
    await act(async () => { await noggin.edit({ by: 'user', key: 'c', title: 'Better' }); });
    expect(replaced()).toEqual([]);
    unmount();

    const simple = await open([item('a', 'Alpha')], 'simple');
    await act(async () => { await simple.noggin.edit({ by: 'user', key: 'a', status: 'in_progress' }); });
    expect(played.some((journey) => journey.about === 'state:a' && journey.replace)).toBe(true);
  });

  it.each(['simple', 'neuron', 'cell', 'droplet', 'off'] as const)(
    'plays another chat’s rename as a replacement with %s unless animations are off',
    async (style) => {
      const { noggin } = await open([item('a', 'Alpha')], style);
      await act(async () => { await noggin.edit({ by: AGENT, key: 'a', title: 'Better' }); });
      const title = screen.getByText('Better');
      const journey = played.find((j) => j.about === 'title:a');
      const ghost = () => document.querySelector('.noggin-effect-ghost.title');
      if (style === 'off') {
        expect(journey).toBeUndefined();
        expect(ghost()).toBeNull();
        return;
      }
      expect(ghost()).toHaveTextContent('Alpha');
      expect(title.style.clipPath).toContain('100%');
      const replace = journey!.replace!;
      const box = replace.box()!;
      replace.show((box.x0 + box.x1) / 2);
      expect(animate).toHaveBeenCalledWith(
        [expect.objectContaining({ backgroundColor: expect.any(String) }), {}],
        expect.objectContaining({ duration: expect.any(Number) }),
      );
      journey!.end();
      expect(ghost()).toBeNull();
      expect(title.style.clipPath).toBe('');
    },
  );

  it('grows a link out of the item it shows, wherever that is, and closes only the link up', async () => {
    const by = 'user';
    const many = Array.from({ length: 60 }, (_, i) => item(`m${i}`, `Idea ${i}`));
    const row = (i: number) => ({ y0: TOP + ROW * i, y1: TOP + ROW * (i + 1) });
    for (const [kind, anchor, linkRow, itemRow] of [['after', 'b', 2, 0], ['before', 'a', 0, 1]] as const) {
      const { noggin, unmount } = await open([item('a', 'Alpha'), item('b', 'Beta')]);
      await act(async () => { await noggin.link({ by, key: 'a', placement: { kind, anchor } }); });
      const link = noggin.items.find((i) => 'linkTo' in i)!.key;
      expect(about()).toEqual([`item:${link}`]);
      expect(played[0]!.arrive!.from!()!.source).toMatchObject(row(itemRow));
      expect(played[0]!.arrive!.box()).toMatchObject(row(linkRow));

      ahead += 2000;
      played.length = 0;
      await act(async () => { await noggin.delete({ by, key: link }); });
      expect(about()).toEqual([`item:${link}`]);
      expect(played[0]!.leave!.box()).toMatchObject(row(linkRow));
      unmount();
      played.length = 0;
    }

    const long = await open([...many, item('z', 'Last')]);
    await act(async () => { await long.noggin.link({ by, key: 'z', placement: { kind: 'after', anchor: 'm1' } }); });
    expect(played[0]!.arrive!.from!()!.at[1]).toBe(TOP + HEIGHT - 4);
    long.unmount();

    played.length = 0;
    const simple = await open([item('a', 'Alpha'), item('b', 'Beta')], 'simple');
    await act(async () => { await simple.noggin.link({ by, key: 'a', placement: { kind: 'after', anchor: 'b' } }); });
    expect(about()).toEqual(['item:' + simple.noggin.items.find((entry) => 'linkTo' in entry)!.key]);
    expect(document.querySelector('.noggin-item-enter-wash')).toBeNull();
  });

  it('brings the card for work started from an item out of that item, once', async () => {
    const { noggin, show } = await open([item('a', 'Alpha'), item('b', 'Beta')]);
    const card = (over: object) => ({
      id: 'r1', seq: 1, kind: 'running', nogginUri: noggin.location, itemKey: 'b', summary: '', allowReply: false,
      collaboratorId: 'agent:copilot/pending-plan-1', collaboratorName: 'Plan: Beta', run: { origin: 'item', phase: 'starting' },
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...over,
    }) as NogginNotification;
    fireEvent.pointerDown(screen.getByText('Beta'));
    await show(card({}));
    expect(about()).toEqual(['card:r1']);
    const { at, source } = played[0]!.arrive!.from!()!;
    expect(source).toMatchObject({ y0: TOP + ROW, y1: TOP + ROW * 2 });
    expect(at[1]).toBeGreaterThan(TOP + ROW);

    // The chat that takes the work on has the same card.
    ahead += 2000;
    await show(card({ collaboratorId: AGENT, collaboratorName: 'Pilot' }));
    expect(about().filter((name) => name.startsWith('card:'))).toEqual(['card:r1']);
  });

  it('brings the card for a skill on the whole noggin out of what was picked in the menu, once', async () => {
    const { noggin, show } = await open([item('a', 'Alpha')]);
    const card = (id: string) => ({
      id, seq: 1, kind: 'running', nogginUri: noggin.location, summary: '', allowReply: false, skillName: 'status',
      collaboratorId: `agent:copilot/pending-${id}`, collaboratorName: '[status]', run: { origin: 'item', phase: 'starting' },
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    }) as NogginNotification;
    const picked = { x0: 350, x1: 550, y0: 200, y1: 224 };
    const entry = document.createElement('div');
    entry.getBoundingClientRect = () => rect(picked.x0, picked.y0, 200, 24);
    noteSkillLaunch('memory://another', entry);
    await show(card('r1'));
    expect(played.some((journey) => journey.about === 'card:r1')).toBe(false);

    ahead += 2000;
    noteSkillLaunch(noggin.location!, entry);
    await show(card('r1'), card('r2'));
    expect(played.find((journey) => journey.about === 'card:r2')!.arrive!.from!()!.source).toMatchObject(picked);
    expect(takeSkillLaunch(noggin.location)).toBeNull();
  });

  it('brings a chat\'s card in Pulse out of the heading it\'s under, and takes it back there', async () => {
    const { noggin, show } = await open([item('a', 'Alpha')], 'neuron', 'timeline');
    await act(async () => { await noggin.note({ by: AGENT, key: 'a', text: 'Looking' }); });
    ahead += 2000;
    played.length = 0;
    const heading = { x0: 20, x1: 100, y0: TOP + 2, y1: TOP + 18 };
    await show({
      id: 'q1', seq: 1, nogginUri: noggin.location, itemKey: 'a', summary: 'Keep it?', allowReply: true,
      collaboratorId: AGENT, collaboratorName: 'Pilot', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    } as NogginNotification);
    expect(about()).toEqual(['card:q1']);
    expect(played[0]!.arrive!.from!()!.source).toMatchObject(heading);

    ahead += 2000;
    await show();
    expect(about()).toEqual(['card:q1', 'card:q1']);
    expect(played[1]!.arrive!.box()).toMatchObject(heading);
  });

  it('links a finished item to the ones it frees', async () => {
    const { noggin } = await open([
      item('a', 'Alpha'), item('b', 'Beta', { after: ['a'] }), item('c', 'Gamma', { after: ['a', 'd'] }), item('d', 'Delta'),
    ]);
    await act(async () => { await noggin.done({ by: 'user', key: 'a' }); });
    // Gamma still waits for Delta.
    expect(about().filter((name) => name.startsWith('freed:'))).toEqual(['freed:b']);
    const { from, box, to } = played.find((journey) => journey.about === 'freed:b')!.arrive!;
    expect(from!()!.at[1]).toBe(TOP + ROW * 0.5);
    expect(to(box()!)[1]).toBe(TOP + ROW * 1.5);
  });

  it('sends a chat off the end of the list its new item is past', async () => {
    const many = Array.from({ length: 60 }, (_, i) => item(`m${i}`, `Idea ${i}`));
    const { noggin } = await open([...many, item('z', 'Last')]);
    await act(async () => { await noggin.note({ by: AGENT, key: 'm1', text: 'Looking' }); });
    ahead += 2000;
    await act(async () => { await noggin.note({ by: AGENT, key: 'z', text: 'Looking' }); });
    const { arrive } = played.at(-1)!;
    expect(arrive!.to(arrive!.box()!)[1]).toBe(HEIGHT - 4 + TOP);
  });

  it.each(['simple', 'neuron'] as const)('turns what the user typed into the new item (%s)', async (animations) => {
    const { noggin } = await open([item('a', 'Alpha')], animations);
    const field = screen.getByRole('textbox', { name: /add/i });
    await act(async () => { fireEvent.change(field, { target: { value: 'Typed here' } }); });
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    await act(async () => {});
    const added = noggin.items.find((i) => 'title' in i && i.title === 'Typed here')!;
    // The user goes nowhere: only their words do.
    expect(about()).toEqual([`item:${added.key}`]);
    expect(document.querySelector('.noggin-effect-ghost')).toHaveTextContent('Typed here');
    expect(document.querySelector('.noggin-item-enter-wash')).toBeNull();
  });

  it('puts what the user typed into the folded item it went in', async () => {
    const { noggin } = await open([item('a', 'Alpha'), item('b', 'Beta'), item('c', 'Child', { parentKey: 'b' })]);
    const beta = screen.getByText('Beta').closest<HTMLElement>('[data-item-key]')!;
    fireEvent.click(within(beta).getByRole('button', { name: 'Collapse' }));
    await userEvent.click(screen.getByText('Beta'));
    ahead += 2000;
    played.length = 0;
    const field = screen.getByRole('textbox', { name: 'Quick add item' });
    await act(async () => { fireEvent.change(field, { target: { value: 'Typed here' } }); });
    await userEvent.click(screen.getByRole('button', { name: 'Choose how to add' }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Add as child' }));
    const added = noggin.items.find((i) => 'title' in i && i.title === 'Typed here')!;
    expect(added.parentKey).toBe('b');
    expect(about()).toEqual([`item:${added.key}`]);
    expect(played[0]!.arrive!.box()).toMatchObject({ y0: TOP + ROW, y1: TOP + ROW * 2 });
  });

  it('grows a blank item out of the one the user added it from, not out of the one they changed last', async () => {
    const items = [item('a', 'Alpha'), item('b', 'Beta'), item('c', 'Gamma'), item('d', 'Delta')];
    for (const [command, newRow] of [['Add below', 2], ['Add above', 1]] as const) {
      const { noggin, unmount } = await open(items);
      await act(async () => { await noggin.note({ by: 'user', key: 'd', text: 'Mine' }); });
      await userEvent.click(screen.getByText('Beta'));
      const beta = screen.getByText('Beta').closest<HTMLElement>('[data-item-key]')!;
      await userEvent.click(within(beta).getByRole('button', { name: 'More actions' }));
      const add = await screen.findByRole('button', { name: command });
      ahead += 2000;
      played.length = 0;
      await userEvent.click(add);
      const added = noggin.items.find((i) => 'title' in i && i.title === '')!;
      await waitFor(() => expect(about()).toEqual([`item:${added.key}`]));
      const { from, box } = played[0]!.arrive!;
      const betaRow = command === 'Add below' ? 1 : 2;
      expect(from!()!.source).toMatchObject({ y0: TOP + ROW * betaRow, y1: TOP + ROW * (betaRow + 1) });
      expect(box()).toMatchObject({ y0: TOP + ROW * newRow, y1: TOP + ROW * (newRow + 1) });

      // The title the user types becomes the item's where it is. Changing it later is only a change.
      ahead += 2000;
      played.length = 0;
      const field = document.querySelector<HTMLInputElement>('.noggin-row-rename')!;
      fireEvent.change(field, { target: { value: 'Named' } });
      await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
      await waitFor(() => expect(about()).toEqual([`item:${added.key}`]));
      expect(played[0]!.replace).toBeDefined();
      unmount();
    }
  });

  it('closes a blank item up where it is when the user changes their mind, and takes them nowhere', async () => {
    const { noggin } = await open([item('a', 'Alpha'), item('b', 'Beta'), item('c', 'Gamma')]);
    await act(async () => { await noggin.note({ by: 'user', key: 'c', text: 'Mine' }); });
    await userEvent.click(screen.getByText('Beta'));
    const beta = screen.getByText('Beta').closest<HTMLElement>('[data-item-key]')!;
    await userEvent.click(within(beta).getByRole('button', { name: 'More actions' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Add below' }));
    const { key } = noggin.items.find((i) => 'title' in i && i.title === '')!;
    await waitFor(() => expect(document.querySelector('.noggin-row-rename')).not.toBeNull());
    ahead += 2000;
    played.length = 0;
    fireEvent.keyDown(document.querySelector('.noggin-row-rename')!, { key: 'Escape' });
    // The app takes a blank item away once it's not being named.
    await act(async () => { await noggin.delete({ by: 'user', key }); });
    await waitFor(() => expect(about()).toEqual([`item:${key}`]));
    expect(played[0]!.arrive).toBeUndefined();
    // What closes up is what they saw: the field, not an item without a title.
    expect(document.querySelector('.noggin-effect-ghost input')).not.toBeNull();
    expect(document.querySelector('.noggin-row-rename')).toBeNull();
  });

  it('grows the field for an item inside another out of that one, and turns it into the item', async () => {
    const { noggin } = await open([item('a', 'Alpha'), item('b', 'Beta')]);
    await userEvent.click(screen.getByText('Alpha'));
    const alpha = screen.getByText('Alpha').closest<HTMLElement>('[data-item-key]')!;
    await userEvent.click(within(alpha).getByRole('button', { name: 'More actions' }));
    const add = await screen.findByRole('button', { name: 'Add inside' });
    ahead += 2000;
    played.length = 0;
    await userEvent.click(add);
    const field = await screen.findByRole('textbox', { name: 'New child item title' });
    const shell = screen.getByTestId('noggin-phantom-child');
    expect(about()).toEqual(['adding:a']);
    const { from, box } = played[0]!.arrive!;
    expect(from!()!.source).toMatchObject({ y0: TOP, y1: TOP + ROW });
    expect(box()).toMatchObject({ y0: TOP + ROW, y1: TOP + ROW * 2 });
    expect(shell.style.clipPath).not.toBe('');
    // Nobody types blind.
    await act(async () => { fireEvent.input(field, { target: { value: 'Typed here' } }); });
    expect(shell.style.clipPath).toBe('');

    ahead += 2000;
    played.length = 0;
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    await act(async () => {});
    const added = noggin.items.find((i) => 'title' in i && i.title === 'Typed here')!;
    expect(about()).toEqual([`item:${added.key}`]);
    expect(played[0]!.replace!.box()).toMatchObject({ y0: TOP + ROW, y1: TOP + ROW * 2 });
    expect(document.querySelectorAll('.noggin-effect-ghost')).toHaveLength(1);
    act(() => { played.splice(0).forEach((journey) => journey.end()); });
    expect(document.querySelector('.noggin-effect-ghost')).toBeNull();
  });
});
