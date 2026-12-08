// The bar above the tree that holds its view options. Internal to
// NogginTree. Radix Toolbar manages arrow-key movement between buttons;
// the search input keeps normal text-editing keys.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Toolbar from '@radix-ui/react-toolbar';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { Collaborator, Noggin } from '@noggin/engine';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { NogginCollaborators } from '../NogginCollaborators';
import type { ItemActivity } from '../activity';
import { StateGlyph, STATE_NAME, type ItemState } from './StateGlyph';

/** States in the order their filter buttons appear. */
const FILTER_STATES: readonly ItemState[] = ['ready', 'in_progress', 'done', 'paused', 'waiting'];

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

/** The outline, state groups, recent changes (Pulse), or read-only document. */
export type TreeView = 'natural' | 'flow' | 'timeline' | 'markdown';

const VIEW_OPTIONS: ReadonlyArray<{
  value: TreeView;
  label: string;
  icon: string;
  title: string;
}> = [
  { value: 'natural',  label: 'Natural', icon: 'list-tree', title: "Show the item's place in the tree" },
  { value: 'flow',     label: 'Flow',    icon: 'layers',    title: 'Group items by state' },
  { value: 'timeline', label: 'Pulse',   icon: 'pulse',     title: 'Show recent changes' },
  { value: 'markdown', label: 'Markdown', icon: 'markdown', title: 'Read the entire noggin as a document' },
];

/** Maps a stored setting value to a view, falling back to `natural`. */
export function toTreeView(value: string): TreeView {
  return value === 'flow' || value === 'timeline' || value === 'markdown' ? value : 'natural';
}

/** Whether the Markdown view shows rendered preview or raw Markdown source. */
export type MarkdownMode = 'preview' | 'source';

