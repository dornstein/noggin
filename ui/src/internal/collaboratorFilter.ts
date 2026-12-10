// Pure collaborator-matching and tree-filtering helpers shared across Natural,
// Flow, Pulse, and Markdown views.

import type { Noggin } from '@noggin/engine';
import { itemFor } from '../treeOps';
import type { NogginNode } from '../types';
import { effectiveStateOf, type ItemState } from './StateGlyph';
import type { TimelineChange } from './timelineView';

/**
 * Effective state of every canonical item in `nodes`, keyed by item key.
 * Matches {@link stateOf}, except that a paused, unarchived item holds its
 * unfinished, unarchived descendants in `'paused'`.
 */
export function effectiveStatesOf(nodes: readonly NogginNode[]): Map<string, ItemState> {
  const states = new Map<string, ItemState>();
  const walk = (list: readonly NogginNode[], held: boolean) => {
    for (const n of list) {
      if (typeof n.linkTo === 'string') continue;
      states.set(n.key, effectiveStateOf(n, held));
      walk(n.children, held || (!!n.paused && !n.archived));
    }
  };
  walk(nodes, false);
  return states;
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
 * When `skipLinkChildren` is true (Markdown view, which doesn't expand linked
 * subtrees), a link row is kept only if it matches `predicate` itself.
 */
export function filterTreeWithContext(
  nodes: readonly NogginNode[],
  predicate: (node: NogginNode) => boolean,
  options?: { skipLinkChildren?: boolean },
): { nodes: NogginNode[]; contextKeys: Set<string> } {
  const skipLinkChildren = Boolean(options?.skipLinkChildren);
  const contextKeys = new Set<string>();

  const walk = (list: readonly NogginNode[]): NogginNode[] => {
    const out: NogginNode[] = [];
    for (const node of list) {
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
