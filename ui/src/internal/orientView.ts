// Pure projection for the Orientation view ("Orient"): separates parallel
// work into bounded streams (at most one per top-level branch, headed by the
// top-level item once it's started) plus an "Other & backlog" bucket, with
// calm Now / Next / Waiting / Recent / Paused sections for the selected stream.

import type { Item, Noggin } from '@noggin/engine';
import type { NogginNode } from '../types';
import type { AgentIdentity, ItemActivity, PlacedRowActivity } from '../activity';
import { buildNogginSlice, type NogginSliceItem, type NogginSliceNode } from '../sliceTree';
import { itemFor, prerequisitesOf } from '../treeOps';
import {
  hiddenBranchKeysOf,
  nodeMatchesSearch,
  parseHiddenStates,
  waitingGatedKeysOf,
  type CollaboratorFilter,
  type HiddenStateEntry,
} from './collaboratorFilter';
import type { AddPlace } from './QuickAddPill';
import { stateOf, type ItemState } from './StateGlyph';
import { projectHistoryEvents, resolveHistoryAgent, type HistoryEventRow } from './timelineView';

/** Age after which a quiet active or paused item/stream is marked stale. */
export const STALE_THRESHOLD_MS = 48 * 60 * 60 * 1000;

/** Sentinel stream id for work outside any active stream. */
export const BACKLOG_STREAM_ID = '__backlog__';

/** The day group an Orient stream is listed under. */
export type OrientStreamRecency = 'today' | 'yesterday' | 'recent';

/** Day groups in the order they're listed. */
export const ORIENT_RECENCIES: readonly OrientStreamRecency[] = ['today', 'yesterday', 'recent'];

export const ORIENT_RECENCY_LABEL: Readonly<Record<OrientStreamRecency, string>> = {
  today: 'Today',
  yesterday: 'Yesterday',
  recent: 'Earlier',
};

/** Local midnight (ms) at the start of `nowMs`'s day, or of the day `daysAgo` before it. */
export function startOfLocalDay(nowMs: number, daysAgo = 0): number {
  const date = new Date(nowMs);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - daysAgo);
  return date.getTime();
}

/** The day group for something that last happened at `at`, by local calendar day. */
export function orientStreamRecency(at: number, nowMs: number): OrientStreamRecency {
  if (at <= 0 || at < startOfLocalDay(nowMs, 1)) return 'recent';
  return at < startOfLocalDay(nowMs) ? 'yesterday' : 'today';
}

export interface OrientActor {
  identity: AgentIdentity;
}

export interface OrientStreamActor {
  readonly identity: AgentIdentity;
  readonly lastActivityAt: number;
}

export interface OrientNowItem {
  key: string;
  id: string;
  rootKey: string;
  path: string;
  title: string;
  state: ItemState;
  lastActivityAt: number;
  stale: boolean;
}

export interface OrientNextItem {
  key: string;
  id: string;
  rootKey: string;
  path: string;
  title: string;
  state: ItemState;
  /** Ancestor titles from top-level down to immediate parent (stripped through active scope). */
  ancestry: readonly string[];
  /** Count of unfinished, non-archived items whose prerequisites directly include this item. */
  unblocks: number;
  lastActivityAt: number;
  stale: boolean;
}

export interface OrientWaitingItem {
  key: string;
  id: string;
  rootKey: string;
  path: string;
  title: string;
  state: 'waiting';
  ancestry: readonly string[];
  /** Its unfinished prerequisites. */
  waitingOn: readonly { key: string; path: string; title: string }[];
  lastActivityAt: number;
}

export interface OrientRecentItem {
  key: string;
  id: string;
  rootKey: string;
  path: string;
  title: string;
  state: ItemState;
  ancestry: readonly string[];
  timestamp: string;
  timestampMs: number;
}

export interface OrientPausedItem {
  key: string;
  id: string;
  rootKey: string;
  path: string;
  title: string;
  state: 'paused';
  ancestry: readonly string[];
  lastActivityAt: number;
  stale: boolean;
}

export interface OrientStream {
  /** Stable identifier (the anchor node's key). */
  id: string;
  /** Owning top-level root key. */
  rootKey: string;
  /** Key of the item that heads the stream. See {@link resolveStreamAnchor}. */
  anchorKey: string;
  /** Canonical row id of the anchor node. */
  anchorId: string;
  /** Display path of the anchor node. */
  anchorPath: string;
  /** Headline title for the roster row. */
  title: string;
  /** State glyph shown in the roster row. */
  state: ItemState;
  /** True when nothing in the stream is active and it's listed because of what was just finished. */
  finished: boolean;
  /** What the whole stream is labeled, which can differ from `state`. See {@link streamRole}. */
  role: OrientRole;
  /** Most recent activity timestamp across items in this stream, or when a finished one finished. */
  lastActivityAt: number;
  /** The day group for `lastActivityAt`. */
  recency: OrientStreamRecency;
  /** True when the stream has had no activity for >= STALE_THRESHOLD_MS. */
  stale: boolean;
  /** Distinct collaborators active/attributed in this stream, newest first. */
  actors: OrientStreamActor[];
  /** Focal active items inside this stream, newest first. */
  now: OrientNowItem[];
  /** Next actionable items inside this stream: closest to its active work first, then unblockers -> ready -> drafts. */
  next: OrientNextItem[];
  /** Highest waiting heads inside this stream. */
  waiting: OrientWaitingItem[];
  /** Every finished item inside this stream, latest change first. */
  recent: OrientRecentItem[];
  /** Highest paused heads inside this stream. */
  paused: OrientPausedItem[];
  /** Every item that belongs to this stream, whether or not it's listed. */
  itemKeys: ReadonlySet<string>;
}

export interface OrientBacklog {
  /** Count of items in `next` (used in the roster summary). */
  nextCount: number;
  /** Count of items in `waiting` (used in the roster summary). */
  waitingCount: number;
  /** Count of items in `paused` (used in the roster summary). */
  pausedCount: number;
  /** Actionable next items outside active streams. */
  next: OrientNextItem[];
  /** Waiting heads outside active streams. */
  waiting: OrientWaitingItem[];
  /** Every finished item outside active streams, latest change first. */
  recent: OrientRecentItem[];
  /** Paused heads outside active streams. */
  paused: OrientPausedItem[];
}

export interface OrientScopedStage {
  key: string;
  title: string;
  now: OrientNowItem[];
  next: OrientNextItem[];
  waiting: OrientWaitingItem[];
  recent: OrientRecentItem[];
  paused: OrientPausedItem[];
}

export type OrientRole = 'now' | 'next' | 'waiting' | 'recent' | 'paused';

export const ORIENT_ROLE_LABEL: Readonly<Record<OrientRole, string>> = {
  now: 'Active',
  next: 'Next',
  waiting: 'Waiting',
  recent: 'Done',
  paused: 'Paused',
};

const ORIENT_ROLE_RANK: Readonly<Record<OrientRole, number>> = {
  now: 0,
  next: 1,
  waiting: 2,
  recent: 3,
  paused: 4,
};

export interface OrientGutterRow {
  /** Stable React key (`member:<key>`, `scaffold:<keys>`, `collapsed:<role>`, or `adding:<place>:<key>`). */
  readonly id: string;
  /** `collapsed` stands in for every row of a collapsed role; `adding` is where the user is typing a new item. */
  readonly kind: 'member' | 'scaffold' | 'collapsed' | 'adding';
  /** 0-based nesting depth inside the Focus Stage tree. */
  readonly depth: number;
  /** For each ancestor depth `0..depth-2`, true when the vertical rail under that ancestor continues below this row. */
  readonly continues: readonly boolean[];
  /** True when this row is the last sibling under its parent. */
  readonly isLastChild: boolean;
  /** True when this row has child rows rendered directly beneath it. */
  readonly hasChildren: boolean;
  /** Role of this member item or collapsed group, or `null` for dimmed ancestor scaffolds. */
  readonly role: OrientRole | null;
  /** Gutter label printed in the left margin (`null` when suppressed as a repeat or on a scaffold). */
  readonly gutterRole: OrientRole | null;
  /** True when this depth-0 row begins a new role band and should receive extra top spacing. */
  readonly gapTop: boolean;
  /** True when this depth-0 row starts a new unrelated root inside the same role band. */
  readonly rootSep: boolean;
  /** Present when `kind === 'member'`. */
  readonly item?: NogginSliceItem;
  /** Present when `kind === 'scaffold'`. */
  readonly chain?: readonly NogginSliceItem[];
}

