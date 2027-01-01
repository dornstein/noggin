import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { createNogginActions } from '../actions';
import { NogginSettingsProvider } from '../settings';
import { QuickAddPill, PhantomChildInput } from '../internal/QuickAddPill';
import { NogginTree } from '../NogginTree';
import { projectTree } from '../treeOps';
import type { NogginSkillOption } from '../types';
import { withBy } from './withBy';

afterEach(cleanup);

function settingsStore() {
  const saved = new Map<string, string>();
  return createBrowserSettingsStore({
    storage: {
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => { saved.set(k, v); },
    } as Storage,
  });
}

function ScopedHost({
  onQuickAdd,
  readOnly = false,
}: {
  onQuickAdd: (opts: {
    title: string;
    status?: 'draft' | 'pending' | 'in_progress' | 'done';
    paused?: boolean;
    parentKey?: string | null;
  }) => Promise<{ newKey: string | null }>;
  readOnly?: boolean;
}) {
  const scopeRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={scopeRef} tabIndex={-1} data-testid="scope">
      <input aria-label="Other input" />
      <QuickAddPill onQuickAdd={onQuickAdd} readOnly={readOnly} scopeRef={scopeRef} />
    </div>
  );
}

async function renderCollapsed(ui: ReactElement) {
  const store = settingsStore();
  await store.set('quickAdd.collapsed', true);
  return render(<NogginSettingsProvider store={store}>{ui}</NogginSettingsProvider>);
}

