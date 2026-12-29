// Pure path / sibling helpers over a NogginNode forest. Used by the
// tree keymap dispatcher and by hosts that need to derive placement
// targets from a focused row.

import type { Entry, Item, Link, Noggin } from '@noggin/engine';
import type { NogginDetailsItem, NogginNode, NogginRelatedItem } from './types.js';

/**
 * @public
 * Project a noggin's flat `items` accessor into the nested
 * `NogginNode` forest the tree renders. The forest mirrors document
 * order; paths (outline numbers like `1.2.3`) are computed from sibling indices.
 *
 * Pure — runs in O(N). Hosts (and the actions layer) call this on
 * every change event; for very large nogins consider memoising or
 * applying incremental patches via `applyChanges` (see desktop).
 */
export function projectTree(noggin: Noggin): NogginNode[] {
  const entries = noggin.items;
  const byParent = new Map<string | null, Entry[]>();
  const itemsByKey = new Map<string, Item>();
  for (const entry of entries) {
    const key = entry.parentKey ?? null;
    const list = byParent.get(key);
    if (list) list.push(entry);
    else byParent.set(key, [entry]);
    if (!isLinkEntry(entry)) itemsByKey.set(entry.key, entry);
  }
  const isOpen = (item: Item | undefined): boolean => !!item && item.status !== 'done';
  const waits = (item: Item): boolean =>
    isOpen(item) && (item.after ?? []).some((k) => isOpen(itemsByKey.get(k)));
  // `idPrefix` is '' for home rows and '<link row id>>' under a link, so
  // every row id is unique even though items repeat under links.
  // `followed` holds the link targets already expanded above this level:
  // the engine forbids loops, but bad data must not hang the UI.
  function build(parentKey: string | null, prefix: string, idPrefix: string, followed: ReadonlySet<string>): NogginNode[] {
    const kids = byParent.get(parentKey) ?? [];
    return kids.map((entry, i) => {
      const path = prefix ? `${prefix}.${i + 1}` : `${i + 1}`;
      const id = idPrefix + entry.key;
      if (isLinkEntry(entry)) {
        // A link shows its item, children included.
        const target = itemsByKey.get(entry.linkTo);
        const children = target && !followed.has(target.key)
          ? build(target.key, path, id + '>', new Set(followed).add(target.key))
          : [];
        return {
          id,
          key: entry.key,
          path,
          title: target?.title ?? '',
          status: target?.status ?? 'pending',
          ...(target?.paused ? { paused: true } : {}),
          ...(target?.archived ? { archived: true } : {}),
          ...(target && waits(target) ? { waiting: true } : {}),
          noteCount: target && Array.isArray(target.history)
            ? target.history.filter((h) => h.kind === 'note').length
            : 0,
          children,
          linkTo: entry.linkTo,
        };
      }
      return {
        id,
        key: entry.key,
        path,
        title: entry.title,
        status: entry.status,
        ...(entry.paused ? { paused: true } : {}),
        ...(entry.archived ? { archived: true } : {}),
        ...(waits(entry) ? { waiting: true } : {}),
        noteCount: Array.isArray(entry.history)
          ? entry.history.filter((h) => h.kind === 'note').length
          : 0,
        children: build(entry.key, path, idPrefix, followed),
      };
    });
  }
  return build(null, '', '', new Set());
}

/**
 * @public
 * The row id ({@link NogginNode.id}) for the row at `path`, as
 * {@link projectTree} assigns it, or null if no row is there. Reads the
 * live noggin, so it's safe to call from event handlers that might hold a
 * stale projection.
 */
export function nodeIdAtPath(noggin: Noggin, path: string): string | null {
  const segments = pathSegments(path);
  if (segments.length === 0) return null;
  let parentKey: string | null = null;
  let idPrefix = '';
  let id: string | null = null;
  for (const n of segments) {
    const entry: Entry | undefined = noggin.childrenOf(parentKey)[n - 1];
    if (!entry) return null;
    id = idPrefix + entry.key;
    if (isLinkEntry(entry)) {
      idPrefix = id + '>';
      parentKey = entry.linkTo;
    } else {
      parentKey = entry.key;
    }
  }
  return id;
}

/**
 * @public
 * Extract the underlying entry key from a tree row id (`node.id`).
 * A home row's id is its key; a row shown under one or more links has
 * `<linkRowId>><key>` (and a flow row may prefix `<group>|`).
 */
export function keyFromRowId(id: string): string {
  const sep = Math.max(id.lastIndexOf('>'), id.lastIndexOf('|'));
  return sep >= 0 ? id.slice(sep + 1) : id;
}

