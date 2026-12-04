// Prerequisites in the shared UI: the context menu's "Add … as
// prerequisite" entry and the close dialog that marking done opens
// while an item has open subitems or open prerequisites. Runs against
// a real in-memory noggin.

import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, screen, within, waitFor } from '@testing-library/react';
import { verbs, type Noggin } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';

import { createNogginActions } from '../actions';
import { buildTreeMenuEntries } from '../buildTreeMenuEntries';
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
  await verbs.add(noggin, { title: 'A' });
  await verbs.add(noggin, { title: 'A.1', placement: { kind: 'into', anchor: '1' } });
  await verbs.add(noggin, { title: 'A.2', placement: { kind: 'into', anchor: '1' } });
  await verbs.add(noggin, { title: 'A.2.1', placement: { kind: 'into', anchor: '1.2' } });
  await verbs.add(noggin, { title: 'B' });
  await verbs.add(noggin, { title: 'C' });
  await noggin.edit({ path: '1', addPrerequisites: ['2'] });
  await noggin.edit({ path: '1.1', addPrerequisites: ['3'] });
  const keyFor = (path: string) => noggin.tryResolvePath(path)!.key;
  return { noggin, actions: createNogginActions(noggin), keyFor };
}

const done = (n: Noggin, key: string) => (n.findByKey(key) as { done: boolean }).done;

describe('context menu — Add … as prerequisite', () => {
  const entryOf = (entries: readonly TreeContextMenuEntry[]) =>
    entries.find((e) => e.key === 'add-prerequisite') as Extract<TreeContextMenuEntry, { kind: 'item' }> | undefined;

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
      fireEvent.keyDown(screen.getByRole('button', { name: 'Item actions' }), { key: 'Enter' });
      return screen.findByRole('menu');
    };
    const { rerender } = render(
      <NogginDetails item={detailsItemAt(noggin, projectTree(noggin), '3')} actions={actions} />);
    fireEvent.click(within(await openMenu()).getByRole('menuitem', { name: 'Copy reference' }));
    expect(actions.copiedReference.get()).toBe(keyFor('3'));

    rerender(<NogginDetails item={detailsItemAt(noggin, projectTree(noggin), '1')} actions={actions} />);
    const menu = await openMenu();
    expect(within(menu).getByRole('menuitem', { name: 'Paste link after' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Add \u201cC\u201d as prerequisite' })).toBeInTheDocument();
    await noggin.dispose();
  });
});

describe('close dialog', () => {
  it('closes listed subitems and prerequisites, marks blocked rows, and can mark done anyway', async () => {
    const { noggin, actions, keyFor } = await fixture();
    const [a, a1, a2, a21, b, c] = ['1', '1.1', '1.2', '1.2.1', '2', '3'].map(keyFor);
    render(<NogginDetails item={detailsItemAt(noggin, projectTree(noggin), '1')} actions={actions} />);

    fireEvent.click(screen.getByRole('button', { name: 'Mark done (waiting on prerequisites)' }));
    const dialog = await screen.findByRole('dialog', { name: 'A' });
    const subitems = within(dialog).getByRole('region', { name: 'Open subitems' });
    const prereqs = within(dialog).getByRole('region', { name: 'Prerequisites' });
    expect(within(subitems).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['A.1', 'A.2', 'A.2.1']);

    // A.1 waits on C, which isn't listed, so it stays open.
    fireEvent.click(within(subitems).getByRole('button', { name: 'Close all' }));
    await waitFor(() => expect(within(subitems).getByText(/Waiting on \u201cC\u201d/)).toBeInTheDocument());
    expect([done(noggin, a21), done(noggin, a2), done(noggin, a1)]).toEqual([true, true, false]);
    expect(within(subitems).getAllByRole('listitem')).toHaveLength(3);

    fireEvent.click(within(prereqs).getByRole('button', { name: 'Close all' }));
    await waitFor(() => expect(done(noggin, b)).toBe(true));
    expect(done(noggin, c)).toBe(false);

    // Once C closes elsewhere, A.1's failure no longer applies.
    await noggin.edit({ path: '3', done: true });
    await waitFor(() => expect(within(subitems).queryByText(/Waiting on/)).toBeNull());

    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark done anyway' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(done(noggin, a)).toBe(true);
    expect(done(noggin, a1)).toBe(false);
    await noggin.dispose();
  });
});
