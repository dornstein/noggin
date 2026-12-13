// Pure collaborator-matching and tree-filtering helpers shared across Natural,
// Flow, Pulse, and Markdown views.

import type { Noggin } from '@noggin/engine';
import { itemFor } from '../treeOps';
import type { NogginNode } from '../types';
import { stateOf, type ItemState } from './StateGlyph';
import type { TimelineChange } from './timelineView';

/** Per-state hide mode: visible, hide matching items only, or hide matching items and their entire subtree. */
export type StateHideMode = 'show' | 'item' | 'branch';

/** Persisted entry in `tree.hiddenStates`: `'paused'` (item only) or `'paused:branch'` (item + descendants). */
export type HiddenStateEntry = ItemState | `${ItemState}:branch`;

const ALL_ITEM_STATES: ReadonlySet<string> = new Set<ItemState>([
  'draft', 'ready', 'in_progress', 'done', 'paused', 'waiting', 'archived',
]);

export interface ParsedHiddenStates {
  /** Every state hidden in either `'item'` or `'branch'` mode. */
  hiddenItems: ReadonlySet<ItemState>;
  /** States whose matching items AND entire subtrees are hidden. */
  hiddenBranches: ReadonlySet<ItemState>;
}

export interface StateVisibilityCount {
  /** Total canonical items in the noggin currently in this state. */
  readonly itemCount: number;
  /** Total canonical items that would be hidden by `<state>:branch` (matching items + descendants). */
  readonly branchCount: number;
}

/**
 * Count canonical items in each state (`itemCount`) and total canonical items
 * covered by `<state>:branch` (`branchCount`) across the whole noggin.
 * Link rows are ignored so canonical items are counted once each.
 */
export function computeStateVisibilityCounts(
  nodes: readonly NogginNode[],
): Record<ItemState, StateVisibilityCount> {
  const itemCounts: Record<ItemState, number> = {
    draft: 0, ready: 0, in_progress: 0, done: 0, paused: 0, waiting: 0, archived: 0,
  };
  const branchCounts: Record<ItemState, number> = {
    draft: 0, ready: 0, in_progress: 0, done: 0, paused: 0, waiting: 0, archived: 0,
  };
  const walk = (list: readonly NogginNode[], ancestorStates: ReadonlySet<ItemState>) => {
    for (const n of list) {
      if (typeof n.linkTo === 'string') continue;
      const st = stateOf(n);
      itemCounts[st] += 1;
      const covered = new Set(ancestorStates);
      covered.add(st);
      for (const s of covered) branchCounts[s] += 1;
      if (n.children.length > 0) walk(n.children, covered);
    }
  };
  walk(nodes, new Set());
  return {
    draft: { itemCount: itemCounts.draft, branchCount: branchCounts.draft },
    ready: { itemCount: itemCounts.ready, branchCount: branchCounts.ready },
    in_progress: { itemCount: itemCounts.in_progress, branchCount: branchCounts.in_progress },
    done: { itemCount: itemCounts.done, branchCount: branchCounts.done },
    paused: { itemCount: itemCounts.paused, branchCount: branchCounts.paused },
    waiting: { itemCount: itemCounts.waiting, branchCount: branchCounts.waiting },
    archived: { itemCount: itemCounts.archived, branchCount: branchCounts.archived },
  };
}

/**
 * Collect canonical item keys currently revealed only because `peekedState` is
 * temporarily bypassing `persistedHiddenStates`. Returns `null` when nothing is
 * being peeked.
 */
export function peekedItemKeysOf(
  nodes: readonly NogginNode[],
  persistedHiddenStates: readonly HiddenStateEntry[],
  peekedState: ItemState | null,
): Set<string> | null {
  if (!peekedState) return null;
  const { hiddenItems, hiddenBranches } = parseHiddenStates(persistedHiddenStates);
  if (!hiddenItems.has(peekedState)) return null;
  if (hiddenBranches.has(peekedState)) {
    return hiddenBranchKeysOf(nodes, new Set([peekedState]));
  }
  const peeked = new Set<string>();
  const walk = (list: readonly NogginNode[]) => {
    for (const n of list) {
      if (typeof n.linkTo === 'string') continue;
      if (stateOf(n) === peekedState) peeked.add(n.key);
      if (n.children.length > 0) walk(n.children);
    }
  };
  walk(nodes);
  return peeked;
}

/**
 * Parse a `tree.hiddenStates` setting value (or plain state list) into
 * `hiddenItems` (all hidden states) and `hiddenBranches` (`<state>:branch` entries).
 */
