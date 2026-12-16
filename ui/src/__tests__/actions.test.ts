// Integration tests for createNogginActions — the verb-dispatch
// surface that UI components consume. Each test runs a single named
// action against a real in-memory noggin and asserts the resulting
// document state + result envelope (`newKey` / `movedKey` /
// `fallbackFocusKey`).
//
// The factory under test is imported directly from the real source
// (`../actions`); no mocks. Drift is therefore impossible.

import { describe, it, expect, vi } from 'vitest';
import { createNogginActions } from '../actions';
import type { NogginActions } from '../actions';
import type { NogginNode, TreeContextMenuEntry } from '../types';
import { projectTree } from '../treeOps';
import { buildTreeMenuEntries } from '../buildTreeMenuEntries';
import { buildItemCommands } from '../internal/itemCommands';
import { stateOf } from '../internal/StateGlyph';
import { verbs, type Noggin } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { withBy } from './withBy';

function lines(noggin: Noggin): string[] {
  const tree = projectTree(noggin);
  const out: string[] = [];
  function walk(list: NogginNode[]) {
    for (const n of list) {
      out.push(`${n.path} ${n.title || '(untitled)'}${n.status === 'done' ? ' \u2713' : ''}`);
      walk(n.children);
    }
  }
  walk(tree);
  return out;
}

function flattenMenuItems(entries: readonly TreeContextMenuEntry[]): Extract<TreeContextMenuEntry, { kind: 'item' }>[] {
  const out: Extract<TreeContextMenuEntry, { kind: 'item' }>[] = [];
  for (const e of entries) {
    if (e.kind === 'item') out.push(e);
    else if (e.kind === 'submenu') out.push(...flattenMenuItems(e.entries));
  }
  return out;
}

/**
 * Build a fixture noggin with the canonical 3-deep shape used across
 * the suite:
 *   1 A
 *     1.1 A.1
 *     1.2 A.2
 *     1.3 A.3
 *   2 B
 *   3 C
 *
 * Returns the noggin plus a bound actions surface and a helper to
 * resolve paths to keys against the current state.
 */
async function fixture(): Promise<{ noggin: Noggin; actions: NogginActions; keyFor: (path: string) => string }> {
  const noggin = await openMemoryNoggin();
  const aKey = (await verbs.add(noggin, { by: 'test', title: 'A' })).targetKey!;
  await verbs.add(noggin, { by: 'test', title: 'A.1', placement: { kind: 'into', anchor: aKey } });
  await verbs.add(noggin, { by: 'test', title: 'A.2', placement: { kind: 'into', anchor: aKey } });
  await verbs.add(noggin, { by: 'test', title: 'A.3', placement: { kind: 'into', anchor: aKey } });
  await verbs.add(noggin, { by: 'test', title: 'B' });
  await verbs.add(noggin, { by: 'test', title: 'C' });
  const actions = createNogginActions(withBy(noggin));
  const keyFor = (path: string): string => {
    const item = noggin.tryResolvePath(path);
    if (!item) throw new Error(`fixture: no item at ${path}`);
    return item.key;
  };
  return { noggin, actions, keyFor };
}