const MARKDOWN_MODE_OPTIONS: ReadonlyArray<{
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

function collaboratorSignature(list: readonly Collaborator[] | undefined): string {
  if (!Array.isArray(list) || list.length === 0) return '';
  return list.map((c) => `${c.id}:${c.name ?? ''}`).join('|');
}

/** Maps the toolbar's width in pixels to its responsive tier. Unmeasured (<= 0) defaults to `wide`. */
export function toolbarTierForWidth(width: number): ToolbarTier {
  if (width <= 0 || width >= 600) return 'wide';
  if (width >= 470) return 'standard';
  if (width >= 390) return 'compact';
  if (width >= 240) return 'narrow';
  return 'ultra-narrow';
}

export function TreeToolbar({
  noggin,
  activity,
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
  markdownMode = 'preview',
  onMarkdownModeChange,
  markdownIncludeNotes = true,
  onMarkdownIncludeNotesChange,
  onCopyMarkdown,
}: {
  /** Live noggin whose collaborators are displayed in the middle tab. */
  noggin?: Noggin | null;
  /** Optional live row activity, forwarded to the collaborators tab. */
  activity?: ItemActivity;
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
  /** Whether the Markdown view shows rendered preview or raw source. */
  markdownMode?: MarkdownMode;
  onMarkdownModeChange?: (mode: MarkdownMode) => void;
  /** Whether the Markdown view includes item notes. */
  markdownIncludeNotes?: boolean;
  onMarkdownIncludeNotesChange?: (includeNotes: boolean) => void;
  /** Copies the formatted Markdown document to the clipboard. */
  onCopyMarkdown?: (onCopied: () => void) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const middleRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const [toolbarWidth, setToolbarWidth] = useState(0);
  const [tierOverride, setTierOverride] = useState<ToolbarTier | null>(null);
  const [collaboratorsIconsOnly, setCollaboratorsIconsOnly] = useState(false);
  const [collaboratorSig, setCollaboratorSig] = useState<string>(() =>
    collaboratorSignature(noggin?.collaborators),
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const fullWidthBySigRef = useRef<Map<string, number>>(new Map());
  const minWidthForTierRef = useRef<Map<string, number>>(new Map());

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  useEffect(() => {
    if (!noggin) {
      setCollaboratorSig('');
      return;
    }
    const sync = () => setCollaboratorSig(collaboratorSignature(noggin.collaborators));
    sync();
    const sub = noggin.onDidChange(sync);
    return () => sub.dispose();
  }, [noggin]);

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

  const baseTier = toolbarTierForWidth(toolbarWidth);
  const tier: ToolbarTier = hasCollaborators && tierOverride
    && TIER_ORDER.indexOf(tierOverride) > TIER_ORDER.indexOf(baseTier)
    ? tierOverride
    : baseTier;

  const collapsedSearch = tier === 'compact' || tier === 'narrow' || tier === 'ultra-narrow';
  const showViewDropdown = tier === 'ultra-narrow';
  const showViewLabels = tier === 'wide' || tier === 'standard' || tier === 'compact';
  const showMarkdownOptionLabels = tier === 'wide';
  const showHideLabel = tier === 'wide';
  const showHideChevron = tier !== 'ultra-narrow';
  const activeView = VIEW_OPTIONS.find((option) => option.value === view) ?? VIEW_OPTIONS[0]!;
  const placeholder = tier === 'wide' || (collapsedSearch && searchOpen && tier !== 'ultra-narrow')
    ? 'Search title, key, or path'
    : 'Search';

  // Fit the middle collaborators tab between the left and right tabs on one
  // line: collapse collaborator chips to icons-only first when space runs low,
  // and step the toolbar tier down if even icons-only would overflow.
  useLayoutEffect(() => {
    if (!hasCollaborators) {
      if (tierOverride !== null) setTierOverride(null);
      if (collaboratorsIconsOnly) setCollaboratorsIconsOnly(false);
      return;
    }
    if (toolbarWidth <= 0 || (view !== 'markdown' && collapsedSearch && searchOpen)) return;

    const leftEl = leftRef.current;
    const middleEl = middleRef.current;
    const rightEl = rightRef.current;
    if (!leftEl || !middleEl || !rightEl) return;
    if (leftEl.offsetWidth === 0 && rightEl.offsetWidth === 0) return;

    const gap = TIER_GAP[tier];
    const available = toolbarWidth - leftEl.offsetWidth - rightEl.offsetWidth - 2 * gap;
    const listEl = middleEl.querySelector('.noggin-collaborators-list') as HTMLElement | null;
    const cs = window.getComputedStyle(middleEl);
    const tabChrome = (parseFloat(cs.paddingLeft) || 0)
      + (parseFloat(cs.paddingRight) || 0)
      + (parseFloat(cs.borderLeftWidth) || 0)
      + (parseFloat(cs.borderRightWidth) || 0);
    const needed = Math.ceil((listEl ? listEl.scrollWidth : middleEl.scrollWidth) + tabChrome);

    if (!collaboratorsIconsOnly) {
      fullWidthBySigRef.current.set(collaboratorSig, needed);
    }

    const labelsAllowed = showViewLabels && tier === baseTier;

    if (!collaboratorsIconsOnly) {
      if (!labelsAllowed || needed > available) {
        setCollaboratorsIconsOnly(true);
      }
      return;
    }

    if (needed > available) {
      const idx = TIER_ORDER.indexOf(tier);
      if (idx < TIER_ORDER.length - 1) {
        minWidthForTierRef.current.set(
          `${view}:${collaboratorSig}:${tier}`,
          toolbarWidth + (needed - available) + 8,
        );
        setTierOverride(TIER_ORDER[idx + 1]!);
      }
      return;
    }

    const baseIdx = TIER_ORDER.indexOf(baseTier);
    const curIdx = TIER_ORDER.indexOf(tier);
    if (curIdx > baseIdx) {
      for (let i = baseIdx; i < curIdx; i++) {
        const candidate = TIER_ORDER[i]!;
        const minW = minWidthForTierRef.current.get(`${view}:${collaboratorSig}:${candidate}`);
        if (minW === undefined || toolbarWidth >= minW) {
          setTierOverride(candidate === baseTier ? null : candidate);
          return;
        }
      }
    }

    if (labelsAllowed) {
      const cachedFull = fullWidthBySigRef.current.get(collaboratorSig);
      if (cachedFull === undefined || available >= cachedFull + 8) {
        setCollaboratorsIconsOnly(false);
      }
    }
  }, [
    toolbarWidth,
    hasCollaborators,
    collaboratorSig,
    view,
    hiddenStates.length,
    collapsedSearch,
    searchOpen,
    tier,
    baseTier,
    tierOverride,
    showViewLabels,
    collaboratorsIconsOnly,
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

  return (
    <Toolbar.Root
      ref={rootRef}
      className="noggin-tree-toolbar"
      data-tier={tier}
      aria-label="View options"
    >
      {view !== 'markdown' && collapsedSearch && searchOpen ? (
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
          <div ref={leftRef} className="noggin-tree-toolbar-tab noggin-tree-toolbar-left">
            {showViewDropdown ? (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <Toolbar.Button
                    className="noggin-tree-toolbar-toggle noggin-tree-view-dropdown-btn"
                    data-state="on"
                    aria-label={`View: ${activeView.label}`}
                    title={`View: ${activeView.label} — ${activeView.title}`}
                  >
                    <Icon name={activeView.icon} />
                    <Icon name="chevron-down" className="noggin-tree-chevron" />
                  </Toolbar.Button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    className="ctx-menu"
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
                          className="ctx-item ctx-item-toggle"
                        >
                          <span className="ctx-icon" aria-hidden="true">
                            <span className="ctx-icon-tick" />
                          </span>
                          <Icon name={option.icon} />
                          <span>{option.label}</span>
                        </DropdownMenu.RadioItem>
                      ))}
                    </DropdownMenu.RadioGroup>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            ) : (
              <Toolbar.ToggleGroup
                type="single"
                aria-label="View"
                className="noggin-tree-views"
                value={view}
                onValueChange={(value) => { if (value) onViewChange(toTreeView(value)); }}
              >
                {VIEW_OPTIONS.map((option) => (
                  <Toolbar.ToggleItem
                    key={option.value}
                    value={option.value}
                    className={cn(
                      'noggin-tree-toolbar-toggle',
                      !showViewLabels && 'noggin-tree-toolbar-icon-btn',
                    )}
                    aria-label={!showViewLabels ? option.label : undefined}
                    title={showViewLabels ? option.title : `${option.label} — ${option.title}`}
                  >
                    <Icon name={option.icon} />
                    {showViewLabels && <span>{option.label}</span>}
                  </Toolbar.ToggleItem>
                ))}
              </Toolbar.ToggleGroup>
            )}
          </div>
          {hasCollaborators && noggin && (
            <div
              ref={middleRef}
              className="noggin-tree-toolbar-tab noggin-tree-toolbar-middle"
              data-icons-only={collaboratorsIconsOnly ? 'true' : undefined}
            >
              <NogginCollaborators
                noggin={noggin}
                activity={activity}
                variant="tab"
                iconsOnly={collaboratorsIconsOnly}
                onSelectItem={onSelectItem}
              />
            </div>
          )}
          {view === 'markdown' ? (
            <div ref={rightRef} className="noggin-tree-toolbar-tab noggin-tree-toolbar-right noggin-markdown-options">
              {onMarkdownModeChange && (
                <Toolbar.ToggleGroup
                  type="single"
                  aria-label="Markdown display"
                  className="noggin-markdown-mode"
                  value={markdownMode}
                  onValueChange={(value) => { if (value) onMarkdownModeChange(toMarkdownMode(value)); }}
                >
                  {MARKDOWN_MODE_OPTIONS.map((option) => (
                    <Toolbar.ToggleItem
                      key={option.value}
                      value={option.value}
                      className={cn(
                        'noggin-tree-toolbar-toggle',
                        !showMarkdownOptionLabels && 'noggin-tree-toolbar-icon-btn',
                      )}
                      aria-label={!showMarkdownOptionLabels ? option.label : undefined}
                      title={showMarkdownOptionLabels ? option.title : `${option.label} — ${option.title}`}
                    >
                      <Icon name={option.icon} />
                      {showMarkdownOptionLabels && <span>{option.label}</span>}
                    </Toolbar.ToggleItem>
                  ))}
                </Toolbar.ToggleGroup>
              )}
              {onMarkdownIncludeNotesChange && (
                <Toolbar.Button
                  className={cn(
                    'noggin-tree-toolbar-toggle',
                    !showMarkdownOptionLabels && 'noggin-tree-toolbar-icon-btn',
                  )}
                  aria-pressed={markdownIncludeNotes}
                  data-state={markdownIncludeNotes ? 'on' : 'off'}
                  aria-label={!showMarkdownOptionLabels ? 'Include notes' : undefined}
                  title={markdownIncludeNotes ? 'Hide item notes' : 'Include item notes'}
                  onClick={() => onMarkdownIncludeNotesChange(!markdownIncludeNotes)}
                >
                  <Icon name="note" />
                  {showMarkdownOptionLabels && <span>Notes</span>}
                </Toolbar.Button>
              )}
              {onCopyMarkdown && (
                <Toolbar.Button
                  className={cn(
                    'noggin-tree-toolbar-toggle',
                    !showMarkdownOptionLabels && 'noggin-tree-toolbar-icon-btn',
                  )}
                  aria-label={copiedMarkdown ? 'Copied markdown' : 'Copy markdown'}
                  title={copiedMarkdown ? 'Copied markdown to clipboard' : 'Copy all markdown to clipboard'}
                  onClick={() => {
                    onCopyMarkdown(() => {
                      setCopiedMarkdown(true);
                      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
                      copyTimerRef.current = window.setTimeout(() => {
                        setCopiedMarkdown(false);
                        copyTimerRef.current = null;
                      }, 1200);
                    });
                  }}
                >
                  <Icon name={copiedMarkdown ? 'check' : 'copy'} />
                  {showMarkdownOptionLabels && <span>{copiedMarkdown ? 'Copied' : 'Copy'}</span>}
                </Toolbar.Button>
              )}
              <span className="noggin-markdown-readonly" title="Read-only view">
                <Icon name="lock" /> <span className="noggin-markdown-readonly-label">Read only</span>
              </span>
            </div>
          ) : (
          <div ref={rightRef} className="noggin-tree-toolbar-tab noggin-tree-toolbar-right">
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <Toolbar.Button
                  className="noggin-tree-toolbar-toggle noggin-tree-hide-btn"
                  aria-label={hiddenStates.length > 0
                    ? `Hide item states (${hiddenStates.length} hidden)`
                    : 'Hide item states'}
                  title={hiddenStates.length > 0
                    ? `Hiding ${hiddenStates.map((s) => STATE_NAME[s].toLowerCase()).join(', ')}`
                    : 'Hide item states'}
                >
                  <Icon name="eye-closed" />
                  {showHideLabel && <span>Hide</span>}
                  {hiddenStates.length > 0 && (
                    <span className="noggin-tree-hide-count" aria-hidden="true">
                      {hiddenStates.length}
                    </span>
                  )}
                  {showHideChevron && <Icon name="chevron-down" className="noggin-tree-chevron" />}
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
                        <span className={cn('noggin-state', state)} aria-hidden="true">
                          <StateGlyph state={state} size={13} />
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
                          <span>Auto-fold matching details</span>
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
                          <span>Fold details now</span>
                        </DropdownMenu.Item>
                      )}
                    </>
                  )}
                  {view !== 'timeline' && (onExpandAll || onCollapseAll) && (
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
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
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
          </div>
          )}
        </>
      )}
    </Toolbar.Root>
  );
}