export function parseHiddenStates(entries?: Iterable<string>): ParsedHiddenStates {
  const hiddenItems = new Set<ItemState>();
  const hiddenBranches = new Set<ItemState>();
  if (!entries) return { hiddenItems, hiddenBranches };
  for (const raw of entries) {
    if (raw.endsWith(':branch')) {
      const state = raw.slice(0, -':branch'.length);
      if (ALL_ITEM_STATES.has(state)) {
        hiddenItems.add(state as ItemState);
        hiddenBranches.add(state as ItemState);
      }
    } else if (ALL_ITEM_STATES.has(raw)) {
      hiddenItems.add(raw as ItemState);
    }
  }
  return { hiddenItems, hiddenBranches };
}

/**
 * Collect canonical item keys suppressed by `hiddenBranches`: any canonical item
 * whose own state is in `hiddenBranches`, plus all of its canonical descendants.
 */
export function hiddenBranchKeysOf(
  nodes: readonly NogginNode[],
  hiddenBranches: ReadonlySet<ItemState>,
): Set<string> {
  const hidden = new Set<string>();
  if (hiddenBranches.size === 0) return hidden;
  const walk = (list: readonly NogginNode[], pruned: boolean) => {
    for (const n of list) {
      if (typeof n.linkTo === 'string') continue;
      const isPruned = pruned || hiddenBranches.has(stateOf(n));
      if (isPruned) hidden.add(n.key);
      walk(n.children, isPruned);
    }
  };
  walk(nodes, false);
  return hidden;
}

/**
 * True when an item (or a link's target item) was touched at any point by any
 * collaborator in `selectedIds` (`createdBy`, `lastChangedBy`, or any entry in
 * `item.history[].by`). Always true when `selectedIds` is empty.
 */
export function itemMatchesCollaborators(
  noggin: Noggin,
  itemKey: string,
  selectedIds: ReadonlySet<string>,
): boolean {
  if (selectedIds.size === 0) return true;
  const item = itemFor(noggin, itemKey);
  if (!item) return false;
  if (item.createdBy && selectedIds.has(item.createdBy)) return true;
  if (item.lastChangedBy && selectedIds.has(item.lastChangedBy)) return true;
  if (Array.isArray(item.history)) {
    for (const entry of item.history) {
      if (entry.by && selectedIds.has(entry.by)) return true;
    }
  }
  return false;
}

/**
 * True when a Pulse history event was performed by any collaborator in
 * `selectedIds`. Always true when `selectedIds` is empty.
 */
export function timelineChangeMatchesCollaborators(
  change: TimelineChange,
  selectedIds: ReadonlySet<string>,
): boolean {
  if (selectedIds.size === 0) return true;
  const actorBy = change.agent?.by ?? change.entry.by;
  return Boolean(actorBy && selectedIds.has(actorBy));
}

/**
 * True when a node's title, key, or path contains `term` (lowercased, trimmed).
 */
export function nodeMatchesSearch(node: NogginNode, term: string): boolean {
  if (!term) return true;
  return (
    node.title.toLowerCase().includes(term)
    || node.key.toLowerCase().includes(term)
    || node.path.toLowerCase().includes(term)
  );
}

/**
 * Prunes a tree to rows matching `predicate`, keeping non-matching ancestors
 * only when they still have matching descendants. Returns both the pruned
 * forest and the set of row keys kept solely as hierarchy context.
 *
 * When `pruneSubtree` returns true for a node, that node and its entire
 * subtree are dropped immediately without being kept as context.
 *
 * When `skipLinkChildren` is true (Markdown view, which doesn't expand linked
 * subtrees), a link row is kept only if it matches `predicate` itself.
 */
export function filterTreeWithContext(
  nodes: readonly NogginNode[],
  predicate: (node: NogginNode) => boolean,
  options?: {
    skipLinkChildren?: boolean;
    pruneSubtree?: (node: NogginNode) => boolean;
  },
): { nodes: NogginNode[]; contextKeys: Set<string> } {
  const skipLinkChildren = Boolean(options?.skipLinkChildren);
  const pruneSubtree = options?.pruneSubtree;
  const contextKeys = new Set<string>();

  const walk = (list: readonly NogginNode[]): NogginNode[] => {
    const out: NogginNode[] = [];
    for (const node of list) {
      if (pruneSubtree?.(node)) continue;
      const matched = predicate(node);
      if (skipLinkChildren && node.linkTo) {
        if (matched) out.push({ ...node, children: [] });
        continue;
      }
      const children = walk(node.children);
      if (matched) {
        out.push({ ...node, children });
      } else if (children.length > 0) {
        contextKeys.add(node.key);
        out.push({ ...node, children });
      }
    }
    return out;
  };

  return { nodes: walk(nodes), contextKeys };
}