export interface BuildOrientGutterRowsInput {
  readonly nodes: readonly NogginNode[];
  readonly now: readonly OrientNowItem[];
  readonly next: readonly OrientNextItem[];
  readonly waiting: readonly OrientWaitingItem[];
  readonly recent: readonly OrientRecentItem[];
  readonly paused: readonly OrientPausedItem[];
  readonly scopedKey: string | null;
  /** Already displayed as the stream's first row, even when nested under a context parent. */
  readonly streamAnchorKey?: string;
  /** Roles whose items are replaced by a single `collapsed` row. */
  readonly collapsedRoles?: ReadonlySet<OrientRole>;
  /** Items that never share a compacted ancestor row. */
  readonly ownRowKeys?: ReadonlySet<string>;
}

/**
 * Combine a stage's Now, Next, Waiting, Recent, and Paused items into a single
 * unified hierarchy with left-margin role labels. Sibling subtrees are ordered
 * by `(minRoleRank, maxRoleRank)` so the gutter scans smoothly Now -> Next ->
 * Waiting -> Recent -> Paused while keeping parent-child relationships intact.
 *
 * A collapsed role's `collapsed` row sits where its first item was. Its items
 * are dropped, except those with visible descendants, which become scaffolds.
 */
export function buildOrientGutterRows({
  nodes,
  now,
  next,
  waiting,
  recent,
  paused,
  scopedKey,
  streamAnchorKey,
  collapsedRoles,
  ownRowKeys,
}: BuildOrientGutterRowsInput): OrientGutterRow[] {
  const roleByKey = new Map<string, OrientRole>();
  const activityByKey = new Map<string, number>();

  for (const item of now) {
    roleByKey.set(item.key, 'now');
    activityByKey.set(item.key, item.lastActivityAt);
  }
  for (const item of next) {
    if (!roleByKey.has(item.key)) roleByKey.set(item.key, 'next');
    if (!activityByKey.has(item.key)) activityByKey.set(item.key, item.lastActivityAt);
  }
  for (const item of waiting) {
    if (!roleByKey.has(item.key)) roleByKey.set(item.key, 'waiting');
    if (!activityByKey.has(item.key)) activityByKey.set(item.key, item.lastActivityAt);
  }
  for (const item of recent) {
    if (!roleByKey.has(item.key)) roleByKey.set(item.key, 'recent');
    if (!activityByKey.has(item.key)) activityByKey.set(item.key, item.timestampMs);
  }
  for (const item of paused) {
    if (!roleByKey.has(item.key)) roleByKey.set(item.key, 'paused');
    if (!activityByKey.has(item.key)) activityByKey.set(item.key, item.lastActivityAt);
  }

  if (streamAnchorKey) roleByKey.delete(streamAnchorKey);
  if (roleByKey.size === 0) return [];

  const outlineOrder = new Map<string, number>();
  let orderCounter = 0;
  const indexOutline = (list: readonly NogginNode[]) => {
    for (const node of list) {
      if (typeof node.linkTo === 'string') continue;
      outlineOrder.set(node.key, orderCounter++);
      indexOutline(node.children);
    }
  };
  indexOutline(nodes);

  interface SubtreeStats {
    minRole: number;
    maxRole: number;
    latestAt: number;
    firstOutline: number;
  }

  const statsCache = new WeakMap<NogginSliceNode, SubtreeStats>();
  const statsOf = (node: NogginSliceNode): SubtreeStats => {
    const cached = statsCache.get(node);
    if (cached) return cached;

    let minRole = Infinity;
    let maxRole = -1;
    let latestAt = 0;
    let firstOutline = Infinity;

    if (node.kind === 'member') {
      const role = roleByKey.get(node.item.key);
      if (role) {
        const rank = ORIENT_ROLE_RANK[role];
        minRole = rank;
        maxRole = rank;
      }
      latestAt = activityByKey.get(node.item.key) ?? 0;
      firstOutline = outlineOrder.get(node.item.key) ?? Infinity;
    } else {
      for (const seg of node.items) {
        const ord = outlineOrder.get(seg.key);
        if (ord !== undefined && ord < firstOutline) firstOutline = ord;
      }
    }

    for (const child of node.children) {
      const cs = statsOf(child);
      if (cs.minRole < minRole) minRole = cs.minRole;
      if (cs.maxRole > maxRole) maxRole = cs.maxRole;
      if (cs.latestAt > latestAt) latestAt = cs.latestAt;
      if (cs.firstOutline < firstOutline) firstOutline = cs.firstOutline;
    }

    const res: SubtreeStats = { minRole, maxRole, latestAt, firstOutline };
    statsCache.set(node, res);
    return res;
  };

  const sortSiblings = (a: NogginSliceNode, b: NogginSliceNode): number => {
    const sa = statsOf(a);
    const sb = statsOf(b);
    if (sa.minRole !== sb.minRole) return sa.minRole - sb.minRole;
    if (sa.maxRole !== sb.maxRole) return sa.maxRole - sb.maxRole;
    // Order pure Now and pure Recent siblings newest-first; keep Next/Waiting/Paused in outline order.
    if (
      (sa.minRole === ORIENT_ROLE_RANK.now && sa.maxRole === ORIENT_ROLE_RANK.now)
      || (sa.minRole === ORIENT_ROLE_RANK.recent && sa.maxRole === ORIENT_ROLE_RANK.recent)
    ) {
      if (sb.latestAt !== sa.latestAt) return sb.latestAt - sa.latestAt;
    }
    return sa.firstOutline - sb.firstOutline;
  };

  let forest = buildNogginSlice(nodes, new Set(roleByKey.keys()), {
    scopedKey,
    sortSiblings,
    ownRowKeys,
  });

  // Position of every item in the fully expanded tree, so collapsing a role
  // never reorders the rows that stay.
  const expandedOrder = new Map<string, number>();
  const expandedOrderOf = (node: NogginSliceNode): number =>
    expandedOrder.get((node.kind === 'member' ? node.item : node.items[0]!).key) ?? Infinity;
  const pendingCollapsed: { role: OrientRole; at: number }[] = [];
  if (collapsedRoles && collapsedRoles.size > 0) {
    const placed = new Set<OrientRole>();
    const indexExpanded = (list: readonly NogginSliceNode[]) => {
      for (const node of list) {
        for (const item of node.kind === 'member' ? [node.item] : node.items) {
          const at = expandedOrder.size;
          expandedOrder.set(item.key, at);
          const role = roleByKey.get(item.key);
          if (role && collapsedRoles.has(role) && !placed.has(role)) {
            placed.add(role);
            pendingCollapsed.push({ role, at });
          }
        }
        indexExpanded(node.children);
      }
    };
    indexExpanded(forest);
    const visibleKeys = new Set<string>();
    for (const [key, role] of roleByKey) {
      if (!collapsedRoles.has(role)) visibleKeys.add(key);
    }
    forest = buildNogginSlice(nodes, visibleKeys, {
      scopedKey,
      sortSiblings: (a, b) => expandedOrderOf(a) - expandedOrderOf(b),
      ownRowKeys,
    });
  }

  const firstMemberRoleOf = (node: NogginSliceNode): OrientRole | null => {
    if (node.kind === 'member') return roleByKey.get(node.item.key) ?? null;
    for (const child of node.children) {
      const found = firstMemberRoleOf(child);
      if (found) return found;
    }
    return null;
  };

  const rows: OrientGutterRow[] = [];
  let prevRole: OrientRole | null = null;
  let prevWasIndented = false;

  // Emit the collapsed roles that come before the row about to be added, at
  // that row's depth so the tree lines around it stay connected.
  const placeCollapsed = (before: number, depth: number, continues: readonly boolean[]) => {
    while (pendingCollapsed.length > 0 && pendingCollapsed[0]!.at <= before) {
      const { role } = pendingCollapsed.shift()!;
      rows.push({
        id: `collapsed:${role}`,
        kind: 'collapsed',
        depth,
        continues,
        isLastChild: false,
        hasChildren: false,
        role,
        gutterRole: role,
        gapTop: depth === 0 && rows.length > 0 && rows[rows.length - 1]!.kind !== 'collapsed',
        rootSep: false,
      });
      prevRole = role;
      prevWasIndented = false;
    }
  };

  const flatten = (
    list: readonly NogginSliceNode[],
    depth: number,
    continues: readonly boolean[],
  ) => {
    for (let i = 0; i < list.length; i++) {
      const node = list[i]!;
      const isLastChild = i === list.length - 1;
      const hasChildren = node.children.length > 0;
      const isRoot = depth === 0;
      const childContinues = isRoot ? [] : [...continues, !isLastChild];
      placeCollapsed(expandedOrderOf(node), depth, continues);
      const hadRows = rows.length > 0;

      if (node.kind === 'scaffold') {
        const chain = node.items.filter((item) => item.key !== streamAnchorKey);
        if (!chain.length) {
          flatten(node.children, depth, continues);
          continue;
        }
        const incomingRole = firstMemberRoleOf(node);
        const roleSwitch = Boolean(hadRows && isRoot && prevRole !== null && incomingRole !== null && incomingRole !== prevRole);
        const rootSep = Boolean(hadRows && isRoot && !roleSwitch && prevWasIndented);
        rows.push({
          id: `scaffold:${chain.map((s) => s.key).join('>')}`,
          kind: 'scaffold',
          depth,
          continues,
          isLastChild,
          hasChildren,
          role: null,
          gutterRole: null,
          gapTop: roleSwitch,
          rootSep,
          chain,
        });
        prevWasIndented = depth > 0;
        if (hasChildren) {
          flatten(node.children, depth + 1, childContinues);
        }
        continue;
      }

      const role = roleByKey.get(node.item.key) ?? null;
      const isNewRole = role !== null && role !== prevRole;
      const gapTop = Boolean(hadRows && isRoot && isNewRole);
      const rootSep = Boolean(hadRows && isRoot && !gapTop && prevWasIndented);

      rows.push({
        id: `member:${node.item.key}`,
        kind: 'member',
        depth,
        continues,
        isLastChild,
        hasChildren,
        role,
        gutterRole: isNewRole ? role : null,
        gapTop,
        rootSep,
        item: node.item,
      });

      if (role !== null) prevRole = role;
      prevWasIndented = depth > 0;

      if (hasChildren) {
        flatten(node.children, depth + 1, childContinues);
      }
    }
  };

  const baseDepth = streamAnchorKey && scopedKey === streamAnchorKey ? 1 : 0;
  flatten(forest, baseDepth, []);
  placeCollapsed(Infinity, baseDepth, []);
  return rows;
}

