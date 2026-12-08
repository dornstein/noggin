// Automatic detail folding for the Natural tree view.
//
// A parent row is *foldable* when it has visible children, its visible
// state is `done`, `paused`, or `waiting`, and every visible descendant
// has that exact same visible state.
//
// Each parent row has an optional in-memory override:
//   - `pinned-open`   (user expanded a foldable branch, or we held off
//                      because a descendant was selected when it became
//                      foldable)
//   - `pinned-closed` (user collapsed a non-foldable branch)
// Otherwise automation owns the row: foldable → closed, non-foldable → open.
// Whenever a user toggle or data change brings the row back into agreement
// with what automation wants, the override clears.

import type { NogginNode } from '../types';
import { stateOf, type ItemState } from './StateGlyph';

/** Visible states eligible for strict same-state auto-folding. */
export const FOLDABLE_STATES: ReadonlySet<ItemState> = new Set(['done', 'paused', 'waiting', 'archived']);

/** Manual user override for a row's open/closed state when it disagrees with auto-fold. */
export type FoldOverride = 'pinned-open' | 'pinned-closed';

/**
 * Return the row IDs of every parent in `nodes` that is eligible to fold:
 * it has children, its visible state is in {@link FOLDABLE_STATES}, and
 * every descendant has that exact same visible state.
 */
export function computeFoldableIds(nodes: readonly NogginNode[]): Set<string> {
  const foldable = new Set<string>();
  function visit(node: NogginNode): ItemState | null {
    const own = stateOf(node);
    if (node.children.length === 0) return own;
    let uniform = true;
    for (const child of node.children) {
      if (visit(child) !== own) uniform = false;
    }
    if (!uniform) return null;
    if (FOLDABLE_STATES.has(own)) foldable.add(node.id);
    return own;
  }
  for (const root of nodes) visit(root);
  return foldable;
}

/** Collect row IDs of every node with at least one visible child. */
export function collectParentIds(nodes: readonly NogginNode[]): Set<string> {
  const parents = new Set<string>();
  function visit(list: readonly NogginNode[]): void {
    for (const node of list) {
      if (node.children.length > 0) {
        parents.add(node.id);
        visit(node.children);
      }
    }
  }
  visit(nodes);
  return parents;
}

/**
 * Ordered chain of strict ancestor row IDs from root down to `targetId`
 * (excluding `targetId` itself), or empty if `targetId` isn't present.
 */
export function ancestorChainOfRowId(nodes: readonly NogginNode[], targetId: string): string[] {
  const chain: string[] = [];
  function find(list: readonly NogginNode[]): boolean {
    for (const node of list) {
      if (node.id === targetId) return true;
      if (node.children.length > 0) {
        chain.push(node.id);
        if (find(node.children)) return true;
        chain.pop();
      }
    }
    return false;
  }
  return find(nodes) ? chain : [];
}

/** Set of strict ancestor row IDs of `targetId` (excluding `targetId`). */
export function ancestorsOfRowId(nodes: readonly NogginNode[], targetId: string): Set<string> {
  return new Set(ancestorChainOfRowId(nodes, targetId));
}

/**
 * Outermost ancestor of `targetId` that is in `closedIds`, or null if none.
 * Used to move selection to a visible ancestor after an explicit fold action.
 */
export function outermostCollapsedAncestor(
  nodes: readonly NogginNode[],
  targetId: string,
  closedIds: ReadonlySet<string>,
): string | null {
  for (const id of ancestorChainOfRowId(nodes, targetId)) {
    if (closedIds.has(id)) return id;
  }
  return null;
}

/**
 * Record a user-initiated expand or collapse of row `id`.
 * Clears any override once the user brings the row back in line with auto.
 */
export function recordUserToggle(
  overrides: Map<string, FoldOverride>,
  id: string,
  isNowOpen: boolean,
  foldableIds: ReadonlySet<string>,
): void {
  const wantsOpen = !foldableIds.has(id);
  if (isNowOpen === wantsOpen) overrides.delete(id);
  else overrides.set(id, isNowOpen ? 'pinned-open' : 'pinned-closed');
}

export interface InitialAutoFoldResult {
  openState: Record<string, boolean>;
  foldableIds: Set<string>;
  overrides: Map<string, FoldOverride>;
}

/**
 * Compute initial collapsed state when mounting the Natural tree with
 * `tree.autoFold` already enabled. Foldable ancestors of an initially
 * selected descendant stay open (`pinned-open`) so the selection stays visible.
 */