describe('createNogginActions — adds', () => {
  it('addSiblingAfter inserts after the focused row', async () => {
    const f = await fixture();
    const r = await f.actions.addSiblingAfter(f.keyFor('1.2'));
    expect(r.newKey).toBeTruthy();
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.1', '1.2 A.2', '1.3 (untitled)', '1.4 A.3',
      '2 B', '3 C',
    ]);
    await f.noggin.dispose();
  });

  it('addSiblingBefore inserts before the focused row', async () => {
    const f = await fixture();
    await f.actions.addSiblingBefore(f.keyFor('1.2'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.1', '1.2 (untitled)', '1.3 A.2', '1.4 A.3',
      '2 B', '3 C',
    ]);
    await f.noggin.dispose();
  });

  it('addChild puts new item under the focused row', async () => {
    const f = await fixture();
    await f.actions.addChild(f.keyFor('1.2'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.1',
      '1.2 A.2', '1.2.1 (untitled)',
      '1.3 A.3',
      '2 B', '3 C',
    ]);
    await f.noggin.dispose();
  });

  it('addFirstSibling/addLastSibling target sibling-group endpoints', async () => {
    const f = await fixture();
    await f.actions.addFirstSibling(f.keyFor('1.2'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 (untitled)', '1.2 A.1', '1.3 A.2', '1.4 A.3',
      '2 B', '3 C',
    ]);
    await f.actions.addLastSibling(f.keyFor('1.2'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 (untitled)', '1.2 A.1', '1.3 A.2', '1.4 A.3', '1.5 (untitled)',
      '2 B', '3 C',
    ]);
    await f.noggin.dispose();
  });
});

describe('createNogginActions — moves', () => {
  it('moveUp / moveDown swap with adjacent sibling', async () => {
    const f = await fixture();
    await f.actions.moveUp(f.keyFor('1.2'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.2', '1.2 A.1', '1.3 A.3',
      '2 B', '3 C',
    ]);
    await f.actions.moveDown(f.keyFor('1.1'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.1', '1.2 A.2', '1.3 A.3',
      '2 B', '3 C',
    ]);
    await f.noggin.dispose();
  });

  it('moveUp at first sibling is a silent no-op', async () => {
    const f = await fixture();
    const before = lines(f.noggin);
    const r = await f.actions.moveUp(f.keyFor('1.1'));
    expect(r.movedKey).toBeNull();
    expect(lines(f.noggin)).toEqual(before);
    await f.noggin.dispose();
  });

  it('moveDown at last sibling is a silent no-op', async () => {
    const f = await fixture();
    const before = lines(f.noggin);
    const r = await f.actions.moveDown(f.keyFor('1.3'));
    expect(r.movedKey).toBeNull();
    expect(lines(f.noggin)).toEqual(before);
    await f.noggin.dispose();
  });

  it('demote nests under previous sibling', async () => {
    const f = await fixture();
    await f.actions.demote(f.keyFor('1.2'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.1', '1.1.1 A.2',
      '1.2 A.3',
      '2 B', '3 C',
    ]);
    await f.noggin.dispose();
  });

  it('demote at first sibling is a no-op (no previous to nest under)', async () => {
    const f = await fixture();
    const before = lines(f.noggin);
    const r = await f.actions.demote(f.keyFor('1.1'));
    expect(r.movedKey).toBeNull();
    expect(lines(f.noggin)).toEqual(before);
    await f.noggin.dispose();
  });

  it('promote lifts to next-sibling-of-parent', async () => {
    const f = await fixture();
    await f.actions.demote(f.keyFor('1.2'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.1', '1.1.1 A.2',
      '1.2 A.3',
      '2 B', '3 C',
    ]);
    await f.actions.promote(f.keyFor('1.1.1'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.1', '1.2 A.2',
      '1.3 A.3',
      '2 B', '3 C',
    ]);
    await f.noggin.dispose();
  });

  it('promote on a root is a no-op', async () => {
    const f = await fixture();
    const before = lines(f.noggin);
    const r = await f.actions.promote(f.keyFor('1'));
    expect(r.movedKey).toBeNull();
    expect(lines(f.noggin)).toEqual(before);
    await f.noggin.dispose();
  });

  it('moveToFirst / moveToLast jump to sibling-group endpoints', async () => {
    const f = await fixture();
    await f.actions.moveToFirst(f.keyFor('1.3'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.3', '1.2 A.1', '1.3 A.2',
      '2 B', '3 C',
    ]);
    await f.actions.moveToLast(f.keyFor('1.1'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.1', '1.2 A.2', '1.3 A.3',
      '2 B', '3 C',
    ]);
    await f.noggin.dispose();
  });
});