/**
 * Put an `adding` row in or beside an item's row, joined up to the tree lines
 * around it. Uses `fromKey`'s row when the item the new one goes beside has
 * none here, and leaves the rows alone when neither does.
 */
export function withAddingRow(
  rows: readonly OrientGutterRow[],
  { parentKey, beforeKey, afterKey }: AddPlace,
  fromKey: string,
): readonly OrientGutterRow[] {
  const indexOf = (key: string | null | undefined) => rows.findIndex((row) =>
    row.item?.key === key || row.chain?.some((item) => item.key === key));
  const anchorKey = beforeKey ?? afterKey ?? parentKey;
  let at = indexOf(anchorKey);
  if (at < 0) at = indexOf(fromKey);
  if (at < 0) return rows;

  const anchor = rows[at]!;
  const row = {
    id: `adding:${beforeKey ? 'before' : afterKey ? 'after' : 'into'}:${anchorKey}`,
    kind: 'adding',
    hasChildren: false,
    role: null,
    gutterRole: null,
    gapTop: false,
    rootSep: false,
  } as const;

  if (beforeKey) {
    return [
      ...rows.slice(0, at),
      {
        ...row,
        depth: anchor.depth,
        continues: anchor.continues,
        isLastChild: false,
        gapTop: anchor.gapTop,
        rootSep: anchor.rootSep,
      },
      { ...anchor, gapTop: false, rootSep: false },
      ...rows.slice(at + 1),
    ];
  }

  // A compacted row's later items are inside its first, so what goes beside them is too.
  const isInside = !afterKey || (anchor.chain?.findIndex((item) => item.key === anchorKey) ?? 0) > 0;
  const depth = isInside ? anchor.depth + 1 : anchor.depth;
  let end = at + 1;
  while (end < rows.length && rows[end]!.depth > anchor.depth) end += 1;
  const above = rows.slice(at, end).map((r, i): OrientGutterRow => {
    if (i === 0 && isInside) return { ...r, hasChildren: true };
    if (r.depth === depth) return { ...r, isLastChild: false };
    return { ...r, continues: r.continues.map((c, level) => c || level === depth - 1) };
  });
  return [
    ...rows.slice(0, at),
    ...above,
    {
      ...row,
      depth,
      continues: !isInside ? anchor.continues : anchor.depth === 0 ? [] : [...anchor.continues, !anchor.isLastChild],
      isLastChild: isInside || anchor.isLastChild,
    },
    ...rows.slice(end),
  ];
}

export interface OrientProjection {
  /** Active work streams (at most one per top-level root), sorted newest-activity-first. */
  streams: OrientStream[];
  /** Work outside any active stream's anchor subtree. */
  backlog: OrientBacklog;
  /** True when backlog has at least one item in next, waiting, recent, or paused. */
  hasBacklog: boolean;
  /** Present when an explicit item-scope filter (`options.scopedKey`) is active. */
  scoped: OrientScopedStage | null;
  /** True for items the user's filters, search, or item scope leave out of the view. */
  isFilteredOut: (key: string) => boolean;
}

export interface ProjectOrientationOptions {
  now?: number;
  hiddenStates?: readonly HiddenStateEntry[];
  collaborator?: CollaboratorFilter | null;
  scopedKey?: string | null;
  search?: string;
  /** Items with a card, and when (ms) each one's newest card was posted. */
  cardTimes?: ReadonlyMap<string, number>;
}

/** The items that have a card. */
export interface CardItemKeys {
  has(itemKey: string): boolean;
}

const NO_CARDS: ReadonlyMap<string, number> = new Map();

function parseMs(ts: string | undefined): number {
  if (!ts) return 0;
  const ms = Date.parse(ts);
  return Number.isFinite(ms) ? ms : 0;
}

function itemLastActivity(
  noggin: Noggin,
  item: Item | null | undefined,
): { at: number; actor?: OrientActor } {
  if (!item) return { at: 0 };

  let bestAt = parseMs(item.lastChangedAt);
  let bestBy = item.lastChangedBy;

  if (Array.isArray(item.history)) {
    for (let i = item.history.length - 1; i >= 0; i--) {
      const entry = item.history[i]!;
      const ms = parseMs(entry.timestamp);
      if (ms > bestAt) {
        bestAt = ms;
        bestBy = entry.by ?? bestBy;
      }
      if (!bestBy && entry.by && ms === bestAt) {
        bestBy = entry.by;
      }
    }
  }

  if (bestAt === 0) {
    bestAt = parseMs(item.createdAt);
    bestBy = bestBy ?? item.createdBy;
  }

  const identity = resolveHistoryAgent(noggin, bestBy);
  return {
    at: bestAt,
    ...(identity ? { actor: { identity } } : {}),
  };
}

/** Compact relative age string (`now`, `2m`, `3h`, `4d`, `2w`). */
export function formatCompactAge(timestampMs: number, nowMs: number): string {
  if (!timestampMs || timestampMs <= 0) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) return 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 14) return `${diffDay}d`;
  return `${Math.floor(diffDay / 7)}w`;
}

