import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import type { Noggin } from '@noggin/engine';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { NogginTree } from '../NogginTree';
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

async function setup(initialView = 'orient') {
  const noggin = await openMemoryNoggin();
  opened.push(noggin);
  const store = settingsStore();
  await store.set('tree.view', initialView, location);

  const rootA = (await noggin.add({ by: 'user', title: 'Markdown plans' })).targetKey!;
  await noggin.edit({ by: 'user', key: rootA, status: 'in_progress' });
  const activeLeaf = (await noggin.add({ by: 'user', title: 'Pressure test', placement: { kind: 'into', anchor: rootA } })).targetKey!;
  await noggin.edit({ by: 'user', key: activeLeaf, status: 'in_progress' });
  await noggin.note({ by: 'user', key: activeLeaf, text: 'First note line\nSecond line' });

  const blocker = (await noggin.add({ by: 'user', title: 'Build parser', placement: { kind: 'into', anchor: rootA } })).targetKey!;
  const waiter = (await noggin.add({ by: 'user', title: 'Run tests', placement: { kind: 'into', anchor: rootA } })).targetKey!;
  await noggin.edit({ by: 'user', key: waiter, addPrerequisites: [blocker] });

  const rootB = (await noggin.add({ by: 'user', title: 'Orientation view' })).targetKey!;
  await noggin.edit({ by: 'user', key: rootB, status: 'in_progress' });

  const pausedItem = (await noggin.add({ by: 'user', title: 'Parked side quest' })).targetKey!;
  await noggin.edit({ by: 'user', key: pausedItem, paused: true });

  const doneItem = (await noggin.add({ by: 'user', title: 'Shipped feature' })).targetKey!;
  await noggin.done({ by: 'user', key: doneItem });

  const actions = mockActions({ noggin });
  const onSelect = vi.fn();
  const onOpenDetails = vi.fn();
  const result = render(
    <NogginSettingsProvider store={store}>
      <NogginTree
        fileId={location}
        nodes={projectTree(noggin)}
        actions={actions}
        onSelect={onSelect}
        onOpenDetails={onOpenDetails}
        listWidth={800}
        listHeight={600}
      />
    </NogginSettingsProvider>,
  );

  return { ...result, noggin, store, onSelect, onOpenDetails, rootA, activeLeaf, blocker, rootB, pausedItem, doneItem };
}

