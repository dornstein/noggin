// The bar above the tree that holds its view options. Internal to
// NogginTree. Radix Toolbar manages arrow-key movement between buttons;
// the search input keeps normal text-editing keys.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Toolbar from '@radix-ui/react-toolbar';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { Collaborator, Noggin } from '@noggin/engine';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { NogginCollaborators, partitionCollaborators } from '../NogginCollaborators';
import { collaboratorDisplayName, nextPresenceChangeMs, type ItemActivity } from '../activity';
import {
  chooseToolbarTierAndLayout,
  solveCollaboratorLayout,
  type CollaboratorChipInput,
  type CollaboratorLabelMode,
} from './collaboratorLayout';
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

/** The known states in a stored setting value, in filter-button order. */
export function toHiddenStates(value: readonly string[]): ItemState[] {
  return FILTER_STATES.filter((state) => value.includes(state));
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
  wide: 340,
  standard: 280,
  compact: 185,
  narrow: 130,
  'ultra-narrow': 110,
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
  return list.map((c) => `${c.id}:${c.name ?? ''}`).join('|');
}

// Approximate extra width when a pane title tab + settings gear share the toolbar row.
const PANE_TOOLS_CHROME = 150;

/** Maps the toolbar's width in pixels to its responsive tier. Unmeasured (<= 0) defaults to `wide`. */
export function toolbarTierForWidth(width: number, extraChrome = 0): ToolbarTier {
  if (width <= 0 || width >= 520 + extraChrome) return 'wide';
  if (width >= 420 + extraChrome) return 'standard';
  if (width >= 300 + extraChrome) return 'compact';
  if (width >= 200 + extraChrome) return 'narrow';
  return 'ultra-narrow';
}

