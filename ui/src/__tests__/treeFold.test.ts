import { describe, it, expect } from 'vitest';
import type { NogginNode } from '../types';
import { buildFlowForest, flowGroupId } from '../internal/flowView';
import {
  computeFoldableIds,
  computeInitialAutoFoldOpenState,
  reconcileAutoFold,
  recordUserToggle,
  type FoldOverride,
} from '../internal/treeFold';

function item(
  id: string,
  opts: {
    status?: NogginNode['status'];
    paused?: boolean;
    archived?: boolean;
    waiting?: boolean;
    children?: NogginNode[];
    linkTo?: string;
  } = {},
): NogginNode {
  return {
    id,
    key: id,
    path: id,
    title: id,
    status: opts.status ?? 'pending',
    ...(opts.paused ? { paused: true } : {}),
    ...(opts.archived ? { archived: true } : {}),
    ...(opts.waiting ? { waiting: true } : {}),
    ...(opts.linkTo ? { linkTo: opts.linkTo } : {}),
    noteCount: 0,
    children: opts.children ?? [],
  };
}

function makeOpenMap(initial: Record<string, boolean> = {}) {
  const map = new Map<string, boolean>(Object.entries(initial));
  const isOpen = (id: string) => map.get(id) ?? true;
  const apply = (res: { toOpen: string[]; toClose: string[] }) => {
    for (const id of res.toClose) map.set(id, false);
    for (const id of res.toOpen) map.set(id, true);
  };
  return { map, isOpen, apply };
}

describe('computeFoldableIds', () => {
  it('folds strict same-state draft, done, and waiting parents, branch-folds paused and archived parents, and never ready or in_progress', () => {
    const tree = [
      item('draft-uniform', { status: 'draft', children: [item('dr1', { status: 'draft' })] }),
      item('done-uniform', { status: 'done', children: [item('d1', { status: 'done' }), item('d2', { status: 'done' })] }),
      item('paused-uniform', { paused: true, children: [item('p1', { paused: true })] }),
      item('archived-uniform', { archived: true, children: [item('a1', { archived: true })] }),
      item('waiting-uniform', { waiting: true, children: [item('w1', { waiting: true })] }),
      item('ready-uniform', { status: 'pending', children: [item('r1', { status: 'pending' })] }),
      item('progress-uniform', { status: 'in_progress', children: [item('ip1', { status: 'in_progress' })] }),
      item('done-leaf', { status: 'done' }),
    ];

    expect([...computeFoldableIds(tree)]).toEqual([
      'draft-uniform',
      'done-uniform',
      'paused-uniform',
      'archived-uniform',
      'waiting-uniform',
    ]);
  });

  it('keeps mixed draft/done subtrees open, soft-gates waiting (folds unless in_progress), branch-folds paused/archived, and folds Flow groups', () => {
    const tree = [
      item('paused-with-mixed', { paused: true, children: [item('p1', { status: 'in_progress' }), item('d1', { status: 'done' })] }),
      item('archived-with-mixed', { archived: true, children: [item('a1', { status: 'pending' })] }),
      item('draft-with-progress', { status: 'draft', children: [item('dp1', { status: 'in_progress' })] }),
      item('waiting-with-ready', { waiting: true, children: [item('r1', { status: 'pending' })] }),
      item('waiting-with-progress', { waiting: true, children: [item('wp1', { status: 'in_progress' })] }),
      item('progress-with-done', { status: 'in_progress', children: [item('d2', { status: 'done' })] }),
      item('outer-done', {
        status: 'done',
        children: [
          item('inner-done', {
            status: 'done',
            children: [item('leaf-done', { status: 'done' })],
          }),
          item('leaf-done-2', { status: 'done' }),
        ],
      }),
    ];

    expect([...computeFoldableIds(tree)]).toEqual([
      'paused-with-mixed',
      'archived-with-mixed',
      'waiting-with-ready',
      'inner-done',
      'outer-done',
    ]);

    // Flow group headers fold for draft, done, paused, waiting, and archived,
    // and never for ready or in_progress.
    const flowNodes = buildFlowForest([
      item('f-draft', { status: 'draft' }),
      item('f-ready', { status: 'pending' }),
      item('f-active', { status: 'in_progress' }),
      item('f-done', { status: 'done' }),
      item('f-paused', { paused: true }),
      item('f-waiting', { waiting: true }),
      item('f-archived', { archived: true }),
    ], new Set());
    expect([...computeFoldableIds(flowNodes)]).toEqual([
      flowGroupId('draft'),
      flowGroupId('done'),
      flowGroupId('paused'),
      flowGroupId('waiting'),
      flowGroupId('archived'),
    ]);
  });
});

