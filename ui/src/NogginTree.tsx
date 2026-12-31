// react-arborist-backed tree, parameterized over host bindings.
//
// - Single-select. The host owns the selected path.
// - DnD: arborist's onMove fires with { dragIds, parentId, index } plus a
//   visual cursor type ('line' vs 'highlight'). We disambiguate in two
//   passes: first the visual cursor (set by the Node renderer when
//   willReceiveDrop is true), then index-based before/after when it's a
//   line drop. The host gets a clean {fromPath, kind, anchorPath} intent.
// - Custom node renderer: the item's state glyph (see StateGlyph), plus
//   title, collaborator chips, and (on the selected row) its item card
//   (see ItemCard, shared by every view).

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { CSSProperties, MutableRefObject, ReactNode } from 'react';
import {
  Tree as ArboristTree,
  type CursorProps,
  type NodeApi,
  type NodeRendererProps,
  type TreeApi,
} from 'react-arborist';
import type {
  NogginNode,
  NogginMoveIntent,
  NogginSkillItemTarget,
  NogginSkillOption,
  NogginSkillRunMode,
  TreeContextMenuEntry,
  TreeContextMenuRenderProps,
  TreeGesture,
} from './types';
import { Icon } from './Icon';
import { cn } from './cn';
import { TreeToolbar, rowLabelText, setHiddenStateMode, toHiddenStates, toTreeRowLabel, type TreeRowLabel } from './internal/TreeToolbar';
import { toTreeView, viewSupportsStateFilter, type TreeView } from './internal/treeViews';
import { EmptyView, type FilterActions } from './internal/EmptyView';
import { NogginOrient } from './internal/NogginOrient';
import { NogginPulse } from './internal/NogginPulse';
import { ItemCards, UnderTitle } from './internal/ItemCards';
import { ItemNote, shownNoteOf, type ShownNote } from './internal/ItemNote';
import { useNotificationsForNoggin, type NogginStatusCard } from './NogginNotificationsProvider';
import { StreamIcon } from './internal/StreamsHelp';
import { useStreamAnchorKeys } from './internal/useStreamAnchorKeys';
import { getNogginViewStates } from './internal/viewStateStore';
import {
  computeStateVisibilityCounts,
  filterTreeWithContext,
  hiddenBranchKeysOf,
  nodeMatchesSearch,
  parseHiddenStates,
  peekedItemKeysOf,
  statesHiding,
  waitingGatedKeysOf,
  type CollaboratorFilter,
  type HiddenStateEntry,
} from './internal/collaboratorFilter';
import { CONNECTED, EVERYTHING, useCollaboratorFilter, type CollaboratorScope } from './internal/collaboratorScope';
import type { NogginActions, NogginItemKey, QuickAddOptions } from './actions';
import { ItemCardTools, ItemContextCard, type ItemCardOptions } from './internal/ItemCard';
import { QuickAddPill, PhantomChildInput } from './internal/QuickAddPill';
import { buildItemCommands } from './internal/itemCommands';
import { resolveEffectiveSkillMode } from './internal/skillMenu';
import { useSkillExecution } from './NogginSkillsProvider';
import { findById, isLinkEntry, itemFor, keyFromRowId, parentOfId, prerequisitesOf, rowIdNear } from './treeOps';
import { useSetting } from './settings';
import { useMotion, type Motion } from './internal/animations';
import { noteChatLaunch } from './internal/effects/launches';
import { movedKeys, movesBetween, slideAway, slideRow, type Spot } from './internal/effects/moves';
import { pop } from './internal/effects/page';
import { canDrawEffects } from './internal/effects/stage';
import { useMoments } from './internal/effects/useMoments';
import { quickAddSpot, type WorkOptions } from './work.js';
import { ItemStateIcon } from './internal/ItemStateIcon';
import { StateGlyph, stateLabelOf, stateOf, underlyingStateOf, type ItemState, type LiveItemState } from './internal/StateGlyph';
import { changeState } from './internal/StateButtons';
import { useMarkDoneGate } from './internal/CloseItemDialog';
import { useArchiveGate } from './internal/ArchiveItemDialog';
import { baseRowId, buildFlowForest, canChangeToGroup, flowGroupId, flowPlacesOf, flowRowIds, flowRowOf, isFlowGroupRow } from './internal/flowView';
import {
  collectParentIds,
  computeInitialAutoFoldOpenState,
  outermostCollapsedAncestor,
  reconcileAutoFold,
  recordUserToggle,
  type FoldOverride,
  type ReconcileAutoFoldResult,
} from './internal/treeFold';
import { CollaboratorChip } from './internal/CollaboratorChip';
import { CollaboratorHoverCard } from './internal/CollaboratorHoverCard';
import {
  collaboratorColor,
  collaboratorDisplayName,
  collaboratorOf,
  resolveRowAttention,
  useAgentActivity,
  type ItemActivity,
  type PlacedRowActivity,
} from './activity';
import { useCollaboratorPresence } from './collaboratorPresence';
import { useTimeline } from './internal/timelineView';
import {
  isExternalAttachmentDrag,
  setInternalTreeDragActive,
} from './internal/attachments';
import { attachDropped } from './internal/nogginWork';
import type { Noggin } from '@noggin/engine';

/**
 * @public
 * Optional class-name overrides for {@link NogginTree}.
 *
 * Every slot listed here is composed with the built-in class via
 * space-separated concatenation — the consumer's class wins on any
 * conflicting property (last-wins in CSS). Slots not listed are not
 * stable override points and may be renamed in future minor versions;
 * if you need to reach one, target its built-in class name directly
 * in your stylesheet.
 */
export interface NogginTreeClassNames {
  /** The outer scrolling container that hosts the virtualized tree. */
  root?: string;
  /** Every row, regardless of state. Composes with rowSelected /
   *  rowDone when applicable. */
  row?: string;
  /** Added to a row when it is the keyboard-selected row. */
  rowSelected?: string;
  /** Added to a row when its item is done. */
  rowDone?: string;
  /** The item title span inside a row. */
  title?: string;
  /** The label span before the title (position, path, or key). */
  path?: string;
}

export interface NogginTreeHandlers {
  /** Click on a row or keyboard navigation → selects this row by its
   *  canonical row id (`NogginNode.id`, which equals `key` for home rows).
   *  The host typically mirrors this into `selectedId`. */
  onSelect: (id: string) => void;
  /** Open the item's details (row details button or double-click) by its
   *  canonical row id (`NogginNode.id`). Hosts that render details in a
   *  modal/overlay pass this; split-pane hosts omit it so rows don't show
   *  a redundant details button. */
  onOpenDetails?: (id: string) => void;
  /** F2, the "Rename" menu pick, OR a fresh add gesture → host
   *  should set `renamingId = id` to switch the row into inline-rename
   *  mode. `opts.isNew` is `true` only when the call is the tree's own
   *  follow-up after an `addX` action created the row; user-driven rename
   *  requests omit it. Hosts use the hint to arm a cancel-then-delete
   *  fallback for empty-title fresh rows. Optional: if omitted, F2 /
   *  fresh-add follow-up silently do nothing. */
  onRequestRename?: (id: string, opts?: { isNew?: boolean }) => void;
  /**
   * Inline rename ended (the rename input is closing).
   *   - `committed: true` — the user typed a new title and confirmed
   *     it via Enter, blur, ArrowUp/ArrowDown, or an
   *     auto-commit-on-gesture path. `actions.rename(...)` has
   *     already been dispatched. Hosts should clear `renamingId`
   *     and trust the new title to land via the engine.
   *   - `committed: false` — the user abandoned the rename via
   *     Escape, an empty / unchanged blur, or an
   *     auto-commit-on-gesture with an empty input. No rename verb
   *     fired. Hosts should clear `renamingId` and may treat this
   *     as a cue to delete an empty fresh-add row (the "I changed
   *     my mind" gesture).
   *
   * Optional: if omitted, the host gets no notification when rename
   * mode ends \u2014 expect `renamingId` to stay stale until the host
   * clears it some other way.
   */
  onRenameEnd?: (opts: { committed: boolean }) => void;
  /**
   * Optional host hook fired when the user starts dragging an item row
   * (non-group, non-deleted, not renaming) from any view (Orient, Natural,
   * Flow, Pulse). Hosts use this to attach external drag payloads
   * (e.g. VS Code's `application/vnd.code.symbols`) without coupling
   * `@noggin/ui` to a specific host. When supplied, rows remain draggable
   * for external drop targets even in views where tree reordering is
   * disabled (Orient, Pulse, Search).
   */
  onRowDragStart?: (node: NogginNode, event: DragEvent) => void;
  /** Optional host helper resolving a dropped File to an OS path (sync or async). */
  resolveDroppedFile?: (file: File) => string | null | Promise<string | null>;
  /** Optional host helper normalizing a dropped file/URL attachment target before saving. */
  normalizeAttachmentTarget?: (rawTarget: string, opts: WorkOptions) => string | Promise<string>;
  /** Another way to attach a file in this app, for the message about a drop it couldn't resolve: "… paste into + Add, or `hint`." */
  attachmentDropHint?: string;
  /** Optional skills available for this noggin (`item` and `both` skills surface in item context menus). */
  skills?: readonly NogginSkillOption[];
  /** Optional handler invoked when an item-scoped skill is picked from a row's context menu. */
  onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  /** Optional handler invoked when the user starts a new independent top-level session for an item. Return a promise to show the button as busy until the session is created. */
  onStartNewSession?: (target: NogginSkillItemTarget) => void | Promise<void>;
}

export interface NogginTreeProps extends NogginTreeHandlers {
  /**
   * The verb-dispatch surface. Built via
   * {@link import('./actions').createNogginActions} from a `Noggin`
   * (or provided by the host for fancier control — e.g.
   * confirm-before-delete decoration). All structural mutations the
   * tree initiates go through this object: drag-drop, the
   * item card (inline and on right-click), and every
   * keyboard gesture.
   *
   * The tree consumes the result of each action automatically to
   * drive UI state — newly-added rows enter rename mode via
   * `onRequestRename`, moved rows pull selection forward via
   * `onSelect`, deletions fall back to a sensible focus target.
   * Hosts that need different behaviour wrap the actions object.
   */
  actions: NogginActions;
  nodes: NogginNode[];
  /** Host's empty-tree UI. */
  emptyState?: ReactNode;
  /** Whose items to show until the user picks: everything (the default), or
   *  only the connected chat's. Shows everything when no chat is connected. */
  initialScope?: 'everything' | 'connected';
  /** Stable id for the open noggin; tree state resets when it changes. */
  fileId?: string | null;
  /** Canonical row id (`NogginNode.id`) of the selected row, or null. */
  selectedId?: string | null;
  /** Canonical row id (`NogginNode.id`) of the row in inline-rename mode, or null. */
  renamingId?: string | null;
  /** Fixed row height when rows render on a single line. Default 22
   *  (VS Code-style). When `wrap` is set, the tree uses this as the
   *  minimum / initial-guess height and grows individual rows to fit
   *  their measured content. */
  rowHeight?: number;
  /** Override the global `tree.wordWrap` setting for row titles. When
   *  omitted, follows the global `tree.wordWrap` setting (off by default).
   *  When enabled, virtualized views measure each visible row's rendered
   *  content with a `ResizeObserver` and grow its slot to fit, so wrapped
   *  titles show their full text instead of clipping. Uses react-arborist
   *  3.10+'s function-form `rowHeight` and `TreeApi.redrawList` under the
   *  hood.
   *  Note: only rows currently in the viewport are measured, so the
   *  virtualized list's total scroll height is approximate (the
   *  unmeasured rows are assumed to be at the default `rowHeight`).
   *  That's a react-window constraint — good enough for a hundreds-of-
   *  rows tree with occasionally-long titles. */
  wrap?: boolean;
  /** Indent per level. Default 14. */
  indent?: number;
  /** Explicit size of the scrolling list of rows, which sits below the
   *  tree's toolbar. Defaults to fitting the visible rows up to the
   *  available space under the toolbar. */
  listWidth?: number;
  listHeight?: number;
  /** Per-slot class-name overrides. See {@link NogginTreeClassNames}. */
  classNames?: NogginTreeClassNames;
  /**
   * Overrides where collaborator icons go. By default the tree works it out
   * from the noggin (see {@link import('./activity').useAgentActivity}): each
   * collaborator's icon is on the last item it touched, or on the closest
   * visible heading above it, until the collaborator is inactive.
   */
  activity?: ItemActivity;
  /**
   * Optional render override for the right-click context menu. The tree
   * always decides the menu's contents — items, labels, shortcuts,
   * enabled/disabled state — but a host can swap the popup
   * implementation (e.g. a VS Code-native menu in the extension) by
   * providing this. Receives the entries the tree built; the host
   * dispatches `entry.onClick()` to fire actions. Item picks auto-dismiss
   * the menu via the bound onClick; outside-click / Escape should call
   * `onClose()`.
   *
   * When omitted, the tree uses its built-in popup.
   */
  renderContextMenu?: (props: TreeContextMenuRenderProps) => ReactNode;
}

// Cursor type the arborist node renderer last requested. Read at drop
// time so we can distinguish "drop on row" (highlight) from "drop
// between rows" (line). Module-scoped because arborist only renders
// one cursor at a time.
const lastCursorType: { current: 'line' | 'highlight' } = { current: 'line' };

/**
 * Everything `Row` needs that isn't in its own `NodeRendererProps`.
 * Passed via {@link RowContext} instead of closed-over props so the
 * `NodeRow` component we hand to react-arborist stays stable across
 * `NogginTree` re-renders — otherwise every click that shifts
 * `selectedPath` would give arborist a new `children` type, which
 * arborist reconciles as "different renderer" and unmounts +
 * remounts every visible row. Remounts thrash ResizeObservers (see
 * wrap mode), lose scroll position, and are just wasted work. With
 * a stable `NodeRow` + context, changing state re-renders the row
 * instances in place instead.
 */
interface RowContextValue {
  props: NogginTreeProps;
  actions: NogginActions;
  treeRef: React.RefObject<TreeApi<NogginNode> | null>;
  usingHostMenu: boolean;
  openHostMenu: (x: number, y: number, node: NogginNode) => void;
  onRowMenuOpen: (node: NogginNode) => void;
  buildEntries: (node: NogginNode, onAfterClick: () => void) => readonly TreeContextMenuEntry[];
  commandOptionsFor: (node: NogginNode) => ItemCardOptions;
  dispatchGesture: (focusedNode: NogginNode, gesture: TreeGesture) => Promise<void>;
  wrap: boolean;
  heightsRef: React.RefObject<Map<string, number>>;
  requestRedraw: () => void;
  /** Alt is held during the current drag: a drop makes a link. */
  altDrag: boolean;
  /** What each row shows before its title (toolbar's "Show" menu). */
  show: TreeRowLabel;
  /** Uniform column width (`<n>ch`) per tree depth so titles align vertically. */
  labelWidthByDepth: ReadonlyMap<number, string>;
  /** Indent per level. */
  indent: number;
  /**
   * Flow view only: the row id for each path. A path can show in several
   * groups, so rename happens on just this row.
   */
  flowIds: ReadonlyMap<string, string> | null;
  /** Flow view only: id of the first visible group header (omits top section gap). */
  firstFlowGroupId: string | null;
  /** Natural view only: row keys kept solely as hierarchy context for visible descendants. */
  filterContextKeys: ReadonlySet<string> | null;
  /** Canonical item keys currently revealed via hover-peek on the state visibility rail. */
  peekedKeys: ReadonlySet<string> | null;
  /** Canonical item keys that anchor active work streams (shown in Natural & Flow). */
  streamAnchorKeys: ReadonlySet<string>;
  /** Live collaborator attention cursors placed on each visible row id (Natural & Flow). */
  attentionByRowId: ReadonlyMap<string, readonly PlacedRowActivity[]>;
  /** Row id currently highlighted as an external file/URL attachment drop target. */
  externalDropRowId: string | null;
  setExternalDropRowId: (id: string | null) => void;
  /** Item-scoped pending notifications keyed by canonical item key. */
  rowNotificationsOf: (row: NogginNode) => readonly NogginStatusCard[];
  /** The note a row shows under its title, if any. */
  rowNoteOf: (row: NogginNode) => ShownNote | undefined;
  /** Count of item-scoped notifications hidden under each visible collapsed ancestor row id. */
  collapsedNotificationCountByRowId: ReadonlyMap<string, number>;
  /** Start inline phantom child creation under a tree row (`+` in the item flyout). */
  onStartPhantomChild: (parentRowId: string, parentKey: string) => void;
  /** Commit the active phantom child item. */
  onCommitPhantomChild: (opts: QuickAddOptions) => Promise<{ newKey: string | null }>;
  /** Cancel and remove the active phantom child row. */
  onCancelPhantomChild: () => void;
}

const PHANTOM_ROW_PREFIX = '__noggin_phantom__:';

function phantomRowIdFor(parentRowId: string): string {
  return `${PHANTOM_ROW_PREFIX}${parentRowId}`;
}

function isPhantomRow(node: NogginNode | null | undefined): boolean {
  return Boolean(node && node.id.startsWith(PHANTOM_ROW_PREFIX));
}

function phantomParentKeyOf(node: NogginNode): string {
  return node.key.startsWith(PHANTOM_ROW_PREFIX)
    ? node.key.slice(PHANTOM_ROW_PREFIX.length)
    : node.key;
}

function injectPhantomChild(
  list: readonly NogginNode[],
  parentRowId: string,
  parentKey: string,
): NogginNode[] {
  let changed = false;
  const next = list.map((node) => {
    if (node.id === parentRowId) {
      changed = true;
      const phantom: NogginNode = {
        id: phantomRowIdFor(parentRowId),
        key: `${PHANTOM_ROW_PREFIX}${parentKey}`,
        path: '',
        title: '',
        status: 'pending',
        noteCount: 0,
        children: [],
      };
      return { ...node, children: [...node.children, phantom] };
    }
    if (node.children.length > 0) {
      const nextChildren = injectPhantomChild(node.children, parentRowId, parentKey);
      if (nextChildren !== node.children) {
        changed = true;
        return { ...node, children: nextChildren };
      }
    }
    return node;
  });
  return changed ? next : (list as NogginNode[]);
}

const RowContext = createContext<RowContextValue | null>(null);

/**
 * The stable renderer identity we hand to arborist. Reads its
 * per-row and per-tree state from {@link RowContext} rather than
 * closing over `NogginTree`'s props, so its component type is
 * frozen for the lifetime of the module and arborist never
 * rebuilds its row list on parent re-renders. All the interesting
 * work happens inside {@link Row}.
 */
function NodeRow(np: NodeRendererProps<NogginNode>) {
  const ctx = useContext(RowContext);
  if (!ctx) throw new Error('NogginTree: NodeRow rendered outside RowContext.Provider');
  if (isPhantomRow(np.node.data)) return <PhantomTreeRow np={np} ctx={ctx} />;
  if (isFlowGroupRow(np.node.data)) return <FlowGroupRow np={np} ctx={ctx} />;
  return <Row np={np} ctx={ctx} />;
}
NodeRow.displayName = 'NogginTreeRow';

// Extra whitespace above each per-state Flow section after the first,
// replacing the old full-width border-top divider lines.
const FLOW_GROUP_TOP_GAP = 14;

const EMPTY_STRING_SET: ReadonlySet<string> = new Set();
const EMPTY_NUMBER_MAP: ReadonlyMap<string, number> = new Map();
const EMPTY_CARDS: readonly NogginStatusCard[] = [];
const NO_NODES: NogginNode[] = [];

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const v of a) {
    if (!b.has(v)) return false;
  }
  return true;
}

/** An item to bring into sight once `view` is showing. */
interface RevealTarget {
  readonly id: string;
  readonly view: TreeView;
}

/** Find the canonical ancestor chain `[...ancestors, target]` for `itemKey` in `nodes`. */
function findCanonicalLineage(nodes: readonly NogginNode[], itemKey: string): NogginNode[] | null {
  for (const n of nodes) {
    if (n.linkTo) continue;
    if (n.key === itemKey) return [n];
    if (n.children.length > 0) {
      const sub = findCanonicalLineage(n.children, itemKey);
      if (sub) return [n, ...sub];
    }
  }
  return null;
}