export function computeInitialAutoFoldOpenState(
  nodes: readonly NogginNode[],
  selectedId: string | null,
): InitialAutoFoldResult {
  const foldableIds = computeFoldableIds(nodes);
  const selectedAncestors = selectedId ? ancestorsOfRowId(nodes, selectedId) : new Set<string>();
  const openState: Record<string, boolean> = {};
  const overrides = new Map<string, FoldOverride>();
  for (const id of foldableIds) {
    if (selectedAncestors.has(id)) overrides.set(id, 'pinned-open');
    else openState[id] = false;
  }
  return { openState, foldableIds, overrides };
}

export type ReconcileMode = 'enable' | 'fold-now' | 'update';

export interface ReconcileAutoFoldResult {
  foldableIds: Set<string>;
  toOpen: string[];
  toClose: string[];
  /** When an explicit fold hides the selected descendant, move selection here. */
  reselectId: string | null;
}

/**
 * Reconcile tree open/closed state against `nodes` and mutate `overrides` in place.
 *
 * - `'enable'`   — `tree.autoFold` just turned ON: fold all foldable branches
 *                  and preserve any already-closed non-foldable branches as
 *                  `pinned-closed`.
 * - `'fold-now'` — explicit one-shot fold: fold all foldable branches and clear
 *                  `pinned-open` overrides, leaving `pinned-closed` branches alone.
 * - `'update'`   — live tree update while `tree.autoFold` is ON: auto-close
 *                  foldable `auto` rows (holding off as `pinned-open` if a
 *                  descendant is selected), auto-open non-foldable `auto` rows,
 *                  and clear overrides that now agree with auto.
 */
export function reconcileAutoFold(opts: {
  mode: ReconcileMode;
  nodes: readonly NogginNode[];
  overrides: Map<string, FoldOverride>;
  currentOpen: (id: string) => boolean;
  selectedId: string | null;
}): ReconcileAutoFoldResult {
  const { mode, nodes, overrides, currentOpen, selectedId } = opts;
  const parentIds = collectParentIds(nodes);
  const foldableIds = computeFoldableIds(nodes);
  const toOpen: string[] = [];
  const toClose: string[] = [];

  for (const id of Array.from(overrides.keys())) {
    if (!parentIds.has(id)) overrides.delete(id);
  }

  if (mode === 'enable') {
    overrides.clear();
    const closedAfter = new Set<string>();
    const newlyClosed = new Set<string>();
    for (const id of parentIds) {
      if (foldableIds.has(id)) {
        closedAfter.add(id);
        if (currentOpen(id)) {
          toClose.push(id);
          newlyClosed.add(id);
        }
      } else if (!currentOpen(id)) {
        overrides.set(id, 'pinned-closed');
        closedAfter.add(id);
      }
    }
    const reselectId = selectedId && ancestorChainOfRowId(nodes, selectedId).some((id) => newlyClosed.has(id))
      ? outermostCollapsedAncestor(nodes, selectedId, closedAfter)
      : null;
    return { foldableIds, toOpen, toClose, reselectId };
  }

  if (mode === 'fold-now') {
    const closedAfter = new Set<string>();
    const newlyClosed = new Set<string>();
    for (const id of parentIds) {
      if (foldableIds.has(id)) {
        overrides.delete(id);
        closedAfter.add(id);
        if (currentOpen(id)) {
          toClose.push(id);
          newlyClosed.add(id);
        }
      } else if (!currentOpen(id)) {
        closedAfter.add(id);
      }
    }
    const reselectId = selectedId && ancestorChainOfRowId(nodes, selectedId).some((id) => newlyClosed.has(id))
      ? outermostCollapsedAncestor(nodes, selectedId, closedAfter)
      : null;
    return { foldableIds, toOpen, toClose, reselectId };
  }

  // mode === 'update'
  const selectedAncestors = selectedId ? ancestorsOfRowId(nodes, selectedId) : new Set<string>();
  for (const id of parentIds) {
    const isFoldable = foldableIds.has(id);
    const override = overrides.get(id);
    const isOpen = currentOpen(id);

    if (isFoldable) {
      if (override === 'pinned-open') {
        continue;
      }
      if (override === 'pinned-closed') {
        // Auto now agrees with closed; clear the pin.
        overrides.delete(id);
        if (isOpen) toClose.push(id);
        continue;
      }
      // auto: wants closed
      if (isOpen) {
        if (selectedAncestors.has(id)) {
          overrides.set(id, 'pinned-open');
        } else {
          toClose.push(id);
        }
      }
    } else {
      if (override === 'pinned-closed') {
        continue;
      }
      if (override === 'pinned-open') {
        // Auto now agrees with open; clear the pin.
        overrides.delete(id);
        if (!isOpen) toOpen.push(id);
        continue;
      }
      // auto: wants open
      if (!isOpen) {
        toOpen.push(id);
      }
    }
  }

  return { foldableIds, toOpen, toClose, reselectId: null };
}
