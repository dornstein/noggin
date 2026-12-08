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

import { NogginDetails, NogginDetailsDialog } from '../NogginDetails';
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

  it('header buttons run the menu actions; Copy reference copies the item a link shows', () => {
    const actions = mockActions();
    render(<NogginDetails item={makeItem({ key: 'L', linkTo: { key: 'a', path: '1' } })} actions={actions} />);
    const bar = within(document.querySelector<HTMLElement>('.noggin-details-row-actions')!);
    fireEvent.click(bar.getByRole('button', { name: 'Copy reference' }));
    expect(actions.copiedReference.get()).toBe('a');
    expect(bar.getByRole('button', { name: 'Reference copied' })).toBeInTheDocument();
    fireEvent.click(bar.getByRole('button', { name: 'Remove link' }));
    expect(actions.delete).toHaveBeenCalledWith('L', false);
  });

  it('shows Remove link only for a link', () => {
    render(<NogginDetails item={makeItem()} actions={mockActions()} />);
    const bar = within(document.querySelector<HTMLElement>('.noggin-details-row-actions')!);
    expect(bar.queryByRole('button', { name: 'Remove link' })).toBeNull();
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
    const column = container.querySelector('.noggin-details-column')!;
    expect(column.children[0]).toHaveClass('noggin-note-composer');
    expect(column.children[1]).toHaveClass('noggin-details-main');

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
    const btn = bar.getByRole('button', { name: 'Copy reference' });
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
});