describe('createNogginActions — links', () => {
  it('link shows the same item a second time, children included', async () => {
    const f = await fixture();
    const target = f.keyFor('1');
    const r = await f.actions.link(target, { kind: 'after', anchor: f.keyFor('3') });
    expect(r.linkKey).toBeTruthy();
    await f.noggin.edit({ by: 'test', key: target, title: 'A renamed' });
    expect(lines(f.noggin)).toEqual([
      '1 A renamed',
      '1.1 A.1', '1.2 A.2', '1.3 A.3',
      '2 B', '3 C',
      '4 A renamed',
      '4.1 A.1', '4.2 A.2', '4.3 A.3',
    ]);
    const linkNode = projectTree(f.noggin).find((n) => n.key === r.linkKey);
    expect(linkNode?.linkTo).toBe(target);
    expect(linkNode?.children.map((c) => c.key)).toEqual(
      projectTree(f.noggin)[0]!.children.map((c) => c.key),
    );
    await f.noggin.dispose();
  });
});

describe('createNogginActions — edits', () => {
  it('toggleDone closes an open item, reopens a closed one', async () => {
    const f = await fixture();
    const key = f.keyFor('1.2');
    await f.actions.toggleDone(key, false);
    let item = projectTree(f.noggin).find((r) => r.path === '1')!.children.find((c) => c.path === '1.2');
    expect(item?.status).toBe('done');
    await f.actions.toggleDone(key, true);
    item = projectTree(f.noggin).find((r) => r.path === '1')!.children.find((c) => c.path === '1.2');
    expect(item?.status).toBe('pending');
    await f.noggin.dispose();
  });

  it('setStatus starts and un-starts an item; setPaused pauses and resumes it', async () => {
    const f = await fixture();
    const key = f.keyFor('1.2');
    await f.actions.setStatus(key, 'in_progress');
    expect(f.noggin.findByKey(key)).toMatchObject({ status: 'in_progress' });
    await f.actions.setPaused(key, true);
    expect(f.noggin.findByKey(key)).toMatchObject({ status: 'in_progress', paused: true });
    await f.actions.setPaused(key, false);
    expect(f.noggin.findByKey(key)).not.toHaveProperty('paused');
    await f.actions.setStatus(key, 'pending');
    expect(f.noggin.findByKey(key)).toMatchObject({ status: 'pending' });
    await f.noggin.dispose();
  });

  it('the context menu offers Start / Mark not started and Pause / Resume by state', async () => {
    const f = await fixture();
    const key = f.keyFor('2');
    const labels = () => flattenMenuItems(buildTreeMenuEntries({ actions: f.actions, key, onCopyAsLink: () => {} }))
      .filter((e) => ['start', 'unstart', 'pause', 'resume'].includes(e.key))
      .map((e) => e.label);
    expect(labels()).toEqual(['Start', 'Pause']);
    await f.actions.setStatus(key, 'in_progress');
    expect(labels()).toEqual(['Mark not started', 'Pause']);
    await f.actions.setPaused(key, true);
    expect(labels()).toEqual(['Resume']);
    await f.actions.markDone(key);
    expect(labels()).toEqual([]);
    await f.noggin.dispose();
  });

  it('shows the first state that applies: done, paused, in progress, waiting, ready', () => {
    expect(stateOf({ status: 'done', paused: true, waiting: true })).toBe('done');
    expect(stateOf({ status: 'in_progress', paused: true, waiting: true })).toBe('paused');
    expect(stateOf({ status: 'in_progress', waiting: true })).toBe('in_progress');
    expect(stateOf({ status: 'pending', waiting: true })).toBe('waiting');
    expect(stateOf({ status: 'pending' })).toBe('ready');
  });

  it('delete removes the focused row (and renumbers)', async () => {
    const f = await fixture();
    await f.actions.delete(f.keyFor('1.2'), false);
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.1', '1.2 A.3',
      '2 B', '3 C',
    ]);
    await f.noggin.dispose();
  });

  it('delete on a subtree drops the whole subtree (recursive)', async () => {
    const f = await fixture();
    await f.actions.addChild(f.keyFor('1.2'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.1',
      '1.2 A.2', '1.2.1 (untitled)',
      '1.3 A.3',
      '2 B', '3 C',
    ]);
    await f.actions.delete(f.keyFor('1.2'), true);
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.1', '1.2 A.3',
      '2 B', '3 C',
    ]);
    await f.noggin.dispose();
  });

  it('delete returns a fallback focus key (next sibling preferred)', async () => {
    const f = await fixture();
    const expected = f.keyFor('1.3');  // sibling after 1.2
    const r = await f.actions.delete(f.keyFor('1.2'), false);
    expect(r.fallbackFocusKey).toBe(expected);
    await f.noggin.dispose();
  });

  it('delete on the last sibling falls back to the previous sibling', async () => {
    const f = await fixture();
    const expected = f.keyFor('1.2');  // sibling before 1.3
    const r = await f.actions.delete(f.keyFor('1.3'), false);
    expect(r.fallbackFocusKey).toBe(expected);
    await f.noggin.dispose();
  });
});

