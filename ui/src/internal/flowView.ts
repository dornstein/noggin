// The tree's flow view: the same rows, grouped by where each item's work
// stands. Internal to NogginTree.
//
// Each item belongs to one group, by its own state, except that a paused
// item holds its unfinished subtree in the Paused group. Every row whose
// item is in a group shows there, links included; its ancestors that
// aren't in the group show too, as context, so the rows keep their place
// in the outline.

import type { NogginNode } from '../types';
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
  /** True when a paused ancestor holds the item in Paused. */
  held: boolean;
}

/** The place of each item, by item key, read from its home row. */
export function flowPlacesOf(nodes: readonly NogginNode[]): Map<string, FlowPlace> {
  const places = new Map<string, FlowPlace>();
  const walk = (list: readonly NogginNode[], held: boolean) => {
    for (const n of list) {
      // Rows under a link repeat items that have a home row elsewhere.
      if (typeof n.linkTo === 'string') continue;
      const group: ItemState = n.archived
        ? 'archived'
        : n.status === 'done'
          ? 'done'
          : (n.paused || held)
            ? 'paused'
            : stateOf(n);
      places.set(n.key, { group, held });
      walk(n.children, held || (!!n.paused && !n.archived));
    }
  };
  walk(nodes, false);
  return places;
}

/**
 * Whether changing an item's state alone moves it from `from` into the
 * group `to`. Nothing does for Waiting (it needs a prerequisite); a
 * paused ancestor keeps an unfinished item in Paused; and an item with
 * unfinished prerequisites (`blocked`) that isn't in progress is Waiting,
 * not Ready.
 */
export function canChangeToGroup(from: FlowPlace & { blocked: boolean }, to: ItemState): boolean {
  if (from.group === to) return false;
  switch (to) {
    case 'archived':
    case 'done':
    case 'paused':
      return true;
    case 'draft':
    case 'in_progress':
      return !from.held;
    case 'ready':
      return !from.held && !from.blocked;
    default:
      return false;
  }
}

/** The flow view of `nodes`: one header row per group not in `hidden`. */
export function buildFlowForest(
  nodes: readonly NogginNode[],
  hidden: ReadonlySet<ItemState>,
  includeItem?: (itemKey: string) => boolean,
): FlowNode[] {
  const places = flowPlacesOf(nodes);
  return FLOW_GROUPS.filter((g) => !hidden.has(g)).map((group) => {
    const members = new Set<string>();
    const prune = (list: readonly NogginNode[]): FlowNode[] => {
      const out: FlowNode[] = [];
      for (const n of list) {
        const itemKey = n.linkTo ?? n.key;
        const member = (places.get(itemKey)?.group ?? stateOf(n)) === group
          && (!includeItem || includeItem(itemKey));
        const children = prune(n.children);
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