/**
 * @public
 * Find a node by its canonical row id (`node.id`).
 */
export function findById(nodes: readonly NogginNode[], id: string): NogginNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    const f = findById(n.children, id);
    if (f) return f;
  }
  return null;
}

/**
 * @public
 * Parent of the node with row id `id`, or null for roots.
 */
export function parentOfId(
  nodes: readonly NogginNode[],
  id: string,
  parent: NogginNode | null = null,
): NogginNode | null {
  for (const n of nodes) {
    if (n.id === id) return parent;
    const f = parentOfId(n.children, id, n);
    if (f) return f;
  }
  return null;
}

/**
 * @public
 * Sibling list containing the node with row id `id`.
 */
export function siblingsOfId(nodes: readonly NogginNode[], id: string): readonly NogginNode[] {
  const parent = parentOfId(nodes, id);
  return parent ? parent.children : nodes;
}

/**
 * @public
 * The canonical row id (`NogginNode.id`) showing `key`, preferring the
 * row nearest to `nearRowId` (the row the user just acted from), or null
 * if `key` doesn't exist. An item can show in several places — at its
 * home position and under links to it or to any ancestor. Keeping the
 * link-prefix chain from `nearRowId` keeps selection/rename near where
 * the user acted, using only stable keys (zero outline numbers).
 */
export function rowIdNear(noggin: Noggin, key: string, nearRowId: string | null): string | null {
  const entry = noggin.findByKey(key);
  if (!entry) return null;
  if (nearRowId) {
    // Strip any flow prefix (`<group>|`).
    const cleanNear = nearRowId.includes('|') ? nearRowId.slice(nearRowId.indexOf('|') + 1) : nearRowId;
    const parts = cleanNear.split('>');
    // `parts[0..k-1]` are enclosing link keys; each link entry expands its `linkTo` target.
    // Check from deepest link prefix outward whether `entry` sits inside that link's target.
    if (parts.length > 0) {
      // Build the ancestor item-key chain for `entry` (entry's real parent chain, innermost first).
      const ancestors = new Set<string>();
      for (let pKey = entry.parentKey ?? null; pKey && ancestors.size <= noggin.items.length;) {
        ancestors.add(pKey);
        const p = noggin.findByKey(pKey);
        pKey = p?.parentKey ?? null;
      }
      // Every prefix of `parts` that ends in a link entry is a candidate container whose
      // `linkTo` target may be an ancestor of `entry` (or `entry` itself via the link row).
      for (let len = parts.length; len >= 1; len--) {
        const candidateLinkKey = parts[len - 1]!;
        const candidateLink = noggin.findByKey(candidateLinkKey);
        if (!candidateLink || !isLinkEntry(candidateLink)) continue;
        // If `key` is the link itself, return the prefix ending in that link.
        if (entry.key === candidateLink.key) {
          return parts.slice(0, len).join('>');
        }
        // If `entry` is a descendant of the linked item, its row id under this link is `<prefix>><key>`.
        if (ancestors.has(candidateLink.linkTo)) {
          return `${parts.slice(0, len).join('>')}>${entry.key}`;
        }
      }
    }
  }
  return entry.key;
}

/**
 * The path of a row showing `key`, preferring the row nearest to `near`
 * (a path the user just acted from), or null if `key` doesn't exist.
 * An item can show in several places, under its parent and under links
 * to it or to anything above it; after acting on a row under a link,
 * hosts use this to keep selection there instead of jumping to the
 * item's own place. Without `near`, or when no row near it shows
 * `key`, returns the item's own path.
 */
export function pathNear(noggin: Noggin, key: string, near: string | null): string | null {
  const entry = noggin.findByKey(key);
  if (!entry) return null;
  if (near) {
    // `key` and its real ancestors, innermost first.
    const chain: Entry[] = [];
    for (let e: Entry | null = entry; e && chain.length <= noggin.items.length;) {
      chain.push(e);
      e = e.parentKey ? noggin.findByKey(e.parentKey) : null;
    }
    // The item each prefix of `near` shows (a link row shows its item).
    const segments = pathSegments(near);
    const shown: string[] = [];
    let parentKey: string | null = null;
    for (const n of segments) {
      const kid: Entry | undefined = noggin.childrenOf(parentKey)[n - 1];
      if (!kid) break;
      parentKey = isLinkEntry(kid) ? kid.linkTo : kid.key;
      shown.push(parentKey);
    }
    // Deepest prefix showing `key` or one of its ancestors; descend from
    // there by `key`'s real sibling positions.
    for (let depth = shown.length; depth > 0; depth--) {
      const i = chain.findIndex((e) => e.key === shown[depth - 1]);
      if (i < 0) continue;
      let path = segments.slice(0, depth).join('.');
      for (let j = i - 1; j >= 0; j--) {
        const at = noggin.childrenOf(chain[j + 1]!.key).findIndex((e) => e.key === chain[j]!.key);
        path += `.${at + 1}`;
      }
      return path;
    }
  }
  return noggin.pathOf(entry);
}

