// Component tests for <NogginDetails> — specifically the pane-level
// keyboard-shortcut behaviour added so the details pane can respond
// to the same gestures as the tree when focus is inside the pane.
//
// Rules pinned here:
//   - Tree gestures (Enter, Ctrl+Enter, Alt+arrows, Ctrl+Home/End)
//     route to the matching named action with `item.key`.
//   - Space (toggleDone) and Delete go through their dedicated
//     action methods so the impl can pass the current state.
//   - F2 toggles the inline title rename locally; no action call.
//   - Tab and Shift+Tab are NOT intercepted (pane focus traversal).
//   - Keys that originate from an INPUT, TEXTAREA, BUTTON, or
//     contenteditable element are passed through (the descendant
//     owns its keys).
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';

import { NogginDetails, NogginDetailsDialog } from '../NogginDetails';
import { detailsItemAt, projectTree } from '../treeOps';
import type { NogginDetailsItem } from '../types';
import { cardSettings } from './helpers/cardSettings';
import { mockActions } from './helpers/mockActions';

function makeItem(overrides: Partial<NogginDetailsItem> = {}): NogginDetailsItem {
  return {
    key: 'k1',
    path: '1',
    title: 'thing',
    status: 'pending',
    history: [],
    hasPrevSibling: false,
    hasNextSibling: false,
    ...overrides,
  };
}

function getPane(): HTMLElement {
  // The outer .noggin-details div is the keydown listener host.
  const el = document.querySelector<HTMLElement>('.noggin-details');
  if (!el) throw new Error('details pane not mounted');
  return el;
}

