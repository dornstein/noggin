// Prerequisites in the shared UI: the context menu's "Add … as
// prerequisite" entry, the state icon's menu, and the close dialog
// that marking done opens while an item has open subitems or open
// prerequisites. Runs against a real in-memory noggin.

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, screen, within, waitFor } from '@testing-library/react';
import { verbs, type Noggin } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { withBy } from './withBy';

import { createNogginActions } from '../actions';
import { buildTreeMenuEntries } from '../buildTreeMenuEntries';
import { resetPinnedMenuGroups } from '../internal/menuPinStore';
import { NogginDetails } from '../NogginDetails';
import { detailsItemAt, projectTree } from '../treeOps';
import type { TreeContextMenuEntry } from '../types';

// 1 A          after [B]
//   1.1 A.1    after [C]
//   1.2 A.2
//     1.2.1 A.2.1
// 2 B
// 3 C
async function fixture() {
  const noggin = await openMemoryNoggin();
  const aKey = (await verbs.add(noggin, { by: 'test', title: 'A' })).targetKey!;
  const a1Key = (await verbs.add(noggin, { by: 'test', title: 'A.1', placement: { kind: 'into', anchor: aKey } })).targetKey!;
  const a2Key = (await verbs.add(noggin, { by: 'test', title: 'A.2', placement: { kind: 'into', anchor: aKey } })).targetKey!;
  await verbs.add(noggin, { by: 'test', title: 'A.2.1', placement: { kind: 'into', anchor: a2Key } });
  const bKey = (await verbs.add(noggin, { by: 'test', title: 'B' })).targetKey!;
  const cKey = (await verbs.add(noggin, { by: 'test', title: 'C' })).targetKey!;
  await noggin.edit({ by: 'test', key: aKey, addPrerequisites: [bKey] });
  await noggin.edit({ by: 'test', key: a1Key, addPrerequisites: [cKey] });
  const keyFor = (path: string) => noggin.tryResolvePath(path)!.key;
  return { noggin, actions: createNogginActions(withBy(noggin)), keyFor };
}

const done = (n: Noggin, key: string) => {
  const e = n.findByKey(key);
  return !!e && 'status' in e && e.status === 'done';
};

