import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DropdownActionsMenu } from '../internal/TreeContextMenuView';
import { isMenuGroupPinned, resetPinnedMenuGroups } from '../internal/menuPinStore';
import type { TreeContextMenuEntry } from '../types';

const origInnerWidth = window.innerWidth;

function setViewportWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
}

beforeEach(() => {
  resetPinnedMenuGroups();
  setViewportWidth(1024);
});

afterEach(() => {
  resetPinnedMenuGroups();
  setViewportWidth(origInnerWidth);
});

function sampleEntries(onPick = vi.fn()): TreeContextMenuEntry[] {
  return [
    { kind: 'item', key: 'top', label: 'Top action', icon: 'note', onClick: () => onPick('top') },
    {
      kind: 'submenu',
      key: 'group-add',
      pinId: 'test:add',
      label: 'Add',
      icon: 'add',
      entries: [
        { kind: 'item', key: 'add-after', label: 'Sibling after', shortcut: 'Enter', onClick: () => onPick('add-after') },
        { kind: 'item', key: 'add-child', label: 'Child', shortcut: 'Ctrl+Enter', onClick: () => onPick('add-child') },
      ],
    },
    {
      kind: 'submenu',
      key: 'group-disabled',
      pinId: 'test:disabled',
      label: 'Move',
      icon: 'arrow-swap',
      entries: [
        { kind: 'item', key: 'mv-up', label: 'Up', disabled: true, onClick: () => onPick('mv-up') },
        { kind: 'item', key: 'mv-down', label: 'Down', disabled: true, onClick: () => onPick('mv-down') },
      ],
    },
  ];
}

describe('FoldableSubmenu (flyout + pin inline)', () => {
  it('pins a submenu inline via the pin button, remembers it across opens, and unpins back to flyout', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(
      <DropdownActionsMenu
        buildEntries={() => sampleEntries(onPick)}
        trigger={<button type="button">Open menu</button>}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    const menu = await screen.findByRole('menu');

    // Collapsed by default in wide mode: child items are not inline yet.
    expect(within(menu).queryByRole('menuitem', { name: /Sibling after/ })).toBeNull();
    expect(isMenuGroupPinned('test:add')).toBe(false);

    // Click the outline pin button beside the chevron to pin inline.
    fireEvent.click(within(menu).getByRole('button', { name: 'Pin Add inline' }));
    expect(isMenuGroupPinned('test:add')).toBe(true);
    expect(within(menu).getByRole('menuitem', { name: /Sibling after/ })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Child/ })).toBeInTheDocument();
    expect(within(menu).getByRole('button', { name: 'Unpin Add to flyout' })).toBeInTheDocument();

    // Close and reopen: Add remains pinned inline.
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    const reopened = await screen.findByRole('menu');
    expect(within(reopened).getByRole('menuitem', { name: /Sibling after/ })).toBeInTheDocument();

    // Clicking the filled pin unpins it and opens the flyout in place.
    fireEvent.click(within(reopened).getByRole('button', { name: 'Unpin Add to flyout' }));
    expect(isMenuGroupPinned('test:add')).toBe(false);
    // Child items now live in the portaled flyout SubContent, not inside the root menu's inline group.
    expect(reopened.querySelector('.ctx-group-inline')).toBeNull();
    expect(await screen.findByRole('menuitem', { name: /Sibling after/ })).toBeInTheDocument();
  });

  it('collapses a group whose children are all disabled into a single disabled row without a pin button', async () => {
    const user = userEvent.setup();
    render(
      <DropdownActionsMenu
        buildEntries={() => sampleEntries()}
        trigger={<button type="button">Open menu</button>}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    const menu = await screen.findByRole('menu');
    const moveRow = within(menu).getByRole('menuitem', { name: 'Move' });
    expect(moveRow).toHaveAttribute('data-disabled');
    expect(within(menu).queryByRole('button', { name: /Move/ })).toBeNull();
  });

  it('auto-folds inline in ultra-narrow viewports without showing pin buttons or mutating saved pins', async () => {
    const user = userEvent.setup();
    setViewportWidth(300);
    render(
      <DropdownActionsMenu
        buildEntries={() => sampleEntries()}
        trigger={<button type="button">Open menu</button>}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Open menu' }));
    const menu = await screen.findByRole('menu');

    expect(within(menu).queryByRole('button', { name: /Pin Add/ })).toBeNull();
    await user.click(within(menu).getByRole('menuitem', { name: 'Add' }));
    expect(within(menu).getByRole('menuitem', { name: /Sibling after/ })).toBeInTheDocument();
    expect(isMenuGroupPinned('test:add')).toBe(false);
  });
});