describe('<NogginDetails> header', () => {
  it('shows the item\'s path and key under the title', () => {
    render(<NogginDetails item={makeItem({ key: 'i-abc', path: '1.2' })} actions={mockActions()} />);
    expect(screen.getByText('1.2')).toHaveClass('noggin-details-title-path');
    expect(screen.getByText('i-abc')).toHaveClass('noggin-details-title-key');
    expect(screen.queryByRole('complementary', { name: 'Related' })).toBeNull();
  });

  it('shows the item card: recommendations beside the title, every action below it, and Close apart from both', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const a = (await noggin.add({ by: 'user', title: 'Alpha' })).targetKey!;
      const user = userEvent.setup();
      render(
        <NogginDetails
          item={detailsItemAt(noggin, projectTree(noggin), a)}
          actions={mockActions({ noggin })}
          onCollapse={vi.fn()}
          collapseIcon="close"
          collapseLabel="Close details"
        />,
        { wrapper: await cardSettings(false) },
      );
      const recommended = screen.getByRole('group', { name: 'Recommended actions' });
      expect(within(recommended).getByRole('button', { name: 'In progress' })).toBeInTheDocument();
      expect(within(recommended).queryByRole('button', { name: 'Close details' })).toBeNull();
      expect(screen.queryByRole('group', { name: 'All actions' })).toBeNull();

      await user.click(within(recommended).getByRole('button', { name: 'Show all actions' }));
      const all = within(screen.getByRole('group', { name: 'All actions' }));
      expect(all.queryByRole('button', { name: 'Remove link' })).toBeNull();
      await user.click(all.getByRole('button', { name: 'Rename' }));
      expect(screen.getByRole('textbox', { name: 'Item title' })).toHaveFocus();
    } finally {
      await noggin.dispose();
    }
  });

  it('shows New session as busy until the session is created, without starting a second one', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const a = (await noggin.add({ by: 'user', title: 'Alpha' })).targetKey!;
      let created!: () => void;
      const onStartNewSession = vi.fn(() => new Promise<void>((resolve) => { created = resolve; }));
      const user = userEvent.setup();
      render(
        <NogginDetails
          item={detailsItemAt(noggin, projectTree(noggin), a)}
          actions={mockActions({ noggin })}
          onStartNewSession={onStartNewSession}
        />,
        { wrapper: await cardSettings(true) },
      );
      const all = within(screen.getByRole('group', { name: 'All actions' }));
      await user.click(all.getByRole('button', { name: 'Start new session' }));
      const busy = all.getByRole('button', { name: 'Starting new session…' });
      expect(busy).toHaveAttribute('aria-busy', 'true');
      await user.click(busy);
      expect(onStartNewSession).toHaveBeenCalledTimes(1);

      created();
      expect(await all.findByRole('button', { name: 'Start new session' })).not.toHaveAttribute('aria-busy');
    } finally {
      await noggin.dispose();
    }
  });

  it('keeps a right-click card open until its new session is created', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const a = (await noggin.add({ by: 'user', title: 'Alpha' })).targetKey!;
      const b = (await noggin.add({ by: 'user', title: 'Beta' })).targetKey!;
      await noggin.edit({ by: 'user', key: a, addPrerequisites: [b] });
      let created!: () => void;
      const user = userEvent.setup();
      render(
        <NogginDetails
          item={detailsItemAt(noggin, projectTree(noggin), a)}
          actions={mockActions({ noggin })}
          onStartNewSession={() => new Promise<void>((resolve) => { created = resolve; })}
        />,
        { wrapper: await cardSettings(true) },
      );
      fireEvent.contextMenu(within(screen.getByRole('region', { name: 'Prerequisites' })).getByRole('listitem'));
      const card = await screen.findByRole('dialog', { name: 'Item actions' });
      const all = within(within(card).getByRole('group', { name: 'All actions' }));
      await user.click(all.getByRole('button', { name: 'Start new session' }));
      expect(all.getByRole('button', { name: 'Starting new session…' })).toBeInTheDocument();

      created();
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Item actions' })).toBeNull());
    } finally {
      await noggin.dispose();
    }
  });

  it('offers Remove link instead of Delete for a link', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const a = (await noggin.add({ by: 'user', title: 'Alpha' })).targetKey!;
      const link = (await noggin.link({ by: 'user', key: a })).targetKey!;
      const actions = mockActions({ noggin });
      render(
        <NogginDetails item={detailsItemAt(noggin, projectTree(noggin), link)} actions={actions} />,
        { wrapper: await cardSettings(true) },
      );
      const all = within(screen.getByRole('group', { name: 'All actions' }));
      expect(all.queryByRole('button', { name: 'Delete' })).toBeNull();
      fireEvent.click(all.getByRole('button', { name: 'Remove link' }));
      expect(actions.delete).toHaveBeenCalledWith(link, false);
    } finally {
      await noggin.dispose();
    }
  });

  it('hides everything that changes the item, here and on Related rows, when read-only', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const a = (await noggin.add({ by: 'user', title: 'Alpha' })).targetKey!;
      const b = (await noggin.add({ by: 'user', title: 'Beta' })).targetKey!;
      await noggin.edit({ by: 'user', key: a, addPrerequisites: [b] });
      const user = userEvent.setup();
      render(
        <NogginDetails item={detailsItemAt(noggin, projectTree(noggin), a)} actions={mockActions({ noggin, readOnly: true })} />,
        { wrapper: await cardSettings(true) },
      );
      const all = within(screen.getByRole('group', { name: 'All actions' }));
      expect(all.getAllByRole('button').map((x) => x.textContent)).toEqual(['Copy']);

      const row = within(screen.getByRole('region', { name: 'Prerequisites' })).getByRole('listitem');
      await user.hover(row);
      expect(within(row).getByRole('button', { name: 'Show all actions' })).toBeInTheDocument();
      expect(within(row).queryByRole('button', { name: /Remove prerequisite/ })).toBeNull();
    } finally {
      await noggin.dispose();
    }
  });
});