describe('context menu — Add … as prerequisite', () => {
  const flatten = (entries: readonly TreeContextMenuEntry[]): TreeContextMenuEntry[] =>
    entries.flatMap((e) => (e.kind === 'submenu' ? [e, ...flatten(e.entries)] : [e]));
  const entryOf = (entries: readonly TreeContextMenuEntry[]) =>
    flatten(entries).find((e) => e.key === 'add-prerequisite') as Extract<TreeContextMenuEntry, { kind: 'item' }> | undefined;

  it('adds the copied item as a prerequisite, and is disabled for itself, an existing one, or a loop', async () => {
    const { noggin, actions, keyFor } = await fixture();
    const [a, b, c] = [keyFor('1'), keyFor('2'), keyFor('3')];
    const menu = (key: string, linkSourceKey: string) =>
      entryOf(buildTreeMenuEntries({ actions, key, onCopyAsLink: () => {}, linkSourceKey }));

    expect(menu(a, c)).toMatchObject({ label: 'Add \u201cC\u201d as prerequisite', disabled: false });
    menu(a, c)!.onClick();
    await vi.waitFor(() => expect(noggin.findByKey(a)).toMatchObject({ after: [b, c] }));

    expect(menu(a, a)!.disabled).toBe(true);  // itself
    expect(menu(a, b)!.disabled).toBe(true);  // already a prerequisite
    expect(menu(b, a)!.disabled).toBe(true);  // A already waits on B
    expect(entryOf(buildTreeMenuEntries({ actions, key: a, onCopyAsLink: () => {} }))).toBeUndefined();
    await noggin.dispose();
  });

  it('shares the copied reference between menus through the actions object', async () => {
    const { noggin, actions, keyFor } = await fixture();
    const openMenu = async () => {
      const headerActions = document.querySelector<HTMLElement>('.noggin-details-row-actions')!;
      fireEvent.keyDown(within(headerActions).getByRole('button', { name: 'Item actions' }), { key: 'Enter' });
      return screen.findByRole('menu');
    };
    const { rerender } = render(
      <NogginDetails item={detailsItemAt(noggin, projectTree(noggin), keyFor('3'))} actions={actions} />);
    const firstMenu = await openMenu();
    fireEvent.click(within(firstMenu).getByRole('menuitem', { name: 'Copy & link' }));
    fireEvent.click(within(firstMenu).getByRole('menuitem', { name: 'Copy reference' }));
    expect(actions.copiedReference.get()).toBe(keyFor('3'));

    rerender(<NogginDetails item={detailsItemAt(noggin, projectTree(noggin), keyFor('1'))} actions={actions} />);
    const menu = await openMenu();
    // Copy & link stayed pinned inline from the click above.
    expect(within(menu).getByRole('menuitem', { name: 'Paste link after' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Add \u201cC\u201d as prerequisite' })).toBeInTheDocument();
    resetPinnedMenuGroups();
    await noggin.dispose();
  });
});

describe('state buttons', () => {
  const stateButtons = () => within(screen.getByRole('group', { name: 'Set state' })).getAllByRole('button');

  it('names the not-started choice Waiting while prerequisites are open', async () => {
    const { noggin, actions, keyFor } = await fixture();
    render(<NogginDetails item={detailsItemAt(noggin, projectTree(noggin), keyFor('1'))} actions={actions} />);
    expect(stateButtons().map((b) => [b.getAttribute('aria-label'), b.getAttribute('aria-pressed')])).toEqual([
      ['Draft', 'false'], ['Waiting', 'true'], ['In progress', 'false'], ['Paused', 'false'], ['Done', 'false'], ['Archived', 'false'],
    ]);
    await noggin.dispose();
  });

  it('moves between any two states, reopening a done item to pause it', async () => {
    const { noggin, actions, keyFor } = await fixture();
    const b = keyFor('2');
    const state = () => {
      const e = noggin.findByKey(b) as { status: string; paused?: boolean };
      return [e.status, !!e.paused];
    };
    render(<NogginDetails item={detailsItemAt(noggin, projectTree(noggin), b)} actions={actions} />);
    const pick = (name: string) =>
      fireEvent.click(within(screen.getByRole('group', { name: 'Set state' })).getByRole('button', { name }));

    pick('Done');
    await waitFor(() => expect(state()).toEqual(['done', false]));
    pick('Paused');
    await waitFor(() => expect(state()).toEqual(['pending', true]));
    pick('In progress');
    await waitFor(() => expect(state()).toEqual(['in_progress', false]));
    pick('Paused');
    await waitFor(() => expect(state()).toEqual(['in_progress', true]));
    pick('Ready');
    await waitFor(() => expect(state()).toEqual(['pending', false]));
    await noggin.dispose();
  });
});

describe('close dialog', () => {
  it('closes listed subitems and prerequisites, marks blocked rows, and can mark done anyway', async () => {
    const { noggin, actions, keyFor } = await fixture();
    const [a, a1, a2, a21, b, c] = ['1', '1.1', '1.2', '1.2.1', '2', '3'].map(keyFor);
    render(<NogginDetails item={detailsItemAt(noggin, projectTree(noggin), a)} actions={actions} />);

    fireEvent.click(within(screen.getByRole('group', { name: 'Set state' })).getByRole('button', { name: 'Done' }));
    const dialog = await screen.findByRole('dialog', { name: 'A' });
    const subitems = within(dialog).getByRole('region', { name: 'Open subitems' });
    const prereqs = within(dialog).getByRole('region', { name: 'Prerequisites' });
    expect(within(subitems).getAllByRole('listitem').map((li) => li.querySelector('.noggin-close-title')?.textContent)).toEqual(['A.1', 'A.2', 'A.2.1']);

    // A.1 waits on C, which isn't listed, so it stays open.
    fireEvent.click(within(subitems).getByRole('button', { name: 'Close all' }));
    await waitFor(() => expect(within(subitems).getByText(/Waiting on \u201cC\u201d/)).toBeInTheDocument());
    expect([done(noggin, a21), done(noggin, a2), done(noggin, a1)]).toEqual([true, true, false]);
    expect(within(subitems).getAllByRole('listitem')).toHaveLength(3);

    fireEvent.click(within(prereqs).getByRole('button', { name: 'Close all' }));
    await waitFor(() => expect(done(noggin, b)).toBe(true));
    expect(done(noggin, c)).toBe(false);

    // Once C closes elsewhere, A.1's failure no longer applies.
    await noggin.edit({ by: 'test', key: c, status: 'done' });
    await waitFor(() => expect(within(subitems).queryByText(/Waiting on/)).toBeNull());

    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark done anyway' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(done(noggin, a)).toBe(true);
    expect(done(noggin, a1)).toBe(false);
    await noggin.dispose();
  });
});