describe('QuickAddPill', () => {
  it('while collapsed, shows a "+" that expands on click, commits top-level item on Enter, and collapses again', async () => {
    const onQuickAdd = vi.fn().mockResolvedValue({ newKey: 'k-new' });
    await renderCollapsed(<ScopedHost onQuickAdd={onQuickAdd} />);

    const pill = screen.getByTestId('noggin-quick-add');
    expect(pill).not.toHaveAttribute('data-expanded');

    fireEvent.click(screen.getByRole('button', { name: 'Quick add' }));
    expect(pill).toHaveAttribute('data-expanded', 'true');
    // Global pill has no parent picker — always adds top-level items
    expect(screen.queryByRole('button', { name: /Placement:/i })).toBeNull();

    const input = screen.getByRole('textbox', { name: 'Quick add item' });
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: '  Check dark contrast  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(onQuickAdd).toHaveBeenCalledWith({
        title: 'Check dark contrast',
        status: 'pending',
        parentKey: null,
      });
    });
    await waitFor(() => expect(pill).not.toHaveAttribute('data-expanded'));
  });

  it('is expanded until its left-edge button collapses it, which is saved and keeps typed text', async () => {
    const user = userEvent.setup();
    const store = settingsStore();
    render(
      <NogginSettingsProvider store={store}>
        <ScopedHost onQuickAdd={vi.fn()} />
      </NogginSettingsProvider>,
    );
    const pill = screen.getByTestId('noggin-quick-add');
    expect(pill).toHaveAttribute('data-expanded', 'true');
    expect(document.activeElement).toBe(document.body);

    await user.type(screen.getByRole('textbox', { name: 'Quick add item' }), 'Half a thought');
    await user.click(screen.getByRole('button', { name: 'Collapse quick add' }));
    expect(pill).not.toHaveAttribute('data-expanded');
    expect(store.get('quickAdd.collapsed')).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Expand quick add' }));
    expect(pill).toHaveAttribute('data-expanded', 'true');
    expect(store.get('quickAdd.collapsed')).toBe(false);
    expect(screen.getByRole('textbox', { name: 'Quick add item' })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'Quick add item' })).toHaveValue('Half a thought');
  });

  it('while collapsed, stays expanded as focus moves within it and collapses once focus leaves it empty', async () => {
    const user = userEvent.setup();
    await renderCollapsed(<><ScopedHost onQuickAdd={vi.fn()} /><button type="button">After</button></>);
    const pill = screen.getByTestId('noggin-quick-add');
    await user.click(screen.getByRole('button', { name: 'Quick add' }));
    await user.tab();
    await user.tab();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Choose how to add' })).toHaveFocus();
    expect(pill).toHaveAttribute('data-expanded', 'true');
    await user.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();
    expect(pill).not.toHaveAttribute('data-expanded');
  });

  it('gives focus back on Escape after being clicked into, and Q returns to it with text still there', async () => {
    const user = userEvent.setup();
    render(<ScopedHost onQuickAdd={vi.fn()} />);
    const scope = screen.getByTestId('scope');
    const input = screen.getByRole('textbox', { name: 'Quick add item' });
    scope.focus();
    await user.click(input);
    await user.keyboard('Idea');
    scope.focus();
    fireEvent.keyDown(scope, { key: 'q' });
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toHaveValue('Idea');
    await user.keyboard('{Escape}');
    expect(input).toHaveValue('');
    expect(scope).toHaveFocus();
  });

  it('picks from all creation states via the flyout menu and preserves state on Ctrl+Enter burst capture', async () => {
    const user = userEvent.setup();
    const onQuickAdd = vi.fn().mockResolvedValue({ newKey: 'k-new' });
    render(<ScopedHost onQuickAdd={onQuickAdd} />);

    await user.click(screen.getByRole('button', { name: 'State: Ready' }));

    for (const label of ['Draft', 'Ready', 'In progress', 'Paused', 'Done']) {
      expect(await screen.findByRole('menuitemradio', { name: label })).toBeInTheDocument();
    }

    await user.click(screen.getByRole('menuitemradio', { name: 'Paused' }));
    expect(screen.getByRole('button', { name: 'State: Paused' })).toBeInTheDocument();

    const input = screen.getByRole('textbox', { name: 'Quick add item' });
    fireEvent.change(input, { target: { value: 'First thought' } });
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });

    await waitFor(() => {
      expect(onQuickAdd).toHaveBeenCalledWith({
        title: 'First thought',
        status: 'pending',
        paused: true,
        parentKey: null,
      });
    });

    expect((input as HTMLTextAreaElement).value).toBe('');
    expect(screen.getByRole('button', { name: 'State: Paused' })).toBeInTheDocument();
  });

  it('while collapsed, opens on Q inside scope, ignores Q in text inputs, and closes on Escape', async () => {
    const onQuickAdd = vi.fn().mockResolvedValue({ newKey: 'k-new' });
    await renderCollapsed(<ScopedHost onQuickAdd={onQuickAdd} />);

    const pill = screen.getByTestId('noggin-quick-add');
    const otherInput = screen.getByRole('textbox', { name: 'Other input' });
    otherInput.focus();
    fireEvent.keyDown(otherInput, { key: 'q' });
    expect(pill).not.toHaveAttribute('data-expanded');

    const scope = screen.getByTestId('scope');
    scope.focus();
    fireEvent.keyDown(scope, { key: 'q' });
    expect(pill).toHaveAttribute('data-expanded', 'true');

    const input = screen.getByRole('textbox', { name: 'Quick add item' });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(pill).not.toHaveAttribute('data-expanded');
  });

  it('renders nothing when readOnly', () => {
    const onQuickAdd = vi.fn().mockResolvedValue({ newKey: 'k-new' });
    render(<ScopedHost onQuickAdd={onQuickAdd} readOnly />);
    expect(screen.queryByTestId('noggin-quick-add')).toBeNull();
  });

  it('restores focus to the previously focused element after Enter commit and Escape cancel', async () => {
    const onQuickAdd = vi.fn().mockResolvedValue({ newKey: 'k-new' });
    render(<ScopedHost onQuickAdd={onQuickAdd} />);

    const scope = screen.getByTestId('scope');
    scope.focus();
    expect(document.activeElement).toBe(scope);

    // Open via Q, commit via Enter → focus returns to scope
    fireEvent.keyDown(scope, { key: 'q' });
    const input = screen.getByRole('textbox', { name: 'Quick add item' });
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'Captured item' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(onQuickAdd).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(scope);
    });

    // Open via Q again, cancel via Escape → focus returns to scope
    fireEvent.keyDown(scope, { key: 'q' });
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: 'Escape' });

    await waitFor(() => {
      expect(document.activeElement).toBe(scope);
    });
  });

  it('is ready for the next item right away on Ctrl+Enter, without waiting for the last one', async () => {
    const onQuickAdd = vi.fn(() => new Promise<{ newKey: string }>(() => {}));
    render(<ScopedHost onQuickAdd={onQuickAdd} />);

    const input = screen.getByRole('textbox', { name: 'Quick add item' }) as HTMLTextAreaElement;
    input.focus();
    fireEvent.change(input, { target: { value: 'Burst 1' } });
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });

    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: 'Burst 2' } });
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(onQuickAdd.mock.calls.map(([opts]: any[]) => opts.title)).toEqual(['Burst 1', 'Burst 2']);
  });
});