describe('auto-fold state machine', () => {
  it('respects user overrides and clears them when user or data agrees with auto again', () => {
    const overrides = new Map<string, FoldOverride>();
    const open = makeOpenMap({ phase0: false, active: true });

    const doneTree = () => [
      item('phase0', { status: 'done', children: [item('p0-1', { status: 'done' })] }),
      item('active', { status: 'in_progress', children: [item('a1', { status: 'pending' })] }),
    ];

    // User expands foldable phase0 → pinned-open; stays open across updates.
    open.map.set('phase0', true);
    recordUserToggle(overrides, 'phase0', true, computeFoldableIds(doneTree()));
    expect(overrides.get('phase0')).toBe('pinned-open');

    let res = reconcileAutoFold({ mode: 'update', nodes: doneTree(), overrides, currentOpen: open.isOpen, selectedId: null });
    expect(res.toClose).toEqual([]);
    expect(overrides.get('phase0')).toBe('pinned-open');

    // User collapses phase0 back → clears to auto; later divergence auto-opens it.
    open.map.set('phase0', false);
    recordUserToggle(overrides, 'phase0', false, computeFoldableIds(doneTree()));
    expect(overrides.has('phase0')).toBe(false);

    const reopenedTree = [
      item('phase0', { status: 'done', children: [item('p0-1', { status: 'pending' })] }),
      item('active', { status: 'in_progress', children: [item('a1', { status: 'pending' })] }),
    ];
    res = reconcileAutoFold({ mode: 'update', nodes: reopenedTree, overrides, currentOpen: open.isOpen, selectedId: null });
    expect(res.toOpen).toEqual(['phase0']);
    open.apply(res);

    // User expands phase0 while foldable, then reopens a child (clears pin), then closes it again → auto-folds.
    open.map.set('phase0', true);
    overrides.set('phase0', 'pinned-open');
    res = reconcileAutoFold({ mode: 'update', nodes: reopenedTree, overrides, currentOpen: open.isOpen, selectedId: null });
    expect(overrides.has('phase0')).toBe(false);
    expect(res.toClose).toEqual([]);

    res = reconcileAutoFold({ mode: 'update', nodes: doneTree(), overrides, currentOpen: open.isOpen, selectedId: null });
    expect(res.toClose).toEqual(['phase0']);
    open.apply(res);

    // User manually collapses active (non-foldable) → pinned-closed; stays closed as children change.
    open.map.set('active', false);
    recordUserToggle(overrides, 'active', false, computeFoldableIds(doneTree()));
    expect(overrides.get('active')).toBe('pinned-closed');

    const activeUpdated = [
      item('phase0', { status: 'done', children: [item('p0-1', { status: 'done' })] }),
      item('active', { status: 'in_progress', children: [item('a1', { status: 'in_progress' })] }),
    ];
    res = reconcileAutoFold({ mode: 'update', nodes: activeUpdated, overrides, currentOpen: open.isOpen, selectedId: null });
    expect(res.toOpen).toEqual([]);
    expect(overrides.get('active')).toBe('pinned-closed');
  });

  it('holds off folding during live updates when a descendant is selected, but folds when the parent itself is selected', () => {
    const overrides = new Map<string, FoldOverride>();
    const open = makeOpenMap({ phase0: true, phase1: true });
    const nodes = [
      item('phase0', { status: 'done', children: [item('p0-1', { status: 'done' })] }),
      item('phase1', { status: 'done', children: [item('p1-1', { status: 'done' })] }),
    ];

    // Child p0-1 is selected → phase0 holds off as pinned-open; phase1 folds.
    let res = reconcileAutoFold({ mode: 'update', nodes, overrides, currentOpen: open.isOpen, selectedId: 'p0-1' });
    expect(res.toClose).toEqual(['phase1']);
    expect(overrides.get('phase0')).toBe('pinned-open');
    open.apply(res);

    // Parent phase2 itself is selected when it finishes → folds immediately.
    const withPhase2 = [
      ...nodes,
      item('phase2', { status: 'done', children: [item('p2-1', { status: 'done' })] }),
    ];
    res = reconcileAutoFold({ mode: 'update', nodes: withPhase2, overrides, currentOpen: open.isOpen, selectedId: 'phase2' });
    expect(res.toClose).toEqual(['phase2']);
    expect(overrides.has('phase2')).toBe(false);
  });

  it('opens nested foldable branches one level on user expand, and both on deep divergence unless an ancestor is pinned-closed', () => {
    const overrides = new Map<string, FoldOverride>();
    const allDone = [
      item('outer', {
        status: 'done',
        children: [
          item('inner', { status: 'done', children: [item('leaf', { status: 'done' })] }),
          item('sibling', { status: 'done' }),
        ],
      }),
    ];
    const init = computeInitialAutoFoldOpenState(allDone, null);
    expect(init.openState).toEqual({ inner: false, outer: false });

    const open = makeOpenMap(init.openState);
    // Deep leaf wakes up → both outer and inner auto-open.
    const woke = [
      item('outer', {
        status: 'done',
        children: [
          item('inner', { status: 'done', children: [item('leaf', { status: 'in_progress' })] }),
          item('sibling', { status: 'done' }),
        ],
      }),
    ];
    const res = reconcileAutoFold({ mode: 'update', nodes: woke, overrides, currentOpen: open.isOpen, selectedId: null });
    expect(res.toOpen.sort()).toEqual(['inner', 'outer']);
  });

  it('enable and fold-now fold foldable rows, preserve pinned-closed rows, and move selection up from collapsed descendants', () => {
    const nodes = [
      item('active', { status: 'in_progress', children: [item('a1', { status: 'pending' })] }),
      item('outer', {
        status: 'done',
        children: [
          item('inner', { status: 'done', children: [item('leaf', { status: 'done' })] }),
        ],
      }),
    ];

    // Turning auto-fold ON while active was already closed preserves active as pinned-closed
    // and collapses outer+inner, moving selection from leaf to outer.
    const overrides = new Map<string, FoldOverride>();
    const open = makeOpenMap({ active: false, outer: true, inner: true });
    const enableRes = reconcileAutoFold({ mode: 'enable', nodes, overrides, currentOpen: open.isOpen, selectedId: 'leaf' });
    expect(enableRes.toClose.sort()).toEqual(['inner', 'outer']);
    expect(enableRes.toOpen).toEqual([]);
    expect(enableRes.reselectId).toBe('outer');
    expect(overrides.get('active')).toBe('pinned-closed');
    open.apply(enableRes);

    // User expands outer and inner (pinned-open), then clicks Fold details now while leaf is selected.
    open.map.set('outer', true);
    open.map.set('inner', true);
    overrides.set('outer', 'pinned-open');
    overrides.set('inner', 'pinned-open');

    const foldNowRes = reconcileAutoFold({ mode: 'fold-now', nodes, overrides, currentOpen: open.isOpen, selectedId: 'leaf' });
    expect(foldNowRes.toClose.sort()).toEqual(['inner', 'outer']);
    expect(foldNowRes.toOpen).toEqual([]);
    expect(foldNowRes.reselectId).toBe('outer');
    expect(overrides.has('outer')).toBe(false);
    expect(overrides.has('inner')).toBe(false);
    expect(overrides.get('active')).toBe('pinned-closed');
  });

  it('keeps initial selection visible on mount when auto-fold starts enabled', () => {
    const nodes = [
      item('phase0', { status: 'done', children: [item('p0-1', { status: 'done' })] }),
      item('phase1', { status: 'done', children: [item('p1-1', { status: 'done' })] }),
    ];
    const init = computeInitialAutoFoldOpenState(nodes, 'p0-1');
    expect(init.openState).toEqual({ phase1: false });
    expect(init.overrides.get('phase0')).toBe('pinned-open');
  });

  it('tracks linked copies independently by row id', () => {
    const nodes = [
      item('home', { status: 'done', children: [item('c1', { status: 'done' })] }),
      item('link>home', { status: 'done', linkTo: 'home', children: [item('link>c1', { status: 'done' })] }),
    ];
    const foldable = computeFoldableIds(nodes);
    expect([...foldable]).toEqual(['home', 'link>home']);

    const overrides = new Map<string, FoldOverride>();
    recordUserToggle(overrides, 'link>home', true, foldable);
    expect(overrides.get('link>home')).toBe('pinned-open');
    expect(overrides.has('home')).toBe(false);
  });
});
