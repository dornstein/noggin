// Component tests for <NogginTree>. Drives the real component in
// jsdom + Testing Library against a mocked actions surface so each
// gesture call site round-trips through the same paths shipped to
// hosts.
//
// Coverage focuses on the bugs we've fixed during the focus/selection
// refactor:
//   - Tab/Shift+Tab on a focused row stays inside the tree
//   - Click on a row updates `.selected` and selectedPath
//   - Add gestures (Enter, Shift+Enter, Ctrl+Enter, Ctrl+Home,
//     Ctrl+End) call the matching named action with the focused row's key
//   - Move gestures (Tab, Shift+Tab, Alt+Up/Down/Home/End) likewise
//   - Inline rename: typing + Enter → actions.rename; Escape →
//     onRenameCancel
//   - Auto-commit-then-dispatch: typing + add/move gesture (without
//     Enter) → actions.rename fires THEN the named structural action fires

import { useState, type ReactElement } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, act, within, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { NogginTree } from '../NogginTree';
import { isInternalTreeDragActive } from '../internal/attachments';
import { NogginSettingsProvider } from '../settings';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import type { NogginNode } from '../types';
import { createNogginActions, type NogginActions } from '../actions';
import { mockActions } from './helpers/mockActions';
import { withBy } from './withBy';
import { verbs } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { projectTree } from '../treeOps';

async function selectView(user: ReturnType<typeof userEvent.setup>, viewName: string) {
  await user.click(screen.getByRole('button', { name: /^View:/ }));
  await user.click(await screen.findByRole('menuitemradio', { name: viewName }));
}

// ── Fixtures ─────────────────────────────────────────────────────

function node(
  key: string,
  path: string,
  title: string,
  children: NogginNode[] = [],
): NogginNode {
  return { id: key, key, path, title, status: 'pending', noteCount: 0, children };
}

function basicTree(): NogginNode[] {
  return [
    node('k1', '1', 'A', [
      node('k1c1', '1.1', 'A.1'),
      node('k1c2', '1.2', 'A.2'),
    ]),
    node('k2', '2', 'B'),
  ];
}

interface HarnessProps {
  initialNodes?: NogginNode[];
  initialSelected?: string | null;
  initialRenaming?: string | null;
  actions?: NogginActions;
  onSelect?: (path: string) => void;
  /** Fires when rename ended with the user abandoning (Escape,
   *  empty/unchanged blur). Translation of
   *  `onRenameEnd({ committed: false })`. */
  onRenameCancel?: () => void;
  /** Fires when rename ended with a committed title (Enter, typed
   *  blur, ArrowUp/Down with a typed title, gesture-intercept).
   *  Translation of `onRenameEnd({ committed: true })`. */
  onRenameCommit?: () => void;
  onRequestRename?: (path: string) => void;
  onOpenDetails?: (path: string) => void;
}

/**
 * Stateful harness around <NogginTree>. The component is controlled
 * (selectedPath + renamingPath are props), so we hold them here so
 * tests can both observe state changes and let the component see
 * them on re-render.
 */
const TEST_NOGGIN_URI = 'file:///repo/.noggin.yaml';

