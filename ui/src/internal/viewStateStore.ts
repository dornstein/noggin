// In-memory per-noggin UI state cache for Orient, Natural, Flow, and Pulse.
//
// Keyed by a WeakMap on the live `Noggin` object instance (plus a secondary
// fileKey string for tests/mocks that reuse a stub noggin across fileIds), so:
//   - Switching views preserves collapse/expand, show-more, item scope, and
//     scroll state across views.
//   - Switching between open noggins in single-active-noggin mode also
//     preserves each noggin's view states while its handle stays open.
//   - Disposing/closing a noggin lets its cached state garbage-collect with
//     zero memory leaks, and unit tests with fresh noggins stay isolated.

import type { Noggin } from '@noggin/engine';
import type { CollaboratorScope } from './collaboratorScope';
import type { OrientStreamRecency } from './orientView';
import type { FoldOverride } from './treeFold';

export interface OrientViewState {
  /** `null` = untouched default (expand first stream); Set = explicit user state (including empty = all collapsed). */
  openStreamIds: ReadonlySet<string> | null;
  collapsedGroups: ReadonlySet<OrientStreamRecency>;
  /** `null` = untouched default (open while no stream is active). */
  backlogOpen: boolean | null;
  focusedRosterId: string | null;
  /** Day groups showing all their streams, not just the first few. */
  showAllGroups: ReadonlySet<OrientStreamRecency>;
  scopedKey: string | null;
  expandedNowIds: ReadonlySet<string>;
  expandedNextIds: ReadonlySet<string>;
  expandedWaitingIds: ReadonlySet<string>;
  expandedRecentIds: ReadonlySet<string>;
  expandedPausedIds: ReadonlySet<string>;
  /** Collapsed Active / Next / Waiting / Done / Paused groups, as `<stageId>:<role>`. */
  collapsedRoleIds: ReadonlySet<string>;
  scrollTop: number;
  rosterScrollTop: number;
}

export interface ArboristViewState {
  openState: Record<string, boolean> | null;
  overrides: Map<string, FoldOverride>;
  foldableIds: Set<string>;
  autoFoldAtSave: boolean | null;
  scrollTop: number;
}

export interface PulseViewState {
  scrollTop: number;
}

export interface NogginViewStates {
  /** Whose items every view shows. `null` until the user picks. */
  collaboratorScope: CollaboratorScope | null;
  orient: OrientViewState;
  natural: ArboristViewState;
  flow: ArboristViewState;
  timeline: PulseViewState;
}

function createDefaultOrientState(): OrientViewState {
  return {
    openStreamIds: null,
    collapsedGroups: new Set(),
    backlogOpen: null,
    focusedRosterId: null,
    showAllGroups: new Set(),
    scopedKey: null,
    expandedNowIds: new Set(),
    expandedNextIds: new Set(),
    expandedWaitingIds: new Set(),
    expandedRecentIds: new Set(),
    expandedPausedIds: new Set(),
    collapsedRoleIds: new Set(),
    scrollTop: 0,
    rosterScrollTop: 0,
  };
}

function createDefaultArboristState(): ArboristViewState {
  return {
    openState: null,
    overrides: new Map(),
    foldableIds: new Set(),
    autoFoldAtSave: null,
    scrollTop: 0,
  };
}

function createDefaultStates(): NogginViewStates {
  return {
    collaboratorScope: null,
    orient: createDefaultOrientState(),
    natural: createDefaultArboristState(),
    flow: createDefaultArboristState(),
    timeline: { scrollTop: 0 },
  };
}

const storeByNoggin = new WeakMap<object, Map<string, NogginViewStates>>();

export function getNogginViewStates(
  noggin: Noggin,
  fileKey?: string | null,
): NogginViewStates {
  const key = fileKey ?? noggin.location ?? '';
  let byFile = storeByNoggin.get(noggin);
  if (!byFile) {
    byFile = new Map();
    storeByNoggin.set(noggin, byFile);
  }
  let states = byFile.get(key);
  if (!states) {
    states = createDefaultStates();
    byFile.set(key, states);
  }
  return states;
}