/** Format an ancestry breadcrumb, stripping ancestors up through the active scope node. */
export function formatAncestryEyebrow(
  ancestry: readonly string[],
  stripCount = 0,
): string {
  const parts = stripCount > 0 ? ancestry.slice(stripCount) : ancestry;
  return parts.join(' › ');
}

function lowestCommonAncestorKey(
  leafKeys: readonly string[],
  ancestorKeysByKey: ReadonlyMap<string, readonly string[]>,
): string {
  if (leafKeys.length === 1) return leafKeys[0]!;
  const paths = leafKeys.map((k) => [...(ancestorKeysByKey.get(k) ?? []), k]);
  const first = paths[0]!;
  let commonDepth = 0;
  while (commonDepth < first.length) {
    const candidate = first[commonDepth]!;
    if (paths.every((p) => p[commonDepth] === candidate)) {
      commonDepth += 1;
    } else {
      break;
    }
  }
  return first[Math.max(0, commonDepth - 1)]!;
}

/**
 * The item that heads the stream for one top-level branch (at most one stream
 * per branch). A root that's been started heads everything in it. Until then
 * it's only a group, so the heading is the direct child that holds all the
 * active work, or the root when the work is spread over several.
 */
function resolveStreamAnchor(
  root: NogginNode,
  activeLeafKeys: readonly string[],
  canonicalByKey: ReadonlyMap<string, NogginNode>,
  ancestorKeysByKey: ReadonlyMap<string, readonly string[]>,
  hiddenBranchKeys: ReadonlySet<string>,
): NogginNode {
  const rootState = stateOf(root);
  if (rootState === 'in_progress') return root;
  // A done root can still have work in progress, such as a follow-up added later.
  if (rootState === 'done' && findActiveLeaves(root, NO_CARDS, hiddenBranchKeys).length > 0) return root;

  const lcaKey = lowestCommonAncestorKey(activeLeafKeys, ancestorKeysByKey);
  const childKey = [...(ancestorKeysByKey.get(lcaKey) ?? []), lcaKey][1];
  return (childKey ? canonicalByKey.get(childKey) : undefined) ?? root;
}

/**
 * Whether an item is active in its own right. An item with a card is, whatever
 * its state: someone is working on it or needs an answer about it. Otherwise
 * it has to be in progress, with something left to do that isn't paused.
 * `cardsOnly` is for items inside paused work, where only a card counts.
 */
function isActiveItem(
  node: NogginNode,
  { hasCard, cardsOnly, childActive, hiddenBranchKeys }: {
    hasCard: boolean;
    cardsOnly: boolean;
    childActive: boolean;
    hiddenBranchKeys: ReadonlySet<string>;
  },
): boolean {
  if (hasCard) return true;
  if (cardsOnly || stateOf(node) !== 'in_progress') return false;
  if (childActive) return true;

  let open = 0;
  let openPaused = 0;
  const countOpen = (kids: readonly NogginNode[]) => {
    for (const k of kids) {
      if (typeof k.linkTo === 'string' || hiddenBranchKeys.has(k.key)) continue;
      const kst = stateOf(k);
      if (kst === 'archived' || kst === 'done') continue;
      open += 1;
      if (kst === 'paused') openPaused += 1;
      countOpen(k.children);
    }
  };
  countOpen(node.children);
  return open === 0 || openPaused < open;
}

/**
 * The deepest active items inside `root`. Paused boundaries and
 * `hiddenBranchKeys` apply; search and collaborator filters don't.
 */
function findActiveLeaves(
  root: NogginNode,
  cards: CardItemKeys,
  hiddenBranchKeys: ReadonlySet<string>,
): string[] {
  const keys: string[] = [];
  const walk = (list: readonly NogginNode[], cardsOnly: boolean): boolean => {
    let anyActive = false;
    for (const node of list) {
      if (typeof node.linkTo === 'string' || hiddenBranchKeys.has(node.key)) continue;
      const st = stateOf(node);
      if (st === 'archived') continue;
      const childActive = walk(node.children, cardsOnly || st === 'paused');
      const hasCard = cards.has(node.key);
      const selfActive = isActiveItem(node, { hasCard, cardsOnly, childActive, hiddenBranchKeys });
      if (selfActive || childActive) anyActive = true;
      if (selfActive && !childActive) keys.push(node.key);
    }
    return anyActive;
  };
  walk([root], false);
  return keys;
}

/**
 * What a stream is labeled, from its heading item: Active when anything in it
 * is; otherwise Next when something could be started, Waiting when something is
 * waiting, Paused when everything left is paused, or Done when nothing is left.
 * Filters don't change it.
 */
function streamRole(
  anchor: NogginNode,
  finished: boolean,
  hiddenBranchKeys: ReadonlySet<string>,
): OrientRole {
  if (!finished) return 'now';
  const whatsLeft = (node: NogginNode): 'next' | 'waiting' | 'paused' | null => {
    if (typeof node.linkTo === 'string' || hiddenBranchKeys.has(node.key)) return null;
    const st = stateOf(node);
    if (st === 'archived' || st === 'done') return null;
    if (st === 'paused') return 'paused';
    const inside = node.children.map(whatsLeft);
    const ownRole = st === 'waiting' ? 'waiting' : 'next';
    // Nothing inside a waiting item can be started yet.
    if (inside.includes('next')) return ownRole;
    if (inside.includes('waiting')) return 'waiting';
    return inside.includes('paused') ? 'paused' : ownRole;
  };
  return whatsLeft(anchor) ?? 'recent';
}

interface Finish {
  readonly key: string;
  readonly at: number;
}

/**
 * The done items inside `root` that were finished at or after `since`, by when
 * they were finished rather than last touched. Paused and archived work is left out.
 */
function finishesSince(
  noggin: Noggin,
  root: NogginNode,
  since: number,
  hiddenBranchKeys: ReadonlySet<string>,
): Finish[] {
  const out: Finish[] = [];
  const walk = (node: NogginNode) => {
    if (typeof node.linkTo === 'string' || hiddenBranchKeys.has(node.key)) return;
    const st = stateOf(node);
    if (st === 'archived' || st === 'paused') return;
    if (st === 'done') {
      const entry = itemFor(noggin, node.key)?.history?.filter((e) => e.kind === 'status' && e.to === 'done').at(-1);
      const at = parseMs(entry?.timestamp);
      if (at >= since) out.push({ key: node.key, at });
    }
    node.children.forEach(walk);
  };
  walk(root);
  return out;
}

const EMPTY_HIDDEN_BRANCH_KEYS: ReadonlySet<string> = new Set();

/**
 * Return the canonical item keys that anchor active work streams in `nodes`.
 * Uses the exact same anchor resolution as {@link projectOrientation},
 * which also lists streams that just finished.
 */
export function activeStreamAnchorKeys(
  nodes: readonly NogginNode[],
  cards: CardItemKeys = NO_CARDS,
  hiddenBranchKeys: ReadonlySet<string> = EMPTY_HIDDEN_BRANCH_KEYS,
): Set<string> {
  const canonicalByKey = new Map<string, NogginNode>();
  const ancestorKeysByKey = new Map<string, readonly string[]>();

  const index = (list: readonly NogginNode[], ancestorKeys: readonly string[]) => {
    for (const node of list) {
      if (typeof node.linkTo === 'string') continue;
      canonicalByKey.set(node.key, node);
      ancestorKeysByKey.set(node.key, ancestorKeys);
      index(node.children, [...ancestorKeys, node.key]);
    }
  };
  index(nodes, []);

  const anchors = new Set<string>();
  for (const root of nodes) {
    if (typeof root.linkTo === 'string' || hiddenBranchKeys.has(root.key)) continue;
    const leaves = findActiveLeaves(root, cards, hiddenBranchKeys);
    if (leaves.length === 0) continue;
    const anchor = resolveStreamAnchor(
      root,
      leaves,
      canonicalByKey,
      ancestorKeysByKey,
      hiddenBranchKeys,
    );
    anchors.add(anchor.key);
  }
  return anchors;
}