function Harness(props: HarnessProps) {
  const [nodes] = useState(props.initialNodes ?? basicTree());
  const [selectedId, setSelectedId] = useState<string | null>(props.initialSelected ?? null);
  const [renamingId, setRenamingId] = useState<string | null>(props.initialRenaming ?? null);
  return (
    <div style={{ width: 400, height: 400 }}>
      <NogginTree
        nodes={nodes}
        fileId={TEST_NOGGIN_URI}
        selectedId={selectedId}
        renamingId={renamingId}
        listWidth={400}
        listHeight={400}
        actions={props.actions ?? mockActions()}
        onSelect={(id) => { setSelectedId(id); props.onSelect?.(id); }}
        onOpenDetails={props.onOpenDetails}
        onRequestRename={(id) => { setRenamingId(id); props.onRequestRename?.(id); }}
        onRenameEnd={({ committed }) => {
          setRenamingId(null);
          if (committed) props.onRenameCommit?.();
          else props.onRenameCancel?.();
        }}
      />
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────────

function getRow(path: string): HTMLElement {
  // Each row contains a `.row-label` span with the path text (the
  // default). The row wrapper is the closest `.noggin-row` ancestor.
  const positions = Array.from(document.querySelectorAll('.noggin-row .row-label'));
  const match = positions.find((el) => el.textContent === path);
  if (!match) throw new Error(`row ${path} not found`);
  return match.closest('.noggin-row') as HTMLElement;
}

/**
 * Get the tree's root focusable element — arborist mounts the
 * `[role="tree"]` div tabindex=0. This is the DOM-focus host for
 * keyboard gestures.
 */
function getTreeRoot(): HTMLElement {
  const el = document.querySelector<HTMLElement>('[role="tree"]');
  if (!el) throw new Error('tree root not mounted');
  return el;
}

// ── Tests ─────────────────────────────────────────────────────────

/** Render with every item card expanded, as after clicking its chevron. */
async function renderWithExpandedCard(tree: ReactElement) {
  const data = new Map<string, string>();
  const store = createBrowserSettingsStore({
    storage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    } as Storage,
  });
  await store.set('item.cardExpanded', true);
  render(<NogginSettingsProvider store={store}>{tree}</NogginSettingsProvider>);
}

describe('<NogginTree> — selection + click', () => {
  it('renders every row from the nodes prop', () => {
    render(<Harness />);
    expect(getRow('1')).toBeInTheDocument();
    expect(getRow('1.1')).toBeInTheDocument();
    expect(getRow('1.2')).toBeInTheDocument();
    expect(getRow('2')).toBeInTheDocument();
  });

  it('clicking a row calls onSelect and applies .selected', () => {
    const onSelect = vi.fn();
    render(<Harness onSelect={onSelect} />);
    fireEvent.click(getRow('1.2'));
    expect(onSelect).toHaveBeenCalledWith('k1c2');
    expect(getRow('1.2')).toHaveClass('selected');
    expect(getRow('1')).not.toHaveClass('selected');
  });
});

describe('<NogginTree> — toolbar', () => {
  const labels = () => Array.from(document.querySelectorAll('.noggin-row .row-label')).map((el) => el.textContent);

  it('searches partial titles, keys, and paths case-insensitively while keeping ancestors', async () => {
    render(<Harness />);
    const user = userEvent.setup();
    const search = screen.getByRole('searchbox', { name: 'Search items' });
    await user.type(search, '  a.2  ');
    expect(labels()).toEqual(['1', '1.2']);
    expect(search).toHaveFocus();
    await user.clear(search);
    await user.type(search, 'K1C1');
    expect(labels()).toEqual(['1', '1.1']);
    await user.clear(search);
    await user.type(search, '1.2');
    expect(labels()).toEqual(['1', '1.2']);
    await user.clear(search);
    await user.type(search, 'no such item');
    expect(labels()).toEqual([]);
    expect(screen.getByRole('status')).toHaveTextContent('No items match this search.');
    await user.keyboard('{Escape}');
    expect(search).toHaveValue('');
    expect(labels()).toEqual(['1', '1.1', '1.2', '2']);
    expect(search).toHaveFocus();
  });

  async function setHideStateMode(
    user: ReturnType<typeof userEvent.setup>,
    stateName: string,
    mode: 'Show' | 'Hide',
  ) {
    const stateSlug: Record<string, string> = {
      Draft: 'draft',
      Ready: 'ready',
      'In progress': 'in_progress',
      Done: 'done',
      Paused: 'paused',
      Waiting: 'waiting',
      Archived: 'archived',
    };
    const slug = stateSlug[stateName]!;
    const trigger = document.querySelector<HTMLButtonElement>(`.noggin-state-rail-btn[data-state-filter="${slug}"]`)!;
    const currentlyHidden = trigger.getAttribute('data-hide-mode') === 'hide';
    const wantHidden = mode === 'Hide';
    if (currentlyHidden !== wantHidden) {
      await user.click(trigger);
    }
  }

  it('search reveals collapsed descendants, respects state filters, and restores collapsed state when cleared', async () => {
    const tree = basicTree();
    tree[0]!.children[0] = { ...tree[0]!.children[0]!, status: 'done' };
    render(<Harness initialNodes={tree} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Collapse' }));
    expect(labels()).toEqual(['1', '2']);
    const search = screen.getByRole('searchbox', { name: 'Search items' });
    await user.type(search, 'A.1');
    expect(labels()).toEqual(['1', '1.1']);
    await setHideStateMode(user, 'Done', 'Hide');
    expect(labels()).toEqual([]);
    await setHideStateMode(user, 'Done', 'Show');
    expect(labels()).toEqual(['1', '1.1']);
    await user.clear(search);
    expect(labels()).toEqual(['1', '2']);
  });

  it('keeps search across view changes and finds items inside the collapsed Done flow group', async () => {
    const data = new Map<string, string>();
    const store = createBrowserSettingsStore({
      storage: { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } } as Storage,
    });
    const tree = basicTree();
    tree[1] = { ...tree[1]!, status: 'done' };
    render(<NogginSettingsProvider store={store}><Harness initialNodes={tree} /></NogginSettingsProvider>);
    const user = userEvent.setup();
    const search = screen.getByRole('searchbox', { name: 'Search items' });
    await user.type(search, 'B');
    await selectView(user, 'Flow');
    expect(search).toHaveValue('B');
    expect(labels()).toEqual(['2']);
    expect(Array.from(document.querySelectorAll('.noggin-flow-group-name')).map((group) => group.textContent)).toEqual(['Done']);
    await user.clear(search);
    await user.type(search, 'Ready');
    expect(labels()).toEqual([]);
    expect(screen.getByRole('status')).toHaveTextContent('No items match this search.');
  });

  it('renders one row label per item.titlePrefix setting: path (default), position, key, or none', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    } as Storage;
    const store = createBrowserSettingsStore({ storage });

    render(<NogginSettingsProvider store={store}><Harness /></NogginSettingsProvider>);
    expect(labels()).toEqual(['1', '1.1', '1.2', '2']);

    await act(async () => { await store.set('item.titlePrefix', 'position', TEST_NOGGIN_URI); });
    expect(labels()).toEqual(['1', '1', '2', '2']);

    await act(async () => { await store.set('item.titlePrefix', 'key', TEST_NOGGIN_URI); });
    expect(labels()).toEqual(['k1', 'k1c1', 'k1c2', 'k2']);

    await act(async () => { await store.set('item.titlePrefix', 'none', TEST_NOGGIN_URI); });
    expect(labels()).toEqual([]);
    expect(screen.getByText('A.2')).toBeInTheDocument();
  });

  it('reads the persisted per-noggin item.titlePrefix setting on mount', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    } as Storage;
    const store = createBrowserSettingsStore({ storage });
    await store.set('item.titlePrefix', 'key', TEST_NOGGIN_URI);

    render(<NogginSettingsProvider store={store}><Harness /></NogginSettingsProvider>);
    expect(labels()).toEqual(['k1', 'k1c1', 'k1c2', 'k2']);
    expect(JSON.parse(data.get('noggin.settings')!).noggins[TEST_NOGGIN_URI]).toEqual({ 'item.titlePrefix': 'key' });
  });

  it('the state filters hide rows by state, dim kept context ancestors, prune subtrees in Branch mode, and show corner dots only when items are hidden', async () => {
    const tree = basicTree();
    tree[0] = { ...tree[0]!, status: 'done' };
    tree[0].children[0] = { ...tree[0].children[0]!, status: 'done' };
    render(<Harness initialNodes={tree} />);

    // No Hide button in the top toolbar; all 7 states live in the right rail.
    expect(screen.queryByRole('button', { name: /^Hide\b/ })).toBeNull();
    const stateRail = document.querySelector<HTMLElement>('.noggin-state-rail')!;
    expect(stateRail.querySelectorAll('.noggin-state-rail-btn')).toHaveLength(7);

    // Default hides Archived, but 0 archived items exist so no grey corner dot is shown yet.
    const archivedBtn = stateRail.querySelector<HTMLButtonElement>('[data-state-filter="archived"]')!;
    expect(archivedBtn).toHaveAttribute('data-hide-mode', 'hide');
    expect(archivedBtn.querySelector('.noggin-state-rail-dot')).toBeNull();

    const user = userEvent.setup();
    const doneBtn = stateRail.querySelector<HTMLButtonElement>('[data-state-filter="done"]')!;

    // Hovering Done opens the flyout with state total and a single Hide (N) toggle
    // (no "Hover to peek" bubble while Show is active).
    await user.hover(doneBtn);
    const doneFlyout = document.querySelector<HTMLElement>('[data-state-flyout="done"]')!;
    expect(within(doneFlyout).getByText('Done')).toBeInTheDocument();
    expect(doneFlyout.querySelector('.noggin-state-flyout-total')).toHaveTextContent('2');
    expect(doneFlyout.querySelector('[data-state-peek="done"]')).toBeNull();
    const toggleBtn = within(doneFlyout).getByRole('button', { name: 'Hide done items (2)' });
    expect(toggleBtn).toBeInTheDocument();

    // Clicking Hide hides Done rows immediately and adds the corner dot on Done.
    await user.click(toggleBtn);
    await user.unhover(doneBtn);
    expect(doneBtn).toHaveAttribute('data-hide-mode', 'hide');
    expect(doneBtn.querySelector('.noggin-state-rail-dot')).not.toBeNull();
    expect(labels()).toEqual(['1', '1.2', '2']);
    // Kept hidden parent renders as dimmed context.
    expect(document.querySelector('[data-row-id="k1"]')).toHaveClass('flow-context');
    expect(document.querySelector('[data-row-id="k1c2"]')).not.toHaveClass('flow-context');

    await setHideStateMode(user, 'Ready', 'Hide');
    expect(labels()).toEqual([]);

    await setHideStateMode(user, 'Done', 'Show');
    expect(doneBtn.querySelector('.noggin-state-rail-dot')).toBeNull();
    expect(labels()).toEqual(['1', '1.1']);

    await setHideStateMode(user, 'Ready', 'Show');
    await setHideStateMode(user, 'Archived', 'Show');
    expect(archivedBtn).toHaveAttribute('data-hide-mode', 'show');
  });

  it('peeks hidden items and branches only while hovering the "Hover to peek" bubble at the end of the flyout', async () => {
    const tree = basicTree();
    tree[0] = { ...tree[0]!, status: 'done' };
    tree[0].children[0] = { ...tree[0].children[0]!, status: 'done' };
    tree[1] = { ...tree[1]!, paused: true, children: [{ id: 'k2c1', key: 'k2c1', path: '2.1', title: 'B.1', status: 'in_progress', noteCount: 0, children: [] }] };
    render(<Harness initialNodes={tree} />);

    const user = userEvent.setup();
    const stateRail = document.querySelector<HTMLElement>('.noggin-state-rail')!;
    const doneBtn = stateRail.querySelector<HTMLButtonElement>('[data-state-filter="done"]')!;
    const pausedBtn = stateRail.querySelector<HTMLButtonElement>('[data-state-filter="paused"]')!;

    await setHideStateMode(user, 'Done', 'Hide');
    expect(labels()).toEqual(['1', '1.2', '2', '2.1']);

    // Hovering the hidden Done icon opens the flyout WITHOUT peeking yet.
    await user.hover(doneBtn);
    expect(labels()).toEqual(['1', '1.2', '2', '2.1']);

    // Hovering the "Hover to peek" bubble reveals hidden Done items until unhover.
    const donePeekBubble = document.querySelector<HTMLElement>('[data-state-peek="done"]')!;
    expect(donePeekBubble).toHaveTextContent('Hover to peek');
    await user.hover(donePeekBubble);
    expect(labels()).toEqual(['1', '1.1', '1.2', '2', '2.1']);
    expect(document.querySelector('[data-row-id="k1c1"]')).toHaveClass('noggin-row--peeked');
    await user.unhover(donePeekBubble);
    expect(labels()).toEqual(['1', '1.2', '2', '2.1']);

    // Hiding Paused hides the whole paused branch (2 and 2.1), and peeking reveals both.
    await setHideStateMode(user, 'Paused', 'Hide');
    expect(labels()).toEqual(['1', '1.2']);
    await user.hover(pausedBtn);
    expect(labels()).toEqual(['1', '1.2']);
    const pausedPeek = document.querySelector<HTMLElement>('[data-state-peek="paused"]')!;
    await user.hover(pausedPeek);
    expect(labels()).toEqual(['1', '1.2', '2', '2.1']);
    expect(document.querySelector('[data-row-id="k2c1"]')).toHaveClass('noggin-row--peeked');
    await user.unhover(pausedPeek);
    expect(labels()).toEqual(['1', '1.2']);
  });

  it('keeps the state visibility flyout open while the pointer transits leftward or diagonally through the aim cone', async () => {
    const tree = basicTree();
    tree[0] = { ...tree[0]!, status: 'done' };
    render(<Harness initialNodes={tree} />);

    const stateRail = document.querySelector<HTMLElement>('.noggin-state-rail')!;
    const doneBtn = stateRail.querySelector<HTMLButtonElement>('[data-state-filter="done"]')!;
    const inProgressBtn = stateRail.querySelector<HTMLButtonElement>('[data-state-filter="in_progress"]')!;

    // Open Done flyout with pointer inside the Done trigger at x=300, y=100.
    fireEvent.mouseEnter(doneBtn, { clientX: 300, clientY: 100 });
    fireEvent.mouseMove(doneBtn, { clientX: 300, clientY: 100 });
    const doneFlyout = document.querySelector<HTMLElement>('[data-state-flyout="done"]')!;
    expect(doneFlyout).toBeInTheDocument();

    // Mock the flyout rect to the left of the rail (x: 40..280, y: 86..114).
    doneFlyout.getBoundingClientRect = () => ({
      left: 40, right: 280, top: 86, bottom: 114, width: 240, height: 28,
      x: 40, y: 86, toJSON() {},
    } as DOMRect);

    // Move diagonally leftward from Done across the adjacent In progress button toward the flyout.
    fireEvent.mouseLeave(doneBtn, { clientX: 292, clientY: 94 });
    fireEvent.mouseEnter(inProgressBtn, { clientX: 290, clientY: 92 });

    // Aim cone holds the Done flyout open instead of closing or switching to In progress.
    expect(document.querySelector('[data-state-flyout="done"]')).not.toBeNull();
    expect(document.querySelector('[data-state-flyout="in_progress"]')).toBeNull();

    // Reaching the flyout shell keeps it open indefinitely so the user can click controls.
    const flyoutShell = doneFlyout.closest<HTMLElement>('.noggin-state-flyout-shell')!;
    fireEvent.mouseLeave(inProgressBtn, { clientX: 284, clientY: 94 });
    fireEvent.mouseEnter(flyoutShell, { clientX: 278, clientY: 96 });

    await new Promise((r) => setTimeout(r, 200));
    expect(document.querySelector('[data-state-flyout="done"]')).not.toBeNull();

    // Leaving the flyout shell closes it after the grace delay.
    fireEvent.mouseLeave(flyoutShell, { clientX: 10, clientY: 10 });
    await waitFor(() => expect(document.querySelector('[data-state-flyout="done"]')).toBeNull());
  });

  it('the state filters read and save the tree.hiddenStates setting', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    } as Storage;
    const store = createBrowserSettingsStore({ storage });
    await store.set('tree.hiddenStates', ['ready'], TEST_NOGGIN_URI);
    const tree = basicTree();
    tree[1] = { ...tree[1]!, status: 'done' };

    render(<NogginSettingsProvider store={store}><Harness initialNodes={tree} /></NogginSettingsProvider>);
    const readyBtn = document.querySelector<HTMLButtonElement>('.noggin-state-rail-btn[data-state-filter="ready"]')!;
    expect(readyBtn).toHaveAttribute('data-hide-mode', 'hide');
    expect(readyBtn.querySelector('.noggin-state-rail-dot')).not.toBeNull();
    expect(labels()).toEqual(['2']);

    const user = userEvent.setup();
    await setHideStateMode(user, 'Done', 'Hide');
    await setHideStateMode(user, 'Ready', 'Show');
    expect(labels()).toEqual(['1', '1.1', '1.2']);
    expect(JSON.parse(data.get('noggin.settings')!).noggins[TEST_NOGGIN_URI]).toEqual({ 'tree.hiddenStates': ['done'] });
  });

  it('hides paused branches as a whole in Natural, while Pulse omits the state rail and ignores tree.hiddenStates', async () => {
    const n = await openMemoryNoggin();
    const pausedRoot = (await n.add({ by: 'user', title: 'Paused tranche' })).targetKey!;
    await n.edit({ by: 'user', key: pausedRoot, paused: true });
    const openChild = (await n.add({ by: 'user', title: 'Open child', placement: { kind: 'into', anchor: pausedRoot } })).targetKey!;
    await n.edit({ by: 'user', key: openChild, status: 'in_progress' });
    const doneChild = (await n.add({ by: 'user', title: 'Done child', placement: { kind: 'into', anchor: pausedRoot } })).targetKey!;
    await n.done({ by: 'user', key: doneChild });
    const activeRoot = (await n.add({ by: 'user', title: 'Active root' })).targetKey!;

    const data = new Map<string, string>();
    const store = createBrowserSettingsStore({
      storage: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => { data.set(k, v); },
      } as Storage,
    });
    // Hiding In progress hides Open child even under a paused parent.
    await store.set('tree.hiddenStates', ['in_progress'], TEST_NOGGIN_URI);

    const actions = mockActions({ noggin: n });
    const { rerender } = render(
      <NogginSettingsProvider store={store}>
        <NogginTree
          fileId={TEST_NOGGIN_URI}
          nodes={projectTree(n)}
          actions={actions}
          onSelect={vi.fn()}
          onRequestRename={vi.fn()}
          listWidth={800}
          listHeight={600}
        />
      </NogginSettingsProvider>,
    );

    expect(document.querySelector('.noggin-state-rail')).not.toBeNull();
    expect(screen.queryByText('Open child')).not.toBeInTheDocument();
    expect(screen.getByText('Done child')).toBeInTheDocument();
    expect(screen.getByText('Paused tranche')).toBeInTheDocument();

    // Hiding Paused automatically prunes the entire paused tranche (including Open child and Done child) in Natural.
    await act(async () => {
      await store.set('tree.hiddenStates', ['paused'], TEST_NOGGIN_URI);
    });
    rerender(
      <NogginSettingsProvider store={store}>
        <NogginTree
          fileId={TEST_NOGGIN_URI}
          nodes={projectTree(n)}
          actions={actions}
          onSelect={vi.fn()}
          onRequestRename={vi.fn()}
          listWidth={800}
          listHeight={600}
        />
      </NogginSettingsProvider>,
    );
    expect(screen.queryByText('Paused tranche')).not.toBeInTheDocument();
    expect(screen.queryByText('Open child')).not.toBeInTheDocument();
    expect(screen.queryByText('Done child')).not.toBeInTheDocument();
    expect(screen.getByText('Active root')).toBeInTheDocument();

    // Switching to Pulse hides the state visibility rail and shows all history events regardless of tree.hiddenStates.
    const user = userEvent.setup();
    await selectView(user, 'Pulse');
    expect(document.querySelector('.noggin-state-rail')).toBeNull();
    expect(screen.getAllByText('Paused tranche').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Open child').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Done child').length).toBeGreaterThan(0);
    expect(screen.getByText('Active root')).toBeInTheDocument();

    // Switching back to Natural restores the rail and the saved paused filter intact.
    await selectView(user, 'Natural');
    expect(document.querySelector('.noggin-state-rail')).not.toBeNull();
    expect(screen.queryByText('Paused tranche')).not.toBeInTheDocument();
    expect(screen.getByText('Active root')).toBeInTheDocument();
    expect(activeRoot).toBeTruthy();
    await n.dispose();
  });

  it('the Flow picker groups rows by state, starts Done collapsed, and saves tree.view', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    } as Storage;
    const store = createBrowserSettingsStore({ storage });
    const tree = basicTree();
    tree[1] = { ...tree[1]!, status: 'done' };

    render(<NogginSettingsProvider store={store}><Harness initialNodes={tree} /></NogginSettingsProvider>);
    const user = userEvent.setup();
    await selectView(user, 'Flow');
    expect(screen.getByRole('button', { name: 'View: Flow' })).toBeInTheDocument();
    expect(JSON.parse(data.get('noggin.settings')!).noggins[TEST_NOGGIN_URI]).toEqual({ 'tree.view': 'flow' });

    const groups = Array.from(document.querySelectorAll('.noggin-flow-group'));
    expect(groups.map((g) => g.querySelector('.noggin-flow-group-name')!.textContent))
      .toEqual(['Draft', 'Ready', 'In progress', 'Done', 'Paused', 'Waiting']);
    expect(groups.map((g) => g.querySelector('.noggin-flow-group-count')!.textContent))
      .toEqual(['0', '3', '0', '1', '0', '0']);
    // First section has no top gap; subsequent sections add vertical whitespace separation.
    const slots = Array.from(document.querySelectorAll('.noggin-flow-group-slot'));
    expect(slots[0]).not.toHaveClass('has-top-gap');
    for (const slot of slots.slice(1)) {
      expect(slot).toHaveClass('has-top-gap');
    }
    expect(labels()).toEqual(['1', '1.1', '1.2']);

    await user.click(groups[3] as HTMLElement);
    expect(labels()).toEqual(['1', '1.1', '1.2', '2']);
    await selectView(user, 'Natural');
    expect(screen.getByRole('button', { name: 'View: Natural' })).toBeInTheDocument();
    expect(labels()).toEqual(['1', '1.1', '1.2', '2']);
  });

  it('Pulse projects persisted history, selects items on click, honors search, and omits the state filter rail', async () => {
    const n = await openMemoryNoggin();
    const data = new Map<string, string>();
    const store = createBrowserSettingsStore({
      storage: {
        getItem: (key: string) => data.get(key) ?? null,
        setItem: (key: string, value: string) => { data.set(key, value); },
      } as Storage,
    });
    const onSelect = vi.fn();
    try {
      const aKey = (await n.add({ by: 'user', title: 'Alpha' })).targetKey!;
      const bKey = (await n.add({ by: 'user', title: 'Bravo' })).targetKey!;
      render(<NogginSettingsProvider store={store}>
        <NogginTree nodes={projectTree(n)} fileId={TEST_NOGGIN_URI} actions={mockActions({ noggin: n })} onSelect={onSelect} listWidth={400} listHeight={400} />
      </NogginSettingsProvider>);
      const user = userEvent.setup();
      await act(async () => {
        await n.note({ by: 'agent:test', key: bKey, text: 'Recent note text' });
        await n.note({ by: 'user', key: aKey, text: 'Newest note text' });
      });
      await selectView(user, 'Pulse');
      expect(document.querySelector('.noggin-state-rail')).toBeNull();
      expect(screen.getByText('Recent note text')).toBeInTheDocument();
      expect(screen.getByText('Newest note text')).toBeInTheDocument();
      const agentChips = Array.from(document.querySelectorAll('.noggin-timeline-agent'));
      expect(agentChips.some((chip) => chip.textContent?.includes('test'))).toBe(true);
      expect(agentChips.find((chip) => chip.textContent?.includes('test'))).toHaveAttribute('data-presence', 'active');
      expect(document.querySelector('.noggin-row-activity')).toBeNull();
      const search = screen.getByRole('searchbox', { name: 'Search items' });
      await user.type(search, 'Bravo');
      expect(screen.getByText('Recent note text')).toBeInTheDocument();
      expect(screen.queryByText('Newest note text')).toBeNull();
      await user.clear(search);
      await user.click(getRow('2'));
      expect(onSelect).toHaveBeenLastCalledWith(bKey);
      // Persisted tree.hiddenStates does not hide events in Pulse.
      await act(async () => {
        await store.set('tree.hiddenStates', ['ready'], TEST_NOGGIN_URI);
      });
      expect(screen.getByText('Recent note text')).toBeInTheDocument();
      await user.type(search, 'NoSuchItem');
      expect(screen.getByText('No items match this search.')).toBeInTheDocument();
      expect(store.get('tree.view', TEST_NOGGIN_URI)).toBe('timeline');
    } finally { await n.dispose(); }
  });

  it('the flow view tags a waiting item with the unfinished items it waits on', async () => {
    const storage = new Map<string, string>();
    const store = createBrowserSettingsStore({
      storage: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => { storage.set(k, v); } } as Storage,
    });
    await store.set('tree.view', 'flow', TEST_NOGGIN_URI);
    const tree = basicTree();
    tree[1] = { ...tree[1]!, waiting: true };
    const items: Record<string, object> = {
      k1: { key: 'k1', title: 'A', status: 'pending', history: [] },
      k1c1: { key: 'k1c1', title: 'A.1', status: 'done', history: [] },
      k2: { key: 'k2', title: 'B', status: 'pending', history: [], after: ['k1', 'k1c1'] },
    };
    const actions = mockActions();
    actions.noggin = { ...actions.noggin, findByKey: (k: string) => items[k] ?? null } as typeof actions.noggin;

    render(<NogginSettingsProvider store={store}><Harness initialNodes={tree} actions={actions} /></NogginSettingsProvider>);
    const tags = Array.from(getRow('2').querySelectorAll('.noggin-flow-blocker'));
    expect(tags.map((t) => t.querySelector('.noggin-flow-blocker-title')?.textContent)).toEqual(['A']);
  });
});