const NO_HIDDEN_STATES: readonly HiddenStateEntry[] = [];

/** A row of the list, as the page showed it. */
interface RowShot {
  rowId: string;
  itemKey: string;
  rowEl: HTMLElement;
  treeItemEl: HTMLElement;
  isOpen: boolean;
  top: number;
  height: number;
  scrollTop: number;
  indentLeft: number;
  labelText: string;
  title: string;
  stateEl: HTMLElement | null;
  stateLabel: string | null;
  titleEl: HTMLElement | null;
  titleRect: {
    left: number;
    top: number;
    width: number;
    height: number;
    color: string;
    font: string;
    lineHeight: string;
  } | null;
}

function rowShotsOf(treeBody: HTMLElement, layer: HTMLElement, scrollTop: number): Map<string, RowShot> {
  const layerRect = layer.getBoundingClientRect();
  const shots = new Map<string, RowShot>();
  treeBody.querySelectorAll<HTMLElement>('.noggin-row:is([data-row-id], [data-flow-group])').forEach((rowEl) => {
    const rowId = rowEl.getAttribute('data-row-id') ?? rowEl.getAttribute('data-flow-group');
    if (!rowId) return;
    const treeItemEl = rowEl.closest<HTMLElement>('[role="treeitem"]') ?? rowEl;
    const rect = rowEl.getBoundingClientRect();
    const titleEl = rowEl.querySelector<HTMLElement>('.noggin-item-title-anchor > .title, :scope > .title');
    const labelEl = rowEl.querySelector<HTMLElement>('.noggin-row-line > .row-label, :scope > .row-label');
    const stateEl = rowEl.querySelector<HTMLElement>('.done-icon:not(.noggin-work-indicator)');
    let titleRect: RowShot['titleRect'] = null;
    if (titleEl) {
      const { left, top, width, height } = titleEl.getBoundingClientRect();
      const { color, font, lineHeight } = getComputedStyle(titleEl);
      titleRect = { left: left - layerRect.left, top: top - layerRect.top, width, height, color, font, lineHeight };
    }
    shots.set(rowId, {
      rowId,
      // A group's heading has no item.
      itemKey: rowEl.getAttribute('data-item-key') ?? '',
      rowEl,
      treeItemEl,
      isOpen: treeItemEl.getAttribute('aria-expanded') === 'true',
      top: rect.top - layerRect.top,
      height: rect.height,
      scrollTop,
      indentLeft: parseFloat(rowEl.style.paddingLeft || '0') || 0,
      labelText: labelEl?.textContent ?? '',
      title: titleEl?.textContent ?? '',
      stateEl,
      stateLabel: stateEl?.getAttribute('aria-label') ?? null,
      titleEl,
      titleRect,
    });
  });
  return shots;
}
/** Whether the user's chosen effect is showing what comes and goes. */
const isDrawnOver = (motion: Motion) => motion.effect !== null && canDrawEffects() && !motion.isStill();

export function NogginTree(props: NogginTreeProps) {
  const settingsLocation = props.fileId ?? props.actions.noggin.location ?? undefined;
  const viewStateKey = settingsLocation ?? '';
  const viewStates = getNogginViewStates(props.actions.noggin, viewStateKey);
  const [, scopeChanged] = useReducer((n: number) => n + 1, 0);
  const setCollaboratorScope = useCallback((scope: CollaboratorScope) => {
    viewStates.collaboratorScope = scope;
    scopeChanged();
  }, [viewStates]);
  const collaboratorScope = viewStates.collaboratorScope ?? (props.initialScope === 'connected' ? CONNECTED : EVERYTHING);
  const collaborator = useCollaboratorFilter(props.actions.noggin, collaboratorScope);
  const [showSetting, setShowSetting] = useSetting('item.titlePrefix', settingsLocation);
  const show = toTreeRowLabel(showSetting);
  const [viewSetting, setView] = useSetting('tree.view', settingsLocation);
  const view = toTreeView(viewSetting);
  const livePresence = useCollaboratorPresence();
  const ownActivity = useAgentActivity(props.activity ? null : props.actions.noggin, { livePresence });
  const activity = props.activity ?? ownActivity;
  const [search, setSearch] = useState('');
  const [peekedState, setPeekedState] = useState<ItemState | null>(null);
  useEffect(() => {
    setSearch('');
    setPeekedState(null);
  }, [props.fileId, props.actions.noggin]);
  const supportsStateFilter = viewSupportsStateFilter(view);
  useEffect(() => {
    if (!supportsStateFilter) setPeekedState(null);
  }, [supportsStateFilter]);
  const [hiddenSetting, setHiddenStates] = useSetting('tree.hiddenStates', settingsLocation);
  const hiddenStates = useMemo(() => toHiddenStates(hiddenSetting), [hiddenSetting]);
  const stateCounts = useMemo(() => computeStateVisibilityCounts(props.nodes), [props.nodes]);
  const effectiveHiddenStates = useMemo(
    () => (peekedState ? setHiddenStateMode(hiddenStates, peekedState, 'show') : hiddenStates),
    [hiddenStates, peekedState],
  );
  const peekedKeys = useMemo(
    () => peekedItemKeysOf(props.nodes, hiddenStates, peekedState),
    [props.nodes, hiddenStates, peekedState],
  );
  const viewHiddenStates = useMemo<readonly HiddenStateEntry[]>(
    () => (supportsStateFilter ? effectiveHiddenStates : []),
    [supportsStateFilter, effectiveHiddenStates],
  );
  const viewPeekedKeys = supportsStateFilter ? peekedKeys : null;
  const [autoFold, setAutoFold] = useSetting('tree.autoFold', settingsLocation);
  const [wordWrapSetting, setWordWrap] = useSetting('tree.wordWrap');
  const [stateColoredTitles] = useSetting('tree.stateColoredTitles');
  const wrap = props.wrap ?? wordWrapSetting;
  const foldNowRef = useRef<(() => void) | null>(null);
  const expandAllRef = useRef<(() => void) | null>(null);
  const collapseAllRef = useRef<(() => void) | null>(null);
  const revealRef = useRef<RevealTarget | null>(null);
  const [revealNonce, setRevealNonce] = useState(0);
  const [reportedInlineNotifKeys, setReportedInlineNotifKeys] = useState<{
    view: TreeView;
    keys: ReadonlySet<string>;
  }>(() => ({ view: 'natural', keys: EMPTY_STRING_SET }));
  const reportInlineNotifKeys = useCallback((forView: TreeView, keys: ReadonlySet<string>) => {
    setReportedInlineNotifKeys((prev) => (
      prev.view === forView && setsEqual(prev.keys, keys)
        ? prev
        : { view: forView, keys }
    ));
  }, []);
  const handleOrientInlineNotifKeys = useCallback(
    (keys: ReadonlySet<string>) => reportInlineNotifKeys('orient', keys),
    [reportInlineNotifKeys],
  );
  const handlePulseInlineNotifKeys = useCallback(
    (keys: ReadonlySet<string>) => reportInlineNotifKeys('timeline', keys),
    [reportInlineNotifKeys],
  );
  const handleTreeInlineNotifKeys = useCallback(
    (keys: ReadonlySet<string>) => reportInlineNotifKeys(view, keys),
    [reportInlineNotifKeys, view],
  );
  const recent = useTimeline(props.actions.noggin, props.fileId);
  // Marking done an item with open subitems or open prerequisites opens
  // the close dialog; archiving/unarchiving with matching descendants
  // opens the archive subtree dialog. Hoisted above the view switch so
  // Natural, Flow, Pulse, and Orient all share the exact same gates.
  const gate = useMarkDoneGate(props.actions);
  const archiveGate = useArchiveGate(gate.actions);
  const gatedActions = archiveGate.actions;
  const filterActions = useMemo<FilterActions>(() => ({
    clearSearch: () => setSearch(''),
    showEverything: () => setCollaboratorScope(EVERYTHING),
    showStates: (states) => setHiddenStates(
      states.reduce<readonly HiddenStateEntry[]>((hidden, state) => setHiddenStateMode(hidden, state, 'show'), hiddenStates),
    ),
  }), [setCollaboratorScope, setHiddenStates, hiddenStates]);
  // Switch to `target` and bring the item into sight there, first lifting
  // any search, collaborator filter, or hidden state that would hide it.
  // `id` is a row id: under a link it ends in `>` plus the item's key.
  const revealInView = useCallback((id: string, target: TreeView) => {
    const noggin = props.actions.noggin;
    const itemKey = itemFor(noggin, id.slice(id.lastIndexOf('>') + 1))?.key;
    if (!itemKey) return;
    const lineage = findCanonicalLineage(props.nodes, itemKey);
    const targetNode = lineage?.[lineage.length - 1];
    const term = search.trim().toLowerCase();
    if (term && (!targetNode || !nodeMatchesSearch(targetNode, term))) {
      setSearch('');
    }
    if (collaborator && !collaborator.hasItem(itemKey)) setCollaboratorScope(EVERYTHING);
    if (lineage && hiddenStates.length > 0 && viewSupportsStateFilter(target)) {
      const hiding = statesHiding(lineage, parseHiddenStates(hiddenStates));
      if (hiding.size > 0) filterActions.showStates([...hiding]);
    }
    // Only the tree shows an item in several places; elsewhere it has one row, named by its key.
    const rowId = target === 'natural' || target === 'flow' ? id : itemKey;
    revealRef.current = { id: rowId, view: target };
    setRevealNonce((n) => n + 1);
    props.onSelect(rowId);
    setView(target);
  }, [props.actions.noggin, props.nodes, props.onSelect, search, collaborator, setCollaboratorScope, hiddenStates, filterActions, setView]);
  const jumpToNotificationItem = useCallback((itemKey: string) => {
    revealInView(itemKey, view === 'flow' ? 'flow' : 'natural');
  }, [revealInView, view]);
  const rootElRef = useRef<HTMLDivElement | null>(null);
  const rootFlightLayerRef = useRef<HTMLDivElement | null>(null);
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  const setRootNode = useCallback((el: HTMLDivElement | null) => {
    rootElRef.current = el;
    setRootEl(el);
  }, []);
  // The tree scrolls to a revealed row itself; the other views are plain
  // scrolling lists. Orient leaves many items out, so when it has no row
  // for the item, show the closest parent it does have.
  useEffect(() => {
    const target = revealRef.current;
    if (!target || target.view !== view || view === 'natural' || view === 'flow') return;
    revealRef.current = null;
    const rows = Array.from(rootElRef.current?.querySelectorAll<HTMLElement>('[data-item-key]') ?? []);
    const lineage = findCanonicalLineage(props.nodes, target.id) ?? [];
    for (const node of [...lineage].reverse()) {
      const row = rows.find((el) => el.dataset.itemKey === node.key);
      if (row) {
        row.scrollIntoView?.({ block: 'center' });
        return;
      }
    }
  }, [view, revealNonce, props.nodes]);
  const motion = useMotion();
  const { all: statusCards } = useNotificationsForNoggin(props.actions.noggin.location);
  const cards = useMemo(() => statusCards.map(({ id, cardKey, collaboratorId, kind, run, itemKey }) => {
    const isRunning = kind === 'running';
    return { id, cardKey, by: collaboratorId, isRunning, startedFrom: isRunning && run?.origin === 'item' ? itemKey : undefined };
  }), [statusCards]);
  const noteAdding = useMoments(rootEl, rootFlightLayerRef, motion, {
    noggin: props.actions.noggin,
    showing: JSON.stringify([view, props.fileId, search, collaboratorScope]),
    hasChips: view !== 'timeline',
    nodes: props.nodes,
    listed: () => (view === 'flow' ? buildFlowForest(props.nodes, viewHiddenStates) : props.nodes),
    activity,
    hiddenStates: supportsStateFilter ? hiddenStates : NO_HIDDEN_STATES,
    peeking: peekedState !== null,
    cards,
  });
  const noteTypedIn = useCallback((field: string) => {
    noteAdding.typedIn(rootElRef.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(field) ?? null);
  }, [noteAdding]);
  const quickAdd = (opts: QuickAddOptions) => {
    noteTypedIn('.noggin-quick-add-input');
    return props.actions.quickAdd(opts);
  };
  const viewActions = useMemo<NogginActions>(() => {
    const addFrom = (add: NogginActions['addChild']) => (key: NogginItemKey) => {
      noteAdding.from(key);
      return add(key);
    };
    return {
      ...gatedActions,
      addSiblingAfter: addFrom(gatedActions.addSiblingAfter),
      addSiblingBefore: addFrom(gatedActions.addSiblingBefore),
      addChild: addFrom(gatedActions.addChild),
      addFirstSibling: addFrom(gatedActions.addFirstSibling),
      addLastSibling: addFrom(gatedActions.addLastSibling),
      quickAdd: (opts) => {
        noteTypedIn('.noggin-phantom-child-input');
        return gatedActions.quickAdd(opts);
      },
      rename: (key, title) => {
        noteAdding.titled(rootElRef.current?.querySelector<HTMLInputElement>('.noggin-row-rename') ?? null, key);
        return gatedActions.rename(key, title);
      },
    };
  }, [gatedActions, noteAdding, noteTypedIn]);
  const [rootWidth, setRootWidth] = useState(0);
  useLayoutEffect(() => {
    if (!rootEl) return;
    const measure = (width: number) => {
      const next = Math.round(width);
      setRootWidth((prev) => (prev === next ? prev : next));
    };
    measure(rootEl.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const borderWidth = entry.borderBoxSize?.[0]?.inlineSize;
      measure(borderWidth ?? rootEl.getBoundingClientRect().width);
    });
    observer.observe(rootEl);
    return () => observer.disconnect();
  }, [rootEl]);

  const isReadOnly = Boolean(props.actions.readOnly || props.actions.noggin.readOnly);
  const quickAddSelection = useMemo(() => {
    const node = props.selectedId ? findById(props.nodes, props.selectedId) : null;
    return node ? { itemKey: node.linkTo ?? node.key, rowKey: node.key } : null;
  }, [props.nodes, props.selectedId]);
  const { runIn, canRunInNestedSession, canRunInCurrentSession } = useSkillExecution();
  const { onRunSkill, onStartNewSession } = props;
  const withNewItem = (key: string, run: (target: NogginSkillItemTarget) => void) => {
    const { noggin } = props.actions;
    const item = itemFor(noggin, key);
    const path = item && noggin.pathOf(item);
    if (item && path) run({ key: item.key, path, title: item.title });
  };

  const quickAddControl = isReadOnly ? null : (
    <QuickAddPill
      onQuickAdd={quickAdd}
      spot={quickAddSpot(props.actions.noggin)}
      readOnly={isReadOnly}
      scopeRef={rootElRef}
      selection={quickAddSelection}
      skills={props.skills}
      onRunSkill={onRunSkill && ((skill, key) => withNewItem(key, (target) => {
        const mode = resolveEffectiveSkillMode(runIn, { canRunInNestedSession, canRunInCurrentSession });
        if (mode === 'nested') noteChatLaunch(target.key);
        onRunSkill(skill, target, mode);
      }))}
      onStartNewSession={onStartNewSession && ((key) => withNewItem(key, (target) => {
        noteChatLaunch(target.key);
        onStartNewSession(target);
      }))}
    />
  );

  const isEmptyState = props.nodes.length === 0 && Boolean(props.emptyState);
  const inlineNotificationItemKeys = !isEmptyState && reportedInlineNotifKeys.view === view
    ? reportedInlineNotifKeys.keys
    : EMPTY_STRING_SET;

  const renderChrome = (body: ReactNode) => (
    <TreeToolbar
      noggin={props.actions.noggin}
      activity={activity}
      onSelectItem={props.onSelect}
      inlineNotificationItemKeys={inlineNotificationItemKeys}
      onJumpToNotificationItem={jumpToNotificationItem}
      view={view}
      onViewChange={setView}
      titlePrefix={show}
      onTitlePrefixChange={setShowSetting}
      hiddenStates={hiddenStates}
      onHiddenStatesChange={setHiddenStates}
      stateCounts={stateCounts}
      onPeekStateChange={setPeekedState}
      collaboratorScope={collaboratorScope}
      onCollaboratorScopeChange={setCollaboratorScope}
      autoFold={autoFold}
      onAutoFoldChange={setAutoFold}
      onFoldDetailsNow={() => foldNowRef.current?.()}
      onExpandAll={() => expandAllRef.current?.()}
      onCollapseAll={() => collapseAllRef.current?.()}
      wordWrap={wrap}
      onWordWrapChange={setWordWrap}
      search={search}
      onSearchChange={setSearch}
      rootWidth={rootWidth}
      quickAdd={quickAddControl}
    >
      {body}
    </TreeToolbar>
  );
  // Keep `.noggin-tree-root` and `<TreeToolbar>` mounted in one stable tree
  // position across view switches
  // so floating palettes, hover state, ResizeObservers, and keyboard focus
  // never tear down or flicker when switching views.
  const isInteractiveView = view !== 'orient' && view !== 'timeline' && !isEmptyState;
  const body = isEmptyState ? (
    <div className="noggin-tree-body">{props.emptyState}</div>
  ) : view === 'orient' ? (
    <NogginOrient
      key={props.fileId}
      noggin={props.actions.noggin}
      fileKey={viewStateKey}
      actions={viewActions}
      nodes={props.nodes}
      show={show}
      selectedId={props.selectedId}
      hiddenStates={viewHiddenStates}
      collaborator={collaborator}
      search={search}
      filterActions={filterActions}
      activity={activity}
      onSelect={props.onSelect}
      onOpenDetails={props.onOpenDetails}
      onRevealInView={revealInView}
      onOpenPulse={() => setView('timeline')}
      onInlineNotificationKeysChange={handleOrientInlineNotifKeys}
      onRowDragStart={props.onRowDragStart}
      skills={props.skills}
      onRunSkill={props.onRunSkill}
      onStartNewSession={props.onStartNewSession}
      renderContextMenu={props.renderContextMenu}
      style={{ width: props.listWidth, height: props.listHeight }}
    />
  ) : view === 'timeline' ? (
    <NogginPulse
      key={props.fileId}
      noggin={props.actions.noggin}
      fileKey={viewStateKey}
      actions={viewActions}
      nodes={props.nodes}
      recent={recent}
      show={show}
      selectedId={props.selectedId}
      collaborator={collaborator}
      search={search}
      filterActions={filterActions}
      onSelect={props.onSelect}
      onOpenDetails={props.onOpenDetails}
      onRevealInView={revealInView}
      onInlineNotificationKeysChange={handlePulseInlineNotifKeys}
      onRowDragStart={props.onRowDragStart}
      skills={props.skills}
      onRunSkill={props.onRunSkill}
      onStartNewSession={props.onStartNewSession}
      renderContextMenu={props.renderContextMenu}
      style={{ width: props.listWidth, height: props.listHeight }}
    />
  ) : (
    <InteractiveTree
      {...props}
      activity={activity}
      viewStateKey={viewStateKey}
      wrap={wrap}
      actions={viewActions}
      view={view}
      show={show}
      search={search}
      hiddenStates={viewHiddenStates}
      peekedKeys={viewPeekedKeys}
      collaborator={collaborator}
      filterActions={filterActions}
      autoFold={autoFold}
      foldNowRef={foldNowRef}
      expandAllRef={expandAllRef}
      collapseAllRef={collapseAllRef}
      revealRef={revealRef}
      revealNonce={revealNonce}
      onInlineNotificationKeysChange={handleTreeInlineNotifKeys}
      onRevealInView={revealInView}
      treeRootRef={rootElRef}
      rootFlightLayerRef={rootFlightLayerRef}
      motion={motion}
      onDropping={noteAdding.dropping}
    />
  );

  return (
    <>
      {gate.dialog}
      {archiveGate.dialog}
      <div
        ref={setRootNode}
        className={cn(
          'noggin-tree-root',
          wrap && 'noggin-tree--wrap',
          view === 'orient' && 'noggin-tree--orient',
          view === 'timeline' && !isEmptyState && 'noggin-tree--timeline',
          isInteractiveView && stateColoredTitles && 'noggin-tree--state-titles',
          props.classNames?.root,
        )}
      >
        {renderChrome(body)}
        <div
          ref={rootFlightLayerRef}
          className="noggin-attention-flight-layer noggin-attention-flight-layer--root"
          aria-hidden="true"
        />
      </div>
    </>
  );
}

