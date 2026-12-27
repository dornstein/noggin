// Pure slice builder for NogginSlice: prunes a canonical NogginNode tree down
// to a chosen set of member keys plus their ancestor scaffolding, then compacts
// every unbranched run of scaffold-only ancestors into a single chain (`A › B`).

import type { NogginNode } from './types.js';
import { underlyingStateOf, type LiveItemState } from './internal/StateGlyph.js';

export interface NogginSliceItem {
  key: string;
  id: string;
  path: string;
  title: string;
  /** Underlying non-archived state so StateGlyph can frame archived items accurately. */
  state: LiveItemState;
  archived: boolean;
}

export type NogginSliceNode =
  | {
      kind: 'member';
      item: NogginSliceItem;
      children: NogginSliceNode[];
    }
  | {
      kind: 'scaffold';
      /** Compacted unbranched chain of 1+ non-member ancestors, top-down (`items[0] › ... › items[n-1]`). */
      items: NogginSliceItem[];
      children: NogginSliceNode[];
    };

export interface BuildNogginSliceOptions {
  /**
   * Optional item key to scope the slice to.
   * When the scoped item itself is in `memberKeys`, it appears as the depth-0
   * member root; otherwise its children start at depth 0 so the active scope
   * isn't repeated as a scaffold row.
   */
  scopedKey?: string | null;
  /**
   * Optional sibling comparator applied bottom-up at every level.
   * Omit to preserve natural outline order.
   */
  sortSiblings?: (a: NogginSliceNode, b: NogginSliceNode) => number;
  /** Items that never share a compacted row, e.g. because something is shown under them. */
  ownRowKeys?: ReadonlySet<string>;
}

interface RawSliceNode {
  role: 'member' | 'scaffold';
  item: NogginSliceItem;
  children: RawSliceNode[];
}

export function toSliceItem(node: NogginNode): NogginSliceItem {
  return {
    key: node.key,
    id: node.id,
    path: node.path,
    title: node.title || '(untitled)',
    state: underlyingStateOf(node),
    archived: Boolean(node.archived),
  };
}

function findCanonicalByKey(list: readonly NogginNode[], key: string): NogginNode | null {
  for (const node of list) {
    if (typeof node.linkTo === 'string') continue;
    if (node.key === key) return node;
    const found = findCanonicalByKey(node.children, key);
    if (found) return found;
  }
  return null;
}

function pruneTree(
  list: readonly NogginNode[],
  memberKeys: ReadonlySet<string>,
): RawSliceNode[] {
  const out: RawSliceNode[] = [];
  for (const node of list) {
    if (typeof node.linkTo === 'string') continue;
    const children = pruneTree(node.children, memberKeys);
    const isMember = memberKeys.has(node.key);
    if (!isMember && children.length === 0) continue;
    out.push({
      role: isMember ? 'member' : 'scaffold',
      item: toSliceItem(node),
      children,
    });
  }
  return out;
}

function compactNode(raw: RawSliceNode, ownRowKeys?: ReadonlySet<string>): NogginSliceNode {
  if (raw.role === 'member') {
    return {
      kind: 'member',
      item: raw.item,
      children: raw.children.map((child) => compactNode(child, ownRowKeys)),
    };
  }

  const chain: NogginSliceItem[] = [raw.item];
  let cur = raw;
  while (
    cur.children.length === 1
    && cur.children[0]!.role === 'scaffold'
    && !ownRowKeys?.has(cur.item.key)
    && !ownRowKeys?.has(cur.children[0]!.item.key)
  ) {
    cur = cur.children[0]!;
    chain.push(cur.item);
  }
  return {
    kind: 'scaffold',
    items: chain,
    children: cur.children.map((child) => compactNode(child, ownRowKeys)),
  };
}

function sortTree(
  list: NogginSliceNode[],
  compare: (a: NogginSliceNode, b: NogginSliceNode) => number,
): NogginSliceNode[] {
  const sorted = list.map((node) => ({
    ...node,
    children: sortTree(node.children, compare),
  }));
  sorted.sort(compare);
  return sorted;
}

/**
 * Build a compacted slice forest from `nodes` containing every canonical item
 * in `memberKeys` plus the minimal scaffold ancestors linking them.
 */
export function buildNogginSlice(
  nodes: readonly NogginNode[],
  memberKeys: ReadonlySet<string>,
  options: BuildNogginSliceOptions = {},
): NogginSliceNode[] {
  if (memberKeys.size === 0) return [];

  let roots: readonly NogginNode[] = nodes;
  if (options.scopedKey) {
    const scoped = findCanonicalByKey(nodes, options.scopedKey);
    if (!scoped) return [];
    roots = memberKeys.has(scoped.key) ? [scoped] : scoped.children;
  }

  const compacted = pruneTree(roots, memberKeys).map((raw) => compactNode(raw, options.ownRowKeys));
  return options.sortSiblings ? sortTree(compacted, options.sortSiblings) : compacted;
}