describe('<NogginTree> — state icons', () => {
  it("offers a button per state on the selected row's expanded card, pressing the current one", async () => {
    const noggin = withBy(await openMemoryNoggin(), 'user');
    try {
      const a = (await noggin.add({ by: 'user', title: 'A' })).targetKey!;
      const key = (await noggin.add({ by: 'user', title: 'A.1', status: 'in_progress', placement: { kind: 'into', anchor: a } })).targetKey!;
      const actions = {
        ...createNogginActions(noggin),
        setStatus: vi.fn(), setPaused: vi.fn(), toggleDone: vi.fn(), setArchived: vi.fn(),
      };
      const onSelect = vi.fn();
      await renderWithExpandedCard(
        <NogginTree
          nodes={projectTree(noggin)}
          selectedId={key}
          fileId={TEST_NOGGIN_URI}
          actions={actions as unknown as NogginActions}
          listWidth={640}
          listHeight={400}
          onSelect={onSelect}
        />,
      );

      // Only the selected row shows a card.
      expect(within(getRow('1')).queryByRole('group', { name: 'Set state' })).toBeNull();
      const buttons = within(within(getRow('1.1')).getByRole('group', { name: 'Set state' })).getAllByRole('button');
      expect(buttons.map((b) => [b.getAttribute('aria-label'), b.getAttribute('aria-pressed')])).toEqual([
        ['Draft', 'false'], ['Ready', 'false'], ['In progress', 'true'], ['Paused', 'false'], ['Done', 'false'], ['Archived', 'false'],
      ]);

      const user = userEvent.setup();
      await user.click(buttons[0]!);
      expect(actions.setStatus).toHaveBeenCalledWith(key, 'draft');
      await user.click(buttons[3]!);
      expect(actions.setPaused).toHaveBeenCalledWith(key, true);
      await user.click(buttons[4]!);
      expect(actions.toggleDone).toHaveBeenCalledWith(key, false);
      await user.click(buttons[5]!);
      expect(actions.setArchived).toHaveBeenCalledWith(key, true);
      expect(onSelect).not.toHaveBeenCalled();
    } finally { await noggin.dispose(); }
  });

  it('renders archived items with their underlying state inside the archived overlay', async () => {
    const data = new Map<string, string>();
    const store = createBrowserSettingsStore({
      storage: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => { data.set(k, v); },
      } as Storage,
    });
    await store.set('tree.hiddenStates', [], TEST_NOGGIN_URI);
    const nodes = [
      { id: 'k1', key: 'k1', path: '1', title: 'Done archived', status: 'done' as const, archived: true, noteCount: 0, children: [] },
      { id: 'k2', key: 'k2', path: '2', title: 'Draft archived', status: 'draft' as const, archived: true, noteCount: 0, children: [] },
    ];
    render(
      <NogginSettingsProvider store={store}>
        <div style={{ width: 500, height: 300 }}>
          <NogginTree
            nodes={nodes}
            fileId={TEST_NOGGIN_URI}
            actions={mockActions()}
            selectedId={null}
            onSelect={vi.fn()}
            listWidth={500}
            listHeight={300}
          />
        </div>
      </NogginSettingsProvider>,
    );

    const doneIcon = within(getRow('1')).getByRole('img', { name: 'State: Archived (Done)' });
    expect(doneIcon).toHaveClass('done-icon', 'done', 'is-archived');
    expect(doneIcon.querySelector('.noggin-state-glyph.is-archived .noggin-state-glyph-inner')?.textContent).toBe('✓');

    const draftIcon = within(getRow('2')).getByRole('img', { name: 'State: Archived (Draft)' });
    expect(draftIcon).toHaveClass('done-icon', 'draft', 'is-archived');
    expect(draftIcon.querySelector('.noggin-state-glyph.is-archived .noggin-state-glyph-inner')?.textContent).toBe('◌');
  });

  it('archiving a parent with unarchived descendants opens the subtree confirmation dialog', async () => {
    const noggin = withBy(await openMemoryNoggin(), 'user');
    try {
      const pKey = (await noggin.add({ by: 'user', title: 'Epic' })).targetKey!;
      const cKey = (await noggin.add({ by: 'user', title: 'Task', placement: { kind: 'into', anchor: pKey } })).targetKey!;
      const actions = createNogginActions(noggin);
      await renderWithExpandedCard(
        <NogginTree
          nodes={projectTree(noggin)}
          selectedId={pKey}
          fileId={TEST_NOGGIN_URI}
          actions={actions}
          listWidth={640}
          listHeight={400}
          onSelect={() => {}}
        />,
      );
      const user = userEvent.setup();
      await user.click(within(getRow('1')).getByRole('button', { name: 'Archived' }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('Unarchived subitems (1)')).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Archive subtree (2)' }));
      await waitFor(() => {
        expect((noggin.findByKey(pKey) as { archived?: boolean }).archived).toBe(true);
        expect((noggin.findByKey(cKey) as { archived?: boolean }).archived).toBe(true);
      });
    } finally { await noggin.dispose(); }
  });

  it("copies the selected row's key from its card, and enables Paste once a reference is copied", async () => {
    const noggin = withBy(await openMemoryNoggin(), 'user');
    try {
      const key = (await noggin.add({ by: 'user', title: 'A' })).targetKey!;
      const onSelect = vi.fn();
      const user = userEvent.setup();
      await renderWithExpandedCard(
        <NogginTree
          nodes={projectTree(noggin)}
          selectedId={key}
          fileId={TEST_NOGGIN_URI}
          actions={createNogginActions(noggin)}
          listWidth={640}
          listHeight={400}
          onSelect={onSelect}
        />,
      );
      const card = within(getRow('1'));
      await user.click(card.getByRole('button', { name: 'Copy' }));
      await user.click(screen.getByRole('menuitem', { name: 'Item key' }));
      expect(await navigator.clipboard.readText()).toBe(key);
      expect(onSelect).not.toHaveBeenCalled();

      expect(card.getByRole('button', { name: 'Paste' })).toBeDisabled();
      await user.click(card.getByRole('button', { name: 'Copy' }));
      await user.click(screen.getByRole('menuitem', { name: 'Reference' }));
      expect(card.getByRole('button', { name: 'Paste' })).toBeEnabled();
    } finally { await noggin.dispose(); }
  });
});

