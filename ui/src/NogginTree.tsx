// react-arborist-backed tree, parameterized over host bindings.
//
// - Single-select. The host owns the selected path.
// - DnD: arborist's onMove fires with { dragIds, parentId, index } plus a
//   visual cursor type ('line' vs 'highlight'). We disambiguate in two
//   passes: first the visual cursor (set by the Node renderer when
//   willReceiveDrop is true), then index-based before/after when it's a
//   line drop. The host gets a clean {fromPath, kind, anchorPath} intent.
// - Custom node renderer: the item's state glyph (see StateGlyph), plus
//   title, collaborator chips, and the unified hover-reveal ItemRowActions
//   overlay (shared across Natural, Flow, Pulse, Orient, and Details).

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
  NogginWorkflowActions,
  NogginWorkflowRun,
  TreeContextMenuEntry,
  TreeContextMenuRenderProps,
  TreeGesture,
} from './types';
import { Icon } from './Icon';
import { cn } from './cn';
import { TreeRowContextMenu } from './internal/TreeContextMenuView';
import { TreeToolbar, rowLabelText, setHiddenStateMode, toHiddenStates, toMarkdownMode, toTreeRowLabel, toTreeView, viewSupportsStateFilter, type TreeRowLabel, type TreeView } from './internal/TreeToolbar';
import { NogginMarkdown } from './internal/NogginMarkdown';
import { NogginOrient } from './internal/NogginOrient';
import { NogginPulse } from './internal/NogginPulse';
import { activeStreamAnchorKeys } from './internal/orientView';
import { getNogginViewStates } from './internal/viewStateStore';
import {
  computeStateVisibilityCounts,
  filterTreeWithContext,
  hiddenBranchKeysOf,
  itemMatchesCollaborators,
  parseHiddenStates,
  peekedItemKeysOf,
  timelineChangeMatchesCollaborators,
  waitingGatedKeysOf,
  type HiddenStateEntry,
} from './internal/collaboratorFilter';
import type { NogginActions, NogginItemKey } from './actions';
import { ItemRowActions } from './internal/ItemRowActions';
import { buildItemCommands } from './internal/itemCommands';
import { findById, parentOfId, prerequisitesOf, rowIdNear } from './treeOps';
import { useSetting } from './settings';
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
import { ActivityEntryRow } from './internal/ActivityEntryRow';
import {
  collaboratorColor,
  collaboratorDisplayName,
  collaboratorOf,
  effectivePresenceOf,
  resolveRowAttention,
  type ItemActivity,
  type PlacedRowActivity,
} from './activity';
import { useCollaboratorPresence } from './collaboratorPresence';
import {
  buildTimeline,
  isDeletedTimelineNode,
  useTimeline,
  type TimelineChange,
} from './internal/timelineView';
import {
  formatUnresolvedDropMessage,
  isExternalAttachmentDrag,
  resolveAndNormalizeDrop,
  setInternalTreeDragActive,
} from './internal/attachments';
import type { Attachment, Noggin } from '@noggin/engine';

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
   * (non-group, non-deleted, not renaming). Hosts use this to attach
   * external drag payloads (e.g. VS Code's `application/vnd.code.symbols`)
   * without coupling `@noggin/ui` to a specific host. When supplied, rows
   * remain draggable for external drop targets even in views where tree
   * reordering is disabled (Timeline, Search).
   */
  onRowDragStart?: (node: NogginNode, event: DragEvent) => void;
  /** Optional host handler for opening an attachment clicked in Markdown view. */
  onOpenAttachment?: (attachment: Attachment) => void;
  /** Optional host helper resolving a dropped File to an OS path (sync or async). */
  resolveDroppedFile?: (file: File) => string | null | Promise<string | null>;
  /** Optional host helper normalizing a dropped file/URL attachment target before saving. */
  normalizeAttachmentTarget?: (rawTarget: string) => string | Promise<string>;
  /** Optional host callback when a dropped file's path could not be resolved. */
  onAttachmentDropError?: (message: string) => void;
  /** Optional skills available for this noggin (`item` and `both` skills surface in item context menus). */
  skills?: readonly NogginSkillOption[];
  /** Optional handler invoked when an item-scoped skill is picked from a row's context menu. */
  onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  /** Optional workflow runs scoped to this noggin, surfaced as `workflow:` collaborators. */
  workflowRuns?: readonly NogginWorkflowRun[];
  /** Optional host callbacks for workflow hover-card controls. */
  workflowActions?: NogginWorkflowActions;
}

export interface NogginTreeProps extends NogginTreeHandlers {
  /**
   * The verb-dispatch surface. Built via
   * {@link import('./actions').createNogginActions} from a `Noggin`
   * (or provided by the host for fancier control — e.g.
   * confirm-before-delete decoration). All structural mutations the
   * tree initiates go through this object: drag-drop, the
   * hover-reveal action buttons, the right-click menu, and every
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
  /** Host's empty-tree UI. Markdown still renders its read-only empty document. */
  emptyState?: ReactNode;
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
   * Items agents just changed, by key (see
   * {@link import('./activity').useAgentActivity}). Their rows, and links
   * to them, show a pulsing Copilot icon in the agent's color that fades
   * in, dims while `dimmed`, and fades out while `fading`.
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
  timeline: ReadonlyMap<string, TimelineChange> | null;
  /** Live collaborator attention cursors placed on each visible row id (Natural & Flow). */
  attentionByRowId: ReadonlyMap<string, readonly PlacedRowActivity[]>;
  /** Reveal an item in Natural view (supplied in non-Natural views: Flow, Pulse). */
  onRevealInNatural?: (id: string) => void;
  /** Row id currently highlighted as an external file/URL attachment drop target. */
  externalDropRowId: string | null;
  setExternalDropRowId: (id: string | null) => void;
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
  if (isFlowGroupRow(np.node.data)) return <FlowGroupRow np={np} ctx={ctx} />;
  return <Row np={np} ctx={ctx} />;
}
NodeRow.displayName = 'NogginTreeRow';

// Extra whitespace above each per-state Flow section after the first,
// replacing the old full-width border-top divider lines.
const FLOW_GROUP_TOP_GAP = 14;