export function projectOrientation(
  noggin: Noggin,
  nodes: readonly NogginNode[],
  options: ProjectOrientationOptions = {},
): OrientProjection {
  const nowMs = options.now ?? Date.now();
  const { hiddenItems, hiddenBranches } = parseHiddenStates(options.hiddenStates);
  const hiddenBranchKeys = hiddenBranchKeysOf(nodes, hiddenBranches);
  const collaborator = options.collaborator ?? null;
  const term = (options.search ?? '').trim().toLowerCase();
  const cardTimes = options.cardTimes ?? NO_CARDS;

  const canonicalByKey = new Map<string, NogginNode>();
  const rootKeyByKey = new Map<string, string>();
  const ancestryByKey = new Map<string, readonly string[]>();
  const ancestorKeysByKey = new Map<string, readonly string[]>();
  const subtreeKeysByKey = new Map<string, Set<string>>();
  const insidePausedBranch = new Set<string>();
  const insideWaitingBranch = new Set<string>();

  const indexTree = (
    list: readonly NogginNode[],
    rootKey: string | null,
    ancestors: readonly string[],
    ancestorKeys: readonly string[],
    underPaused: boolean,
    underWaiting: boolean,
  ): string[] => {
    const collected: string[] = [];
    for (const node of list) {
      if (typeof node.linkTo === 'string') continue;
      const myRoot = rootKey ?? node.key;
      const st = stateOf(node);
      const isPaused = st === 'paused';
      const isWaiting = st === 'waiting';
      if (underPaused) insidePausedBranch.add(node.key);
      if (underWaiting && !underPaused && st !== 'archived') insideWaitingBranch.add(node.key);
      canonicalByKey.set(node.key, node);
      rootKeyByKey.set(node.key, myRoot);
      ancestryByKey.set(node.key, ancestors);
      ancestorKeysByKey.set(node.key, ancestorKeys);
      const descKeys = indexTree(
        node.children,
        myRoot,
        [...ancestors, node.title || '(untitled)'],
        [...ancestorKeys, node.key],
        underPaused || isPaused,
        (underWaiting || isWaiting) && !underPaused && !isPaused && st !== 'archived',
      );
      const sub = new Set<string>([node.key, ...descKeys]);
      subtreeKeysByKey.set(node.key, sub);
      collected.push(node.key, ...descKeys);
    }
    return collected;
  };
  indexTree(nodes, null, [], [], false, false);

  // Direct unblocking counts across unfinished, non-archived items.
  const unblocksCount = new Map<string, number>();
  for (const [key, node] of canonicalByKey.entries()) {
    const st = stateOf(node);
    if (st === 'done' || st === 'archived') continue;
    const item = itemFor(noggin, key);
    if (!item?.after?.length) continue;
    for (const prereqKey of item.after) {
      const prereqNode = canonicalByKey.get(prereqKey);
      if (!prereqNode) continue;
      const prereqState = stateOf(prereqNode);
      if (prereqState === 'done' || prereqState === 'archived') continue;
      unblocksCount.set(prereqKey, (unblocksCount.get(prereqKey) ?? 0) + 1);
    }
  }

  const allEvents = projectHistoryEvents(noggin);
  const matchesCollab = (key: string) => !collaborator || collaborator.hasItem(key);
  const matchesSearch = (node: NogginNode) => nodeMatchesSearch(node, term);
  const isStale = (at: number) => at > 0 && (nowMs - at) >= STALE_THRESHOLD_MS;

  const scopedKeys = options.scopedKey ? subtreeKeysByKey.get(options.scopedKey) : undefined;
  const waitingGatedKeys = hiddenItems.has('waiting') ? waitingGatedKeysOf(nodes) : null;
  const isFilteredOut = (key: string): boolean => {
    const node = canonicalByKey.get(key);
    if (!node || term) return true;
    return hiddenBranchKeys.has(key)
      || hiddenItems.has(stateOf(node))
      || Boolean(waitingGatedKeys?.has(key))
      || !matchesCollab(key)
      || Boolean(scopedKeys && !scopedKeys.has(key));
  };

  // Shared section builders for any key predicate (a stream subtree, backlog, or explicit scope).
  const collectFocalNow = (
    containerNodes: readonly NogginNode[],
    allowSearchViaAncestor: boolean,
    initialAncestorSearchMatch = false,
    { respectPausedBoundary = true, cardsOnly: initialCardsOnly = false } = {},
  ): OrientNowItem[] => {
    if (hiddenItems.has('in_progress')) return [];
    const out: OrientNowItem[] = [];

    const walk = (
      list: readonly NogginNode[],
      ancestorSearchMatch: boolean,
      cardsOnly: boolean,
    ): boolean => {
      let anyActive = false;
      for (const node of list) {
        if (typeof node.linkTo === 'string') continue;
        if (hiddenBranchKeys.has(node.key)) continue;
        const st = stateOf(node);
        if (st === 'archived') continue;

        const searchHit = ancestorSearchMatch || matchesSearch(node);
        const childActive = walk(
          node.children,
          allowSearchViaAncestor && searchHit,
          cardsOnly || (respectPausedBoundary && st === 'paused'),
        );
        const selfActive = isActiveItem(node, {
          hasCard: cardTimes.has(node.key),
          cardsOnly,
          childActive,
          hiddenBranchKeys,
        });
        if (selfActive || childActive) anyActive = true;

        if (selfActive && !childActive && matchesCollab(node.key) && searchHit) {
          const rawItem = itemFor(noggin, node.key);
          const lastActivityAt = Math.max(
            itemLastActivity(noggin, rawItem).at,
            cardTimes.get(node.key) ?? 0,
          );
          out.push({
            key: node.key,
            id: node.id,
            rootKey: rootKeyByKey.get(node.key) ?? node.key,
            path: node.path,
            title: node.title || '(untitled)',
            state: st,
            lastActivityAt,
            stale: isStale(lastActivityAt),
          });
        }
      }
      return anyActive;
    };

    walk(containerNodes, initialAncestorSearchMatch, initialCardsOnly);
    out.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    return out;
  };

  const collectNext = ({
    inSet,
    excludeKeys,
    workKeys = [],
    stripDepth,
    ancestorSearchHit,
    respectPausedOff = false,
  }: {
    inSet: (key: string) => boolean;
    excludeKeys: ReadonlySet<string>;
    /** Where the work is. Items closest to it in the tree come first. */
    workKeys?: Iterable<string>;
    stripDepth: number;
    ancestorSearchHit: boolean;
    respectPausedOff?: boolean;
  }): OrientNextItem[] => {
    interface Candidate {
      item: OrientNextItem;
      closeness: number;
      rank: 0 | 1 | 2; // 0 = bottleneck ready, 1 = plain ready, 2 = draft
      order: number;
    }

    const lineageOf = (key: string) => [...(ancestorKeysByKey.get(key) ?? []), key];
    const workLineages = Array.from(workKeys, lineageOf);
    /** How many levels of the tree an item shares with the nearest work. */
    const closenessOf = (key: string): number => {
      const lineage = lineageOf(key);
      return Math.max(0, ...workLineages.map((work) => {
        const split = lineage.findIndex((k, depth) => k !== work[depth]);
        return split < 0 ? lineage.length : split;
      }));
    };

    const hasEligibleNextDescendant = (node: NogginNode): boolean => {
      for (const child of node.children) {
        if (typeof child.linkTo === 'string' || hiddenBranchKeys.has(child.key)) continue;
        const st = stateOf(child);
        if (st === 'archived') continue;
        if (inSet(child.key) && !excludeKeys.has(child.key) && (st === 'ready' || st === 'draft') && !hiddenItems.has(st)) {
          return true;
        }
        if (hasEligibleNextDescendant(child)) return true;
      }
      return false;
    };

    const chosen: Candidate[] = [];

    for (const [key, node] of canonicalByKey.entries()) {
      if (!inSet(key) || excludeKeys.has(key) || hiddenBranchKeys.has(key)) continue;
      if (!respectPausedOff && insidePausedBranch.has(key)) continue;
      if (!respectPausedOff && insideWaitingBranch.has(key)) continue;
      const st = stateOf(node);
      if (st !== 'ready' && st !== 'draft') continue;
      if (hiddenItems.has(st)) continue;
      if (!matchesCollab(key)) continue;
      if (!ancestorSearchHit && !matchesSearch(node)) continue;

      const unblocks = unblocksCount.get(key) ?? 0;
      const isContainerWithNextKids = st === 'ready' && unblocks === 0 && hasEligibleNextDescendant(node);
      if (isContainerWithNextKids) continue;

      // Collapse nested draft subtrees (e.g. "Future plans" -> 5 sub-drafts) to
      // their highest draft head, mirroring how Paused surfaces paused heads.
      if (st === 'draft' && unblocks === 0) {
        const ancKeys = ancestorKeysByKey.get(key) ?? [];
        const relevantAncKeys = stripDepth > 0 ? ancKeys.slice(stripDepth) : ancKeys;
        const hasDraftHeadAbove = relevantAncKeys.some((ancKey) => {
          if (!inSet(ancKey) || excludeKeys.has(ancKey)) return false;
          const ancNode = canonicalByKey.get(ancKey);
          return Boolean(
            ancNode
            && stateOf(ancNode) === 'draft'
            && !hiddenItems.has('draft')
            && matchesCollab(ancKey)
            && (ancestorSearchHit || matchesSearch(ancNode)),
          );
        });
        if (hasDraftHeadAbove) continue;
      }

      const rawItem = itemFor(noggin, key);
      const act = itemLastActivity(noggin, rawItem);
      const fullAncestry = ancestryByKey.get(key) ?? [];
      const item: OrientNextItem = {
        key,
        id: node.id,
        rootKey: rootKeyByKey.get(key) ?? key,
        path: node.path,
        title: node.title || '(untitled)',
        state: st,
        ancestry: stripDepth > 0 ? fullAncestry.slice(stripDepth) : fullAncestry,
        unblocks,
        lastActivityAt: act.at,
        stale: false,
      };
      chosen.push({
        item,
        closeness: closenessOf(key),
        rank: st === 'draft' ? 2 : unblocks > 0 ? 0 : 1,
        order: chosen.length,
      });
    }

    chosen.sort((a, b) => {
      if (a.closeness !== b.closeness) return b.closeness - a.closeness;
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.rank === 0 && b.item.unblocks !== a.item.unblocks) {
        return b.item.unblocks - a.item.unblocks;
      }
      return a.order - b.order;
    });
    return chosen.map((c) => c.item);
  };

  const collectWaiting = ({
    inSet,
    excludeKeys,
    scopeKey,
    stripDepth,
    ancestorSearchHit,
    respectPausedOff = false,
  }: {
    inSet: (key: string) => boolean;
    excludeKeys: ReadonlySet<string>;
    scopeKey: string | null;
    stripDepth: number;
    ancestorSearchHit: boolean;
    respectPausedOff?: boolean;
  }): OrientWaitingItem[] => {
    if (hiddenItems.has('waiting')) return [];

    const canList = (key: string): boolean => {
      const node = canonicalByKey.get(key);
      if (!node || stateOf(node) !== 'waiting') return false;
      if (!inSet(key) || excludeKeys.has(key) || hiddenBranchKeys.has(key)) return false;
      if (!respectPausedOff && insidePausedBranch.has(key)) return false;
      return matchesCollab(key) && (ancestorSearchHit || matchesSearch(node));
    };

    const out: OrientWaitingItem[] = [];
    for (const [key, node] of canonicalByKey.entries()) {
      if (!canList(key)) continue;
      // The scope's own item is already the heading, so what's inside it says more.
      if (key === scopeKey && [...(subtreeKeysByKey.get(key) ?? [])].some((k) => k !== key && canList(k))) continue;
      if ((ancestorKeysByKey.get(key) ?? []).slice(stripDepth).some(canList)) continue;

      out.push({
        key,
        id: node.id,
        rootKey: rootKeyByKey.get(key) ?? key,
        path: node.path,
        title: node.title || '(untitled)',
        state: 'waiting',
        ancestry: (ancestryByKey.get(key) ?? []).slice(stripDepth),
        waitingOn: prerequisitesOf(noggin, key)
          .filter((p) => p.status !== 'done')
          .map((p) => ({
            key: p.key,
            path: canonicalByKey.get(p.key)?.path ?? '',
            title: p.title || '(untitled)',
          })),
        lastActivityAt: itemLastActivity(noggin, itemFor(noggin, key)).at,
      });
    }
    return out;
  };

  const collectPaused = ({
    inSet,
    excludeKeys,
    scopeKey,
    stripDepth,
    ancestorSearchHit,
  }: {
    inSet: (key: string) => boolean;
    excludeKeys: ReadonlySet<string>;
    scopeKey: string | null;
    stripDepth: number;
    ancestorSearchHit: boolean;
  }): OrientPausedItem[] => {
    if (hiddenItems.has('paused')) return [];

    const hasPausedDescendant = (node: NogginNode): boolean => {
      for (const child of node.children) {
        if (typeof child.linkTo === 'string' || hiddenBranchKeys.has(child.key)) continue;
        const st = stateOf(child);
        if (st === 'archived') continue;
        if (st === 'paused' || hasPausedDescendant(child)) return true;
      }
      return false;
    };

    const subtreeLatestActivity = (node: NogginNode): number => {
      let best = itemLastActivity(noggin, itemFor(noggin, node.key)).at;
      const walk = (list: readonly NogginNode[]) => {
        for (const child of list) {
          if (typeof child.linkTo === 'string' || hiddenBranchKeys.has(child.key)) continue;
          if (stateOf(child) === 'archived') continue;
          best = Math.max(best, itemLastActivity(noggin, itemFor(noggin, child.key)).at);
          walk(child.children);
        }
      };
      walk(node.children);
      return best;
    };

    const out: OrientPausedItem[] = [];
    for (const [key, node] of canonicalByKey.entries()) {
      if (!inSet(key) || excludeKeys.has(key) || hiddenBranchKeys.has(key)) continue;
      if (stateOf(node) !== 'paused') continue;
      if (scopeKey && key === scopeKey && hasPausedDescendant(node)) continue;
      if (!matchesCollab(key)) continue;
      if (!ancestorSearchHit && !matchesSearch(node)) continue;

      const ancKeys = ancestorKeysByKey.get(key) ?? [];
      const relevantAncKeys = scopeKey ? ancKeys.slice(stripDepth) : ancKeys;
      const hasPausedHeadAbove = relevantAncKeys.some((ancKey) => {
        if (!inSet(ancKey)) return false;
        const ancNode = canonicalByKey.get(ancKey);
        return Boolean(
          ancNode
          && stateOf(ancNode) === 'paused'
          && matchesCollab(ancKey)
          && (ancestorSearchHit || matchesSearch(ancNode)),
        );
      });
      if (hasPausedHeadAbove) continue;

      const lastActivityAt = subtreeLatestActivity(node);
      const fullAncestry = ancestryByKey.get(key) ?? [];
      out.push({
        key,
        id: node.id,
        rootKey: rootKeyByKey.get(key) ?? key,
        path: node.path,
        title: node.title || '(untitled)',
        state: 'paused',
        ancestry: stripDepth > 0 ? fullAncestry.slice(stripDepth) : fullAncestry,
        lastActivityAt,
        stale: isStale(lastActivityAt),
      });
    }
    return out;
  };

  const collectRecent = ({
    inSet,
    excludeKeys,
    stripDepth,
    ancestorSearchHit,
  }: {
    inSet: (key: string) => boolean;
    excludeKeys: ReadonlySet<string>;
    stripDepth: number;
    ancestorSearchHit: boolean;
  }): OrientRecentItem[] => {
    const seen = new Set<string>();
    const out: OrientRecentItem[] = [];

    for (const ev of allEvents) {
      if (ev.deletedItem) continue;
      if (seen.has(ev.itemKey)) continue;
      if (excludeKeys.has(ev.itemKey)) continue;
      if (!inSet(ev.itemKey) || hiddenBranchKeys.has(ev.itemKey)) continue;

      const node = canonicalByKey.get(ev.itemKey);
      if (!node) continue;
      const st = stateOf(node);
      if (st !== 'done' || hiddenItems.has(st)) continue;

      if (!matchesCollab(ev.itemKey)) continue;
      if (!ancestorSearchHit && !matchesSearch(node)) continue;

      seen.add(ev.itemKey);
      const fullAncestry = ancestryByKey.get(ev.itemKey) ?? [];
      out.push({
        key: ev.itemKey,
        id: node.id,
        rootKey: rootKeyByKey.get(ev.itemKey) ?? ev.itemKey,
        path: node.path,
        title: node.title || '(untitled)',
        state: st,
        ancestry: stripDepth > 0 ? fullAncestry.slice(stripDepth) : fullAncestry,
        timestamp: ev.timestamp,
        timestampMs: parseMs(ev.timestamp),
      });
    }

    return out;
  };

  const ancestorKeysOf = (keys: Iterable<string>): Set<string> =>
    new Set(Array.from(keys).flatMap((key) => ancestorKeysByKey.get(key) ?? []));

  // ── Explicit item-scope filter (zoom into a single item's subtree) ────
  const scopedNode = options.scopedKey
    ? canonicalByKey.get(options.scopedKey) ?? null
    : null;

  if (scopedNode) {
    const scopeSet = subtreeKeysByKey.get(scopedNode.key) ?? new Set([scopedNode.key]);
    const stripDepth = (ancestorKeysByKey.get(scopedNode.key)?.length ?? 0) + 1;
    const scopeSearchHit = Boolean(term) && matchesSearch(scopedNode);
    const inScope = (k: string) => scopeSet.has(k);
    const scopedUnderPaused = stateOf(scopedNode) === 'paused' || insidePausedBranch.has(scopedNode.key);
    const scopedUnderWaiting = stateOf(scopedNode) === 'waiting' || insideWaitingBranch.has(scopedNode.key);
    const now = collectFocalNow([scopedNode], true, scopeSearchHit, {
      respectPausedBoundary: !scopedUnderPaused,
    });
    const focalKeys = new Set(now.map((n) => n.key));
    const activeKeys = new Set([...focalKeys, ...ancestorKeysOf(focalKeys)]);
    const next = collectNext({
      inSet: inScope,
      excludeKeys: activeKeys,
      workKeys: focalKeys,
      stripDepth,
      ancestorSearchHit: scopeSearchHit,
      respectPausedOff: scopedUnderPaused || scopedUnderWaiting,
    });
    const waiting = collectWaiting({
      inSet: inScope,
      excludeKeys: activeKeys,
      scopeKey: scopedNode.key,
      stripDepth,
      ancestorSearchHit: scopeSearchHit,
      respectPausedOff: scopedUnderPaused,
    });
    const paused = collectPaused({
      inSet: inScope,
      excludeKeys: focalKeys,
      scopeKey: scopedNode.key,
      stripDepth,
      ancestorSearchHit: scopeSearchHit,
    });
    const shownKeys = new Set([...focalKeys, ...next.map((n) => n.key)]);
    const recent = collectRecent({
      inSet: inScope,
      excludeKeys: shownKeys,
      stripDepth,
      ancestorSearchHit: scopeSearchHit,
    });
    return {
      streams: [],
      backlog: { nextCount: 0, waitingCount: 0, pausedCount: 0, next: [], waiting: [], recent: [], paused: [] },
      hasBacklog: false,
      scoped: {
        key: scopedNode.key,
        title: scopedNode.title || '(untitled)',
        now,
        next,
        waiting,
        recent,
        paused,
      },
      isFilteredOut,
    };
  }

  // ── Build streams (Option A: at most one per top-level root): everything
  // active, plus what was finished today or yesterday ───
  const topLevelNodes = nodes.filter((n) => typeof n.linkTo !== 'string');
  const claimedByStream = new Set<string>();
  const streams: OrientStream[] = [];
  const finishedSince = startOfLocalDay(nowMs, 1);

  const collectStreamActors = (
    subKeys: ReadonlySet<string>,
    events: readonly HistoryEventRow[],
  ): { latestAt: number; actors: OrientStreamActor[] } => {
    const byActor = new Map<string, OrientStreamActor>();
    let latestAt = 0;

    const record = (actor: OrientActor | undefined, at: number) => {
      if (at > latestAt) latestAt = at;
      if (!actor) return;
      const persisted = noggin.collaborators?.find((c) => c.id === actor.identity.by);
      if (persisted?.archived) return;
      const prev = byActor.get(actor.identity.by);
      if (!prev || at > prev.lastActivityAt) {
        byActor.set(actor.identity.by, {
          identity: actor.identity,
          lastActivityAt: at,
        });
      }
    };

    for (const k of subKeys) {
      if (hiddenBranchKeys.has(k)) continue;
      const node = canonicalByKey.get(k);
      if (!node || stateOf(node) === 'archived') continue;
      latestAt = Math.max(latestAt, cardTimes.get(k) ?? 0);
      const act = itemLastActivity(noggin, itemFor(noggin, k));
      if (stateOf(node) === 'in_progress') {
        record(act.actor, act.at);
      } else if (act.at > latestAt) {
        latestAt = act.at;
      }
    }

    // Also include recent history actors inside this stream so collaborating
    // agents who completed a task or left a note show up on the stream.
    let scanned = 0;
    for (const ev of events) {
      if (ev.deletedItem || !subKeys.has(ev.itemKey) || hiddenBranchKeys.has(ev.itemKey)) continue;
      const ts = parseMs(ev.timestamp);
      record(ev.agent ? { identity: ev.agent } : undefined, ts);
      scanned += 1;
      if (scanned >= 12) break;
    }

    const actors = Array.from(byActor.values()).sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    return { latestAt, actors };
  };

  for (const root of topLevelNodes) {
    if (hiddenBranchKeys.has(root.key)) continue;
    const rootState = stateOf(root);
    const leaves = findActiveLeaves(root, cardTimes, hiddenBranchKeys);
    const finishes = hiddenItems.has('done')
      ? []
      : finishesSince(noggin, root, finishedSince, hiddenBranchKeys);
    const finished = leaves.length === 0;
    if (finished ? finishes.length === 0 : hiddenItems.has('in_progress')) continue;

    // Active work alone picks an active stream's heading. A finished stream
    // keeps the heading it had, from whatever was finished last.
    const finishedAt = Math.max(0, ...finishes.map((f) => f.at));
    const workKeys = finished ? finishes.filter((f) => f.at === finishedAt).map((f) => f.key) : leaves;
    const anchor = finished && rootState === 'done'
      ? root
      : resolveStreamAnchor(
        root,
        workKeys,
        canonicalByKey,
        ancestorKeysByKey,
        hiddenBranchKeys,
      );
    const anchorSubKeys = subtreeKeysByKey.get(anchor.key) ?? new Set([anchor.key]);
    // A stream owns everything under its heading, whatever else in the branch
    // was just finished, and the root when it has a card. Anything else in the
    // branch goes to Other & backlog.
    const claimKeys = new Set([
      ...anchorSubKeys,
      ...finishes.map((f) => f.key),
      ...(cardTimes.has(root.key) ? [root.key] : []),
    ]);
    for (const k of claimKeys) claimedByStream.add(k);

    const stripDepth = (ancestorKeysByKey.get(anchor.key)?.length ?? 0) + 1;
    const anchorSearchHit = Boolean(term) && (matchesSearch(anchor) || matchesSearch(root));
    const inAnchor = (k: string) => anchorSubKeys.has(k);
    const inClaim = (k: string) => claimKeys.has(k);

    const now = collectFocalNow([anchor], true, anchorSearchHit, { cardsOnly: rootState === 'paused' });
    const focalKeys = new Set(now.map((n) => n.key));
    const activeKeys = new Set([...focalKeys, ...ancestorKeysOf(focalKeys)]);
    const next = collectNext({
      inSet: inAnchor,
      excludeKeys: activeKeys,
      workKeys,
      stripDepth,
      ancestorSearchHit: anchorSearchHit,
    });
    const waiting = collectWaiting({
      inSet: inAnchor,
      excludeKeys: activeKeys,
      scopeKey: anchor.key,
      stripDepth,
      ancestorSearchHit: anchorSearchHit,
    });
    const paused = collectPaused({
      inSet: inAnchor,
      excludeKeys: activeKeys,
      scopeKey: anchor.key,
      stripDepth,
      ancestorSearchHit: anchorSearchHit,
    });
    const shownKeys = new Set([
      ...activeKeys,
      ...next.map((n) => n.key),
      ...paused.map((p) => p.key),
    ]);
    const collectStreamRecent = (inSet: (key: string) => boolean) => collectRecent({
      inSet,
      excludeKeys: shownKeys,
      stripDepth,
      ancestorSearchHit: anchorSearchHit,
    });
    // The anchor is already the heading, so it's listed only when nothing else is.
    let recent = collectStreamRecent((k) => k !== anchor.key && inClaim(k));
    if (recent.length === 0) recent = collectStreamRecent((k) => k === anchor.key);

    if ([now, next, waiting, recent, paused].every((items) => items.length === 0)) continue;

    const { latestAt, actors } = collectStreamActors(anchorSubKeys, allEvents);
    const effectiveLastAt = finished ? finishedAt : Math.max(
      latestAt,
      cardTimes.get(root.key) ?? 0,
      now[0]?.lastActivityAt ?? 0,
      recent[0]?.timestampMs ?? 0,
    );

    streams.push({
      id: anchor.key,
      rootKey: root.key,
      anchorKey: anchor.key,
      anchorId: anchor.id,
      anchorPath: anchor.path,
      title: anchor.title || '(untitled)',
      state: stateOf(anchor),
      finished,
      role: streamRole(anchor, finished, hiddenBranchKeys),
      lastActivityAt: effectiveLastAt,
      recency: orientStreamRecency(effectiveLastAt, nowMs),
      stale: !finished && isStale(effectiveLastAt),
      actors,
      now,
      next,
      waiting,
      recent,
      paused,
      itemKeys: claimKeys,
    });
  }

  // Most recently active stream first (selected by default). Finished streams
  // come after every active one, so they never take an active stream's place.
  streams.sort((a, b) => Number(a.finished) - Number(b.finished) || b.lastActivityAt - a.lastActivityAt);

  // ── Other & backlog: everything outside the streams ──
  const inBacklog = (k: string) => !claimedByStream.has(k);
  const emptySet: ReadonlySet<string> = new Set();

  const backlogNext = collectNext({
    inSet: inBacklog,
    excludeKeys: emptySet,
    stripDepth: 0,
    ancestorSearchHit: false,
  });
  const backlogWaiting = collectWaiting({
    inSet: inBacklog,
    excludeKeys: emptySet,
    scopeKey: null,
    stripDepth: 0,
    ancestorSearchHit: false,
  });
  const backlogPaused = collectPaused({
    inSet: inBacklog,
    excludeKeys: emptySet,
    scopeKey: null,
    stripDepth: 0,
    ancestorSearchHit: false,
  });
  const backlogShown = new Set([
    ...backlogNext.map((n) => n.key),
    ...ancestorKeysOf([...backlogNext, ...backlogWaiting].map((n) => n.key)),
    ...backlogPaused.map((p) => p.key),
  ]);
  const backlogRecent = collectRecent({
    inSet: inBacklog,
    excludeKeys: backlogShown,
    stripDepth: 0,
    ancestorSearchHit: false,
  });

  const backlog: OrientBacklog = {
    nextCount: backlogNext.length,
    waitingCount: backlogWaiting.length,
    pausedCount: backlogPaused.length,
    next: backlogNext,
    waiting: backlogWaiting,
    recent: backlogRecent,
    paused: backlogPaused,
  };
  const hasBacklog = [backlogNext, backlogWaiting, backlogPaused, backlogRecent].some((items) => items.length > 0);

  return {
    streams,
    backlog,
    hasBacklog,
    scoped: null,
    isFilteredOut,
  };
}