describe('createNogginActions — prerequisites', () => {
  it('addPrerequisite / removePrerequisite edit the item\'s prerequisite list', async () => {
    const f = await fixture();
    const [a, b, c] = [f.keyFor('1'), f.keyFor('2'), f.keyFor('3')];
    await f.actions.addPrerequisite(a, b);
    await f.actions.addPrerequisite(a, c);
    expect(f.noggin.findByKey(a)).toMatchObject({ after: [b, c] });
    await f.actions.removePrerequisite(a, b);
    expect(f.noggin.findByKey(a)).toMatchObject({ after: [c] });
    await f.noggin.dispose();
  });

  it('markDone refuses an item with an open prerequisite unless forced', async () => {
    const f = await fixture();
    const [b, c] = [f.keyFor('2'), f.keyFor('3')];
    await f.actions.addPrerequisite(b, c);
    await expect(f.actions.markDone(b)).rejects.toMatchObject({ code: 'open-prerequisites' });
    expect(f.noggin.findByKey(b)).toMatchObject({ status: 'pending' });
    await f.actions.markDone(b, { force: true });
    expect(f.noggin.findByKey(b)).toMatchObject({ status: 'done' });
    expect(f.noggin.findByKey(c)).toMatchObject({ status: 'pending' });
    await f.noggin.dispose();
  });
});

describe('createNogginActions — focus targets', () => {
  // Each gesture returns a `newKey` (for adds) or `movedKey` (for
  // moves) so the host knows which row should hold keyboard focus
  // after the operation. These tests pin that contract.

  function findInTree(nodes: NogginNode[], pred: (n: NogginNode) => boolean): NogginNode | null {
    for (const x of nodes) {
      if (pred(x)) return x;
      const f = findInTree(x.children, pred);
      if (f) return f;
    }
    return null;
  }

  it('all add methods return a newKey that resolves to a tree node', async () => {
    const adds = ['addSiblingAfter', 'addSiblingBefore', 'addChild', 'addFirstSibling', 'addLastSibling'] as const;
    for (const m of adds) {
      const f = await fixture();
      const r = await f.actions[m](f.keyFor('1.2'));
      expect(r.newKey, `${m}: expected a newKey`).toBeTruthy();
      const found = findInTree(projectTree(f.noggin), (x) => x.key === r.newKey);
      expect(found, `${m}: newKey ${r.newKey} not present in projected tree`).not.toBeNull();
      await f.noggin.dispose();
    }
  });

  it('all move methods return a movedKey matching the original item', async () => {
    const moves = ['moveUp', 'moveDown', 'demote', 'moveToFirst', 'moveToLast'] as const;
    for (const m of moves) {
      const f = await fixture();
      const original = f.keyFor('1.2');
      const r = await f.actions[m](original);
      if (r.movedKey) {
        expect(r.movedKey, `${m}: movedKey should be the original item's key`).toBe(original);
      }
      await f.noggin.dispose();
    }
  });

  it('promote returns movedKey for the lifted item', async () => {
    const f = await fixture();
    await f.actions.demote(f.keyFor('1.2'));
    const grandchild = f.keyFor('1.1.1');
    const r = await f.actions.promote(grandchild);
    expect(r.movedKey).toBe(grandchild);
    await f.noggin.dispose();
  });
});