describe('NogginOrient', () => {
  it('renders Now, Up next, Recent, and Paused sections with info tips, ancestry eyebrows, and literal note previews', async () => {
    await setup('orient');

    const nowRegion = screen.getByRole('region', { name: 'Now' });
    expect(within(nowRegion).getByText('Markdown plans')).toBeInTheDocument();
    expect(within(nowRegion).getByText('Pressure test')).toBeInTheDocument();
    expect(within(nowRegion).getByText('≡ First note line')).toBeInTheDocument();
    expect(within(nowRegion).queryByText('Parked side quest')).toBeNull();
    expect(within(nowRegion).getByRole('button', { name: /About Now:/i })).toBeInTheDocument();
    // Both Now rows (0%-done branch rootA and leaf rootB) show a 0% completion bar.
    expect(within(nowRegion).getAllByLabelText('0% done')).toHaveLength(2);

    const upNextRegion = screen.getByRole('region', { name: 'Up next' });
    expect(within(upNextRegion).getByText('Build parser')).toBeInTheDocument();
    expect(within(upNextRegion).getByText('Markdown plans')).toBeInTheDocument();
    expect(within(upNextRegion).getByText('unblocks 1')).toBeInTheDocument();
    expect(within(upNextRegion).queryByText('Parked side quest')).toBeNull();

    const recentRegion = screen.getByRole('region', { name: 'Recent' });
    expect(within(recentRegion).getByText('Shipped feature')).toBeInTheDocument();

    const pausedRegion = screen.getByRole('region', { name: 'Paused' });
    expect(within(pausedRegion).getByText('Parked side quest')).toBeInTheDocument();
    expect(within(pausedRegion).getByRole('button', { name: /About Paused:/i })).toBeInTheDocument();
  });

  it('single-click selects only; inline filter button scopes to that node and omits empty sections', async () => {
    const user = userEvent.setup();
    const { onSelect, rootB } = await setup('orient');

    const nowRegion = screen.getByRole('region', { name: 'Now' });
    const rootBRow = within(nowRegion).getByText('Orientation view').closest('[role="button"]') as HTMLElement;

    // Single click selects without scoping
    await user.click(rootBRow);
    expect(onSelect).toHaveBeenCalledWith(rootB);
    expect(screen.queryByRole('button', { name: 'Clear item filter' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Up next' })).toBeInTheDocument();

    // Clicking the inline filter tool scopes to rootB and hides empty Up next section
    await user.click(within(rootBRow).getByRole('button', { name: 'Filter to this item' }));
    expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Clear item filter' }).length).toBeGreaterThan(0);

    await user.click(screen.getAllByRole('button', { name: 'Clear item filter' })[0]!);
    expect(screen.getByRole('region', { name: 'Up next' })).toBeInTheDocument();
  });

  it('inline tools open details, reveal in Natural view, and double-click opens details', async () => {
    const user = userEvent.setup();
    const { store, onSelect, onOpenDetails, activeLeaf, blocker } = await setup('orient');

    const activeRow = screen.getByText('Pressure test').closest('[role="button"]') as HTMLElement;
    await user.dblClick(activeRow);
    expect(onOpenDetails).toHaveBeenCalledWith(activeLeaf);

    const upNextRegion = screen.getByRole('region', { name: 'Up next' });
    const blockerRow = within(upNextRegion).getByText('Build parser').closest('[role="button"]') as HTMLElement;
    await user.click(within(blockerRow).getByRole('button', { name: 'Open details' }));
    expect(onOpenDetails).toHaveBeenCalledWith(blocker);

    await user.click(within(blockerRow).getByRole('button', { name: 'Show in Natural view' }));
    expect(onSelect).toHaveBeenCalledWith(blocker);
    expect(store.get('tree.view', location)).toBe('natural');
  });

  it('respects the item.titlePrefix setting (path, position, key, none) before each item title', async () => {
    const { store, activeLeaf, blocker } = await setup('orient');

    // Default item.titlePrefix is 'path'
    const nowRegion = screen.getByRole('region', { name: 'Now' });
    expect(within(nowRegion).getByText('1.1')).toBeInTheDocument();

    await store.set('item.titlePrefix', 'key', location);
    expect(await within(nowRegion).findByText(activeLeaf)).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Up next' })).getByText(blocker)).toBeInTheDocument();

    await store.set('item.titlePrefix', 'position', location);
    expect(within(nowRegion).queryByText(activeLeaf)).toBeNull();
    expect(within(nowRegion).getAllByText('1').length).toBeGreaterThan(0);

    await store.set('item.titlePrefix', 'none', location);
    expect(within(nowRegion).queryByText('1.1')).toBeNull();
    expect(within(nowRegion).queryByText(activeLeaf)).toBeNull();
  });

  it('switches into Orient from the toolbar and jumps to Pulse via Pulse →', async () => {
    const user = userEvent.setup();
    const { store } = await setup('natural');

    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Orient' }));
    expect(store.get('tree.view', location)).toBe('orient');
    expect(screen.getByRole('region', { name: 'Orientation' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Pulse →' }));
    expect(store.get('tree.view', location)).toBe('timeline');
  });

  it('renders Up next and Paused via NogginSlice in natural outline order with compacted scaffold rows', async () => {
    const noggin = await openMemoryNoggin();
    opened.push(noggin);
    const store = settingsStore();
    await store.set('tree.view', 'orient', location);

    const root = (await noggin.add({ by: 'user', title: 'Plan as Noggin' })).targetKey!;
    const phase0 = (await noggin.add({ by: 'user', title: 'Phase 0', placement: { kind: 'into', anchor: root } })).targetKey!;
    const p0Child = (await noggin.add({ by: 'user', title: 'Parser spike', placement: { kind: 'into', anchor: phase0 } })).targetKey!;
    const phase1 = (await noggin.add({ by: 'user', title: 'Phase 1', placement: { kind: 'into', anchor: root } })).targetKey!;
    const p1Child = (await noggin.add({ by: 'user', title: 'Item description', placement: { kind: 'into', anchor: phase1 } })).targetKey!;

    // Make p1Child unblock 2 items (higher priority than phase0), while phase0/p0Child unblock 1 each
    const w1 = (await noggin.add({ by: 'user', title: 'Waiter 1', placement: { kind: 'into', anchor: root } })).targetKey!;
    const w2 = (await noggin.add({ by: 'user', title: 'Waiter 2', placement: { kind: 'into', anchor: root } })).targetKey!;
    await noggin.edit({ by: 'user', key: w1, addPrerequisites: [p1Child, phase0, p0Child] });
    await noggin.edit({ by: 'user', key: w2, addPrerequisites: [p1Child, phase1] });

    // Add two paused heads under a shared nested scaffold chain to check Paused outline order + compaction
    const grp = (await noggin.add({ by: 'user', title: 'Later container', placement: { kind: 'into', anchor: root } })).targetKey!;
    const pausedFirst = (await noggin.add({ by: 'user', title: 'Paused first', placement: { kind: 'into', anchor: grp } })).targetKey!;
    await noggin.edit({ by: 'user', key: pausedFirst, paused: true });
    const pausedSecond = (await noggin.add({ by: 'user', title: 'Paused second', placement: { kind: 'into', anchor: grp } })).targetKey!;
    await noggin.edit({ by: 'user', key: pausedSecond, paused: true });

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

    // Up next shows root scaffold once, then Phase 0 -> Parser spike before Phase 1 -> Item description (outline order)
    const upNextRegion = screen.getByRole('region', { name: 'Up next' });
    expect(within(upNextRegion).getAllByText('Plan as Noggin')).toHaveLength(1);
    const upNextText = upNextRegion.textContent ?? '';
    expect(upNextText.indexOf('Phase 0')).toBeLessThan(upNextText.indexOf('Parser spike'));
    expect(upNextText.indexOf('Parser spike')).toBeLessThan(upNextText.indexOf('Phase 1'));
    expect(upNextText.indexOf('Phase 1')).toBeLessThan(upNextText.indexOf('Item description'));

    // Paused compacts Plan as Noggin › Later container onto one scaffold line above both paused siblings in outline order
    const pausedRegion = screen.getByRole('region', { name: 'Paused' });
    expect(within(pausedRegion).getByText('Plan as Noggin')).toBeInTheDocument();
    expect(within(pausedRegion).getByText('Later container')).toBeInTheDocument();
    const pausedText = pausedRegion.textContent ?? '';
    expect(pausedText.indexOf('Paused first')).toBeLessThan(pausedText.indexOf('Paused second'));

    // Compacted multi-ancestor scaffold rows omit ambiguous whole-row inline actions,
    // while single-item scaffolds (like Up next's root) retain full inline actions.
    const compactedRow = within(pausedRegion).getByText('Plan as Noggin').closest('.noggin-slice-row') as HTMLElement;
    expect(within(compactedRow).queryByRole('button', { name: 'Copy item key' })).toBeNull();
    const singleScaffoldRow = within(upNextRegion).getByText('Plan as Noggin').closest('.noggin-slice-row') as HTMLElement;
    expect(within(singleScaffoldRow).getByRole('button', { name: 'Copy item key' })).toBeInTheDocument();
  });

  it('exposes uniform Copy key, StateButtons, and right-click context menu on Orient rows', async () => {
    const user = userEvent.setup();
    const { rootA, blocker } = await setup('orient');

    const upNextRegion = screen.getByRole('region', { name: 'Up next' });
    const blockerRow = within(upNextRegion).getByText('Build parser').closest('.noggin-slice-row') as HTMLElement;
    expect(within(blockerRow).getByRole('button', { name: 'Copy item key' })).toHaveAttribute('title', blocker);
    expect(within(blockerRow).getByRole('group', { name: 'Set state' })).toBeInTheDocument();

    // Right-click menu includes every inline action (strict subset invariant) and disables positional moves.
    await user.pointer({ keys: '[MouseRight]', target: blockerRow });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Filter to this item' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Show in Natural view' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Open details' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Copy item key' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Move up/ })).toHaveAttribute('data-disabled');

    await user.keyboard('{Escape}');

    // Gated Mark done dialog fires from Orient's StateButtons when an item has open subitems.
    const nowRegion = screen.getByRole('region', { name: 'Now' });
    const rootARow = within(nowRegion).getByText('Markdown plans').closest('.noggin-slice-row') as HTMLElement;
    await user.click(within(rootARow).getByRole('button', { name: /^Done$/ }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(rootA).toBeTruthy();
  });

  it('shows full expanded collaborator chips in Now and Recent, positioned to the left of the progress bar in Now', async () => {
    const noggin = await openMemoryNoggin();
    opened.push(noggin);
    const store = settingsStore();
    await store.set('tree.view', 'orient', location);

    const branchKey = (await noggin.add({
      by: 'workflow:copilot/wf-orient',
      byName: 'decompose: Birthday Party',
      title: 'Birthday Party',
    })).targetKey!;
    await noggin.edit({
      by: 'workflow:copilot/wf-orient',
      byName: 'decompose: Birthday Party',
      key: branchKey,
      status: 'in_progress',
    });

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

    // Now row renders expanded CollaboratorChip with display name to the left of the progress bar.
    const nowRegion = screen.getByRole('region', { name: 'Now' });
    const branchRow = within(nowRegion).getByText('Birthday Party').closest('.noggin-slice-row') as HTMLElement;
    const actorsEl = branchRow.querySelector('.noggin-orient-actors') as HTMLElement;
    const barEl = branchRow.querySelector('.noggin-orient-bar') as HTMLElement;
    expect(actorsEl).not.toBeNull();
    expect(barEl).not.toBeNull();
    expect(actorsEl.querySelector('.noggin-collaborator-chip .noggin-collaborator-name')).toHaveTextContent(
      'decompose: Birthday Party',
    );
    expect(actorsEl.compareDocumentPosition(barEl) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Recent row also renders the expanded collaborator chip with its name.
    const recentRegion = screen.getByRole('region', { name: 'Recent' });
    const recentRow = within(recentRegion).getByText('Send invites').closest('.noggin-orient-row') as HTMLElement;
    const recentChipName = recentRow.querySelector('.noggin-orient-actors .noggin-collaborator-name');
    expect(recentChipName).toHaveTextContent('Planner chat');
  });
});