describe('quick add with a description', () => {
  it('opens the description from its icon, which only shows while the box is in use', async () => {
    const user = userEvent.setup();
    const onQuickAdd = vi.fn().mockResolvedValue({ newKey: 'k-new' });
    render(<ScopedHost onQuickAdd={onQuickAdd} />);
    expect(screen.queryByRole('button', { name: 'Add a description' })).toBeNull();

    await user.type(screen.getByRole('textbox', { name: 'Quick add item' }), 'Title');
    await user.click(screen.getByRole('button', { name: 'Add a description' }));
    expect(screen.queryByRole('button', { name: 'Add a description' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveFocus();
    await user.keyboard('Why{Control>}{Enter}{/Control}');

    await waitFor(() => expect(onQuickAdd).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Title', description: 'Why' }),
    ));
    // Back to just a title for the next one.
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Quick add item' })).toHaveFocus());
    expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull();
  });

  it('closes an empty description on Backspace, but not while the key is held down', async () => {
    const user = userEvent.setup();
    render(<ScopedHost onQuickAdd={vi.fn()} />);
    const input = screen.getByRole('textbox', { name: 'Quick add item' });
    await user.type(input, 'Title{Shift>}{Enter}{/Shift}');
    const description = screen.getByRole('textbox', { name: 'Description' });
    fireEvent.keyDown(description, { key: 'Backspace', repeat: true });
    expect(description).toHaveFocus();
    await user.keyboard('{Backspace}');
    expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull();
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Title');
  });

  it('puts the first pasted line in the title and the rest in the description', async () => {
    const user = userEvent.setup();
    render(<ScopedHost onQuickAdd={vi.fn()} />);
    const input = screen.getByRole('textbox', { name: 'Quick add item' });
    await user.click(input);
    await user.paste('Just a title\n');
    expect(input).toHaveValue('Just a title');
    expect(screen.queryByRole('textbox', { name: 'Description' })).toBeNull();

    await user.clear(input);
    await user.paste('Title\n\n- one\n- two');
    expect(input).toHaveValue('Title');
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveValue('- one\n- two');
    expect(screen.getByRole('textbox', { name: 'Description' })).toHaveFocus();
  });

  it('keeps a description that has no title yet, and asks for the title on Enter', async () => {
    const user = userEvent.setup();
    const onQuickAdd = vi.fn();
    render(<ScopedHost onQuickAdd={onQuickAdd} />);
    await user.click(screen.getByRole('textbox', { name: 'Quick add item' }));
    await user.keyboard('{Shift>}{Enter}{/Shift}Why');
    await user.click(screen.getByRole('textbox', { name: 'Other input' }));
    const description = screen.getByRole('textbox', { name: 'Description' });
    expect(description).toHaveValue('Why');

    await user.type(description, '{Enter}');
    expect(onQuickAdd).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: 'Quick add item' })).toHaveFocus();
    expect(description).toHaveValue('Why');
  });

  it('moves to the description on Shift+Enter, where Shift+Enter starts a new line and Enter adds', async () => {
    const user = userEvent.setup();
    const noggin = withBy(await openMemoryNoggin());
    render(<ScopedHost onQuickAdd={createNogginActions(noggin).quickAdd!} />);

    await user.type(
      screen.getByRole('textbox', { name: 'Quick add item' }),
      'Title{Shift>}{Enter}{/Shift}',
    );
    await user.type(
      screen.getByRole('textbox', { name: 'Description' }),
      '- one{Shift>}{Enter}{/Shift}- two',
    );
    expect(noggin.childrenOf(null)).toHaveLength(0);
    await user.keyboard('{Enter}');

    await waitFor(() => expect(noggin.childrenOf(null)).toHaveLength(1));
    expect(noggin.childrenOf(null)[0]).toMatchObject({ title: 'Title', description: '- one\n- two' });
  });

  it("leaves Enter to the input method while it's composing", () => {
    const onQuickAdd = vi.fn().mockResolvedValue({ newKey: 'k-new' });
    render(<ScopedHost onQuickAdd={onQuickAdd} />);
    const input = screen.getByRole('textbox', { name: 'Quick add item' });
    fireEvent.change(input, { target: { value: 'にほん' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onQuickAdd).not.toHaveBeenCalled();
  });
});

describe('Quick add split button', () => {
  const skill = (name: string, status?: 'pending' | 'draft'): NogginSkillOption => ({
    name, description: name, scope: 'item', layer: 'builtin',
    ...(status ? { appliesTo: { status: [status] } } : {}),
  } as NogginSkillOption);

  async function setup(opts: { initialSelected?: 'A' | null; host?: boolean } = {}) {
    const noggin = withBy(await openMemoryNoggin());
    const a = (await noggin.add({ title: 'A' })).targetKey!;
    await noggin.add({ title: 'A.1', placement: { kind: 'into', anchor: a } });
    await noggin.add({ title: 'B' });
    const actions = createNogginActions(noggin);
    const onRunSkill = vi.fn();
    const onStartNewSession = vi.fn();
    const store = settingsStore();
    function Harness() {
      const [nodes, setNodes] = useState(() => projectTree(noggin));
      const [selectedId, setSelectedId] = useState<string | null>(opts.initialSelected === 'A' ? a : null);
      useEffect(() => {
        const sub = noggin.onDidChange(() => setNodes(projectTree(noggin)));
        return () => sub.dispose();
      }, []);
      return (
        <NogginTree
          nodes={nodes}
          selectedId={selectedId}
          actions={actions}
          onSelect={setSelectedId}
          listWidth={640}
          listHeight={320}
          skills={[skill('plan', 'pending'), skill('sketch', 'draft')]}
          {...(opts.host === false ? {} : { onRunSkill, onStartNewSession })}
        />
      );
    }
    render(<NogginSettingsProvider store={store}><Harness /></NogginSettingsProvider>);
    const user = userEvent.setup();
    const pill = within(screen.getByTestId('noggin-quick-add'));
    const titles = (parent: string | null) => noggin.childrenOf(parent).map((e) => ('title' in e ? e.title : ''));
    return {
      a, noggin, store, user, pill, titles, onRunSkill, onStartNewSession,
      type: (text: string) => user.type(pill.getByRole('textbox'), text),
      openMenu: () => user.click(pill.getByRole('button', { name: 'Choose how to add' })),
      pick: async (name: string) => {
        await user.click(pill.getByRole('button', { name: 'Choose how to add' }));
        await user.click(await screen.findByRole('menuitemradio', { name }));
      },
    };
  }

  it('offers child and peer once an item is selected, and selecting one keeps the empty box open', async () => {
    const t = await setup();
    await t.store.set('quickAdd.collapsed', true);
    await t.user.click(screen.getByRole('button', { name: 'Quick add' }));
    await t.openMenu();
    expect(await screen.findByRole('menuitemradio', { name: 'Add as child' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitemradio', { name: 'Add as peer' })).toHaveAttribute('aria-disabled', 'true');
    await t.user.keyboard('{Escape}');

    await t.user.click(screen.getByText('A'));
    expect(screen.getByTestId('noggin-quick-add')).toHaveAttribute('data-expanded', 'true');

    await t.pick('Add as peer');
    await t.type('After A{Enter}');
    await waitFor(() => expect(t.titles(null)).toEqual(['A', 'After A', 'B']));
  });

  it('runs a menu choice right away when there is text, and remembers it for next time', async () => {
    const t = await setup({ initialSelected: 'A' });
    await t.type('First');
    await t.pick('Add as child');
    await waitFor(() => expect(t.titles(t.a)).toEqual(['A.1', 'First']));
    expect(t.store.get('quickAdd.action')).toBe('child');

    await t.type('Second{Enter}');
    await waitFor(() => expect(t.titles(t.a)).toEqual(['A.1', 'First', 'Second']));
  });

  it('adds at the top level and starts the chosen skill or session on the new item', async () => {
    const t = await setup({ initialSelected: 'A' });
    await t.pick('plan');
    // Nothing typed yet: only the button changes.
    expect(t.titles(null)).toEqual(['A', 'B']);
    expect(t.onRunSkill).not.toHaveBeenCalled();

    await t.type('Idea{Enter}');
    await waitFor(() => expect(t.onRunSkill).toHaveBeenCalledTimes(1));
    const [ran, target, mode] = t.onRunSkill.mock.calls[0]!;
    expect([ran.name, target.path, target.title, mode]).toEqual(['plan', '3', 'Idea', 'chat']);

    await t.type('Chat about it');
    await t.pick('New session');
    await waitFor(() => expect(t.onStartNewSession).toHaveBeenCalledWith(
      expect.objectContaining({ path: '4', title: 'Chat about it' }),
    ));
    expect(t.onRunSkill).toHaveBeenCalledTimes(1);
  });

  it("falls back to Add, without forgetting the choice, when a skill doesn't apply to the state", async () => {
    const t = await setup();
    await t.pick('plan');
    await t.user.click(t.pill.getByRole('button', { name: 'State: Ready' }));
    await t.user.click(await screen.findByRole('menuitemradio', { name: 'Draft' }));
    await t.type('Rough{Enter}');
    await waitFor(() => expect(t.titles(null)).toContain('Rough'));
    expect(t.onRunSkill).not.toHaveBeenCalled();
    expect(t.store.get('quickAdd.action')).toBe('skill:plan');
  });

  it("leaves out skills and New session when the host can't start them", async () => {
    const t = await setup({ host: false });
    await t.openMenu();
    await screen.findByRole('menuitemradio', { name: 'Add' });
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(3);
    expect(screen.queryByRole('separator')).toBeNull();
  });
});

describe('PhantomChildInput and item flyout "+"', () => {
  it('commits a child with picked state on Enter and discards cleanly on Escape', async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn().mockResolvedValue({ newKey: 'k-child' });
    const onCancel = vi.fn();
    render(<PhantomChildInput parentKey="k-parent" onCommit={onCommit} onCancel={onCancel} />);

    await user.click(screen.getByRole('button', { name: 'State: Ready' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Draft' }));

    const input = screen.getByRole('textbox', { name: 'New child item title' });
    fireEvent.change(input, { target: { value: 'Child idea' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(onCommit).toHaveBeenCalledWith({
        title: 'Child idea',
        status: 'draft',
        parentKey: 'k-parent',
      });
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('adds a child with a description, saving only once focus leaves both boxes', async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn().mockResolvedValue({ newKey: 'k-child' });
    const onCancel = vi.fn();
    render(
      <>
        <PhantomChildInput parentKey="k-parent" onCommit={onCommit} onCancel={onCancel} />
        <button type="button">Elsewhere</button>
      </>,
    );
    const input = screen.getByRole('textbox', { name: 'New child item title' });
    await user.type(input, 'Child');
    await user.click(screen.getByRole('button', { name: 'Add a description' }));
    await user.keyboard('Why');
    await user.click(input);
    await user.click(screen.getByRole('textbox', { name: 'Description' }));
    expect(onCommit).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith({
      title: 'Child', description: 'Why', status: 'pending', parentKey: 'k-parent',
    });
  });

  it('discards without committing on Escape and restores prior focus', async () => {
    const onCommit = vi.fn().mockResolvedValue({ newKey: 'k-child' });
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <div role="treeitem" tabIndex={0} data-testid="parent-row">
            <div className="noggin-row-actions">
              <button type="button" tabIndex={-1} onClick={() => setOpen(true)}>Add child</button>
            </div>
          </div>
          {open && (
            <PhantomChildInput
              parentKey="k-parent"
              onCommit={onCommit}
              onCancel={() => setOpen(false)}
            />
          )}
        </div>
      );
    }
    render(<Harness />);

    const parentRow = screen.getByTestId('parent-row');
    const addBtn = screen.getByRole('button', { name: 'Add child' });
    addBtn.focus();
    fireEvent.click(addBtn);

    const input = screen.getByRole('textbox', { name: 'New child item title' });
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: 'Never saved' } });
    fireEvent.keyDown(input, { key: 'Escape' });

    expect(onCommit).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByTestId('noggin-phantom-child')).toBeNull();
      expect(document.activeElement).toBe(parentRow);
    });
  });

  it('clears the phantom input for the next child right away on Ctrl+Enter', async () => {
    const onCommit = vi.fn(() => new Promise<{ newKey: string }>(() => {}));
    const onCancel = vi.fn();
    render(<PhantomChildInput parentKey="k-parent" onCommit={onCommit} onCancel={onCancel} />);

    const input = screen.getByRole('textbox', { name: 'New child item title' }) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: 'Child 1' } });
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });

    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('Add → Child on an item card opens a phantom child row in the hierarchy and commits under that parent', async () => {
    const noggin = withBy(await openMemoryNoggin());
    const parentRes = await noggin.add({ title: 'Parent item' });
    const parentKey = parentRes.targetKey!;
    const actions = createNogginActions(noggin);

    function Harness() {
      const [nodes, setNodes] = useState(() => projectTree(noggin));
      const [selectedId, setSelectedId] = useState<string | null>(parentKey);
      return (
        <div style={{ width: 640, height: 320 }}>
          <NogginTree
            nodes={nodes}
            selectedId={selectedId}
            actions={{
              ...actions,
              quickAdd: async (opts) => {
                const res = await actions.quickAdd!(opts);
                setNodes(projectTree(noggin));
                return res;
              },
            }}
            onSelect={setSelectedId}
            listWidth={640}
            listHeight={320}
          />
        </div>
      );
    }

    const store = settingsStore();
    render(<NogginSettingsProvider store={store}><Harness /></NogginSettingsProvider>);

    const parentRow = screen.getByText('Parent item').closest('.noggin-row') as HTMLElement;
    const user = userEvent.setup();
    await user.click(within(parentRow).getByRole('button', { name: 'More actions' }));
    await user.click(screen.getByRole('button', { name: 'Add inside' }));

    const phantom = await screen.findByTestId('noggin-phantom-child');
    expect(phantom).toHaveAttribute('data-adding-from', parentKey);
    // Nothing persisted yet while phantom is uncommitted
    expect(noggin.childrenOf(parentKey)).toHaveLength(0);

    const input = within(phantom).getByRole('textbox', { name: 'New child item title' });
    fireEvent.change(input, { target: { value: 'Subtask from flyout' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(noggin.childrenOf(parentKey)).toHaveLength(1);
    });
    const child = noggin.childrenOf(parentKey)[0]!;
    expect('title' in child ? child.title : null).toBe('Subtask from flyout');
    expect(screen.queryByTestId('noggin-phantom-child')).toBeNull();
  });
});