describe('createNogginActions — chained authoring', () => {
  it('repeated addSiblingAfter on the just-added row appends a sequence', async () => {
    const noggin = await openMemoryNoggin();
    await verbs.add(noggin, { by: 'test', title: 'Parent' });
    const actions = createNogginActions(withBy(noggin));
    const rootKey = noggin.tryResolvePath('1')!.key;
    let r = await actions.addSiblingAfter(rootKey);
    await verbs.edit(noggin, { by: 'test', key: r.newKey!, title: 'B' });
    r = await actions.addSiblingAfter(r.newKey!);
    await verbs.edit(noggin, { by: 'test', key: r.newKey!, title: 'C' });
    r = await actions.addSiblingAfter(r.newKey!);
    await verbs.edit(noggin, { by: 'test', key: r.newKey!, title: 'D' });
    expect(lines(noggin)).toEqual(['1 Parent', '2 B', '3 C', '4 D']);
    await noggin.dispose();
  });

  it('Tab Tab indents twice to grandchild depth', async () => {
    const f = await fixture();
    await f.actions.demote(f.keyFor('1.3'));
    expect(lines(f.noggin)).toEqual([
      '1 A',
      '1.1 A.1', '1.2 A.2', '1.2.1 A.3',
      '2 B', '3 C',
    ]);
    await f.noggin.dispose();
  });
});