export function NogginTree(props: NogginTreeProps) {
  const settingsLocation = props.fileId ?? props.actions.noggin.location ?? undefined;
  const [showSetting, setShowSetting] = useSetting('item.titlePrefix', settingsLocation);
  const show = toTreeRowLabel(showSetting);
  const [viewSetting, setView] = useSetting('tree.view', settingsLocation);
  const view = toTreeView(viewSetting);
  const [search, setSearch] = useState('');
  const [selectedCollaborators, setSelectedCollaborators] = useState<ReadonlySet<string>>(() => new Set());
  const [peekedState, setPeekedState] = useState<ItemState | null>(null);
  useEffect(() => {
    setSearch('');
    setSelectedCollaborators(new Set());
    setPeekedState(null);
  }, [props.fileId, props.actions.noggin]);
  useEffect(() => {
    const noggin = props.actions.noggin;
    const prune = () => {
      const archivedWorkflowIds = new Set<string>();
      const activeWorkflowIds = new Set<string>();
      for (const run of props.workflowRuns ?? []) {
        if (run.archived) archivedWorkflowIds.add(run.collaboratorId);
        else activeWorkflowIds.add(run.collaboratorId);
      }
      const present = new Set<string>();
      for (const c of noggin.collaborators ?? []) {
        if (!c.archived && !archivedWorkflowIds.has(c.id)) present.add(c.id);
      }
      for (const id of activeWorkflowIds) {
        const persisted = (noggin.collaborators ?? []).find((c) => c.id === id);
        if (!persisted?.archived) present.add(id);
      }
      setSelectedCollaborators((prev) => {
        if (prev.size === 0) return prev;
        let changed = false;
        const next = new Set<string>();
        for (const id of prev) {
          if (present.has(id)) next.add(id);
          else changed = true;
        }
        return changed ? next : prev;
      });
    };
    prune();
    const sub = noggin.onDidChange(prune);
    return () => sub.dispose();
  }, [props.actions.noggin, props.workflowRuns]);
  const toggleCollaborator = useCallback((id: string) => {
    setSelectedCollaborators((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const archiveSelectedCollaborator = useCallback((id: string) => {
    setSelectedCollaborators((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);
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
  const revealIdRef = useRef<string | null>(null);
  const [markdownModeSetting, setMarkdownMode] = useSetting('markdown.mode', settingsLocation);
  const markdownMode = toMarkdownMode(markdownModeSetting);
  const [markdownIncludeNotes, setMarkdownIncludeNotes] = useSetting('markdown.includeNotes', settingsLocation);
  const recent = useTimeline(props.actions.noggin, props.fileId);
  // Marking done an item with open subitems or open prerequisites opens
  // the close dialog; archiving/unarchiving with matching descendants
  // opens the archive subtree dialog. Hoisted above the view switch so
  // Natural, Flow, Pulse, and Orient all share the exact same gates.
  const gate = useMarkDoneGate(props.actions);
  const archiveGate = useArchiveGate(gate.actions);
  const gatedActions = archiveGate.actions;
  const revealInView = useCallback((id: string, target: 'natural' | 'flow') => {
    revealIdRef.current = id;
    props.onSelect(id);
    setView(target);
  }, [props.onSelect, setView]);
  const revealInNatural = useCallback((id: string) => {
    revealInView(id, 'natural');
  }, [revealInView]);
  const rootElRef = useRef<HTMLDivElement | null>(null);
  const rootFlightLayerRef = useRef<HTMLDivElement | null>(null);
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  const setRootNode = useCallback((el: HTMLDivElement | null) => {
    rootElRef.current = el;
    setRootEl(el);
  }, []);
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

  const renderChrome = (body: ReactNode) => (
    <TreeToolbar
      noggin={props.actions.noggin}
      activity={props.activity}
      workflowRuns={props.workflowRuns}
      workflowActions={props.workflowActions}
      selectedCollaborators={selectedCollaborators}
      onToggleCollaborator={toggleCollaborator}
      onArchiveCollaborator={archiveSelectedCollaborator}
      onSelectItem={props.onSelect}
      view={view}
      onViewChange={setView}
      titlePrefix={show}
      onTitlePrefixChange={setShowSetting}
      hiddenStates={hiddenStates}
      onHiddenStatesChange={setHiddenStates}
      stateCounts={stateCounts}
      onPeekStateChange={setPeekedState}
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
    >
      {body}
    </TreeToolbar>
  );
  // Keep `.noggin-tree-root` and `<TreeToolbar>` mounted in one stable tree
  // position across ALL view switches (Orient, Natural, Flow, Pulse, Markdown)
  // so floating palettes, hover state, ResizeObservers, and keyboard focus
  // never tear down or flicker when switching views.
  const viewStateKey = settingsLocation ?? props.fileId ?? props.actions.noggin.location ?? '';
  const isEmptyState = props.nodes.length === 0 && Boolean(props.emptyState);
  const isInteractiveView = view !== 'markdown' && view !== 'orient' && view !== 'timeline' && !isEmptyState;
  const body = view === 'markdown' ? (
    <NogginMarkdown
      key={props.fileId}
      noggin={props.actions.noggin}
      fileKey={viewStateKey}
      location={settingsLocation}
      show={show}
      mode={markdownMode}
      onModeChange={setMarkdownMode}
      includeNotes={markdownIncludeNotes}
      onIncludeNotesChange={setMarkdownIncludeNotes}
      hiddenStates={effectiveHiddenStates}
      selectedCollaborators={selectedCollaborators}
      search={search}
      onOpenAttachment={props.onOpenAttachment}
      style={{ width: props.listWidth, height: props.listHeight }}
    />
  ) : isEmptyState ? (
    <div className="noggin-tree-body">{props.emptyState}</div>
  ) : view === 'orient' ? (
    <NogginOrient
      key={props.fileId}
      noggin={props.actions.noggin}
      fileKey={viewStateKey}
      actions={gatedActions}
      nodes={props.nodes}
      show={show}
      selectedId={props.selectedId}
      hiddenStates={viewHiddenStates}
      selectedCollaborators={selectedCollaborators}
      search={search}
      activity={props.activity}
      onSelect={props.onSelect}
      onOpenDetails={props.onOpenDetails}
      onRevealInView={revealInView}
      onOpenPulse={() => setView('timeline')}
      skills={props.skills}
      onRunSkill={props.onRunSkill}
      workflowRuns={props.workflowRuns}
      workflowActions={props.workflowActions}
      renderContextMenu={props.renderContextMenu}
      style={{ width: props.listWidth, height: props.listHeight }}
    />
  ) : view === 'timeline' ? (
    <NogginPulse
      key={props.fileId}
      noggin={props.actions.noggin}
      fileKey={viewStateKey}
      actions={gatedActions}
      nodes={props.nodes}
      recent={recent}
      show={show}
      selectedId={props.selectedId}
      selectedCollaborators={selectedCollaborators}
      search={search}
      onSelect={props.onSelect}
      onOpenDetails={props.onOpenDetails}
      onRevealInNatural={revealInNatural}
      skills={props.skills}
      onRunSkill={props.onRunSkill}
      workflowRuns={props.workflowRuns}
      workflowActions={props.workflowActions}
      renderContextMenu={props.renderContextMenu}
      style={{ width: props.listWidth, height: props.listHeight }}
    />
  ) : (
    <InteractiveTree
      {...props}
      viewStateKey={viewStateKey}
      wrap={wrap}
      actions={gatedActions}
      view={view}
      show={show}
      search={search}
      hiddenStates={viewHiddenStates}
      peekedKeys={viewPeekedKeys}
      selectedCollaborators={selectedCollaborators}
      autoFold={autoFold}
      foldNowRef={foldNowRef}
      expandAllRef={expandAllRef}
      collapseAllRef={collapseAllRef}
      revealIdRef={revealIdRef}
      onRevealInNatural={view !== 'natural' ? revealInNatural : undefined}
      recent={recent}
      treeRootRef={rootElRef}
      rootFlightLayerRef={rootFlightLayerRef}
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
          wrap && view !== 'markdown' && 'noggin-tree--wrap',
          view === 'markdown' && 'noggin-tree--markdown',
          view === 'orient' && 'noggin-tree--orient',
          view === 'timeline' && !isEmptyState && 'noggin-tree--timeline',
          isInteractiveView && stateColoredTitles && 'noggin-tree--state-titles',
          props.classNames?.root,
        )}
      >
        {renderChrome(body)}
        {isInteractiveView && (
          <div
            ref={rootFlightLayerRef}
            className="noggin-attention-flight-layer noggin-attention-flight-layer--root"
            aria-hidden="true"
          />
        )}
      </div>
    </>
  );
}

function InteractiveTree(props: NogginTreeProps & {
  viewStateKey: string;
  view: Exclude<TreeView, 'markdown' | 'orient'>;
  show: TreeRowLabel;
  search: string;
  hiddenStates: readonly HiddenStateEntry[];
  peekedKeys: ReadonlySet<string> | null;
  selectedCollaborators: ReadonlySet<string>;
  autoFold: boolean;
  foldNowRef: MutableRefObject<(() => void) | null>;
  expandAllRef: MutableRefObject<(() => void) | null>;
  collapseAllRef: MutableRefObject<(() => void) | null>;
  revealIdRef: MutableRefObject<string | null>;
  onRevealInNatural?: (id: string) => void;
  recent: ReadonlyMap<string, TimelineChange>;
  treeRootRef: MutableRefObject<HTMLDivElement | null>;
  rootFlightLayerRef: MutableRefObject<HTMLDivElement | null>;
}) {
  const {
    nodes, fileId, viewStateKey, selectedId, rowHeight = 22, indent = 14, listWidth, listHeight,
    wrap: requestedWrap = false, view, show, search, hiddenStates, peekedKeys, selectedCollaborators, autoFold, foldNowRef, expandAllRef, collapseAllRef, revealIdRef, onRevealInNatural, recent,
    treeRootRef, rootFlightLayerRef,
  } = props;
  const treeRef = useRef<TreeApi<NogginNode> | null>(null);
  const searchTerm = search.trim().toLowerCase();
  const hasCollaboratorFilter = selectedCollaborators.size > 0;
  const wrap = requestedWrap;
  const timeline = view === 'timeline' ? recent : null;
  const [ignoreReducedMotion] = useSetting('ui.ignoreReducedMotion');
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
          hasCollaboratorFilter
            ? (itemKey) => itemMatchesCollaborators(props.actions.noggin, itemKey, selectedCollaborators)
            : undefined,
        )
      : null),
    [view, nodes, hiddenStates, hasCollaboratorFilter, props.actions.noggin, selectedCollaborators],
  );
  const flowIds = useMemo(() => (flowNodes ? flowRowIds(flowNodes) : null), [flowNodes]);
  const flowPlaces = useMemo(() => (view === 'flow' ? flowPlacesOf(nodes) : null), [view, nodes]);
  const naturalFiltered = useMemo(
    () => (!timeline && !flowNodes && (hiddenStates.length > 0 || hasCollaboratorFilter)
      ? filterTreeWithContext(
          nodes,
          (node) => !parsedHidden.hiddenItems.has(stateOf(node))
            && !(waitingGatedKeys?.has(node.linkTo ?? node.key))
            && itemMatchesCollaborators(props.actions.noggin, node.linkTo ?? node.key, selectedCollaborators),
          parsedHidden.hiddenBranches.size > 0
            ? {
                pruneSubtree: (node) => parsedHidden.hiddenBranches.has(stateOf(node))
                  || hiddenBranchKeys.has(node.linkTo ?? node.key),
              }
            : undefined,
        )
      : null),
    [timeline, flowNodes, nodes, hiddenStates.length, parsedHidden, hiddenBranchKeys, waitingGatedKeys, hasCollaboratorFilter, selectedCollaborators, props.actions.noggin],
  );
  const filterContextKeys = naturalFiltered && naturalFiltered.contextKeys.size > 0
    ? naturalFiltered.contextKeys
    : null;
  const shownNodes = useMemo<NogginNode[]>(
    () => timeline
      ? buildTimeline(nodes, timeline).filter((node) => {
          const change = timeline.get(node.id);
          const itemKey = node.linkTo ?? node.key;
          return (
            (isDeletedTimelineNode(node)
              || (!parsedHidden.hiddenItems.has(stateOf(node)) && !hiddenBranchKeys.has(itemKey)))
            && (!change || timelineChangeMatchesCollaborators(change, selectedCollaborators))
            && matchesSearch(node, searchTerm)
          );
        })
      : flowNodes ?? naturalFiltered?.nodes ?? nodes,
    [flowNodes, naturalFiltered, nodes, parsedHidden, hiddenBranchKeys, selectedCollaborators, timeline, searchTerm],
  );
  const hasSearchResults = !searchTerm || hasSearchMatch(shownNodes, searchTerm);
  const hasFilteredOutAll = !timeline && view !== 'flow' && nodes.length > 0 && shownNodes.length === 0 && (hasCollaboratorFilter || hiddenStates.length > 0);
  const showEmptyMessage = !hasSearchResults || hasFilteredOutAll || (timeline !== null && shownNodes.length === 0);
  // The arborist row id that shows canonical row id `id`.
  const rowIdFor = (id: string): string | null => (flowIds
    ? flowIds.get(id) ?? null
    : timeline
      ? shownNodes.find((n) => n.key === id)?.id ?? null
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
  const timelineContextRef = useRef({ shownNodes, rowHeight, recent });
  timelineContextRef.current = { shownNodes, rowHeight, recent };

  const supportsAutoFold = view === 'natural' || view === 'flow';

  const persistFoldMeta = useCallback(() => {
    if (!supportsAutoFold) return;
    const cached = getNogginViewStates(props.actions.noggin, viewStateKey)[view];
    cached.overrides = new Map(overridesRef.current);
    cached.foldableIds = new Set(foldableIdsRef.current);
    cached.autoFoldAtSave = autoFoldRef.current;
  }, [props.actions.noggin, viewStateKey, view, supportsAutoFold]);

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
    if (view === 'natural') {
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
    }
    return {
      openState: undefined as Record<string, boolean> | undefined,
      foldableIds: new Set<string>(),
      overrides: new Map<string, FoldOverride>(),
      restored: false,
      autoFoldAtSave: null as boolean | null,
    };
    // Recomputed only when the ArboristTree instance remounts (noggin, fileId, or view changes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mountKey, props.actions.noggin]);

  const firstFlowGroupId = view === 'flow' ? shownNodes[0]?.id ?? null : null;
  const [toggleTick, setToggleTick] = useState(0);
  const [contentHeight, setContentHeight] = useState<number>(() => {
    const perRow = view === 'timeline' ? rowHeight + 18 : rowHeight;
    const collapsed = initialFold.openState
      ? new Set(Object.entries(initialFold.openState).filter(([, open]) => !open).map(([id]) => id))
      : undefined;
    const flowGaps = view === 'flow' ? Math.max(0, shownNodes.length - 1) * FLOW_GROUP_TOP_GAP : 0;
    return countInitialVisibleNodes(shownNodes, collapsed) * perRow + flowGaps;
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
    if (!supportsAutoFold || searchTerm) return;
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
    if (view === 'timeline' || searchTerm) return;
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
    if (supportsAutoFold && autoFold) {
      for (const id of parentIds) {
        recordUserToggle(overridesRef.current, id, true, foldableIdsRef.current);
      }
      persistFoldMeta();
    }
    setToggleTick((t) => t + 1);
  };

  collapseAllRef.current = () => {
    if (view === 'timeline' || searchTerm) return;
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
    if (supportsAutoFold && autoFold) {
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
      if (view === 'natural' || view === 'flow') {
        cached.openState = { ...tree.openState };
        if (view === 'natural') {
          cached.overrides = new Map(overridesRef.current);
          cached.foldableIds = new Set(foldableIdsRef.current);
          cached.autoFoldAtSave = autoFoldRef.current;
        }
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
      const top = listEl.scrollTop;
      cached.scrollTop = top;
      if (view === 'timeline') {
        if (top <= 0) {
          cached.timelineAnchor = null;
        } else {
          const { shownNodes: curNodes, rowHeight: curRowH, recent: curRecent } = timelineContextRef.current;
          const rowH = (id: string) =>
            heightsRef.current.get(id)
            ?? (curRecent.get(id)?.entry.kind === 'note' ? curRowH + 26 : curRowH + 6);
          let acc = 0;
          let found: { id: string; offset: number } | null = null;
          for (const node of curNodes) {
            const h = rowH(node.id);
            if (top < acc + h) {
              found = { id: node.id, offset: top - acc };
              break;
            }
            acc += h;
          }
          cached.timelineAnchor = found;
        }
      }
    };
    listEl?.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      unsubscribe();
      listEl?.removeEventListener('scroll', onScroll);
    };
  }, [mountKey, props.actions.noggin, view, viewStateKey]);

  useLayoutEffect(() => {
    if (!supportsAutoFold) {
      overridesRef.current.clear();
      foldableIdsRef.current = new Set();
      prevAutoFoldRef.current = autoFold;
      prevMountKeyRef.current = mountKey;
      return;
    }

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
  }, [view, supportsAutoFold, mountKey, initialFold, autoFold, searchTerm, shownNodes, selectedId, applyFoldResult, persistFoldMeta]);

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

  useLayoutEffect(() => {
    if (view === 'flow') treeRef.current?.redrawList(0);
    syncContentHeight();
  }, [syncContentHeight, shownNodes, searchTerm, view, rowHeight, wrap, toggleTick, fileId, firstFlowGroupId]);

  const rowHeightArg = useMemo<number | ((node: NodeApi<NogginNode>) => number)>(() => {
    if (view === 'timeline') {
      return (node) => heightsRef.current.get(node.data.id)
        ?? (recent.get(node.data.id)?.entry.kind === 'note' ? rowHeight + 26 : rowHeight + 6);
    }
    if (view === 'flow') {
      return (node) => {
        if (isFlowGroupRow(node.data)) {
          return node.data.id === firstFlowGroupId ? rowHeight : rowHeight + FLOW_GROUP_TOP_GAP;
        }
        return wrap ? (heightsRef.current.get(node.data.id) ?? rowHeight) : rowHeight;
      };
    }
    if (!wrap) return rowHeight;
    return (node) => heightsRef.current.get(node.data.id) ?? rowHeight;
  }, [wrap, rowHeight, view, recent, firstFlowGroupId]);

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
    const id = timeline ? node.key : baseRowId(node.id);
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

  // Build canonical entries for a given row. Used by both paths:
  // - Radix path: Row calls this via its TreeRowContextMenu's buildEntries
  //   prop, so it only runs when the user actually opens the menu.
  // - Host-override path: computed from menuState here and handed to
  //   props.renderContextMenu.
  const buildEntriesFor = (node: NogginNode, onAfterClick: () => void): readonly TreeContextMenuEntry[] => {
    const rowId = timeline ? node.key : baseRowId(node.id);
    const isDeleted = isDeletedTimelineNode(node);
    return buildItemCommands({
      actions: isDeleted ? orchestrated : actionsFor(node),
      key: node.key,
      title: node.title,
      isDeleted,
      onOpenDetails: !isDeleted && props.onOpenDetails
        ? () => props.onOpenDetails?.(rowId)
        : undefined,
      onRevealInNatural: !isDeleted && onRevealInNatural
        ? () => onRevealInNatural(rowId)
        : undefined,
      onRequestRename: props.onRequestRename
        ? (key) => {
            const targetId = rowIdNear(props.actions.noggin, key, rowId);
            if (targetId) props.onRequestRename?.(targetId);
          }
        : undefined,
      onCopyAsLink: props.actions.copiedReference.set,
      linkSourceKey: props.actions.copiedReference.get(),
      allowStructuralMoves: view !== 'timeline',
      itemSkills: props.skills,
      onRunSkill: props.onRunSkill,
      onBeforeMenuClick: () => { actingRowIdRef.current = rowId; },
      onAfterMenuClick: onAfterClick,
    }).menuEntries;
  };

  const hostMenuEntries = useMemo<readonly TreeContextMenuEntry[] | null>(() => {
    if (!menuState) return null;
    return buildEntriesFor(menuState.node, closeMenu);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuState, nodes, orchestrated, props.onRequestRename, props.skills, props.onRunSkill]);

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
    if (!selectedId) return;
    // A row id can show in several flow groups or Pulse events; any of them counts.
    const focusedId = tree.focusedNode
      ? (timeline ? tree.focusedNode.data.key : baseRowId(tree.focusedNode.data.id))
      : null;
    if (focusedId === selectedId) return; // already there
    const rowId = rowIdFor(selectedId);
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
    const shouldReveal = revealIdRef.current === selectedId;
    if (shouldReveal) revealIdRef.current = null;
    try {
      if (shouldReveal) {
        tree.openParents(rowId);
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
  }, [mountKey, selectedId, nodes, flowIds, shownNodes, view]);

  const scrollAnchor = useRef<{ id: string; offset: number } | null>(null);
  useLayoutEffect(() => {
    const tree = treeRef.current;
    if (view !== 'timeline' || !tree) {
      scrollAnchor.current = null;
      return;
    }
    const cached = getNogginViewStates(props.actions.noggin, viewStateKey).timeline;
    const rowH = (id: string) =>
      heightsRef.current.get(id)
      ?? (recent.get(id)?.entry.kind === 'note' ? rowHeight + 26 : rowHeight + 6);
    const anchor = scrollAnchor.current ?? cached.timelineAnchor;
    if (anchor) {
      const index = shownNodes.findIndex((node) => node.id === anchor.id);
      if (index >= 0) {
        let top = 0;
        for (let i = 0; i < index; i++) top += rowH(shownNodes[i]!.id);
        tree.list.current?.scrollTo(top + anchor.offset);
      }
    }
    return () => {
      const top = tree.listEl.current?.scrollTop ?? cached.scrollTop;
      if (top <= 0) {
        scrollAnchor.current = null;
        return;
      }
      let acc = 0;
      for (const node of shownNodes) {
        const h = rowH(node.id);
        if (top < acc + h) {
          scrollAnchor.current = { id: node.id, offset: top - acc };
          cached.timelineAnchor = scrollAnchor.current;
          return;
        }
        acc += h;
      }
      scrollAnchor.current = null;
    };
  }, [view, shownNodes, rowHeight, recent, props.actions.noggin, viewStateKey]);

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
    if (view === 'timeline' && ['moveUp', 'moveDown', 'moveToFirst', 'moveToLast', 'demote', 'promote'].includes(gesture)) return;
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
  // visible row (or its nearest visible collapsed ancestor). Disabled in
  // Pulse (`timeline`), which shows historical per-event authors instead.
  const attention = useMemo(() => {
    if (view === 'timeline') {
      return {
        byRowId: new Map<string, readonly PlacedRowActivity[]>(),
        byCollaborator: new Map<string, PlacedRowActivity>(),
        visibleIndexById: new Map<string, number>(),
      };
    }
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
    if (prevFlightMountRef.current !== mountKey || view === 'timeline') {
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

    const reducedMotion = !ignoreReducedMotion
      && typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const canAnimateBody = !reducedMotion && typeof bodyLayer.animate === 'function' && bodyLayerRect.height > 0;
    const canAnimateRoot = !reducedMotion && Boolean(rootLayer) && typeof rootLayer!.animate === 'function' && rootLayerRect.height > 0;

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
  }, [attention, mountKey, view, cancelAllFlights, ignoreReducedMotion]);

  // ── Item entry, exit, sibling FLIP, and title-roll animations ──────
  // Driven by `actions.noggin.onDidChange` so initial loads, view switches,
  // filter/search toggles, scrolling, and expand/collapse never fire them.
  const pendingMutationsRef = useRef<{
    added: Map<string, number>;
    removed: Map<string, number>;
    renamed: Map<string, number>;
  }>({
    added: new Map(),
    removed: new Map(),
    renamed: new Map(),
  });
  const prevRowSnapshotsRef = useRef<Map<string, {
    rowId: string;
    itemKey: string;
    top: number;
    height: number;
    scrollTop: number;
    indentLeft: number;
    labelText: string;
    title: string;
    titleRect: {
      left: number;
      top: number;
      width: number;
      height: number;
      color: string;
      font: string;
      lineHeight: string;
    } | null;
  }>>(new Map());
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
    });
    return () => sub.dispose();
  }, [props.actions.noggin]);

  useLayoutEffect(() => {
    if (prevRowAnimMountRef.current !== mountKey || view === 'timeline') {
      prevRowAnimMountRef.current = mountKey;
      hasInitializedRowAnimRef.current = false;
      clearItemGhosts();
      prevRowSnapshotsRef.current.clear();
      pendingMutationsRef.current.added.clear();
      pendingMutationsRef.current.removed.clear();
      pendingMutationsRef.current.renamed.clear();
      return;
    }

    const treeBody = containerRef.current;
    const bodyLayer = flightLayerRef.current;
    if (!treeBody || !bodyLayer) return;

    const bodyLayerRect = bodyLayer.getBoundingClientRect();
    const currentScrollTop = treeRef.current?.listEl.current?.scrollTop ?? 0;

    const reducedMotion = !ignoreReducedMotion
      && typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const canAnimate = hasInitializedRowAnimRef.current
      && !reducedMotion
      && typeof bodyLayer.animate === 'function'
      && bodyLayerRect.height > 0;

    interface MountedRowInfo {
      rowId: string;
      itemKey: string;
      rowEl: HTMLElement;
      treeItemEl: HTMLElement;
      top: number;
      height: number;
      indentLeft: number;
      labelText: string;
      title: string;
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

    const mounted = new Map<string, MountedRowInfo>();
    treeBody.querySelectorAll<HTMLElement>('.noggin-row[data-row-id]').forEach((rowEl) => {
      const rowId = rowEl.getAttribute('data-row-id');
      const itemKey = rowEl.getAttribute('data-item-key');
      if (!rowId || !itemKey) return;
      const treeItemEl = rowEl.closest<HTMLElement>('[role="treeitem"]') ?? rowEl;
      const rowR = rowEl.getBoundingClientRect();
      const titleEl = rowEl.querySelector<HTMLElement>(':scope > .title');
      const labelEl = rowEl.querySelector<HTMLElement>(':scope > .row-label');
      let titleRect: MountedRowInfo['titleRect'] = null;
      if (titleEl) {
        const tr = titleEl.getBoundingClientRect();
        const cs = typeof window !== 'undefined' ? window.getComputedStyle(titleEl) : null;
        titleRect = {
          left: tr.left - bodyLayerRect.left,
          top: tr.top - bodyLayerRect.top,
          width: tr.width,
          height: tr.height,
          color: cs?.color ?? '',
          font: cs?.font ?? '',
          lineHeight: cs?.lineHeight ?? '',
        };
      }
      const indentLeft = parseFloat(rowEl.style.paddingLeft || '0') || 0;
      mounted.set(rowId, {
        rowId,
        itemKey,
        rowEl,
        treeItemEl,
        top: rowR.top - bodyLayerRect.top,
        height: rowR.height,
        indentLeft,
        labelText: labelEl?.textContent ?? '',
        title: titleEl?.textContent ?? '',
        titleEl,
        titleRect,
      });
    });

    const pending = pendingMutationsRef.current;
    const prevSnaps = prevRowSnapshotsRef.current;

    const entered: MountedRowInfo[] = [];
    const exited: Array<{
      rowId: string;
      itemKey: string;
      top: number;
      height: number;
      scrollTop: number;
      indentLeft: number;
      labelText: string;
      title: string;
    }> = [];
    const renamed: Array<{ cur: MountedRowInfo; prevTitle: string }> = [];

    for (const info of mounted.values()) {
      const prev = prevSnaps.get(info.rowId);
      if (!prev && pending.added.has(info.itemKey)) {
        entered.push(info);
        pending.added.delete(info.itemKey);
        pending.renamed.delete(info.itemKey);
      } else if (prev && pending.renamed.has(info.itemKey) && info.titleEl && prev.title !== info.title) {
        renamed.push({ cur: info, prevTitle: prev.title });
        pending.renamed.delete(info.itemKey);
      }
    }

    for (const prev of prevSnaps.values()) {
      if (!mounted.has(prev.rowId) && pending.removed.has(prev.itemKey)) {
        exited.push(prev);
        pending.removed.delete(prev.itemKey);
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

      // 1. Sibling FLIP: smoothly open space on entry or close gap on exit.
      if (entered.length > 0 || exited.length > 0) {
        for (const cur of mounted.values()) {
          if (enteredIds.has(cur.rowId)) continue;
          const prev = prevSnaps.get(cur.rowId);
          if (!prev) continue;
          const expectedPrevTop = prev.top - (currentScrollTop - prev.scrollTop);
          const deltaY = expectedPrevTop - cur.top;
          if (Math.abs(deltaY) >= 2 && Math.abs(deltaY) <= bodyLayerRect.height) {
            cur.treeItemEl.animate([
              { transform: `translate3d(0, ${deltaY}px, 0)` },
              { transform: 'translate3d(0, 0, 0)' },
            ], {
              duration: 420,
              easing: 'cubic-bezier(0.25, 0.1, 0.2, 1)',
            });
          }
        }
      }

      // 2. Entering rows: glide in from slightly left + fading highlight wash.
      for (const cur of entered) {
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
      for (const prev of exited) {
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

      // 4. Title changes (Option A): vertical slot-roll + fading highlight wash.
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

    const nextSnaps = new Map<string, {
      rowId: string;
      itemKey: string;
      top: number;
      height: number;
      scrollTop: number;
      indentLeft: number;
      labelText: string;
      title: string;
      titleRect: MountedRowInfo['titleRect'];
    }>();
    for (const cur of mounted.values()) {
      nextSnaps.set(cur.rowId, {
        rowId: cur.rowId,
        itemKey: cur.itemKey,
        top: cur.top,
        height: cur.height,
        scrollTop: currentScrollTop,
        indentLeft: cur.indentLeft,
        labelText: cur.labelText,
        title: cur.title,
        titleRect: cur.titleRect,
      });
    }
    prevRowSnapshotsRef.current = nextSnaps;
    hasInitializedRowAnimRef.current = true;
  }, [shownNodes, mountKey, view, toggleTick, clearItemGhosts, ignoreReducedMotion]);

  const streamAnchorKeys = useMemo(() => activeStreamAnchorKeys(nodes), [nodes]);

  const rowContextValue = useMemo<RowContextValue>(() => ({
    props,
    actions: orchestrated,
    treeRef,
    usingHostMenu,
    openHostMenu,
    onRowMenuOpen,
    buildEntries: buildEntriesFor,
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
    timeline,
    attentionByRowId: attention.byRowId,
    onRevealInNatural,
    externalDropRowId,
    setExternalDropRowId,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [props, orchestrated, usingHostMenu, wrap, requestRedraw, altDrag, show, labelWidthByDepth, indent, flowIds, firstFlowGroupId, filterContextKeys, peekedKeys, streamAnchorKeys, timeline, attention.byRowId, onRevealInNatural, externalDropRowId]);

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
      setInternalTreeDragActive(false);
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
      // Deleted timeline tombstones can't take normal tree gestures.
      if (isDeletedTimelineNode(focusedNode)) return;
      // 'rename' is a UI signal — host opens the inline-rename input
      // (or ignores it). Don't route through actions.
      if (gesture === 'rename') {
        props.onRequestRename?.(timeline ? focusedNode.key : baseRowId(focusedNode.id));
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
        {!hasSearchResults ? (
          <div className="noggin-timeline-empty" role="status">No items match this search.</div>
        ) : hasFilteredOutAll ? (
          <div className="noggin-timeline-empty" role="status">No items match these filters.</div>
        ) : timeline && shownNodes.length === 0 && (
          <div className="noggin-timeline-empty">No recent changes{recent.size ? ' matching these filters' : ''}.</div>
        )}
        <RowContext.Provider value={rowContextValue}>
          <ArboristTree<NogginNode>
            // Remount on noggin or view switch so each starts from its own
            // open state (flow opens with Done collapsed; natural applies auto-fold).
            key={mountKey}
            ref={treeRef}
            data={shownNodes}
            searchTerm={searchTerm}
            searchMatch={(node, term) => matchesSearch(node.data, term)}
            width={treeW}
            height={treeH}
            rowHeight={rowHeightArg}
            indent={indent}
            openByDefault
            initialOpenState={initialFold.openState}
            onToggle={(id) => {
              if (!suppressToggleRef.current && supportsAutoFold && autoFold && !searchTerm) {
                const tree = treeRef.current;
                if (tree) {
                  recordUserToggle(overridesRef.current, id, tree.isOpen(id), foldableIdsRef.current);
                  persistFoldMeta();
                }
              }
              setToggleTick((t) => t + 1);
            }}
            // Group headers aren't items, so they can't be dragged.
            disableDrag={timeline || searchTerm ? true : view === 'flow' ? isFlowGroupRow : false}
            disableDrop={timeline || searchTerm ? true : view === 'flow' ? ({ parentNode, dragNodes }) => !flowDropAllowed(parentNode, dragNodes[0]) : false}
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
              // already matches, flow group headers, and deleted tombstones.
              if (node && !isFlowGroupRow(node.data) && !isDeletedTimelineNode(node.data)) {
                const id = timeline ? node.data.key : baseRowId(node.data.id);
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
                if (drag && choice) void changeState(orchestrated, drag.data.key, choice);
                return;
              }
              const intent = resolveMoveIntent(treeRef.current, args, lastCursorType.current);
              if (!intent) return;
              actingRowIdRef.current = intent.anchorId ?? intent.anchorKey;
              const placement = { kind: intent.kind, anchor: intent.anchorKey };
              if (linking) void orchestrated.link(intent.fromKey, placement);
              else void orchestrated.move(intent.fromKey, placement);
            }}
            onSelect={(selected) => {
              // Redundant with onFocus when selectionFollowsFocus is on,
              // but click-only-no-focus paths (e.g. drag selection) still
              // come through here. Mirror to host.
              if (selected.length !== 1) return;
              const node = selected[0]!;
              if (!isFlowGroupRow(node.data) && !isDeletedTimelineNode(node.data)) {
                const id = timeline ? node.data.key : baseRowId(node.data.id);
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
    buildEntries,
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
  const rowId = ctx.timeline ? d.key : baseRowId(d.id);
  const isLink = typeof d.linkTo === 'string';
  const isDone = d.status === 'done';
  // A row can show in several flow groups or unrolled Pulse events; only
  // arborist's selected row is highlighted.
  const isSelected = rowId === p.selectedId && ((!fr && !ctx.timeline) || node.isSelected);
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
  const recentChange = ctx.timeline?.get(d.id);
  const rowCursors = !recentChange ? ctx.attentionByRowId.get(d.id) : undefined;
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
  // that puts a group's items one level in from its header. Timeline
  // rows are flat, so they drop it and take their padding from CSS.
  const rowStyle: CSSProperties & { '--noggin-row-agent-fg'?: string } = {
    ...style,
    ...(recentChange ? { paddingLeft: undefined } : undefined),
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
  const measureRef = useRef<HTMLDivElement | null>(null);
  const measureHeight = wrap || Boolean(ctx.timeline);
  useLayoutEffect(() => {
    if (!measureHeight || typeof ResizeObserver === 'undefined') return;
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
      // borderBoxSize is the modern, layout-inclusive read; contentRect
      // is the fallback.
      const bb = entry.borderBoxSize?.[0];
      report(bb ? bb.blockSize : entry.contentRect.height);
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [measureHeight, wrap, d.id, heightsRef, requestRedraw]);

  const isDeleted = isDeletedTimelineNode(d);
  const canDragExternally = Boolean(p.onRowDragStart && !isDeleted && !isRenaming);
  const arboristCanDrag = node.isDraggable;
  const externalOnlyDrag = canDragExternally && !arboristCanDrag;

  // Compose react-dnd's dragHandle with our measurement ref. When
  // react-arborist disables drag (Timeline/Search), detach dragHandle so
  // it doesn't force draggable="false" and block external drag-out.
  const rowRef = useCallback((el: HTMLDivElement | null) => {
    dragHandle?.(arboristCanDrag ? el : null);
    measureRef.current = el;
  }, [dragHandle, arboristCanDrag]);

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

  const livePresence = useCollaboratorPresence();
  const timelineLive = recentChange?.agent ? p.activity?.get(recentChange.agent.by) : undefined;
  const timelinePresence = recentChange?.agent
    ? (timelineLive
        ? timelineLive.phase
        : effectivePresenceOf(recentChange.timestamp, livePresence.get(recentChange.agent.by)))
    : undefined;

  const [openCollabCards, setOpenCollabCards] = useState<ReadonlySet<string>>(() => new Set());
  const handleCollabCardOpenChange = useCallback((by: string, open: boolean) => {
    setOpenCollabCards((prev) => {
      if (open ? prev.has(by) : !prev.has(by)) return prev;
      const next = new Set(prev);
      if (open) next.add(by);
      else next.delete(by);
      return next;
    });
  }, []);
  const hasOpenCollabCard = recentChange
    ? Boolean(recentChange.agent && openCollabCards.has(recentChange.agent.by))
    : Boolean(rowCursors?.some((c) => openCollabCards.has(c.by)));

  const timelineAgentInfo = recentChange?.agent && timelinePresence ? (() => {
    const agent = recentChange.agent;
    const chipName = agent.name
      || collaboratorOf(actions.noggin, agent.by)?.name
      || collaboratorDisplayName(agent.by);
    const workflowRun = p.workflowRuns?.find((r) => r.collaboratorId === agent.by);
    return { agent, chipName, workflowRun, presence: timelinePresence };
  })() : null;

  const hasRowCollabs = Boolean(!isDeleted && !isRenaming && (timelineAgentInfo || (rowCursors && rowCursors.length > 0)));
  const [dockCollabs, setDockCollabs] = useState(false);

  const updateCollabDock = useCallback((rowEl: HTMLElement | null) => {
    if (!rowEl || !hasRowCollabs) {
      setDockCollabs(false);
      return;
    }
    const chipEl = rowEl.querySelector<HTMLElement>('.noggin-row-activity-group, .noggin-timeline-agent');
    const actionsEl = rowEl.querySelector<HTMLElement>('.noggin-item-actions');
    if (!chipEl || !actionsEl) {
      setDockCollabs(false);
      return;
    }
    const chipRect = chipEl.getBoundingClientRect();
    const actionsRect = actionsEl.getBoundingClientRect();
    if (chipRect.width <= 0 || actionsRect.width <= 0) return;
    const collides = chipRect.right + 6 > actionsRect.left;
    setDockCollabs((prev) => (prev === collides ? prev : collides));
  }, [hasRowCollabs]);

  useEffect(() => {
    if (!hasRowCollabs && dockCollabs) setDockCollabs(false);
  }, [hasRowCollabs, dockCollabs]);

  useLayoutEffect(() => {
    if (isSelected && hasRowCollabs) updateCollabDock(measureRef.current);
  }, [isSelected, hasRowCollabs, updateCollabDock]);

  const isExternalDropTarget = ctx.externalDropRowId === d.id && !isDeleted && !actions.readOnly;
  const rowInner = (
    <div
      ref={rowRef}
      draggable={externalOnlyDrag ? true : undefined}
      style={rowStyle}
      data-row-id={d.id}
      data-item-key={d.linkTo ?? d.key}
      data-attachment-drop-zone={!isDeleted && !actions.readOnly ? 'true' : undefined}
      data-activity={activeCursor?.phase}
      className={cn(
        'noggin-row',
        'noggin-item-row',
        isSelected && !isDeleted && 'selected',
        isFocused && !isDeleted && 'focused',
        (dropInto || isExternalDropTarget) && 'drop-into',
        isExternalDropTarget && 'drop-attach',
        isDone && !isDeleted && 'done',
        isDeleted && 'deleted',
        isLink && 'link',
        (fr?.role === 'context' || ctx.filterContextKeys?.has(d.key)) && 'flow-context',
        ctx.peekedKeys?.has(d.linkTo ?? d.key) && 'noggin-row--peeked',
        p.classNames?.row,
        isSelected && !isDeleted && p.classNames?.rowSelected,
        isDone && !isDeleted && p.classNames?.rowDone,
      )}
      onMouseEnter={hasRowCollabs ? (e) => updateCollabDock(e.currentTarget) : undefined}
      onFocus={hasRowCollabs ? (e) => updateCollabDock(e.currentTarget) : undefined}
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
        if (actions.readOnly || isDeleted || !isExternalAttachmentDrag(e.dataTransfer)) return;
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
        if (actions.readOnly || isDeleted || !isExternalAttachmentDrag(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        ctx.setExternalDropRowId(null);
        const dt = e.dataTransfer;
        const targetKey = d.linkTo ?? d.key;
        void resolveAndNormalizeDrop(dt, {
          resolveDroppedFile: p.resolveDroppedFile,
          normalizeAttachmentTarget: p.normalizeAttachmentTarget,
        }).then(({ targets, unresolvedFiles }) => {
          if (targets.length > 0) void actions.addAttachments(targetKey, targets);
          if (unresolvedFiles.length > 0) {
            p.onAttachmentDropError?.(formatUnresolvedDropMessage(unresolvedFiles));
          }
        });
      }}
      onContextMenu={usingHostMenu
        ? (e) => { e.preventDefault(); openHostMenu(e.clientX, e.clientY, d); }
        : undefined /* Radix's ContextMenu.Trigger handles it */}
      onDoubleClick={p.onOpenDetails && !isDeleted && !isRenaming
        ? (e) => {
            if ((e.target as HTMLElement | null)?.closest('button, input, textarea')) return;
            p.onOpenDetails?.(rowId);
          }
        : undefined}
    >
      {recentChange ? (
        <ActivityEntryRow
          change={recentChange}
          itemLabel={show !== 'none' ? (
            <span className={cn('row-label', `row-label-${show}`, p.classNames?.path)}>
              {rowLabelText(d, show)}
            </span>
          ) : undefined}
          titleNode={titleNode}
          isDeleted={isDeleted}
          afterTitle={(
            <>
              {isDeleted && recentChange.kind === 'deleted' && (
                <ItemRowActions
                  actions={actions}
                  itemKey={d.key}
                  title={d.title}
                  isDeleted
                  tabIndex={-1}
                />
              )}
              {timelineAgentInfo && (
                <CollaboratorHoverCard
                  noggin={actions.noggin}
                  by={timelineAgentInfo.agent.by}
                  name={timelineAgentInfo.chipName}
                  icon={timelineAgentInfo.agent.icon}
                  color={timelineAgentInfo.agent.color}
                  presence={timelineAgentInfo.presence}
                  scope={{ kind: 'item', itemKey: d.key }}
                  onOpenItemDetails={!isDeleted && p.onOpenDetails ? () => p.onOpenDetails?.(rowId) : undefined}
                  workflowRun={timelineAgentInfo.workflowRun}
                  workflowActions={p.workflowActions}
                >
                  <CollaboratorChip
                    className="noggin-timeline-agent"
                    size="compact"
                    by={timelineAgentInfo.agent.by}
                    name={timelineAgentInfo.chipName}
                    icon={timelineAgentInfo.agent.icon}
                    color={timelineAgentInfo.agent.color}
                    presence={timelineAgentInfo.presence}
                    workflowStatus={timelineAgentInfo.workflowRun?.status}
                    workflowUnread={timelineAgentInfo.workflowRun?.unread}
                  />
                </CollaboratorHoverCard>
              )}
            </>
          )}
          trailingActions={!isDeleted && !isRenaming ? (
            <ItemRowActions
              actions={actions}
              itemKey={d.key}
              onOpenDetails={p.onOpenDetails ? () => p.onOpenDetails?.(rowId) : undefined}
              onRevealInNatural={ctx.onRevealInNatural ? () => ctx.onRevealInNatural?.(rowId) : undefined}
              skills={p.skills}
              onRunSkill={p.onRunSkill}
              buildMenuEntries={() => ctx.buildEntries(d, () => {})}
              onOpenHostMenu={ctx.usingHostMenu ? (pos) => ctx.openHostMenu(pos.x, pos.y, d) : undefined}
              leadingOverlay={dockCollabs && timelineAgentInfo ? (
                <CollaboratorHoverCard
                  noggin={actions.noggin}
                  by={timelineAgentInfo.agent.by}
                  name={timelineAgentInfo.chipName}
                  icon={timelineAgentInfo.agent.icon}
                  color={timelineAgentInfo.agent.color}
                  presence={timelineAgentInfo.presence}
                  scope={{ kind: 'item', itemKey: d.key }}
                  onOpenItemDetails={p.onOpenDetails ? () => p.onOpenDetails?.(rowId) : undefined}
                  onOpenChange={(open) => handleCollabCardOpenChange(timelineAgentInfo.agent.by, open)}
                  workflowRun={timelineAgentInfo.workflowRun}
                  workflowActions={p.workflowActions}
                >
                  <CollaboratorChip
                    className="noggin-hover-collaborator-chip"
                    size="compact"
                    by={timelineAgentInfo.agent.by}
                    name={timelineAgentInfo.chipName}
                    icon={timelineAgentInfo.agent.icon}
                    color={timelineAgentInfo.agent.color}
                    presence={timelineAgentInfo.presence}
                    workflowStatus={timelineAgentInfo.workflowRun?.status}
                    workflowUnread={timelineAgentInfo.workflowRun?.unread}
                  />
                </CollaboratorHoverCard>
              ) : undefined}
              leadingOverlayOpen={hasOpenCollabCard}
              tabIndex={-1}
            />
          ) : undefined}
        />
      ) : (
        <>
          <RowGuides node={node} indent={indent} />
          {hasKids && <Twisty open={node.isOpen} onToggle={() => node.toggle()} />}
          <span
            className={cn('done-icon', displayState, isArchived && 'is-archived')}
            role="img"
            aria-label={`State: ${stateLabel}`}
            title={stateLabel}
          >
            <StateGlyph state={displayState} archived={isArchived} />
          </span>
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
            <Icon name="stream" className="stream-icon" title="Active stream" />
          )}
          {titleNode}
          {rowCursors && rowCursors.length > 0 && !isRenaming && (
            <RowAttentionChips
              cursors={rowCursors}
              rowId={d.id}
              noggin={actions.noggin}
              onOpenDetails={p.onOpenDetails}
              workflowRuns={p.workflowRuns}
              workflowActions={p.workflowActions}
            />
          )}
          {blockers.map((b) => (
            <span key={b.key} className="noggin-flow-blocker" title={`Waiting on ${b.title || '(untitled)'}`}>
              <span className={cn('noggin-state', b.state, b.archived && 'is-archived')} aria-hidden="true">
                <StateGlyph state={b.state} archived={b.archived} size={12} />
              </span>
              <span className="noggin-flow-blocker-title">{b.title || '(untitled)'}</span>
            </span>
          ))}
          {!isDeleted && !isRenaming && (
            <ItemRowActions
              actions={actions}
              itemKey={d.key}
              onOpenDetails={p.onOpenDetails ? () => p.onOpenDetails?.(rowId) : undefined}
              onRevealInNatural={ctx.onRevealInNatural ? () => ctx.onRevealInNatural?.(rowId) : undefined}
              skills={p.skills}
              onRunSkill={p.onRunSkill}
              buildMenuEntries={() => ctx.buildEntries(d, () => {})}
              onOpenHostMenu={ctx.usingHostMenu ? (pos) => ctx.openHostMenu(pos.x, pos.y, d) : undefined}
              leadingOverlay={dockCollabs && rowCursors && rowCursors.length > 0 ? (
                <RowAttentionChips
                  cursors={rowCursors}
                  rowId={d.id}
                  noggin={actions.noggin}
                  variant="hover-dock"
                  onOpenDetails={p.onOpenDetails}
                  workflowRuns={p.workflowRuns}
                  workflowActions={p.workflowActions}
                  onCardOpenChange={handleCollabCardOpenChange}
                />
              ) : undefined}
              leadingOverlayOpen={hasOpenCollabCard}
              tabIndex={-1}
            />
          )}
        </>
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

  if (usingHostMenu) return rowInner;
  return (
    <TreeRowContextMenu
      buildEntries={() => buildEntries(d, () => { /* Radix dismisses; nothing extra needed */ })}
      onOpen={() => onRowMenuOpen(d)}
    >
      {rowInner}
    </TreeRowContextMenu>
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
  workflowRuns,
  workflowActions,
  onCardOpenChange,
}: {
  cursors: readonly PlacedRowActivity[];
  rowId: string;
  noggin: Noggin;
  variant?: 'inline' | 'hover-dock';
  interactive?: boolean;
  onOpenDetails?: (id: string) => void;
  workflowRuns?: readonly NogginWorkflowRun[];
  workflowActions?: NogginWorkflowActions;
  onCardOpenChange?: (by: string, open: boolean) => void;
}) {
  const isHoverDock = variant === 'hover-dock';
  const items = cursors.map((cursor) => {
    const chipName = cursor.name
      || collaboratorOf(noggin, cursor.by)?.name
      || collaboratorDisplayName(cursor.by);
    const workflowRun = workflowRuns?.find((r) => r.collaboratorId === cursor.by);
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
        workflowStatus={workflowRun?.status}
        workflowUnread={workflowRun?.unread}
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
        presence={cursor.phase}
        scope={{
          kind: 'item',
          itemKey: cursor.targetKey,
          parkedOnAncestor: cursor.parkedOnAncestor,
        }}
        onOpenItemDetails={onOpenDetails ? () => onOpenDetails(cursor.targetKey) : undefined}
        onOpenChange={onCardOpenChange ? (open) => onCardOpenChange(cursor.by, open) : undefined}
        workflowRun={workflowRun}
        workflowActions={workflowActions}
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
  return (
    <div
      className={cn('noggin-flow-group-slot', hasTopGap && 'has-top-gap')}
      style={hasTopGap ? { paddingTop: FLOW_GROUP_TOP_GAP } : undefined}
    >
      <div
        style={groupStyle}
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
        <span className="noggin-flow-group-count">{fr.count}</span>
        {rowCursors && rowCursors.length > 0 && (
          <RowAttentionChips
            cursors={rowCursors}
            rowId={node.data.id}
            noggin={ctx.actions.noggin}
            onOpenDetails={ctx.props.onOpenDetails}
            workflowRuns={ctx.props.workflowRuns}
            workflowActions={ctx.props.workflowActions}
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
function RowGuides({ node, indent }: { node: NodeApi<NogginNode>; indent: number }) {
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
  if (depth >= 1) {
    lines.push(
      <span key="rail" className={cn('noggin-guide-rail', !continues[depth] && 'last')} style={{ left: x(depth - 1) }} />,
      <span key="stub" className="noggin-guide-stub" style={{ left: x(depth - 1), width: indent - 7 }} />,
    );
  }
  if (stem) lines.push(<span key="stem" className="noggin-guide-stem" style={{ left: x(depth) }} />);
  return <span className="noggin-guides" aria-hidden="true">{lines}</span>;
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