describe('<NogginDetails> Related card', () => {
  it('for a link, "Links to" shows the linked item and selects it', () => {
    const onSelect = vi.fn();
    render(
      <NogginDetails
        item={makeItem({ key: 'L', path: '2.1', title: 'Ship it', linkTo: { key: 'i-abc', path: '1.1' } })}
        actions={mockActions()}
        onSelect={onSelect}
      />,
    );
    const group = screen.getByRole('region', { name: 'Links to' });
    fireEvent.click(within(group).getByRole('button', { name: 'Ship it, ready, 1.1' }));
    expect(onSelect).toHaveBeenCalledWith('i-abc');
  });

  it('"Linked from" names where each link sits and selects that link', () => {
    const onSelect = vi.fn();
    render(
      <NogginDetails
        item={makeItem({ linkedFrom: [{ key: 'l1', path: '2.1', parentTitle: 'Plans' }, { key: 'l2', path: '3' }] })}
        actions={mockActions()}
        onSelect={onSelect}
      />,
    );
    const group = screen.getByRole('region', { name: 'Linked from' });
    expect(within(group).getAllByRole('listitem')).toHaveLength(2);
    expect(within(group).getByText('Plans')).toBeInTheDocument();
    fireEvent.click(within(group).getByRole('button', { name: 'Top level, 3' }));
    expect(onSelect).toHaveBeenCalledWith('l2');
  });

  it('lists prerequisites; an entry selects it, and hovering offers to remove it from the item a link points at', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const a = (await noggin.add({ by: 'user', title: 'Release' })).targetKey!;
      const b = (await noggin.add({ by: 'user', title: 'Get sign-off' })).targetKey!;
      await noggin.edit({ by: 'user', key: a, addPrerequisites: [b] });
      const link = (await noggin.link({ by: 'user', key: a })).targetKey!;
      const onSelect = vi.fn();
      const actions = mockActions({ noggin });
      const user = userEvent.setup();
      render(
        <NogginDetails item={detailsItemAt(noggin, projectTree(noggin), link)} actions={actions} onSelect={onSelect} />,
      );
      const row = within(screen.getByRole('region', { name: 'Prerequisites' })).getByRole('listitem');
      expect(within(row).queryByRole('button', { name: /Remove prerequisite/ })).toBeNull();
      await user.click(within(row).getByRole('button', { name: 'Get sign-off, ready, 2' }));
      expect(onSelect).toHaveBeenCalledWith(b);
      fireEvent.click(within(row).getByRole('button', { name: 'Remove prerequisite "Get sign-off"' }));
      expect(actions.removePrerequisite).toHaveBeenCalledWith(a, b);
      await user.unhover(row);
      expect(within(row).queryByRole('group', { name: 'Recommended actions' })).toBeNull();
    } finally {
      await noggin.dispose();
    }
  });

  it('"Prerequisite for" lists waiting items; hovering offers to remove this item from that one', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const a = (await noggin.add({ by: 'user', title: 'Get sign-off' })).targetKey!;
      const c = (await noggin.add({ by: 'user', title: 'Release' })).targetKey!;
      await noggin.edit({ by: 'user', key: c, addPrerequisites: [a] });
      const actions = mockActions({ noggin });
      const user = userEvent.setup();
      render(<NogginDetails item={detailsItemAt(noggin, projectTree(noggin), a)} actions={actions} />);
      const row = within(screen.getByRole('region', { name: 'Prerequisite for' })).getByRole('listitem');
      expect(within(row).getByRole('img', { name: 'Waiting' })).toBeInTheDocument();
      await user.hover(row);
      fireEvent.click(within(row).getByRole('button', { name: 'Remove as prerequisite of "Release"' }));
      expect(actions.removePrerequisite).toHaveBeenCalledWith(c, a);
    } finally {
      await noggin.dispose();
    }
  });
});