/** One group of rows on screen: an open stream, the backlog, or the filtered item. */
export interface OrientShownStage {
  readonly stageId: string;
  readonly rows: readonly OrientGutterRow[];
  /** Items folded into a collapsed Active, Next, Waiting, Done, or Paused row. */
  readonly collapsedRoleByKey: ReadonlyMap<string, OrientRole>;
}

/** Ids of the places in Orient that can hold collaborator icons. */
export const orientPlace = {
  item: (stageId: string, itemKey: string) => `item:${stageId}|${itemKey}`,
  role: (stageId: string, role: OrientRole) => `role:${stageId}|${role}`,
  /** A stream's or filtered item's heading. */
  heading: (itemKey: string) => `heading:${itemKey}`,
  group: (group: OrientStreamRecency | 'backlog') => `group:${group}`,
};

export interface PlaceOrientActivityInput {
  readonly activity: ItemActivity | undefined;
  readonly nodes: readonly NogginNode[];
  readonly stages: readonly OrientShownStage[];
  /** Where each stream's anchor (or the filtered item) shows: its heading, or the group it's folded into. */
  readonly headingByItemKey: ReadonlyMap<string, string>;
  /** The heading over the section an item belongs to, or `null` when it has none. */
  readonly sectionHeadingOf: (itemKey: string) => string | null;
  readonly isFilteredOut: (itemKey: string) => boolean;
}

