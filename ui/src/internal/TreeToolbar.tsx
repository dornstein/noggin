// The bar above the tree that holds its view options. Internal to
// NogginTree. Radix Toolbar manages arrow-key movement between buttons;
// the search input keeps normal text-editing keys.

import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import * as Toolbar from '@radix-ui/react-toolbar';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { Collaborator, Noggin } from '@noggin/engine';
import { Icon } from '../Icon';
import { cn } from '../cn';
import {
  mergeWorkflowCollaborators,
  NogginCollaborators,
  partitionCollaborators,
} from '../NogginCollaborators';
import type { NogginWorkflowActions, NogginWorkflowRun, TreeContextMenuEntry } from '../types';
import {
  collaboratorDisplayName,
  effectiveNextPresenceChangeMs,
  type ItemActivity,
} from '../activity';
import { useCollaboratorPresence } from '../collaboratorPresence';
import {
  chooseToolbarTierAndLayout,
  DEFAULT_TAB_METRICS,
  solveCollaboratorLayout,
  type CollaboratorChipInput,
  type CollaboratorLabelMode,
  type CollaboratorLayoutMetrics,
} from './collaboratorLayout';
import {
  parseHiddenStates,
  type HiddenStateEntry,
  type StateHideMode,
  type StateVisibilityCount,
} from './collaboratorFilter';
import { type ItemState } from './StateGlyph';
import { FILTER_STATES, StateVisibilityRail } from './StateVisibilityRail';
import { MenuEntries } from './TreeContextMenuView';
import { useNogginPaneTools } from './paneToolsContext';
import {
  partitionToolbarTools,
  type ToolbarToolId,
  type ToolbarToolSlot,
} from './toolbarOverflow';
import { ViewLensIsland } from './ViewLensIsland';
import { useHoverExpandPalette } from './useHoverExpandPalette';

/** What each tree row shows before its title. */
export type TreeRowLabel = 'none' | 'position' | 'path' | 'key';

const ROW_LABEL_OPTIONS: ReadonlyArray<{ value: TreeRowLabel; label: string; description: string }> = [
  { value: 'path',     label: 'Path',     description: 'Full outline path (e.g. 1.2.3)' },
  { value: 'position', label: 'Position', description: 'Sibling position (e.g. 3)' },
  { value: 'key',      label: 'Key',      description: 'Stable item key (e.g. i-2026…)' },
  { value: 'none',     label: 'None',     description: 'Title only' },
];

/** Maps a stored setting value to a row label, falling back to `path`. */
export function toTreeRowLabel(value: string): TreeRowLabel {
  return ROW_LABEL_OPTIONS.some((o) => o.value === value) ? (value as TreeRowLabel) : 'path';
}

export function rowLabelText(node: { key: string; path: string }, show: TreeRowLabel): string {
  if (show === 'none') return '';
  if (show === 'key') return node.key;
  if (show === 'path') return node.path;
  return node.path.slice(node.path.lastIndexOf('.') + 1);
}

/** The known hidden-state entries in a stored setting value, in filter-button order. */
export function toHiddenStates(value: readonly string[]): HiddenStateEntry[] {
  const { hiddenItems, hiddenBranches } = parseHiddenStates(value);
  const out: HiddenStateEntry[] = [];
  for (const state of FILTER_STATES) {
    if (hiddenBranches.has(state)) out.push(`${state}:branch`);
    else if (hiddenItems.has(state)) out.push(state);
  }
  return out;
}

/** Update one state's hide mode (`'show'`, `'item'`, or `'branch'`) in a normalized hidden-states list. */
export function setHiddenStateMode(
  current: readonly HiddenStateEntry[],
  state: ItemState,
  mode: StateHideMode,
): HiddenStateEntry[] {
  const rest = current.filter((entry) => entry !== state && entry !== `${state}:branch`);
  if (mode === 'show') return toHiddenStates(rest);
  return toHiddenStates([...rest, mode === 'branch' ? `${state}:branch` : state]);
}

/** The orientation summary, outline, state groups, recent changes (Pulse), or read-only document. */
export type TreeView = 'orient' | 'natural' | 'flow' | 'timeline' | 'markdown';

/** Metadata describing one selectable view in the tree toolbar / Views island. */
export interface ViewOption {
  readonly value: TreeView;
  readonly label: string;
  readonly icon: string;
  readonly title: string;
  readonly description: string;
  readonly supportsStateFilter: boolean;
}

const VIEW_OPTIONS: ReadonlyArray<ViewOption> = [
  { value: 'orient',   label: 'Orient',   icon: 'stream',    title: 'Quick orientation summary',          description: 'Summary of active, next, and paused work', supportsStateFilter: false },
  { value: 'natural',  label: 'Natural',  icon: 'list-tree', title: "Show the item's place in the tree",  description: 'Items in tree hierarchy',                  supportsStateFilter: true },
  { value: 'flow',     label: 'Flow',     icon: 'layers',    title: 'Group items by state',               description: 'Group items by state',                     supportsStateFilter: true },
  { value: 'timeline', label: 'Pulse',    icon: 'pulse',     title: 'Show recent changes',                description: 'Recent activity and changes',              supportsStateFilter: false },
  { value: 'markdown', label: 'Markdown', icon: 'markdown',  title: 'Read the entire noggin as a document', description: 'Read-only document view',                supportsStateFilter: true },
];

/** Whether `view` shows the right-edge state visibility rail and honors `tree.hiddenStates`. */
export function viewSupportsStateFilter(view: TreeView): boolean {
  return (VIEW_OPTIONS.find((option) => option.value === view) ?? VIEW_OPTIONS[0]!).supportsStateFilter;
}

/** Maps a stored setting value to a view, falling back to `natural`. */
export function toTreeView(value: string): TreeView {
  return value === 'orient' || value === 'flow' || value === 'timeline' || value === 'markdown' ? value : 'natural';
}

/** Whether the Markdown view shows rendered preview or raw Markdown source. */
export type MarkdownMode = 'preview' | 'source';

export const MARKDOWN_MODE_OPTIONS: ReadonlyArray<{
  value: MarkdownMode;
  label: string;
  icon: string;
  title: string;
}> = [
  { value: 'preview', label: 'Preview', icon: 'eye',  title: 'Rendered Markdown preview' },
  { value: 'source',  label: 'Source',  icon: 'code', title: 'Raw Markdown source' },
];

/** Maps a stored setting value to a Markdown display mode, falling back to `preview`. */
export function toMarkdownMode(value: string): MarkdownMode {
  return value === 'source' ? 'source' : 'preview';
}

/** Responsive layout tier for the single-line toolbar. */
export type ToolbarTier = 'wide' | 'standard' | 'compact' | 'narrow' | 'ultra-narrow';

const TIER_ORDER: readonly ToolbarTier[] = ['wide', 'standard', 'compact', 'narrow', 'ultra-narrow'];
const TIER_GAP: Record<ToolbarTier, number> = {
  wide: 8,
  standard: 8,
  compact: 6,
  narrow: 6,
  'ultra-narrow': 4,
};

let measureCtx: CanvasRenderingContext2D | null | undefined;
function measureChipLabelWidth(text: string, fontFamily: string, fontSize = 12, fontWeight = 500): number {
  if (!text) return 0;
  if (measureCtx === undefined) {
    try {
      measureCtx = typeof document !== 'undefined'
        ? document.createElement('canvas').getContext('2d')
        : null;
    } catch {
      measureCtx = null;
    }
  }
  if (measureCtx) {
    measureCtx.font = `${fontWeight} ${fontSize}px ${fontFamily || 'sans-serif'}`;
    return Math.ceil(measureCtx.measureText(text).width) + 2;
  }
  return Math.ceil(text.length * fontSize * 0.62);
}

/** Minimum horizontal pixels of the crown title text kept visible on the top row
 *  before collaborators move down to a second row. */
export const MIN_CROWN_TITLE_WIDTH = 50;

// Fallback non-title chrome width inside the crown tab (chevron + close btn + padding + border)
// before the DOM is measured.
const FALLBACK_CROWN_NON_TITLE_CHROME = 54;

// Safety margin for bubble-anchored connected/presence badges protruding slightly past chip edges.
const COLLAB_BADGE_BLEED = 6;

// Extra headroom required before promoting collaborators back from the second row to the top row.
const COLLAB_PROMOTE_HYSTERESIS = 16;

function collaboratorSignature(list: readonly Collaborator[] | undefined): string {
  if (!Array.isArray(list) || list.length === 0) return '';
  return list
    .filter((c) => !c.archived)
    .map((c) => `${c.id}:${c.name ?? ''}`)
    .join('|');
}

// Approximate extra width when a pane title tab + settings gear share the toolbar row.
const PANE_TOOLS_CHROME = 150;

/** Width threshold below which a pane-crowned toolbar moves Tab 3 to the right side-tab rail. */
export const SIDE_RAIL_CROWN_BREAKPOINT = 440;

/** Width threshold below which a crownless toolbar with collaborators moves Tab 3 to the right side-tab rail. */
export const SIDE_RAIL_COLLABORATORS_BREAKPOINT = 340;

/** Maps the toolbar's width in pixels to its responsive tier. Unmeasured (<= 0) defaults to `wide`. */
export function toolbarTierForWidth(width: number, extraChrome = 0): ToolbarTier {
  if (width <= 0 || width >= 520 + extraChrome) return 'wide';
  if (width >= 420 + extraChrome) return 'standard';
  if (width >= 300 + extraChrome) return 'compact';
  if (width >= 200 + extraChrome) return 'narrow';
  return 'ultra-narrow';
}

