// The bar above the tree that holds its view options. Internal to
// NogginTree. Radix Toolbar manages arrow-key movement between buttons;
// the search input keeps normal text-editing keys.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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
import type { NogginWorkflowActions, NogginWorkflowRun } from '../types';
import { collaboratorDisplayName, nextPresenceChangeMs, type ItemActivity } from '../activity';
import {
  chooseToolbarTierAndLayout,
  solveCollaboratorLayout,
  type CollaboratorChipInput,
  type CollaboratorLabelMode,
} from './collaboratorLayout';
import { parseHiddenStates, type HiddenStateEntry, type StateHideMode } from './collaboratorFilter';
import { StateGlyph, STATE_NAME, type ItemState } from './StateGlyph';
import { renderRadixDropdownItem } from './TreeContextMenuView';
import { useNogginPaneTools } from './paneToolsContext';

/** States in the order their filter buttons appear. */
const FILTER_STATES: readonly ItemState[] = ['draft', 'ready', 'in_progress', 'done', 'paused', 'waiting', 'archived'];

/** What each tree row shows before its title. */
export type TreeRowLabel = 'none' | 'position' | 'path' | 'key';

const ROW_LABEL_OPTIONS: ReadonlyArray<{ value: TreeRowLabel; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'position', label: 'Position' },
  { value: 'path', label: 'Path' },
  { value: 'key', label: 'Key' },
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

function formatHiddenStateLabel(entry: HiddenStateEntry): string {
  if (entry.endsWith(':branch')) {
    const state = entry.slice(0, -':branch'.length) as ItemState;
    return `${STATE_NAME[state].toLowerCase()} (branch)`;
  }
  return STATE_NAME[entry as ItemState].toLowerCase();
}

/** The orientation summary, outline, state groups, recent changes (Pulse), or read-only document. */
export type TreeView = 'orient' | 'natural' | 'flow' | 'timeline' | 'markdown';

const VIEW_OPTIONS: ReadonlyArray<{
  value: TreeView;
  label: string;
  icon: string;
  title: string;
  description: string;
}> = [
  { value: 'orient',   label: 'Orient',   icon: 'compass',   title: 'Quick orientation summary',          description: 'Summary of active, next, and paused work' },
  { value: 'natural',  label: 'Natural',  icon: 'list-tree', title: "Show the item's place in the tree",  description: 'Items in tree hierarchy' },
  { value: 'flow',     label: 'Flow',     icon: 'layers',    title: 'Group items by state',               description: 'Group items by state' },
  { value: 'timeline', label: 'Pulse',    icon: 'pulse',     title: 'Show recent changes',                description: 'Recent activity and changes' },
  { value: 'markdown', label: 'Markdown', icon: 'markdown',  title: 'Read the entire noggin as a document', description: 'Read-only document view' },
];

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

// Conservative initial left+right+gaps pixel estimates before a tier is measured.
const ESTIMATED_TIER_CHROME: Record<ToolbarTier, number> = {
  wide: 400,
  standard: 340,
  compact: 245,
  narrow: 158,
  'ultra-narrow': 138,
};

let measureCtx: CanvasRenderingContext2D | null | undefined;
function measureChipLabelWidth(text: string, fontFamily: string): number {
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
    measureCtx.font = `500 10px ${fontFamily || 'sans-serif'}`;
    return Math.ceil(measureCtx.measureText(text).width) + 2;
  }
  return Math.ceil(text.length * 6);
}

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