describe('<NogginTree> — keyboard add gestures', () => {
  // Each test focuses the tree, asserts the named action fires with
  // the focused row's key, and that the keystroke did NOT escape
  // the tree (which is the Tab-leak bug we keep regressing).

  let actions: ReturnType<typeof mockActions>;

  beforeEach(() => {
    actions = mockActions();
  });

  function setupFocused() {
    render(<Harness initialSelected="k1c2" actions={actions} />);
    // selectedId flows through to arborist via the effect; arborist
    // focuses the [role=tree] element via selectionFollowsFocus.
    act(() => { getTreeRoot().focus(); });
  }

  it('Enter on focused row fires addSiblingAfter', () => {
    setupFocused();
    fireEvent.keyDown(getTreeRoot(), { key: 'Enter', code: 'Enter' });
    expect(actions.addSiblingAfter).toHaveBeenCalledWith('k1c2');
  });

  it('Shift+Enter fires addSiblingBefore', () => {
    setupFocused();
    fireEvent.keyDown(getTreeRoot(), { key: 'Enter', code: 'Enter', shiftKey: true });
    expect(actions.addSiblingBefore).toHaveBeenCalledWith('k1c2');
  });

  it('Ctrl+Enter fires addChild', () => {
    setupFocused();
    fireEvent.keyDown(getTreeRoot(), { key: 'Enter', code: 'Enter', ctrlKey: true });
    expect(actions.addChild).toHaveBeenCalledWith('k1c2');
  });

  it('Ctrl+Home fires addFirstSibling', () => {
    setupFocused();
    fireEvent.keyDown(getTreeRoot(), { key: 'Home', code: 'Home', ctrlKey: true });
    expect(actions.addFirstSibling).toHaveBeenCalledWith('k1c2');
  });

  it('Ctrl+End fires addLastSibling', () => {
    setupFocused();
    fireEvent.keyDown(getTreeRoot(), { key: 'End', code: 'End', ctrlKey: true });
    expect(actions.addLastSibling).toHaveBeenCalledWith('k1c2');
  });
});

describe('<NogginTree> — keyboard move gestures', () => {
  let actions: ReturnType<typeof mockActions>;

  beforeEach(() => {
    actions = mockActions();
  });

  function setupFocused() {
    render(<Harness initialSelected="k1c2" actions={actions} />);
    act(() => { getTreeRoot().focus(); });
  }

  it('Tab on focused row fires demote and DOES NOT move browser focus out of tree', () => {
    setupFocused();
    const before = document.activeElement;
    fireEvent.keyDown(getTreeRoot(), { key: 'Tab', code: 'Tab' });
    expect(actions.demote).toHaveBeenCalledWith('k1c2');
    // Tab must NOT leak — focus stays on the tree element.
    expect(document.activeElement).toBe(before);
  });

  it('Shift+Tab fires promote and does not leak focus', () => {
    setupFocused();
    const before = document.activeElement;
    fireEvent.keyDown(getTreeRoot(), { key: 'Tab', code: 'Tab', shiftKey: true });
    expect(actions.promote).toHaveBeenCalledWith('k1c2');
    expect(document.activeElement).toBe(before);
  });

  it('Alt+ArrowUp / ArrowDown fire moveUp / moveDown', () => {
    setupFocused();
    fireEvent.keyDown(getTreeRoot(), { key: 'ArrowUp', code: 'ArrowUp', altKey: true });
    fireEvent.keyDown(getTreeRoot(), { key: 'ArrowDown', code: 'ArrowDown', altKey: true });
    expect(actions.moveUp).toHaveBeenCalledWith('k1c2');
    expect(actions.moveDown).toHaveBeenCalledWith('k1c2');
  });

  it('Alt+Home / End fire moveToFirst / moveToLast', () => {
    setupFocused();
    fireEvent.keyDown(getTreeRoot(), { key: 'Home', code: 'Home', altKey: true });
    fireEvent.keyDown(getTreeRoot(), { key: 'End', code: 'End', altKey: true });
    expect(actions.moveToFirst).toHaveBeenCalledWith('k1c2');
    expect(actions.moveToLast).toHaveBeenCalledWith('k1c2');
  });
});