describe('<NogginDetails> history', () => {
  const history: NogginDetailsItem['history'] = [
    { timestamp: '2026-01-01T00:00:00.000Z', by: 'user', kind: 'created' },
    { timestamp: '2026-01-01T01:00:00.000Z', by: 'user', kind: 'note', text: 'first' },
    { timestamp: '2026-01-02T00:00:00.000Z', by: 'agent:copilot/s1', kind: 'note', text: 'second' },
  ];
  const shownTexts = () =>
    [...document.querySelectorAll('.noggin-note-body')].map((el) => el.textContent?.trim());

  it('lists history newest first (prose notes + audit rows); the order button reverses them and back', () => {
    render(<NogginDetails item={makeItem({ history })} actions={mockActions()} />);
    expect(shownTexts()).toEqual(['second', 'first']);
    expect(document.querySelector('.noggin-history-audit-text')).toHaveTextContent('Added');
    expect([...document.querySelectorAll('.noggin-note .noggin-owner-name')].map((el) => el.textContent)).toEqual(['copilot · s1', 'you']);
    fireEvent.click(screen.getByRole('button', { name: 'Newest first' }));
    expect(shownTexts()).toEqual(['first', 'second']);
    fireEvent.click(screen.getByRole('button', { name: 'Oldest first' }));
    expect(shownTexts()).toEqual(['second', 'first']);
  });

  it('has no order button with fewer than two history entries', () => {
    render(<NogginDetails item={makeItem({ history: history.slice(0, 1) })} actions={mockActions()} />);
    expect(screen.queryByRole('button', { name: 'Newest first' })).toBeNull();
  });

  it('renders separate Description, Add a note, and History cards with quiet resting inputs and focus-revealed Cancel/Save', () => {
    const actions = mockActions();
    const { container } = render(<NogginDetails item={makeItem({ key: 'k9', history })} actions={actions} />);
    const body = container.querySelector('.noggin-details-body')!;
    expect(body.children[0]).toHaveClass('noggin-details-description');
    expect(body.children[1]).toHaveClass('noggin-note-composer');
    expect(body.querySelector('.noggin-details-main')).not.toBeNull();

    // At rest, neither empty Description nor Add a note shows a Save/Cancel button.
    const descInput = screen.getByRole('textbox', { name: 'Add a description' }) as HTMLTextAreaElement;
    const noteInput = screen.getByRole('textbox', { name: 'Add a note' }) as HTMLTextAreaElement;
    expect(descInput).toHaveAttribute('placeholder', 'Add a description…');
    expect(noteInput).toHaveAttribute('placeholder', 'Add a note…');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();

    // Focusing Add a note reveals Cancel and a disabled Save button until text is typed.
    fireEvent.focus(noteInput);
    const saveBtn = screen.getByRole('button', { name: 'Save' });
    expect(saveBtn).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    fireEvent.change(noteInput, { target: { value: 'Quick note via button' } });
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);
    expect(actions.appendNote).toHaveBeenCalledWith('k9', 'Quick note via button');
    expect(noteInput.value).toBe('');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();

    // Ctrl+Enter also saves and resets back to resting state.
    fireEvent.focus(noteInput);
    fireEvent.change(noteInput, { target: { value: 'Line 1\nLine 2' } });
    fireEvent.keyDown(noteInput, { key: 'Enter', ctrlKey: true });
    expect(actions.appendNote).toHaveBeenCalledWith('k9', 'Line 1\nLine 2');
    expect(noteInput.value).toBe('');

    // Focusing empty Description saves via Save button.
    fireEvent.focus(descInput);
    fireEvent.change(descInput, { target: { value: 'First line\nsecond line' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(actions.setDescription).toHaveBeenCalledWith('k9', 'First line\nsecond line');
  });

  it('renders populated Description Markdown with breaks: false and reopens inline editor (saving blank clears)', () => {
    const actions = mockActions();
    render(
      <NogginDetails
        item={makeItem({ key: 'k9', description: 'Hard wrapped\nprose line.\n\nSecond paragraph.' })}
        actions={actions}
      />,
    );

    const prose = document.querySelector<HTMLElement>('.noggin-description-body')!;
    expect(prose).not.toBeNull();
    // breaks: false preserves hard-wrapped single newlines as a single paragraph (no <br>).
    expect(prose.querySelectorAll('br')).toHaveLength(0);
    expect(prose.querySelectorAll('p')).toHaveLength(2);

    // Edit button opens the inline editor pre-filled with the description; saving blank clears it.
    fireEvent.click(screen.getByRole('button', { name: 'Edit description' }));
    const editor = screen.getByRole('textbox', { name: 'Description' }) as HTMLTextAreaElement;
    expect(editor.value).toBe('Hard wrapped\nprose line.\n\nSecond paragraph.');
    fireEvent.change(editor, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(actions.setDescription).toHaveBeenCalledWith('k9', '');
  });
});

describe('<NogginDetails> last change', () => {
  it('shows the host for an agent and "you" for the user, with the raw value in the tooltip', () => {
    const { rerender } = render(<NogginDetails
      item={makeItem({ lastChangedBy: 'agent:copilot/s1', lastChangedAt: new Date().toISOString() })}
      actions={mockActions()}
    />);
    const changed = () => document.querySelector<HTMLElement>('.noggin-details-changed')!;
    expect(changed()).toHaveAttribute('title', 'agent:copilot/s1');
    expect(changed()).toHaveTextContent('copilotjust now');
    expect(changed().querySelector('.codicon-copilot')).not.toBeNull();

    rerender(<NogginDetails item={makeItem({ lastChangedBy: 'user' })} actions={mockActions()} />);
    expect(changed()).toHaveTextContent(/^you$/);
    expect(changed().querySelector('.codicon-account')).not.toBeNull();
  });

  it('shows nothing when no one is recorded', () => {
    render(<NogginDetails item={makeItem()} actions={mockActions()} />);
    expect(document.querySelector('.noggin-details-changed')).toBeNull();
  });
});

describe('<NogginDetails> pane keyboard shortcuts', () => {
  it('Enter on the pane (not on a button) fires addSiblingAfter', () => {
    const actions = mockActions();
    render(<NogginDetails item={makeItem({ key: 'k12', path: '1.2' })} actions={actions} />);
    const title = screen.getByRole('heading', { level: 2 });
    fireEvent.keyDown(title, { key: 'Enter', code: 'Enter' });
    expect(actions.addSiblingAfter).toHaveBeenCalledWith('k12');
  });

  it('Ctrl+Enter fires addChild', () => {
    const actions = mockActions();
    render(<NogginDetails item={makeItem({ key: 'k12', path: '1.2' })} actions={actions} />);
    fireEvent.keyDown(getPane(), { key: 'Enter', code: 'Enter', ctrlKey: true });
    expect(actions.addChild).toHaveBeenCalledWith('k12');
  });

  it('Alt+ArrowUp / Alt+ArrowDown fire moveUp / moveDown', () => {
    const actions = mockActions();
    render(<NogginDetails item={makeItem({ key: 'k12', path: '1.2' })} actions={actions} />);
    fireEvent.keyDown(getPane(), { key: 'ArrowUp', code: 'ArrowUp', altKey: true });
    fireEvent.keyDown(getPane(), { key: 'ArrowDown', code: 'ArrowDown', altKey: true });
    expect(actions.moveUp).toHaveBeenCalledWith('k12');
    expect(actions.moveDown).toHaveBeenCalledWith('k12');
  });

  it('Ctrl+Home / Ctrl+End fire addFirstSibling / addLastSibling', () => {
    const actions = mockActions();
    render(<NogginDetails item={makeItem({ key: 'k12', path: '1.2' })} actions={actions} />);
    fireEvent.keyDown(getPane(), { key: 'Home', code: 'Home', ctrlKey: true });
    fireEvent.keyDown(getPane(), { key: 'End', code: 'End', ctrlKey: true });
    expect(actions.addFirstSibling).toHaveBeenCalledWith('k12');
    expect(actions.addLastSibling).toHaveBeenCalledWith('k12');
  });

  it('Space fires actions.toggleDone with the current done state', () => {
    const actions = mockActions();
    render(<NogginDetails item={makeItem({ key: 'k12', path: '1.2', status: 'pending' })} actions={actions} />);
    fireEvent.keyDown(getPane(), { key: ' ', code: 'Space' });
    expect(actions.toggleDone).toHaveBeenCalledWith('k12', false);
  });

  it('Delete fires actions.delete', () => {
    const actions = mockActions();
    render(<NogginDetails item={makeItem({ key: 'k12', path: '1.2' })} actions={actions} />);
    fireEvent.keyDown(getPane(), { key: 'Delete', code: 'Delete' });
    expect(actions.delete).toHaveBeenCalledWith('k12', false);
  });

  it('Tab and Shift+Tab are NOT intercepted (pane focus traversal stays native)', () => {
    const actions = mockActions();
    render(<NogginDetails item={makeItem()} actions={actions} />);
    fireEvent.keyDown(getPane(), { key: 'Tab', code: 'Tab' });
    fireEvent.keyDown(getPane(), { key: 'Tab', code: 'Tab', shiftKey: true });
    expect(actions.demote).not.toHaveBeenCalled();
    expect(actions.promote).not.toHaveBeenCalled();
  });

  it('F2 opens the inline title rename and does NOT fire any action verb', () => {
    const actions = mockActions();
    render(<NogginDetails item={makeItem()} actions={actions} />);
    fireEvent.keyDown(getPane(), { key: 'F2', code: 'F2' });
    expect(actions.rename).not.toHaveBeenCalled();
    expect(actions.addSiblingAfter).not.toHaveBeenCalled();
    // The rename input should now be mounted.
    expect(screen.getByRole('textbox', { name: 'Item title' })).toBeInTheDocument();
  });

  it('keys originating from a BUTTON are NOT intercepted', () => {
    const actions = mockActions();
    render(<NogginDetails item={makeItem()} actions={actions} onCollapse={() => {}} collapseLabel="Close details" />);
    const btn = screen.getByRole('button', { name: 'Close details' });
    fireEvent.keyDown(btn, { key: 'Enter', code: 'Enter' });
    fireEvent.keyDown(btn, { key: ' ', code: 'Space' });
    expect(actions.addSiblingAfter).not.toHaveBeenCalled();
    expect(actions.toggleDone).not.toHaveBeenCalled();
  });

  it('keys originating from the rename INPUT are NOT intercepted by the pane', () => {
    const actions = mockActions();
    render(<NogginDetails item={makeItem({ title: 'hello' })} actions={actions} />);
    // Open the rename input via F2 first.
    fireEvent.keyDown(getPane(), { key: 'F2', code: 'F2' });
    const input = screen.getByRole('textbox', { name: 'Item title' }) as HTMLInputElement;
    // Now firing a tree gesture on the input must not call any action.
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', ctrlKey: true });
    expect(actions.addChild).not.toHaveBeenCalled();
  });
});

describe('<NogginDetailsDialog>', () => {
  it('opens for a non-null item and closes via the close button or Escape', () => {
    const onClose = vi.fn();
    render(
      <NogginDetailsDialog
        item={makeItem({ key: 'k1', path: '1', title: 'Investigate' })}
        actions={mockActions()}
        onClose={onClose}
      />,
    );
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Investigate')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Close details' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('Escape cancels an inline title rename without dismissing the dialog', () => {
    const onClose = vi.fn();
    render(
      <NogginDetailsDialog
        item={makeItem({ key: 'k1', path: '1', title: 'Investigate' })}
        actions={mockActions()}
        onClose={onClose}
      />,
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByText('Investigate'));
    const input = within(dialog).getByRole('textbox', { name: 'Item title' }) as HTMLInputElement;
    input.focus();

    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(within(dialog).queryByRole('textbox', { name: 'Item title' })).toBeNull();
  });

  it('renders nothing when item is null', () => {
    render(<NogginDetailsDialog item={null} actions={mockActions()} onClose={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows full ancestor spine and collapsible descendants (focus expanded, children collapsed) and layers popups on top', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const root = (await noggin.add({ by: 'user', title: 'Top root' })).targetKey!;
      const focus = (await noggin.add({ by: 'user', title: 'Middle focus', placement: { kind: 'into', anchor: root } })).targetKey!;
      const child = (await noggin.add({ by: 'user', title: 'Direct child', placement: { kind: 'into', anchor: focus } })).targetKey!;
      const grand = (await noggin.add({ by: 'user', title: 'Grandchild leaf', placement: { kind: 'into', anchor: child } })).targetKey!;
      await noggin.note({ by: 'user', key: grand, text: 'Deep detail note' });

      const nodes = projectTree(noggin);
      const focusItem = detailsItemAt(noggin, nodes, focus)!;
      const actions = mockActions({ noggin });
      const onClose = vi.fn();

      render(<NogginDetailsDialog item={focusItem} actions={actions} onClose={onClose} />);

      const rootDialog = screen.getByRole('dialog');
      const tree = within(rootDialog).getByRole('tree', { name: 'Hierarchy' });

      // Ancestor + focus + direct child visible; grandchild collapsed by default
      expect(within(tree).getByText('Top root')).toBeInTheDocument();
      expect(within(tree).getByText('Middle focus')).toBeInTheDocument();
      expect(within(tree).getByText('Direct child')).toBeInTheDocument();
      expect(within(tree).queryByText('Grandchild leaf')).toBeNull();

      // Expand direct child to reveal grandchild
      fireEvent.click(within(tree).getByRole('button', { name: 'Expand "Direct child"' }));
      expect(within(tree).getByText('Grandchild leaf')).toBeInTheDocument();

      // Collapse and re-expand the focus item
      fireEvent.click(within(tree).getByRole('button', { name: 'Collapse "Middle focus"' }));
      expect(within(tree).queryByText('Direct child')).toBeNull();
      fireEvent.click(within(tree).getByRole('button', { name: 'Expand "Middle focus"' }));
      expect(within(tree).getByText('Grandchild leaf')).toBeInTheDocument();

      // Clicking grandchild opens a layered details dialog on top without dismissing the root dialog
      fireEvent.click(within(tree).getByRole('button', { name: /Open details for "Grandchild leaf"/i }));
      const dialogs = screen.getAllByRole('dialog', { hidden: true });
      const layered = dialogs.find((d) => d.getAttribute('data-dialog-depth') === '1');
      expect(layered).toBeDefined();
      expect(within(layered!).getByText('Deep detail note')).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();

      // Closing the layered dialog leaves the root dialog open
      fireEvent.click(within(layered!).getByRole('button', { name: 'Close details' }));
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(onClose).not.toHaveBeenCalled();

      // Hovering a row shows its recommended actions; the chevron opens its whole card. The current
      // item's row has none, since the header already shows them.
      const user = userEvent.setup();
      const childEntry = within(tree).getByText('Direct child').closest('li') as HTMLElement;
      await user.hover(childEntry);
      expect(within(childEntry).getByRole('button', { name: 'In progress' })).toBeInTheDocument();
      // Not user.click: it moves the pointer without a relatedTarget, which React reads as leaving the row.
      fireEvent.click(within(childEntry).getByRole('button', { name: 'Show all actions' }));
      const card = screen.getByRole('dialog', { name: 'Item actions' });
      expect(within(card).getByRole('group', { name: 'Set state' })).toBeInTheDocument();
      fireEvent.click(within(childEntry).getByRole('button', { name: 'Show less' }));
      expect(screen.queryByRole('dialog', { name: 'Item actions' })).toBeNull();

      const focusEntry = within(tree).getByText('Middle focus').closest('li') as HTMLElement;
      await user.hover(focusEntry);
      expect(within(focusEntry).queryByRole('group', { name: 'Recommended actions' })).toBeNull();
    } finally {
      await noggin.dispose();
    }
  });

  it('shows the stream designator in the details header for a stream anchor and on the anchor row in Hierarchy', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const root = (await noggin.add({ by: 'user', title: 'Platform work' })).targetKey!;
      const streamBranch = (await noggin.add({ by: 'user', title: 'Auth redesign', placement: { kind: 'into', anchor: root } })).targetKey!;
      const leaf = (await noggin.add({ by: 'user', title: 'Token rotation', placement: { kind: 'into', anchor: streamBranch } })).targetKey!;
      await noggin.edit({ by: 'user', key: leaf, status: 'in_progress' });

      const nodes = projectTree(noggin);
      const actions = mockActions({ noggin });

      // Inspecting the stream anchor itself: header badge + focus row in Hierarchy both show the stream icon.
      const anchorRender = render(
        <NogginDetails item={detailsItemAt(noggin, nodes, streamBranch)!} actions={actions} />,
      );
      expect(document.querySelector('.noggin-details-stream-badge .noggin-icon-stream svg')).not.toBeNull();
      const anchorHierarchy = screen.getByRole('tree', { name: 'Hierarchy' });
      const focusEntry = within(anchorHierarchy).getByText('Auth redesign').closest('li') as HTMLElement;
      expect(focusEntry.querySelector('.noggin-hierarchy-stream-icon svg')).not.toBeNull();
      anchorRender.unmount();

      // Inspecting a descendant leaf: no header badge, but the ancestor stream anchor in Hierarchy shows the stream icon.
      render(<NogginDetails item={detailsItemAt(noggin, nodes, leaf)!} actions={actions} />);
      expect(document.querySelector('.noggin-details-stream-badge')).toBeNull();
      const leafHierarchy = screen.getByRole('tree', { name: 'Hierarchy' });
      const ancestorAnchorEntry = within(leafHierarchy).getByText('Auth redesign').closest('li') as HTMLElement;
      expect(ancestorAnchorEntry.querySelector('.noggin-hierarchy-stream-icon svg')).not.toBeNull();
      const leafEntry = within(leafHierarchy).getByText('Token rotation').closest('li') as HTMLElement;
      expect(leafEntry.querySelector('.noggin-hierarchy-stream-icon')).toBeNull();
    } finally {
      await noggin.dispose();
    }
  });

  it('supports onRowDragStart on the details header (except while renaming), Hierarchy rows, Related rows, and layered dialogs', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const parent = (await noggin.add({ by: 'user', title: 'Parent initiative' })).targetKey!;
      const focus = (await noggin.add({ by: 'user', title: 'Focused item', placement: { kind: 'into', anchor: parent } })).targetKey!;
      const child = (await noggin.add({ by: 'user', title: 'Child task', placement: { kind: 'into', anchor: focus } })).targetKey!;
      const prereq = (await noggin.add({ by: 'user', title: 'Upstream blocker' })).targetKey!;
      await noggin.edit({ by: 'user', key: focus, addPrerequisites: [prereq] });
      const linkKey = (await noggin.link({ by: 'user', key: focus })).targetKey!;

      const nodes = projectTree(noggin);
      const actions = mockActions({ noggin });
      const onRowDragStart = vi.fn();
      const windowDragStart = vi.fn();
      window.addEventListener('dragstart', windowDragStart);

      try {
        render(
          <NogginDetailsDialog
            item={detailsItemAt(noggin, nodes, focus)!}
            actions={actions}
            onRowDragStart={onRowDragStart}
            onClose={() => {}}
          />,
        );

        const dialog = screen.getByRole('dialog');

        // Header drags the focused item when not renaming.
        const header = dialog.querySelector('.noggin-details-title-row') as HTMLElement;
        expect(header).toHaveAttribute('draggable', 'true');
        fireEvent.dragStart(header);
        expect(onRowDragStart).toHaveBeenLastCalledWith(
          expect.objectContaining({ key: focus, title: 'Focused item' }),
          expect.any(Event),
        );
        expect(windowDragStart).not.toHaveBeenCalled();
        fireEvent.dragEnd(document);

        // Entering inline rename temporarily disables header drag so title text stays editable.
        fireEvent.click(within(dialog).getByRole('heading', { name: 'Focused item' }));
        expect(dialog.querySelector('.noggin-details-title-row')).not.toHaveAttribute('draggable');
        fireEvent.keyDown(within(dialog).getByLabelText('Item title'), { key: 'Escape' });
        expect(dialog.querySelector('.noggin-details-title-row')).toHaveAttribute('draggable', 'true');

        // Hierarchy rows (ancestor, focus, descendant) are draggable.
        const hierarchy = within(dialog).getByRole('tree', { name: 'Hierarchy' });
        const parentEntry = within(hierarchy).getByText('Parent initiative').closest('li') as HTMLElement;
        const childEntry = within(hierarchy).getByText('Child task').closest('li') as HTMLElement;
        expect(parentEntry).toHaveAttribute('draggable', 'true');
        expect(childEntry).toHaveAttribute('draggable', 'true');
        fireEvent.dragStart(parentEntry);
        expect(onRowDragStart).toHaveBeenLastCalledWith(
          expect.objectContaining({ key: parent, title: 'Parent initiative' }),
          expect.any(Event),
        );
        fireEvent.dragEnd(document);

        // Related rows (prerequisites and linkedFrom preserving linkTo) are draggable.
        const related = within(dialog).getByRole('complementary', { name: 'Related' });
        const prereqEntry = within(related).getByText('Upstream blocker').closest('li') as HTMLElement;
        expect(prereqEntry).toHaveAttribute('draggable', 'true');
        fireEvent.dragStart(prereqEntry);
        expect(onRowDragStart).toHaveBeenLastCalledWith(
          expect.objectContaining({ key: prereq, title: 'Upstream blocker' }),
          expect.any(Event),
        );
        fireEvent.dragEnd(document);

        const linkedFromEntry = within(related).getByText('Top level').closest('li') as HTMLElement;
        expect(linkedFromEntry).toHaveAttribute('draggable', 'true');
        fireEvent.dragStart(linkedFromEntry);
        expect(onRowDragStart).toHaveBeenLastCalledWith(
          expect.objectContaining({ key: linkKey, linkTo: focus, title: 'Focused item' }),
          expect.any(Event),
        );
        fireEvent.dragEnd(document);

        // Opening a layered details dialog forwards onRowDragStart to the popup too.
        fireEvent.click(within(hierarchy).getByRole('button', { name: /Open details for "Child task"/i }));
        const layered = screen.getAllByRole('dialog', { hidden: true })
          .find((d) => d.getAttribute('data-dialog-depth') === '1') as HTMLElement;
        expect(layered).toBeDefined();
        const layeredHeader = layered.querySelector('.noggin-details-title-row') as HTMLElement;
        expect(layeredHeader).toHaveAttribute('draggable', 'true');
        fireEvent.dragStart(layeredHeader);
        expect(onRowDragStart).toHaveBeenLastCalledWith(
          expect.objectContaining({ key: child, title: 'Child task' }),
          expect.any(Event),
        );
        fireEvent.dragEnd(document);
        expect(windowDragStart).not.toHaveBeenCalled();
      } finally {
        window.removeEventListener('dragstart', windowDragStart);
      }
    } finally {
      await noggin.dispose();
    }
  });
});
