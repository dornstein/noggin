// Pure projection for the Orientation view ("Orient"): reduces a large
// noggin into three bounded sections (Now, Up next, Recent) using only
// existing item state, hierarchy, prerequisites, history, and notes.

import type { Item, Noggin } from '@noggin/engine';
import type { NogginNode } from '../types';
import type { AgentIdentity } from '../activity';
import { itemFor } from '../treeOps';
import { itemMatchesCollaborators, nodeMatchesSearch } from './collaboratorFilter';
import { stateOf, type ItemState } from './StateGlyph';
import { projectHistoryEvents, resolveHistoryAgent } from './timelineView';

/** Age after which a paused item or inactive paused branch is marked stale. */
export const STALE_THRESHOLD_MS = 48 * 60 * 60 * 1000;

/** Max active focal leaves nested under one top-level item in Now. */
const MAX_FOCAL_CHILDREN = 2;

/** Max rows shown in Recent. */
const MAX_RECENT_ITEMS = 4;

/** Fallback cap when a noggin has no in-progress or paused top-level items yet. */
const FALLBACK_NOW_LIMIT = 4;

export interface OrientActor {
  identity: AgentIdentity;
  lastSeenAt?: string;
}

export interface OrientChild {
  key: string;
  id: string;
  path: string;
  title: string;
  state: ItemState;
  notePreview: string | null;
  lastActivityAt: number;
  actor?: OrientActor;
}

export interface OrientNowBranch {
  key: string;
  id: string;
  path: string;
  title: string;
  state: ItemState;
  /** Completion percentage (0-100) across non-archived descendants, or null when no progress bar should show. */
  pctDone: number | null;
  lastActivityAt: number;
  stale: boolean;
  actor?: OrientActor;
  /** Up to two focal in-progress leaf descendants. */
  children: OrientChild[];
  /** Literal first non-empty line of the top-level item's latest note (only when it has no focal children). */
  notePreview: string | null;
}

export interface OrientUpNextItem {
  key: string;
  id: string;
  rootKey: string;
  path: string;
  title: string;
  state: ItemState;
  /** Ancestor titles from top-level down to immediate parent (empty for top-level items). */
  ancestry: readonly string[];
  /** Count of unfinished, non-archived items whose prerequisites directly include this item. */
  unblocks: number;
  lastActivityAt: number;
  stale: boolean;
  notePreview: string | null;
  actor?: OrientActor;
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
  actor?: OrientActor;
  notePreview: string | null;
}

export interface OrientProjection {
  now: OrientNowBranch[];
  upNext: OrientUpNextItem[];
  recent: OrientRecentItem[];
  scopedRootTitle: string | null;
}

export interface ProjectOrientationOptions {
  now?: number;
  hiddenStates?: readonly ItemState[];
  selectedCollaborators?: ReadonlySet<string>;
  scopedRootKey?: string | null;
  search?: string;
}

const EMPTY_COLLABORATORS: ReadonlySet<string> = new Set();

