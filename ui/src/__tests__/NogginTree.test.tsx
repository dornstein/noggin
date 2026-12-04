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

import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, act, within, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { NogginTree } from '../NogginTree';
import { NogginSettingsProvider } from '../settings';
import { useNogginTheme } from '../theme';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import type { NogginNode } from '../types';
import type { NogginActions } from '../actions';
import { mockActions } from './helpers/mockActions';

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
  themeMenu?: boolean;
}

/**
 * Stateful harness around <NogginTree>. The component is controlled
 * (selectedPath + renamingPath are props), so we hold them here so
 * tests can both observe state changes and let the component see
 * them on re-render.
 */
function Harness(props: HarnessProps) {
  const [nodes] = useState(props.initialNodes ?? basicTree());
  const [selectedPath, setSelectedPath] = useState<string | null>(props.initialSelected ?? null);
  const [renamingPath, setRenamingPath] = useState<string | null>(props.initialRenaming ?? null);
  return (
    <div style={{ width: 400, height: 400 }}>
      <NogginTree
        nodes={nodes}
        fileId="test"
        selectedPath={selectedPath}
        renamingPath={renamingPath}
        width={400}
        height={400}
        actions={props.actions ?? mockActions()}
        themeMenu={props.themeMenu}
        onSelect={(p) => { setSelectedPath(p); props.onSelect?.(p); }}
        onRequestRename={(p) => { setRenamingPath(p); props.onRequestRename?.(p); }}
        onRenameEnd={({ committed }) => {
          setRenamingPath(null);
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
    expect(onSelect).toHaveBeenCalledWith('1.2');
    expect(getRow('1.2')).toHaveClass('selected');
    expect(getRow('1')).not.toHaveClass('selected');
  });
});