/**
 * Decides whether Tab 3 (view/filter/search/actions) should move off the top
 * row into the attached right-edge vertical rail so Tab 1 (title) and Tab 2
 * (collaborators) keep readable space.
 */
export function shouldUseSideRail(
  rootWidth: number,
  opts: { hasCrown: boolean; hasCollaborators: boolean },
): boolean {
  if (rootWidth <= 0) return false;
  if (opts.hasCrown) return rootWidth < SIDE_RAIL_CROWN_BREAKPOINT;
  if (opts.hasCollaborators) return rootWidth < SIDE_RAIL_COLLABORATORS_BREAKPOINT;
  return false;
}

const VIEW_ISLAND_COLLAPSED_WIDTH = 30;

/**
 * Builds a subtle curved SVG connector path linking the right edge of the
 * active view icon in the collapsed left Views pill (`startX, startY`) to the
 * left edge of the view title (`endX, endY`), staying inside the left gutter.
 */
export function buildViewConnectorPath(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): string | null {
  const dx = endX - startX;
  if (dx <= 2) return null;
  const r = (n: number) => Math.round(n * 2) / 2;
  const dy = endY - startY;
  const absDy = Math.abs(dy);
  if (absDy < 1) {
    return `M ${r(startX)} ${r(startY)} L ${r(endX)} ${r(endY)}`;
  }
  const midX = r(startX + dx / 2);
  if (absDy <= dx) {
    return `M ${r(startX)} ${r(startY)} C ${midX} ${r(startY)} ${midX} ${r(endY)} ${r(endX)} ${r(endY)}`;
  }
  const sign = dy > 0 ? 1 : -1;
  const leftSpan = midX - startX;
  const rightSpan = endX - midX;
  const radius = r(Math.min(5.5, leftSpan, rightSpan, absDy / 2));
  const parts: string[] = [`M ${r(startX)} ${r(startY)}`];
  if (midX - radius > startX + 0.25) {
    parts.push(`L ${r(midX - radius)} ${r(startY)}`);
  }
  parts.push(`Q ${midX} ${r(startY)} ${midX} ${r(startY + sign * radius)}`);
  parts.push(`L ${midX} ${r(endY - sign * radius)}`);
  parts.push(`Q ${midX} ${r(endY)} ${r(midX + radius)} ${r(endY)}`);
  if (endX > midX + radius + 0.25) {
    parts.push(`L ${r(endX)} ${r(endY)}`);
  }
  return parts.join(' ');
}