function InteractiveTree(props: NogginTreeProps & {
  viewStateKey: string;
  view: Exclude<TreeView, 'orient' | 'timeline'>;
  show: TreeRowLabel;
  search: string;
  hiddenStates: readonly HiddenStateEntry[];
  peekedKeys: ReadonlySet<string> | null;
  collaborator: CollaboratorFilter | null;
  filterActions: FilterActions;
  autoFold: boolean;
  foldNowRef: MutableRefObject<(() => void) | null>;
  expandAllRef: MutableRefObject<(() => void) | null>;
  collapseAllRef: MutableRefObject<(() => void) | null>;
  revealRef: MutableRefObject<RevealTarget | null>;
  revealNonce: number;
  onInlineNotificationKeysChange?: (keys: ReadonlySet<string>) => void;
  onRevealInView?: (id: string, view: TreeView) => void;
  treeRootRef: MutableRefObject<HTMLDivElement | null>;
  rootFlightLayerRef: MutableRefObject<HTMLDivElement | null>;
  motion: Motion;
  /** The user dropped the item with this key in another place. */
  onDropping: (key: string) => void;
}) {
  const {
    nodes, fileId, viewStateKey, selectedId, renamingId, rowHeight = 22, indent = 14, listWidth, listHeight,
    wrap: requestedWrap = false, view, show, search, hiddenStates, peekedKeys, collaborator, filterActions, autoFold, foldNowRef, expandAllRef, collapseAllRef, revealRef, revealNonce, onInlineNotificationKeysChange, onRevealInView,
    treeRootRef, rootFlightLayerRef, motion,
  } = props;
  const treeRef = useRef<TreeApi<NogginNode> | null>(null);
  const searchTerm = search.trim().toLowerCase();
  // Null when showing everyone's items. A row being named always shows, so
  // one just added doesn't vanish before it has a title.
  const matchesCollaborator = useMemo(
    () => collaborator && ((itemKey: string) => itemKey === renamingId || collaborator.hasItem(itemKey)),
    [collaborator, renamingId],
  );
  const wrap = requestedWrap;
  const parsedHidden = useMemo(() => parseHiddenStates(hiddenStates), [hiddenStates]);
  const hiddenBranchKeys = useMemo(
    () => hiddenBranchKeysOf(nodes, parsedHidden.hiddenBranches),
    [nodes, parsedHidden.hiddenBranches],
  );
  const waitingGatedKeys = useMemo(
    () => (parsedHidden.hiddenItems.has('waiting') ? waitingGatedKeysOf(nodes) : null),
    [nodes, parsedHidden.hiddenItems],
  );
  // In the flow view a filtered-out state hides its group (and branch hides prune subtrees across groups).
  const flowNodes = useMemo(
    () => (view === 'flow'
      ? buildFlowForest(
          nodes,
          hiddenStates,
          matchesCollaborator ?? undefined,
        )
      : null),
    [view, nodes, hiddenStates, matchesCollaborator],
  );
  const flowIds = useMemo(() => (flowNodes ? flowRowIds(flowNodes) : null), [flowNodes]);
  const flowPlaces = useMemo(() => (view === 'flow' ? flowPlacesOf(nodes) : null), [view, nodes]);
  const naturalFiltered = useMemo(
    () => (!flowNodes && (hiddenStates.length > 0 || matchesCollaborator)
      ? filterTreeWithContext(
          nodes,
          (node) => !parsedHidden.hiddenItems.has(stateOf(node))
            && !(waitingGatedKeys?.has(node.linkTo ?? node.key))
            && (!matchesCollaborator || matchesCollaborator(node.linkTo ?? node.key)),
          parsedHidden.hiddenBranches.size > 0
            ? {
                pruneSubtree: (node) => parsedHidden.hiddenBranches.has(stateOf(node))
                  || hiddenBranchKeys.has(node.linkTo ?? node.key),
              }
            : undefined,
        )
      : null),
    [flowNodes, nodes, hiddenStates.length, parsedHidden, hiddenBranchKeys, waitingGatedKeys, matchesCollaborator],
  );
  const filterContextKeys = naturalFiltered && naturalFiltered.contextKeys.size > 0
    ? naturalFiltered.contextKeys
    : null;
  const filteredNodes: NogginNode[] = flowNodes ?? naturalFiltered?.nodes ?? nodes;
  // Flow keeps a heading for each group, even with nothing in it.
  const hasFilteredOutAll = nodes.length > 0
    && (Boolean(matchesCollaborator) || hiddenStates.length > 0)
    && filteredNodes.every((node) => isFlowGroupRow(node) && node.children.length === 0);
  const shownNodes = hasFilteredOutAll ? NO_NODES : filteredNodes;
  const [phantomChild, setPhantomChild] = useState<{ parentRowId: string; parentKey: string } | null>(null);
  useEffect(() => {
    setPhantomChild(null);
  }, [fileId, props.actions.noggin, view]);

  const treeData = useMemo<NogginNode[]>(
    () => (phantomChild ? injectPhantomChild(shownNodes, phantomChild.parentRowId, phantomChild.parentKey) : shownNodes),
    [shownNodes, phantomChild],
  );
  const hasSearchResults = !searchTerm || hasSearchMatch(shownNodes, searchTerm);
  const showEmptyMessage = !hasSearchResults || hasFilteredOutAll;
  // The arborist row id that shows canonical row id `id`.
  const rowIdFor = (id: string): string | null => (flowIds
    ? flowIds.get(id) ?? null
    : findById(shownNodes, id)?.id ?? findById(nodes, id)?.id ?? null);

  // ── Variable-height measurement (wrap mode) ──────────────────────
  // When `wrap` is on, each visible row measures its own natural
  // rendered height with a `ResizeObserver` (see the Row component
  // below) and writes it into this map keyed by the node's row `id`.
  // `rowHeight` (the value we hand to react-arborist) becomes
  // a function that reads from the map, falling back to the numeric
  // default for rows that haven't reported yet. When any row's
  // measurement changes, the Row calls `treeRef.current.redrawList(0)`
  // to invalidate react-window's cached offsets so the new size
  // takes effect.
  //
  // Ref-backed so we don't re-render the whole tree on every
  // measurement update — react-arborist reads the function on demand,
  // and redrawList tells it when to re-read.
  const heightsRef = useRef<Map<string, number>>(new Map());

  // Reset measurements when wrap/view toggles or the file changes — stale
  // heights from a different noggin (or a different mode) would drive
  // wrong row sizes on the first paint of the new state.
  useLayoutEffect(() => {
    heightsRef.current.clear();
    treeRef.current?.redrawList(0);
  }, [wrap, view, fileId]);

  const mountKey = `${fileId ?? viewStateKey}:${view}`;
  const overridesRef = useRef<Map<string, FoldOverride>>(new Map());
  const foldableIdsRef = useRef<Set<string>>(new Set());
  const suppressToggleRef = useRef(false);
  const autoFoldRef = useRef(autoFold);
  autoFoldRef.current = autoFold;
  const prevAutoFoldRef = useRef(autoFold);
  const prevMountKeyRef = useRef<string | null>(null);

  const persistFoldMeta = useCallback(() => {
    const cached = getNogginViewStates(props.actions.noggin, viewStateKey)[view];
    cached.overrides = new Map(overridesRef.current);
    cached.foldableIds = new Set(foldableIdsRef.current);
    cached.autoFoldAtSave = autoFoldRef.current;
  }, [props.actions.noggin, viewStateKey, view]);

  const initialFold = useMemo(() => {
    const cached = getNogginViewStates(props.actions.noggin, viewStateKey)[view];
    if (view === 'flow') {
      if (cached.openState !== null) {
        return {
          openState: { ...cached.openState } as Record<string, boolean>,
          foldableIds: new Set(cached.foldableIds),
          overrides: new Map(cached.overrides),
          restored: true,
          autoFoldAtSave: cached.autoFoldAtSave,
        };
      }
      if (autoFold) {
        const activeRowId = selectedId ? (rowIdFor(selectedId) ?? selectedId) : null;
        const computed = computeInitialAutoFoldOpenState(shownNodes, activeRowId);
        return {
          ...computed,
          restored: false,
          autoFoldAtSave: true as boolean | null,
        };
      }
      return {
        openState: { [flowGroupId('done')]: false, [flowGroupId('archived')]: false } as Record<string, boolean>,
        foldableIds: new Set<string>(),
        overrides: new Map<string, FoldOverride>(),
        restored: false,
        autoFoldAtSave: false as boolean | null,
      };
    }
    if (cached.openState !== null) {
      return {
        openState: { ...cached.openState } as Record<string, boolean>,
        foldableIds: new Set(cached.foldableIds),
        overrides: new Map(cached.overrides),
        restored: true,
        autoFoldAtSave: cached.autoFoldAtSave,
      };
    }
    if (autoFold) {
      const computed = computeInitialAutoFoldOpenState(shownNodes, selectedId ?? null);
      return {
        ...computed,
        restored: false,
        autoFoldAtSave: true as boolean | null,
      };
    }
    return {
      openState: undefined as Record<string, boolean> | undefined,
      foldableIds: new Set<string>(),
      overrides: new Map<string, FoldOverride>(),
      restored: false,
      autoFoldAtSave: false as boolean | null,
    };
    // Recomputed only when the ArboristTree instance remounts (noggin, fileId, or view changes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mountKey, props.actions.noggin]);

  const firstFlowGroupId = view === 'flow' ? shownNodes[0]?.id ?? null : null;
  const [toggleTick, setToggleTick] = useState(0);
  const [contentHeight, setContentHeight] = useState<number>(() => {
    const collapsed = initialFold.openState
      ? new Set(Object.entries(initialFold.openState).filter(([, open]) => !open).map(([id]) => id))
      : undefined;
    const flowGaps = view === 'flow' ? Math.max(0, shownNodes.length - 1) * FLOW_GROUP_TOP_GAP : 0;
    return countInitialVisibleNodes(shownNodes, collapsed) * rowHeight + flowGaps;
  });

  const applyFoldResult = useCallback((tree: TreeApi<NogginNode>, result: ReconcileAutoFoldResult) => {
    foldableIdsRef.current = result.foldableIds;
    const changed = result.toClose.length > 0 || result.toOpen.length > 0;
    if (changed) {
      suppressToggleRef.current = true;
      try {
        for (const id of result.toClose) tree.close(id, false);
        for (const id of result.toOpen) tree.open(id, false);
        tree.redrawList(0);
        if (result.reselectId) {
          try { tree.focus(result.reselectId, { scroll: false }); } catch { /* ignore */ }
        }
      } finally {
        suppressToggleRef.current = false;
      }
      if (result.reselectId) {
        const targetNode = findById(shownNodes, result.reselectId);
        if (!targetNode || !isFlowGroupRow(targetNode)) {
          const canonical = baseRowId(result.reselectId);
          if (canonical !== selectedId) props.onSelect(canonical);
        }
      }
      setToggleTick((t) => t + 1);
    }
    persistFoldMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, props.onSelect, persistFoldMeta, shownNodes]);

  foldNowRef.current = () => {
    if (searchTerm) return;
    const tree = treeRef.current;
    if (!tree) return;
    const activeRowId = selectedId ? (rowIdFor(selectedId) ?? selectedId) : null;
    const result = reconcileAutoFold({
      mode: 'fold-now',
      nodes: shownNodes,
      overrides: overridesRef.current,
      currentOpen: (id) => tree.isOpen(id),
      selectedId: activeRowId,
    });
    applyFoldResult(tree, result);
  };

  expandAllRef.current = () => {
    if (searchTerm) return;
    const tree = treeRef.current;
    if (!tree) return;
    const parentIds = collectParentIds(shownNodes);
    suppressToggleRef.current = true;
    try {
      tree.openAll();
      tree.redrawList(0);
    } finally {
      suppressToggleRef.current = false;
    }
    if (autoFold) {
      for (const id of parentIds) {
        recordUserToggle(overridesRef.current, id, true, foldableIdsRef.current);
      }
      persistFoldMeta();
    }
    setToggleTick((t) => t + 1);
  };

  collapseAllRef.current = () => {
    if (searchTerm) return;
    const tree = treeRef.current;
    if (!tree) return;
    const parentIds = collectParentIds(shownNodes);
    const activeRowId = selectedId ? (rowIdFor(selectedId) ?? selectedId) : null;
    const reselectId = activeRowId
      ? outermostCollapsedAncestor(shownNodes, activeRowId, parentIds)
      : null;
    suppressToggleRef.current = true;
    try {
      tree.closeAll();
      tree.redrawList(0);
      if (reselectId) {
        try { tree.focus(reselectId, { scroll: false }); } catch { /* ignore */ }
      }
    } finally {
      suppressToggleRef.current = false;
    }
    if (autoFold) {
      for (const id of parentIds) {
        recordUserToggle(overridesRef.current, id, false, foldableIdsRef.current);
      }
      persistFoldMeta();
    }
    if (reselectId) {
      const targetNode = shownNodes.find((n) => n.id === reselectId);
      if (targetNode && !isFlowGroupRow(targetNode)) {
        const canonical = baseRowId(reselectId);
        if (canonical !== selectedId) props.onSelect(canonical);
      }
    }
    setToggleTick((t) => t + 1);
  };

  useEffect(() => () => {
    foldNowRef.current = null;
    expandAllRef.current = null;
    collapseAllRef.current = null;
  }, [foldNowRef, expandAllRef, collapseAllRef]);

  // Persist open/collapse state and scroll position continuously for this view
  // so switching views (or switching active noggins) never rebuilds or resets
  // what the user had expanded/collapsed or scrolled to.
  useLayoutEffect(() => {
    const tree = treeRef.current;
    if (!tree) return;
    const cached = getNogginViewStates(props.actions.noggin, viewStateKey)[view];

    const saveOpenState = () => {
      cached.openState = { ...tree.openState };
      if (view === 'natural') {
        cached.overrides = new Map(overridesRef.current);
        cached.foldableIds = new Set(foldableIdsRef.current);
        cached.autoFoldAtSave = autoFoldRef.current;
      }
    };
    saveOpenState();
    const unsubscribe = tree.store.subscribe(saveOpenState);

    if (cached.scrollTop > 0) {
      tree.list.current?.scrollTo(cached.scrollTop);
      if (tree.listEl.current) {
        tree.listEl.current.scrollTop = cached.scrollTop;
      }
    }

    const listEl = tree.listEl.current;
    const onScroll = () => {
      if (!listEl) return;
      cached.scrollTop = listEl.scrollTop;
    };
    listEl?.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      unsubscribe();
      listEl?.removeEventListener('scroll', onScroll);
    };
  }, [mountKey, props.actions.noggin, view, viewStateKey]);

  useLayoutEffect(() => {
    const activeRowId = selectedId ? (rowIdFor(selectedId) ?? selectedId) : null;
    const mountedNow = prevMountKeyRef.current !== mountKey;
    if (mountedNow) {
      prevMountKeyRef.current = mountKey;
      overridesRef.current = new Map(initialFold.overrides);
      foldableIdsRef.current = new Set(initialFold.foldableIds);
      if (initialFold.restored && initialFold.autoFoldAtSave !== null && initialFold.autoFoldAtSave !== autoFold) {
        const tree = treeRef.current;
        if (autoFold && tree && !searchTerm) {
          prevAutoFoldRef.current = true;
          const result = reconcileAutoFold({
            mode: 'enable',
            nodes: shownNodes,
            overrides: overridesRef.current,
            currentOpen: (id) => tree.isOpen(id),
            selectedId: activeRowId,
          });
          applyFoldResult(tree, result);
        } else {
          overridesRef.current.clear();
          foldableIdsRef.current = new Set();
          prevAutoFoldRef.current = autoFold;
        }
      } else {
        prevAutoFoldRef.current = autoFold;
      }
      persistFoldMeta();
      return;
    }

    const tree = treeRef.current;
    if (!tree) return;

    if (!autoFold) {
      if (prevAutoFoldRef.current) {
        overridesRef.current.clear();
        foldableIdsRef.current = new Set();
        prevAutoFoldRef.current = false;
        persistFoldMeta();
      }
      return;
    }

    // Pause auto-fold while searching; react-arborist keeps search open state
    // separate from the unfiltered map and restores it when search clears.
    if (searchTerm) return;

    const mode = prevAutoFoldRef.current ? 'update' : 'enable';
    prevAutoFoldRef.current = true;
    const result = reconcileAutoFold({
      mode,
      nodes: shownNodes,
      overrides: overridesRef.current,
      currentOpen: (id) => tree.isOpen(id),
      selectedId: activeRowId,
    });
    applyFoldResult(tree, result);
    persistFoldMeta();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, mountKey, initialFold, autoFold, searchTerm, shownNodes, selectedId, applyFoldResult, persistFoldMeta]);

  const syncContentHeight = useCallback(() => {
    const tree = treeRef.current;
    if (!tree) return;
    const next = tree.rowTopPosition(tree.visibleNodes.length);
    setContentHeight((prev) => (prev === next ? prev : next));
  }, []);

  const redrawScheduledRef = useRef(false);
  const requestRedraw = useCallback(() => {
    // Coalesce bursts of measurement callbacks (arborist paints ~10
    // rows on mount, each fires its ResizeObserver during the same
    // layout pass) into one redraw so we don't thrash react-window.
    if (redrawScheduledRef.current) return;
    redrawScheduledRef.current = true;
    queueMicrotask(() => {
      redrawScheduledRef.current = false;
      treeRef.current?.redrawList(0);
      syncContentHeight();
    });
  }, [syncContentHeight]);

  const scopedNotifications = useNotificationsForNoggin(props.actions.noggin.location);
  const itemNotifications = scopedNotifications.byItemKey;
  const hasItemNotifications = itemNotifications.size > 0;
  // Flow can list an item several times: in its own group, and as context in
  // others. Its cards go on one row, the same one that gets selected.
  const rowNotificationsOf = useCallback((row: NogginNode): readonly NogginStatusCard[] => (
    row.linkTo || (flowIds && flowIds.get(baseRowId(row.id)) !== row.id)
      ? EMPTY_CARDS
      : itemNotifications.get(row.key) ?? EMPTY_CARDS
  ), [flowIds, itemNotifications]);
  const notesByKey = useMemo(() => {
    const notes = new Map<string, ShownNote>();
    for (const entry of props.actions.noggin.items) {
      const note = isLinkEntry(entry) ? null : shownNoteOf(entry);
      if (note) notes.set(entry.key, note);
    }
    return notes;
    // `nodes` is a fresh projection whenever the noggin changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.actions.noggin, nodes]);
  const hasNotes = notesByKey.size > 0;
  const rowNoteOf = useCallback((row: NogginNode): ShownNote | undefined => (
    flowRowOf(row)?.role === 'context' || filterContextKeys?.has(row.key)
      ? undefined
      : notesByKey.get(row.linkTo ?? row.key)
  ), [notesByKey, filterContextKeys]);
  const itemNotifSig = useMemo(() => {
    if (itemNotifications.size === 0) return '';
    const parts: string[] = [];
    for (const [k, list] of itemNotifications) {
      parts.push(`${k}:${list.map((n) => `${n.id}@${n.seq}${n.running ? `+${n.running.id}` : ''}`).join(',')}`);
    }
    return parts.join('|');
  }, [itemNotifications]);

  const onStartPhantomChild = useCallback((parentRowId: string, parentKey: string) => {
    if (props.actions.readOnly || props.actions.noggin.readOnly) return;
    setPhantomChild({ parentRowId, parentKey });
  }, [props.actions]);

  const onCancelPhantomChild = useCallback(() => {
    setPhantomChild(null);
  }, []);

  const onCommitPhantomChild = useCallback(
    (opts: QuickAddOptions) => props.actions.quickAdd(opts),
    [props.actions],
  );

  useLayoutEffect(() => {
    if (!phantomChild) return;
    const tree = treeRef.current;
    if (!tree) return;
    if (!tree.isOpen(phantomChild.parentRowId)) {
      suppressToggleRef.current = true;
      try {
        tree.open(phantomChild.parentRowId);
      } finally {
        suppressToggleRef.current = false;
      }
      if (autoFold && !searchTerm) {
        recordUserToggle(overridesRef.current, phantomChild.parentRowId, true, foldableIdsRef.current);
        persistFoldMeta();
      }
      setToggleTick((t) => t + 1);
    }
    tree.redrawList(0);
    syncContentHeight();
    const phantomId = phantomRowIdFor(phantomChild.parentRowId);
    try { tree.scrollTo(phantomId, 'smart'); } catch { /* ignore */ }
  }, [phantomChild, autoFold, searchTerm, persistFoldMeta, syncContentHeight]);

  useLayoutEffect(() => {
    if (!hasItemNotifications && !hasNotes && !wrap && !selectedId && !phantomChild) {
      heightsRef.current.clear();
    }
    if (view === 'flow' || hasItemNotifications || hasNotes || phantomChild || selectedId !== undefined) {
      treeRef.current?.redrawList(0);
    }
    syncContentHeight();
  }, [syncContentHeight, shownNodes, phantomChild, selectedId, props.renamingId, searchTerm, view, rowHeight, wrap, toggleTick, fileId, firstFlowGroupId, hasItemNotifications, itemNotifSig, hasNotes, rowNoteOf]);


  const rowHeightArg = useMemo<number | ((node: NodeApi<NogginNode>) => number)>(() => {
    const phantomRowH = Math.max(rowHeight, 26);
    const isSelectedInline = (node: NodeApi<NogginNode>) => {
      if (!selectedId || isPhantomRow(node.data) || isFlowGroupRow(node.data)) {
        return false;
      }
      const canonicalId = baseRowId(node.data.id);
      if (canonicalId !== selectedId || props.renamingId === canonicalId) return false;
      if (view === 'flow') return node.isSelected;
      return true;
    };
    const rowEstimate = (node: NodeApi<NogginNode>) => {
      const notifExtra = rowNotificationsOf(node.data)
        .reduce((sum, card) => sum + (card.kind === 'running' && !card.summary ? 30 : 64)
          + (card.kind !== 'running' && (card.running || card.ended) ? 23 : 0), 0);
      const inlineExtra = !isSelectedInline(node) ? 0 : 4;
      const noteExtra = rowNoteOf(node.data) ? 20 : 0;
      return rowHeight + inlineExtra + notifExtra + noteExtra;
    };
    if (view === 'flow') {
      return (node) => {
        if (isPhantomRow(node.data)) return heightsRef.current.get(node.data.id) ?? phantomRowH;
        if (isFlowGroupRow(node.data)) {
          return node.data.id === firstFlowGroupId ? rowHeight : rowHeight + FLOW_GROUP_TOP_GAP;
        }
        const hasNotifs = rowNotificationsOf(node.data).length > 0;
        const selInline = isSelectedInline(node);
        return (wrap || hasNotifs || selInline || rowNoteOf(node.data))
          ? (heightsRef.current.get(node.data.id) ?? rowEstimate(node))
          : rowHeight;
      };
    }
    if (!wrap && !hasItemNotifications && !hasNotes && !phantomChild && !selectedId) return rowHeight;
    return (node) => {
      if (isPhantomRow(node.data)) return heightsRef.current.get(node.data.id) ?? phantomRowH;
      const hasNotifs = rowNotificationsOf(node.data).length > 0;
      const selInline = isSelectedInline(node);
      if (!wrap && !hasNotifs && !selInline && !rowNoteOf(node.data)) return rowHeight;
      return heightsRef.current.get(node.data.id) ?? rowEstimate(node);
    };
  }, [wrap, rowHeight, view, firstFlowGroupId, hasItemNotifications, rowNotificationsOf, hasNotes, rowNoteOf, phantomChild, selectedId, props.renamingId]);

  // ── Context menu state ────────────────────────────────────────────
  // The tree owns the right-click menu end-to-end. Hosts can swap the
  // popup chrome via `renderContextMenu`, but the menu's contents,
  // ordering, labels, and shortcuts are always the tree's call.
  //
  // Default path (no `renderContextMenu`): each row wraps itself in
  // `<TreeRowContextMenu>` (Radix). Radix owns open/close, positioning,
  // focus, keyboard nav, ARIA — we never call the imperative
  // `menuState` below in this case.
  //
  // Override path: the host wants to draw the popup themselves
  // (different theme, different anchoring, native menu, etc.). We
  // track open state imperatively so we can hand them
  // `{ position, entries, onClose }` and stay out of the way.
  const usingHostMenu = !!props.renderContextMenu;
  const [menuState, setMenuState] = useState<{
    position: { x: number; y: number };
    node: NogginNode;
  } | null>(null);
  const closeMenu = () => setMenuState(null);
  const openHostMenu = (x: number, y: number, node: NogginNode) => {
    // Right-click also selects the row — ensures a follow-up keyboard
    // gesture targets the row the menu is anchored to.
    const id = baseRowId(node.id);
    if (id !== selectedId) props.onSelect(id);
    setMenuState({ position: { x, y }, node });
  };
  const onRowMenuOpen = (_node: NogginNode) => {
    // Intentionally no-op. Right-click used to ALSO dispatch
    // props.onSelect to mirror the row into host selection, but that
    // state update caused React to re-render the Row mid-Radix-open
    // animation, sometimes destroying Radix's internal open state.
    // The Radix menu knows which row it belongs to via its <Trigger>;
    // the menu's actions take a `node` argument computed at trigger
    // time, so selection sync isn't required for correctness.
    //
    // If a host needs the row visually highlighted while its menu is
    // open, target `.noggin-row[data-state="open"]` in CSS — Radix
    // sets the attribute automatically on the trigger element.
  };

  // Wrap the host-provided actions surface so every call applies the
  // tree's default post-action UI orchestration: newly-added rows
  // enter rename mode, moved rows pull selection forward, deletes
  // fall back to a sensible focus target. Hosts that need different
  // behaviour wrap the actions object themselves before passing it
  // in. The wrapper is memoized per render \u2014 cheap enough, and avoids
  // stale closures over onSelect/onRequestRename.
  //
  // `actingRowIdRef` holds the canonical row id the user acted from, so
  // when the result shows in several places (under links) selection
  // stays near that row.
  const actingRowIdRef = useRef<string | null>(null);
  const localRenamedKeysRef = useRef<Map<string, number>>(new Map());
  const markLocalRename = useCallback((key: string) => {
    localRenamedKeysRef.current.set(key, Date.now());
  }, []);
  const orchestrated = useMemo<NogginActions>(() => orchestrate(
    props.actions, props.onRequestRename, props.onSelect, actingRowIdRef, markLocalRename,
  ), [props.actions, props.onRequestRename, props.onSelect, markLocalRename]);

  // Actions for one row. A row directly under a link row promotes out
  // next to the link (where the user sees it), not next to its real
  // parent elsewhere in the tree.
  const actionsFor = (node: NogginNode): NogginActions => {
    const parent = parentOfId(nodes, baseRowId(node.id));
    if (!parent || typeof parent.linkTo !== 'string') return orchestrated;
    return {
      ...orchestrated,
      promote: (k) => k === node.key
        ? orchestrated.move(k, { kind: 'after', anchor: parent.key })
        : orchestrated.promote(k),
    };
  };

  // Holding Alt while dropping makes a link instead of moving. arborist's
  // onMove doesn't see the drop event, so capture-phase listeners record
  // the modifier first; state mirrors it so the drop labels can say "Link".
  const altDropRef = useRef(false);
  const [altDrag, setAltDrag] = useState(false);
  const [externalDropRowId, setExternalDropRowId] = useState<string | null>(null);

  // Flow view drops. On a group header, or straight under it, a drop
  // changes the item's state to the group's, allowed only when that puts
  // the item in the group. Under an item, a drop moves (or links) there.
  const flowDropAllowed = (parent: NodeApi<NogginNode>, drag: NodeApi<NogginNode> | undefined): boolean => {
    if (!drag || parent.isRoot) return false;
    const target = flowRowOf(parent.data);
    if (target?.role === 'group') {
      const place = flowPlaces?.get(drag.data.linkTo ?? drag.data.key);
      const blocked = openPrerequisites(props.actions.noggin, drag.data.key).length > 0;
      return !!place && canChangeToGroup({ ...place, blocked }, target.group);
    }
    // Not into the dragged item's own subtree, shown in another group.
    const fromKey = drag.data.key;
    const toKey = parent.data.key;
    if (toKey === fromKey) return false;
    const noggin = props.actions.noggin;
    let cur = noggin.findByKey(toKey);
    for (let steps = 0; cur && cur.parentKey && steps <= noggin.items.length; steps++) {
      if (cur.parentKey === fromKey) return false;
      cur = noggin.findByKey(cur.parentKey);
    }
    return true;
  };

  // What a row's card and its host menu are both built from.
  const commandOptionsFor = (node: NogginNode): ItemCardOptions => {
    const rowId = baseRowId(node.id);
    return {
      actions: actionsFor(node),
      key: node.key,
      onOpenDetails: props.onOpenDetails ? () => props.onOpenDetails?.(rowId) : undefined,
      reveal: onRevealInView ? { view, onReveal: (target) => onRevealInView(rowId, target) } : undefined,
      onRequestRename: props.onRequestRename
        ? (key) => {
            const targetId = rowIdNear(props.actions.noggin, key, rowId);
            if (targetId) props.onRequestRename?.(targetId);
          }
        : undefined,
      itemSkills: props.skills,
      onRunSkill: props.onRunSkill,
      onStartNewSession: props.onStartNewSession,
      onBeforeMenuClick: () => { actingRowIdRef.current = rowId; },
    };
  };
  const buildEntriesFor = (node: NogginNode, onAfterClick: () => void): readonly TreeContextMenuEntry[] => (
    buildItemCommands({
      ...commandOptionsFor(node),
      onCopyAsLink: props.actions.copiedReference.set,
      linkSourceKey: props.actions.copiedReference.get(),
      onAfterMenuClick: onAfterClick,
    }).menuEntries
  );
  const hostMenuEntries = useMemo<readonly TreeContextMenuEntry[] | null>(() => {
    if (!menuState) return null;
    return buildEntriesFor(menuState.node, closeMenu);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuState, nodes, orchestrated, props.onRequestRename, props.skills, props.onRunSkill, props.onStartNewSession]);

  // Auto-size to the list's container when no explicit listWidth/listHeight is given.
  // Defensive: skip 0×0 measurements. They mean an ancestor has no
  // box (e.g. `display: none`) and the value is uninformative — if
  // we wrote it back the virtualizer would render zero rows until
  // the next ResizeObserver tick caught up. Preserving the previous
  // size keeps the tree usable through display:none → visible
  // transitions.
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const setContainerNode = useCallback((el: HTMLDivElement | null) => {
    containerRef.current = el;
    setContainerEl(el);
  }, []);
  const [autoSize, setAutoSize] = useState({ w: 320, h: 480 });
  const [bodyExtraY, setBodyExtraY] = useState(0);
  const measureContainer = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const cs = getComputedStyle(el);
    const px = (v: string) => parseFloat(v) || 0;
    const padX = px(cs.paddingLeft) + px(cs.paddingRight);
    const padY = px(cs.paddingTop) + px(cs.paddingBottom);
    const borderY = px(cs.borderTopWidth) + px(cs.borderBottomWidth);
    const extraY = cs.boxSizing === 'border-box' ? padY + borderY : 0;
    setBodyExtraY((prev) => (prev === extraY ? prev : extraY));
    const w = Math.max(0, Math.floor(el.clientWidth - padX));
    const h = Math.max(0, Math.floor(el.clientHeight - padY));
    if (w === 0 || h === 0) return;
    setAutoSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
  }, []);
  useLayoutEffect(() => {
    if (listWidth != null && listHeight != null) return;
    if (!containerEl) return;
    measureContainer();
    const ro = new ResizeObserver(measureContainer);
    ro.observe(containerEl);
    return () => ro.disconnect();
  }, [listWidth, listHeight, containerEl, measureContainer]);
  useLayoutEffect(() => {
    if (listWidth != null && listHeight != null) return;
    measureContainer();
  }, [listWidth, listHeight, containerEl, contentHeight, bodyExtraY, showEmptyMessage, measureContainer]);

  // Drive arborist's keyboard focus + selection from `selectedId`.
  // We only push when arborist's current state disagrees — otherwise
  // we'd fight the user's arrow keys. On a fresh mount / view switch (or
  // when `selectedId` itself didn't change), never call `tree.focus()` /
  // `scrollTo()` / `openParents()`, because under `selectionFollowsFocus`
  // arborist's `focus()` always calls `select()` → `scrollTo()` →
  // `openParents()`, which would pop collapsed branches back open and
  // clobber the view's restored scroll position.
  const prevSelectedSyncRef = useRef<{ mountKey: string; selectedId: string | null | undefined }>({
    mountKey: '',
    selectedId: undefined,
  });
  useEffect(() => {
    const prev = prevSelectedSyncRef.current;
    const isNewMount = prev.mountKey !== mountKey;
    const selectionChanged = !isNewMount && prev.selectedId !== selectedId;
    prevSelectedSyncRef.current = { mountKey, selectedId };

    const tree = treeRef.current;
    if (!tree) return;
    const revealTarget = revealRef.current?.view === view ? revealRef.current.id : null;
    const effectiveTargetId = revealTarget ?? selectedId;
    if (!effectiveTargetId) return;
    const shouldReveal = Boolean(revealTarget);
    // A row id can show in several flow groups; any of them counts.
    const focusedId = tree.focusedNode ? baseRowId(tree.focusedNode.data.id) : null;
    if (!shouldReveal && focusedId === effectiveTargetId) return; // already there
    const rowId = rowIdFor(effectiveTargetId);
    if (!rowId) return;
    const renameInput = (typeof document !== 'undefined')
      ? document.querySelector('.noggin-row-rename')
      : null;
    if (renameInput) return;
    // If a Radix popup is open in the document (context menu on a tree
    // row, dropdown on the details kebab, etc.), don't yank focus back
    // to the tree. The user is interacting with the popup; stealing
    // focus would dismiss it.
    const popupOpen = typeof document !== 'undefined'
      && document.querySelector('[role="menu"][data-state="open"]');
    if (popupOpen) return;
    if (shouldReveal) revealRef.current = null;
    try {
      if (shouldReveal) {
        suppressToggleRef.current = true;
        try {
          tree.openParents(rowId);
        } finally {
          suppressToggleRef.current = false;
        }
        if (autoFold && !searchTerm) {
          let ancestor = tree.get(rowId)?.parent ?? null;
          let changed = false;
          while (ancestor && ancestor.level >= 0) {
            recordUserToggle(overridesRef.current, ancestor.id, true, foldableIdsRef.current);
            changed = true;
            ancestor = ancestor.parent;
          }
          if (changed) persistFoldMeta();
        }
        setToggleTick((t) => t + 1);
        void tree.scrollTo(rowId, 'smart');
        tree.focus(rowId, { scroll: true });
      } else if (selectionChanged) {
        tree.focus(rowId, { scroll: false });
      } else {
        // Silent sync on mount / view switch / doc update: select only if the
        // row is already visible, preserving collapsed ancestors & scrollTop.
        const visibleNode = tree.get(rowId);
        if (visibleNode) {
          tree.dispatch({ type: 'FOCUS', id: rowId });
          if (visibleNode.isSelectable) {
            tree.setSelection({ ids: [rowId], anchor: rowId, mostRecent: rowId });
          }
        }
      }
    } catch { /* ignore */ }
    // If DOM focus is on body or already inside our tree, also pull
    // it onto the tree root so keystrokes actually reach the keydown
    // handler. (See rename-end effect for the longer explanation \u2014
    // arborist's `tree.focus()` is select-only under
    // `selectionFollowsFocus`.) Don't steal focus if it lives on
    // some other interactive element (e.g. a Details-pane input).
    const container = containerRef.current;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const focusBelongsElsewhere = active
      && active !== document.body
      && container
      && !container.contains(active);
    if (!focusBelongsElsewhere) {
      const root = container?.querySelector<HTMLElement>('[role="tree"]');
      root?.focus({ preventScroll: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mountKey, selectedId, revealNonce, nodes, flowIds, shownNodes, view]);

  // The Cursor renderer closes over the tree ref so it can derive a
  // human-readable destination label from the live drag state.
  const Cursor = useMemo(() => {
    const Component = (cp: CursorProps) => <DropCursor {...cp} treeRef={treeRef} linkMode={altDrag} />;
    Component.displayName = 'DropCursor';
    return Component;
  }, [altDrag]);

  const treeW = listWidth ?? autoSize.w;
  const treeH = listHeight ?? (showEmptyMessage ? 0 : Math.min(contentHeight, autoSize.h));

  // When inline rename ends (renamingPath: string → null), put keyboard
  // focus back on the row that was being renamed. Without this, the
  // user-favourite chord "Enter type Enter Enter type Enter ..." breaks
  // after the first commit because focus would otherwise fall to body.
  //
  // Subtle: with `selectionFollowsFocus`, arborist's `tree.focus()` just
  // calls `select` \u2014 it dispatches the selection action but does NOT
  // move DOM focus to the tree container. After the rename input
  // blurs, the actual focused element is `<body>`, so our keydown
  // handler on the tree never fires. We must explicitly DOM-focus
  // the `[role="tree"]` element ourselves.
  const prevRenamingRef = useRef<string | null>(null);
  useEffect(() => {
    const before = prevRenamingRef.current;
    const after = props.renamingId ?? null;
    if (before && !after) {
      const rowId = rowIdFor(before);
      if (rowId) {
        try { treeRef.current?.focus(rowId, { scroll: false }); } catch { /* ignore */ }
        // Schedule after the current task so the rename input's own
        // blur/cleanup completes first.
        queueMicrotask(() => {
          const root = containerRef.current?.querySelector<HTMLElement>('[role="tree"]');
          root?.focus({ preventScroll: true });
        });
      }
    }
    prevRenamingRef.current = after;
  }, [props.renamingId, nodes]);

  // True from the moment we dispatch an add gesture until the new
  // row's rename input mounts. While set, the keydown handler swallows
  // every key so a fast typist's next keystroke doesn't fire a second
  // gesture (or leak as a plain key into the tree) before the input
  // is ready to receive it.
  const addingRow = useRef(false);
  useEffect(() => {
    if (props.renamingId) addingRow.current = false;
  }, [props.renamingId]);

  // Centralised keyboard / menu gesture dispatcher. Maps a
  // TreeGesture (the keyboard vocabulary) onto the orchestrated
  // action surface so each gesture flows through the same wrapper
  // that drives our default post-action UI moves (rename mode for
  // new rows, refocus for moved rows, fallback for deletes).
  //
  // `rename` is intercepted earlier (it's a UI signal, not a verb);
  // this helper assumes the caller already filtered it out.
  const dispatchKeyboardGesture = async (
    focusedNode: NogginNode,
    gesture: TreeGesture,
  ): Promise<void> => {
    const k = focusedNode.key;
    const rowId = baseRowId(focusedNode.id);
    actingRowIdRef.current = rowId;
    const rowActions = actionsFor(focusedNode);
    switch (gesture) {
      case 'addSiblingAfter':  await orchestrated.addSiblingAfter(k); return;
      case 'addSiblingBefore': await orchestrated.addSiblingBefore(k); return;
      case 'addChild':         await orchestrated.addChild(k); return;
      case 'addFirstSibling':  await orchestrated.addFirstSibling(k); return;
      case 'addLastSibling':   await orchestrated.addLastSibling(k); return;
      case 'moveUp':           await orchestrated.moveUp(k); return;
      case 'moveDown':         await orchestrated.moveDown(k); return;
      case 'moveToFirst':      await orchestrated.moveToFirst(k); return;
      case 'moveToLast':       await orchestrated.moveToLast(k); return;
      case 'demote':           await orchestrated.demote(k); return;
      case 'promote':          await rowActions.promote(k); return;
      case 'toggleDone':       await orchestrated.toggleDone(k, focusedNode.status === 'done'); return;
      case 'delete': {
        // Filters and the flow view leave out some children; ask the real row.
        const real = findById(nodes, rowId) ?? focusedNode;
        await orchestrated.delete(k, real.children.length > 0);
        return;
      }
      case 'rename':           // handled by caller
        return;
    }
  };

  // The value plumbed through RowContext. Recreated each render — that
  // just re-renders mounted rows in place (the whole point of the
  // context-instead-of-closure design; see RowContextValue's doc
  // comment). arborist's row instances stay mounted because our
  // NodeRow identity is frozen at module scope.
  //
  // openHostMenu / onRowMenuOpen / buildEntriesFor / dispatchKeyboardGesture
  // close over setMenuState + props; safe to omit from deps (same
  // rationale as the pre-refactor `useMemo(NodeRow)`).
  const labelWidthByDepth = useMemo(
    () => computeLabelWidths(shownNodes, show),
    [shownNodes, show],
  );

  // Place each active collaborator's single attention cursor on at most one
  // visible row (or its nearest visible collapsed ancestor).
  const attention = useMemo(() => {
    const tree = treeRef.current;
    const isOpen = (id: string) => {
      if (tree) return tree.isOpen(id);
      if (initialFold.openState && id in initialFold.openState) return Boolean(initialFold.openState[id]);
      return true;
    };
    const searching = Boolean(searchTerm);
    const visibleRowIds = searching ? collectSearchVisibleIds(shownNodes, searchTerm) : undefined;
    return resolveRowAttention(props.activity, shownNodes, {
      isOpen,
      exactOnly: searching,
      visibleRowIds,
    });
    // `toggleTick` invalidates `tree.isOpen(id)` whenever any branch opens/closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.activity, shownNodes, view, searchTerm, toggleTick, initialFold]);

  // Compute both:
  //   - `inlineNotificationKeys`: item keys represented in this view (either
  //     rendered inline on a visible row OR rolled up into a collapsed-ancestor
  //     superscript badge) so they stay out of the bottom tray.
  //   - `collapsedNotificationCountByRowId`: per-visible-row count of
  //     notifications hidden beneath it due to collapsing (Natural branches
  //     and Flow groups / branches), shown as a superscript badge after the
  //     first visible ancestor's title.
  const { inlineNotificationKeys, collapsedNotificationCountByRowId } = useMemo(() => {
    if (itemNotifications.size === 0 || showEmptyMessage) {
      return {
        inlineNotificationKeys: EMPTY_STRING_SET,
        collapsedNotificationCountByRowId: EMPTY_NUMBER_MAP,
      };
    }
    const tree = treeRef.current;
    const isOpen = (id: string) => {
      if (tree && tree.get(id)) return tree.isOpen(id);
      if (initialFold.openState && id in initialFold.openState) return Boolean(initialFold.openState[id]);
      return true;
    };
    const searching = Boolean(searchTerm);
    const searchVisibleIds = searching ? new Set(collectSearchVisibleIds(shownNodes, searchTerm)) : null;
    const handled = new Set<string>();
    const countsByRowId = new Map<string, number>();

    const walk = (list: readonly NogginNode[], collapsedAncestorId: string | null) => {
      for (const node of list) {
        if (searchVisibleIds && !searchVisibleIds.has(node.id)) continue;
        const fr = view === 'flow' ? flowRowOf(node) : null;
        const isGroup = fr?.role === 'group';
        if (!isGroup && !isPhantomRow(node)) {
          const listForItem = rowNotificationsOf(node);
          if (listForItem.length > 0) {
            handled.add(node.key);
            if (collapsedAncestorId !== null) {
              countsByRowId.set(
                collapsedAncestorId,
                (countsByRowId.get(collapsedAncestorId) ?? 0) + listForItem.length,
              );
            }
          }
        }
        if (node.children.length > 0) {
          const nextCollapsed = collapsedAncestorId !== null
            ? collapsedAncestorId
            : (!searching && !isOpen(node.id) ? node.id : null);
          walk(node.children, nextCollapsed);
        }
      }
    };
    walk(shownNodes, null);
    return {
      inlineNotificationKeys: handled,
      collapsedNotificationCountByRowId: countsByRowId,
    };
    // `toggleTick` invalidates `tree.isOpen(id)` whenever any branch opens/closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, itemNotifications, rowNotificationsOf, showEmptyMessage, shownNodes, searchTerm, toggleTick, initialFold]);

  useLayoutEffect(() => {
    onInlineNotificationKeysChange?.(inlineNotificationKeys);
  }, [onInlineNotificationKeysChange, inlineNotificationKeys]);

  // Overlay layers + FLIP animation state for gliding collaborator chips smoothly
  // between rows (clipped to `.noggin-tree-body`) and between the
  // Collaborators strip and tree rows (spanning `.noggin-tree-root`).
  const flightLayerRef = useRef<HTMLDivElement | null>(null);
  const hasInitializedFlightRef = useRef(false);
  const prevAttentionPosRef = useRef<Map<string, {
    rowId: string;
    visibleIndex: number | undefined;
    rect: { left: number; top: number; width: number; height: number } | null;
    scrollTop: number;
    snapshotEl: HTMLElement | null;
  }>>(new Map());
  const activeFlightsRef = useRef<Map<string, {
    el: HTMLElement;
    anim: Animation;
    targetEl: HTMLElement | null;
  }>>(new Map());
  const prevFlightMountRef = useRef<string>(mountKey);

  const cancelAllFlights = useCallback(() => {
    for (const f of activeFlightsRef.current.values()) {
      try { f.anim.cancel(); } catch { /* ignore */ }
      f.el.remove();
      f.targetEl?.removeAttribute('data-flying');
    }
    activeFlightsRef.current.clear();
  }, []);

  useEffect(() => () => cancelAllFlights(), [cancelAllFlights]);

  useLayoutEffect(() => {
    if (prevFlightMountRef.current !== mountKey) {
      prevFlightMountRef.current = mountKey;
      hasInitializedFlightRef.current = false;
      cancelAllFlights();
      prevAttentionPosRef.current.clear();
      return;
    }

    const treeRoot = treeRootRef.current;
    const treeBody = containerRef.current;
    const bodyLayer = flightLayerRef.current;
    const rootLayer = rootFlightLayerRef.current;
    if (!treeBody || !bodyLayer) return;

    const bodyLayerRect = bodyLayer.getBoundingClientRect();
    const rootLayerRect = rootLayer ? rootLayer.getBoundingClientRect() : bodyLayerRect;
    const bodyOffsetX = bodyLayerRect.left - rootLayerRect.left;
    const bodyOffsetY = bodyLayerRect.top - rootLayerRect.top;
    const currentScrollTop = treeRef.current?.listEl.current?.scrollTop ?? 0;

    const mountedChips = new Map<string, HTMLElement>();
    treeBody.querySelectorAll<HTMLElement>('[data-attention-by]').forEach((el) => {
      const by = el.getAttribute('data-attention-by');
      if (by) mountedChips.set(by, el);
    });

    const tabChips = new Map<string, HTMLElement>();
    treeRoot?.querySelectorAll<HTMLElement>('[data-collaborator-tab-id]').forEach((el) => {
      const by = el.getAttribute('data-collaborator-tab-id');
      if (by) tabChips.set(by, el);
    });
    const overflowChip = treeRoot?.querySelector<HTMLElement>('[data-collaborator-overflow]') ?? null;

    // The chosen effect shows where chats go instead (internal/effects).
    const isStill = motion.isStill() || isDrawnOver(motion);
    const canAnimateBody = !isStill && typeof bodyLayer.animate === 'function' && bodyLayerRect.height > 0;
    const canAnimateRoot = !isStill && Boolean(rootLayer) && typeof rootLayer!.animate === 'function' && rootLayerRect.height > 0;

    const cloneChipForFlight = (source: HTMLElement): HTMLElement => {
      const clone = source.cloneNode(true) as HTMLElement;
      clone.removeAttribute('data-attention-by');
      clone.removeAttribute('data-attention-row');
      clone.removeAttribute('data-flying');
      clone.removeAttribute('id');
      clone.removeAttribute('aria-describedby');
      clone.classList.add('noggin-attention-flight-chip');
      return clone;
    };

    const tabFlightDuration = (dist: number) => Math.round(Math.min(1000, Math.max(720, 560 + dist * 0.65)));
    const TAB_FLIGHT_EASING = 'cubic-bezier(0.32, 0, 0.18, 1)';

    const launchFlight = (
      by: string,
      targetLayer: HTMLElement,
      flyEl: HTMLElement,
      targetEl: HTMLElement | null,
      keyframes: Keyframe[],
      duration = 360,
      easing = 'cubic-bezier(0.22, 1, 0.36, 1)',
    ) => {
      // The user is already where they do something, so nothing brings them there.
      if (by === 'user') return;
      targetLayer.appendChild(flyEl);
      targetEl?.setAttribute('data-flying', 'true');
      const anim = flyEl.animate(keyframes, {
        duration,
        easing,
        fill: 'forwards',
      });
      const entry = { el: flyEl, anim, targetEl };
      activeFlightsRef.current.set(by, entry);
      const cleanup = () => {
        flyEl.remove();
        if (activeFlightsRef.current.get(by) === entry) {
          entry.targetEl?.removeAttribute('data-flying');
          activeFlightsRef.current.delete(by);
        }
      };
      anim.onfinish = cleanup;
      anim.oncancel = cleanup;
    };

    // Collaborators leaving the tree fly back up to park on their top-tab chip.
    for (const [by, prev] of prevAttentionPosRef.current) {
      if (attention.byCollaborator.has(by)) continue;
      prevAttentionPosRef.current.delete(by);

      let fromRoot: { left: number; top: number; height: number } | null = null;
      let parkClone: HTMLElement | null = null;
      const running = activeFlightsRef.current.get(by);
      if (running) {
        const r = running.el.getBoundingClientRect();
        fromRoot = {
          left: r.left - rootLayerRect.left,
          top: r.top - rootLayerRect.top,
          height: r.height,
        };
        parkClone = running.el.cloneNode(true) as HTMLElement;
        activeFlightsRef.current.delete(by);
        try { running.anim.cancel(); } catch { /* ignore */ }
        running.el.remove();
        running.targetEl?.removeAttribute('data-flying');
      } else if (prev.rect && prev.snapshotEl) {
        const adjustedTop = prev.rect.top - (currentScrollTop - prev.scrollTop);
        const inBounds = adjustedTop + prev.rect.height >= 0 && adjustedTop <= bodyLayerRect.height;
        if (inBounds) {
          fromRoot = {
            left: bodyOffsetX + prev.rect.left,
            top: bodyOffsetY + adjustedTop,
            height: prev.rect.height,
          };
          parkClone = prev.snapshotEl.cloneNode(true) as HTMLElement;
        }
      }

      const tabEl = tabChips.get(by) ?? overflowChip;
      if (canAnimateRoot && rootLayer && tabEl && fromRoot && parkClone) {
        const tabR = tabEl.getBoundingClientRect();
        if (tabR.width > 0 && tabR.height > 0) {
          const endLeft = tabR.left - rootLayerRect.left;
          const endTop = (tabR.top - rootLayerRect.top) + (tabR.height - fromRoot.height) / 2;
          const dist = Math.hypot(endLeft - fromRoot.left, endTop - fromRoot.top);
          if (dist >= 2) {
            launchFlight(by, rootLayer, parkClone, null, [
              { transform: `translate3d(${fromRoot.left}px, ${fromRoot.top}px, 0)`, opacity: 1 },
              { transform: `translate3d(${endLeft}px, ${endTop}px, 0)`, opacity: 0.92, offset: 0.85 },
              { transform: `translate3d(${endLeft}px, ${endTop}px, 0)`, opacity: 0 },
            ], tabFlightDuration(dist), TAB_FLIGHT_EASING);
          }
        }
      }
    }

    for (const [by, placed] of attention.byCollaborator) {
      const prev = prevAttentionPosRef.current.get(by);
      const chipEl = mountedChips.get(by) ?? null;
      const nextIdx = attention.visibleIndexById.get(placed.renderedRowId);
      const toRect = chipEl ? (() => {
        const r = chipEl.getBoundingClientRect();
        return {
          left: r.left - bodyLayerRect.left,
          top: r.top - bodyLayerRect.top,
          width: r.width,
          height: r.height,
        };
      })() : null;
      const snapshotEl = chipEl ? cloneChipForFlight(chipEl) : null;

      if (!prev) {
        // Newly appearing in the tree: fly down from its parked chip in the top
        // Collaborators tab (or smoothly retarget if mid-way through parking).
        const running = activeFlightsRef.current.get(by);
        if (running && chipEl && toRect && canAnimateRoot && rootLayer) {
          const r = running.el.getBoundingClientRect();
          const startLeft = r.left - rootLayerRect.left;
          const startTop = r.top - rootLayerRect.top;
          activeFlightsRef.current.delete(by);
          try { running.anim.cancel(); } catch { /* ignore */ }
          running.el.remove();
          running.targetEl?.removeAttribute('data-flying');
          const endLeft = bodyOffsetX + toRect.left;
          const endTop = bodyOffsetY + toRect.top;
          const dist = Math.hypot(endLeft - startLeft, endTop - startTop);
          if (dist >= 2) {
            const flyEl = cloneChipForFlight(chipEl);
            launchFlight(by, rootLayer, flyEl, chipEl, [
              { transform: `translate3d(${startLeft}px, ${startTop}px, 0)`, opacity: 0.95 },
              { transform: `translate3d(${endLeft}px, ${endTop}px, 0)`, opacity: 1 },
            ], tabFlightDuration(dist), TAB_FLIGHT_EASING);
          }
        } else if (hasInitializedFlightRef.current && chipEl && toRect && canAnimateRoot && rootLayer) {
          const tabEl = tabChips.get(by);
          if (tabEl) {
            const tabR = tabEl.getBoundingClientRect();
            if (tabR.width > 0 && tabR.height > 0) {
              const startLeft = tabR.left - rootLayerRect.left;
              const startTop = (tabR.top - rootLayerRect.top) + (tabR.height - toRect.height) / 2;
              const endLeft = bodyOffsetX + toRect.left;
              const endTop = bodyOffsetY + toRect.top;
              const dist = Math.hypot(endLeft - startLeft, endTop - startTop);
              if (dist >= 2) {
                const flyEl = cloneChipForFlight(chipEl);
                launchFlight(by, rootLayer, flyEl, chipEl, [
                  { transform: `translate3d(${startLeft}px, ${startTop}px, 0)`, opacity: 0.85 },
                  { transform: `translate3d(${endLeft}px, ${endTop}px, 0)`, opacity: 1 },
                ], tabFlightDuration(dist), TAB_FLIGHT_EASING);
              }
            }
          }
        }
      } else if (prev.rowId !== placed.renderedRowId && canAnimateBody) {
        let fromCoords: { left: number; top: number; width: number; height: number; offscreen: boolean } | null = null;
        const running = activeFlightsRef.current.get(by);
        if (running) {
          const r = running.el.getBoundingClientRect();
          fromCoords = {
            left: r.left - bodyLayerRect.left,
            top: r.top - bodyLayerRect.top,
            width: r.width,
            height: r.height,
            offscreen: false,
          };
          activeFlightsRef.current.delete(by);
          try { running.anim.cancel(); } catch { /* ignore */ }
          running.el.remove();
          running.targetEl?.removeAttribute('data-flying');
        } else if (prev.rect) {
          const adjustedTop = prev.rect.top - (currentScrollTop - prev.scrollTop);
          const inBounds = adjustedTop + prev.rect.height >= 0 && adjustedTop <= bodyLayerRect.height;
          fromCoords = inBounds
            ? { left: prev.rect.left, top: adjustedTop, width: prev.rect.width, height: prev.rect.height, offscreen: false }
            : {
                left: prev.rect.left,
                top: adjustedTop < 0 ? -prev.rect.height : bodyLayerRect.height,
                width: prev.rect.width,
                height: prev.rect.height,
                offscreen: true,
              };
        } else if (prev.visibleIndex !== undefined && nextIdx !== undefined) {
          const h = toRect?.height ?? 18;
          fromCoords = {
            left: toRect?.left ?? 0,
            top: prev.visibleIndex < nextIdx ? -h : bodyLayerRect.height,
            width: toRect?.width ?? 0,
            height: h,
            offscreen: true,
          };
        }

        if (toRect && chipEl && fromCoords) {
          const startLeft = fromCoords.offscreen ? toRect.left : fromCoords.left;
          const startTop = fromCoords.top;
          if (Math.hypot(toRect.left - startLeft, toRect.top - startTop) >= 2) {
            const flyEl = cloneChipForFlight(chipEl);
            const keyframes: Keyframe[] = fromCoords.offscreen
              ? [
                  { transform: `translate3d(${startLeft}px, ${startTop}px, 0)`, opacity: 0 },
                  { transform: `translate3d(${toRect.left}px, ${toRect.top}px, 0)`, opacity: 1 },
                ]
              : [
                  { transform: `translate3d(${startLeft}px, ${startTop}px, 0)` },
                  { transform: `translate3d(${toRect.left}px, ${toRect.top}px, 0)` },
                ];
            launchFlight(by, bodyLayer, flyEl, chipEl, keyframes);
          }
        } else if (!toRect && prev.snapshotEl && fromCoords && !fromCoords.offscreen && nextIdx !== undefined) {
          const endTop = prev.visibleIndex !== undefined && nextIdx < prev.visibleIndex
            ? -fromCoords.height
            : bodyLayerRect.height;
          const flyEl = prev.snapshotEl.cloneNode(true) as HTMLElement;
          launchFlight(by, bodyLayer, flyEl, null, [
            { transform: `translate3d(${fromCoords.left}px, ${fromCoords.top}px, 0)`, opacity: 1 },
            { transform: `translate3d(${fromCoords.left}px, ${endTop}px, 0)`, opacity: 0 },
          ]);
        }
      } else if (prev.rowId === placed.renderedRowId) {
        const running = activeFlightsRef.current.get(by);
        if (running && chipEl) {
          running.targetEl = chipEl;
          chipEl.setAttribute('data-flying', 'true');
        }
      }

      prevAttentionPosRef.current.set(by, {
        rowId: placed.renderedRowId,
        visibleIndex: nextIdx,
        rect: toRect,
        scrollTop: currentScrollTop,
        snapshotEl: snapshotEl ?? prev?.snapshotEl ?? null,
      });
    }

    hasInitializedFlightRef.current = true;
  }, [attention, mountKey, view, cancelAllFlights, motion]);

  // ── Item entry, exit, sibling FLIP, and title-roll animations ──────
  // Driven by `actions.noggin.onDidChange` so initial loads, view switches,
  // filter/search toggles, scrolling, and expand/collapse never fire them.
  const pendingMutationsRef = useRef<{
    added: Map<string, number>;
    removed: Map<string, number>;
    renamed: Map<string, number>;
    moved: Set<string>;
  }>({
    added: new Map(),
    removed: new Map(),
    renamed: new Map(),
    moved: new Set(),
  });
  /** The item the user just dropped in another place. */
  const droppedKeyRef = useRef<string | null>(null);
  const animatedNodesRef = useRef<{ nodes: readonly NogginNode[]; listed: readonly NogginNode[] } | null>(null);
  const prevRowSnapshotsRef = useRef<ReadonlyMap<string, RowShot>>(new Map());
  const activeItemGhostsRef = useRef<Set<{ el: HTMLElement; anim: Animation }>>(new Set());
  const hasInitializedRowAnimRef = useRef(false);
  const prevRowAnimMountRef = useRef(mountKey);

  const clearItemGhosts = useCallback(() => {
    for (const g of activeItemGhostsRef.current) {
      try { g.anim.cancel(); } catch { /* ignore */ }
      g.el.remove();
    }
    activeItemGhostsRef.current.clear();
  }, []);

  useEffect(() => () => clearItemGhosts(), [clearItemGhosts]);

  useEffect(() => {
    const noggin = props.actions.noggin;
    const sub = noggin.onDidChange((changes) => {
      // The list still shows how things were. The user may have scrolled since it last changed.
      if (hasInitializedRowAnimRef.current && containerRef.current && flightLayerRef.current) {
        prevRowSnapshotsRef.current = rowShotsOf(
          containerRef.current, flightLayerRef.current, treeRef.current?.listEl.current?.scrollTop ?? 0,
        );
      }
      const now = Date.now();
      const pending = pendingMutationsRef.current;
      for (const change of changes) {
        if (change.kind === 'added') {
          pending.added.set(change.key, now);
          pending.removed.delete(change.key);
        } else if (change.kind === 'removed') {
          pending.removed.set(change.key, now);
          pending.added.delete(change.key);
          pending.renamed.delete(change.key);
        } else if (change.kind === 'updated' && change.fields.includes('title')) {
          const localAt = localRenamedKeysRef.current.get(change.key);
          if (localAt !== undefined) {
            localRenamedKeysRef.current.delete(change.key);
            if (now - localAt < 3000) continue;
          }
          pending.renamed.set(change.key, now);
        }
      }
      for (const key of movedKeys(changes)) pending.moved.add(key);
    });
    return () => sub.dispose();
  }, [props.actions.noggin]);

  useLayoutEffect(() => {
    if (prevRowAnimMountRef.current !== mountKey) {
      prevRowAnimMountRef.current = mountKey;
      hasInitializedRowAnimRef.current = false;
      clearItemGhosts();
      prevRowSnapshotsRef.current = new Map();
      pendingMutationsRef.current.added.clear();
      pendingMutationsRef.current.removed.clear();
      pendingMutationsRef.current.renamed.clear();
      pendingMutationsRef.current.moved.clear();
      return;
    }

    const treeBody = containerRef.current;
    const bodyLayer = flightLayerRef.current;
    if (!treeBody || !bodyLayer) return;
    // The list is about to change height, and this runs again when it has. Until then, a row at the bottom
    // looks out of sight.
    const tree = treeRef.current;
    if (tree && tree.rowTopPosition(tree.visibleNodes.length) !== contentHeight) return;

    const bodyLayerRect = bodyLayer.getBoundingClientRect();
    const currentScrollTop = tree?.listEl.current?.scrollTop ?? 0;

    const canAnimate = hasInitializedRowAnimRef.current
      && !motion.isStill()
      && typeof bodyLayer.animate === 'function'
      && bodyLayerRect.height > 0;

    const mounted = rowShotsOf(treeBody, bodyLayer, currentScrollTop);
    const pending = pendingMutationsRef.current;
    const prevSnaps = prevRowSnapshotsRef.current;

    const entered: RowShot[] = [];
    const exited: RowShot[] = [];
    const renamed: Array<{ cur: RowShot; prevTitle: string }> = [];
    for (const info of mounted.values()) {
      const prev = prevSnaps.get(info.rowId);
      // A link's own key isn't the key of the item it shows.
      const entryKey = keyFromRowId(info.rowId);
      if (!prev && pending.added.has(entryKey)) {
        entered.push(info);
        pending.added.delete(entryKey);
        pending.renamed.delete(info.itemKey);
      } else if (prev && pending.renamed.has(info.itemKey) && info.titleEl && prev.title !== info.title) {
        renamed.push({ cur: info, prevTitle: prev.title });
        pending.renamed.delete(info.itemKey);
      }
    }

    for (const prev of prevSnaps.values()) {
      const entryKey = keyFromRowId(prev.rowId);
      if (!mounted.has(prev.rowId) && pending.removed.has(entryKey)) {
        exited.push(prev);
        pending.removed.delete(entryKey);
      }
    }

    const spawnGhost = (el: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
      bodyLayer.appendChild(el);
      const anim = el.animate(keyframes, { ...options, fill: 'forwards' });
      const entry = { el, anim };
      activeItemGhostsRef.current.add(entry);
      const cleanup = () => {
        el.remove();
        activeItemGhostsRef.current.delete(entry);
      };
      anim.onfinish = cleanup;
      anim.oncancel = cleanup;
    };

    if (canAnimate) {
      const enteredIds = new Set(entered.map((e) => e.rowId));
      // The chosen effect does 1 and 3, and 2 for all but a row being typed into.
      const isDrawn = isDrawnOver(motion);

      // 1. Sibling FLIP: smoothly open space on entry, close gap on exit, or both around an item that moved.
      const old = animatedNodesRef.current;
      const body = { y0: 0, y1: bodyLayerRect.height };
      const spotsOf = (rows: ReadonlyMap<string, RowShot>, scrolledBy = 0) => (
        [...rows.values()].map((row): Spot => {
          const y0 = row.top - scrolledBy;
          return { id: row.rowId, x: row.indentLeft, y0, y1: y0 + row.height, isOpen: row.isOpen };
        }).filter(({ y0, y1 }) => y1 > body.y0 && y0 < body.y1).sort((a, b) => a.y0 - b.y0)
      );
      const scrolledSince = (prev: { scrollTop: number }) => currentScrollTop - prev.scrollTop;
      const [anyPrev] = prevSnaps.values();
      const moves = isDrawn || !old || !anyPrev || old.listed === shownNodes ? null : movesBetween(
        { ...old, spots: spotsOf(prevSnaps, scrolledSince(anyPrev)) },
        { nodes: props.nodes, listed: shownNodes, spots: spotsOf(mounted) },
        body, pending.moved, droppedKeyRef.current,
      );
      if (!isDrawn && (entered.length > 0 || exited.length > 0 || moves)) {
        for (const cur of mounted.values()) {
          if (enteredIds.has(cur.rowId)) continue;
          const came = moves?.came.get(cur.rowId);
          const prev = prevSnaps.get(cur.rowId);
          const by = came ?? [0, prev ? prev.top - scrolledSince(prev) - cur.top : 0];
          if (Math.max(...by.map(Math.abs)) >= 2 && Math.abs(by[1]) <= bodyLayerRect.height) {
            slideRow(cur.treeItemEl, by, { isOver: came !== undefined });
          }
        }
        for (const [rowId, y] of moves?.went ?? []) {
          const prev = prevSnaps.get(rowId)!;
          const y0 = prev.top - scrolledSince(prev);
          slideAway(bodyLayer, prev.rowEl, { x0: 0, x1: bodyLayerRect.width, y0, y1: y0 + prev.height }, y);
        }
      }

      // 2. Entering rows: glide in from slightly left + fading highlight wash.
      for (const cur of entered) {
        if (isDrawn && !cur.rowEl.querySelector('input, textarea')) continue;
        cur.rowEl.animate([
          { transform: 'translate3d(-14px, 0, 0)', opacity: 0 },
          { transform: 'translate3d(0, 0, 0)', opacity: 1 },
        ], {
          duration: 420,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        });

        const wash = document.createElement('div');
        wash.className = 'noggin-item-enter-wash';
        wash.style.top = `${cur.top}px`;
        wash.style.height = `${Math.max(18, cur.height)}px`;
        spawnGhost(wash, [
          { opacity: 1 },
          { opacity: 0 },
        ], {
          duration: 1100,
          easing: 'ease-out',
        });
      }

      // 3. Exiting rows: ghost clone briefly tints and glides out cleanly.
      for (const prev of isDrawn ? [] : exited) {
        const adjustedTop = prev.top - (currentScrollTop - prev.scrollTop);
        if (adjustedTop + prev.height < 0 || adjustedTop > bodyLayerRect.height) continue;
        const ghost = document.createElement('div');
        ghost.className = 'noggin-item-exit-ghost';
        ghost.style.top = `${adjustedTop}px`;
        ghost.style.height = `${Math.max(18, prev.height)}px`;
        ghost.style.paddingLeft = `${prev.indentLeft + 6}px`;
        if (prev.labelText) {
          const lbl = document.createElement('span');
          lbl.className = 'noggin-item-exit-label';
          lbl.textContent = prev.labelText;
          ghost.appendChild(lbl);
        }
        const txt = document.createElement('span');
        txt.className = 'noggin-item-exit-title';
        txt.textContent = prev.title || '(untitled)';
        ghost.appendChild(txt);
        spawnGhost(ghost, [
          { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 0.92 },
          { transform: 'translate3d(18px, 0, 0) scale(0.985)', opacity: 0 },
        ], {
          duration: 400,
          easing: 'cubic-bezier(0.32, 0, 0.67, 0)',
        });
      }

      // 4. State changes: the new icon springs into place.
      if (!isDrawn) {
        const oldStates = new Map([...prevSnaps.values()].map((prev) => [prev.itemKey, prev.stateLabel]));
        for (const { itemKey, stateEl, stateLabel } of mounted.values()) {
          const old = oldStates.get(itemKey);
          if (old && stateEl && stateLabel !== old) pop(stateEl);
        }
      }

      // 5. Title changes (Option A): vertical slot-roll + fading highlight wash.
      for (const { cur, prevTitle } of renamed) {
        const titleEl = cur.titleEl;
        const tr = cur.titleRect;
        if (!titleEl || !tr) continue;

        const oldGhost = document.createElement('span');
        oldGhost.className = 'noggin-title-roll-ghost';
        oldGhost.textContent = prevTitle || '(untitled)';
        oldGhost.style.left = `${tr.left}px`;
        oldGhost.style.top = `${tr.top}px`;
        if (tr.width > 0) oldGhost.style.maxWidth = `${Math.max(tr.width, bodyLayerRect.width - tr.left - 8)}px`;
        if (tr.height > 0) oldGhost.style.height = `${tr.height}px`;
        if (tr.color) oldGhost.style.color = tr.color;
        if (tr.font) oldGhost.style.font = tr.font;
        if (tr.lineHeight) oldGhost.style.lineHeight = tr.lineHeight;
        spawnGhost(oldGhost, [
          { transform: 'translate3d(0, 0, 0)', opacity: 1 },
          { transform: 'translate3d(0, -9px, 0)', opacity: 0 },
        ], {
          duration: 400,
          easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
        });

        titleEl.animate([
          { transform: 'translate3d(0, 9px, 0)', opacity: 0 },
          { transform: 'translate3d(0, 0, 0)', opacity: 1 },
        ], {
          duration: 440,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        });

        if (tr.width > 0 && tr.height > 0) {
          const wash = document.createElement('div');
          wash.className = 'noggin-title-change-wash';
          wash.style.left = `${Math.max(0, tr.left - 3)}px`;
          wash.style.top = `${Math.max(0, tr.top - 1)}px`;
          wash.style.width = `${tr.width + 6}px`;
          wash.style.height = `${tr.height + 2}px`;
          spawnGhost(wash, [
            { opacity: 1 },
            { opacity: 0 },
          ], {
            duration: 1050,
            easing: 'ease-out',
          });
        }
      }
    }

    // Prune stale pending keys that were filtered out or inside collapsed branches.
    const cutoff = Date.now() - 1500;
    for (const [k, ts] of pending.added) if (ts < cutoff) pending.added.delete(k);
    for (const [k, ts] of pending.removed) if (ts < cutoff) pending.removed.delete(k);
    for (const [k, ts] of pending.renamed) if (ts < cutoff) pending.renamed.delete(k);

    prevRowSnapshotsRef.current = mounted;
    if (animatedNodesRef.current?.listed !== shownNodes) {
      animatedNodesRef.current = { nodes: props.nodes, listed: shownNodes };
      pending.moved.clear();
      droppedKeyRef.current = null;
    }
    hasInitializedRowAnimRef.current = true;
  }, [shownNodes, mountKey, view, toggleTick, clearItemGhosts, motion, contentHeight]);

  const streamAnchorKeys = useStreamAnchorKeys(props.actions.noggin.location, nodes);

  const rowContextValue = useMemo<RowContextValue>(() => ({
    props,
    actions: orchestrated,
    treeRef,
    usingHostMenu,
    openHostMenu,
    onRowMenuOpen,
    buildEntries: buildEntriesFor,
    commandOptionsFor,
    dispatchGesture: dispatchKeyboardGesture,
    wrap,
    heightsRef,
    requestRedraw,
    altDrag,
    show,
    labelWidthByDepth,
    indent,
    flowIds,
    firstFlowGroupId,
    filterContextKeys,
    peekedKeys,
    streamAnchorKeys,
    attentionByRowId: attention.byRowId,
    externalDropRowId,
    setExternalDropRowId,
    rowNotificationsOf,
    rowNoteOf,
    collapsedNotificationCountByRowId,
    onStartPhantomChild,
    onCommitPhantomChild,
    onCancelPhantomChild,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [props, orchestrated, usingHostMenu, wrap, requestRedraw, altDrag, show, labelWidthByDepth, indent, flowIds, firstFlowGroupId, filterContextKeys, peekedKeys, streamAnchorKeys, attention.byRowId, onRevealInView, externalDropRowId, rowNotificationsOf, rowNoteOf, collapsedNotificationCountByRowId, onStartPhantomChild, onCommitPhantomChild, onCancelPhantomChild]);

  useEffect(() => {
    const el = containerEl;
    if (!el) return;
    const track = (e: DragEvent) => {
      altDropRef.current = e.altKey;
      setAltDrag(e.altKey);
    };
    const reset = () => {
      altDropRef.current = false;
      setAltDrag(false);
      setExternalDropRowId(null);
    };
    el.addEventListener('dragover', track, true);
    el.addEventListener('drop', track, true);
    document.addEventListener('dragend', reset, true);
    document.addEventListener('drop', reset, true);
    return () => {
      el.removeEventListener('dragover', track, true);
      el.removeEventListener('drop', track, true);
      document.removeEventListener('dragend', reset, true);
      document.removeEventListener('drop', reset, true);
    };
  }, [containerEl]);

  // Capture-phase native keydown listener. Mandatory \u2014 react-arborist's
  // default container has a bubble-phase onKeyDown on its
  // `[role="tree"]` div that handles Tab/Shift+Tab by imperatively
  // calling `focusNextElement(e.currentTarget)` to move browser focus
  // OUT of the tree. By then it's too late: a later preventDefault
  // can't undo an imperative focus change. We must run BEFORE
  // arborist's handler and stop the event entirely.
  useEffect(() => {
    const el = containerEl;
    if (!el) return;
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA)$/.test(target.tagName)) return;
      // Swallow keystrokes during an in-flight add (engine round-trip
      // + React re-render). See `addingRow` comment above.
      if (addingRow.current) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return;
      }
      const gesture = gestureForKey(e);
      if (!gesture) return;
      e.preventDefault();
      e.stopPropagation();
      // stopImmediatePropagation prevents both arborist's bubble-phase
      // listener AND React's delegated synthetic dispatch at the root.
      e.stopImmediatePropagation();

      const tree = treeRef.current;
      if (!tree) return;
      let focusedNode: NogginNode | null = tree.focusedNode?.data ?? null;
      if (!focusedNode && props.selectedId) {
        focusedNode = findById(nodes, props.selectedId);
      }
      if (!focusedNode && tree.selectedNodes[0]) {
        focusedNode = tree.selectedNodes[0].data;
      }
      if (!focusedNode) return;
      // A flow group's header isn't an item: Enter and Space open or
      // close the group, other gestures do nothing.
      if (isFlowGroupRow(focusedNode)) {
        if (gesture === 'addSiblingAfter' || gesture === 'toggleDone') tree.focusedNode?.toggle();
        return;
      }
      // 'rename' is a UI signal — host opens the inline-rename input
      // (or ignores it). Don't route through actions.
      if (gesture === 'rename') {
        props.onRequestRename?.(baseRowId(focusedNode.id));
        return;
      }
      // Any gesture that creates a new row drops the tree into the
      // blocked state. The renamingId effect above clears it; a
      // 250ms safety timeout clears it too, in case the gesture
      // failed to produce a renamed row (e.g. engine error).
      if (gesture.startsWith('add')) {
        addingRow.current = true;
        window.setTimeout(() => { addingRow.current = false; }, 250);
      }
      void dispatchKeyboardGesture(focusedNode, gesture);
    };
    el.addEventListener('keydown', handler, true);
    return () => el.removeEventListener('keydown', handler, true);
  }, [containerEl, nodes, props.selectedId, orchestrated, props.onRequestRename, view]);

  return (
    <div
      ref={setContainerNode}
      className="noggin-tree-body"
      style={listHeight == null && !showEmptyMessage
        ? { flexBasis: contentHeight > 0 ? contentHeight + bodyExtraY : 0 }
        : undefined}
    >
        {showEmptyMessage && (
          <EmptyView
            noggin={props.actions.noggin}
            nodes={nodes}
            collaborator={collaborator}
            search={search}
            hiddenStates={hiddenStates}
            filterActions={filterActions}
          />
        )}
        <RowContext.Provider value={rowContextValue}>
          <ArboristTree<NogginNode>
            // Remount on noggin or view switch so each starts from its own
            // open state (flow opens with Done collapsed; natural applies auto-fold).
            key={mountKey}
            ref={treeRef}
            data={treeData}
            searchTerm={searchTerm}
            searchMatch={(node, term) => matchesSearch(node.data, term)}
            width={treeW}
            height={treeH}
            rowHeight={rowHeightArg}
            indent={indent}
            openByDefault
            initialOpenState={initialFold.openState}
            onToggle={(id) => {
              if (!suppressToggleRef.current && autoFold && !searchTerm) {
                const tree = treeRef.current;
                if (tree) {
                  recordUserToggle(overridesRef.current, id, tree.isOpen(id), foldableIdsRef.current);
                  persistFoldMeta();
                }
              }
              setToggleTick((t) => t + 1);
            }}
            // Group headers and phantom rows aren't items, so they can't be dragged.
            disableDrag={searchTerm
              ? true
              : (node) => isPhantomRow(node) || (view === 'flow' && isFlowGroupRow(node))}
            disableDrop={searchTerm
              ? true
              : ({ parentNode, dragNodes }) =>
                  isPhantomRow(parentNode.data)
                  || (dragNodes[0] ? isPhantomRow(dragNodes[0].data) : false)
                  || (view === 'flow' && !flowDropAllowed(parentNode, dragNodes[0]))}
            disableMultiSelection
            // Arrow keys move focus AND selection in lock-step. Without
            // this flag, arborist treats focus and selection as separate
            // (WAI-ARIA pattern) and arrow nav doesn't update aria-selected,
            // which our focus ring + host's selectedPath both depend on.
            selectionFollowsFocus
            renderCursor={Cursor}
            idAccessor="id"
            onFocus={(node) => {
              // Arborist's focused node → host selectedId. With
              // `selectionFollowsFocus`, this fires for arrow nav, clicks,
              // and programmatic focus changes. Skip the echo when id
              // already matches, flow group headers, and phantom rows.
              if (node && !isPhantomRow(node.data) && !isFlowGroupRow(node.data)) {
                const id = baseRowId(node.data.id);
                if (id !== selectedId) props.onSelect(id);
              }
            }}
            onMove={(args) => {
              const linking = altDropRef.current;
              altDropRef.current = false;
              setAltDrag(false);
              const group = args.parentNode && flowRowOf(args.parentNode.data);
              if (group?.role === 'group') {
                const drag = args.dragNodes[0];
                const choice = group.group === 'ready' ? 'pending' : group.group === 'waiting' ? null : group.group;
                if (drag && choice) {
                  props.onDropping(drag.data.key);
                  droppedKeyRef.current = drag.data.key;
                  void changeState(orchestrated, drag.data.key, choice);
                }
                return;
              }
              const intent = resolveMoveIntent(treeRef.current, args, lastCursorType.current);
              if (!intent) return;
              actingRowIdRef.current = intent.anchorId ?? intent.anchorKey;
              const placement = { kind: intent.kind, anchor: intent.anchorKey };
              if (linking) void orchestrated.link(intent.fromKey, placement);
              else {
                props.onDropping(intent.fromKey);
                droppedKeyRef.current = intent.fromKey;
                void orchestrated.move(intent.fromKey, placement);
              }
            }}
            onSelect={(selected) => {
              // Redundant with onFocus when selectionFollowsFocus is on,
              // but click-only-no-focus paths (e.g. drag selection) still
              // come through here. Mirror to host.
              if (selected.length !== 1) return;
              const node = selected[0]!;
              if (!isPhantomRow(node.data) && !isFlowGroupRow(node.data)) {
                const id = baseRowId(node.data.id);
                if (id !== selectedId) props.onSelect(id);
              }
            }}
          >
            {NodeRow}
          </ArboristTree>
        </RowContext.Provider>
        <div
          ref={flightLayerRef}
          className="noggin-attention-flight-layer"
          aria-hidden="true"
        />
        {/* Host-override path only. The Radix default mounts its menu
            inline per row via TreeRowContextMenu and doesn't reach here. */}
        {usingHostMenu && hostMenuEntries && menuState && props.renderContextMenu?.({
          position: menuState.position,
          entries: hostMenuEntries,
          onClose: closeMenu,
        })}
      </div>
  );
}

function countInitialVisibleNodes(
  nodes: readonly NogginNode[],
  collapsedIds?: ReadonlySet<string>,
): number {
  let count = 0;
  for (const node of nodes) {
    count += 1;
    if (node.children.length && !collapsedIds?.has(node.id)) {
      count += countInitialVisibleNodes(node.children, collapsedIds);
    }
  }
  return count;
}

function estimateLabelCh(text: string): number {
  let w = 0;
  for (const ch of text) w += ch === '.' ? 0.45 : 1;
  return Math.ceil((w + 0.25) * 10) / 10;
}

function computeLabelWidths(
  nodes: readonly NogginNode[],
  show: TreeRowLabel,
): ReadonlyMap<number, string> {
  const maxByDepth = new Map<number, number>();
  if (show === 'none') return new Map();
  const visit = (list: readonly NogginNode[], depth: number) => {
    for (const node of list) {
      if (!isFlowGroupRow(node)) {
        const w = estimateLabelCh(rowLabelText(node, show));
        const prev = maxByDepth.get(depth) ?? 0;
        if (w > prev) maxByDepth.set(depth, w);
      }
      if (node.children.length) visit(node.children, depth + 1);
    }
  };
  visit(nodes, 0);
  const out = new Map<number, string>();
  for (const [depth, w] of maxByDepth) out.set(depth, `${w}ch`);
  return out;
}

function matchesSearch(node: NogginNode, term: string): boolean {
  if (!term) return true;
  if (isPhantomRow(node)) return true;
  const flow = flowRowOf(node);
  if (flow && flow.role !== 'member') return false;
  return [node.title, node.key, node.linkTo ?? '', node.path].some((value) => value.toLowerCase().includes(term));
}

function hasSearchMatch(nodes: readonly NogginNode[], term: string): boolean {
  return nodes.some((node) => matchesSearch(node, term) || hasSearchMatch(node.children, term));
}

function collectSearchVisibleIds(nodes: readonly NogginNode[], term: string): string[] {
  const out: string[] = [];
  const visit = (list: readonly NogginNode[]) => {
    for (const node of list) {
      if (matchesSearch(node, term) || hasSearchMatch(node.children, term)) {
        out.push(node.id);
        if (node.children.length > 0) visit(node.children);
      }
    }
  };
  visit(nodes);
  return out;
}

/**
 * Map a KeyboardEvent to a TreeGesture, or null if no gesture matches.
 * Exported only for testing — components don't call this directly.
 *
 * Modifier discipline:
 *   - `mod` = Ctrl on Win/Linux, Cmd on macOS (`ctrlKey || metaKey`).
 *   - `alt` = Alt on Win/Linux, Option on macOS.
 * Conventions chosen to match outliner standards (Workflowy / Roam /
 * Logseq) for add+promote/demote, and VS Code's `Alt+arrows` for move.
 */
export function gestureForKey(e: KeyboardEvent): TreeGesture | null {
  const mod = e.ctrlKey || e.metaKey;
  const alt = e.altKey;
  const shift = e.shiftKey;

  // MOVE — Alt + direction.
  if (alt && !mod && !shift) {
    switch (e.key) {
      case 'ArrowUp':   return 'moveUp';
      case 'ArrowDown': return 'moveDown';
      case 'Home':      return 'moveToFirst';
      case 'End':       return 'moveToLast';
    }
  }

  // ADD — mod (Ctrl/Cmd) + key.
  if (mod && !alt && !shift) {
    if (e.key === 'Enter') return 'addChild';
    if (e.key === 'Home')  return 'addFirstSibling';
    if (e.key === 'End')   return 'addLastSibling';
  }

  // Outliner conventions — no modifier or Shift only.
  if (!mod && !alt) {
    if (e.key === 'Enter' && !shift) return 'addSiblingAfter';
    if (e.key === 'Enter' && shift)  return 'addSiblingBefore';
    if (e.key === 'Tab'   && !shift) return 'demote';
    if (e.key === 'Tab'   && shift)  return 'promote';
    if (e.key === 'F2')              return 'rename';
    if (e.key === ' ')               return 'toggleDone';
    if (e.key === 'Delete')          return 'delete';
  }

  return null;
}

/**
 * True for gestures that should be auto-committed-and-dispatched if the
 * user fires them while the inline rename input has focus. The rule:
 * any gesture that creates, moves, or re-parents a row \u2014 i.e. add /
 * move / demote / promote. Excluded:
 *   - `rename`     \u2014 already in rename mode, pointless
 *   - `toggleDone` \u2014 Space must reach the input as a normal character
 *   - `delete`     \u2014 Delete is a normal text-editing key
 *
 * Everything else (Home, End, Left/Right, plain Up/Down, plain
 * characters) is handled either by our explicit shortcuts (Enter,
 * Escape, plain Up/Down) or by the input itself with no
 * interference (we `stopPropagation()` on every key so arborist's
 * container handler never sees it).
 */
export function shouldInterceptFromRename(g: TreeGesture | null): boolean {
  if (!g) return false;
  return g.startsWith('add') || g.startsWith('move') || g === 'demote' || g === 'promote';
}

// Wrap an actions surface so every call applies the tree's default
// post-action UI orchestration:
//   - add… → newly-added row enters rename mode via onRequestRename
//   - move… / move / demote / promote → selection follows the moved row
//   - delete → fallback focus target receives selection
function orchestrate(
  inner: NogginActions,
  onRequestRename: ((id: string, opts?: { isNew?: boolean }) => void) | undefined,
  onSelect: (id: string) => void,
  actingRowIdRef: { readonly current: string | null },
  onLocalRename?: (key: NogginItemKey) => void,
): NogginActions {
  // Resolve a key to a canonical row id via the bound noggin. Reads
  // through the engine (or RemoteNoggin's optimistic mirror) so
  // newly-created keys are findable right after the verb's promise
  // settles \u2014 the projected `nodes` snapshot the tree is rendering
  // may still be one React tick behind. Prefers the row nearest the
  // one the user acted from, since an item under a link shows in
  // several places.
  const idOf = (key: NogginItemKey | null): string | null => {
    if (!key) return null;
    return rowIdNear(inner.noggin, key, actingRowIdRef.current);
  };
  const afterAdd = async <T extends { newKey: NogginItemKey | null }>(p: Promise<T>): Promise<T> => {
    const r = await p;
    const id = idOf(r.newKey);
    if (id && onRequestRename) onRequestRename(id, { isNew: true });
    return r;
  };
  const afterMove = async <T extends { movedKey: NogginItemKey | null }>(p: Promise<T>): Promise<T> => {
    const r = await p;
    const id = idOf(r.movedKey);
    if (id) onSelect(id);
    return r;
  };
  return {
    noggin: inner.noggin,
    readOnly: inner.readOnly,
    copiedReference: inner.copiedReference,
    rename: (k, t) => {
      onLocalRename?.(k);
      return inner.rename(k, t);
    },
    ...(inner.setDescription ? { setDescription: (k: NogginItemKey, d: string) => inner.setDescription!(k, d) } : {}),
    toggleDone: (k, c) => inner.toggleDone(k, c),
    markDone: (k, o) => inner.markDone(k, o),
    setStatus: (...args) => inner.setStatus(...args),
    setPaused: (...args) => inner.setPaused(...args),
    setArchived: (...args) => inner.setArchived(...args),
    addPrerequisite: (k, p) => inner.addPrerequisite(k, p),
    removePrerequisite: (k, p) => inner.removePrerequisite(k, p),
    addAttachment: (k, a) => inner.addAttachment(k, a),
    addAttachments: (k, a) => inner.addAttachments(k, a),
    removeAttachment: (k, t) => inner.removeAttachment(k, t),
    appendNote: (k, t) => inner.appendNote(k, t),
    quickAdd: (o) => inner.quickAdd(o),
    delete: async (k, w) => {
      const r = await inner.delete(k, w);
      const id = idOf(r.fallbackFocusKey);
      if (id) onSelect(id);
      return r;
    },
    ...(inner.restore ? {
      restore: async (k: NogginItemKey) => {
        const r = await inner.restore!(k);
        const id = idOf(r.restoredKey);
        if (id) onSelect(id);
        return r;
      },
    } : undefined),
    addSiblingAfter:  (k) => afterAdd(inner.addSiblingAfter(k)),
    addSiblingBefore: (k) => afterAdd(inner.addSiblingBefore(k)),
    addChild:         (k) => afterAdd(inner.addChild(k)),
    addFirstSibling:  (k) => afterAdd(inner.addFirstSibling(k)),
    addLastSibling:   (k) => afterAdd(inner.addLastSibling(k)),
    moveUp:           (k) => afterMove(inner.moveUp(k)),
    moveDown:         (k) => afterMove(inner.moveDown(k)),
    moveToFirst:      (k) => afterMove(inner.moveToFirst(k)),
    moveToLast:       (k) => afterMove(inner.moveToLast(k)),
    demote:           (k) => afterMove(inner.demote(k)),
    promote:          (k) => afterMove(inner.promote(k)),
    move:             (k, p) => afterMove(inner.move(k, p)),
    link: async (k, p) => {
      const r = await inner.link(k, p);
      const id = idOf(r.linkKey);
      if (id) onSelect(id);
      return r;
    },
  };
}

function Row({ np, ctx }: { np: NodeRendererProps<NogginNode>; ctx: RowContextValue }) {
  const {
    props: p,
    actions,
    treeRef,
    usingHostMenu,
    openHostMenu,
    onRowMenuOpen,
    dispatchGesture,
    wrap,
    heightsRef,
    requestRedraw,
    altDrag,
    show,
    indent,
    flowIds,
  } = ctx;
  const { node, style, dragHandle } = np;
  const d = node.data;
  const fr = flowRowOf(d);
  const rowId = baseRowId(d.id);
  const isLink = typeof d.linkTo === 'string';
  const isDone = d.status === 'done';
  // A row can show in several flow groups; only arborist's selected row is
  // highlighted.
  const isSelected = rowId === p.selectedId && (!fr || node.isSelected);
  const isFocused = node.isFocused;
  const hasKids = node.children && node.children.length > 0;
  // Rename on one row: the focused row if it shows the rowId, else the
  // row flowIds picks.
  let isRenaming = p.renamingId === rowId;
  if (isRenaming && flowIds) {
    const focused = treeRef.current?.focusedNode;
    isRenaming = d.id === (focused && baseRowId(focused.data.id) === rowId ? focused.id : flowIds.get(rowId));
  }
  const blockers = fr?.role === 'member' && fr.group === 'waiting' ? openPrerequisites(actions.noggin, d.key) : [];
  const displayState = underlyingStateOf(d);
  const isArchived = d.archived === true;
  const stateLabel = stateLabelOf(d);
  const rowCursors = ctx.attentionByRowId.get(d.id);
  // Active row wash + left accent bar indicate live attention (both reads and writes).
  const activeCursor = mostRecentActiveCursor(rowCursors);

  // When arborist would drop INTO this node, ask the Cursor to render as
  // highlight (and remember that on drop).
  if (node.willReceiveDrop) lastCursorType.current = 'highlight';
  // arborist marks the hovered row even where the drop is refused.
  const dropInto = node.willReceiveDrop && node.tree.canDrop();

  // Arborist passes the depth indent as inline `style.paddingLeft`. We
  // pass it straight through, so titles line up flush against the
  // depth indent with no per-row furniture in between. In the flow view
  // that puts a group's items one level in from its header.
  const rowStyle: CSSProperties & { '--noggin-row-agent-fg'?: string } = {
    ...style,
    position: 'relative' as const,
    ...(activeCursor
      ? { '--noggin-row-agent-fg': collaboratorColor(activeCursor.by, activeCursor.color) }
      : undefined),
  };

  // Wrap-mode measurement: observe the row div's natural height
  // (CSS `.noggin-tree--wrap .noggin-row { height: auto }` lets it
  // grow past react-arborist's assigned slot) and write the measured
  // value back into the shared heights map. When it changes we
  // schedule a coalesced redraw so react-window re-reads rowHeight
  // and re-lays out its offsets.
  //
  // Anchored to the DOM node via a callback ref because that same
  // node also needs `dragHandle` from react-dnd; we compose both
  // refs on the row div below.
  const rowNotifications = ctx.rowNotificationsOf(d);
  const hasRowNotifications = rowNotifications.length > 0;
  const collapsedNotifCount = ctx.collapsedNotificationCountByRowId.get(d.id) ?? 0;
  const hasCard = isSelected && !isRenaming;
  const note = ctx.rowNoteOf(d);
  const hasNote = note !== undefined;

  const measureRef = useRef<HTMLDivElement | null>(null);
  const measureHeight = wrap || hasRowNotifications || hasCard || hasNote;
  useLayoutEffect(() => {
    if (!measureHeight) {
      if (heightsRef.current.delete(d.id)) requestRedraw();
      return;
    }
    if (typeof ResizeObserver === 'undefined') return;
    const el = measureRef.current;
    if (!el) return;
    const key = d.id;
    const report = (raw: number) => {
      const h = Math.ceil(raw);
      if (h <= 0) return;
      if (heightsRef.current.get(key) !== h) {
        heightsRef.current.set(key, h);
        requestRedraw();
      }
    };
    report(el.getBoundingClientRect().height);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const bb = entry.borderBoxSize?.[0];
      report(bb ? bb.blockSize : entry.contentRect.height);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [measureHeight, wrap, hasRowNotifications, rowNotifications.length, hasCard, hasNote, d.id, heightsRef, requestRedraw]);

  const canDragExternally = Boolean(p.onRowDragStart && !isRenaming);
  const arboristCanDrag = node.isDraggable;
  const externalOnlyDrag = canDragExternally && !arboristCanDrag;

  // Compose react-dnd's dragHandle with our measurement ref. When a row has
  // inline notifications underneath it, `measureRef` wraps both the row and
  // its notification cards while `dragHandle` stays on `.noggin-row`.
  const rowRef = useCallback((el: HTMLDivElement | null) => {
    dragHandle?.(arboristCanDrag ? el : null);
    if (!hasRowNotifications) measureRef.current = el;
  }, [dragHandle, arboristCanDrag, hasRowNotifications]);

  const titleNode = isRenaming ? (
    <InlineRenameInput
      node={d}
      actions={actions}
      treeRef={treeRef}
      dispatchGesture={dispatchGesture}
      onRenameEnd={p.onRenameEnd}
    />
  ) : (
    <span className={cn('title', p.classNames?.title)} title={d.title}>{d.title || '(untitled)'}</span>
  );

  const isExternalDropTarget = ctx.externalDropRowId === d.id && !actions.readOnly;
  const cardOptions: ItemCardOptions = {
    ...ctx.commandOptionsFor(d),
    onAddChild: !actions.readOnly ? () => ctx.onStartPhantomChild(d.id, d.linkTo ?? d.key) : undefined,
  };
  const titleExtras = (
    <>
      {rowCursors && rowCursors.length > 0 && !isRenaming && (
        <RowAttentionChips
          cursors={rowCursors}
          rowId={d.id}
          noggin={actions.noggin}
          onOpenDetails={p.onOpenDetails}
        />
      )}
      {blockers.map((b) => (
        <span key={b.key} className="noggin-flow-blocker" title={`Waiting on ${b.title || '(untitled)'}`}>
          <ItemStateIcon
            item={b}
            state={b.state}
            archived={b.archived}
            size={12}
            passive
            className={cn('noggin-state', b.state, b.archived && 'is-archived')}
            aria-hidden="true"
          />
          <span className="noggin-flow-blocker-title">{b.title || '(untitled)'}</span>
        </span>
      ))}
    </>
  );
  const isContext = fr?.role === 'context' || Boolean(ctx.filterContextKeys?.has(d.key));
  const underTitle = {
    rowKind: isContext ? 'tree-context' : 'tree',
    item: d,
    show,
    labelWidth: ctx.labelWidthByDepth.get(node.level),
    hasMarker: isLink || ctx.streamAnchorKeys.has(d.key),
  } as const;
  const rowInner = (
    <div
      ref={rowRef}
      draggable={externalOnlyDrag ? true : undefined}
      style={rowStyle}
      data-row-id={d.id}
      data-item-key={d.linkTo ?? d.key}
      data-attachment-drop-zone={!actions.readOnly ? 'true' : undefined}
      data-activity={activeCursor?.phase}
      className={cn(
        'noggin-row',
        'noggin-item-row',
        isSelected && 'selected',
        hasCard && 'has-card',
        hasNote && 'has-note',
        isFocused && 'focused',
        (dropInto || isExternalDropTarget) && 'drop-into',
        isExternalDropTarget && 'drop-attach',
        isDone && 'done',
        isLink && 'link',
        isContext && 'flow-context',
        ctx.peekedKeys?.has(d.linkTo ?? d.key) && 'noggin-row--peeked',
        p.classNames?.row,
        isSelected && p.classNames?.rowSelected,
        isDone && p.classNames?.rowDone,
      )}
      onDragStart={(e) => {
        setInternalTreeDragActive(true);
        if (!canDragExternally) return;
        if (externalOnlyDrag) {
          // react-dnd's window-level handleTopDragStart calls preventDefault()
          // on non-react-dnd drags that carry only custom MIME types.
          e.stopPropagation();
          e.nativeEvent.stopImmediatePropagation();
        }
        p.onRowDragStart?.(d, e.nativeEvent);
      }}
      onDragOver={(e) => {
        if (actions.readOnly || !isExternalAttachmentDrag(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        if (ctx.externalDropRowId !== d.id) ctx.setExternalDropRowId(d.id);
      }}
      onDragLeave={(e) => {
        if (ctx.externalDropRowId !== d.id) return;
        const related = e.relatedTarget as Node | null;
        if (related && e.currentTarget.contains(related)) return;
        ctx.setExternalDropRowId(null);
      }}
      onDrop={(e) => {
        if (actions.readOnly || !isExternalAttachmentDrag(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        ctx.setExternalDropRowId(null);
        void attachDropped(d.linkTo ?? d.key, e.dataTransfer, actions, p);
      }}
      onContextMenu={usingHostMenu
        ? (e) => { e.preventDefault(); openHostMenu(e.clientX, e.clientY, d); }
        : undefined /* Radix's ContextMenu.Trigger handles it */}
      onDoubleClick={p.onOpenDetails && !isRenaming
        ? (e) => {
            if ((e.target as HTMLElement | null)?.closest('button, input, textarea')) return;
            p.onOpenDetails?.(rowId);
          }
        : undefined}
    >
      <RowGuides node={node} indent={indent} />
      <div className="noggin-row-line">
        {hasKids && <Twisty open={node.isOpen} onToggle={() => node.toggle()} />}
        <ItemStateIcon
          item={d}
          state={displayState}
          archived={isArchived}
          tabIndex={-1}
          className={cn('done-icon', displayState, isArchived && 'is-archived')}
          role="img"
          aria-label={`State: ${stateLabel}`}
          title={stateLabel}
        />
        {show !== 'none' && (
          <span
            className={cn('row-label', `row-label-${show}`, p.classNames?.path)}
            style={{ minWidth: ctx.labelWidthByDepth.get(node.level) }}
          >
            {rowLabelText(d, show)}
          </span>
        )}
        {isLink && <Icon name="link" className="link-icon" title="Link" />}
        {!isLink && ctx.streamAnchorKeys.has(d.key) && (
          <StreamIcon className="stream-icon" />
        )}
        <span className={cn('noggin-item-title-anchor', hasCard && 'noggin-card-line')}>
          {hasCard && <ItemCardTools options={cardOptions} tabIndex={-1} />}
          {titleNode}
          {collapsedNotifCount > 0 && !isRenaming && (
            <CollapsedNotifBadge count={collapsedNotifCount} onExpand={() => node.open()} />
          )}
          {hasCard && titleExtras}
        </span>
        {!hasCard && titleExtras}
      </div>
      {hasNote && (
        <div className="noggin-row-note">
          <UnderTitle {...underTitle}><ItemNote note={note} /></UnderTitle>
        </div>
      )}
      {isExternalDropTarget ? (
        <span className="noggin-drop-label">
          Attach to &ldquo;{truncate(d.title || '(untitled)')}&rdquo;
        </span>
      ) : dropInto && (
        <span className="noggin-drop-label">
          {altDrag ? <><Icon name="link" /> Link inside</> : '→ Inside'} &ldquo;{truncate(d.title || '(untitled)')}&rdquo;
        </span>
      )}
    </div>
  );

  const rowContent = usingHostMenu ? rowInner : (
    <ItemContextCard
      options={cardOptions}
      onOpen={() => onRowMenuOpen(d)}
      hoverTools={!isSelected && !isRenaming}
      toolsTabIndex={-1}
    >
      {rowInner}
    </ItemContextCard>
  );

  if (!hasRowNotifications) return rowContent;

  return (
    <div ref={measureRef} className="noggin-row-notif-host">
      {rowContent}
      <ItemCards
        className="noggin-row-notifications"
        cards={rowNotifications}
        noggin={actions.noggin}
        {...underTitle}
        indentPx={node.level * indent}
      >
        <RowGuides node={node} indent={indent} continuationOnly />
      </ItemCards>
    </div>
  );
}

function PhantomTreeRow({ np, ctx }: { np: NodeRendererProps<NogginNode>; ctx: RowContextValue }) {
  const { node, style } = np;
  const parentKey = phantomParentKeyOf(node.data);
  const { heightsRef, requestRedraw } = ctx;
  const rowId = node.data.id;
  const rowRef = useRef<HTMLDivElement | null>(null);

  // The row grows with the text typed into it.
  useLayoutEffect(() => {
    const el = rowRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const heights = heightsRef.current;
    const observer = new ResizeObserver(() => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h <= 0 || heights.get(rowId) === h) return;
      heights.set(rowId, h);
      requestRedraw();
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      heights.delete(rowId);
    };
  }, [rowId, heightsRef, requestRedraw]);

  return (
    <div
      ref={rowRef}
      style={{ ...style, position: 'relative' }}
      className="noggin-row noggin-phantom-tree-row"
      data-row-id={node.data.id}
    >
      <RowGuides node={node} indent={ctx.indent} />
      <PhantomChildInput
        parentKey={parentKey}
        onCommit={ctx.onCommitPhantomChild}
        onCancel={ctx.onCancelPhantomChild}
      />
    </div>
  );
}

/** Inline title rename input with mount-only focus and protection against
 *  immediate programmatic focus-theft (e.g., react-arborist's RowContainer
 *  passive effect or a closing Radix menu restoring focus to the row). */
function InlineRenameInput({
  node: d,
  actions,
  treeRef,
  dispatchGesture,
  onRenameEnd,
}: {
  node: NogginNode;
  actions: NogginActions;
  treeRef: React.RefObject<TreeApi<NogginNode> | null>;
  dispatchGesture: (focusedNode: NogginNode, gesture: TreeGesture) => Promise<void>;
  onRenameEnd?: (opts: { committed: boolean }) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const endedRef = useRef(false);
  const settlingRef = useRef(true);

  const finish = (committed: boolean) => {
    if (endedRef.current) return;
    endedRef.current = true;
    onRenameEnd?.({ committed });
  };

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    const focusAndSelect = () => {
      if (endedRef.current || !document.body.contains(el)) return;
      el.focus();
      el.select();
    };
    focusAndSelect();

    const stopSettling = () => { settlingRef.current = false; };
    document.addEventListener('pointerdown', stopSettling, true);
    document.addEventListener('keydown', stopSettling, true);
    const timer = window.setTimeout(() => {
      if (settlingRef.current && document.activeElement !== el) {
        focusAndSelect();
      }
      settlingRef.current = false;
    }, 0);

    return () => {
      settlingRef.current = false;
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', stopSettling, true);
      document.removeEventListener('keydown', stopSettling, true);
    };
  }, []);

  return (
    <input
      ref={inputRef}
      className="noggin-row-rename"
      defaultValue={d.title}
      placeholder={d.title ? '' : 'New item title…'}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // Stop every key from bubbling to arborist's `[role="tree"]`
        // onKeyDown so Home/End/arrows/Space act on the text field.
        e.stopPropagation();

        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
          e.preventDefault();
          const v = e.currentTarget.value.trim();
          const committed = !!v && v !== d.title;
          if (committed) void actions.rename(d.key, v);
          finish(committed);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          finish(false);
          return;
        }
        if (
          (e.key === 'ArrowUp' || e.key === 'ArrowDown')
          && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
        ) {
          e.preventDefault();
          const v = e.currentTarget.value.trim();
          const committed = !!v && v !== d.title;
          if (committed) void actions.rename(d.key, v);
          finish(committed);
          const dir = e.key;
          queueMicrotask(() => {
            const tree = treeRef.current;
            if (!tree) return;
            const target = dir === 'ArrowUp' ? tree.prevNode : tree.nextNode;
            if (target) tree.focus(target);
          });
          return;
        }
        const gesture = gestureForKey(e.nativeEvent);
        if (shouldInterceptFromRename(gesture)) {
          e.preventDefault();
          e.stopPropagation();
          const v = e.currentTarget.value.trim();
          if (!v) {
            finish(false);
            return;
          }
          const committed = v !== d.title;
          if (committed) {
            void actions.rename(d.key, v);
          }
          finish(committed);
          void dispatchGesture(d, gesture!);
        }
      }}
      onBlur={(e) => {
        if (endedRef.current) return;
        // Reclaim focus if react-arborist's RowContainer passive effect or a
        // closing menu programmatically focused an enclosing tree/row element
        // during the initial mount tick without user input.
        const related = e.relatedTarget;
        if (
          settlingRef.current
          && related instanceof HTMLElement
          && related.contains(e.currentTarget)
        ) {
          const el = e.currentTarget;
          queueMicrotask(() => {
            if (!endedRef.current && document.body.contains(el)) {
              el.focus();
              el.select();
            }
          });
          return;
        }
        const v = e.currentTarget.value.trim();
        const committed = !!v && v !== d.title;
        if (committed) void actions.rename(d.key, v);
        finish(committed);
      }}
    />
  );
}

/** Collaborator attention cursor chips rendered inline on a row (or inside its hover dock). */
function RowAttentionChips({
  cursors,
  rowId,
  noggin,
  variant = 'inline',
  interactive = true,
  onOpenDetails,
  onCardOpenChange,
}: {
  cursors: readonly PlacedRowActivity[];
  rowId: string;
  noggin: Noggin;
  variant?: 'inline' | 'hover-dock';
  interactive?: boolean;
  onOpenDetails?: (id: string) => void;
  onCardOpenChange?: (by: string, open: boolean) => void;
}) {
  const isHoverDock = variant === 'hover-dock';
  const items = cursors.map((cursor) => {
    const chipName = cursor.name
      || collaboratorOf(noggin, cursor.by)?.name
      || collaboratorDisplayName(cursor.by);
    const chip = (
      <CollaboratorChip
        key={interactive ? undefined : cursor.by}
        className={isHoverDock ? 'noggin-hover-collaborator-chip' : 'noggin-row-activity'}
        size="compact"
        by={cursor.by}
        name={chipName}
        icon={cursor.icon}
        color={cursor.color}
        presence={cursor.phase}
        actionKind={cursor.kind}
        data-attention-by={isHoverDock ? undefined : cursor.by}
        data-attention-row={isHoverDock ? undefined : rowId}
        data-parked={cursor.parkedOnAncestor ? 'true' : undefined}
      />
    );
    if (!interactive) return chip;
    return (
      <CollaboratorHoverCard
        key={cursor.by}
        noggin={noggin}
        by={cursor.by}
        name={chipName}
        icon={cursor.icon}
        color={cursor.color}
        presence={cursor.presence ?? cursor.phase}
        scope={{
          kind: 'item',
          itemKey: cursor.targetKey,
          parkedOnAncestor: cursor.parkedOnAncestor,
        }}
        onOpenItemDetails={onOpenDetails ? () => onOpenDetails(cursor.targetKey) : undefined}
        onOpenChange={onCardOpenChange ? (open) => onCardOpenChange(cursor.by, open) : undefined}
      >
        {chip}
      </CollaboratorHoverCard>
    );
  });

  if (isHoverDock) return <>{items}</>;
  return <span className="noggin-row-activity-group">{items}</span>;
}

function mostRecentActiveCursor(cursors: readonly PlacedRowActivity[] | undefined): PlacedRowActivity | undefined {
  return cursors?.reduce<PlacedRowActivity | undefined>((best, c) => {
    if (c.phase !== 'active') return best;
    if (!best) return c;
    const bestMs = best.at ? Date.parse(best.at) : 0;
    const nextMs = c.at ? Date.parse(c.at) : 0;
    return nextMs >= bestMs ? c : best;
  }, undefined);
}

/** A flow group's header: chevron, state, name, and how many items it holds. */
function FlowGroupRow({ np, ctx }: { np: NodeRendererProps<NogginNode>; ctx: RowContextValue }) {
  const { node, style } = np;
  const fr = flowRowOf(node.data)!;
  const empty = !node.children?.length;
  const dropInto = node.willReceiveDrop && node.tree.canDrop();
  const rowCursors = ctx.attentionByRowId.get(node.data.id);
  const activeCursor = mostRecentActiveCursor(rowCursors);
  const groupStyle: CSSProperties & { '--noggin-row-agent-fg'?: string } = {
    ...style,
    paddingLeft: 0,
    position: 'relative',
    ...(activeCursor
      ? { '--noggin-row-agent-fg': collaboratorColor(activeCursor.by, activeCursor.color) }
      : undefined),
  };
  const hasTopGap = node.data.id !== ctx.firstFlowGroupId;
  const collapsedNotifCount = ctx.collapsedNotificationCountByRowId.get(node.data.id) ?? 0;
  return (
    <div
      className={cn('noggin-flow-group-slot', hasTopGap && 'has-top-gap')}
      style={hasTopGap ? { paddingTop: FLOW_GROUP_TOP_GAP } : undefined}
    >
      <div
        style={groupStyle}
        data-flow-group={node.data.id}
        data-activity={activeCursor?.phase}
        className={cn('noggin-row', 'noggin-flow-group', node.isFocused && 'focused', dropInto && 'drop-into')}
        onClick={() => node.toggle()}
      >
        <RowGuides node={node} indent={0} />
        {!empty && (
          <Icon name={node.isOpen ? 'chevron-down' : 'chevron-right'} className="noggin-flow-chevron" />
        )}
        <span className={`noggin-state ${fr.group}`} aria-hidden="true"><StateGlyph state={fr.group} /></span>
        <span className="noggin-flow-group-name">{node.data.title}</span>
        {collapsedNotifCount > 0 && (
          <CollapsedNotifBadge count={collapsedNotifCount} onExpand={() => node.open()} />
        )}
        <span className="noggin-flow-group-count">{fr.count}</span>
        {rowCursors && rowCursors.length > 0 && (
          <RowAttentionChips
            cursors={rowCursors}
            rowId={node.data.id}
            noggin={ctx.actions.noggin}
            onOpenDetails={ctx.props.onOpenDetails}
          />
        )}
        {dropInto && <span className="noggin-drop-label">Set to {node.data.title}</span>}
      </div>
    </div>
  );
}

/**
 * Outline connector lines for one row, drawn in its indent. In the flow
 * view a group header is depth 0, so its items join its icon.
 */
function RowGuides({ node, indent, continuationOnly = false }: {
  node: NodeApi<NogginNode>;
  indent: number;
  continuationOnly?: boolean;
}) {
  const depth = node.level;
  const stem = node.isOpen && !!node.children?.length;
  if (depth < 1 && !stem) return null;
  // continues[k]: the line at depth k runs on below this row.
  const continues: boolean[] = [];
  for (let n: NodeApi<NogginNode> | null = node; n && n.level >= 1; n = n.parent) {
    continues[n.level] = !!n.nextSibling;
  }
  // The centre of the state icon at depth k.
  const x = (k: number) => k * indent + 7;
  const lines: ReactNode[] = [];
  for (let k = 1; k < depth; k++) {
    if (continues[k]) lines.push(<span key={k} className="noggin-guide-rail" style={{ left: x(k - 1) }} />);
  }
  if (depth >= 1 && (!continuationOnly || continues[depth])) {
    lines.push(<span key="rail" className={cn('noggin-guide-rail', !continues[depth] && 'last')} style={{ left: x(depth - 1) }} />);
  }
  if (depth >= 1 && !continuationOnly) {
    lines.push(<span key="stub" className="noggin-guide-stub" style={{ left: x(depth - 1), width: indent - 7 }} />);
  }
  if (stem) {
    lines.push(<span key="stem" className={continuationOnly ? 'noggin-guide-rail' : 'noggin-guide-stem'} style={{ left: x(depth) }} />);
  }
  return lines.length > 0 ? <span className="noggin-guides" aria-hidden="true">{lines}</span> : null;
}

/** The prerequisites `key`'s item still waits on, each with its state. */
function openPrerequisites(noggin: Noggin, key: string): Array<{ key: string; title: string; state: LiveItemState; archived: boolean }> {
  return prerequisitesOf(noggin, key)
    .filter((p) => p.status !== 'done')
    .map((p) => ({
      key: p.key,
      title: p.title,
      state: underlyingStateOf({
        status: p.status,
        paused: p.paused,
        waiting: prerequisitesOf(noggin, p.key).some((q) => q.status !== 'done'),
      }),
      archived: p.archived === true,
    }));
}

/** Superscript notification count badge shown after a collapsed ancestor's title. */
function CollapsedNotifBadge({ count, onExpand }: { count: number; onExpand: () => void }) {
  const label = count === 1 ? '1 hidden notification' : `${count} hidden notifications`;
  return (
    <button
      type="button"
      className="noggin-notif-badge"
      data-testid="noggin-collapsed-notif-badge"
      aria-label={label}
      title={`${label} inside — click to expand`}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onExpand();
      }}
    >
      {count}
    </button>
  );
}

/** A parent row's chevron. CSS shows it in place of the state icon after it. */
function Twisty({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      className="twisty"
      aria-label={open ? 'Collapse' : 'Expand'}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
    >
      <Icon name={open ? 'chevron-down' : 'chevron-right'} />
    </button>
  );
}

/**
 * Insertion-line cursor with a textual destination badge. Lifted
 * straight from the extension; computes its label from arborist's
 * live drag state (tree.state.dnd) so it always matches what onMove
 * will receive.
 */
function DropCursor({ top, left, indent, treeRef, linkMode }: CursorProps & {
  treeRef: React.RefObject<TreeApi<NogginNode> | null>;
  linkMode: boolean;
}) {
  lastCursorType.current = 'line';

  const tree = treeRef.current;
  // A line straight under a group header changes state; it doesn't move.
  const parentId = tree?.state.dnd.parentId;
  const parent = parentId ? tree?.get(parentId) : null;
  const group = parent && isFlowGroupRow(parent.data) ? parent.data.title : null;
  const label = group ? `Set to ${group}` : describeLineDrop(tree);
  const link = linkMode && !group;

  const style: CSSProperties = { top: top - 1, left, right: indent };
  return (
    <div className="noggin-cursor" style={style}>
      <span className="noggin-cursor-dot" />
      {(label || link) && (
        <span className="noggin-cursor-label">
          {link && <><Icon name="link" /> Link{label ? ': ' : ''}</>}
          {label}
        </span>
      )}
    </div>
  );
}

function describeLineDrop(tree: TreeApi<NogginNode> | null): string | null {
  if (!tree) return null;
  const { parentId, index } = tree.state.dnd;
  const parent = parentId ? tree.get(parentId) : null;
  const siblings = parent ? (parent.children ?? []) : tree.root.children ?? [];

  if (typeof index !== 'number') {
    return parent ? `Inside "${truncate(parent.data.title)}"` : null;
  }
  if (siblings.length === 0) {
    return parent ? `First child of "${truncate(parent.data.title)}"` : 'New root';
  }
  if (index === 0) {
    if (parent) return `First child of "${truncate(parent.data.title)}"`;
    return `Before "${truncate(siblings[0]!.data.title)}"`;
  }
  if (index >= siblings.length) {
    return `After "${truncate(siblings[siblings.length - 1]!.data.title)}"`;
  }
  const after = siblings[index - 1];
  if (after) return `After "${truncate(after.data.title)}"`;
  return `Before "${truncate(siblings[index]!.data.title)}"`;
}

/**
 * Translate arborist's (parentId, index, cursorType) into a
 * {fromPath, kind, anchorPath} intent the host can map to verbs.move().
 *
 * - cursorType 'highlight' → drop ONTO a row → kind 'into', anchor = that row.
 * - cursorType 'line' → drop BETWEEN rows:
 *     - index === 0 and parent exists → "first child of parent" → into parent.
 *     - index === 0 and no parent (root) → before first root sibling.
 *     - index > 0 → after sibling[index - 1].
 *     - index >= siblings.length → after last sibling.
 *     - empty parent → into parent (treat the empty gap as "first child").
 */
function resolveMoveIntent(
  tree: TreeApi<NogginNode> | null,
  args: { dragIds: string[]; parentId: string | null; index: number },
  cursorType: 'line' | 'highlight',
): NogginMoveIntent | null {
  if (!tree) return null;
  const dragId = args.dragIds[0];
  if (!dragId) return null;
  const source = tree.get(dragId);
  if (!source) return null;
  const fromKey = source.data.key;
  const intentFor = (kind: 'before' | 'after' | 'into', anchor: NodeApi<NogginNode>): NogginMoveIntent => ({
    fromKey,
    kind,
    anchorKey: anchor.data.key,
    anchorId: baseRowId(anchor.data.id),
  });

  // Highlight cursor → drop into the parent row directly.
  if (cursorType === 'highlight') {
    if (!args.parentId) return null; // can't drop INTO the root
    const parent = tree.get(args.parentId);
    if (!parent) return null;
    return intentFor('into', parent);
  }

  // Line cursor: between two rows, or at the boundary of a sibling list.
  const parent = args.parentId ? tree.get(args.parentId) : null;
  const siblings: NodeApi<NogginNode>[] = parent
    ? (parent.children ?? [])
    : (tree.root.children ?? []);

  // Empty parent (or no roots) — treat as "first child of parent".
  if (siblings.length === 0) {
    if (!parent) return null;
    return intentFor('into', parent);
  }

  // Index === 0 with a parent: "first child of parent".
  if (args.index === 0 && parent) {
    return intentFor('into', parent);
  }
  // Index === 0 at the root: "before sibling[0]".
  if (args.index === 0) {
    return intentFor('before', siblings[0]!);
  }
  // Index past the last sibling: "after last sibling".
  if (args.index >= siblings.length) {
    return intentFor('after', siblings[siblings.length - 1]!);
  }
  // Between two siblings: anchor on the previous sibling, kind 'after'.
  return intentFor('after', siblings[args.index - 1]!);
}

function truncate(s: string, max = 36): string {
  const t = s || '(untitled)';
  return t.length <= max ? t : t.slice(0, max - 1) + '…';
}
