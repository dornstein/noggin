// In-memory per-noggin UI state cache for all five NogginTree views
// (Orient, Natural, Flow, Pulse, Markdown).
//
// Keyed by a WeakMap on the live `Noggin` object instance (plus a secondary
// fileKey string for tests/mocks that reuse a stub noggin across fileIds), so:
//   - Switching views preserves collapse/expand, show-more, item scope, and
//     scroll state across all five views.
//   - Switching between open noggins in single-active-noggin mode also
//     preserves each noggin's view states while its handle stays open.
//   - Disposing/closing a noggin lets its cached state garbage-collect with
//     zero memory leaks, and unit tests with fresh noggins stay isolated.

import type { Noggin } from '@noggin/engine';
import type { OrientStreamRecency } from './orientView';
import type { FoldOverride } from './treeFold';

export interface OrientViewState {
  /** `null` = untouched default (expand first stream); Set = explicit user state (including empty = all collapsed). */
  openStreamIds: ReadonlySet<string> | null;
  collapsedGroups: ReadonlySet<OrientStreamRecency>;
  backlogOpen: boolean;
  focusedRosterId: string | null;
  showAllStreams: boolean;
  scopedKey: string | null;
  expandedNowIds: ReadonlySet<string>;
  expandedNextIds: ReadonlySet<string>;
  expandedPausedIds: ReadonlySet<string>;
  /** Collapsed Active / Next / Done / Paused groups, as `<stageId>:<role>`. */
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

export interface MarkdownViewState {
  scrollTop: number;
  anchor: { itemKey?: string; isInstructions?: boolean; offset: number } | null;
  activeKey: string | undefined;
}

export interface NogginViewStates {
  orient: OrientViewState;
  natural: ArboristViewState;
  flow: ArboristViewState;
  timeline: PulseViewState;
  markdown: MarkdownViewState;
}

function createDefaultOrientState(): OrientViewState {
  return {
    openStreamIds: null,
    collapsedGroups: new Set(),
    backlogOpen: false,
    focusedRosterId: null,
    showAllStreams: false,
    scopedKey: null,
    expandedNowIds: new Set(),
    expandedNextIds: new Set(),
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

function createDefaultMarkdownState(): MarkdownViewState {
  return {
    scrollTop: 0,
    anchor: null,
    activeKey: undefined,
  };
}

function createDefaultStates(): NogginViewStates {
  return {
    orient: createDefaultOrientState(),
    natural: createDefaultArboristState(),
    flow: createDefaultArboristState(),
    timeline: { scrollTop: 0 },
    markdown: createDefaultMarkdownState(),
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