describe.each(['orient', 'timeline'])('Adding beside an item in the %s view', (view) => {
  async function open() {
    const noggin = withBy(await openMemoryNoggin());
    for (const title of ['Alpha', 'Beta', 'Gamma']) await noggin.add({ title });
    const store = settingsStore();
    await store.set('tree.view', view, noggin.location);
    const actions = createNogginActions(noggin);
    function Harness() {
      const [nodes, setNodes] = useState(() => projectTree(noggin));
      const [selectedId, setSelectedId] = useState<string | null>(null);
      useEffect(() => {
        const changes = noggin.onDidChange(() => setNodes(projectTree(noggin)));
        return () => changes.dispose();
      }, []);
      return (
        <NogginTree
          nodes={nodes} fileId={noggin.location} selectedId={selectedId} actions={actions} onSelect={setSelectedId}
          listWidth={640} listHeight={320}
        />
      );
    }
    render(<NogginSettingsProvider store={store}><Harness /></NogginSettingsProvider>);
    const titles = () => noggin.childrenOf(null).map((item) => ('title' in item ? item.title : null));
    const addFrom = async (title: string, command: string) => {
      await userEvent.click(screen.getByText(title));
      const row = screen.getByText(title).closest<HTMLElement>('[data-item-key]')!;
      await userEvent.click(within(row).getByRole('button', { name: 'More actions' }));
      await userEvent.click(await screen.findByRole('button', { name: command }));
      return screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'New item title' });
    };
    return { noggin, titles, addFrom };
  }

  it.each([
    ['Add above', ['Alpha', 'Named', 'Beta', 'Gamma']],
    ['Add below', ['Alpha', 'Beta', 'Named', 'Gamma']],
  ])('%s adds nothing until the new item has a name', async (command, expected) => {
    const { titles, addFrom } = await open();
    fireEvent.keyDown(await addFrom('Beta', command), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('noggin-phantom-child')).toBeNull());
    expect(titles()).toEqual(['Alpha', 'Beta', 'Gamma']);

    const input = await addFrom('Beta', command);
    const phantom = screen.getByTestId('noggin-phantom-child');
    const order = phantom.compareDocumentPosition(screen.getByText('Beta'));
    expect(order).toBe(command === 'Add above' ? Node.DOCUMENT_POSITION_FOLLOWING : Node.DOCUMENT_POSITION_PRECEDING);
    expect(titles()).toEqual(['Alpha', 'Beta', 'Gamma']);
    fireEvent.change(input, { target: { value: 'Named' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(titles()).toEqual(expected));
    expect(screen.queryByTestId('noggin-phantom-child')).toBeNull();
  });

  it('keeps what the user is typing when something else changes, and the order they add items in', async () => {
    const { noggin, titles, addFrom } = await open();
    const input = await addFrom('Alpha', 'Add below');
    fireEvent.change(input, { target: { value: 'First' } });
    await act(async () => { await noggin.add({ title: 'From a chat' }); });
    await act(async () => { await noggin.edit({ key: noggin.childrenOf(null)[0]!.key, status: 'in_progress' }); });
    expect(input).toBeInTheDocument();
    expect(input).toHaveValue('First');

    await act(async () => { fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true }); });
    expect(input).toHaveValue('');
    fireEvent.change(input, { target: { value: 'Second' } });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    await waitFor(() => expect(titles()).toEqual(['Alpha', 'First', 'Second', 'Beta', 'Gamma', 'From a chat']));
  });
});

