// Pure collaborator-matching and tree-filtering helpers shared across Natural,
// Flow, Pulse, and Markdown views.

import { isAssociatedWith, type Noggin } from '@noggin/engine';
import { itemFor } from '../treeOps';
import type { NogginNode } from '../types';
import { stateOf, type ItemState } from './StateGlyph';
import type { TimelineChange } from './timelineView';

/** Per-state visibility toggle mode (`'branch'` accepted on input for legacy settings compatibility). */
export type StateHideMode = 'show' | 'hide' | 'item' | 'branch';

/** Persisted entry in `tree.hiddenStates` (legacy `'<state>:branch'` entries are accepted on read). */
export type HiddenStateEntry = ItemState | `${ItemState}:branch`;

const ALL_ITEM_STATES: ReadonlySet<string> = new Set<ItemState>([
  'draft', 'ready', 'in_progress', 'done', 'paused', 'waiting', 'archived',
]);

/** States that act as a hard shelf: always branch-scoped regardless of descendants' states. */
export const HARD_BRANCH_STATES: ReadonlySet<ItemState> = new Set(['paused', 'archived']);

/** Unstarted item states gated beneath a `waiting` ancestor. */
export const WAITING_GATED_STATES: ReadonlySet<ItemState> = new Set(['ready', 'draft', 'waiting']);

export interface ParsedHiddenStates {
  /** Every state currently hidden. */
  hiddenItems: ReadonlySet<ItemState>;
  /** States whose entire subtrees are hard-pruned (always includes hidden `paused` and `archived`, plus any legacy `:branch` entries). */
  hiddenBranches: ReadonlySet<ItemState>;
}

export interface StateVisibilityCount {
  /** Total canonical items in the noggin currently in this state. */
  readonly itemCount: number;
  /** Total canonical items hidden when this state is hidden (whole branch for `paused`/`archived`, gated branch for `waiting`, matching items otherwise). */
  readonly branchCount: number;
}

/**
 * Count canonical items in each state (`itemCount`) and total canonical items
 * hidden when each state is toggled off (`branchCount`) across the whole noggin.
 * Link rows are ignored so canonical items are counted once each.
 */
export function computeStateVisibilityCounts(
  nodes: readonly NogginNode[],
): Record<ItemState, StateVisibilityCount> {
  const itemCounts: Record<ItemState, number> = {
    draft: 0, ready: 0, in_progress: 0, done: 0, paused: 0, waiting: 0, archived: 0,
  };
  const hiddenCounts: Record<ItemState, number> = {
    draft: 0, ready: 0, in_progress: 0, done: 0, paused: 0, waiting: 0, archived: 0,
  };
  const walk = (
    list: readonly NogginNode[],
    hardAncestors: ReadonlySet<ItemState>,
    underWaiting: boolean,
  ) => {
    for (const n of list) {
      if (typeof n.linkTo === 'string') continue;
      const st = stateOf(n);
      itemCounts[st] += 1;

      // Item itself counts toward hiding its own state.
      const covered = new Set<ItemState>(hardAncestors);
      covered.add(st);
      if (underWaiting && hardAncestors.size === 0 && WAITING_GATED_STATES.has(st)) {
        covered.add('waiting');
      }
      for (const s of covered) hiddenCounts[s] += 1;

      if (n.children.length > 0) {
        const nextHard = HARD_BRANCH_STATES.has(st)
          ? new Set<ItemState>([...hardAncestors, st])
          : hardAncestors;
        const nextWaiting = nextHard.size === 0 && (underWaiting || st === 'waiting');
        walk(n.children, nextHard, nextWaiting);
      }
    }
  };
  walk(nodes, new Set(), false);
  return {
    draft: { itemCount: itemCounts.draft, branchCount: hiddenCounts.draft },
    ready: { itemCount: itemCounts.ready, branchCount: hiddenCounts.ready },
    in_progress: { itemCount: itemCounts.in_progress, branchCount: hiddenCounts.in_progress },
    done: { itemCount: itemCounts.done, branchCount: hiddenCounts.done },
    paused: { itemCount: itemCounts.paused, branchCount: hiddenCounts.paused },
    waiting: { itemCount: itemCounts.waiting, branchCount: hiddenCounts.waiting },
    archived: { itemCount: itemCounts.archived, branchCount: hiddenCounts.archived },
  };
}