/**
 * Put each collaborator in one place in Orient: on the item it touched last,
 * or on the closest heading above it when that item isn't on screen. An item
 * the user filtered out has no place.
 */
export function placeOrientActivity({
  activity,
  nodes,
  stages,
  headingByItemKey,
  sectionHeadingOf,
  isFilteredOut,
}: PlaceOrientActivityInput): ReadonlyMap<string, readonly PlacedRowActivity[]> {
  const placed = new Map<string, PlacedRowActivity[]>();
  if (!activity || activity.size === 0) return placed;

  const parentByKey = new Map<string, string | null>();
  const index = (list: readonly NogginNode[], parentKey: string | null) => {
    for (const node of list) {
      if (typeof node.linkTo === 'string') continue;
      parentByKey.set(node.key, parentKey);
      index(node.children, node.key);
    }
  };
  index(nodes, null);

  // An item's own row beats a row where it's only context for other items.
  const rowByKey = new Map<string, string>();
  const collapsedByKey = new Map<string, string>();
  for (const { stageId, rows } of stages) {
    for (const { item } of rows) {
      if (item) rowByKey.set(item.key, orientPlace.item(stageId, item.key));
    }
  }
  for (const { stageId, rows, collapsedRoleByKey } of stages) {
    for (const item of rows.flatMap((row) => row.chain ?? [])) {
      if (!rowByKey.has(item.key)) rowByKey.set(item.key, orientPlace.item(stageId, item.key));
    }
    for (const [key, role] of collapsedRoleByKey) collapsedByKey.set(key, orientPlace.role(stageId, role));
  }

  for (const cursor of activity.values()) {
    const { targetKey } = cursor;
    if (!targetKey || !parentByKey.has(targetKey)) continue;
    const heading = orientPlace.heading(targetKey);
    const ownPlace = rowByKey.get(targetKey)
      ?? (headingByItemKey.get(targetKey) === heading ? heading : null);
    if (!ownPlace && isFilteredOut(targetKey)) continue;

    let place = ownPlace;
    for (let key: string | null = targetKey; !place && key; key = parentByKey.get(key) ?? null) {
      place = rowByKey.get(key) ?? collapsedByKey.get(key) ?? headingByItemKey.get(key) ?? null;
    }
    place ??= sectionHeadingOf(targetKey);
    if (!place) continue;

    const entry: PlacedRowActivity = {
      ...cursor,
      kind: cursor.kind ?? 'write',
      targetKey,
      renderedRowId: place,
      parkedOnAncestor: place !== ownPlace,
    };
    const here = placed.get(place);
    if (here) here.push(entry);
    else placed.set(place, [entry]);
  }
  return placed;
}

