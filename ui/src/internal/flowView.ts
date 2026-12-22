// The tree's flow view: the same rows, grouped by where each item's work
// stands. Internal to NogginTree.
//
// Universal branch semantics apply here too:
//   - `paused` and `archived` act as hard shelves: only the head row appears
//     in `Paused` / `Archived`, and none of its descendants leak into other groups.
//   - `waiting` acts as a soft gate: unstarted (`ready`, `draft`) descendants
//     under a `waiting` parent do not leak into `Ready` / `Draft`, while
//     explicitly started (`in_progress`) or finished (`done`) work still surfaces.

import type { NogginNode } from '../types';
import {
  HARD_BRANCH_STATES,
  WAITING_GATED_STATES,
  hiddenBranchKeysOf,
  parseHiddenStates,
  waitingGatedKeysOf,
} from './collaboratorFilter';
import { STATE_NAME, stateOf, type ItemState } from './StateGlyph';

/** Groups in the order they appear (the order of the filter buttons). */
export const FLOW_GROUPS: readonly ItemState[] = ['draft', 'ready', 'in_progress', 'done', 'paused', 'waiting', 'archived'];

export interface FlowRow {
  group: ItemState;
  /**
   * `group` for a group's header row, `member` for a row whose item is in
   * the group, `context` for an ancestor shown only to place members.
   */
  role: 'group' | 'member' | 'context';
  /** Number of distinct items in the group (header rows only). */
  count?: number;
}

/** A row of the flow view; ids are prefixed by group so they stay unique. */
export interface FlowNode extends NogginNode {
  flow: FlowRow;
  children: FlowNode[];
}

/** Id of a group's header row. */
export function flowGroupId(group: ItemState): string {
  return `flow:${group}`;
}

export function isFlowGroupRow(node: NogginNode): boolean {
  return (node as Partial<FlowNode>).flow?.role === 'group';
}

export function flowRowOf(node: NogginNode): FlowRow | undefined {
  return (node as Partial<FlowNode>).flow;
}

/** Where an item sits in the flow view. */
export interface FlowPlace {
  group: ItemState;
}

/** The place of each item, by item key, read from its home row. */
export function flowPlacesOf(nodes: readonly NogginNode[]): Map<string, FlowPlace> {
  const places = new Map<string, FlowPlace>();
  const walk = (list: readonly NogginNode[]) => {
    for (const n of list) {
      // Rows under a link repeat items that have a home row elsewhere.
      if (typeof n.linkTo === 'string') continue;
      places.set(n.key, { group: stateOf(n) });
      walk(n.children);
    }
  };
  walk(nodes);
  return places;
}

/**
 * Whether changing an item's state alone moves it from `from` into the
 * group `to`. Nothing does for Waiting (it needs a prerequisite); and an
 * item with unfinished prerequisites (`blocked`) that isn't in progress is
 * Waiting, not Ready.
 */
export function canChangeToGroup(from: FlowPlace & { blocked: boolean }, to: ItemState): boolean {
  if (from.group === to) return false;
  switch (to) {
    case 'archived':
    case 'done':
    case 'paused':
    case 'draft':
    case 'in_progress':
      return true;
    case 'ready':
      return !from.blocked;
    default:
      return false;
  }
}

/** The flow view of `nodes`: one header row per group not hidden by `hidden`. */
export function buildFlowForest(
  nodes: readonly NogginNode[],
  hidden: Iterable<string>,
  includeItem?: (itemKey: string) => boolean,
): FlowNode[] {
  const { hiddenItems, hiddenBranches } = parseHiddenStates(hidden);
  const hiddenBranchKeys = hiddenBranchKeysOf(nodes, hiddenBranches);
  // Canonical keys strictly underneath a hard-shelved (`paused` / `archived`)
  // ancestor — suppressed across all groups (including links pointing at them).
  const shelvedDescendantKeys = new Set<string>();
  const collectShelved = (list: readonly NogginNode[], underShelf: boolean) => {
    for (const n of list) {
      if (typeof n.linkTo === 'string') continue;
      if (underShelf) shelvedDescendantKeys.add(n.key);
      const nextShelf = underShelf || HARD_BRANCH_STATES.has(stateOf(n));
      if (n.children.length > 0) collectShelved(n.children, nextShelf);
    }
  };
  collectShelved(nodes, false);

  const waitingGatedKeys = waitingGatedKeysOf(nodes);
  const places = flowPlacesOf(nodes);

  return FLOW_GROUPS.filter((g) => !hiddenItems.has(g)).map((group) => {
    const members = new Set<string>();
    const prune = (list: readonly NogginNode[]): FlowNode[] => {
      const out: FlowNode[] = [];
      for (const n of list) {
        const itemKey = n.linkTo ?? n.key;
        const ownState = places.get(itemKey)?.group ?? stateOf(n);
        if (hiddenBranches.has(ownState) || hiddenBranchKeys.has(itemKey)) continue;
        if (shelvedDescendantKeys.has(itemKey)) continue;

        const isGatedUnstarted = waitingGatedKeys.has(itemKey)
          && (group === 'ready' || group === 'draft')
          && WAITING_GATED_STATES.has(ownState);
        const member = !isGatedUnstarted
          && ownState === group
          && (!includeItem || includeItem(itemKey));

        // Hard shelves (`paused` / `archived`) show only the head row in their
        // group and never expand descendants into any group.
        const children = HARD_BRANCH_STATES.has(ownState) ? [] : prune(n.children);
        if (member) members.add(itemKey);
        if (member || children.length) {
          out.push({ ...n, id: `${group}|${n.id}`, children, flow: { group, role: member ? 'member' : 'context' } });
        }
      }
      return out;
    };
    const children = prune(nodes);
    return {
      id: flowGroupId(group),
      key: '',
      path: '',
      title: STATE_NAME[group],
      status: 'pending',
      noteCount: 0,
      children,
      flow: { group, role: 'group', count: members.size },
    };
  });
}

/** Strip the optional flow-view `<group>|` prefix to get the canonical row id. */
export function baseRowId(id: string): string {
  const bar = id.indexOf('|');
  return bar >= 0 ? id.slice(bar + 1) : id;
}

/**
 * The flow row id for each canonical row id: the row where its item is a
 * member, or else the first row showing it as context.
 */
export function flowRowIds(forest: readonly FlowNode[]): Map<string, string> {
  const ids = new Map<string, string>();
  const walk = (list: readonly FlowNode[]) => {
    for (const n of list) {
      const base = baseRowId(n.id);
      if (n.flow.role === 'member' || (n.flow.role === 'context' && !ids.has(base))) ids.set(base, n.id);
      walk(n.children);
    }
  };
  walk(forest);
  return ids;
}
