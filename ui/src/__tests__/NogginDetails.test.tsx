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
import { render, fireEvent, screen, within } from '@testing-library/react';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';

import { NogginDetails, NogginDetailsDialog } from '../NogginDetails';
import { resetPinnedMenuGroups } from '../internal/menuPinStore';
import { detailsItemAt, projectTree } from '../treeOps';
import type { NogginDetailsItem } from '../types';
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

  it('header shows Copy item key inline (Copy reference is menu-only) and Remove link for links', async () => {
    const actions = mockActions();
    render(<NogginDetails item={makeItem({ key: 'L', linkTo: { key: 'a', path: '1' } })} actions={actions} />);
    const bar = within(document.querySelector<HTMLElement>('.noggin-details-row-actions')!);
    expect(bar.queryByRole('button', { name: 'Copy reference' })).toBeNull();
    const copyKeyBtn = bar.getByRole('button', { name: 'Copy item key' });
    expect(copyKeyBtn).toHaveAttribute('title', 'L');
    fireEvent.click(bar.getByRole('button', { name: 'Remove link' }));
    expect(actions.delete).toHaveBeenCalledWith('L', false);
  });

  it('hides mutating header and Related actions when actions.readOnly is true', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const a = (await noggin.add({ by: 'user', title: 'Alpha' })).targetKey!;
      const b = (await noggin.add({ by: 'user', title: 'Beta' })).targetKey!;
      await noggin.edit({ by: 'user', key: a, addPrerequisites: [b] });
      const roActions = mockActions({ noggin, readOnly: true });
      render(
        <NogginDetails
          item={makeItem({
            key: a,
            linkTo: { key: a, path: '1' },
            prerequisites: [{ key: b, path: '2', title: 'Beta', status: 'pending' }],
          })}
          actions={roActions}
        />,
      );
      const bar = within(document.querySelector<HTMLElement>('.noggin-details-row-actions')!);
      expect(bar.getByRole('button', { name: 'Copy item key' })).toBeInTheDocument();
      expect(bar.queryByRole('group', { name: 'Set state' })).toBeNull();
      expect(bar.queryByRole('button', { name: 'Remove link' })).toBeNull();

      const prereqGroup = screen.getByRole('region', { name: 'Prerequisites' });
      expect(within(prereqGroup).getByRole('button', { name: 'Copy item key' })).toBeInTheDocument();
      expect(within(prereqGroup).queryByRole('button', { name: /Remove prerequisite/i })).toBeNull();
    } finally {
      await noggin.dispose();
    }
  });

  it('shows Remove link only for a link', () => {
    render(<NogginDetails item={makeItem()} actions={mockActions()} />);
    const bar = within(document.querySelector<HTMLElement>('.noggin-details-row-actions')!);
    expect(bar.queryByRole('button', { name: 'Remove link' })).toBeNull();
  });

  it('hosts the item context menu inside the unified ItemRowActions strip and keeps close separate', async () => {
    const noggin = await openMemoryNoggin();
    try {
      const a = (await noggin.add({ by: 'user', title: 'Alpha' })).targetKey!;
      const actions = mockActions({ noggin });
      const onCollapse = vi.fn();
      render(
        <NogginDetails
          item={detailsItemAt(noggin, projectTree(noggin), a)}
          actions={actions}
          onCollapse={onCollapse}
          collapseIcon="close"
          collapseLabel="Close details"
        />,
      );
      const headerActions = document.querySelector<HTMLElement>('.noggin-details-row-actions')!;
      const pill = headerActions.querySelector<HTMLElement>('.noggin-item-actions')!;
      const moreBtn = within(pill).getByRole('button', { name: 'Item actions' });
      expect(pill.lastElementChild).toBe(moreBtn);
      // Close button sits outside .noggin-details-row-actions for independent narrow-grid placement.
      expect(within(headerActions).queryByRole('button', { name: 'Close details' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Close details' })).toBeInTheDocument();

      fireEvent.keyDown(moreBtn, { key: 'Enter' });
      const menu = await screen.findByRole('menu');
      expect(within(menu).getByRole('menuitem', { name: 'Copy & link' })).toBeInTheDocument();
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Copy & link' }));
      expect(within(menu).getByRole('menuitem', { name: 'Copy reference' })).toBeInTheDocument();
      expect(within(menu).getByRole('menuitem', { name: /^Rename/ })).toBeInTheDocument();
    } finally {
      resetPinnedMenuGroups();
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

  it('lists prerequisites; an entry selects it, × removes it from the item a link points at', () => {
    const onSelect = vi.fn();
    const actions = mockActions();
    render(
      <NogginDetails
        item={makeItem({
          key: 'l', linkTo: { key: 'a', path: '1' },
          prerequisites: [{ key: 'b', path: '2', title: 'Get sign-off', status: 'pending' }],
        })}
        actions={actions}
        onSelect={onSelect}
      />,
    );
    const group = screen.getByRole('region', { name: 'Prerequisites' });
    fireEvent.click(within(group).getByRole('button', { name: 'Get sign-off, ready, 2' }));
    expect(onSelect).toHaveBeenCalledWith('b');
    fireEvent.click(within(group).getByRole('button', { name: 'Remove prerequisite "Get sign-off"' }));
    expect(actions.removePrerequisite).toHaveBeenCalledWith('a', 'b');
  });

  it('"Prerequisite for" lists waiting items; × removes this item from that one', () => {
    const actions = mockActions();
    render(
      <NogginDetails
        item={makeItem({ key: 'a', prerequisiteFor: [{ key: 'c', path: '3', title: 'Release', status: 'pending', waiting: true }] })}
        actions={actions}
      />,
    );
    const group = screen.getByRole('region', { name: 'Prerequisite for' });
    expect(within(group).getByRole('img', { name: 'Waiting' })).toBeInTheDocument();
    fireEvent.click(within(group).getByRole('button', { name: 'Remove as prerequisite of "Release"' }));
    expect(actions.removePrerequisite).toHaveBeenCalledWith('c', 'a');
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
    fireEvent.click(screen.getByRole('button', { name: 'Newest first' }));
    expect(shownTexts()).toEqual(['first', 'second']);
    fireEvent.click(screen.getByRole('button', { name: 'Oldest first' }));
    expect(shownTexts()).toEqual(['second', 'first']);
  });

  it('has no order button with fewer than two history entries', () => {
    render(<NogginDetails item={makeItem({ history: history.slice(0, 1) })} actions={mockActions()} />);
    expect(screen.queryByRole('button', { name: 'Newest first' })).toBeNull();
  });

  it('renders an always-ready note composer above History that saves via Save button or Ctrl+Enter', () => {
    const actions = mockActions();
    const { container } = render(<NogginDetails item={makeItem({ key: 'k9', history })} actions={actions} />);
    const body = container.querySelector('.noggin-details-body')!;
    expect(body.children[0]).toHaveClass('noggin-note-composer');
    expect(body.querySelector('.noggin-details-main')).not.toBeNull();

    const input = screen.getByRole('textbox', { name: 'Add a note' }) as HTMLTextAreaElement;
    const saveBtn = screen.getByRole('button', { name: 'Save' });
    expect(saveBtn).toBeDisabled();

    fireEvent.change(input, { target: { value: 'Quick note via button' } });
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);
    expect(actions.appendNote).toHaveBeenCalledWith('k9', 'Quick note via button');
    expect(input.value).toBe('');

    fireEvent.change(input, { target: { value: 'Line 1\nLine 2' } });
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true });
    expect(actions.appendNote).toHaveBeenCalledWith('k9', 'Line 1\nLine 2');
    expect(input.value).toBe('');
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
    render(<NogginDetails item={makeItem()} actions={actions} />);
    const bar = within(document.querySelector<HTMLElement>('.noggin-details-row-actions')!);
    const btn = bar.getByRole('button', { name: 'Copy item key' });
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

      // Hierarchy rows use compact inline actions (Copy key + Open details, no inline StateButtons)
      // and support right-click context menus.
      const childEntry = within(tree).getByText('Direct child').closest('li') as HTMLElement;
      expect(within(childEntry).getByRole('button', { name: 'Copy item key' })).toHaveAttribute('title', child);
      expect(within(childEntry).getByRole('button', { name: 'Open details' })).toBeInTheDocument();
      expect(within(childEntry).queryByRole('group', { name: 'Set state' })).toBeNull();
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
});