describe('buildItemCommands — strict subset & read-only gating', () => {
  it('every inline command exists in menuEntries with matching label and icon', async () => {
    const f = await fixture();
    try {
      const key = f.keyFor('1.2');
      const cmds = buildItemCommands({
        actions: f.actions,
        key,
        onOpenDetails: () => {},
        onRevealInNatural: () => {},
        onRequestRename: () => {},
        onCopyAsLink: () => {},
        contextCommands: [{
          key: 'toggle-scope',
          label: 'Filter to this item',
          icon: 'filter',
          onClick: () => {},
        }],
      });
      const menuByKey = new Map(
        flattenMenuItems(cmds.menuEntries).map((e) => [e.key, e]),
      );
      expect(cmds.inlineCommands.map((c) => c.key)).toEqual([
        'toggle-scope',
        'reveal-natural',
        'open-details',
        'copy-key',
      ]);
      for (const inline of cmds.inlineCommands) {
        const menuItem = menuByKey.get(inline.key);
        expect(menuItem, `missing menu item for inline command ${inline.key}`).toBeDefined();
        expect(menuItem!.label).toBe(inline.label);
        expect(menuItem!.icon).toBe(inline.icon);
      }
      expect(cmds.showStateButtons).toBe(true);
    } finally {
      await f.noggin.dispose();
    }
  });

  it('hides mutating inline controls and disables mutating menu items when read-only', async () => {
    const f = await fixture();
    try {
      const key = f.keyFor('1.2');
      const roActions: NogginActions = { ...f.actions, readOnly: true };
      const cmds = buildItemCommands({
        actions: roActions,
        key,
        onOpenDetails: () => {},
        onRevealInNatural: () => {},
        onRequestRename: () => {},
        onCopyAsLink: () => {},
        contextCommands: [{
          key: 'remove-relation',
          label: 'Remove prerequisite',
          icon: 'close',
          mutates: true,
          onClick: () => {},
        }],
      });

      expect(cmds.showStateButtons).toBe(false);
      expect(cmds.inlineCommands.map((c) => c.key)).toEqual([
        'reveal-natural',
        'open-details',
        'copy-key',
      ]);

      const menuByKey = new Map(
        flattenMenuItems(cmds.menuEntries).map((e) => [e.key, e]),
      );
      expect(menuByKey.get('reveal-natural')?.disabled).toBeFalsy();
      expect(menuByKey.get('open-details')?.disabled).toBeFalsy();
      expect(menuByKey.get('copy-key')?.disabled).toBeFalsy();
      expect(menuByKey.get('remove-relation')?.disabled).toBe(true);
      expect(menuByKey.get('add-after')?.disabled).toBe(true);
      expect(menuByKey.get('move-up')?.disabled).toBe(true);
      expect(menuByKey.get('rename')?.disabled).toBe(true);
      expect(menuByKey.get('toggle-done')?.disabled).toBe(true);
      expect(menuByKey.get('delete')?.disabled).toBe(true);
    } finally {
      await f.noggin.dispose();
    }
  });

  it('adds item-scoped Run skill submenu to menuEntries + skillMenu descriptor and follows links', async () => {
    const f = await fixture();
    try {
      const targetKey = f.keyFor('1.2');
      const linkResult = await f.actions.link(targetKey, { kind: 'after', anchor: f.keyFor('3') });
      const linkKey = linkResult.linkKey!;
      const skills = [
        { name: 'noggin-only', description: 'Whole noggin only', scope: 'noggin' as const, layer: 'noggin' as const },
        { name: 'progress-report', description: 'Summarize branch', scope: 'both' as const, layer: 'builtin' as const },
        { name: 'decompose', description: 'Break down task', scope: 'item' as const, layer: 'builtin' as const },
      ];
      const onRunSkill = vi.fn();
      const cmds = buildItemCommands({
        actions: f.actions,
        key: linkKey,
        itemSkills: skills,
        onRunSkill,
      });

      const submenu = cmds.menuEntries.find(
        (e): e is Extract<typeof e, { kind: 'submenu' }> => e.kind === 'submenu' && e.key === 'run-skill',
      );
      expect(submenu).toBeDefined();
      expect(submenu!.label).toBe('Run skill');
      expect(submenu!.icon).toBe('sparkle');
      const skillItems = submenu!.entries.filter(
        (e): e is Extract<typeof e, { kind: 'skill-split' }> => e.kind === 'skill-split',
      );
      expect(skillItems.map((e) => e.skill.name)).toEqual(['progress-report', 'decompose']);
      expect(cmds.skillMenu?.skills.map((s) => s.name)).toEqual(['progress-report', 'decompose']);
      expect(cmds.skillMenu?.target).toEqual({ key: targetKey, path: '4', title: 'A.2' });
      expect(cmds.inlineCommands.some((c) => c.key.startsWith('skill:'))).toBe(false);

      skillItems[1]!.onRun('workflow');
      expect(onRunSkill).toHaveBeenCalledWith(skills[2], {
        key: targetKey,
        path: '4',
        title: 'A.2',
      }, 'workflow');

      // Without onRunSkill or on deleted items, no skill submenu or skillMenu appears.
      const withoutHandler = buildItemCommands({ actions: f.actions, key: targetKey, itemSkills: skills });
      expect(withoutHandler.menuEntries.some((e) => e.kind === 'submenu' && e.key === 'run-skill')).toBe(false);
      expect(withoutHandler.skillMenu).toBeUndefined();
      const deleted = buildItemCommands({ actions: f.actions, key: targetKey, isDeleted: true, itemSkills: skills, onRunSkill });
      expect(deleted.menuEntries.some((e) => e.kind === 'submenu' && e.key === 'run-skill')).toBe(false);
      expect(deleted.skillMenu).toBeUndefined();
    } finally {
      await f.noggin.dispose();
    }
  });
});
