// Pure projection for the Orientation view ("Orient"): reduces a large
// noggin into bounded sections (Now, Up next, Recent, Paused) using only
// existing item state, hierarchy, prerequisites, history, and notes.

import type { Item, Noggin } from '@noggin/engine';
import type { NogginNode } from '../types';
import type { AgentIdentity } from '../activity';
import { itemFor } from '../treeOps';
import {
  hiddenBranchKeysOf,
  itemMatchesCollaborators,
  nodeMatchesSearch,
  parseHiddenStates,
  type HiddenStateEntry,
} from './collaboratorFilter';
import { stateOf, type ItemState } from './StateGlyph';
import { projectHistoryEvents, resolveHistoryAgent } from './timelineView';

/** Age after which a paused item or inactive paused branch is marked stale. */
export const STALE_THRESHOLD_MS = 48 * 60 * 60 * 1000;

/** Max active focal leaves nested under one top-level item in Now. */
const MAX_FOCAL_CHILDREN = 2;

/** Max rows shown in Recent. */
const MAX_RECENT_ITEMS = 4;

/** Fallback cap when a noggin has no in-progress top-level items yet. */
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
  /** Completion percentage (0-100) across non-archived descendants, or 0 for an open leaf item. */
  pctDone: number;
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
  notePreview: string | null;
  actor?: OrientActor;
}

export interface OrientProjection {
  now: OrientNowBranch[];
  upNext: OrientUpNextItem[];
  paused: OrientPausedItem[];
  recent: OrientRecentItem[];
  scopedTitle: string | null;
}