/** The 1-based positions in an outline-number path (`1.2.3` → [1, 2, 3]). */
function pathSegments(path: string): number[] {
  return path.split('.').filter(Boolean).map(Number);
}

// Structural check instead of the engine's `isLink` so this package
// stays free of engine runtime imports.
export function isLinkEntry(entry: Entry): entry is Link {
  return typeof (entry as Partial<Link>).linkTo === 'string';
}

/** The item `key` stands for: itself, or the item a link points at. */
export function itemFor(noggin: Noggin, key: string): Item | null {
  const entry = noggin.findByKey(key);
  if (!entry) return null;
  if (!isLinkEntry(entry)) return entry;
  const target = noggin.findByKey(entry.linkTo);
  return target && !isLinkEntry(target) ? target : null;
}

/** The items `key`'s item lists as prerequisites, in order. */
export function prerequisitesOf(noggin: Noggin, key: string): Item[] {
  const item = itemFor(noggin, key);
  return (item?.after ?? [])
    .map((k) => noggin.findByKey(k))
    .filter((p): p is Item => !!p && !isLinkEntry(p));
}

/** True when `fromKey`'s item waits on `goalKey`, directly or through other prerequisites. */
export function waitsOn(noggin: Noggin, fromKey: string, goalKey: string): boolean {
  const seen = new Set<string>();
  const stack = [...(itemFor(noggin, fromKey)?.after ?? [])];
  while (stack.length) {
    const k = stack.pop()!;
    if (k === goalKey) return true;
    if (seen.has(k)) continue;
    seen.add(k);
    stack.push(...(itemFor(noggin, k)?.after ?? []));
  }
  return false;
}

/**
 * Count the open, unarchived entries under `key`'s item, the way the
 * engine does when it refuses to close an item: a link counts while
 * the item it points at is open and unarchived.
 */
export function countOpenDescendants(noggin: Noggin, key: string, closing?: ReadonlySet<string>): number {
  const item = itemFor(noggin, key);
  if (!item) return 0;
  let n = 0;
  const stack = [...noggin.childrenOf(item.key)];
  while (stack.length) {
    const e = stack.pop()!;
    const it = isLinkEntry(e) ? itemFor(noggin, e.key) : e;
    if (it && it.status !== 'done' && !it.archived && !closing?.has(it.key)) n++;
    if (!isLinkEntry(e)) stack.push(...noggin.childrenOf(e.key));
  }
  return n;
}

/** Count non-link descendants of `key`'s item matching `archived`. */
export function countDescendantsByArchived(noggin: Noggin, key: string, archived: boolean): number {
  const item = itemFor(noggin, key);
  if (!item) return 0;
  let n = 0;
  const stack = [...noggin.childrenOf(item.key)];
  while (stack.length) {
    const e = stack.pop()!;
    if (isLinkEntry(e)) continue;
    if (Boolean(e.archived) === archived) n++;
    stack.push(...noggin.childrenOf(e.key));
  }
  return n;
}

/** Find a node by its outline-number path (`N.M...`). */
export function findByPath(nodes: readonly NogginNode[], path: string): NogginNode | null {
  for (const n of nodes) {
    if (n.path === path) return n;
    const f = findByPath(n.children, path);
    if (f) return f;
  }
  return null;
}

/**
 * @public
 * The {@link NogginDetailsItem} for the tree row with canonical row id
 * `id` (`NogginNode.id`, which equals `key` for every home row), or null
 * if no row matches. The item keeps the row's own key and display path,
 * so the details pane matches the tree. A link row takes its item's
 * title, state, and notes, and names that item in `linkTo`. `linkedFrom`
 * lists the other links that point at the item, and `prerequisites` /
 * `prerequisiteFor` the items it waits on and the items waiting on it.
 * `lastChangedBy` / `lastChangedAt` say who changed the item last.
 */