export function TreeToolbar({
  noggin,
  activity,
  selectedCollaborators,
  onToggleCollaborator,
  onRemoveCollaborator,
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
}: {
  /** Live noggin whose collaborators are displayed in the middle tab. */
  noggin?: Noggin | null;
  /** Optional live row activity, forwarded to the collaborators tab. */
  activity?: ItemActivity;
  /** Collaborator IDs currently selected as active filters (empty = show all). */
  selectedCollaborators?: ReadonlySet<string>;
  /** Toggle a collaborator ID in/out of the active filter set. */
  onToggleCollaborator?: (id: string) => void;
  /** Called when a collaborator is removed from the hover popover. */
  onRemoveCollaborator?: (id: string) => void;
  /** Select an item from a collaborator hover popover. */
  onSelectItem?: (itemKey: string) => void;
  view: TreeView;
  onViewChange: (view: TreeView) => void;
  /** States whose items are filtered out of the tree. */
  hiddenStates: readonly ItemState[];
  onHiddenStatesChange: (hidden: ItemState[]) => void;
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
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const middleRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const [toolbarWidth, setToolbarWidth] = useState(0);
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
      const wait = nextPresenceChangeMs(c.lastSeenAt, presenceNow);
      if (wait !== null && (soonest === null || wait < soonest)) soonest = wait;
    }
    if (soonest === null) return;
    const timer = setTimeout(() => setPresenceNow(Date.now()), soonest);
    return () => clearTimeout(timer);
  }, [noggin, collaboratorSig, presenceNow]);

  const hasCollaborators = collaboratorSig.length > 0;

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
  const hasPaneSettings = Boolean(paneTools?.settingsButton);
  const hasCrown = Boolean(paneTools?.crown);
  const extraPaneChrome = hasCrown ? PANE_TOOLS_CHROME : 0;

  useLayoutEffect(() => {
    if (!setHostedInToolbar) return;
    setHostedInToolbar(true);
    return () => setHostedInToolbar(false);
  }, [setHostedInToolbar]);

  const baseTier = toolbarTierForWidth(toolbarWidth, extraPaneChrome);
  const tier: ToolbarTier = hasCollaborators && tierOverride
    && TIER_ORDER.indexOf(tierOverride) > TIER_ORDER.indexOf(baseTier)
    ? tierOverride
    : baseTier;

  const collapsedSearch = tier === 'compact' || tier === 'narrow' || tier === 'ultra-narrow';
  const showViewLabel = tier === 'wide' || tier === 'standard' || tier === 'compact';
  const activeView = VIEW_OPTIONS.find((option) => option.value === view) ?? VIEW_OPTIONS[0]!;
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
    if (!middleEl || !rightEl) return;
    const leftWidth = leftEl?.offsetWidth ?? 0;
    if (leftWidth === 0 && rightEl.offsetWidth === 0) return;

    const cs = window.getComputedStyle(middleEl);
    const tabChrome = (parseFloat(cs.paddingLeft) || 0)
      + (parseFloat(cs.paddingRight) || 0)
      + (parseFloat(cs.borderLeftWidth) || 0)
      + (parseFloat(cs.borderRightWidth) || 0);
    const badgeFlag = hiddenStates.length > 0 ? '1' : '0';
    const paneFlag = hasCrown ? '1' : '0';
    const chromeKey = (t: ToolbarTier) => `${badgeFlag}:${paneFlag}:${t}`;
    const gapCount = leftEl ? 2 : 1;
    const actualChrome = leftWidth + rightEl.offsetWidth + gapCount * TIER_GAP[tier];
    measuredChromeRef.current.set(chromeKey(tier), actualChrome);

    const fontFamily = cs.fontFamily || 'sans-serif';
    const { inline, overflow } = partitionCollaborators(
      noggin.collaborators ?? [],
      activity,
      selectedCollaborators,
      presenceNow,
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
    hasCollaborators,
    noggin,
    activity,
    collaboratorSig,
    presenceNow,
    selectedSig,
    selectedCollaborators,
    hiddenStates.length,
    hasCrown,
    hasPaneSettings,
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
          <Icon name="chevron-down" className="noggin-tree-chevron" />
        </Toolbar.Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="ctx-menu noggin-view-menu"
          align="start"
          sideOffset={4}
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

  return (
    <Toolbar.Root
      ref={rootRef}
      className={cn('noggin-tree-toolbar', hasCrown && 'noggin-tree-toolbar--has-crown')}
      data-tier={tier}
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
                variant="tab"
                labelMode={collaboratorLabelMode}
                maxLabelWidth={collaboratorMaxLabelWidth}
                selectedIds={selectedCollaborators}
                onToggleCollaborator={onToggleCollaborator}
                onRemoveCollaborator={onRemoveCollaborator}
                onSelectItem={onSelectItem}
              />
            </div>
          )}
          <div ref={rightRef} className="noggin-tree-toolbar-tab noggin-tree-toolbar-right">
            {viewDropdown}
            {collapsedSearch ? (
              <Toolbar.Button
                ref={searchTriggerRef}
                className="noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn noggin-tree-search-trigger"
                data-active={search ? 'true' : undefined}
                aria-label={search ? `Search items: ${search}` : 'Search items'}
                title={search ? `Filtering by "${search}" — click to edit` : 'Search title, key, or path'}
                onClick={() => setSearchOpen(true)}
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
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <Toolbar.Button
                  className="noggin-tree-toolbar-toggle noggin-tree-toolbar-icon-btn noggin-tree-more-btn"
                  aria-label={paneTools
                    ? (hiddenStates.length > 0
                      ? `More actions (${paneTools.paneLabel}, ${hiddenStates.length} hidden)`
                      : `More actions (${paneTools.paneLabel})`)
                    : (hiddenStates.length > 0
                      ? `More actions (${hiddenStates.length} hidden)`
                      : 'More actions')}
                  title={hiddenStates.length > 0
                    ? `More actions — hiding ${hiddenStates.map((s) => STATE_NAME[s].toLowerCase()).join(', ')}`
                    : 'More actions'}
                >
                  <Icon name="ellipsis" />
                </Toolbar.Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  className="ctx-menu"
                  align="end"
                  sideOffset={4}
                  collisionPadding={8}
                  onKeyDown={(event) => { event.stopPropagation(); }}
                >
                  <DropdownMenu.Label className="ctx-header">Hide states</DropdownMenu.Label>
                  {FILTER_STATES.map((state) => {
                    const checked = hiddenStates.includes(state);
                    const stateLower = STATE_NAME[state].toLowerCase();
                    return (
                      <DropdownMenu.CheckboxItem
                        key={state}
                        className="ctx-item ctx-item-toggle"
                        checked={checked}
                        title={checked ? `Show ${stateLower} items` : `Hide ${stateLower} items`}
                        onSelect={(event) => { event.preventDefault(); }}
                        onCheckedChange={(nextChecked) => {
                          const next = nextChecked
                            ? [...hiddenStates, state]
                            : hiddenStates.filter((s) => s !== state);
                          onHiddenStatesChange(toHiddenStates(next));
                        }}
                      >
                        <span className="ctx-icon" aria-hidden="true">
                          <span className="ctx-icon-tick" />
                        </span>
                        <span className="ctx-icon ctx-icon--state" aria-hidden="true">
                          <span className={cn('noggin-state', state)}>
                            <StateGlyph state={state} size={13} />
                          </span>
                        </span>
                        <span>{STATE_NAME[state]}</span>
                      </DropdownMenu.CheckboxItem>
                    );
                  })}
                  {view === 'natural' && (onAutoFoldChange || onFoldDetailsNow) && (
                    <>
                      <DropdownMenu.Separator className="ctx-sep" />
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
                  {view !== 'timeline' && view !== 'markdown' && view !== 'orient' && (onExpandAll || onCollapseAll) && (
                    <>
                      <DropdownMenu.Separator className="ctx-sep" />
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
                  {paneTools && (() => {
                    const paneEntries = paneTools.buildPaneMenuEntries();
                    if (paneEntries.length === 0) return null;
                    return (
                      <>
                        <DropdownMenu.Separator className="ctx-sep" />
                        {paneEntries.map((entry, idx, arr) => renderRadixDropdownItem(entry, idx, arr, false, true))}
                      </>
                    );
                  })()}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </>
      )}
    </Toolbar.Root>
  );
}
