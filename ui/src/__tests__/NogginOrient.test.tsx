import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect, useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import type { Noggin } from '@noggin/engine';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { CollaboratorPresenceProvider } from '../collaboratorPresence';
import type { LiveCollaboratorActivity } from '../activity';
import { NogginTree } from '../NogginTree';
import { isInternalTreeDragActive } from '../internal/attachments';
import { startOfLocalDay } from '../internal/orientView';
import { NogginSettingsProvider } from '../settings';
import { projectTree } from '../treeOps';
import { mockActions } from './helpers/mockActions';

const location = 'memory://orient-view';
const opened: Noggin[] = [];

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterEach(async () => {
  for (const noggin of opened.splice(0)) await noggin.dispose();
  vi.unstubAllGlobals();
});

function settingsStore() {
  const values = new Map<string, string>();
  const storage: Storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
    clear: () => { values.clear(); },
    key: (index) => Array.from(values.keys())[index] ?? null,
    get length() { return values.size; },
  };
  return createBrowserSettingsStore({ storage });
}

const THREE_DAYS_MS = 3 * 86_400_000;

async function setup(initialView = 'orient', { fillSecondStream = false } = {}) {
  // Each change gets its own time, so the order streams were last active in is certain.
  let clock = Date.now() - 1_000;
  const noggin = await openMemoryNoggin({ now: () => new Date(clock += 1) });
  opened.push(noggin);
  const store = settingsStore();
  await store.set('tree.view', initialView, location);

  const rootB = (await noggin.add({ by: 'user', title: 'Orientation view' })).targetKey!;
  await noggin.edit({ by: 'user', key: rootB, status: 'in_progress' });
  if (fillSecondStream) {
    await noggin.add({ by: 'user', title: 'Sketch the layout', placement: { kind: 'into', anchor: rootB } });
  }

  const pausedItem = (await noggin.add({ by: 'user', title: 'Parked side quest' })).targetKey!;
  await noggin.edit({ by: 'user', key: pausedItem, paused: true });

  // Finished too long ago to still be listed as a stream.
  clock -= THREE_DAYS_MS;
  const doneItem = (await noggin.add({ by: 'user', title: 'Shipped feature' })).targetKey!;
  await noggin.done({ by: 'user', key: doneItem });
  clock += THREE_DAYS_MS;

  // Touch rootA last so it is the most recently active stream (selected by default).
  const rootA = (await noggin.add({ by: 'user', title: 'Markdown plans' })).targetKey!;
  await noggin.edit({ by: 'user', key: rootA, status: 'in_progress' });
  const activeLeaf = (await noggin.add({ by: 'user', title: 'Pressure test', placement: { kind: 'into', anchor: rootA } })).targetKey!;
  await noggin.edit({ by: 'user', key: activeLeaf, status: 'in_progress' });
  await noggin.note({ by: 'user', key: activeLeaf, text: 'First note line\nSecond line' });

  const blocker = (await noggin.add({ by: 'user', title: 'Build parser', placement: { kind: 'into', anchor: rootA } })).targetKey!;
  const waiter = (await noggin.add({ by: 'user', title: 'Run tests', placement: { kind: 'into', anchor: rootA } })).targetKey!;
  await noggin.edit({ by: 'user', key: waiter, addPrerequisites: [blocker] });

  const actions = mockActions({ noggin });
  const onSelect = vi.fn();
  const onOpenDetails = vi.fn();
  function ControlledOrient() {
    const [selectedId, setSelectedId] = useState<string | null>(null);
    return (
      <NogginSettingsProvider store={store}>
        <NogginTree
          fileId={location}
          nodes={projectTree(noggin)}
          selectedId={selectedId}
          actions={actions}
          onSelect={(id) => {
            setSelectedId(id);
            onSelect(id);
          }}
          onOpenDetails={onOpenDetails}
          listWidth={800}
          listHeight={600}
        />
      </NogginSettingsProvider>
    );
  }
  const result = render(<ControlledOrient />);

  return { ...result, noggin, store, onSelect, onOpenDetails, rootA, activeLeaf, blocker, rootB, pausedItem, doneItem };
}

async function renderOrient(noggin: Noggin, fileId: string) {
  const store = settingsStore();
  await store.set('tree.view', 'orient', fileId);
  return render(
    <NogginSettingsProvider store={store}>
      <NogginTree
        fileId={fileId}
        nodes={projectTree(noggin)}
        actions={mockActions({ noggin })}
        onSelect={() => {}}
        listWidth={800}
        listHeight={600}
      />
    </NogginSettingsProvider>,
  );
}

/** The arrow that opens and closes a stream, if it has anything inside. */
function arrowOf(option: Element): Element | null {
  return option.querySelector('.noggin-orient-roster-arrow');
}

/** Names of the collaborators whose icons are on a row or heading. */
function iconsIn(el: Element): (string | null)[] {
  return Array.from(el.querySelectorAll('.noggin-orient-actor'), (icon) => icon.getAttribute('aria-label'));
}