// Minimum vertical slot height for 6 normal-density rail buttons + 8px top / 6px bottom offset.
const SIDE_RAIL_COMPACT_HEIGHT = 156;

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
  hiddenStates,
  onHiddenStatesChange,
  autoFold = false,
  onAutoFoldChange,
  onFoldDetailsNow,
  onExpandAll,
  onCollapseAll,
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
  /** States whose items (or whole branches) are filtered out of the tree. */
  hiddenStates: readonly HiddenStateEntry[];
  onHiddenStatesChange: (hidden: HiddenStateEntry[]) => void;
  /** Whether done/paused/waiting subtrees with uniform descendants auto-fold. */
  autoFold?: boolean;
  onAutoFoldChange?: (autoFold: boolean) => void;
  /** Fold all currently foldable branches immediately and clear pinned-open overrides. */
  onFoldDetailsNow?: () => void;
  /** Expand every branch in the tree. */
  onExpandAll?: () => void;
  /** Collapse every branch in the tree. */
  onCollapseAll?: () => void;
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
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const [toolbarWidth, setToolbarWidth] = useState(0);
  const [railCompact, setRailCompact] = useState(false);
  const [tierOverride, setTierOverride] = useState<ToolbarTier | null>(null);
  const [collaboratorLabelMode, setCollaboratorLabelMode] = useState<CollaboratorLabelMode>('all');
  const [collaboratorMaxLabelWidth, setCollaboratorMaxLabelWidth] = useState<number | null>(null);
  const [collaboratorSig, setCollaboratorSig] = useState<string>(() =>
    collaboratorSignature(noggin?.collaborators),
  );
  const [presenceNow, setPresenceNow] = useState(() => Date.now());
  const [searchOpen, setSearchOpen] = useState(false);
  const measuredChromeRef = useRef<Map<string, number>>(new Map());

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
      const wait = nextPresenceChangeMs(c.lastSeenAt, presenceNow);
      if (wait !== null && (soonest === null || wait < soonest)) soonest = wait;
    }
    if (soonest === null) return;
    const timer = setTimeout(() => setPresenceNow(Date.now()), soonest);
    return () => clearTimeout(timer);
  }, [noggin, collaboratorSig, presenceNow]);

  const workflowSig = workflowRuns && workflowRuns.length > 0
    ? workflowRuns
        .filter((r) => !r.archived)
        .map((r) => `${r.runId}:${r.status}:${r.unread ? '1' : '0'}:${r.updatedAt}`)
        .join('|')
    : '';
  const hasCollaborators = collaboratorSig.length > 0 || workflowSig.length > 0;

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
  const useSideRail = Boolean(children) && shouldUseSideRail(effectiveRootWidth, { hasCrown, hasCollaborators });

  useLayoutEffect(() => {
    if (!useSideRail) {
      setRailCompact(false);
      return;
    }
    const slot = railSlotRef.current;
    if (!slot) return;
    const check = (height: number) => {
      const next = height > 0 && height < SIDE_RAIL_COMPACT_HEIGHT;
      setRailCompact((prev) => (prev === next ? prev : next));
    };
    check(slot.getBoundingClientRect().height);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (!entry) return;
      const h = entry.borderBoxSize?.[0]?.blockSize ?? slot.getBoundingClientRect().height;
      check(h);
    });
    observer.observe(slot);
    return () => observer.disconnect();
  }, [useSideRail]);

  const baseTier = useSideRail
    ? (effectiveRootWidth < 280 ? 'ultra-narrow' : 'narrow')
    : toolbarTierForWidth(toolbarWidth, extraPaneChrome);
  const tier: ToolbarTier = !useSideRail && hasCollaborators && tierOverride
    && TIER_ORDER.indexOf(tierOverride) > TIER_ORDER.indexOf(baseTier)
    ? tierOverride
    : baseTier;

  const collapsedSearch = useSideRail || tier === 'compact' || tier === 'narrow' || tier === 'ultra-narrow';
  const showViewLabel = !useSideRail && (tier === 'wide' || tier === 'standard' || tier === 'compact');
  const showHideLabel = showViewLabel;
  const { hiddenItems, hiddenBranches } = parseHiddenStates(hiddenStates);
  const hiddenStateCount = new Set([...hiddenItems, ...hiddenBranches]).size;
  const activeView = VIEW_OPTIONS.find((option) => option.value === view) ?? VIEW_OPTIONS[0]!;
  const hasFoldSection = view === 'natural' && Boolean(onAutoFoldChange || onFoldDetailsNow);
  const hasExpandSection = view !== 'timeline' && view !== 'markdown' && view !== 'orient'
    && Boolean(onExpandAll || onCollapseAll);
  const paneEntries = paneTools ? paneTools.buildPaneMenuEntries() : [];
  const hasPaneSection = paneEntries.length > 0;
  const hasMoreActions = hasFoldSection || hasExpandSection || hasPaneSection;
  const placeholder = tier === 'wide' || (collapsedSearch && searchOpen && tier !== 'ultra-narrow')
    ? 'Search title, key, or path'
    : 'Search';

  const selectedSig = selectedCollaborators && selectedCollaborators.size > 0
    ? [...selectedCollaborators].sort().join('|')
    : '';

  // Fit the middle collaborators tab between the left and right tabs on one
  // line: water-fill label widths to preserve collaborator names, compact
  // static toolbar chrome before dropping labels, and keep selected filter
  // labels visible when unselected chips must go icon-only.
  useLayoutEffect(() => {
    if (!hasCollaborators || !noggin) {
      if (tierOverride !== null) setTierOverride(null);
      if (collaboratorLabelMode !== 'all') setCollaboratorLabelMode('all');
      if (collaboratorMaxLabelWidth !== null) setCollaboratorMaxLabelWidth(null);
      return;
    }
    if (toolbarWidth <= 0 || (collapsedSearch && searchOpen)) return;

    const leftEl = leftRef.current;
    const middleEl = middleRef.current;
    const rightEl = rightRef.current;
    if (!middleEl || (!useSideRail && !rightEl)) return;
    const leftWidth = leftEl?.offsetWidth ?? 0;
    const rightWidth = useSideRail ? 0 : (rightEl?.offsetWidth ?? 0);
    if (!useSideRail && leftWidth === 0 && rightWidth === 0) return;

    const cs = window.getComputedStyle(middleEl);
    const tabChrome = (parseFloat(cs.paddingLeft) || 0)
      + (parseFloat(cs.paddingRight) || 0)
      + (parseFloat(cs.borderLeftWidth) || 0)
      + (parseFloat(cs.borderRightWidth) || 0);
    const badgeFlag = hiddenStateCount > 0 ? '1' : '0';
    const moreFlag = hasMoreActions ? '1' : '0';
    const paneFlag = hasCrown ? '1' : '0';
    const chromeKey = (t: ToolbarTier) => `${badgeFlag}:${moreFlag}:${paneFlag}:${t}`;
    const gapCount = useSideRail ? (leftEl ? 1 : 0) : (leftEl ? 2 : 1);
    const actualChrome = leftWidth + rightWidth + gapCount * TIER_GAP[tier];
    if (!useSideRail) {
      measuredChromeRef.current.set(chromeKey(tier), actualChrome);
    }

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
    );
    const chips: CollaboratorChipInput[] = inline.map(({ collaborator: c }) => {
      const displayName = c.name || collaboratorDisplayName(c.id);
      return {
        id: c.id,
        naturalLabelWidth: measureChipLabelWidth(displayName, fontFamily),
        selected: Boolean(selectedCollaborators?.has(c.id)),
      };
    });
    // Reserve space for the `+N inactive` overflow pill (+ gap) when present.
    // Pill chrome: 13px padding + 2px border + 3px gap + 11px chevron + 7px rounding/font buffer = 36px.
    const overflowReserve = overflow.length > 0
      ? measureChipLabelWidth(`+${overflow.length} inactive`, fontFamily) + 36 + (chips.length > 0 ? 4 : 0)
      : 0;

    if (useSideRail) {
      if (tierOverride !== null) setTierOverride(null);
      const liveAvailable = toolbarWidth - actualChrome - tabChrome - overflowReserve;
      const liveLayout = solveCollaboratorLayout(chips, liveAvailable);
      if (liveLayout.mode !== collaboratorLabelMode) {
        setCollaboratorLabelMode(liveLayout.mode);
      }
      if (liveLayout.maxLabelWidth !== collaboratorMaxLabelWidth) {
        setCollaboratorMaxLabelWidth(liveLayout.maxLabelWidth);
      }
      return;
    }

    const baseIdx = TIER_ORDER.indexOf(baseTier);
    const curIdx = TIER_ORDER.indexOf(tier);
    const candidateTiers = TIER_ORDER.slice(baseIdx);

    const availableForTier = (t: ToolbarTier) => {
      const chromeW = t === tier
        ? actualChrome
        : (measuredChromeRef.current.get(chromeKey(t)) ?? (ESTIMATED_TIER_CHROME[t] + extraPaneChrome));
      // Hysteresis when considering stepping back up to a wider tier.
      const stepUpMargin = TIER_ORDER.indexOf(t) < curIdx ? 8 : 0;
      return toolbarWidth - chromeW - tabChrome - overflowReserve - stepUpMargin;
    };

    const chosen = chooseToolbarTierAndLayout(chips, candidateTiers, availableForTier);
    const nextOverride = chosen.tier === baseTier ? null : chosen.tier;
    if (nextOverride !== tierOverride) {
      setTierOverride(nextOverride);
      return;
    }

    const liveAvailable = toolbarWidth - actualChrome - tabChrome - overflowReserve;
    const liveLayout = solveCollaboratorLayout(chips, liveAvailable);
    if (liveLayout.mode !== collaboratorLabelMode) {
      setCollaboratorLabelMode(liveLayout.mode);
    }
    if (liveLayout.maxLabelWidth !== collaboratorMaxLabelWidth) {
      setCollaboratorMaxLabelWidth(liveLayout.maxLabelWidth);
    }
  }, [
    toolbarWidth,
    useSideRail,
    hasCollaborators,
    noggin,
    activity,
    collaboratorSig,
    workflowSig,
    workflowRuns,
    presenceNow,
    selectedSig,
    selectedCollaborators,
    hiddenStateCount,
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
  ]);

  useEffect(() => {
    if (!collapsedSearch && searchOpen) setSearchOpen(false);
  }, [collapsedSearch, searchOpen]);

  useEffect(() => {
    if (collapsedSearch && searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [collapsedSearch, searchOpen]);

  const closeSearchTakeover = (opts: { clear?: boolean; restoreFocus?: boolean } = {}) => {
    if (opts.clear) onSearchChange('');
    setSearchOpen(false);
    if (opts.restoreFocus) {
      queueMicrotask(() => searchTriggerRef.current?.focus());
    }
  };

  const viewDropdown = (
    <DropdownMenu.Root>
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
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );

  const hideDropdown = (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Toolbar.Button
          className={cn(
            'noggin-tree-toolbar-toggle noggin-tree-hide-btn',
            !showHideLabel && 'noggin-tree-toolbar-icon-btn',
          )}
          aria-label={hiddenStateCount > 0
            ? `Hide (${hiddenStateCount} hidden)`
            : 'Hide'}
          title={hiddenStateCount > 0
            ? `Hide — hiding ${hiddenStates.map(formatHiddenStateLabel).join(', ')}`
            : 'Hide items by state'}
        >
          <Icon name="eye-closed" />
          {showHideLabel && <span className="noggin-tree-hide-label">Hide</span>}
          {hiddenStateCount > 0 && (
            <span className="noggin-tree-hide-count" aria-hidden="true">
              {hiddenStateCount}
            </span>
          )}
        </Toolbar.Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="ctx-menu ctx-menu--hide-states"
          side={useSideRail ? 'left' : 'bottom'}
          align="start"
          sideOffset={useSideRail ? 6 : 4}
          collisionPadding={8}
          onKeyDown={(event) => { event.stopPropagation(); }}
        >
          <DropdownMenu.Label className="ctx-header">Hide states</DropdownMenu.Label>
          {FILTER_STATES.map((state) => {
            const mode: StateHideMode = hiddenBranches.has(state)
              ? 'branch'
              : hiddenItems.has(state)
                ? 'item'
                : 'show';
            const stateName = STATE_NAME[state];
            const stateLower = stateName.toLowerCase();
            return (
              <div key={state} className="ctx-hide-state-row">
                <span className="ctx-hide-state-label">
                  <span className="ctx-icon ctx-icon--state" aria-hidden="true">
                    <span className={cn('noggin-state', state)}>
                      <StateGlyph state={state} size={13} />
                    </span>
                  </span>
                  <span>{stateName}</span>
                </span>
                <div
                  className="ctx-hide-state-seg"
                  role="radiogroup"
                  aria-label={`Hide ${stateName}`}
                >
                  {([
                    { value: 'show', label: 'Show', title: `Show ${stateLower} items` },
                    { value: 'item', label: 'Item', title: `Hide ${stateLower} items` },
                    { value: 'branch', label: 'Branch', title: `Hide ${stateLower} items and their descendants` },
                  ] as const).map((opt) => {
                    const active = mode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={cn(
                          'ctx-hide-state-seg-btn',
                          active && 'is-active',
                          active && opt.value !== 'show' && 'is-hiding',
                        )}
                        title={opt.title}
                        onClick={() => onHiddenStatesChange(setHiddenStateMode(hiddenStates, state, opt.value))}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );

  const rightControls = (
    <>
      {paneTools?.skillsButton}
      {viewDropdown}
      {hideDropdown}
      {collapsedSearch ? (
        <Toolbar.Button
          ref={searchTriggerRef}
          className="noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn noggin-tree-search-trigger"
          data-active={search || (useSideRail && searchOpen) ? 'true' : undefined}
          aria-label={search ? `Search items: ${search}` : 'Search items'}
          title={search ? `Filtering by "${search}" — click to edit` : 'Search title, key, or path'}
          onMouseDown={(event) => {
            if (useSideRail && searchOpen) event.preventDefault();
          }}
          onClick={() => setSearchOpen((open) => (useSideRail ? !open : true))}
        >
          <Icon name="search" />
          {search && <span className="noggin-tree-search-dot" aria-hidden="true" />}
        </Toolbar.Button>
      ) : (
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
      )}
      {paneTools?.settingsButton}
      {hasMoreActions && (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Toolbar.Button
              className="noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn noggin-tree-more-btn"
              aria-label={paneTools ? `More actions (${paneTools.paneLabel})` : 'More actions'}
              title="More actions"
            >
              <Icon name="ellipsis" />
            </Toolbar.Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className="ctx-menu"
              side={useSideRail ? 'left' : 'bottom'}
              align="end"
              sideOffset={useSideRail ? 6 : 4}
              collisionPadding={8}
              onKeyDown={(event) => { event.stopPropagation(); }}
            >
              {hasFoldSection && (
                <>
                  {onAutoFoldChange && (
                    <DropdownMenu.CheckboxItem
                      className="ctx-item ctx-item-toggle"
                      checked={autoFold}
                      title="Automatically fold done, paused, and waiting branches whose descendants all share the same state"
                      onSelect={(event) => { event.preventDefault(); }}
                      onCheckedChange={(nextChecked) => { onAutoFoldChange(Boolean(nextChecked)); }}
                    >
                      <span className="ctx-icon" aria-hidden="true">
                        <span className="ctx-icon-tick" />
                      </span>
                      <span className="ctx-icon" aria-hidden="true">
                        <Icon name="wand" />
                      </span>
                      <span>Automatically fold</span>
                    </DropdownMenu.CheckboxItem>
                  )}
                  {onFoldDetailsNow && (
                    <DropdownMenu.Item
                      className={cn('ctx-item', Boolean(search.trim()) && 'disabled')}
                      disabled={Boolean(search.trim())}
                      title={search.trim()
                        ? 'Clear search to fold matching detail branches'
                        : 'Fold all done, paused, and waiting branches whose descendants share the same state'}
                      onSelect={() => { onFoldDetailsNow(); }}
                    >
                      <span className="ctx-icon" aria-hidden="true" />
                      <span className="ctx-icon" aria-hidden="true">
                        <Icon name="fold" />
                      </span>
                      <span>Fold now</span>
                    </DropdownMenu.Item>
                  )}
                </>
              )}
              {hasExpandSection && (
                <>
                  {hasFoldSection && <DropdownMenu.Separator className="ctx-sep" />}
                  {onExpandAll && (
                    <DropdownMenu.Item
                      className={cn('ctx-item', Boolean(search.trim()) && 'disabled')}
                      disabled={Boolean(search.trim())}
                      title={search.trim()
                        ? 'Clear search to expand all branches'
                        : 'Expand every branch in the tree'}
                      onSelect={() => { onExpandAll(); }}
                    >
                      <span className="ctx-icon" aria-hidden="true" />
                      <span className="ctx-icon" aria-hidden="true">
                        <Icon name="expand-all" />
                      </span>
                      <span>Expand all</span>
                    </DropdownMenu.Item>
                  )}
                  {onCollapseAll && (
                    <DropdownMenu.Item
                      className={cn('ctx-item', Boolean(search.trim()) && 'disabled')}
                      disabled={Boolean(search.trim())}
                      title={search.trim()
                        ? 'Clear search to collapse all branches'
                        : 'Collapse every branch in the tree'}
                      onSelect={() => { onCollapseAll(); }}
                    >
                      <span className="ctx-icon" aria-hidden="true" />
                      <span className="ctx-icon" aria-hidden="true">
                        <Icon name="collapse-all" />
                      </span>
                      <span>Collapse all</span>
                    </DropdownMenu.Item>
                  )}
                </>
              )}
              {hasPaneSection && (
                <>
                  {(hasFoldSection || hasExpandSection) && <DropdownMenu.Separator className="ctx-sep" />}
                  {paneEntries.map((entry, idx, arr) => renderRadixDropdownItem(entry, idx, arr, false, true))}
                </>
              )}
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
        useSideRail && 'noggin-tree-toolbar--side-rail',
      )}
      data-tier={tier}
      data-rail={useSideRail ? 'right' : undefined}
      aria-label="View options"
    >
      {collapsedSearch && searchOpen ? (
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
            >
              {paneTools?.crown}
            </div>
          )}
          {hasCollaborators && noggin && (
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

  if (!useSideRail) {
    return (
      <>
        {topToolbar}
        {children}
      </>
    );
  }

  return (
    <>
      {topToolbar}
      <div className="noggin-tree-rail-stage">
        <div className="noggin-tree-body-col">
          {children}
        </div>
        <div
          ref={railSlotRef}
          className={cn(
            'noggin-tree-side-rail-slot',
            railCompact && 'noggin-tree-side-rail-slot--compact',
          )}
        >
          <Toolbar.Root
            ref={rightRef}
            orientation="vertical"
            className={cn(
              'noggin-tree-toolbar-tab noggin-tree-toolbar-right noggin-tree-side-rail',
              railCompact && 'noggin-tree-side-rail--compact',
            )}
            data-rail="right"
            aria-label="Pane tools"
          >
            {rightControls}
          </Toolbar.Root>
        </div>
      </div>
    </>
  );
}