/** Literal first non-empty line of an item's most recent note (no parsing or magic). */
export function latestNoteFirstLine(item: Item | null | undefined): string | null {
  if (!item || !Array.isArray(item.history)) return null;
  for (let i = item.history.length - 1; i >= 0; i--) {
    const entry = item.history[i];
    if (entry?.kind !== 'note' || typeof entry.text !== 'string') continue;
    for (const rawLine of entry.text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line) return line;
    }
  }
  return null;
}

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
  const persisted = bestBy ? noggin.collaborators?.find((c) => c.id === bestBy) : undefined;
  return {
    at: bestAt,
    ...(identity ? { actor: { identity, lastSeenAt: persisted?.lastSeenAt } } : {}),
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

/** Format an ancestry breadcrumb, stripping the root title when already scoped to that root. */
export function formatAncestryEyebrow(
  ancestry: readonly string[],
  scopedRootKey: string | null | undefined,
): string {
  const parts = scopedRootKey ? ancestry.slice(1) : ancestry;
  return parts.join(' › ');
}

export function projectOrientation(
  noggin: Noggin,
  nodes: readonly NogginNode[],
  options: ProjectOrientationOptions = {},
): OrientProjection {
  const nowMs = options.now ?? Date.now();
  const hidden = new Set<ItemState>(options.hiddenStates ?? []);
  const selectedCollabs = options.selectedCollaborators ?? EMPTY_COLLABORATORS;
  const term = (options.search ?? '').trim().toLowerCase();

  const canonicalByKey = new Map<string, NogginNode>();
  const rootKeyByKey = new Map<string, string>();
  const ancestryByKey = new Map<string, readonly string[]>();

  const indexTree = (
    list: readonly NogginNode[],
    rootKey: string | null,
    ancestors: readonly string[],
  ) => {
    for (const node of list) {
      if (typeof node.linkTo === 'string') continue;
      const myRoot = rootKey ?? node.key;
      canonicalByKey.set(node.key, node);
      rootKeyByKey.set(node.key, myRoot);
      ancestryByKey.set(node.key, ancestors);
      indexTree(node.children, myRoot, [...ancestors, node.title || '(untitled)']);
    }
  };
  indexTree(nodes, null, []);

  // Validate scopedRootKey against current top-level canonical nodes.
  const topLevelNodes = nodes.filter((n) => typeof n.linkTo !== 'string');
  const scopedNode = options.scopedRootKey
    ? topLevelNodes.find((n) => n.key === options.scopedRootKey) ?? null
    : null;
  const scopedRootKey = scopedNode?.key ?? null;

  // Compute direct unblocking counts across unfinished, non-archived items.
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

  const matchesCollab = (key: string) => itemMatchesCollaborators(noggin, key, selectedCollabs);
  const matchesSearch = (node: NogginNode) => nodeMatchesSearch(node, term);

  // ── 1. NOW: open top-level items with focal in-progress leaves ──────────
  interface BranchCandidate {
    branch: OrientNowBranch;
    tier: 0 | 1 | 2; // 0 = active in_progress, 1 = paused, 2 = other open fallback
  }

  const branchCandidates: BranchCandidate[] = [];
  const focalLeafKeys = new Set<string>();
  const nowRootKeys = new Set<string>();

  for (const root of topLevelNodes) {
    if (scopedRootKey && root.key !== scopedRootKey) continue;
    const rootState = stateOf(root);
    if (rootState === 'done' || rootState === 'archived') continue;
    if (hidden.has(rootState)) continue;

    // Walk canonical non-archived descendants to compute progress, recency,
    // collaborator match, and focal in-progress leaves.
    let descTotal = 0;
    let descDone = 0;
    let descOpen = 0;
    let descOpenPaused = 0;
    let hasActiveDesc = false;
    let branchCollabMatch = matchesCollab(root.key);
    let branchSearchMatch = matchesSearch(root);
    const rootAct = itemLastActivity(noggin, itemFor(noggin, root.key));
    let latestAt = rootAct.at;
    let latestActor = rootAct.actor;

    const activeLeaves: OrientChild[] = [];

    const walkDesc = (children: readonly NogginNode[]): boolean => {
      let subtreeHasActive = false;
      for (const child of children) {
        if (typeof child.linkTo === 'string') continue;
        const st = stateOf(child);
        if (st === 'archived') continue;

        descTotal++;
        if (st === 'done') {
          descDone++;
        } else {
          descOpen++;
          if (st === 'paused') descOpenPaused++;
        }

        const childMatchesCollab = matchesCollab(child.key);
        const childMatchesSearch = matchesSearch(child);
        if (childMatchesCollab) branchCollabMatch = true;
        if (childMatchesSearch) branchSearchMatch = true;

        const childItem = itemFor(noggin, child.key);
        const childAct = itemLastActivity(noggin, childItem);
        if (childAct.at > latestAt) {
          latestAt = childAct.at;
          latestActor = childAct.actor;
        }

        const childSubtreeActive = walkDesc(child.children);
        const selfActive = st === 'in_progress' && !hidden.has('in_progress');
        if (selfActive || childSubtreeActive) {
          subtreeHasActive = true;
          hasActiveDesc = true;
        }

        // Focal leaf: in_progress with no in_progress descendants.
        if (selfActive && !childSubtreeActive && childMatchesCollab && (childMatchesSearch || matchesSearch(root))) {
          activeLeaves.push({
            key: child.key,
            id: child.id,
            path: child.path,
            title: child.title || '(untitled)',
            state: st,
            notePreview: latestNoteFirstLine(childItem),
            lastActivityAt: childAct.at,
            actor: childAct.actor,
          });
        }
      }
      return subtreeHasActive;
    };

    walkDesc(root.children);

    if (!branchCollabMatch || !branchSearchMatch) continue;

    activeLeaves.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    const shownChildren = activeLeaves.slice(0, MAX_FOCAL_CHILDREN);

    // Effective displayed state: if the root is marked in_progress but all of
    // its remaining open descendants are paused (common when only conditional
    // follow-ups remain), present it as paused so the visual matches reality.
    const effectivelyPaused = rootState === 'paused'
      || (descOpen > 0 && descOpenPaused === descOpen && !hasActiveDesc);
    const displayState: ItemState = effectivelyPaused && !hidden.has('paused')
      ? 'paused'
      : rootState;

    const isActive = !effectivelyPaused && (rootState === 'in_progress' || hasActiveDesc);
    const tier: 0 | 1 | 2 = isActive ? 0 : effectivelyPaused ? 1 : 2;
    const stale = effectivelyPaused && latestAt > 0 && (nowMs - latestAt) >= STALE_THRESHOLD_MS;
    const pctDone = descTotal > 0 && descDone > 0 ? Math.round((descDone / descTotal) * 100) : null;
    const rootItem = itemFor(noggin, root.key);
    const rootNote = shownChildren.length === 0 && isActive ? latestNoteFirstLine(rootItem) : null;

    branchCandidates.push({
      tier,
      branch: {
        key: root.key,
        id: root.id,
        path: root.path,
        title: root.title || '(untitled)',
        state: displayState,
        pctDone,
        lastActivityAt: latestAt,
        stale,
        actor: stale ? undefined : latestActor,
        children: shownChildren,
        notePreview: rootNote,
      },
    });
  }

  const activeOrPaused = branchCandidates.filter((c) => c.tier < 2);
  const chosenNow = (activeOrPaused.length > 0
    ? activeOrPaused
    : branchCandidates.slice(0, FALLBACK_NOW_LIMIT)
  ).sort((a, b) => (a.tier - b.tier) || (b.branch.lastActivityAt - a.branch.lastActivityAt));

  const now: OrientNowBranch[] = chosenNow.map((c) => {
    nowRootKeys.add(c.branch.key);
    for (const ch of c.branch.children) focalLeafKeys.add(ch.key);
    return c.branch;
  });

  // ── 2. UP NEXT: bottlenecks, open drafts, and long-paused items ─────────
  interface UpNextCandidate {
    item: OrientUpNextItem;
    rank: number; // 0 = bottleneck, 1 = draft, 2 = stale paused, 3 = recent paused leaf
  }

  const upNextCandidates: UpNextCandidate[] = [];

  for (const [key, node] of canonicalByKey.entries()) {
    if (focalLeafKeys.has(key)) continue;
    const rootKey = rootKeyByKey.get(key) ?? key;
    if (scopedRootKey && rootKey !== scopedRootKey) continue;

    const st = stateOf(node);
    if (st === 'done' || st === 'archived' || st === 'in_progress' || st === 'waiting') continue;
    if (hidden.has(st)) continue;
    if (!matchesCollab(key) || !matchesSearch(node)) continue;

    const unblocks = unblocksCount.get(key) ?? 0;
    const rawItem = itemFor(noggin, key);
    const act = itemLastActivity(noggin, rawItem);
    const isStalePaused = st === 'paused' && act.at > 0 && (nowMs - act.at) >= STALE_THRESHOLD_MS;

    let rank: number | null = null;
    if (st === 'ready' && unblocks > 0) {
      rank = 0;
    } else if (st === 'draft') {
      rank = 1;
    } else if (st === 'paused' && !nowRootKeys.has(key)) {
      // Prefer leaf paused items so a paused container doesn't crowd out its concrete children.
      const hasPausedChild = node.children.some(
        (c) => typeof c.linkTo !== 'string' && stateOf(c) === 'paused',
      );
      if (!hasPausedChild) {
        rank = isStalePaused ? 2 : 3;
      }
    }

    if (rank === null) continue;

    upNextCandidates.push({
      rank,
      item: {
        key,
        id: node.id,
        rootKey,
        path: node.path,
        title: node.title || '(untitled)',
        state: st,
        ancestry: ancestryByKey.get(key) ?? [],
        unblocks,
        lastActivityAt: act.at,
        stale: isStalePaused,
        notePreview: latestNoteFirstLine(rawItem),
        actor: act.actor,
      },
    });
  }

  upNextCandidates.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.rank === 0 && b.item.unblocks !== a.item.unblocks) {
      return b.item.unblocks - a.item.unblocks;
    }
    if (a.rank >= 2) {
      // Oldest paused items first so long-paused work surfaces.
      return a.item.lastActivityAt - b.item.lastActivityAt;
    }
    return b.item.lastActivityAt - a.item.lastActivityAt;
  });

  const upNext = upNextCandidates.map((c) => c.item);

  // ── 3. RECENT: item-deduplicated latest shifts ──────────────────────────
  const allEvents = projectHistoryEvents(noggin);
  const seenRecent = new Set<string>();
  const recentNonFocal: OrientRecentItem[] = [];
  const recentFallback: OrientRecentItem[] = [];

  for (const ev of allEvents) {
    if (ev.deletedItem) continue;
    if (seenRecent.has(ev.itemKey)) continue;

    const node = canonicalByKey.get(ev.itemKey);
    if (!node) continue;
    const st = stateOf(node);
    if (st === 'archived' || hidden.has(st)) continue;

    const rootKey = rootKeyByKey.get(ev.itemKey) ?? ev.itemKey;
    if (scopedRootKey && rootKey !== scopedRootKey) continue;
    if (selectedCollabs.size > 0) {
      const actorBy = ev.agent?.by ?? ev.entry.by;
      if (!actorBy || !selectedCollabs.has(actorBy)) continue;
    }
    if (!matchesSearch(node)) continue;

    seenRecent.add(ev.itemKey);
    const persisted = ev.agent?.by
      ? noggin.collaborators?.find((c) => c.id === ev.agent?.by)
      : undefined;

    const row: OrientRecentItem = {
      key: ev.itemKey,
      id: node.id,
      rootKey,
      path: node.path,
      title: node.title || '(untitled)',
      state: st,
      ancestry: ancestryByKey.get(ev.itemKey) ?? [],
      timestamp: ev.timestamp,
      timestampMs: parseMs(ev.timestamp),
      actor: ev.agent ? { identity: ev.agent, lastSeenAt: persisted?.lastSeenAt } : undefined,
      notePreview: ev.entry.kind === 'note' ? latestNoteFirstLine(itemFor(noggin, ev.itemKey)) : null,
    };

    if (focalLeafKeys.has(ev.itemKey)) {
      recentFallback.push(row);
    } else {
      recentNonFocal.push(row);
    }

    if (recentNonFocal.length >= MAX_RECENT_ITEMS) break;
  }

  const recent = recentNonFocal.length > 0
    ? recentNonFocal.slice(0, MAX_RECENT_ITEMS)
    : recentFallback.slice(0, MAX_RECENT_ITEMS);

  return {
    now,
    upNext,
    recent,
    scopedRootTitle: scopedNode ? (scopedNode.title || '(untitled)') : null,
  };
}