export function TreeToolbar({
  noggin,
  activity,
  workflowRuns,
  workflowActions,
  selectedCollaborators,
  onToggleCollaborator,
  onArchiveCollaborator,
  onSelectItem,
  view,
  onViewChange,
  titlePrefix = 'path',
  onTitlePrefixChange,
  hiddenStates,
  onHiddenStatesChange,
  stateCounts,
  onPeekStateChange,
  autoFold = false,
  onAutoFoldChange,
  onFoldDetailsNow,
  onExpandAll,
  onCollapseAll,
  wordWrap = false,
  onWordWrapChange,
  search,
  onSearchChange,
  rootWidth,
  children,
}: {
  /** Live noggin whose collaborators are displayed in the middle tab. */
  noggin?: Noggin | null;
  /** Optional live row activity, forwarded to the collaborators tab. */
  activity?: ItemActivity;
  /** Optional workflow runs scoped to this noggin. */
  workflowRuns?: readonly NogginWorkflowRun[];
  /** Optional workflow hover-card controls. */
  workflowActions?: NogginWorkflowActions;
  /** Collaborator IDs currently selected as active filters (empty = show all). */
  selectedCollaborators?: ReadonlySet<string>;
  /** Toggle a collaborator ID in/out of the active filter set. */
  onToggleCollaborator?: (id: string) => void;
  /** Called when a collaborator is archived from the hover popover or overflow menu. */
  onArchiveCollaborator?: (id: string) => void;
  /** Select an item from a collaborator hover popover. */
  onSelectItem?: (itemKey: string) => void;
  view: TreeView;
  onViewChange: (view: TreeView) => void;
  /** Prefix displayed before each item title (`path`, `position`, `key`, or `none`). */
  titlePrefix?: TreeRowLabel;
  onTitlePrefixChange?: (prefix: TreeRowLabel) => void;
  /** States whose items (or whole branches) are filtered out of the tree. */
  hiddenStates: readonly HiddenStateEntry[];
  onHiddenStatesChange: (hidden: HiddenStateEntry[]) => void;
  /** Per-state canonical item and branch counts across the whole noggin. */
  stateCounts?: Readonly<Record<ItemState, StateVisibilityCount>>;
  /** Called when hovering a hidden state icon in the right rail to temporarily peek those items. */
  onPeekStateChange?: (state: ItemState | null) => void;
  /** Whether done/paused/waiting subtrees with uniform descendants auto-fold. */
  autoFold?: boolean;
  onAutoFoldChange?: (autoFold: boolean) => void;
  /** Fold all currently foldable branches immediately and clear pinned-open overrides. */
  onFoldDetailsNow?: () => void;
  /** Expand every branch in the tree. */
  onExpandAll?: () => void;
  /** Collapse every branch in the tree. */
  onCollapseAll?: () => void;
  /** Whether long item titles wrap onto multiple lines instead of clipping. */
  wordWrap?: boolean;
  onWordWrapChange?: (wordWrap: boolean) => void;
  search: string;
  onSearchChange: (search: string) => void;
  /** Outer `.noggin-tree-root` width in pixels (invariant when the side rail toggles). */
  rootWidth?: number;
  /** Tree/view body rendered below the toolbar (and alongside the side rail when active). */
  children?: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const middleRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const railSlotRef = useRef<HTMLDivElement>(null);
  const studioMiddleRef = useRef<HTMLDivElement>(null);
  const viewTitleRef = useRef<HTMLSpanElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const [viewsExpanded, setViewsExpanded] = useState(false);
  const [viewConnectorPath, setViewConnectorPath] = useState<string | null>(null);
  const [toolbarWidth, setToolbarWidth] = useState(0);
  const [railSlotHeight, setRailSlotHeight] = useState(0);
  const [horizontalRightBudget, setHorizontalRightBudget] = useState(0);
  const [tierOverride, setTierOverride] = useState<ToolbarTier | null>(null);
  const [collaboratorLabelMode, setCollaboratorLabelMode] = useState<CollaboratorLabelMode>('all');
  const [collaboratorMaxLabelWidth, setCollaboratorMaxLabelWidth] = useState<number | null>(null);
  const [collaboratorsOverflowed, setCollaboratorsOverflowed] = useState(false);
  const [collaboratorsWrap, setCollaboratorsWrap] = useState(false);
  const [minCrownWidth, setMinCrownWidth] = useState<number | null>(null);
  const [collaboratorSig, setCollaboratorSig] = useState<string>(() =>
    collaboratorSignature(noggin?.collaborators),
  );
  const [presenceNow, setPresenceNow] = useState(() => Date.now());
  const [searchOpen, setSearchOpen] = useState(false);
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [titlePrefixMenuOpen, setTitlePrefixMenuOpen] = useState(false);
  const lastMinLeftWidthRef = useRef<number>(FALLBACK_CROWN_NON_TITLE_CHROME + MIN_CROWN_TITLE_WIDTH);
  const domOverflowRef = useRef<{ width: number; sig: string } | null>(null);
  const livePresence = useCollaboratorPresence();

  useEffect(() => {
    setPresenceNow(Date.now());
  }, [livePresence]);

  useEffect(() => {
    if (!noggin) {
      setCollaboratorSig('');
      return;
    }
    const sync = () => {
      setCollaboratorSig(collaboratorSignature(noggin.collaborators));
      setPresenceNow(Date.now());
    };
    sync();
    const sub = noggin.onDidChange(sync);
    return () => sub.dispose();
  }, [noggin]);

  // Re-evaluate inline vs. inactive overflow as soon as any collaborator crosses a presence tier.
  useEffect(() => {
    const list = noggin?.collaborators ?? [];
    let soonest: number | null = null;
    for (const c of list) {
      if (c.archived) continue;
      const wait = effectiveNextPresenceChangeMs(c.lastSeenAt, livePresence.get(c.id), presenceNow);
      if (wait !== null && (soonest === null || wait < soonest)) soonest = wait;
    }
    if (soonest === null) return;
    const timer = setTimeout(() => setPresenceNow(Date.now()), soonest);
    return () => clearTimeout(timer);
  }, [noggin, collaboratorSig, livePresence, presenceNow]);

  const workflowSig = workflowRuns && workflowRuns.length > 0
    ? workflowRuns
        .map((r) => `${r.runId}:${r.status}:${r.archived ? 'a' : 'v'}:${r.unread ? '1' : '0'}:${r.updatedAt}`)
        .join('|')
    : '';
  const hasArchivedCollaborators = Boolean(
    noggin?.collaborators?.some((c) => c.archived)
    || workflowRuns?.some((r) => r.archived),
  );
  const hasCollaborators = collaboratorSig.length > 0 || workflowSig.length > 0 || hasArchivedCollaborators;

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = (width: number) => {
      const next = Math.round(width);
      setToolbarWidth((prev) => (prev === next ? prev : next));
    };
    measure(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const borderWidth = entry.borderBoxSize?.[0]?.inlineSize;
      measure(borderWidth ?? el.getBoundingClientRect().width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const paneTools = useNogginPaneTools();
  const toolsPalette = useHoverExpandPalette({
    pinnedOpen: overflowMenuOpen || titlePrefixMenuOpen || Boolean(paneTools?.skillsMenuOpen),
  });
  const setHostedInToolbar = paneTools?.setHostedInToolbar;
  const hasPaneSkills = Boolean(paneTools?.skillsButton);
  const hasCrown = Boolean(paneTools?.crown);
  const extraPaneChrome = (hasCrown ? PANE_TOOLS_CHROME : 0) + (hasPaneSkills ? 26 : 0);

  useLayoutEffect(() => {
    if (!setHostedInToolbar) return;
    setHostedInToolbar(true);
    return () => setHostedInToolbar(false);
  }, [setHostedInToolbar]);

  const effectiveRootWidth = rootWidth ?? toolbarWidth;
  const useIslands = Boolean(children && paneTools?.single);
  const useSideRail = !useIslands && Boolean(children) && shouldUseSideRail(effectiveRootWidth, { hasCrown, hasCollaborators });
  const verticalRightTools = useIslands || useSideRail;
  // Place collaborators in a full-width second row below the top toolbar either
  // in narrow side-rail mode with a crown title, or whenever keeping them on
  // the top row would squeeze the title below MIN_CROWN_TITLE_WIDTH or clip
  // collaborator chips / the `+N inactive` overflow button.
  const collaboratorsBelow = !useIslands && Boolean(children) && hasCollaborators && Boolean(noggin)
    && ((useSideRail && hasCrown) || (!useSideRail && collaboratorsOverflowed));

  useLayoutEffect(() => {
    if (!verticalRightTools) {
      setRailSlotHeight(0);
      return;
    }
    const slot = railSlotRef.current;
    if (!slot) return;
    const measure = (height: number) => {
      const next = Math.round(height);
      setRailSlotHeight((prev) => (prev === next ? prev : next));
    };
    measure(slot.getBoundingClientRect().height);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const h = entry.borderBoxSize?.[0]?.blockSize ?? slot.getBoundingClientRect().height;
      measure(h);
    });
    observer.observe(slot);
    return () => observer.disconnect();
  }, [verticalRightTools]);

  // Measure the active view icon in the left Views pill and the top view title
  // so the angled connector always links them cleanly across any font size or viewport.
  useLayoutEffect(() => {
    if (!useIslands) {
      setViewConnectorPath(null);
      return;
    }
    const middleEl = studioMiddleRef.current;
    const titleEl = viewTitleRef.current;
    if (!middleEl || !titleEl) {
      setViewConnectorPath(null);
      return;
    }
    const islandEl = middleEl.querySelector<HTMLElement>('.noggin-view-island');
    const measure = () => {
      const btnEl = middleEl.querySelector<HTMLElement>(`[data-view-option="${view}"]`);
      if (!islandEl || !btnEl) {
        setViewConnectorPath(null);
        return;
      }
      const middleRect = middleEl.getBoundingClientRect();
      const islandRect = islandEl.getBoundingClientRect();
      const btnRect = btnEl.getBoundingClientRect();
      const titleRect = titleEl.getBoundingClientRect();
      if (btnRect.height === 0 || titleRect.width === 0 || titleRect.height === 0) {
        setViewConnectorPath(null);
        return;
      }
      // Hide connector if the active icon is scrolled outside the Views pill viewport.
      if (btnRect.bottom < islandRect.top + 2 || btnRect.top > islandRect.bottom - 2) {
        setViewConnectorPath(null);
        return;
      }
      const startX = islandRect.left - middleRect.left + VIEW_ISLAND_COLLAPSED_WIDTH - 0.5;
      const startY = btnRect.top + btnRect.height / 2 - middleRect.top;
      const endX = titleRect.left - middleRect.left - 5;
      const endY = titleRect.top + titleRect.height / 2 - middleRect.top;
      const next = buildViewConnectorPath(startX, startY, endX, endY);
      setViewConnectorPath((prev) => (prev === next ? prev : next));
    };
    measure();
    islandEl?.addEventListener('scroll', measure, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(middleEl);
      observer.observe(titleEl);
    }
    return () => {
      islandEl?.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, [useIslands, view]);

  const baseTier = verticalRightTools
    ? (effectiveRootWidth < 280 ? 'ultra-narrow' : 'narrow')
    : toolbarTierForWidth(toolbarWidth, extraPaneChrome);
  const tier: ToolbarTier = !verticalRightTools && hasCollaborators && tierOverride
    && TIER_ORDER.indexOf(tierOverride) > TIER_ORDER.indexOf(baseTier)
    ? tierOverride
    : baseTier;

  const collapsedSearch = verticalRightTools || tier === 'compact' || tier === 'narrow' || tier === 'ultra-narrow';
  const showViewLabel = !verticalRightTools && (tier === 'wide' || tier === 'standard' || tier === 'compact');
  const activeView = VIEW_OPTIONS.find((option) => option.value === view) ?? VIEW_OPTIONS[0]!;
  const showStateRail = activeView.supportsStateFilter;
  const hasRightRail = Boolean(children) && (verticalRightTools || showStateRail);
  const hasFoldSection = view === 'natural' && Boolean(onAutoFoldChange || onFoldDetailsNow);
  const hasExpandSection = view !== 'timeline' && view !== 'markdown' && view !== 'orient'
    && Boolean(onExpandAll || onCollapseAll);
  const hasWordWrapSection = view !== 'markdown' && Boolean(onWordWrapChange);
  const paneEntries = paneTools ? paneTools.buildPaneMenuEntries() : [];
  const hasPaneSection = paneEntries.length > 0;
  const hasMoreActions = hasFoldSection || hasExpandSection || hasWordWrapSection || hasPaneSection;
  const placeholder = tier === 'wide' || (collapsedSearch && searchOpen && tier !== 'ultra-narrow')
    ? 'Search title, key, or path'
    : 'Search';

  const selectedSig = selectedCollaborators && selectedCollaborators.size > 0
    ? [...selectedCollaborators].sort().join('|')
    : '';

  // Deterministic horizontal width of the core tools (`skills..settings` + `⋯`)
  // at any tier, used to check collaborator top-row fit without feedback from
  // dynamically promoted tools.
  const coreRightWidthForTier = (t: ToolbarTier) => {
    const tShowLabels = t === 'wide' || t === 'standard' || t === 'compact';
    const tCollapsedSearch = t === 'compact' || t === 'narrow' || t === 'ultra-narrow';
    const tGap = t === 'narrow' || t === 'ultra-narrow' ? 2 : 4;
    const tPad = t === 'narrow' || t === 'ultra-narrow' ? 10 : 14;
    const widths: number[] = [];
    if (paneTools?.skillsButton) widths.push(24);
    widths.push(tShowLabels ? measureChipLabelWidth(activeView.label, 'sans-serif', 12, 400) + 30 : 24);
    widths.push(!tCollapsedSearch ? (t === 'wide' ? 168 : 124) : 24);
    if (onTitlePrefixChange) widths.push(24);
    if (paneTools?.instructionsButton) widths.push(24);
    if (hasMoreActions) widths.push(24);
    return tPad + widths.reduce((sum, w) => sum + w, 0) + Math.max(0, widths.length - 1) * tGap;
  };

  // Fit the collaborators strip on the top row alongside the title (>= 50px
  // visible title text) and right-hand tools, with zero clipping of inline
  // chips or the `+N inactive` overflow menu. Also compute the horizontal
  // budget available to Tab 3 so all tools dynamically promote/demote by space.
  useLayoutEffect(() => {
    const fallbackToolbarWidth = rootWidth != null ? Math.max(0, rootWidth - (hasRightRail ? 30 : 0)) : 0;
    const effectiveToolbarWidth = toolbarWidth > 0 ? toolbarWidth : fallbackToolbarWidth;
    const leftEl = leftRef.current;
    const leftOffsetW = leftEl?.offsetWidth ?? 0;

    // Measure both the minimum (>= 50px title text) and natural widths of the
    // crown title tab so promoting extra Tab 3 tools never crowds the title.
    let minLeftWidth = 0;
    let naturalLeftWidth = 0;
    let titleTextEl: HTMLElement | null = null;
    let minTitleW = 0;
    if (hasCrown) {
      titleTextEl = leftEl?.querySelector<HTMLElement>('.noggin-pane-title-text')
        ?? leftEl?.querySelector<HTMLElement>('.noggin-stack-pane-title-btn')
        ?? null;
      if (leftEl && leftOffsetW > 0 && titleTextEl) {
        const titleOffsetW = titleTextEl.offsetWidth;
        const nonTitleChrome = Math.max(0, leftOffsetW - titleOffsetW);
        const naturalTitleW = Math.max(titleTextEl.scrollWidth, titleOffsetW);
        minTitleW = naturalTitleW > 0
          ? Math.min(naturalTitleW, MIN_CROWN_TITLE_WIDTH)
          : MIN_CROWN_TITLE_WIDTH;
        minLeftWidth = nonTitleChrome + minTitleW;
        naturalLeftWidth = nonTitleChrome + Math.max(naturalTitleW, minTitleW);
        lastMinLeftWidthRef.current = minLeftWidth;
      } else {
        minTitleW = MIN_CROWN_TITLE_WIDTH;
        minLeftWidth = lastMinLeftWidthRef.current;
        naturalLeftWidth = minLeftWidth;
      }
    }

    const updateHorizontalRightBudget = (collabUsed: number) => {
      if (verticalRightTools || effectiveToolbarWidth <= 0) {
        if (horizontalRightBudget !== 0) setHorizontalRightBudget(0);
        return;
      }
      const crownShare = hasCrown
        ? Math.min(naturalLeftWidth, Math.max(minLeftWidth, Math.floor(effectiveToolbarWidth * 0.42)))
        : 0;
      const topGap = hasCrown ? TIER_GAP[tier] : 0;
      const next = Math.max(0, Math.floor(effectiveToolbarWidth - crownShare - collabUsed - topGap));
      if (next !== horizontalRightBudget) setHorizontalRightBudget(next);
    };

    if (!hasCollaborators || !noggin) {
      if (tierOverride !== null) setTierOverride(null);
      if (collaboratorsOverflowed) setCollaboratorsOverflowed(false);
      if (collaboratorsWrap) setCollaboratorsWrap(false);
      if (minCrownWidth !== null) setMinCrownWidth(null);
      if (collaboratorLabelMode !== 'all') setCollaboratorLabelMode('all');
      if (collaboratorMaxLabelWidth !== null) setCollaboratorMaxLabelWidth(null);
      updateHorizontalRightBudget(0);
      return;
    }
    if (effectiveToolbarWidth <= 0 || (!useIslands && collapsedSearch && searchOpen)) return;

    const middleEl = middleRef.current;
    const rightEl = rightRef.current;
    if (!middleEl || (!verticalRightTools && !rightEl)) return;
    const rightWidth = verticalRightTools ? 0 : (rightEl?.offsetWidth ?? 0);
    if (!verticalRightTools && leftOffsetW === 0 && rightWidth === 0) return;

    const cs = window.getComputedStyle(middleEl);
    const middleChrome = (parseFloat(cs.paddingLeft) || 0)
      + (parseFloat(cs.paddingRight) || 0)
      + (parseFloat(cs.borderLeftWidth) || 0)
      + (parseFloat(cs.borderRightWidth) || 0);

    const firstChipEl = middleEl.querySelector<HTMLElement>('.noggin-collaborator-chip');
    const chipFontSize = firstChipEl ? (parseFloat(window.getComputedStyle(firstChipEl).fontSize) || 12) : 12;
    const fontFamily = cs.fontFamily || 'sans-serif';
    const workflowRunsById = new Map<string, NogginWorkflowRun>();
    if (workflowRuns) {
      for (const run of workflowRuns) workflowRunsById.set(run.collaboratorId, run);
    }
    const merged = mergeWorkflowCollaborators(noggin.collaborators ?? [], workflowRuns);
    const { inline, overflow } = partitionCollaborators(
      merged,
      activity,
      selectedCollaborators,
      presenceNow,
      workflowRunsById,
      livePresence,
    );
    const chips: CollaboratorChipInput[] = inline.map(({ collaborator: c, workflowRun }) => {
      const displayName = c.name || workflowRun?.displayName || workflowRun?.skillName || collaboratorDisplayName(c.id);
      let extraChrome = 0;
      if (workflowRun) {
        if (
          workflowRun.status === 'running'
          || workflowRun.status === 'pending'
          || workflowRun.status === 'paused'
          || workflowRun.status === 'error'
          || workflowRun.status === 'halted'
        ) {
          extraChrome = 15;
        } else if (workflowRun.status === 'completed' && workflowRun.unread) {
          extraChrome = 10;
        }
      }
      return {
        id: c.id,
        naturalLabelWidth: measureChipLabelWidth(displayName, fontFamily, chipFontSize, 500),
        selected: Boolean(selectedCollaborators?.has(c.id)),
        ...(extraChrome > 0 ? { extraChrome } : {}),
      };
    });

    // Reserve accurate widths for the `+N inactive` (labeled) and `+N` (compact
    // icon-only) overflow triggers so the overflow menu button is never clipped.
    const overflowHasUnread = overflow.some((entry) => entry.workflowRun?.unread === true);
    const unreadDotReserve = overflowHasUnread ? 10 : 0;
    const overflowGap = chips.length > 0 ? ((collaboratorsBelow || useIslands) ? 6 : 4) : 0;
    const labeledOverflowReserve = overflow.length > 0
      ? measureChipLabelWidth(`+${overflow.length} inactive`, fontFamily, 11, 400) + 32 + unreadDotReserve + overflowGap
      : 0;
    const compactOverflowReserve = overflow.length > 0
      ? measureChipLabelWidth(`+${overflow.length}`, fontFamily, 11, 400) + 32 + unreadDotReserve + overflowGap
      : 0;

    const subrowMetrics: CollaboratorLayoutMetrics = {
      ...DEFAULT_TAB_METRICS,
      chipGap: (collaboratorsBelow || useIslands) ? 6 : DEFAULT_TAB_METRICS.chipGap,
      overflowReserve: { labeled: labeledOverflowReserve, compact: compactOverflowReserve },
    };
    const topRowMetrics: CollaboratorLayoutMetrics = {
      ...DEFAULT_TAB_METRICS,
      overflowReserve: { labeled: labeledOverflowReserve, compact: compactOverflowReserve },
    };

    const solveSubrow = () => {
      const subrowContainerW = middleEl.clientWidth > 0 ? middleEl.clientWidth : effectiveToolbarWidth;
      const subrowAvailable = subrowContainerW - middleChrome - COLLAB_BADGE_BLEED;
      const subrowLayout = solveCollaboratorLayout(chips, subrowAvailable, subrowMetrics);
      if (subrowLayout.mode !== collaboratorLabelMode) {
        setCollaboratorLabelMode(subrowLayout.mode);
      }
      if (subrowLayout.maxLabelWidth !== collaboratorMaxLabelWidth) {
        setCollaboratorMaxLabelWidth(subrowLayout.maxLabelWidth);
      }
      const nextWrap = !subrowLayout.fits;
      if (nextWrap !== collaboratorsWrap) setCollaboratorsWrap(nextWrap);
    };

    if (useIslands) {
      if (tierOverride !== null) setTierOverride(null);
      if (collaboratorsOverflowed) setCollaboratorsOverflowed(false);
      if (minCrownWidth !== null) setMinCrownWidth(null);
      if (horizontalRightBudget !== 0) setHorizontalRightBudget(0);
      solveSubrow();
      return;
    }

    if (useSideRail) {
      if (tierOverride !== null) setTierOverride(null);
      if (collaboratorsOverflowed) setCollaboratorsOverflowed(false);
      if (minCrownWidth !== null) setMinCrownWidth(null);
      if (horizontalRightBudget !== 0) setHorizontalRightBudget(0);
      if (collaboratorsBelow) {
        solveSubrow();
      } else {
        const crownlessAvail = effectiveToolbarWidth - leftOffsetW - (leftEl ? TIER_GAP[tier] : 0) - middleChrome - COLLAB_BADGE_BLEED;
        const liveLayout = solveCollaboratorLayout(chips, crownlessAvail, topRowMetrics);
        if (liveLayout.mode !== collaboratorLabelMode) setCollaboratorLabelMode(liveLayout.mode);
        if (liveLayout.maxLabelWidth !== collaboratorMaxLabelWidth) setCollaboratorMaxLabelWidth(liveLayout.maxLabelWidth);
        if (collaboratorsWrap) setCollaboratorsWrap(false);
      }
      return;
    }

    const baseIdx = TIER_ORDER.indexOf(baseTier);
    const curIdx = TIER_ORDER.indexOf(tier);
    const candidateTiers = TIER_ORDER.slice(baseIdx);
    const gapCount = hasCrown ? 2 : 1;
    const topTabChrome = (!collaboratorsBelow ? middleChrome : 14) + COLLAB_BADGE_BLEED;

    const promoteMargin = collaboratorsOverflowed ? COLLAB_PROMOTE_HYSTERESIS : 0;
    const availableForTier = (t: ToolbarTier) => {
      const rightW = coreRightWidthForTier(t);
      // Hysteresis when considering stepping back up to a wider tier.
      const stepUpMargin = TIER_ORDER.indexOf(t) < curIdx ? 8 : 0;
      return effectiveToolbarWidth - minLeftWidth - rightW - gapCount * TIER_GAP[t] - topTabChrome - stepUpMargin - promoteMargin;
    };

    const chosen = chooseToolbarTierAndLayout(chips, candidateTiers, availableForTier, topRowMetrics);

    // If collaborators cannot fit on the top row alongside >= 50px of title and
    // the core tools (including the `+N` overflow button), drop them to the second row.
    if (!chosen.layout.fits) {
      if (Boolean(children)) {
        if (!collaboratorsOverflowed) {
          setCollaboratorsOverflowed(true);
          if (tierOverride !== null) setTierOverride(null);
          if (minCrownWidth !== null) setMinCrownWidth(null);
          updateHorizontalRightBudget(0);
          return;
        }
        if (tierOverride !== null) setTierOverride(null);
        if (minCrownWidth !== null) setMinCrownWidth(null);
        updateHorizontalRightBudget(0);
        solveSubrow();
        return;
      }
    }

    const overflowSig = `${collaboratorSig}|${workflowSig}|${selectedSig}`;
    if (collaboratorsOverflowed) {
      const held = domOverflowRef.current;
      if (
        held
        && held.sig === overflowSig
        && effectiveToolbarWidth < held.width + COLLAB_PROMOTE_HYSTERESIS
      ) {
        if (tierOverride !== null) setTierOverride(null);
        if (minCrownWidth !== null) setMinCrownWidth(null);
        updateHorizontalRightBudget(0);
        solveSubrow();
        return;
      }
      domOverflowRef.current = null;
      setCollaboratorsOverflowed(false);
      if (collaboratorsWrap) setCollaboratorsWrap(false);
      return;
    }

    if (collaboratorsWrap) setCollaboratorsWrap(false);

    const nextOverride = chosen.tier === baseTier ? null : chosen.tier;
    if (nextOverride !== tierOverride) {
      setTierOverride(nextOverride);
      return;
    }

    const nextMinCrown = hasCrown ? Math.ceil(minLeftWidth) : null;
    if (nextMinCrown !== minCrownWidth) {
      setMinCrownWidth(nextMinCrown);
    }

    const coreRightW = coreRightWidthForTier(tier);
    const liveAvailable = effectiveToolbarWidth
      - minLeftWidth
      - coreRightW
      - gapCount * TIER_GAP[tier]
      - topTabChrome;
    const liveLayout = solveCollaboratorLayout(chips, liveAvailable, topRowMetrics);
    let layoutChanged = false;
    if (liveLayout.mode !== collaboratorLabelMode) {
      setCollaboratorLabelMode(liveLayout.mode);
      layoutChanged = true;
    }
    if (liveLayout.maxLabelWidth !== collaboratorMaxLabelWidth) {
      setCollaboratorMaxLabelWidth(liveLayout.maxLabelWidth);
      layoutChanged = true;
    }
    if (layoutChanged) return;

    // Budget Tab 3 cleanly to the remaining horizontal room after the title +
    // collaborators tabs so promoted tools never squeeze collaborators or title.
    updateHorizontalRightBudget(middleEl.offsetWidth + TIER_GAP[tier]);

    // Real-DOM safety check after tier + chip widths settle: if collaborators or
    // the overflow button still clip, or the title is still below MIN_CROWN_TITLE_WIDTH,
    // move collaborators to the second row.
    if (Boolean(children)) {
      const listEl = middleEl.querySelector<HTMLElement>('.noggin-collaborators-list');
      const actuallyClipped = (middleEl.clientWidth > 0 && middleEl.scrollWidth > middleEl.clientWidth + 1)
        || Boolean(listEl && listEl.clientWidth > 0 && listEl.scrollWidth > listEl.clientWidth + 1);
      const titleSqueezed = Boolean(
        titleTextEl && leftOffsetW > 0 && titleTextEl.clientWidth > 0 && titleTextEl.clientWidth < minTitleW - 1,
      );
      if (actuallyClipped || titleSqueezed) {
        domOverflowRef.current = { width: effectiveToolbarWidth, sig: overflowSig };
        setCollaboratorsOverflowed(true);
        if (tierOverride !== null) setTierOverride(null);
        if (minCrownWidth !== null) setMinCrownWidth(null);
      }
    }
  }, [
    toolbarWidth,
    rootWidth,
    useIslands,
    useSideRail,
    verticalRightTools,
    collaboratorsBelow,
    collaboratorsOverflowed,
    collaboratorsWrap,
    minCrownWidth,
    horizontalRightBudget,
    hasCollaborators,
    noggin,
    activity,
    collaboratorSig,
    workflowSig,
    workflowRuns,
    presenceNow,
    livePresence,
    selectedSig,
    selectedCollaborators,
    hasMoreActions,
    hasCrown,
    hasPaneSkills,
    extraPaneChrome,
    collapsedSearch,
    searchOpen,
    tier,
    baseTier,
    tierOverride,
    collaboratorLabelMode,
    collaboratorMaxLabelWidth,
    activeView.label,
    hasRightRail,
    showStateRail,
    children,
  ]);

  // Exclude Close / Close others from Tab 3 & the side rail because Close
  // already lives on the main title tab.
  const paneItemEntries = paneEntries.filter(
    (entry): entry is Extract<typeof entry, { kind: 'item' }> =>
      entry.kind === 'item' && entry.key !== 'close' && entry.key !== 'close-others',
  );
  const paneEntryByToolId = new Map<ToolbarToolId, Extract<(typeof paneEntries)[number], { kind: 'item' }>>();

  // Unified tool slot list in priority order with visual group separators:
  //   Group 1: skills
  //   Group 2: view, search, settings
  //   Group 3: expandAll, collapseAll
  //   Group 4: wordWrap
  //   Group 5: foldNow, autoFold
  //   Group 6: pane actions (move up/down, refresh URL, copy URI)
  // State visibility lives in its own dedicated vertical tab on the right edge (`StateVisibilityRail`).
  const toolSlots: ToolbarToolSlot[] = [];
  const toolGroupById = new Map<ToolbarToolId, number>();
  const pushSlot = (id: ToolbarToolId, size: number, group: number) => {
    toolSlots.push({ id, size, group });
    toolGroupById.set(id, group);
  };
  const horizViewW = showViewLabel
    ? measureChipLabelWidth(activeView.label, 'sans-serif', 12, 400) + 30
    : 24;
  const horizSearchW = !collapsedSearch ? (tier === 'wide' ? 168 : 124) : 24;
  const slotSize = (horizW: number) => (useIslands ? 24 : useSideRail ? 22 : horizW);

  if (paneTools?.skillsButton) pushSlot('skills', slotSize(24), 1);
  if (!useIslands) pushSlot('view', slotSize(horizViewW), 2);
  pushSlot('search', slotSize(horizSearchW), 2);
  if (onTitlePrefixChange) pushSlot('titlePrefix', slotSize(24), 2);
  if (paneTools?.instructionsButton) pushSlot('instructions', slotSize(24), 2);
  if (hasExpandSection && onExpandAll) pushSlot('expandAll', slotSize(24), 3);
  if (hasExpandSection && onCollapseAll) pushSlot('collapseAll', slotSize(24), 3);
  if (hasWordWrapSection && onWordWrapChange) pushSlot('wordWrap', slotSize(24), 4);
  if (hasFoldSection && onFoldDetailsNow) pushSlot('foldNow', slotSize(24), 5);
  if (hasFoldSection && onAutoFoldChange) pushSlot('autoFold', slotSize(24), 5);
  for (const entry of paneItemEntries) {
    const id: ToolbarToolId = `pane:${entry.key}`;
    paneEntryByToolId.set(id, entry);
    pushSlot(id, slotSize(24), 6);
  }

  // When the state visibility rail is shown alongside the vertical command rail/island,
  // reserve vertical space for the 7-state pill/tab plus the inter-group gap so
  // command buttons overflow into `⋯` instead of competing with it. Views
  // without a state rail give the command group the full pane height.
  const STATE_RAIL_RESERVE_PX = useIslands ? 194 : 169;
  const stateRailReservePx = showStateRail ? STATE_RAIL_RESERVE_PX : 0;
  const toolGap = verticalRightTools ? 2 : (tier === 'narrow' || tier === 'ultra-narrow' ? 2 : 4);
  const toolBudget = verticalRightTools
    ? (railSlotHeight > 0
      ? Math.max(1, railSlotHeight - (useIslands ? 20 : 14) - stateRailReservePx)
      : 0)
    : horizontalRightBudget;
  const {
    visible: visibleToolIds,
    overflow: overflowToolIds,
    showOverflowButton,
  } = partitionToolbarTools(toolSlots, toolBudget, {
    gap: toolGap,
    padding: useIslands ? 10 : (useSideRail ? 10 : (tier === 'narrow' || tier === 'ultra-narrow' ? 10 : 14)),
    overflowSize: useIslands ? 24 : (useSideRail ? 22 : 24),
    separatorSize: 3 + toolGap,
    alwaysShowOverflow: false,
  });
  const overflowToolSet = new Set<ToolbarToolId>(overflowToolIds);
  const canOpenSearchTakeover = collapsedSearch || overflowToolSet.has('search');

  useEffect(() => {
    if (!canOpenSearchTakeover && searchOpen) setSearchOpen(false);
  }, [canOpenSearchTakeover, searchOpen]);

  useEffect(() => {
    if (canOpenSearchTakeover && searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [canOpenSearchTakeover, searchOpen]);

  const closeSearchTakeover = (opts: { clear?: boolean; restoreFocus?: boolean } = {}) => {
    if (opts.clear) onSearchChange('');
    setSearchOpen(false);
    if (opts.restoreFocus) {
      queueMicrotask(() => searchTriggerRef.current?.focus());
    }
  };

  const viewMenuContent = (
    <DropdownMenu.RadioGroup
      value={view}
      onValueChange={(value) => onViewChange(toTreeView(value))}
    >
      {VIEW_OPTIONS.map((option) => (
        <DropdownMenu.RadioItem
          key={option.value}
          value={option.value}
          className="ctx-item ctx-item-toggle noggin-view-menu-item"
          aria-label={option.label}
        >
          <span className="ctx-icon" aria-hidden="true">
            <span className="ctx-icon-tick" />
          </span>
          <span className="ctx-icon" aria-hidden="true">
            <Icon name={option.icon} />
          </span>
          <span className="noggin-view-menu-text">
            <span className="noggin-view-menu-label">{option.label}</span>
            <span className="noggin-view-menu-desc">{option.description}</span>
          </span>
        </DropdownMenu.RadioItem>
      ))}
    </DropdownMenu.RadioGroup>
  );

  const viewDropdown = (
    <DropdownMenu.Root key="view">
      <DropdownMenu.Trigger asChild>
        <Toolbar.Button
          className={cn(
            'noggin-tree-toolbar-toggle noggin-tree-view-dropdown-btn',
            !showViewLabel && 'noggin-tree-toolbar-icon-btn',
          )}
          aria-label={`View: ${activeView.label}`}
          title={`View: ${activeView.label} — ${activeView.title}`}
        >
          <Icon name={activeView.icon} />
          {showViewLabel && <span className="noggin-tree-view-label">{activeView.label}</span>}
        </Toolbar.Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="ctx-menu noggin-view-menu"
          side={useSideRail ? 'left' : 'bottom'}
          align="start"
          sideOffset={useSideRail ? 6 : 4}
          collisionPadding={8}
          onKeyDown={(event) => { event.stopPropagation(); }}
        >
          {viewMenuContent}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );

  const renderToolBody = (iconName: string, label: string, hint?: string, badge?: ReactNode) => (
    useIslands ? (
      <>
        <span className="noggin-tools-island-meta">
          <span className="noggin-tools-island-meta-inner">
            <span className="noggin-palette-label">{label}</span>
            {hint && <span className="noggin-palette-hint">{hint}</span>}
          </span>
        </span>
        <span className="noggin-palette-icon" aria-hidden="true">
          <Icon name={iconName} />
          {badge}
        </span>
      </>
    ) : (
      <>
        <Icon name={iconName} />
        {badge}
      </>
    )
  );

  const searchControl = collapsedSearch ? (
    <Toolbar.Button
      key="search"
      ref={searchTriggerRef}
      className={cn(
        'noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn noggin-tree-search-trigger',
        useIslands && 'noggin-tools-island-btn',
      )}
      data-active={search || (verticalRightTools && searchOpen) ? 'true' : undefined}
      aria-label={search ? `Search items: ${search}` : 'Search items'}
      title={search ? `Filtering by "${search}" — click to edit` : 'Search title, key, or path'}
      onMouseDown={(event) => {
        if (verticalRightTools && searchOpen) event.preventDefault();
      }}
      onClick={(event) => {
        const nextOpen = verticalRightTools ? !searchOpen : true;
        setSearchOpen(nextOpen);
        if (useIslands && !nextOpen && event.detail > 0) {
          event.currentTarget.blur();
        }
      }}
    >
      {renderToolBody(
        'search',
        'Search',
        search.trim() ? search.trim() : undefined,
        search ? <span className="noggin-tree-search-dot" aria-hidden="true" /> : null,
      )}
    </Toolbar.Button>
  ) : (
    <div key="search" className="noggin-tree-search-wrap">
      <Icon name="search" className="noggin-tree-search-icon" />
      <input
        ref={searchInputRef}
        type="search"
        className="noggin-tree-search"
        aria-label="Search items"
        placeholder={placeholder}
        title="Search title, key, or path"
        value={search}
        onChange={(event) => onSearchChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape') {
            event.preventDefault();
            onSearchChange('');
          }
        }}
      />
      {search && (
        <button
          type="button"
          className="noggin-tree-search-clear"
          aria-label="Clear search"
          title="Clear search (Esc)"
          onMouseDown={(event) => { event.preventDefault(); }}
          onClick={() => {
            onSearchChange('');
            searchInputRef.current?.focus();
          }}
        >
          <Icon name="close" />
        </button>
      )}
    </div>
  );

  const activeTitlePrefixOption = ROW_LABEL_OPTIONS.find((option) => option.value === titlePrefix) ?? ROW_LABEL_OPTIONS[0]!;

  const titlePrefixDropdown = onTitlePrefixChange ? (
    <DropdownMenu.Root
      key="titlePrefix"
      open={titlePrefixMenuOpen}
      onOpenChange={setTitlePrefixMenuOpen}
    >
      <DropdownMenu.Trigger asChild>
        <Toolbar.Button
          className={cn(
            'noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn',
            useIslands && 'noggin-tools-island-btn',
          )}
          aria-label={`Title prefix: ${activeTitlePrefixOption.label}`}
          title={`Title prefix: ${activeTitlePrefixOption.label} — choose what appears before each item title`}
        >
          {renderToolBody('list-ordered', 'Title prefix', activeTitlePrefixOption.label)}
        </Toolbar.Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="ctx-menu noggin-view-menu noggin-title-prefix-menu"
          side={verticalRightTools ? 'left' : 'bottom'}
          align="start"
          sideOffset={useIslands ? 8 : (useSideRail ? 6 : 4)}
          collisionPadding={8}
          onKeyDown={(event) => { event.stopPropagation(); }}
        >
          <DropdownMenu.Label className="ctx-header">Title prefix</DropdownMenu.Label>
          <DropdownMenu.RadioGroup
            value={titlePrefix}
            onValueChange={(value) => onTitlePrefixChange(toTreeRowLabel(value))}
          >
            {ROW_LABEL_OPTIONS.map((option) => (
              <DropdownMenu.RadioItem
                key={option.value}
                value={option.value}
                className="ctx-item ctx-item-toggle noggin-view-menu-item"
                aria-label={option.label}
              >
                <span className="ctx-icon" aria-hidden="true">
                  <span className="ctx-icon-tick" />
                </span>
                <span className="noggin-view-menu-text">
                  <span className="noggin-view-menu-label">{option.label}</span>
                  <span className="noggin-view-menu-desc">{option.description}</span>
                </span>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  ) : null;

  const renderVisibleTool = (id: ToolbarToolId): ReactNode => {
    switch (id) {
      case 'skills':
        return paneTools?.skillsButton ? <Fragment key="skills">{paneTools.skillsButton}</Fragment> : null;
      case 'view':
        return viewDropdown;
      case 'search':
        return searchControl;
      case 'titlePrefix':
        return titlePrefixDropdown;
      case 'instructions':
        return paneTools?.instructionsButton ? <Fragment key="instructions">{paneTools.instructionsButton}</Fragment> : null;
      case 'expandAll':
        return onExpandAll ? (
          <Toolbar.Button
            key="expandAll"
            className={cn(
              'noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn',
              useIslands && 'noggin-tools-island-btn',
            )}
            disabled={Boolean(search.trim())}
            aria-label="Expand all"
            title={search.trim() ? 'Clear search to expand all branches' : 'Expand every branch in the tree'}
            onClick={(event) => {
              onExpandAll();
              if (useIslands && event.detail > 0) event.currentTarget.blur();
            }}
          >
            {renderToolBody('expand-all', 'Expand all')}
          </Toolbar.Button>
        ) : null;
      case 'collapseAll':
        return onCollapseAll ? (
          <Toolbar.Button
            key="collapseAll"
            className={cn(
              'noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn',
              useIslands && 'noggin-tools-island-btn',
            )}
            disabled={Boolean(search.trim())}
            aria-label="Collapse all"
            title={search.trim() ? 'Clear search to collapse all branches' : 'Collapse every branch in the tree'}
            onClick={(event) => {
              onCollapseAll();
              if (useIslands && event.detail > 0) event.currentTarget.blur();
            }}
          >
            {renderToolBody('collapse-all', 'Collapse all')}
          </Toolbar.Button>
        ) : null;
      case 'wordWrap':
        return onWordWrapChange ? (
          <Toolbar.Button
            key="wordWrap"
            className={cn(
              'noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn',
              useIslands && 'noggin-tools-island-btn',
            )}
            data-active={wordWrap ? 'true' : undefined}
            aria-pressed={wordWrap}
            aria-label="Word wrap"
            title={wordWrap
              ? 'Word wrap: On — click to clip titles to one line'
              : 'Word wrap — wrap long titles onto multiple lines'}
            onClick={(event) => {
              onWordWrapChange(!wordWrap);
              if (useIslands && event.detail > 0) event.currentTarget.blur();
            }}
          >
            {renderToolBody('word-wrap', 'Word wrap', wordWrap ? 'On' : undefined)}
          </Toolbar.Button>
        ) : null;
      case 'foldNow':
        return onFoldDetailsNow ? (
          <Toolbar.Button
            key="foldNow"
            className={cn(
              'noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn',
              useIslands && 'noggin-tools-island-btn',
            )}
            disabled={Boolean(search.trim())}
            aria-label="Fold now"
            title={search.trim()
              ? 'Clear search to fold matching detail branches'
              : 'Fold all done, paused, and waiting branches whose descendants share the same state'}
            onClick={(event) => {
              onFoldDetailsNow();
              if (useIslands && event.detail > 0) event.currentTarget.blur();
            }}
          >
            {renderToolBody('fold', 'Fold now')}
          </Toolbar.Button>
        ) : null;
      case 'autoFold':
        return onAutoFoldChange ? (
          <Toolbar.Button
            key="autoFold"
            className={cn(
              'noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn',
              useIslands && 'noggin-tools-island-btn',
            )}
            data-active={autoFold ? 'true' : undefined}
            aria-pressed={autoFold}
            aria-label="Automatically fold"
            title={autoFold
              ? 'Automatically fold: On — click to turn off'
              : 'Automatically fold done, paused, and waiting branches whose descendants all share the same state'}
            onClick={(event) => {
              onAutoFoldChange(!autoFold);
              if (useIslands && event.detail > 0) event.currentTarget.blur();
            }}
          >
            {renderToolBody('wand', 'Auto-fold', autoFold ? 'On' : undefined)}
          </Toolbar.Button>
        ) : null;
      default: {
        const entry = paneEntryByToolId.get(id);
        if (!entry) return null;
        return (
          <Toolbar.Button
            key={id}
            className={cn(
              'noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn',
              useIslands && 'noggin-tools-island-btn',
            )}
            disabled={entry.disabled}
            aria-label={entry.label}
            title={entry.label}
            onClick={(event) => {
              entry.onClick();
              if (useIslands && event.detail > 0) event.currentTarget.blur();
            }}
          >
            {entry.icon
              ? renderToolBody(entry.icon, entry.label)
              : <span className="noggin-palette-label">{entry.label}</span>}
          </Toolbar.Button>
        );
      }
    }
  };

  const buildOverflowToolEntry = (id: ToolbarToolId): TreeContextMenuEntry | null => {
    switch (id) {
      case 'skills': {
        const entries = paneTools?.skillMenuEntries ?? [];
        if (entries.length === 0) return null;
        return {
          kind: 'submenu',
          key: 'skills',
          pinId: 'toolbar:skills',
          label: 'Skills',
          icon: 'sparkle',
          contentClassName: 'noggin-skill-menu',
          entries,
        };
      }
      case 'view':
        return {
          kind: 'submenu',
          key: 'view',
          pinId: 'toolbar:view',
          label: 'View',
          icon: activeView.icon,
          hint: activeView.label,
          contentClassName: 'noggin-view-menu',
          entries: VIEW_OPTIONS.map((option) => ({
            kind: 'radio',
            key: `view:${option.value}`,
            label: option.label,
            icon: option.icon,
            description: option.description,
            groupKey: 'toolbar-view',
            value: option.value,
            groupValue: view,
            onSelectValue: (value) => onViewChange(toTreeView(value)),
          })),
        };
      case 'search':
        return {
          kind: 'item',
          key: 'search',
          label: search ? `Search: ${search}` : 'Search\u2026',
          icon: 'search',
          title: search ? `Filtering by "${search}" — click to edit` : 'Search title, key, or path',
          onClick: () => { setSearchOpen(true); },
        };
      case 'titlePrefix':
        return onTitlePrefixChange
          ? {
              kind: 'submenu',
              key: 'titlePrefix',
              pinId: 'toolbar:titlePrefix',
              label: 'Title prefix',
              icon: 'list-ordered',
              hint: activeTitlePrefixOption.label,
              contentClassName: 'noggin-view-menu noggin-title-prefix-menu',
              entries: ROW_LABEL_OPTIONS.map((option) => ({
                kind: 'radio',
                key: `titlePrefix:${option.value}`,
                label: option.label,
                description: option.description,
                groupKey: 'toolbar-title-prefix',
                value: option.value,
                groupValue: titlePrefix,
                onSelectValue: (value) => onTitlePrefixChange(toTreeRowLabel(value)),
              })),
            }
          : null;
      case 'instructions':
        return paneTools?.onOpenInstructions
          ? {
              kind: 'item',
              key: 'instructions',
              label: 'Instructions for agents',
              icon: 'book',
              hint: paneTools.hasInstructions ? 'Set' : undefined,
              disabled: paneTools.instructionsDisabled,
              onClick: () => { paneTools.onOpenInstructions?.(); },
            }
          : null;
      case 'expandAll':
        return onExpandAll
          ? {
              kind: 'item',
              key: 'expandAll',
              label: 'Expand all',
              icon: 'expand-all',
              disabled: Boolean(search.trim()),
              title: search.trim()
                ? 'Clear search to expand all branches'
                : 'Expand every branch in the tree',
              onClick: () => { onExpandAll(); },
            }
          : null;
      case 'collapseAll':
        return onCollapseAll
          ? {
              kind: 'item',
              key: 'collapseAll',
              label: 'Collapse all',
              icon: 'collapse-all',
              disabled: Boolean(search.trim()),
              title: search.trim()
                ? 'Clear search to collapse all branches'
                : 'Collapse every branch in the tree',
              onClick: () => { onCollapseAll(); },
            }
          : null;
      case 'wordWrap':
        return onWordWrapChange
          ? {
              kind: 'checkbox',
              key: 'wordWrap',
              label: 'Word wrap',
              icon: 'word-wrap',
              checked: wordWrap,
              title: 'Wrap long item titles onto multiple lines instead of clipping them',
              onCheckedChange: (nextChecked) => { onWordWrapChange(Boolean(nextChecked)); },
            }
          : null;
      case 'foldNow':
        return onFoldDetailsNow
          ? {
              kind: 'item',
              key: 'foldNow',
              label: 'Fold now',
              icon: 'fold',
              disabled: Boolean(search.trim()),
              title: search.trim()
                ? 'Clear search to fold matching detail branches'
                : 'Fold all done, paused, and waiting branches whose descendants share the same state',
              onClick: () => { onFoldDetailsNow(); },
            }
          : null;
      case 'autoFold':
        return onAutoFoldChange
          ? {
              kind: 'checkbox',
              key: 'autoFold',
              label: 'Automatically fold',
              icon: 'wand',
              checked: autoFold,
              title: 'Automatically fold done, paused, and waiting branches whose descendants all share the same state',
              onCheckedChange: (nextChecked) => { onAutoFoldChange(Boolean(nextChecked)); },
            }
          : null;
      default:
        return null;
    }
  };

  const overflowNonPaneIds = overflowToolIds.filter((id) => !id.startsWith('pane:'));
  const overflowPaneKeys = new Set(
    overflowToolIds
      .filter((id) => id.startsWith('pane:'))
      .map((id) => id.slice('pane:'.length)),
  );
  // Preserve separators between overflowed pane actions while stripping leading/trailing/duplicate ones.
  const overflowPaneEntries = (() => {
    if (overflowPaneKeys.size === 0) return [];
    const kept = paneEntries.filter((entry) => entry.kind !== 'item' || overflowPaneKeys.has(entry.key));
    const cleaned: typeof paneEntries = [];
    for (const entry of kept) {
      if (entry.kind === 'separator') {
        if (cleaned.length === 0 || cleaned[cleaned.length - 1]!.kind === 'separator') continue;
      }
      cleaned.push(entry);
    }
    while (cleaned.length > 0 && cleaned[cleaned.length - 1]!.kind === 'separator') cleaned.pop();
    return cleaned;
  })();

  const overflowMenuEntries = (() => {
    const out: TreeContextMenuEntry[] = [];
    let lastGroup: number | undefined;
    for (const id of overflowNonPaneIds) {
      const built = buildOverflowToolEntry(id);
      if (!built) continue;
      const g = toolGroupById.get(id);
      if (lastGroup !== undefined && g !== lastGroup) {
        out.push({ kind: 'separator', key: `sep-before-${id}` });
      }
      out.push(built);
      lastGroup = g;
    }
    if (overflowPaneEntries.length > 0) {
      if (out.length > 0) out.push({ kind: 'separator', key: 'sep-before-pane' });
      out.push(...overflowPaneEntries);
    }
    return out;
  })();

  const overflowMenuRef = useRef<HTMLDivElement | null>(null);
  const overflowHasActiveState = overflowToolSet.has('search') && Boolean(search.trim());

  const rightControls = (
    <>
      {visibleToolIds.map((id, idx) => {
        const prevId = idx > 0 ? visibleToolIds[idx - 1] : undefined;
        const needSep = prevId !== undefined && toolGroupById.get(prevId) !== toolGroupById.get(id);
        return (
          <Fragment key={id}>
            {needSep && <Toolbar.Separator className="noggin-tree-tool-sep" />}
            {renderVisibleTool(id)}
          </Fragment>
        );
      })}
      {showOverflowButton && (
        <DropdownMenu.Root
          open={overflowMenuOpen}
          onOpenChange={setOverflowMenuOpen}
        >
          <DropdownMenu.Trigger asChild>
            <Toolbar.Button
              className={cn(
                'noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn noggin-tree-more-btn',
                useIslands && 'noggin-tools-island-btn',
              )}
              aria-label={paneTools ? `More actions (${paneTools.paneLabel})` : 'More actions'}
              title="More actions"
            >
              {renderToolBody(
                'ellipsis',
                'More',
                undefined,
                overflowHasActiveState ? <span className="noggin-tree-more-dot" aria-hidden="true" /> : null,
              )}
            </Toolbar.Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              ref={overflowMenuRef}
              className="ctx-menu"
              side={verticalRightTools ? 'left' : 'bottom'}
              align="end"
              sideOffset={useIslands ? 8 : (useSideRail ? 6 : 4)}
              collisionPadding={8}
              onKeyDown={(event) => { event.stopPropagation(); }}
            >
              <MenuEntries entries={overflowMenuEntries} reserveCheckColumn menuRef={overflowMenuRef} />
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      )}
    </>
  );

  const topToolbar = (
    <Toolbar.Root
      ref={rootRef}
      className={cn(
        'noggin-tree-toolbar',
        hasCrown && 'noggin-tree-toolbar--has-crown',
        hasRightRail && 'noggin-tree-toolbar--has-right-rail',
        useSideRail && 'noggin-tree-toolbar--side-rail',
      )}
      data-tier={tier}
      data-rail={useSideRail ? 'right' : undefined}
      data-right-rail={hasRightRail ? 'true' : undefined}
      aria-label="View options"
    >
      {canOpenSearchTakeover && searchOpen ? (
        <div
          className="noggin-tree-toolbar-tab noggin-tree-toolbar-search-takeover"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setSearchOpen(false);
            }
          }}
        >
          <div className="noggin-tree-search-wrap">
            <Icon name="search" className="noggin-tree-search-icon" />
            <input
              ref={searchInputRef}
              type="search"
              className="noggin-tree-search"
              aria-label="Search items"
              placeholder={placeholder}
              title="Search title, key, or path"
              value={search}
              onChange={(event) => onSearchChange(event.currentTarget.value)}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Escape') {
                  event.preventDefault();
                  closeSearchTakeover({ clear: true, restoreFocus: true });
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  closeSearchTakeover({ restoreFocus: true });
                }
              }}
            />
            <button
              type="button"
              className="noggin-tree-search-clear"
              aria-label={search ? 'Clear search' : 'Close search'}
              title={search ? 'Clear search (Esc)' : 'Close search (Esc)'}
              onMouseDown={(event) => { event.preventDefault(); }}
              onClick={() => closeSearchTakeover({ clear: true, restoreFocus: true })}
            >
              <Icon name="close" />
            </button>
          </div>
        </div>
      ) : (
        <>
          {hasCrown && (
            <div
              ref={leftRef}
              className="noggin-tree-toolbar-tab noggin-tree-toolbar-left noggin-tree-toolbar-left--crown"
              style={!collaboratorsBelow && minCrownWidth !== null ? { minWidth: `${minCrownWidth}px` } : undefined}
            >
              {paneTools?.crown}
            </div>
          )}
          {hasCollaborators && noggin && !collaboratorsBelow && (
            <div
              ref={middleRef}
              className="noggin-tree-toolbar-tab noggin-tree-toolbar-middle"
              data-label-mode={collaboratorLabelMode}
              data-icons-only={collaboratorLabelMode === 'none' ? 'true' : undefined}
            >
              <NogginCollaborators
                noggin={noggin}
                activity={activity}
                workflowRuns={workflowRuns}
                workflowActions={workflowActions}
                variant="tab"
                labelMode={collaboratorLabelMode}
                maxLabelWidth={collaboratorMaxLabelWidth}
                selectedIds={selectedCollaborators}
                onToggleCollaborator={onToggleCollaborator}
                onArchiveCollaborator={onArchiveCollaborator}
                onSelectItem={onSelectItem}
              />
            </div>
          )}
          {!useSideRail && (
            <div ref={rightRef} className="noggin-tree-toolbar-tab noggin-tree-toolbar-right">
              {rightControls}
            </div>
          )}
        </>
      )}
    </Toolbar.Root>
  );

  const collaboratorsSubrow = collaboratorsBelow && hasCollaborators && noggin ? (
    <div
      ref={middleRef}
      className="noggin-tree-collab-subrow"
      data-label-mode={collaboratorLabelMode}
      data-icons-only={collaboratorLabelMode === 'none' ? 'true' : undefined}
      data-wrap={collaboratorsWrap ? 'true' : undefined}
    >
      <NogginCollaborators
        noggin={noggin}
        activity={activity}
        workflowRuns={workflowRuns}
        workflowActions={workflowActions}
        variant="tab"
        labelMode={collaboratorLabelMode}
        maxLabelWidth={collaboratorMaxLabelWidth}
        selectedIds={selectedCollaborators}
        onToggleCollaborator={onToggleCollaborator}
        onArchiveCollaborator={onArchiveCollaborator}
        onSelectItem={onSelectItem}
      />
    </div>
  ) : null;

  if (useIslands) {
    return (
      <div
        ref={rootRef}
        className="noggin-studio-stage"
        data-right-rail={hasRightRail ? 'true' : undefined}
      >
        <div ref={studioMiddleRef} className="noggin-studio-middle">
          {viewConnectorPath && (
            <svg
              className={cn('noggin-view-connector', viewsExpanded && 'is-hidden')}
              aria-hidden="true"
            >
              <path d={viewConnectorPath} />
            </svg>
          )}
          <div className="noggin-studio-col-left">
            <ViewLensIsland
              view={view}
              onViewChange={onViewChange}
              options={VIEW_OPTIONS}
              onExpandedChange={setViewsExpanded}
            />
            {paneTools?.globalSettingsPalette}
          </div>
          <div className="noggin-studio-center">
            <header className="noggin-view-header" data-view={activeView.value}>
              <span ref={viewTitleRef} className="noggin-view-header-name">{activeView.label}</span>
              <p className="noggin-view-header-desc">{activeView.description}</p>
            </header>
            {searchOpen && (
              <div
                className="noggin-studio-search-bar"
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setSearchOpen(false);
                  }
                }}
              >
                <div className="noggin-tree-search-wrap">
                  <Icon name="search" className="noggin-tree-search-icon" />
                  <input
                    ref={searchInputRef}
                    type="search"
                    className="noggin-tree-search"
                    aria-label="Search items"
                    placeholder="Search title, key, or path"
                    title="Search title, key, or path"
                    value={search}
                    onChange={(event) => onSearchChange(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      event.stopPropagation();
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        closeSearchTakeover({ clear: true, restoreFocus: true });
                      } else if (event.key === 'Enter') {
                        event.preventDefault();
                        closeSearchTakeover({ restoreFocus: true });
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="noggin-tree-search-clear"
                    aria-label={search ? 'Clear search' : 'Close search'}
                    title={search ? 'Clear search (Esc)' : 'Close search (Esc)'}
                    onMouseDown={(event) => { event.preventDefault(); }}
                    onClick={() => closeSearchTakeover({ clear: true, restoreFocus: true })}
                  >
                    <Icon name="close" />
                  </button>
                </div>
              </div>
            )}
            {children}
          </div>
          <div
            ref={railSlotRef}
            className="noggin-studio-col-right"
          >
            <div className="noggin-studio-col-right-stack">
              <Toolbar.Root
                ref={rightRef}
                orientation="vertical"
                className={cn(
                  'noggin-island',
                  'noggin-island--vertical',
                  'noggin-palette',
                  'noggin-palette--right',
                  'noggin-tools-island',
                  toolsPalette.expanded && 'is-expanded',
                )}
                data-expanded={toolsPalette.expanded ? 'true' : undefined}
                data-rail="right"
                aria-label="Pane tools"
                {...toolsPalette.containerProps}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && toolsPalette.expanded) {
                    event.stopPropagation();
                    event.preventDefault();
                    toolsPalette.collapseNow();
                    (document.activeElement as HTMLElement | null)?.blur?.();
                  }
                }}
              >
                {rightControls}
              </Toolbar.Root>
              {showStateRail && (
                <StateVisibilityRail
                  variant="island"
                  hiddenStates={hiddenStates}
                  onHiddenStatesChange={onHiddenStatesChange}
                  stateCounts={stateCounts}
                  onPeekStateChange={onPeekStateChange}
                  setMode={setHiddenStateMode}
                />
              )}
            </div>
          </div>
        </div>
        {hasCollaborators && noggin && (
          <div
            ref={middleRef}
            className="noggin-studio-collab-dock"
            data-label-mode={collaboratorLabelMode}
            data-icons-only={collaboratorLabelMode === 'none' ? 'true' : undefined}
            data-wrap={collaboratorsWrap ? 'true' : undefined}
          >
            <NogginCollaborators
              noggin={noggin}
              activity={activity}
              workflowRuns={workflowRuns}
              workflowActions={workflowActions}
              variant="tab"
              popoverSide="top"
              labelMode={collaboratorLabelMode}
              maxLabelWidth={collaboratorMaxLabelWidth}
              selectedIds={selectedCollaborators}
              onToggleCollaborator={onToggleCollaborator}
              onArchiveCollaborator={onArchiveCollaborator}
              onSelectItem={onSelectItem}
            />
          </div>
        )}
      </div>
    );
  }

  if (!children) {
    return topToolbar;
  }

  return (
    <>
      {topToolbar}
      <div className="noggin-tree-rail-stage">
        <div className="noggin-tree-body-col">
          {collaboratorsSubrow}
          {children}
        </div>
        {hasRightRail && (
          <div
            ref={railSlotRef}
            className="noggin-tree-side-rail-slot"
          >
            <div className="noggin-tree-side-rail-stack">
              {useSideRail && (
                <Toolbar.Root
                  ref={rightRef}
                  orientation="vertical"
                  className="noggin-tree-toolbar-tab noggin-tree-toolbar-right noggin-tree-side-rail"
                  data-rail="right"
                  aria-label="Pane tools"
                >
                  {rightControls}
                </Toolbar.Root>
              )}
              {showStateRail && (
                <StateVisibilityRail
                  hiddenStates={hiddenStates}
                  onHiddenStatesChange={onHiddenStatesChange}
                  stateCounts={stateCounts}
                  onPeekStateChange={onPeekStateChange}
                  setMode={setHiddenStateMode}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