/**
 * Collect canonical item keys suppressed by `waiting` soft-gating: any
 * unstarted (`ready`, `draft`, `waiting`) canonical descendant under a
 * `waiting` ancestor (stopping at hard-shelved `paused`/`archived` branches).
 */
export function waitingGatedKeysOf(nodes: readonly NogginNode[]): Set<string> {
  const gated = new Set<string>();
  const walk = (list: readonly NogginNode[], underWaiting: boolean) => {
    for (const n of list) {
      if (typeof n.linkTo === 'string') continue;
      const st = stateOf(n);
      if (HARD_BRANCH_STATES.has(st)) continue;
      if (underWaiting && WAITING_GATED_STATES.has(st)) {
        gated.add(n.key);
      }
      if (n.children.length > 0) {
        walk(n.children, underWaiting || st === 'waiting');
      }
    }
  };
  walk(nodes, false);
  return gated;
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
  const walk = (list: readonly NogginNode[], underWaiting: boolean) => {
    for (const n of list) {
      if (typeof n.linkTo === 'string') continue;
      const st = stateOf(n);
      if (st === peekedState) peeked.add(n.key);
      else if (peekedState === 'waiting' && underWaiting && !HARD_BRANCH_STATES.has(st) && WAITING_GATED_STATES.has(st)) {
        peeked.add(n.key);
      }
      if (n.children.length > 0 && !HARD_BRANCH_STATES.has(st)) {
        walk(n.children, underWaiting || st === 'waiting');
      }
    }
  };
  walk(nodes, false);
  return peeked;
}

/**
 * Parse a `tree.hiddenStates` setting value (or plain state list) into
 * `hiddenItems` (all hidden states) and `hiddenBranches` (hard-pruned subtrees).
 * `paused` and `archived` are always branch-scoped when hidden.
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
      const st = raw as ItemState;
      hiddenItems.add(st);
      if (HARD_BRANCH_STATES.has(st)) hiddenBranches.add(st);
    }
  }
  return { hiddenItems, hiddenBranches };
}

/** The hidden states that keep the last item in `lineage` (top-level item first) out of sight. */
export function statesHiding(lineage: readonly NogginNode[], { hiddenItems, hiddenBranches }: ParsedHiddenStates): Set<ItemState> {
  const hiding = new Set<ItemState>();
  if (lineage.length === 0) return hiding;
  const own = stateOf(lineage[lineage.length - 1]!);
  if (hiddenItems.has(own)) hiding.add(own);
  for (const ancestor of lineage.slice(0, -1)) {
    const state = stateOf(ancestor);
    if (hiddenBranches.has(state)) hiding.add(state);
    if (state === 'waiting' && WAITING_GATED_STATES.has(own) && hiddenItems.has('waiting')) hiding.add('waiting');
  }
  return hiding;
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

/** Narrows a view to one collaborator. Views take `null` to show everything. */
export interface CollaboratorFilter {
  readonly id: string;
  /** Whether an item (or a link's target) is directly associated with the collaborator. */
  readonly hasDirectItem: (itemKey: string) => boolean;
  /** Whether an item is directly associated or descends from one that is. */
  readonly hasItem: (itemKey: string) => boolean;
}

/**
 * The one rule for which items are associated with a collaborator: those it
 * did work on (`isAssociatedWith`), those it has a card on (`cardItemKeys`),
 * and every canonical descendant of either. Reads the noggin when asked, so it
 * stays right as items change.
 */
export function collaboratorFilter(
  noggin: Noggin,
  id: string,
  cardItemKeys: ReadonlySet<string>,
): CollaboratorFilter {
  const hasDirectItem = (itemKey: string) => {
    const item = itemFor(noggin, itemKey);
    return Boolean(item && (cardItemKeys.has(item.key) || isAssociatedWith(item, id)));
  };
  return {
    id,
    hasDirectItem,
    hasItem: (itemKey) => {
      let item = itemFor(noggin, itemKey);
      const seen = new Set<string>();
      while (item && !seen.has(item.key)) {
        if (hasDirectItem(item.key)) return true;
        seen.add(item.key);
        item = item.parentKey ? itemFor(noggin, item.parentKey) : null;
      }
      return false;
    },
  };
}

/** True when a Pulse history event was performed by the collaborator. */
export function timelineChangeIsBy(change: TimelineChange, collaboratorId: string): boolean {
  return (change.agent?.by ?? change.entry.by) === collaboratorId;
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