describe('<NogginTree> — inline rename', () => {
  it('renders a rename input when renamingId matches a row', async () => {
    render(<Harness initialRenaming="k1c2" />);
    const row = getRow('1.2');
    const input = within(row).getByRole('textbox') as HTMLInputElement;
    expect(input).toBeInTheDocument();
    // Focus is scheduled via queueMicrotask; flush it.
    await act(async () => { await Promise.resolve(); });
    expect(document.activeElement).toBe(input);
  });

  it('Enter in rename input commits via actions.rename', () => {
    const actions = mockActions();
    render(<Harness initialRenaming="k1c2" actions={actions} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'edited' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(actions.rename).toHaveBeenCalledWith('k1c2', 'edited');
  });

  it('Escape in rename input calls onRenameCancel', () => {
    const onRenameCancel = vi.fn();
    render(<Harness initialRenaming="k1c2" onRenameCancel={onRenameCancel} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' });
    expect(onRenameCancel).toHaveBeenCalled();
  });

  it('empty trimmed value on Enter calls onRenameCancel (no rename action)', () => {
    const actions = mockActions();
    const onRenameCancel = vi.fn();
    render(<Harness initialRenaming="k1c2" actions={actions} onRenameCancel={onRenameCancel} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(actions.rename).not.toHaveBeenCalled();
    expect(onRenameCancel).toHaveBeenCalled();
  });
});

describe('<NogginTree> — auto-commit on add/move during rename', () => {
  // The bug: with the rename input focused, hitting Ctrl+Home (etc.)
  // before Enter would silently lose the typed text and never
  // dispatch the gesture. Fix: input.onKeyDown intercepts add/move
  // gestures, commits via actions.rename, then dispatches the
  // corresponding named action.

  it('Ctrl+Home with typed title: commits, then fires addFirstSibling', () => {
    const actions = mockActions();
    render(<Harness initialRenaming="k1c2" actions={actions} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'typed-title' } });
    fireEvent.keyDown(input, { key: 'Home', code: 'Home', ctrlKey: true });
    expect(actions.rename).toHaveBeenCalledWith('k1c2', 'typed-title');
    expect(actions.addFirstSibling).toHaveBeenCalledWith('k1c2');
    // Ordering: rename call must come before the gesture so the engine
    // queue serializes the title edit before the add.
    expect(actions.rename.mock.invocationCallOrder[0]).toBeLessThan(actions.addFirstSibling.mock.invocationCallOrder[0]);
  });

  it('Ctrl+Enter with typed title commits then fires addChild', () => {
    const actions = mockActions();
    render(<Harness initialRenaming="k1c2" actions={actions} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'typed-title' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', ctrlKey: true });
    expect(actions.rename).toHaveBeenCalledWith('k1c2', 'typed-title');
    expect(actions.addChild).toHaveBeenCalledWith('k1c2');
  });

  it('Alt+ArrowDown with typed title commits then fires moveDown', () => {
    const actions = mockActions();
    render(<Harness initialRenaming="k1c2" actions={actions} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'before-move' } });
    fireEvent.keyDown(input, { key: 'ArrowDown', code: 'ArrowDown', altKey: true });
    expect(actions.rename).toHaveBeenCalledWith('k1c2', 'before-move');
    expect(actions.moveDown).toHaveBeenCalledWith('k1c2');
  });

  it('add/move gesture with EMPTY input cancels and does NOT fire actions', () => {
    const actions = mockActions();
    const onRenameCancel = vi.fn();
    render(
      <Harness
        initialRenaming="k1c2"
        actions={actions}
        onRenameCancel={onRenameCancel}
      />
    );
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    // Input defaultValues to the existing title; clear it to simulate
    // "user hit the gesture with nothing typed".
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Home', code: 'Home', ctrlKey: true });
    expect(actions.rename).not.toHaveBeenCalled();
    expect(actions.addFirstSibling).not.toHaveBeenCalled();
    expect(onRenameCancel).toHaveBeenCalled();
  });

  it('Tab in rename input commits then fires demote (outliner convention)', () => {
    const actions = mockActions();
    render(<Harness initialRenaming="k1c2" actions={actions} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'demote-me' } });
    fireEvent.keyDown(input, { key: 'Tab', code: 'Tab' });
    expect(actions.rename).toHaveBeenCalledWith('k1c2', 'demote-me');
    expect(actions.demote).toHaveBeenCalledWith('k1c2');
  });

  it('Shift+Tab in rename input commits then fires promote', () => {
    const actions = mockActions();
    render(<Harness initialRenaming="k1c2" actions={actions} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'promote-me' } });
    fireEvent.keyDown(input, { key: 'Tab', code: 'Tab', shiftKey: true });
    expect(actions.rename).toHaveBeenCalledWith('k1c2', 'promote-me');
    expect(actions.promote).toHaveBeenCalledWith('k1c2');
  });

  it('Tab with UNCHANGED title cancels rename then fires demote (no stale renamingId)', () => {
    const actions = mockActions();
    const onRenameCancel = vi.fn();
    render(
      <Harness
        initialRenaming="k1c2"
        actions={actions}
        onRenameCancel={onRenameCancel}
      />
    );
    // defaultValue is the existing title 'A.2'; don't change it.
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.keyDown(input, { key: 'Tab', code: 'Tab' });
    expect(actions.rename).not.toHaveBeenCalled();
    expect(onRenameCancel).toHaveBeenCalled();
    expect(actions.demote).toHaveBeenCalledWith('k1c2');
    expect(onRenameCancel.mock.invocationCallOrder[0]).toBeLessThan(actions.demote.mock.invocationCallOrder[0]);
  });
});