describe('<NogginTree> — toolbar', () => {
  const labels = () => Array.from(document.querySelectorAll('.noggin-row .row-label')).map((el) => el.textContent);

  async function pick(option: string) {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Show' }));
    await user.click(await screen.findByRole('menuitemradio', { name: option }));
    expect(screen.queryByRole('menu')).toBeNull();
  }

  it('the Show menu picks one label per row: path (default), position, key, or none', async () => {
    render(<Harness />);
    expect(labels()).toEqual(['1', '1.1', '1.2', '2']);

    await pick('Position');
    expect(labels()).toEqual(['1', '1', '2', '2']);

    await pick('Key');
    expect(labels()).toEqual(['k1', 'k1c1', 'k1c2', 'k2']);

    await pick('None');
    expect(labels()).toEqual([]);
    expect(screen.getByText('A.2')).toBeInTheDocument();
  });

  it('the Show menu reads and saves the tree.show setting', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    } as Storage;
    const store = createBrowserSettingsStore({ storage });
    await store.set('tree.show', 'key');

    render(<NogginSettingsProvider store={store}><Harness /></NogginSettingsProvider>);
    expect(labels()).toEqual(['k1', 'k1c1', 'k1c2', 'k2']);

    await pick('None');
    expect(labels()).toEqual([]);
    expect(JSON.parse(data.get('noggin.settings')!).global).toEqual({ 'tree.show': 'none' });
  });

  it('the Theme menu appears only with themeMenu, saves the theme setting, and useNogginTheme applies it', async () => {
    const { unmount } = render(<Harness />);
    expect(screen.queryByRole('button', { name: 'Theme' })).toBeNull();
    unmount();

    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    } as Storage;
    const saved = createBrowserSettingsStore({ storage });
    function ApplyTheme() { useNogginTheme(); return null; }
    render(
      <NogginSettingsProvider store={saved}>
        <ApplyTheme />
        <Harness themeMenu />
      </NogginSettingsProvider>,
    );
    const root = document.documentElement;
    expect(root.dataset.nogginTheme).toBeUndefined();

    const user = userEvent.setup();
    const pickTheme = async (option: string) => {
      await user.click(screen.getByRole('button', { name: 'Theme' }));
      await user.click(await screen.findByRole('menuitemradio', { name: option }));
      expect(screen.queryByRole('menu')).toBeNull();
    };
    await pickTheme('Dark');
    expect(root.dataset.nogginTheme).toBe('dark');
    expect(JSON.parse(data.get('noggin.settings')!).global).toEqual({ theme: 'dark' });

    await pickTheme('System');
    expect(root.dataset.nogginTheme).toBeUndefined();
  });

  it('the state filters hide rows by state but keep a hidden parent of shown rows', async () => {
    const tree = basicTree();
    tree[0] = { ...tree[0]!, status: 'done' };
    tree[0].children[0] = { ...tree[0].children[0]!, status: 'done' };
    render(<Harness initialNodes={tree} />);

    const user = userEvent.setup();
    const done = screen.getByRole('button', { name: 'Filter out done items' });
    await user.click(done);
    expect(done).toHaveAttribute('aria-pressed', 'true');
    expect(labels()).toEqual(['1', '1.2', '2']);

    await user.click(screen.getByRole('button', { name: 'Filter out ready items' }));
    expect(labels()).toEqual([]);

    await user.click(done);
    expect(labels()).toEqual(['1', '1.1']);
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
    render(<Harness initialSelected="1.2" actions={actions} />);
    // selectedPath flows through to arborist via the effect; arborist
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
    render(<Harness initialSelected="1.2" actions={actions} />);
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
  it('renders a rename input when renamingPath matches a row', async () => {
    render(<Harness initialRenaming="1.2" />);
    const row = getRow('1.2');
    const input = within(row).getByRole('textbox') as HTMLInputElement;
    expect(input).toBeInTheDocument();
    // Focus is scheduled via queueMicrotask; flush it.
    await act(async () => { await Promise.resolve(); });
    expect(document.activeElement).toBe(input);
  });

  it('Enter in rename input commits via actions.rename', () => {
    const actions = mockActions();
    render(<Harness initialRenaming="1.2" actions={actions} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'edited' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(actions.rename).toHaveBeenCalledWith('k1c2', 'edited');
  });

  it('Escape in rename input calls onRenameCancel', () => {
    const onRenameCancel = vi.fn();
    render(<Harness initialRenaming="1.2" onRenameCancel={onRenameCancel} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' });
    expect(onRenameCancel).toHaveBeenCalled();
  });

  it('empty trimmed value on Enter calls onRenameCancel (no rename action)', () => {
    const actions = mockActions();
    const onRenameCancel = vi.fn();
    render(<Harness initialRenaming="1.2" actions={actions} onRenameCancel={onRenameCancel} />);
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
    render(<Harness initialRenaming="1.2" actions={actions} />);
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
    render(<Harness initialRenaming="1.2" actions={actions} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'typed-title' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', ctrlKey: true });
    expect(actions.rename).toHaveBeenCalledWith('k1c2', 'typed-title');
    expect(actions.addChild).toHaveBeenCalledWith('k1c2');
  });

  it('Alt+ArrowDown with typed title commits then fires moveDown', () => {
    const actions = mockActions();
    render(<Harness initialRenaming="1.2" actions={actions} />);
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
        initialRenaming="1.2"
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
    render(<Harness initialRenaming="1.2" actions={actions} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'demote-me' } });
    fireEvent.keyDown(input, { key: 'Tab', code: 'Tab' });
    expect(actions.rename).toHaveBeenCalledWith('k1c2', 'demote-me');
    expect(actions.demote).toHaveBeenCalledWith('k1c2');
  });

  it('Shift+Tab in rename input commits then fires promote', () => {
    const actions = mockActions();
    render(<Harness initialRenaming="1.2" actions={actions} />);
    const input = within(getRow('1.2')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'promote-me' } });
    fireEvent.keyDown(input, { key: 'Tab', code: 'Tab', shiftKey: true });
    expect(actions.rename).toHaveBeenCalledWith('k1c2', 'promote-me');
    expect(actions.promote).toHaveBeenCalledWith('k1c2');
  });

  it('Tab with UNCHANGED title cancels rename then fires demote (no stale renamingPath)', () => {
    // Regression: previously, an existing item being edited with the
    // title left unchanged would skip both rename AND cancel, leaving
    // the host's renamingPath pointing at the now-moved row. The
    // re-numbering after demote would then drop a DIFFERENT row into
    // rename mode.
    const actions = mockActions();
    const onRenameCancel = vi.fn();
    render(
      <Harness
        initialRenaming="1.2"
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
    // Order matters — cancel BEFORE dispatch so the structural
    // change can't land on a stale `renamingPath`.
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
        initialRenaming="1.2"
        initialSelected="1.2"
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
    expect(onSelect).toHaveBeenCalledWith('1.1');
  });

  it('ArrowDown with typed title: commits then advances selection down', async () => {
    const actions = mockActions();
    const onSelect = vi.fn();
    render(
      <Harness
        initialRenaming="1.1"
        initialSelected="1.1"
        actions={actions}
        onSelect={onSelect}
      />
    );
    const input = within(getRow('1.1')).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'half-typed' } });
    fireEvent.keyDown(input, { key: 'ArrowDown', code: 'ArrowDown' });
    expect(actions.rename).toHaveBeenCalledWith('k1c1', 'half-typed');
    await act(async () => { await Promise.resolve(); });
    expect(onSelect).toHaveBeenCalledWith('1.2');
  });

  it('ArrowUp with empty input: cancels (no rename) and still advances', async () => {
    const actions = mockActions();
    const onRenameCancel = vi.fn();
    const onSelect = vi.fn();
    render(
      <Harness
        initialRenaming="1.2"
        initialSelected="1.2"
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
    expect(onSelect).toHaveBeenCalledWith('1.1');
  });

  it('ArrowUp with unchanged input (matches existing title): cancels and advances', async () => {
    const actions = mockActions();
    const onRenameCancel = vi.fn();
    const onSelect = vi.fn();
    render(
      <Harness
        initialRenaming="1.2"
        initialSelected="1.2"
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
    expect(onSelect).toHaveBeenCalledWith('1.1');
  });

  it('Home and End in rename input are NOT intercepted (text-edit keys)', () => {
    const actions = mockActions();
    const onSelect = vi.fn();
    render(
      <Harness
        initialRenaming="1.2"
        initialSelected="1.2"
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
        initialRenaming="1.2"
        initialSelected="1.2"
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