export function detailsItemAt(
  noggin: Noggin,
  nodes: readonly NogginNode[],
  id: string,
): NogginDetailsItem | null {
  const row = findById(nodes, id);
  if (!row) return null;
  const siblings = siblingsOfId(nodes, row.id);
  const idx = siblings.findIndex((s) => s.id === row.id);
  const itemKey = row.linkTo ?? row.key;
  const live = noggin.findByKey(itemKey);
  const linkedFrom = noggin.items
    .filter((e) => isLinkEntry(e) && e.linkTo === itemKey && e.key !== row.key)
    .map((l) => {
      const parent = l.parentKey ? itemFor(noggin, l.parentKey) : null;
      return { key: l.key, path: noggin.pathOf(l), ...(parent ? { parentTitle: parent.title } : {}) };
    });
  const related = (p: Item): NogginRelatedItem => ({
    key: p.key,
    path: noggin.pathOf(p),
    title: p.title,
    status: p.status,
    ...(p.paused ? { paused: true } : {}),
    ...(p.archived ? { archived: true } : {}),
    ...(p.status !== 'done' && prerequisitesOf(noggin, p.key).some((q) => q.status !== 'done') ? { waiting: true } : {}),
  });
  const prerequisites = prerequisitesOf(noggin, itemKey).map(related);
  const prerequisiteFor = noggin.items
    .filter((e): e is Item => !isLinkEntry(e) && (e.after ?? []).includes(itemKey))
    .map(related);
  return {
    key: row.key,
    path: row.path,
    title: row.title,
    ...(live && 'description' in live && typeof live.description === 'string' && live.description
      ? { description: live.description }
      : {}),
    status: row.status,
    ...(row.paused ? { paused: true } : {}),
    ...(row.archived ? { archived: true } : {}),
    ...(row.waiting ? { waiting: true } : {}),
    ...(prerequisites.length ? { prerequisites } : {}),
    ...(prerequisiteFor.length ? { prerequisiteFor } : {}),
    ...(live && 'attachments' in live && live.attachments?.length
      ? { attachments: live.attachments.map((a) => ({ ...a })) }
      : {}),
    history: live && 'history' in live ? [...live.history] : [],
    ...(live && 'lastChangedBy' in live && live.lastChangedBy ? { lastChangedBy: live.lastChangedBy } : {}),
    ...(live && 'lastChangedAt' in live && live.lastChangedAt ? { lastChangedAt: live.lastChangedAt } : {}),
    hasPrevSibling: idx > 0,
    hasNextSibling: idx >= 0 && idx < siblings.length - 1,
    ...(row.linkTo ? { linkTo: { key: row.linkTo, path: live ? noggin.pathOf(live) : null } } : {}),
    linkedFrom,
  };
}

/** The sibling list that contains `path`, including `path` itself. */
export function siblingsOf(nodes: readonly NogginNode[], path: string): readonly NogginNode[] {
  const segments = pathSegments(path).map((n) => n - 1);
  if (segments.length === 0) return [];
  let level: readonly NogginNode[] = nodes;
  for (let i = 0; i < segments.length - 1; i++) {
    const at = level[segments[i]];
    if (!at) return [];
    level = at.children;
  }
  return level;
}

/** Parent of `path`, or null if `path` is a root. */
export function parentOf(nodes: readonly NogginNode[], path: string): NogginNode | null {
  const segments = pathSegments(path);
  if (segments.length <= 1) return null;
  const parentPath = segments.slice(0, -1).join('.');
  return findByPath(nodes, parentPath);
}

/** Previous sibling, or null if at start. */
export function prevSibling(nodes: readonly NogginNode[], path: string): NogginNode | null {
  const sibs = siblingsOf(nodes, path);
  const idx = sibs.findIndex((s) => s.path === path);
  return idx > 0 ? sibs[idx - 1] : null;
}

/** Next sibling, or null if at end. */
export function nextSibling(nodes: readonly NogginNode[], path: string): NogginNode | null {
  const sibs = siblingsOf(nodes, path);
  const idx = sibs.findIndex((s) => s.path === path);
  return idx >= 0 && idx < sibs.length - 1 ? sibs[idx + 1] : null;
}

/** First sibling in the group containing `path`, or null. */
export function firstSibling(nodes: readonly NogginNode[], path: string): NogginNode | null {
  const sibs = siblingsOf(nodes, path);
  return sibs[0] ?? null;
}

/** Last sibling in the group containing `path`, or null. */
export function lastSibling(nodes: readonly NogginNode[], path: string): NogginNode | null {
  const sibs = siblingsOf(nodes, path);
  return sibs[sibs.length - 1] ?? null;
}