describe('NogginOrient', () => {
  it('shows the stream roster with most recently active open by default, keeps parent-child hierarchy in the Left Margin Gutter, and shows literal first note line on Now', async () => {
    const user = userEvent.setup();
    const { onSelect, rootB } = await setup('orient');

    const roster = screen.getByRole('listbox', { name: 'Streams' });
    const options = within(roster).getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveAttribute('aria-expanded', 'true');
    expect(options[0]).toHaveAccessibleName('Markdown plans');
    expect(options[1]).toHaveAccessibleName('Orientation view');

    // Other & backlog is a collapsible peer section to the day groups, collapsed while a stream is active.
    const backlogGroup = within(roster).getByRole('group', { name: 'Other & backlog' });
    const backlogHeader = within(backlogGroup).getByRole('button', { name: /Other & backlog/ });
    expect(backlogHeader).toHaveAttribute('aria-expanded', 'false');
    expect(backlogHeader).toHaveTextContent('1 paused');

    // Stage renders one unified list with Now / Next margin labels and ONLY the selected stream.
    const list = screen.getAllByRole('list', { name: 'Stream items' })[0]!;
    const nowRow = within(list).getByText('Pressure test').closest('[data-orient-role="now"]') as HTMLElement;
    expect(nowRow).not.toBeNull();
    expect(within(list).getByText('First note line')).toBeInTheDocument();
    expect(within(list).queryByText('Orientation view')).toBeNull();

    const nextRow = within(list).getByText('Build parser').closest('[data-orient-role="next"]') as HTMLElement;
    expect(nextRow).not.toBeNull();
    expect(within(nextRow).getByText('unblocks 1')).toBeInTheDocument();

    const waitingRow = within(list).getByText('Run tests').closest('[data-orient-role="waiting"]') as HTMLElement;
    expect(within(waitingRow).getByText('waiting on 4.2')).toHaveAttribute('title', 'Waiting on 4.2 Build parser');

    // The heading is labeled for the whole stream, then the groups inside for Active, Next, and Waiting.
    const labels = Array.from(list.querySelectorAll('.noggin-orient-gutter-label')).map((el) => el.textContent).filter(Boolean);
    expect(labels).toEqual(['Active', 'Active', 'Next', 'Waiting']);

    // A stream with nothing inside has no arrow. Clicking or pressing Enter on it selects it.
    expect(arrowOf(options[1]!)).toBeNull();
    expect(options[1]).not.toHaveAttribute('aria-expanded');
    await user.click(options[1]!);
    expect(onSelect).toHaveBeenLastCalledWith(rootB);
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    onSelect.mockClear();
    options[1]!.focus();
    await user.keyboard('{Enter}{ArrowRight}');
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(rootB);
    expect(options[1]).not.toHaveAttribute('aria-expanded');
    expect(options[0]).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Build parser')).toBeInTheDocument();

    // Expanding Other & backlog opens its peer group content showing Recent before Paused.
    await user.click(backlogHeader);
    expect(backlogHeader).toHaveAttribute('aria-expanded', 'true');
    const backlogList = within(backlogGroup).getByRole('list', { name: 'Stream items' });
    expect(within(backlogList).getByText('Shipped feature').closest('[data-orient-role="recent"]')).not.toBeNull();
    expect(within(backlogList).getByText('Parked side quest').closest('[data-orient-role="paused"]')).not.toBeNull();
    const backlogLabels = Array.from(backlogList.querySelectorAll('.noggin-orient-gutter-label')).map((el) => el.textContent).filter(Boolean);
    expect(backlogLabels).toEqual(['Done', 'Paused']);
  });

  it('keeps the stream item interactive when folded, and labeled whether it is open or folded', async () => {
    const user = userEvent.setup();
    const { rootA, onOpenDetails, onSelect } = await setup('orient');
    const wave = screen.getByRole('option', { name: 'Markdown plans' });
    const title = screen.getByText('Markdown plans');
    const headingLabel = () => title.closest('.noggin-orient-roster-row')!.querySelector('.noggin-orient-gutter-label');
    expect(headingLabel()).toHaveTextContent('Active');
    expect(screen.getByText('Pressure test').closest('.noggin-orient-gutter-row')).toHaveTextContent('Active');

    // The arrow opens and closes without selecting; the stream icon selects without opening or closing.
    await user.click(arrowOf(wave)!);
    expect(screen.queryByText('Pressure test')).toBeNull();
    expect(headingLabel()).toHaveTextContent('Active');
    expect(onSelect).not.toHaveBeenCalled();
    await user.click(wave.querySelector('.noggin-icon-stream')!);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(rootA);
    expect(wave).toHaveAttribute('aria-expanded', 'false');

    await user.dblClick(title);
    expect(onSelect).toHaveBeenCalledWith(rootA);
    expect(onOpenDetails).toHaveBeenCalledWith(rootA);
    expect(wave).toHaveAttribute('aria-expanded', 'false');
    await user.pointer({ keys: '[MouseRight]', target: title });
    const card = await screen.findByRole('dialog', { name: 'Item actions' });
    expect(within(card).getByTitle('Markdown plans')).toBeInTheDocument();
    expect(wave).toHaveAttribute('aria-expanded', 'false');
  });

  it('collapses a role group to its label and count in one stream, keeps focus on it, and remembers it across views', async () => {
    const user = userEvent.setup();
    await setup('orient', { fillSecondStream: true });

    const list = () => screen.getAllByRole('list', { name: 'Stream items' })[0]!;
    const toggle = (name: string) => within(list()).getByRole('button', { name });
    expect(toggle('Next')).toHaveAttribute('aria-expanded', 'true');

    await user.click(toggle('Next'));
    expect(within(list()).queryByText('Build parser')).toBeNull();
    expect(within(list()).getByText('Pressure test')).toBeInTheDocument();
    expect(toggle('Next')).toHaveAttribute('aria-expanded', 'false');
    expect(toggle('Next').closest('[role="listitem"]')).toHaveTextContent('Next1');
    expect(toggle('Next')).toHaveFocus();

    // Other streams keep their own groups open.
    await user.click(arrowOf(screen.getAllByRole('option')[1]!)!);
    const second = screen.getAllByRole('list', { name: 'Stream items' })[1]!;
    expect(within(second).getByRole('button', { name: 'Next' })).toHaveAttribute('aria-expanded', 'true');

    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Natural' }));
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Orient' }));
    expect(toggle('Next')).toHaveAttribute('aria-expanded', 'false');

    toggle('Next').focus();
    await user.keyboard('{Enter}');
    expect(within(list()).getByText('Build parser')).toBeInTheDocument();
    expect(toggle('Next')).toHaveFocus();
  });
  it('auto-hides the roster when only one stream exists and backlog is empty', async () => {
    const noggin = await openMemoryNoggin();
    opened.push(noggin);
    const store = settingsStore();
    await store.set('tree.view', 'orient', location);

    const solo = (await noggin.add({ by: 'user', title: 'Solo track' })).targetKey!;
    await noggin.edit({ by: 'user', key: solo, status: 'in_progress' });

    render(
      <NogginSettingsProvider store={store}>
        <NogginTree
          fileId={location}
          nodes={projectTree(noggin)}
          actions={mockActions({ noggin })}
          onSelect={() => {}}
          listWidth={800}
          listHeight={600}
        />
      </NogginSettingsProvider>,
    );

    expect(screen.queryByRole('listbox', { name: 'Streams' })).toBeNull();
    const soloHeader = document.querySelector('.noggin-orient-solo-header') as HTMLElement;
    expect(soloHeader).not.toBeNull();
    expect(soloHeader.querySelector('.noggin-icon-stream svg')).not.toBeNull();
    expect(soloHeader).toHaveTextContent('Solo track');
    expect(screen.getAllByText('Solo track')).toHaveLength(1);
    const list = screen.getByRole('list', { name: 'Stream items' });
    expect(within(list).getByText('Solo track').closest('[data-orient-role="now"]')).not.toBeNull();
  });

  it('shows the stream icon designator on stream anchor rows in Natural, Flow, and Pulse views', async () => {
    const user = userEvent.setup();
    await setup('natural');

    // In Natural view, both active stream anchors (Markdown plans, Orientation view)
    // carry the stream icon; leaves and inactive branches do not.
    const anchorRow = screen.getByText('Markdown plans').closest('.noggin-row') as HTMLElement;
    expect(anchorRow.querySelector('.stream-icon .noggin-icon-stream svg')).not.toBeNull();
    const leafRow = screen.getByText('Pressure test').closest('.noggin-row') as HTMLElement;
    expect(leafRow.querySelector('.stream-icon')).toBeNull();
    const pausedRow = screen.getByText('Parked side quest').closest('.noggin-row') as HTMLElement;
    expect(pausedRow.querySelector('.stream-icon')).toBeNull();

    // In Flow view, stream anchor rows carry the stream icon too.
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Flow' }));
    const flowAnchorRows = screen.getAllByText('Markdown plans').map((el) => el.closest('.noggin-row') as HTMLElement);
    expect(flowAnchorRows.length).toBeGreaterThan(0);
    for (const row of flowAnchorRows) {
      expect(row.querySelector('.stream-icon .noggin-icon-stream svg')).not.toBeNull();
    }
    const flowLeafRow = screen.getByText('Pressure test').closest('.noggin-row') as HTMLElement;
    expect(flowLeafRow.querySelector('.stream-icon')).toBeNull();

    // In Pulse view, stream anchor rows also carry the stream icon (leaves do not).
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Pulse' }));
    const pulseAnchorRows = screen.getAllByText('Markdown plans').map((el) => el.closest('.noggin-row') as HTMLElement);
    expect(pulseAnchorRows.length).toBeGreaterThan(0);
    for (const row of pulseAnchorRows) {
      expect(row.querySelector('.stream-icon .noggin-icon-stream svg')).not.toBeNull();
    }
    const pulseLeafRows = screen.getAllByText('Pressure test').map((el) => el.closest('.noggin-row') as HTMLElement);
    for (const row of pulseLeafRows) {
      expect(row.querySelector('.stream-icon')).toBeNull();
    }
  });

  it('single-click selects only; the filter button in its actions scopes to that node and hides the roster', async () => {
    const user = userEvent.setup();
    const { onSelect, activeLeaf } = await setup('orient');

    const list = screen.getAllByRole('list', { name: 'Stream items' })[0]!;
    const leafRow = within(list).getByText('Pressure test').closest('[role="button"]') as HTMLElement;

    // Single click selects without scoping
    await user.click(leafRow);
    expect(onSelect).toHaveBeenCalledWith(activeLeaf);
    expect(screen.queryByRole('button', { name: 'Clear item filter' })).toBeNull();
    expect(within(list).getByText('Build parser')).toBeInTheDocument();

    // Its filter button scopes to activeLeaf, hides roster & sibling Next items
    await user.click(within(leafRow).getByRole('button', { name: 'More actions' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Item actions' })).getByRole('button', { name: 'Filter to this item' }));
    expect(screen.queryByRole('listbox', { name: 'Streams' })).toBeNull();
    expect(screen.queryByText('Build parser')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Clear item filter' }).length).toBeGreaterThan(0);

    await user.click(screen.getAllByRole('button', { name: 'Clear item filter' })[0]!);
    expect(screen.getByRole('listbox', { name: 'Streams' })).toBeInTheDocument();
    expect(screen.getByText('Build parser')).toBeInTheDocument();
  });

  it('its actions open details, reveal in Natural view, and double-click opens details', async () => {
    const user = userEvent.setup();
    const { store, onSelect, onOpenDetails, activeLeaf, blocker } = await setup('orient');

    const activeRow = screen.getByText('Pressure test').closest('[role="button"]') as HTMLElement;
    await user.dblClick(activeRow);
    expect(onOpenDetails).toHaveBeenCalledWith(activeLeaf);

    const blockerRow = screen.getByText('Build parser').closest('[role="button"]') as HTMLElement;
    await user.click(blockerRow);
    await user.click(within(blockerRow).getByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('button', { name: 'Open details' }));
    expect(onOpenDetails).toHaveBeenCalledWith(blocker);

    await user.click(within(blockerRow).getByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('button', { name: 'Show in Natural' }));
    expect(onSelect).toHaveBeenCalledWith(blocker);
    expect(store.get('tree.view', location)).toBe('natural');
  });

  it('respects the item.titlePrefix setting (path, position, key, none) before each item title', async () => {
    const { store, activeLeaf, blocker } = await setup('orient');

    const list = screen.getAllByRole('list', { name: 'Stream items' })[0]!;
    expect(within(list).getByText('4.1')).toBeInTheDocument();

    await store.set('item.titlePrefix', 'key', location);
    expect(await within(list).findByText(activeLeaf)).toBeInTheDocument();
    expect(within(list).getByText(blocker)).toBeInTheDocument();

    await store.set('item.titlePrefix', 'position', location);
    expect(within(list).queryByText(activeLeaf)).toBeNull();
    expect(within(list).getAllByText('1').length).toBeGreaterThan(0);

    await store.set('item.titlePrefix', 'none', location);
    expect(within(list).queryByText('4.1')).toBeNull();
    expect(within(list).queryByText(activeLeaf)).toBeNull();
  });

  it('switches into Orient from the toolbar and jumps to Pulse via Pulse →', async () => {
    const user = userEvent.setup();
    const { store } = await setup('natural');

    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Orient' }));
    expect(store.get('tree.view', location)).toBe('orient');
    expect(screen.getByRole('region', { name: 'Orientation' })).toBeInTheDocument();

    const roster = screen.getByRole('listbox', { name: 'Streams' });
    await user.click(within(roster).getByRole('button', { name: /Other & backlog/ }));
    await user.click(screen.getByRole('button', { name: 'Pulse →' }));
    expect(store.get('tree.view', location)).toBe('timeline');
  });

  it('keeps Next, Waiting, and Paused under one shared parent hierarchy in outline order with compacted scaffold rows', async () => {
    const noggin = await openMemoryNoggin();
    opened.push(noggin);
    const store = settingsStore();
    await store.set('tree.view', 'orient', location);

    const root = (await noggin.add({ by: 'user', title: 'Plan as Noggin' })).targetKey!;
    const phase0 = (await noggin.add({ by: 'user', title: 'Phase 0', placement: { kind: 'into', anchor: root } })).targetKey!;
    const p0Child = (await noggin.add({ by: 'user', title: 'Parser spike', placement: { kind: 'into', anchor: phase0 } })).targetKey!;
    const phase1 = (await noggin.add({ by: 'user', title: 'Phase 1', placement: { kind: 'into', anchor: root } })).targetKey!;
    const p1Child = (await noggin.add({ by: 'user', title: 'Item description', placement: { kind: 'into', anchor: phase1 } })).targetKey!;

    const w1 = (await noggin.add({ by: 'user', title: 'Waiter 1', placement: { kind: 'into', anchor: root } })).targetKey!;
    const w2 = (await noggin.add({ by: 'user', title: 'Waiter 2', placement: { kind: 'into', anchor: root } })).targetKey!;
    await noggin.edit({ by: 'user', key: w1, addPrerequisites: [p1Child, phase0, p0Child] });
    await noggin.edit({ by: 'user', key: w2, addPrerequisites: [p1Child, phase1] });

    const grp = (await noggin.add({ by: 'user', title: 'Later container', placement: { kind: 'into', anchor: root } })).targetKey!;
    const pausedFirst = (await noggin.add({ by: 'user', title: 'Paused first', placement: { kind: 'into', anchor: grp } })).targetKey!;
    await noggin.edit({ by: 'user', key: pausedFirst, paused: true });
    const pausedSecond = (await noggin.add({ by: 'user', title: 'Paused second', placement: { kind: 'into', anchor: grp } })).targetKey!;
    await noggin.edit({ by: 'user', key: pausedSecond, paused: true });

    const user = userEvent.setup();
    function ControlledTree() {
      const [selectedId, setSelectedId] = useState<string | null>(null);
      return (
        <NogginSettingsProvider store={store}>
          <NogginTree
            fileId={location}
            nodes={projectTree(noggin)}
            selectedId={selectedId}
            actions={mockActions({ noggin })}
            onSelect={setSelectedId}
            listWidth={800}
            listHeight={600}
          />
        </NogginSettingsProvider>
      );
    }
    render(<ControlledTree />);

    expect(screen.queryByRole('listbox', { name: 'Streams' })).toBeNull();

    // Shared root scaffold appears ONCE above the Next phases and the Waiting and Paused groups!
    const list = screen.getByRole('list', { name: 'Stream items' });
    expect(within(list).getAllByText('Plan as Noggin')).toHaveLength(1);
    const listText = list.textContent ?? '';
    expect(listText.indexOf('Phase 0')).toBeLessThan(listText.indexOf('Parser spike'));
    expect(listText.indexOf('Parser spike')).toBeLessThan(listText.indexOf('Phase 1'));
    expect(listText.indexOf('Phase 1')).toBeLessThan(listText.indexOf('Item description'));
    expect(listText.indexOf('Item description')).toBeLessThan(listText.indexOf('Later container'));
    expect(listText.indexOf('Paused first')).toBeLessThan(listText.indexOf('Paused second'));

    // Gutter prints each label once across the unified tree.
    const labels = Array.from(list.querySelectorAll('.noggin-orient-gutter-label')).map((el) => el.textContent).filter(Boolean);
    expect(labels).toEqual(['Next', 'Waiting', 'Paused']);
    expect(within(list).getAllByText(/^waiting on/).map((el) => el.textContent)).toEqual(['waiting on 3 items', 'waiting on 1.2.1, 1.2']);

    const singleScaffoldRow = within(list).getByText('Plan as Noggin').closest('.noggin-slice-row') as HTMLElement;
    expect(within(singleScaffoldRow).queryByRole('group', { name: 'Recommended actions' })).toBeNull();
    await user.click(singleScaffoldRow);
    expect(within(singleScaffoldRow).getByRole('group', { name: 'Recommended actions' })).toBeInTheDocument();
  });

  it('shows the same actions from a selected Orient row and on right-click', async () => {
    const user = userEvent.setup();
    await setup('orient');

    const blockerRow = screen.getByText('Build parser').closest('.noggin-slice-row') as HTMLElement;
    await user.click(blockerRow);
    const openers = [
      () => user.click(within(blockerRow).getByRole('button', { name: 'More actions' })),
      () => user.pointer({ keys: '[MouseRight]', target: blockerRow }),
    ];
    for (const open of openers) {
      await open();
      const card = screen.getByRole('dialog', { name: 'Item actions' });
      expect(within(card).getByRole('button', { name: 'Open details' })).toBeInTheDocument();
      expect(within(card).getByRole('button', { name: 'Filter to this item' })).toBeInTheDocument();
      expect(within(card).getByRole('group', { name: 'Set state' })).toBeInTheDocument();
      // Orient has its own order, so nothing there can be moved.
      expect(within(card).queryByRole('group', { name: 'Move' })).toBeNull();

      // Right-clicking inside it doesn't reach the row behind it.
      await user.pointer({ keys: '[MouseRight]', target: card });
      expect(screen.getAllByRole('dialog')).toEqual([card]);

      // Running something from it closes it.
      await user.click(within(card).getByRole('button', { name: 'Copy item key' }));
      expect(screen.queryByRole('dialog')).toBeNull();
    }

    // Gated Mark done dialog fires from Orient's StateButtons when an item has open subitems.
    const gateLocation = `${location}-gate`;
    const noggin = await openMemoryNoggin();
    opened.push(noggin);
    const gateStore = settingsStore();
    await gateStore.set('tree.view', 'orient', gateLocation);
    const parent = (await noggin.add({ by: 'user', title: 'Parent with open child' })).targetKey!;
    await noggin.edit({ by: 'user', key: parent, status: 'in_progress' });
    await noggin.add({ by: 'user', title: 'Open child', placement: { kind: 'into', anchor: parent } });

    const gateRender = render(
      <NogginSettingsProvider store={gateStore}>
        <NogginTree
          fileId={gateLocation}
          nodes={projectTree(noggin)}
          selectedId={parent}
          actions={mockActions({ noggin })}
          onSelect={() => {}}
          listWidth={800}
          listHeight={600}
        />
      </NogginSettingsProvider>,
    );

    const list = within(gateRender.container).getByRole('list', { name: 'Stream items' });
    const parentRow = within(list).getByText('Parent with open child').closest('.noggin-slice-row') as HTMLElement;
    await user.click(within(parentRow).getByRole('button', { name: /^Done$/ }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('marks the connected stream and keeps its collaborator on the merged row', async () => {
    const user = userEvent.setup();
    let clock = Date.now() - THREE_DAYS_MS;
    const noggin = await openMemoryNoggin({ now: () => new Date(clock) });
    opened.push(noggin);
    const store = settingsStore();
    await store.set('tree.view', 'orient', location);

    const recentDoneKey = (await noggin.add({
      by: 'agent:copilot/sess-orient',
      byName: 'Planner chat',
      title: 'Send invites',
    })).targetKey!;
    await noggin.done({
      by: 'agent:copilot/sess-orient',
      byName: 'Planner chat',
      key: recentDoneKey,
    });
    clock = Date.now();
    await noggin.note({ by: 'agent:copilot/sess-orient', byName: 'Planner chat', key: recentDoneKey, text: 'All sent' });

    const otherStreamKey = (await noggin.add({
      by: 'agent:copilot/sess-other',
      byName: 'Other chat',
      title: 'Other stream',
    })).targetKey!;
    await noggin.edit({
      by: 'agent:copilot/sess-other',
      byName: 'Other chat',
      key: otherStreamKey,
      status: 'in_progress',
    });

    const branchKey = (await noggin.add({
      by: 'agent:copilot/sess-plan',
      byName: 'plan: Birthday Party',
      title: 'Birthday Party',
    })).targetKey!;
    await noggin.edit({
      by: 'agent:copilot/sess-plan',
      byName: 'plan: Birthday Party',
      key: branchKey,
      status: 'in_progress',
    });

    render(
      <CollaboratorPresenceProvider
        presence={null}
        connectedSession={{ collaboratorId: 'agent:copilot/sess-plan', title: 'plan: Birthday Party' }}
      >
        <NogginSettingsProvider store={store}>
          <NogginTree
            fileId={location}
            nodes={projectTree(noggin)}
            actions={mockActions({ noggin })}
            onSelect={() => {}}
            listWidth={800}
            listHeight={600}
          />
        </NogginSettingsProvider>
      </CollaboratorPresenceProvider>,
    );

    const roster = screen.getByRole('listbox', { name: 'Streams' });
    const streamRow = within(roster).getByRole('option', { name: /Birthday Party/ });
    // Connected stream icon shows the connected plug overlay; unrelated stream does not.
    expect(streamRow).toHaveAttribute('data-connected', 'true');
    expect(streamRow.querySelector('.noggin-connected-badge .noggin-connected-plug')).not.toBeNull();
    const otherRow = within(roster).getByRole('option', { name: /Other stream/ });
    expect(otherRow).not.toHaveAttribute('data-connected');
    expect(otherRow.querySelector('.noggin-connected-badge')).toBeNull();

    const streamIcons = () => iconsIn(streamRow.closest('.noggin-orient-roster-row')!);
    expect(streamIcons()).toEqual(['plan: Birthday Party']);
    const streamItem = streamRow.closest('.noggin-orient-accordion-item') as HTMLElement;
    const list = within(streamItem).getByRole('list', { name: 'Stream items' });
    expect(iconsIn(within(list).getByText('Birthday Party').closest('.noggin-slice-row')!)).toEqual(['plan: Birthday Party']);

    const backlogGroup = within(roster).getByRole('group', { name: 'Other & backlog' });
    const backlogHeader = within(backlogGroup).getByRole('button', { name: /Other & backlog/ });
    expect(backlogHeader).toHaveTextContent('1 done');
    expect(iconsIn(backlogHeader)).toEqual(['Planner chat']);
    await user.click(backlogHeader);
    expect(iconsIn(backlogHeader)).toEqual([]);
    const backlogList = within(backlogGroup).getByRole('list', { name: 'Stream items' });
    expect(iconsIn(within(backlogList).getByText('Send invites').closest('.noggin-slice-row')!)).toEqual(['Planner chat']);
  });

  it("shows a collaborator's icon once: on the item it touched last, or on the closest heading above it", async () => {
    const user = userEvent.setup();
    let clock = Date.now();
    const noggin = await openMemoryNoggin({ now: () => new Date(clock += 1) });
    opened.push(noggin);
    const store = settingsStore();
    await store.set('tree.view', 'orient', location);
    const by = 'agent:copilot/builder';
    const add = async (title: string, anchor?: string) => (await noggin.add({
      by, title, ...(anchor ? { placement: { kind: 'into' as const, anchor } } : {}),
    })).targetKey!;

    const root = await add('Combine people');
    await noggin.edit({ by, key: root, status: 'in_progress' });
    const done = await add('Release it', root);
    await noggin.done({ by, key: done });
    await noggin.done({ by, key: await add('Build the tool', root) });
    const next = await add('Send labels', root);
    const waiting = await add('Check the site', root);
    await noggin.edit({ by, key: waiting, addPrerequisites: [next] });
    const insideWaiting = await add('Check the links', waiting);
    await noggin.note({ by, key: next, text: 'Up next' });

    let read: (key: string) => void = () => {};
    function LiveTree() {
      const [, refresh] = useState(0);
      const [presence, setPresence] = useState<ReadonlyMap<string, LiveCollaboratorActivity>>(new Map());
      read = (key) => {
        const at = new Date(clock += 1).toISOString();
        setPresence(new Map([[by, { lastActivityAt: at, reading: { nogginUri: noggin.location, key, at } }]]));
      };
      useEffect(() => {
        const sub = noggin.onDidChange(() => refresh((n) => n + 1));
        return () => sub.dispose();
      }, []);
      return (
        <CollaboratorPresenceProvider presence={presence}>
        <NogginSettingsProvider store={store}>
          <NogginTree
            fileId={location}
            nodes={projectTree(noggin)}
            actions={mockActions({ noggin })}
            onSelect={() => {}}
            listWidth={800}
            listHeight={600}
          />
        </NogginSettingsProvider>
        </CollaboratorPresenceProvider>
      );
    }
    const { container } = render(<LiveTree />);
    const orient = () => container.querySelector('.noggin-orient')!;
    const onlyIcon = () => {
      const icons = orient().querySelectorAll('.noggin-orient-actor');
      expect(icons).toHaveLength(1);
      return icons[0]!;
    };

    expect(onlyIcon().closest('.noggin-slice-row')).toHaveTextContent('Send labels');

    // Orient doesn't list what's inside a waiting item, so the icon goes to the waiting item's row.
    act(() => read(insideWaiting));
    expect(onlyIcon().closest('.noggin-slice-row')).toHaveTextContent('Check the site');
    // The stream's own item has a row until something inside it is active, then only the heading.
    act(() => read(root));
    expect(onlyIcon().closest('.noggin-slice-row')).toHaveTextContent('Combine people');
    await act(() => noggin.edit({ by, key: next, status: 'in_progress' }));
    expect(onlyIcon().closest('.noggin-slice-row')).toHaveTextContent('Send labels');
    act(() => read(root));
    expect(onlyIcon().closest('.noggin-orient-solo-header')).toHaveTextContent('Combine people');

    act(() => read(done));
    expect(onlyIcon().closest('.noggin-slice-row')).toHaveTextContent('Release it');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onlyIcon().closest('.noggin-orient-gutter-row.is-collapsed')).toHaveAttribute('data-orient-role', 'recent');

    // A search that leaves the item out leaves its icon out too.
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search items' }), { target: { value: 'Send labels' } });
    expect(orient().querySelectorAll('.noggin-orient-actor')).toHaveLength(0);
  });

  it('caps the stream roster at 6 with +N more expansion and enables scrolling only at 12+ items', async () => {
    const user = userEvent.setup();

    // 8 active streams (no backlog) -> shows 6 + "+2 more"; expanded (8 < 12) stays non-scrollable.
    const noggin8 = await openMemoryNoggin();
    opened.push(noggin8);
    const store8 = settingsStore();
    await store8.set('tree.view', 'orient', `${location}-8`);
    for (let i = 1; i <= 8; i++) {
      const k = (await noggin8.add({ by: 'user', title: `Stream ${i}` })).targetKey!;
      await noggin8.edit({ by: 'user', key: k, status: 'in_progress' });
    }

    const r8 = render(
      <NogginSettingsProvider store={store8}>
        <NogginTree
          fileId={`${location}-8`}
          nodes={projectTree(noggin8)}
          actions={mockActions({ noggin: noggin8 })}
          onSelect={() => {}}
          listWidth={800}
          listHeight={600}
        />
      </NogginSettingsProvider>,
    );

    const roster8 = screen.getByRole('listbox', { name: 'Streams' });
    expect(within(roster8).getAllByRole('option')).toHaveLength(6);
    expect(roster8).not.toHaveClass('is-scrollable');
    const moreBtn8 = within(roster8).getByRole('button', { name: '+2 more' });
    await user.click(moreBtn8);
    expect(within(roster8).getAllByRole('option')).toHaveLength(8);
    expect(roster8).not.toHaveClass('is-scrollable');
    expect(within(roster8).getByRole('button', { name: 'Show fewer' })).toBeInTheDocument();
    r8.unmount();

    // 12 active streams -> collapsed (6) not scrollable; expanded (12 >= 12) becomes scrollable.
    const noggin12 = await openMemoryNoggin();
    opened.push(noggin12);
    const store12 = settingsStore();
    await store12.set('tree.view', 'orient', `${location}-12`);
    for (let i = 1; i <= 12; i++) {
      const k = (await noggin12.add({ by: 'user', title: `Track ${i}` })).targetKey!;
      await noggin12.edit({ by: 'user', key: k, status: 'in_progress' });
    }

    render(
      <NogginSettingsProvider store={store12}>
        <NogginTree
          fileId={`${location}-12`}
          nodes={projectTree(noggin12)}
          actions={mockActions({ noggin: noggin12 })}
          onSelect={() => {}}
          listWidth={800}
          listHeight={600}
        />
      </NogginSettingsProvider>,
    );

    const roster12 = screen.getByRole('listbox', { name: 'Streams' });
    expect(within(roster12).getAllByRole('option')).toHaveLength(6);
    expect(roster12).not.toHaveClass('is-scrollable');
    await user.click(within(roster12).getByRole('button', { name: '+6 more' }));
    expect(within(roster12).getAllByRole('option')).toHaveLength(12);
    expect(roster12).toHaveClass('is-scrollable');
  });

  it('limits each day to 6 streams on its own, with its own +N more', async () => {
    const user = userEvent.setup();
    let clock = startOfLocalDay(Date.now()) - 3 * 86_400_000;
    const noggin = await openMemoryNoggin({ now: () => new Date(clock += 1) });
    opened.push(noggin);
    await noggin.add({ by: 'user', title: 'Older', status: 'in_progress' });
    clock = startOfLocalDay(Date.now()) - 60_000;
    for (let i = 1; i <= 7; i++) await noggin.add({ by: 'user', title: `Active ${i}`, status: 'in_progress' });
    clock = Date.now();
    for (let i = 1; i <= 8; i++) await noggin.add({ by: 'user', title: `Finished ${i}`, status: 'done' });
    await renderOrient(noggin, `${location}-more-by-day`);

    const group = (name: string) => within(screen.getByRole('group', { name }));
    expect(group('Today').getAllByRole('option')).toHaveLength(6);
    expect(group('Yesterday').getAllByRole('option')).toHaveLength(6);
    // Other days being full doesn't hide this one's only stream.
    expect(group('Earlier').getAllByRole('option')).toHaveLength(1);
    expect(group('Earlier').queryByRole('button', { name: /more$/ })).toBeNull();

    await user.click(group('Today').getByRole('button', { name: '+2 more' }));
    expect(group('Today').getAllByRole('option')).toHaveLength(8);
    expect(group('Yesterday').getAllByRole('option')).toHaveLength(6);

    await user.click(group('Yesterday').getByRole('button', { name: '+1 more' }));
    await user.click(group('Today').getByRole('button', { name: 'Show fewer' }));
    expect(group('Today').getAllByRole('option')).toHaveLength(6);
    expect(group('Yesterday').getAllByRole('option')).toHaveLength(7);
  });

  it('shows the 4 latest Done items with +N more done, and counts them all', async () => {
    const user = userEvent.setup();
    let clock = Date.now() - 1_000;
    const noggin = await openMemoryNoggin({ now: () => new Date(clock += 1) });
    opened.push(noggin);
    const root = (await noggin.add({ by: 'user', title: 'Big stream', status: 'in_progress' })).targetKey!;
    for (let i = 1; i <= 6; i++) {
      await noggin.add({ by: 'user', title: `Step ${i}`, status: 'done', placement: { kind: 'into', anchor: root } });
    }
    await renderOrient(noggin, `${location}-more-done`);

    const list = within(screen.getByRole('list', { name: 'Stream items' }));
    const steps = () => list.queryAllByText(/^Step \d$/).map((el) => el.textContent);
    expect(steps()).toEqual(['Step 6', 'Step 5', 'Step 4', 'Step 3']);

    await user.click(screen.getByRole('button', { name: '+2 more done' }));
    expect(steps()).toHaveLength(6);
    await user.click(screen.getByRole('button', { name: 'Fewer done' }));
    expect(steps()).toHaveLength(4);

    await user.click(list.getByRole('button', { name: 'Done' }));
    expect(list.getByRole('button', { name: 'Done' }).closest('[role="listitem"]')).toHaveTextContent('Done6');
    expect(screen.queryByRole('button', { name: /more done$/ })).toBeNull();
  });

  it('omits the state visibility rail in Orient and ignores tree.hiddenStates while preserving it for Natural', async () => {
    const user = userEvent.setup();
    const { store } = await setup('natural');

    // Natural shows the state visibility rail and hides Done when configured.
    expect(document.querySelector('.noggin-state-rail')).not.toBeNull();
    await store.set('tree.hiddenStates', ['done', 'in_progress'], location);

    // Switching to Orient hides the state rail, omits the right-rail slot in wide layout,
    // and keeps in-progress streams + recent completed items visible.
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Orient' }));
    expect(document.querySelector('.noggin-state-rail')).toBeNull();
    expect(document.querySelector('.noggin-tree-side-rail-slot')).toBeNull();
    expect(document.querySelector('.noggin-tree-toolbar')).not.toHaveAttribute('data-right-rail');

    const roster = screen.getByRole('listbox', { name: 'Streams' });
    expect(within(roster).getByRole('option', { name: /Markdown plans/ })).toBeInTheDocument();
    await user.click(within(roster).getByRole('button', { name: /Other & backlog/ }));
    expect(screen.getByText('Shipped feature')).toBeInTheDocument();

    // Switching back to Natural brings the rail back with the saved hiddenStates intact.
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Natural' }));
    expect(document.querySelector('.noggin-state-rail')).not.toBeNull();
    expect(store.get('tree.hiddenStates', location)).toEqual(['done', 'in_progress']);
  });

  it('opens each stream inline and on its own from the arrow before its stream icon, and shows the stream icon in the View chooser', async () => {
    const user = userEvent.setup();
    await setup('orient', { fillSecondStream: true });

    // View chooser toolbar button uses the custom stream SVG icon for Orient.
    const viewBtn = screen.getByRole('button', { name: /^View:/ });
    expect(viewBtn.querySelector('.noggin-icon-stream svg')).not.toBeNull();

    const roster = screen.getByRole('listbox', { name: 'Streams' });
    const options = within(roster).getAllByRole('option');
    const firstItem = options[0]!.closest('.noggin-orient-accordion-item') as HTMLElement;
    const secondItem = options[1]!.closest('.noggin-orient-accordion-item') as HTMLElement;

    // First stream is expanded inline inside its own accordion item.
    expect(firstItem).toHaveClass('is-open');
    expect(options[0]).toHaveAttribute('aria-expanded', 'true');
    expect(within(firstItem).getByRole('list', { name: 'Stream items' })).toBeInTheDocument();
    expect(options[0]!.querySelector('.noggin-icon-stream svg')).not.toBeNull();
    expect(arrowOf(options[0]!)!.querySelector('.codicon-chevron-down')).not.toBeNull();

    // A collapsed stream's arrow points right.
    expect(secondItem).not.toHaveClass('is-open');
    expect(options[1]).toHaveAttribute('aria-expanded', 'false');
    expect(options[1]!.querySelector('.noggin-icon-stream svg')).not.toBeNull();
    expect(arrowOf(options[1]!)!.querySelector('.codicon-chevron-right')).not.toBeNull();

    // The second stream opens alongside the first stream (independent multi-open).
    await user.click(arrowOf(options[1]!)!);
    expect(firstItem).toHaveClass('is-open');
    expect(secondItem).toHaveClass('is-open');
    expect(within(firstItem).getByRole('list', { name: 'Stream items' })).toBeInTheDocument();
    const secondList = within(secondItem).getByRole('list', { name: 'Stream items' });
    expect(within(secondList).getByText('Sketch the layout')).toBeInTheDocument();

    // Closing the first stream leaves the second stream open.
    await user.click(arrowOf(options[0]!)!);
    expect(firstItem).not.toHaveClass('is-open');
    expect(options[0]).toHaveAttribute('aria-expanded', 'false');
    expect(secondItem).toHaveClass('is-open');
    expect(within(secondItem).getByRole('list', { name: 'Stream items' })).toBeInTheDocument();

    // Closing the second stream leaves all streams collapsed.
    await user.click(arrowOf(options[1]!)!);
    expect(secondItem).not.toHaveClass('is-open');
    expect(screen.queryByRole('list', { name: 'Stream items' })).toBeNull();
  });

  it('groups streams under collapsible Today and Earlier headers with indented content, keeping Today visible when empty', async () => {
    const user = userEvent.setup();
    const now = Date.now();
    const todayTs = new Date(now - 5 * 60_000).toISOString();
    const earlierTs = new Date(now - 50 * 60 * 60_000).toISOString();

    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [
          {
            key: 'today-stream',
            parentKey: null,
            title: 'Fresh today stream',
            status: 'in_progress',
            createdAt: todayTs,
            lastChangedAt: todayTs,
            lastChangedBy: 'user',
            history: [],
          },
          {
            key: 'today-step',
            parentKey: 'today-stream',
            title: 'Next step today',
            status: 'pending',
            createdAt: todayTs,
            history: [],
          },
          {
            key: 'recent-stream',
            parentKey: null,
            title: 'Earlier stream',
            status: 'in_progress',
            createdAt: earlierTs,
            lastChangedAt: earlierTs,
            lastChangedBy: 'user',
            history: [],
          },
        ],
      },
    });
    opened.push(noggin);
    const store = settingsStore();
    await store.set('tree.view', 'orient', `${location}-recency`);

    render(
      <NogginSettingsProvider store={store}>
        <NogginTree
          fileId={`${location}-recency`}
          nodes={projectTree(noggin)}
          actions={mockActions({ noggin })}
          onSelect={() => {}}
          listWidth={800}
          listHeight={600}
        />
      </NogginSettingsProvider>,
    );

    const roster = screen.getByRole('listbox', { name: 'Streams' });
    const todayGroup = within(roster).getByRole('group', { name: 'Today' });
    const recentGroup = within(roster).getByRole('group', { name: 'Earlier' });

    const todayHeader = within(todayGroup).getByRole('button', { name: /Today/ });
    const recentHeader = within(recentGroup).getByRole('button', { name: /Earlier/, expanded: true });
    expect(todayHeader).toHaveAttribute('aria-expanded', 'true');
    expect(recentHeader).toHaveAttribute('aria-expanded', 'true');
    expect(todayHeader).toHaveTextContent('1');
    expect(recentHeader).toHaveTextContent('1');

    // Streams sit inside each group's indented content container.
    expect(todayGroup.querySelector('.noggin-orient-group-content')).toContainElement(
      within(todayGroup).getByRole('option', { name: /Fresh today stream/ }),
    );
    expect(recentGroup.querySelector('.noggin-orient-group-content')).toContainElement(
      within(recentGroup).getByRole('option', { name: /Earlier stream/ }),
    );

    // Collapsing Today hides its stream while keeping Earlier visible; re-expanding restores open state.
    await user.click(todayHeader);
    expect(todayHeader).toHaveAttribute('aria-expanded', 'false');
    expect(within(todayGroup).queryByRole('option', { name: /Fresh today stream/ })).toBeNull();
    expect(within(recentGroup).getByRole('option', { name: /Earlier stream/ })).toBeInTheDocument();

    await user.click(todayHeader);
    expect(todayHeader).toHaveAttribute('aria-expanded', 'true');
    expect(within(todayGroup).getByRole('option', { name: /Fresh today stream/ })).toHaveAttribute('aria-expanded', 'true');

    // Collapsing Earlier hides only Earlier stream.
    await user.click(recentHeader);
    expect(recentHeader).toHaveAttribute('aria-expanded', 'false');
    expect(within(recentGroup).queryByRole('option', { name: /Earlier stream/ })).toBeNull();
    expect(within(todayGroup).getByRole('option', { name: /Fresh today stream/ })).toBeInTheDocument();
  });

  it('keeps the Today section visible and dimmed with an empty message when no streams were touched today', async () => {
    const now = Date.now();
    const earlierA = new Date(now - 50 * 60 * 60_000).toISOString();
    const earlierB = new Date(now - 60 * 60 * 60_000).toISOString();
    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [
          {
            key: 'old-a',
            parentKey: null,
            title: 'Earlier stream A',
            status: 'in_progress',
            createdAt: earlierA,
            lastChangedBy: 'user',
            lastChangedAt: earlierA,
            history: [{ kind: 'status', to: 'in_progress', timestamp: earlierA, by: 'user' }],
          },
          {
            key: 'old-b',
            parentKey: null,
            title: 'Earlier stream B',
            status: 'in_progress',
            createdAt: earlierB,
            lastChangedBy: 'user',
            lastChangedAt: earlierB,
            history: [{ kind: 'status', to: 'in_progress', timestamp: earlierB, by: 'user' }],
          },
        ],
      },
    });
    opened.push(noggin);
    const store = settingsStore();
    await store.set('tree.view', 'orient', `${location}-empty-today`);

    render(
      <NogginSettingsProvider store={store}>
        <NogginTree
          fileId={`${location}-empty-today`}
          nodes={projectTree(noggin)}
          actions={mockActions({ noggin })}
          onSelect={() => {}}
          listWidth={800}
          listHeight={600}
        />
      </NogginSettingsProvider>,
    );

    const roster = screen.getByRole('listbox', { name: 'Streams' });
    const todayGroup = within(roster).getByRole('group', { name: 'Today' });
    expect(todayGroup).toHaveClass('is-empty');
    expect(within(todayGroup).getByRole('button', { name: /Today/ })).toHaveTextContent('0');
    expect(within(todayGroup).getByText('No active streams today')).toBeInTheDocument();
    const earlierGroup = within(roster).getByRole('group', { name: 'Earlier' });
    expect(earlierGroup.querySelector('.noggin-orient-group-header')).toHaveTextContent('Earlier2');
  });

  it('lists finished work by day, and leaves Other & backlog open while nothing is active', async () => {
    const user = userEvent.setup();
    let clock = Date.now();
    const noggin = await openMemoryNoggin({ now: () => new Date(clock) });
    opened.push(noggin);
    const store = settingsStore();
    const fileId = `${location}-finished`;
    await store.set('tree.view', 'orient', fileId);
    const add = async (title: string, status: 'pending' | 'done') => (await noggin.add({ by: 'user', title, status })).targetKey!;
    const today = await add('Finished today', 'done');
    const next = await add('Up next', 'pending');
    clock = startOfLocalDay(Date.now()) - 1;
    await add('Finished yesterday', 'done');

    function LiveTree() {
      const [, refresh] = useState(0);
      useEffect(() => {
        const sub = noggin.onDidChange(() => refresh((n) => n + 1));
        return () => sub.dispose();
      }, []);
      return (
        <NogginSettingsProvider store={store}>
          <NogginTree
            fileId={fileId}
            nodes={projectTree(noggin)}
            actions={mockActions({ noggin })}
            onSelect={() => {}}
            listWidth={800}
            listHeight={600}
          />
        </NogginSettingsProvider>
      );
    }
    render(<LiveTree />);

    const roster = screen.getByRole('listbox', { name: 'Streams' });
    const group = (name: string) => within(roster).getByRole('group', { name });
    const streamsIn = (name: string) => within(group(name)).getAllByRole('option').map((o) => o.getAttribute('aria-label'));
    const backlogHeader = () => within(group('Other & backlog')).getByRole('button', { name: /Other & backlog/ });
    expect(streamsIn('Today')).toEqual(['Finished today']);
    expect(streamsIn('Yesterday')).toEqual(['Finished yesterday']);
    expect(within(roster).queryByRole('group', { name: 'Earlier' })).toBeNull();
    expect(within(roster).getByRole('option', { name: 'Finished today' }).closest('.noggin-orient-roster-row')).toHaveTextContent('Done');
    expect(backlogHeader()).toHaveAttribute('aria-expanded', 'true');
    expect(within(group('Other & backlog')).getByText('Up next')).toBeInTheDocument();

    // Once something is active the backlog folds, unless it was opened by hand.
    clock = Date.now();
    await act(() => noggin.edit({ by: 'user', key: today, status: 'in_progress' }));
    expect(backlogHeader()).toHaveAttribute('aria-expanded', 'false');
    await user.click(backlogHeader());
    await act(() => noggin.note({ by: 'user', key: next, text: 'Still next' }));
    expect(backlogHeader()).toHaveAttribute('aria-expanded', 'true');
  });

  it('preserves collapsed streams, group disclosures, Other & backlog, and scroll across view switches', async () => {
    const user = userEvent.setup();
    const now = Date.now();
    const todayTs = new Date(now - 5 * 60_000).toISOString();
    const earlierTs = new Date(now - 50 * 60 * 60_000).toISOString();
    const fileId = `${location}-persist`;

    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [
          {
            key: 'today-stream',
            parentKey: null,
            title: 'Fresh today stream',
            status: 'in_progress',
            createdAt: todayTs,
            lastChangedAt: todayTs,
            lastChangedBy: 'user',
            history: [],
          },
          {
            key: 'today-step',
            parentKey: 'today-stream',
            title: 'Next step today',
            status: 'pending',
            createdAt: todayTs,
            history: [],
          },
          {
            key: 'recent-stream',
            parentKey: null,
            title: 'Earlier stream',
            status: 'in_progress',
            createdAt: earlierTs,
            lastChangedAt: earlierTs,
            lastChangedBy: 'user',
            history: [],
          },
          {
            key: 'backlog-item',
            parentKey: null,
            title: 'Loose backlog item',
            status: 'pending',
            createdAt: earlierTs,
            lastChangedAt: earlierTs,
            lastChangedBy: 'user',
            history: [],
          },
        ],
      },
    });
    opened.push(noggin);
    const store = settingsStore();
    await store.set('tree.view', 'orient', fileId);

    render(
      <NogginSettingsProvider store={store}>
        <NogginTree
          fileId={fileId}
          nodes={projectTree(noggin)}
          actions={mockActions({ noggin })}
          onSelect={() => {}}
          listWidth={760}
          listHeight={520}
        />
      </NogginSettingsProvider>,
    );

    // Default: first stream is open. Collapse it so zero streams are open.
    const firstOption = screen.getAllByRole('option')[0]!;
    expect(firstOption).toHaveAttribute('aria-expanded', 'true');
    await user.click(arrowOf(firstOption)!);
    expect(firstOption).toHaveAttribute('aria-expanded', 'false');

    // Collapse the Earlier group and expand Other & backlog.
    const roster = screen.getByRole('listbox', { name: 'Streams' });
    const recentGroup = within(roster).getByRole('group', { name: 'Earlier' });
    const recentHeader = within(recentGroup).getByRole('button', { name: /Earlier/, expanded: true });
    await user.click(recentHeader);
    expect(recentHeader).toHaveAttribute('aria-expanded', 'false');

    const backlogHeader = screen.getByRole('button', { name: /Other & backlog/ });
    await user.click(backlogHeader);
    expect(backlogHeader).toHaveAttribute('aria-expanded', 'true');

    // Record scroll position on Orient container.
    const orientEl = screen.getByRole('region', { name: 'Orientation' });
    orientEl.scrollTop = 145;
    orientEl.dispatchEvent(new Event('scroll'));

    // Switch away to Natural and then back to Orient.
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Natural' }));
    expect(screen.queryByRole('region', { name: 'Orientation' })).toBeNull();

    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Orient' }));

    // Every single disclosure & scroll offset is preserved: first stream stays collapsed!
    expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-expanded', 'false');
    const restoredRoster = screen.getByRole('listbox', { name: 'Streams' });
    expect(
      within(within(restoredRoster).getByRole('group', { name: 'Earlier' })).getByRole('button', { name: /Earlier/, expanded: false }),
    ).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: /Other & backlog/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('region', { name: 'Orientation' }).scrollTop).toBe(145);
  });

  it('supports onRowDragStart across stream roster rows, scaffold rows/segments, member rows, and solo-stream header', async () => {
    const nowIso = new Date().toISOString();
    const streamA = 'i-stream-a';
    const midA = 'i-phase-1';
    const midB = 'i-phase-2';
    const leafNow = 'i-leaf-now';
    const singleParent = 'i-single-parent';
    const leafNow2 = 'i-leaf-now-2';
    const leafNext = 'i-leaf-next';
    const streamB = 'i-stream-b';
    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [
          {
            key: streamA,
            parentKey: null,
            title: 'Alpha stream',
            status: 'in_progress',
            createdAt: nowIso,
            lastChangedAt: nowIso,
            lastChangedBy: 'user',
            history: [],
          },
          {
            key: midA,
            parentKey: streamA,
            title: 'Phase 1',
            status: 'in_progress',
            createdAt: nowIso,
            history: [],
          },
          {
            key: midB,
            parentKey: midA,
            title: 'Phase 2',
            status: 'in_progress',
            createdAt: nowIso,
            history: [],
          },
          {
            key: leafNow,
            parentKey: midB,
            title: 'Active task',
            status: 'in_progress',
            createdAt: nowIso,
            lastChangedAt: nowIso,
            lastChangedBy: 'user',
            history: [],
          },
          {
            key: singleParent,
            parentKey: streamA,
            title: 'Single parent',
            status: 'pending',
            createdAt: nowIso,
            history: [],
          },
          {
            key: leafNow2,
            parentKey: singleParent,
            title: 'Second active',
            status: 'in_progress',
            createdAt: nowIso,
            lastChangedAt: nowIso,
            lastChangedBy: 'user',
            history: [],
          },
          {
            key: leafNext,
            parentKey: singleParent,
            title: 'Next task',
            status: 'pending',
            createdAt: nowIso,
            history: [],
          },
          {
            key: streamB,
            parentKey: null,
            title: 'Beta stream',
            status: 'in_progress',
            createdAt: nowIso,
            lastChangedAt: nowIso,
            lastChangedBy: 'user',
            history: [],
          },
        ],
      },
    });
    opened.push(noggin);
    const store = settingsStore();
    const fileId = `${location}-drag`;
    await store.set('tree.view', 'orient', fileId);

    const onRowDragStart = vi.fn();
    const windowDragStart = vi.fn();
    window.addEventListener('dragstart', windowDragStart);
    try {
      const { container, unmount } = render(
        <NogginSettingsProvider store={store}>
          <NogginTree
            fileId={fileId}
            nodes={projectTree(noggin)}
            actions={mockActions({ noggin })}
            onSelect={() => {}}
            onRowDragStart={onRowDragStart}
            listWidth={800}
            listHeight={600}
          />
        </NogginSettingsProvider>,
      );

      // Stream roster rows are draggable and carry their stream anchor node.
      const roster = screen.getByRole('listbox', { name: 'Streams' });
      const alphaOption = within(roster).getByRole('option', { name: /Alpha stream/ });
      const alphaRow = within(roster).getByText('Alpha stream').closest('.noggin-item-row')!;
      expect(alphaRow).toHaveAttribute('draggable', 'true');
      fireEvent.dragStart(alphaRow);
      expect(onRowDragStart).toHaveBeenLastCalledWith(
        expect.objectContaining({ key: streamA, title: 'Alpha stream' }),
        expect.any(Event),
      );
      expect(isInternalTreeDragActive()).toBe(true);
      expect(windowDragStart).not.toHaveBeenCalled();
      fireEvent.dragEnd(document);
      expect(isInternalTreeDragActive()).toBe(false);

      // Expand Alpha stream if Beta opened first, then test member rows and compacted scaffold segments.
      if (alphaOption.getAttribute('aria-expanded') !== 'true') {
        fireEvent.click(arrowOf(alphaOption)!);
      }

      const nowRow = screen.getByText('Active task').closest('.noggin-slice-row') as HTMLElement;
      expect(nowRow).toHaveAttribute('draggable', 'true');
      fireEvent.dragStart(nowRow);
      expect(onRowDragStart).toHaveBeenLastCalledWith(
        expect.objectContaining({ key: leafNow, title: 'Active task' }),
        expect.any(Event),
      );
      fireEvent.dragEnd(document);

      const nextRow = screen.getByText('Next task').closest('.noggin-slice-row') as HTMLElement;
      expect(nextRow).toHaveAttribute('draggable', 'true');
      fireEvent.dragStart(nextRow);
      expect(onRowDragStart).toHaveBeenLastCalledWith(
        expect.objectContaining({ key: leafNext, title: 'Next task' }),
        expect.any(Event),
      );
      fireEvent.dragEnd(document);

      // Single-item scaffold row drags its ancestor item.
      const singleScaffold = screen.getByText('Single parent').closest('.noggin-slice-row.is-scaffold') as HTMLElement;
      expect(singleScaffold).toHaveAttribute('draggable', 'true');
      fireEvent.dragStart(singleScaffold);
      expect(onRowDragStart).toHaveBeenLastCalledWith(
        expect.objectContaining({ key: singleParent, title: 'Single parent' }),
        expect.any(Event),
      );
      fireEvent.dragEnd(document);

      // Compacted scaffold segments (`Phase 1 › Phase 2`) each drag their own ancestor item.
      const phase1Seg = screen.getByText('Phase 1').closest('.noggin-slice-scaffold-seg') as HTMLElement;
      const phase2Seg = screen.getByText('Phase 2').closest('.noggin-slice-scaffold-seg') as HTMLElement;
      expect(phase1Seg).toHaveAttribute('draggable', 'true');
      expect(phase2Seg).toHaveAttribute('draggable', 'true');
      fireEvent.dragStart(phase1Seg);
      expect(onRowDragStart).toHaveBeenLastCalledWith(
        expect.objectContaining({ key: midA, title: 'Phase 1' }),
        expect.any(Event),
      );
      fireEvent.dragEnd(document);
      fireEvent.dragStart(phase2Seg);
      expect(onRowDragStart).toHaveBeenLastCalledWith(
        expect.objectContaining({ key: midB, title: 'Phase 2' }),
        expect.any(Event),
      );
      fireEvent.dragEnd(document);
      expect(windowDragStart).not.toHaveBeenCalled();

      // Solo-stream header is also draggable when only one stream exists.
      unmount();
      const soloNoggin = await openMemoryNoggin();
      opened.push(soloNoggin);
      const soloRoot = (await soloNoggin.add({ by: 'user', title: 'Solo stream' })).targetKey!;
      await soloNoggin.edit({ by: 'user', key: soloRoot, status: 'in_progress' });
      const soloFileId = `${location}-solo-drag`;
      await store.set('tree.view', 'orient', soloFileId);
      const soloRender = render(
        <NogginSettingsProvider store={store}>
          <NogginTree
            fileId={soloFileId}
            nodes={projectTree(soloNoggin)}
            actions={mockActions({ noggin: soloNoggin })}
            onSelect={() => {}}
            onRowDragStart={onRowDragStart}
            listWidth={800}
            listHeight={600}
          />
        </NogginSettingsProvider>,
      );
      const soloHeader = soloRender.container.querySelector('.noggin-orient-solo-header .noggin-item-row') as HTMLElement;
      expect(soloHeader).toHaveAttribute('draggable', 'true');
      fireEvent.dragStart(soloHeader);
      expect(onRowDragStart).toHaveBeenLastCalledWith(
        expect.objectContaining({ key: soloRoot, title: 'Solo stream' }),
        expect.any(Event),
      );
      fireEvent.dragEnd(document);
      expect(container.querySelector('[draggable="true"]')).toBeNull();
    } finally {
      window.removeEventListener('dragstart', windowDragStart);
    }
  });
});