describe('<NogginTree> — arrow keys during rename', () => {
  // The user reported: typing then ArrowUp would clear the input. The
  // rule we want: ArrowUp / ArrowDown commits (or cancels if
  // empty/unchanged) and then moves keyboard navigation to the
  // prev/next row. Home, End, ArrowLeft, ArrowRight are left to the
  // input as normal text-navigation keys.

  it('ArrowUp with typed title: commits then advances selection up', async () => {
    const actions = mockActions();
    const onSelect = vi.fn();
    render(
      <Harness
        initialRenaming="k1c2"
        initialSelected="k1c2"
        actions={actions}
        onSelect={onSelect}
      />
    );
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'half-typed' } });
    fireEvent.keyDown(input, { key: 'ArrowUp', code: 'ArrowUp' });
    expect(actions.rename).toHaveBeenCalledWith('k1c2', 'half-typed');
    // tree.focus is dispatched on the next microtask.
    await act(async () => { await Promise.resolve(); });
    // Selection should have advanced to the previous visible row.
    expect(onSelect).toHaveBeenCalledWith('k1c1');
  });

  it('ArrowDown with typed title: commits then advances selection down', async () => {
    const actions = mockActions();
    const onSelect = vi.fn();
    render(
      <Harness
        initialRenaming="k1c1"
        initialSelected="k1c1"
        actions={actions}
        onSelect={onSelect}
      />
    );
    const input = within(getRow('1.1')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'half-typed' } });
    fireEvent.keyDown(input, { key: 'ArrowDown', code: 'ArrowDown' });
    expect(actions.rename).toHaveBeenCalledWith('k1c1', 'half-typed');
    await act(async () => { await Promise.resolve(); });
    expect(onSelect).toHaveBeenCalledWith('k1c2');
  });

  it('ArrowUp with empty input: cancels (no rename) and still advances', async () => {
    const actions = mockActions();
    const onRenameCancel = vi.fn();
    const onSelect = vi.fn();
    render(
      <Harness
        initialRenaming="k1c2"
        initialSelected="k1c2"
        actions={actions}
        onRenameCancel={onRenameCancel}
        onSelect={onSelect}
      />
    );
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'ArrowUp', code: 'ArrowUp' });
    expect(actions.rename).not.toHaveBeenCalled();
    expect(onRenameCancel).toHaveBeenCalled();
    await act(async () => { await Promise.resolve(); });
    expect(onSelect).toHaveBeenCalledWith('k1c1');
  });

  it('ArrowUp with unchanged input (matches existing title): cancels and advances', async () => {
    const actions = mockActions();
    const onRenameCancel = vi.fn();
    const onSelect = vi.fn();
    render(
      <Harness
        initialRenaming="k1c2"
        initialSelected="k1c2"
        actions={actions}
        onRenameCancel={onRenameCancel}
        onSelect={onSelect}
      />
    );
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    // The defaultValue is 'A.2'; leaving it unchanged should be cancel.
    fireEvent.keyDown(input, { key: 'ArrowUp', code: 'ArrowUp' });
    expect(actions.rename).not.toHaveBeenCalled();
    expect(onRenameCancel).toHaveBeenCalled();
    await act(async () => { await Promise.resolve(); });
    expect(onSelect).toHaveBeenCalledWith('k1c1');
  });

  it('Home and End in rename input are NOT intercepted (text-edit keys)', () => {
    const actions = mockActions();
    const onSelect = vi.fn();
    render(
      <Harness
        initialRenaming="k1c2"
        initialSelected="k1c2"
        actions={actions}
        onSelect={onSelect}
      />
    );
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.keyDown(input, { key: 'Home', code: 'Home' });
    fireEvent.keyDown(input, { key: 'End', code: 'End' });
    fireEvent.keyDown(input, { key: 'ArrowLeft', code: 'ArrowLeft' });
    fireEvent.keyDown(input, { key: 'ArrowRight', code: 'ArrowRight' });
    // Shift+Home/End (text selection)
    fireEvent.keyDown(input, { key: 'Home', code: 'Home', shiftKey: true });
    fireEvent.keyDown(input, { key: 'End',  code: 'End',  shiftKey: true });
    expect(actions.rename).not.toHaveBeenCalled();
    // No structural / move gesture fired.
    expect(actions.demote).not.toHaveBeenCalled();
    expect(actions.promote).not.toHaveBeenCalled();
    expect(actions.moveUp).not.toHaveBeenCalled();
    expect(actions.moveDown).not.toHaveBeenCalled();
    // Selection (and therefore DOM focus) must NOT move to another row.
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('Space and Delete and printable characters in rename input do NOT fire tree gestures', () => {
    const actions = mockActions();
    const onSelect = vi.fn();
    render(
      <Harness
        initialRenaming="k1c2"
        initialSelected="k1c2"
        actions={actions}
        onSelect={onSelect}
      />
    );
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.keyDown(input, { key: ' ', code: 'Space' });
    fireEvent.keyDown(input, { key: 'Delete', code: 'Delete' });
    fireEvent.keyDown(input, { key: 'a', code: 'KeyA' });
    fireEvent.keyDown(input, { key: 'A', code: 'KeyA', shiftKey: true });
    expect(actions.toggleDone).not.toHaveBeenCalled();
    expect(actions.delete).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe('<NogginTree> — open details', () => {
  it('omits the row details button when onOpenDetails is not provided', () => {
    render(<Harness />);
    expect(screen.queryByRole('button', { name: 'Open details' })).toBeNull();
  });

  it('opens details from the card or by double-clicking a row, ignoring double-clicks on buttons', async () => {
    const noggin = withBy(await openMemoryNoggin(), 'user');
    try {
      const parent = (await noggin.add({ by: 'user', title: 'A' })).targetKey!;
      const key = (await noggin.add({ by: 'user', title: 'A.1', placement: { kind: 'into', anchor: parent } })).targetKey!;
      const onOpenDetails = vi.fn();
      await renderWithExpandedCard(
        <NogginTree
          nodes={projectTree(noggin)}
          selectedId={key}
          fileId={TEST_NOGGIN_URI}
          actions={createNogginActions(noggin)}
          listWidth={640}
          listHeight={400}
          onSelect={() => {}}
          onOpenDetails={onOpenDetails}
        />,
      );
      const row = getRow('1.1');
      fireEvent.click(within(row).getByRole('button', { name: 'Open details' }));
      expect(onOpenDetails).toHaveBeenLastCalledWith(key);

      fireEvent.doubleClick(within(row).getByText('A.1'));
      expect(onOpenDetails).toHaveBeenCalledTimes(2);

      fireEvent.doubleClick(within(getRow('1')).getByRole('button', { name: 'Collapse' }));
      fireEvent.doubleClick(within(row).getByRole('button', { name: 'Copy' }));
      expect(onOpenDetails).toHaveBeenCalledTimes(2);
    } finally { await noggin.dispose(); }
  });
});

describe('<NogginTree> — automatic detail folding', () => {
  function memoryStorage(): Storage {
    const map = new Map<string, string>();
    return {
      get length() { return map.size; },
      clear() { map.clear(); },
      getItem(k: string) { return map.get(k) ?? null; },
      key(i: number) { return Array.from(map.keys())[i] ?? null; },
      removeItem(k: string) { map.delete(k); },
      setItem(k: string, v: string) { map.set(k, v); },
    };
  }

  function foldFixture(opts: {
    phase0ChildStatus?: NogginNode['status'];
    followUpsPaused?: boolean;
    followUpsChildPaused?: boolean;
    activeStatus?: NogginNode['status'];
    activeChildStatus?: NogginNode['status'];
  } = {}): NogginNode[] {
    return [
      {
        id: 'p0', key: 'p0', path: '1', title: 'Phase 0', status: 'done', noteCount: 0,
        children: [
          { id: 'p0-1', key: 'p0-1', path: '1.1', title: 'Spike check', status: opts.phase0ChildStatus ?? 'done', noteCount: 0, children: [] },
        ],
      },
      {
        id: 'pf', key: 'pf', path: '2', title: 'Follow-ups', status: 'pending', ...(opts.followUpsPaused ?? true ? { paused: true } : {}), noteCount: 0,
        children: [
          { id: 'pf-1', key: 'pf-1', path: '2.1', title: 'Conditional item', status: 'pending', ...(opts.followUpsChildPaused ?? true ? { paused: true } : {}), noteCount: 0, children: [] },
        ],
      },
      {
        id: 'act', key: 'act', path: '3', title: 'Active epic', status: opts.activeStatus ?? 'in_progress', noteCount: 0,
        children: [
          { id: 'act-1', key: 'act-1', path: '3.1', title: 'Active task', status: opts.activeChildStatus ?? 'done', noteCount: 0, children: [] },
        ],
      },
    ];
  }

  it('defaults off, persists per-noggin via Hide menu, folds matching branches, respects user expand, auto-opens on divergence, and holds off when a descendant is selected', async () => {
    const user = userEvent.setup();
    const store = createBrowserSettingsStore({ storage: memoryStorage() });
    const actions = mockActions();

    function Controlled({ nodes, initialSelected = null }: { nodes: NogginNode[]; initialSelected?: string | null }) {
      const [selectedId, setSelectedId] = useState<string | null>(initialSelected);
      return (
        <NogginSettingsProvider store={store}>
          <div style={{ width: 640, height: 400 }}>
            <NogginTree
              nodes={nodes}
              fileId="file:///repo/.noggin.yaml"
              selectedId={selectedId}
              listWidth={640}
              listHeight={400}
              actions={actions}
              onSelect={setSelectedId}
            />
          </div>
        </NogginSettingsProvider>
      );
    }

    const { rerender } = render(<Controlled nodes={foldFixture()} initialSelected="p0-1" />);

    // Default off: children of done and paused parents are visible.
    expect(screen.getByText('Spike check')).toBeInTheDocument();
    expect(screen.getByText('Conditional item')).toBeInTheDocument();
    expect(screen.getByText('Active task')).toBeInTheDocument();

    // Open More actions menu and enable Automatically fold (Hide states lives in its own Hide button).
    await user.click(screen.getByRole('button', { name: /^More actions\b/ }));
    expect(screen.queryByText('Hide states')).toBeNull();
    const autoFoldItem = screen.getByRole('menuitemcheckbox', { name: 'Automatically fold' });
    expect(autoFoldItem).toHaveAttribute('aria-checked', 'false');
    await user.click(autoFoldItem);

    expect(store.get('tree.autoFold', 'file:///repo/.noggin.yaml')).toBe(true);

    // Close menu.
    await user.keyboard('{Escape}');

    // Auto-fold does not add a numeric count badge to More actions.
    expect(screen.getByRole('button', { name: /^More actions\b/ }).querySelector('.noggin-tree-hide-count')).toBeNull();

    // Uniform done and paused branches folded; active stayed open; selection moved from p0-1 to p0.
    expect(screen.queryByText('Spike check')).toBeNull();
    expect(screen.queryByText('Conditional item')).toBeNull();
    expect(screen.getByText('Active task')).toBeInTheDocument();
    expect(getRow('1')).toHaveClass('selected');

    // User expands Phase 0 via twisty → pinned-open, stays open across unrelated updates.
    await user.click(within(getRow('1')).getByRole('button', { name: 'Expand' }));
    expect(screen.getByText('Spike check')).toBeInTheDocument();

    // Paused folds the whole branch, so a child becoming ready doesn't open it.
    rerender(<Controlled nodes={foldFixture({ followUpsChildPaused: false })} />);
    expect(screen.queryByText('Conditional item')).toBeNull();

    // Resuming Follow-ups itself auto-opens it while Phase 0 stays open.
    rerender(<Controlled nodes={foldFixture({ followUpsPaused: false, followUpsChildPaused: false })} />);
    expect(screen.getByText('Conditional item')).toBeInTheDocument();
    expect(screen.getByText('Spike check')).toBeInTheDocument();

    // Select Active task, then Active epic becomes done (matching child) → holds off folding because descendant is selected.
    fireEvent.click(getRow('3.1'));
    expect(getRow('3.1')).toHaveClass('selected');
    rerender(<Controlled nodes={foldFixture({ followUpsPaused: false, followUpsChildPaused: false, activeStatus: 'done', activeChildStatus: 'done' })} />);
    expect(screen.getByText('Active task')).toBeInTheDocument();

    // Explicitly click "Fold now" → folds pinned-open Phase 0 and Active epic, moves selection up to Active epic.
    await user.click(screen.getByRole('button', { name: /^More actions\b/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Fold now' }));
    expect(screen.queryByText('Spike check')).toBeNull();
    expect(screen.queryByText('Active task')).toBeNull();
    expect(getRow('3')).toHaveClass('selected');
    // Follow-ups is ready, so it remains open.
    expect(screen.getByText('Conditional item')).toBeInTheDocument();
  });

  it('restores auto-folded state after clearing search, folds in Flow view, and omits folding menu entries in Pulse view', async () => {
    const user = userEvent.setup();
    const store = createBrowserSettingsStore({ storage: memoryStorage() });
    await store.set('tree.autoFold', true, 'file:///repo/.noggin.yaml');
    const actions = mockActions();

    render(
      <NogginSettingsProvider store={store}>
        <div style={{ width: 640, height: 400 }}>
          <NogginTree
            nodes={foldFixture()}
            fileId="file:///repo/.noggin.yaml"
            selectedId={null}
            listWidth={640}
            listHeight={400}
            actions={actions}
            onSelect={() => {}}
          />
        </div>
      </NogginSettingsProvider>,
    );

    // Starts auto-folded on mount when tree.autoFold is already enabled.
    expect(screen.queryByText('Spike check')).toBeNull();

    // Search reveals matching hidden descendant; clearing search returns to folded overview.
    const searchInput = screen.getByRole('searchbox', { name: 'Search items' });
    await user.type(searchInput, 'Spike');
    expect(screen.getByText('Spike check')).toBeInTheDocument();
    await user.clear(searchInput);
    expect(screen.queryByText('Spike check')).toBeNull();

    // Flow view folds its Done group too, and offers the same folding and expand/collapse entries.
    await selectView(user, 'Flow');
    expect(screen.queryByText('Spike check')).toBeNull();
    await user.click(screen.getByRole('button', { name: /^More actions\b/ }));
    expect(screen.getByRole('menuitemcheckbox', { name: 'Automatically fold' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('menuitem', { name: 'Fold now' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Collapse all' })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Expand all' }));
    expect(screen.getByText('Spike check')).toBeInTheDocument();

    // Pulse has no branches to fold.
    await selectView(user, 'Pulse');
    await user.click(screen.getByRole('button', { name: /^More actions\b/ }));
    expect(screen.getByRole('menuitemcheckbox', { name: 'Word wrap' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Automatically fold' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Fold now' })).toBeNull();
  });

  it('adds Expand all and Collapse all at the bottom of the More actions menu with a preceding separator', async () => {
    const user = userEvent.setup();
    const store = createBrowserSettingsStore({ storage: memoryStorage() });
    await store.set('tree.autoFold', true, 'file:///repo/.noggin.yaml');
    const actions = mockActions();

    function Controlled() {
      const [selectedId, setSelectedId] = useState<string | null>('act-1');
      return (
        <NogginSettingsProvider store={store}>
          <div style={{ width: 640, height: 400 }}>
            <NogginTree
              nodes={foldFixture()}
              fileId="file:///repo/.noggin.yaml"
              selectedId={selectedId}
              listWidth={640}
              listHeight={400}
              actions={actions}
              onSelect={(id) => setSelectedId(id)}
            />
          </div>
        </NogginSettingsProvider>
      );
    }

    render(<Controlled />);
    expect(screen.queryByText('Spike check')).toBeNull();
    expect(screen.getByText('Active task')).toBeInTheDocument();

    // Open More actions menu and verify overflowed tools appear in unified priority order
    // with separators around Word wrap between Collapse all and Fold now.
    await user.click(screen.getByRole('button', { name: /^More actions\b/ }));
    const menu = screen.getByRole('menu');
    const children = [...menu.children];
    const expandItem = screen.getByRole('menuitem', { name: 'Expand all' });
    const collapseItem = screen.getByRole('menuitem', { name: 'Collapse all' });
    const wordWrapItem = screen.getByRole('menuitemcheckbox', { name: 'Word wrap' });
    const foldItem = screen.getByRole('menuitem', { name: 'Fold now' });
    const autoFoldItem = screen.getByRole('menuitemcheckbox', { name: 'Automatically fold' });
    expect(children[0]).toBe(expandItem);
    expect(children[1]).toBe(collapseItem);
    expect(children[2]?.getAttribute('role')).toBe('separator');
    expect(children[3]).toBe(wordWrapItem);
    expect(children[4]?.getAttribute('role')).toBe('separator');
    expect(children[5]).toBe(foldItem);
    expect(children[6]).toBe(autoFoldItem);

    // Expand all opens every branch (including auto-folded Phase 0 and Follow-ups).
    await user.click(expandItem);
    expect(screen.getByText('Spike check')).toBeInTheDocument();
    expect(screen.getByText('Conditional item')).toBeInTheDocument();
    expect(screen.getByText('Active task')).toBeInTheDocument();

    // Collapse all collapses every branch and lifts selection from Active task to Active epic.
    await user.click(screen.getByRole('button', { name: /^More actions\b/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Collapse all' }));
    expect(screen.queryByText('Spike check')).toBeNull();
    expect(screen.queryByText('Conditional item')).toBeNull();
    expect(screen.queryByText('Active task')).toBeNull();
    expect(getRow('3')).toHaveClass('selected');
  });

  it('toggles global tree.wordWrap from the Tools tab across Natural, Flow, Orient, and Pulse (and hides it in Markdown)', async () => {
    const user = userEvent.setup();
    const store = createBrowserSettingsStore({ storage: memoryStorage() });
    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [{ key: 'a', parentKey: null, title: 'A long title for wrap testing', status: 'in_progress', createdAt: '2026-01-01T00:00:00Z', history: [] }],
      },
    });
    const actions = { ...mockActions(), noggin };

    try {
      const { container } = render(
        <NogginSettingsProvider store={store}>
          <div style={{ width: 640, height: 400 }}>
            <NogginTree
              nodes={foldFixture()}
              fileId="file:///repo/.noggin.yaml"
              selectedId="act-1"
              listWidth={640}
              listHeight={400}
              actions={actions}
              onSelect={() => {}}
            />
          </div>
        </NogginSettingsProvider>,
      );

      const root = () => container.querySelector('.noggin-tree-root')!;
      expect(store.get('tree.wordWrap')).toBe(false);
      expect(root()).not.toHaveClass('noggin-tree--wrap');

      // Enable word wrap via Tools tab (overflow menu when unmeasured in jsdom).
      await user.click(screen.getByRole('button', { name: /^More actions\b/ }));
      const wrapItem = screen.getByRole('menuitemcheckbox', { name: 'Word wrap' });
      expect(wrapItem).toHaveAttribute('aria-checked', 'false');
      await user.click(wrapItem);
      expect(store.get('tree.wordWrap')).toBe(true);
      expect(root()).toHaveClass('noggin-tree--wrap');
      await user.keyboard('{Escape}');

      // Carries over to Flow, Orient, and Pulse views.
      await selectView(user, 'Flow');
      expect(root()).toHaveClass('noggin-tree--wrap');
      await selectView(user, 'Orient');
      expect(root()).toHaveClass('noggin-tree--wrap');
      await selectView(user, 'Pulse');
      expect(root()).toHaveClass('noggin-tree--wrap');

      // Markdown already wraps naturally, so Word wrap is omitted there.
      await selectView(user, 'Markdown');
      expect(root()).not.toHaveClass('noggin-tree--wrap');
      expect(screen.queryByRole('button', { name: 'Word wrap' })).toBeNull();
      expect(screen.queryByRole('button', { name: /^More actions\b/ })).toBeNull();

      // Turning it back off in Natural clears the global setting and class.
      await selectView(user, 'Natural');
      await user.click(screen.getByRole('button', { name: /^More actions\b/ }));
      await user.click(screen.getByRole('menuitemcheckbox', { name: 'Word wrap' }));
      expect(store.get('tree.wordWrap')).toBe(false);
      expect(root()).not.toHaveClass('noggin-tree--wrap');
    } finally {
      await noggin.dispose();
    }
  });

  it('animates item entry with sibling FLIP, exit ghost, and external title vertical slot-roll', async () => {
    const noggin = await openMemoryNoggin();
    const first = await verbs.add(noggin, { by: 'agent:copilot/s1', title: 'Alpha' });
    const second = await verbs.add(noggin, { by: 'agent:copilot/s1', title: 'Beta' });

    const origAnimate = HTMLElement.prototype.animate;
    const origRect = HTMLElement.prototype.getBoundingClientRect;
    const calls: Array<{ el: HTMLElement; keyframes: Keyframe[] }> = [];
    const anims: Array<{ onfinish: (() => void) | null; oncancel: (() => void) | null; cancel: ReturnType<typeof vi.fn> }> = [];
    HTMLElement.prototype.animate = function mockAnimate(this: HTMLElement, keyframes: Keyframe[] | PropertyIndexedKeyframes | null) {
      const a = { onfinish: null, oncancel: null, cancel: vi.fn() };
      anims.push(a);
      calls.push({ el: this, keyframes: Array.isArray(keyframes) ? keyframes : [] });
      return a as unknown as Animation;
    };

    const rowTopByKey = new Map<string, number>([
      [first.targetKey!, 0],
      [second.targetKey!, 28],
    ]);
    HTMLElement.prototype.getBoundingClientRect = function mockRect(this: HTMLElement) {
      if (this.classList.contains('noggin-attention-flight-layer')) {
        return { left: 0, top: 0, right: 500, bottom: 240, width: 500, height: 240, x: 0, y: 0, toJSON() {} } as DOMRect;
      }
      if (this.classList.contains('noggin-row')) {
        const key = this.getAttribute('data-item-key') ?? '';
        const top = rowTopByKey.get(key) ?? 0;
        return { left: 0, top, right: 500, bottom: top + 28, width: 500, height: 28, x: 0, y: top, toJSON() {} } as DOMRect;
      }
      if (this.classList.contains('title')) {
        const key = this.closest('.noggin-row')?.getAttribute('data-item-key') ?? '';
        const top = (rowTopByKey.get(key) ?? 0) + 5;
        return { left: 48, top, right: 200, bottom: top + 18, width: 152, height: 18, x: 48, y: top, toJSON() {} } as DOMRect;
      }
      return origRect.call(this);
    };

    try {
      const actions = createNogginActions(noggin);
      const { container, rerender } = render(
        <NogginTree
          nodes={projectTree(noggin)}
          actions={actions}
          onSelect={() => {}}
          listWidth={500}
          listHeight={240}
        />,
      );
      expect(calls).toHaveLength(0);

      // 1. Insert item between Alpha and Beta -> Beta FLIP-slides down 28px, Middle glides in from -10px + wash.
      const middle = await verbs.add(noggin, {
        by: 'agent:copilot/s1',
        title: 'Middle',
        placement: { kind: 'after', anchor: first.targetKey! },
      });
      rowTopByKey.set(middle.targetKey!, 28);
      rowTopByKey.set(second.targetKey!, 56);
      rerender(
        <NogginTree
          nodes={projectTree(noggin)}
          actions={actions}
          onSelect={() => {}}
          listWidth={500}
          listHeight={240}
        />,
      );

      expect(calls.some((c) => c.keyframes[0]?.transform === 'translate3d(0, -28px, 0)')).toBe(true);
      expect(calls.some((c) => c.keyframes[0]?.transform === 'translate3d(-14px, 0, 0)')).toBe(true);
      expect(container.querySelectorAll('.noggin-item-enter-wash')).toHaveLength(1);
      act(() => { anims.forEach((a) => a.onfinish?.()); });

      // 2. External rename of Alpha -> old title rolls up in ghost (-9px) and new title rolls up from +9px + wash.
      calls.length = 0;
      anims.length = 0;
      await verbs.edit(noggin, { by: 'agent:copilot/s1', key: first.targetKey!, title: 'Alpha Renamed' });
      rerender(
        <NogginTree
          nodes={projectTree(noggin)}
          actions={actions}
          onSelect={() => {}}
          listWidth={500}
          listHeight={240}
        />,
      );

      const oldGhost = container.querySelector('.noggin-title-roll-ghost');
      expect(oldGhost).toHaveTextContent('Alpha');
      expect(calls.some((c) => c.el === oldGhost && c.keyframes[1]?.transform === 'translate3d(0, -9px, 0)')).toBe(true);
      expect(calls.some((c) => c.el.classList.contains('title') && c.keyframes[0]?.transform === 'translate3d(0, 9px, 0)')).toBe(true);
      expect(container.querySelectorAll('.noggin-title-change-wash')).toHaveLength(1);
      act(() => { anims.forEach((a) => a.onfinish?.()); });

      // 3. Delete Middle -> exit ghost renders with 'Middle' and Beta FLIP-slides up +28px to close the gap.
      calls.length = 0;
      anims.length = 0;
      await verbs.delete(noggin, { by: 'agent:copilot/s1', key: middle.targetKey! });
      rowTopByKey.delete(middle.targetKey!);
      rowTopByKey.set(second.targetKey!, 28);
      rerender(
        <NogginTree
          nodes={projectTree(noggin)}
          actions={actions}
          onSelect={() => {}}
          listWidth={500}
          listHeight={240}
        />,
      );

      const exitGhost = container.querySelector('.noggin-item-exit-ghost');
      expect(exitGhost).toHaveTextContent('Middle');
      expect(calls.some((c) => c.keyframes[0]?.transform === 'translate3d(0, 28px, 0)')).toBe(true);
      act(() => { anims.forEach((a) => a.onfinish?.()); });
      expect(container.querySelectorAll('.noggin-item-exit-ghost')).toHaveLength(0);
    } finally {
      HTMLElement.prototype.animate = origAnimate;
      HTMLElement.prototype.getBoundingClientRect = origRect;
    }
  });
});

describe('<NogginTree> — unified per-item commands across views', () => {
  function memoryStorage(): Storage {
    const map = new Map<string, string>();
    return {
      get length() { return map.size; },
      clear() { map.clear(); },
      getItem(k: string) { return map.get(k) ?? null; },
      key(i: number) { return Array.from(map.keys())[i] ?? null; },
      removeItem(k: string) { map.delete(k); },
      setItem(k: string, v: string) { map.set(k, v); },
    };
  }

  it('shows the item card in every tree view, keeps it expanded across them, and reveals the item in another view', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin();
    try {
      const k1 = (await verbs.add(noggin, { by: 'user', title: 'Alpha task' })).targetKey!;
      const store = createBrowserSettingsStore({ storage: memoryStorage() });
      const fileId = 'file:///unified.noggin.yaml';
      const actions = createNogginActions(noggin);
      const onSelect = vi.fn();

      render(
        <NogginSettingsProvider store={store}>
          <NogginTree
            fileId={fileId}
            nodes={projectTree(noggin)}
            selectedId={k1}
            actions={actions}
            onSelect={onSelect}
            onOpenDetails={vi.fn()}
            listWidth={640}
            listHeight={300}
          />
        </NogginSettingsProvider>,
      );
      const row = () => screen.getByText('Alpha task').closest('.noggin-row') as HTMLElement;
      const reveal = async (view: string) => {
        await user.click(within(row()).getByRole('button', { name: 'Reveal in' }));
        await user.click(screen.getByRole('menuitem', { name: view }));
      };

      // Compact: the next state is one click; the rest is behind the chevron.
      expect(within(row()).getByRole('button', { name: 'In progress' })).toBeInTheDocument();
      expect(within(row()).queryByRole('group', { name: 'All actions' })).toBeNull();
      await user.click(within(row()).getByRole('button', { name: 'Show all actions' }));

      await user.click(within(row()).getByRole('button', { name: 'Reveal in' }));
      expect(screen.getByRole('menuitem', { name: /Natural/ })).toHaveAttribute('data-disabled');
      await user.click(screen.getByRole('menuitem', { name: 'Flow' }));
      expect(store.get('tree.view', fileId)).toBe('flow');

      await user.click(row());
      await reveal('Pulse');
      expect(store.get('tree.view', fileId)).toBe('timeline');
      expect(within(row()).getByRole('group', { name: 'Set state' })).toBeInTheDocument();

      onSelect.mockClear();
      await reveal('Natural');
      expect(store.get('tree.view', fileId)).toBe('natural');
      expect(onSelect).toHaveBeenCalledWith(k1);
    } finally {
      await noggin.dispose();
    }
  });

  it('lifts a filter that would hide the item before revealing it', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin();
    try {
      const done = (await verbs.add(noggin, { by: 'user', title: 'Finished task', status: 'done' })).targetKey!;
      const store = createBrowserSettingsStore({ storage: memoryStorage() });
      const fileId = 'file:///reveal.noggin.yaml';
      await store.set('tree.view', 'timeline', fileId);
      await store.set('tree.hiddenStates', ['done', 'archived'], fileId);
      await store.set('item.cardExpanded', true);
      render(
        <NogginSettingsProvider store={store}>
          <NogginTree
            fileId={fileId}
            nodes={projectTree(noggin)}
            selectedId={done}
            actions={createNogginActions(noggin)}
            onSelect={() => {}}
            listWidth={640}
            listHeight={300}
          />
        </NogginSettingsProvider>,
      );
      await user.click(screen.getAllByRole('button', { name: 'Reveal in' })[0]!);
      await user.click(screen.getByRole('menuitem', { name: 'Natural' }));
      expect(store.get('tree.hiddenStates', fileId)).toEqual(['archived']);
      expect(screen.getByText('Finished task')).toBeInTheDocument();
    } finally {
      await noggin.dispose();
    }
  });
});

describe('<NogginTree> — view-state persistence across view switches', () => {
  function memoryStorage(): Storage {
    const map = new Map<string, string>();
    return {
      get length() { return map.size; },
      clear() { map.clear(); },
      getItem(k: string) { return map.get(k) ?? null; },
      key(i: number) { return Array.from(map.keys())[i] ?? null; },
      removeItem(k: string) { map.delete(k); },
      setItem(k: string, v: string) { map.set(k, v); },
    };
  }

  it('preserves Natural collapse/expand (even when selectedId is inside a collapsed branch) and auto-fold overrides across view switches', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin();
    try {
      const openParent = (await verbs.add(noggin, { by: 'user', title: 'Active parent' })).targetKey!;
      const openChild = (await verbs.add(noggin, {
        by: 'user',
        title: 'Active child',
        placement: { kind: 'into', anchor: openParent },
      })).targetKey!;
      await verbs.edit(noggin, { by: 'user', key: openChild, status: 'in_progress' });

      const doneParent = (await verbs.add(noggin, { by: 'user', title: 'Finished parent' })).targetKey!;
      const doneChild = (await verbs.add(noggin, {
        by: 'user',
        title: 'Finished child',
        placement: { kind: 'into', anchor: doneParent },
      })).targetKey!;
      await verbs.done(noggin, { by: 'user', key: doneChild });
      await verbs.done(noggin, { by: 'user', key: doneParent });

      const fileId = 'file:///natural-persist.noggin.yaml';
      const store = createBrowserSettingsStore({ storage: memoryStorage() });
      await store.set('tree.autoFold', true, fileId);
      const actions = createNogginActions(noggin);

      render(
        <NogginSettingsProvider store={store}>
          <NogginTree
            fileId={fileId}
            nodes={projectTree(noggin)}
            actions={actions}
            selectedId={openChild}
            onSelect={vi.fn()}
            listWidth={640}
            listHeight={320}
          />
        </NogginSettingsProvider>,
      );

      // With autoFold on: Active parent is open (Active child visible), Finished parent is folded (Finished child hidden).
      expect(screen.getByText('Active child')).toBeInTheDocument();
      expect(screen.queryByText('Finished child')).toBeNull();

      // Manually collapse Active parent (even though selectedId === openChild) and manually expand Finished parent.
      const activeParentRow = screen.getByText('Active parent').closest('.noggin-row') as HTMLElement;
      await user.click(within(activeParentRow).getByRole('button', { name: 'Collapse' }));
      expect(screen.queryByText('Active child')).toBeNull();

      const doneParentRow = screen.getByText('Finished parent').closest('.noggin-row') as HTMLElement;
      await user.click(within(doneParentRow).getByRole('button', { name: 'Expand' }));
      expect(screen.getByText('Finished child')).toBeInTheDocument();

      // Switch to Flow, then Orient, then back to Natural.
      await selectView(user, 'Flow');
      await selectView(user, 'Orient');
      await selectView(user, 'Natural');

      // Active parent MUST stay collapsed (not popped open by selectedId) and Finished parent MUST stay expanded!
      expect(screen.queryByText('Active child')).toBeNull();
      expect(screen.getByText('Finished child')).toBeInTheDocument();
    } finally {
      await noggin.dispose();
    }
  });

  it('preserves Flow group & nested collapse state across view switches and does not pop Done open for a selected Done item', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin();
    try {
      const readyItem = (await verbs.add(noggin, { by: 'user', title: 'Ready task' })).targetKey!;
      const doneItem = (await verbs.add(noggin, { by: 'user', title: 'Completed task' })).targetKey!;
      await verbs.done(noggin, { by: 'user', key: doneItem });

      const fileId = 'file:///flow-persist.noggin.yaml';
      const store = createBrowserSettingsStore({ storage: memoryStorage() });
      await store.set('tree.view', 'flow', fileId);
      const actions = createNogginActions(noggin);

      const { rerender } = render(
        <NogginSettingsProvider store={store}>
          <NogginTree
            fileId={fileId}
            nodes={projectTree(noggin)}
            actions={actions}
            selectedId={readyItem}
            onSelect={vi.fn()}
            listWidth={640}
            listHeight={320}
          />
        </NogginSettingsProvider>,
      );

      // Default Flow: Ready is open, Done is collapsed.
      expect(screen.getByText('Ready task')).toBeInTheDocument();
      expect(screen.queryByText('Completed task')).toBeNull();

      // Collapse Ready and expand Done.
      const readyGroupRow = screen.getByText('Ready').closest('.noggin-row') as HTMLElement;
      await user.click(readyGroupRow);
      expect(screen.queryByText('Ready task')).toBeNull();

      const doneGroupRow = screen.getByText('Done').closest('.noggin-row') as HTMLElement;
      await user.click(doneGroupRow);
      expect(screen.getByText('Completed task')).toBeInTheDocument();

      // Round-trip via Natural -> Flow: Ready stays collapsed, Done stays expanded.
      await selectView(user, 'Natural');
      await selectView(user, 'Flow');
      expect(screen.queryByText('Ready task')).toBeNull();
      expect(screen.getByText('Completed task')).toBeInTheDocument();

      // Now collapse Done again, switch to Natural with selectedId = doneItem, and return to Flow:
      // Done MUST remain collapsed despite selectedId pointing to a Done item.
      const doneRowAgain = screen.getByText('Done').closest('.noggin-row') as HTMLElement;
      await user.click(doneRowAgain);
      expect(screen.queryByText('Completed task')).toBeNull();

      await selectView(user, 'Natural');
      rerender(
        <NogginSettingsProvider store={store}>
          <NogginTree
            fileId={fileId}
            nodes={projectTree(noggin)}
            actions={actions}
            selectedId={doneItem}
            onSelect={vi.fn()}
            listWidth={640}
            listHeight={320}
          />
        </NogginSettingsProvider>,
      );
      await selectView(user, 'Flow');
      expect(screen.queryByText('Completed task')).toBeNull();
    } finally {
      await noggin.dispose();
    }
  });

  it('preserves Pulse scroll position across view switches', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin();
    try {
      for (let i = 1; i <= 15; i++) {
        await verbs.add(noggin, { by: 'user', title: `Pulse item ${i}` });
      }
      const fileId = 'file:///pulse-persist.noggin.yaml';
      const store = createBrowserSettingsStore({ storage: memoryStorage() });
      await store.set('tree.view', 'timeline', fileId);
      const actions = createNogginActions(noggin);

      const { container } = render(
        <NogginSettingsProvider store={store}>
          <NogginTree
            fileId={fileId}
            nodes={projectTree(noggin)}
            actions={actions}
            onSelect={vi.fn()}
            listWidth={640}
            listHeight={160}
          />
        </NogginSettingsProvider>,
      );

      const scroller = container.querySelector('.noggin-pulse') as HTMLElement;
      expect(scroller).toBeTruthy();
      scroller.scrollTop = 120;
      scroller.dispatchEvent(new Event('scroll'));

      await selectView(user, 'Natural');
      await selectView(user, 'Pulse');

      const restoredScroller = container.querySelector('.noggin-pulse') as HTMLElement;
      expect(restoredScroller.scrollTop).toBe(120);
    } finally {
      await noggin.dispose();
    }
  });

  it('supports onRowDragStart on live Pulse rows, keeps deleted tombstones non-draggable, and resets internal drag guard after drop', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const liveKey = (await verbs.add(noggin, { by: 'user', title: 'Live Pulse item' })).targetKey!;
      const doomedKey = (await verbs.add(noggin, { by: 'user', title: 'Deleted Pulse item' })).targetKey!;
      await verbs.delete(noggin, { by: 'user', key: doomedKey });

      const fileId = 'file:///pulse-drag.noggin.yaml';
      const store = createBrowserSettingsStore({ storage: memoryStorage() });
      await store.set('tree.view', 'timeline', fileId);
      const actions = createNogginActions(noggin);
      const onRowDragStart = vi.fn();
      const windowDragStart = vi.fn();
      window.addEventListener('dragstart', windowDragStart);

      try {
        render(
          <NogginSettingsProvider store={store}>
            <NogginTree
              fileId={fileId}
              nodes={projectTree(noggin)}
              actions={actions}
              onSelect={vi.fn()}
              onRowDragStart={onRowDragStart}
              listWidth={640}
              listHeight={320}
            />
          </NogginSettingsProvider>,
        );

        const liveRow = screen.getByText('Live Pulse item').closest('.noggin-pulse-row') as HTMLElement;
        expect(liveRow).toHaveAttribute('draggable', 'true');
        fireEvent.dragStart(liveRow);
        expect(onRowDragStart).toHaveBeenCalledWith(
          expect.objectContaining({ key: liveKey, title: 'Live Pulse item' }),
          expect.any(Event),
        );
        expect(windowDragStart).not.toHaveBeenCalled();
        expect(isInternalTreeDragActive()).toBe(true);

        // During a drop event tick, bubble handlers still see internal drag active, then microtask resets it.
        let activeDuringDrop = false;
        const onDrop = () => { activeDuringDrop = isInternalTreeDragActive(); };
        document.body.addEventListener('drop', onDrop);
        fireEvent.drop(document.body);
        document.body.removeEventListener('drop', onDrop);
        expect(activeDuringDrop).toBe(true);
        await Promise.resolve();
        expect(isInternalTreeDragActive()).toBe(false);

        const deletedRow = screen.getByText('Deleted Pulse item').closest('.noggin-pulse-row') as HTMLElement;
        expect(deletedRow).not.toHaveAttribute('draggable');
      } finally {
        window.removeEventListener('dragstart', windowDragStart);
      }
    } finally {
      await noggin.dispose();
    }
  });
});