export interface ProjectOrientationOptions {
  now?: number;
  hiddenStates?: readonly HiddenStateEntry[];
  selectedCollaborators?: ReadonlySet<string>;
  scopedKey?: string | null;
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

/** Format an ancestry breadcrumb, stripping ancestors up through the active scope node. */
export function formatAncestryEyebrow(
  ancestry: readonly string[],
  stripCount = 0,
): string {
  const parts = stripCount > 0 ? ancestry.slice(stripCount) : ancestry;
  return parts.join(' › ');
}

export function projectOrientation(
  noggin: Noggin,
  nodes: readonly NogginNode[],
  options: ProjectOrientationOptions = {},
): OrientProjection {
  const nowMs = options.now ?? Date.now();
  const { hiddenItems, hiddenBranches } = parseHiddenStates(options.hiddenStates);
  const hiddenBranchKeys = hiddenBranchKeysOf(nodes, hiddenBranches);
  const selectedCollabs = options.selectedCollaborators ?? EMPTY_COLLABORATORS;
  const term = (options.search ?? '').trim().toLowerCase();

  const canonicalByKey = new Map<string, NogginNode>();
  const rootKeyByKey = new Map<string, string>();
  const ancestryByKey = new Map<string, readonly string[]>();
  const ancestorKeysByKey = new Map<string, readonly string[]>();

  const indexTree = (
    list: readonly NogginNode[],
    rootKey: string | null,
    ancestors: readonly string[],
    ancestorKeys: readonly string[],
  ) => {
    for (const node of list) {
      if (typeof node.linkTo === 'string') continue;
      const myRoot = rootKey ?? node.key;
      canonicalByKey.set(node.key, node);
      rootKeyByKey.set(node.key, myRoot);
      ancestryByKey.set(node.key, ancestors);
      ancestorKeysByKey.set(node.key, ancestorKeys);
      indexTree(
        node.children,
        myRoot,
        [...ancestors, node.title || '(untitled)'],
        [...ancestorKeys, node.key],
      );
    }
  };
  indexTree(nodes, null, [], []);

  // Validate scopedKey against any live canonical node in the tree.
  const topLevelNodes = nodes.filter((n) => typeof n.linkTo !== 'string');
  const scopedNode = options.scopedKey
    ? canonicalByKey.get(options.scopedKey) ?? null
    : null;
  const scopedKey = scopedNode?.key ?? null;
  const inScope = (key: string): boolean => {
    if (!scopedKey) return true;
    if (key === scopedKey) return true;
    const ancKeys = ancestorKeysByKey.get(key);
    return Boolean(ancKeys && ancKeys.includes(scopedKey));
  };
  const scopeStripDepth = scopedNode
    ? (ancestorKeysByKey.get(scopedNode.key)?.length ?? 0) + 1
    : 0;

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

  // ── 1. NOW: active top-level items (or scoped node) with focal leaves ───
  interface BranchCandidate {
    branch: OrientNowBranch;
    tier: 0 | 1; // 0 = active in_progress, 1 = other open non-paused fallback
  }

  const branchCandidates: BranchCandidate[] = [];
  const focalLeafKeys = new Set<string>();
  const nowRoots = scopedNode ? [scopedNode] : topLevelNodes;

  for (const root of nowRoots) {
    if (hiddenBranchKeys.has(root.key)) continue;
    const rootState = stateOf(root);
    if (rootState === 'done' || rootState === 'archived' || rootState === 'paused') continue;
    if (hiddenItems.has(rootState)) continue;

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
        if (hiddenBranchKeys.has(child.key)) continue;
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
        const selfActive = st === 'in_progress' && !hiddenItems.has('in_progress');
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

    // If every remaining open descendant is paused and nothing is active,
    // the branch is effectively paused — leave it out of Now so its paused
    // head(s) surface in the Paused section instead.
    const effectivelyPaused = descOpen > 0 && descOpenPaused === descOpen && !hasActiveDesc;
    if (effectivelyPaused) continue;

    activeLeaves.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    const shownChildren = activeLeaves.slice(0, MAX_FOCAL_CHILDREN);

    const isActive = rootState === 'in_progress' || hasActiveDesc;
    const tier: 0 | 1 = isActive ? 0 : 1;
    const pctDone = descTotal > 0 ? Math.round((descDone / descTotal) * 100) : 0;
    const rootItem = itemFor(noggin, root.key);
    const rootNote = shownChildren.length === 0 && (isActive || Boolean(scopedNode))
      ? latestNoteFirstLine(rootItem)
      : null;

    branchCandidates.push({
      tier,
      branch: {
        key: root.key,
        id: root.id,
        path: root.path,
        title: root.title || '(untitled)',
        state: rootState,
        pctDone,
        lastActivityAt: latestAt,
        stale: false,
        actor: latestActor,
        children: shownChildren,
        notePreview: rootNote,
      },
    });
  }

  const activeBranches = branchCandidates.filter((c) => c.tier === 0);
  const chosenNow = (activeBranches.length > 0
    ? activeBranches
    : branchCandidates.slice(0, FALLBACK_NOW_LIMIT)
  ).sort((a, b) => b.branch.lastActivityAt - a.branch.lastActivityAt);

  const now: OrientNowBranch[] = chosenNow.map((c) => {
    for (const ch of c.branch.children) focalLeafKeys.add(ch.key);
    return c.branch;
  });

  // ── 2. UP NEXT: prerequisite bottlenecks and open drafts ────────────────
  interface UpNextCandidate {
    item: OrientUpNextItem;
    rank: 0 | 1; // 0 = bottleneck, 1 = draft
  }

  const upNextCandidates: UpNextCandidate[] = [];

  for (const [key, node] of canonicalByKey.entries()) {
    if (focalLeafKeys.has(key)) continue;
    if (!inScope(key)) continue;
    const rootKey = rootKeyByKey.get(key) ?? key;

    if (hiddenBranchKeys.has(key)) continue;
    const st = stateOf(node);
    if (st !== 'ready' && st !== 'draft') continue;
    if (hiddenItems.has(st)) continue;
    if (!matchesCollab(key) || !matchesSearch(node)) continue;

    const unblocks = unblocksCount.get(key) ?? 0;
    const rank: 0 | 1 | null = st === 'ready' && unblocks > 0
      ? 0
      : st === 'draft'
        ? 1
        : null;
    if (rank === null) continue;

    const rawItem = itemFor(noggin, key);
    const act = itemLastActivity(noggin, rawItem);
    const fullAncestry = ancestryByKey.get(key) ?? [];

    upNextCandidates.push({
      rank,
      item: {
        key,
        id: node.id,
        rootKey,
        path: node.path,
        title: node.title || '(untitled)',
        state: st,
        ancestry: scopeStripDepth > 0 ? fullAncestry.slice(scopeStripDepth) : fullAncestry,
        unblocks,
        lastActivityAt: act.at,
        stale: false,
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
    return b.item.lastActivityAt - a.item.lastActivityAt;
  });

  const upNext = upNextCandidates.map((c) => c.item);

  // ── 3. PAUSED: highest paused ancestor in each paused subtree ───────────
  const paused: OrientPausedItem[] = [];

  if (!hiddenItems.has('paused')) {
    const hasPausedDescendant = (node: NogginNode): boolean => {
      for (const child of node.children) {
        if (typeof child.linkTo === 'string') continue;
        const st = stateOf(child);
        if (st === 'archived') continue;
        if (st === 'paused' || hasPausedDescendant(child)) return true;
      }
      return false;
    };

    const subtreeLatestActivity = (node: NogginNode): { at: number; actor?: OrientActor } => {
      let best = itemLastActivity(noggin, itemFor(noggin, node.key));
      const walk = (list: readonly NogginNode[]) => {
        for (const child of list) {
          if (typeof child.linkTo === 'string') continue;
          if (stateOf(child) === 'archived') continue;
          const act = itemLastActivity(noggin, itemFor(noggin, child.key));
          if (act.at > best.at) best = act;
          walk(child.children);
        }
      };
      walk(node.children);
      return best;
    };

    for (const [key, node] of canonicalByKey.entries()) {
      if (!inScope(key)) continue;
      if (hiddenBranchKeys.has(key)) continue;
      if (stateOf(node) !== 'paused') continue;

      // When explicitly scoped to a paused container that has paused children,
      // drill into those paused children instead of showing only the container.
      if (scopedKey && key === scopedKey && hasPausedDescendant(node)) continue;

      if (!matchesCollab(key) || !matchesSearch(node)) continue;

      const ancKeys = ancestorKeysByKey.get(key) ?? [];
      const relevantAncKeys = scopedKey ? ancKeys.slice(scopeStripDepth) : ancKeys;
      const hasPausedHeadAbove = relevantAncKeys.some((ancKey) => {
        const ancNode = canonicalByKey.get(ancKey);
        return Boolean(
          ancNode
          && stateOf(ancNode) === 'paused'
          && matchesCollab(ancKey)
          && matchesSearch(ancNode),
        );
      });
      if (hasPausedHeadAbove) continue;

      const rootKey = rootKeyByKey.get(key) ?? key;
      const rawItem = itemFor(noggin, key);
      const act = subtreeLatestActivity(node);
      const stale = act.at > 0 && (nowMs - act.at) >= STALE_THRESHOLD_MS;
      const fullAncestry = ancestryByKey.get(key) ?? [];

      paused.push({
        key,
        id: node.id,
        rootKey,
        path: node.path,
        title: node.title || '(untitled)',
        state: 'paused',
        ancestry: scopeStripDepth > 0 ? fullAncestry.slice(scopeStripDepth) : fullAncestry,
        lastActivityAt: act.at,
        stale,
        notePreview: latestNoteFirstLine(rawItem),
        actor: act.actor,
      });
    }
    // Preserves natural outline order (canonicalByKey is indexed depth-first).
  }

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
    if (hiddenBranchKeys.has(ev.itemKey)) continue;
    const st = stateOf(node);
    if (st === 'archived' || hiddenItems.has(st)) continue;

    const rootKey = rootKeyByKey.get(ev.itemKey) ?? ev.itemKey;
    if (!inScope(ev.itemKey)) continue;
    if (selectedCollabs.size > 0) {
      const actorBy = ev.agent?.by ?? ev.entry.by;
      if (!actorBy || !selectedCollabs.has(actorBy)) continue;
    }
    if (!matchesSearch(node)) continue;

    seenRecent.add(ev.itemKey);
    const persisted = ev.agent?.by
      ? noggin.collaborators?.find((c) => c.id === ev.agent?.by)
      : undefined;

    const fullAncestry = ancestryByKey.get(ev.itemKey) ?? [];
    const row: OrientRecentItem = {
      key: ev.itemKey,
      id: node.id,
      rootKey,
      path: node.path,
      title: node.title || '(untitled)',
      state: st,
      ancestry: scopeStripDepth > 0 ? fullAncestry.slice(scopeStripDepth) : fullAncestry,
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
    paused,
    recent,
    scopedTitle: scopedNode ? (scopedNode.title || '(untitled)') : null,
  };
}