describe('createNogginActions().quickAdd', () => {
  it('adds top-level and nested items with requested status', async () => {
    const noggin = withBy(await openMemoryNoggin());
    const actions = createNogginActions(noggin);

    const r1 = await actions.quickAdd!({ title: 'Top thought', status: 'draft' });
    expect(r1.newKey).toBeTruthy();
    const item1 = noggin.findByKey(r1.newKey);
    expect(item1 && 'title' in item1 ? item1.title : null).toBe('Top thought');
    expect(item1 && 'status' in item1 ? item1.status : null).toBe('draft');

    const r2 = await actions.quickAdd!({ title: 'Sub thought', status: 'in_progress', parentKey: r1.newKey });
    expect(r2.newKey).toBeTruthy();
    const item2 = noggin.findByKey(r2.newKey);
    expect(item2?.parentKey).toBe(r1.newKey);
    expect(item2 && 'status' in item2 ? item2.status : null).toBe('in_progress');

    const r3 = await actions.quickAdd!({ title: 'Paused thought', status: 'pending', paused: true });
    const item3 = noggin.findByKey(r3.newKey);
    expect(item3 && 'paused' in item3 ? item3.paused : false).toBe(true);

    const r4 = await actions.quickAdd!({ title: 'Done thought', status: 'done' });
    const item4 = noggin.findByKey(r4.newKey);
    expect(item4 && 'status' in item4 ? item4.status : null).toBe('done');
  });
});
