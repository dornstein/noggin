// NogginPaneStack + NogginPane — shared stackable collapsible panes for
// multi-noggin hosts (Copilot Canvas and Electron Desktop).
//
// Each open noggin renders as a collapsible pane in a vertical stack:
//   - Header: chevron + title (if set) or path/URI (never both; no leading icon).
//   - Untitled in-workspace noggins shorten to `.\relative\path`.
//   - Adjacent expanded panes get a draggable horizontal splitter (double-click equalizes).
//   - Collapsed panes show a compact done/total completion micro-bar.
//   - Each pane isolates its own settings, overflow menu, close button, and
//     recovery banners (missing file, error, read-only URL refresh/copy).

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { isLink, type Noggin } from '@noggin/engine';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Icon } from './Icon';
import { cn } from './cn';
import { NogginBanner } from './NogginBanner';
import { NogginInstructionsDialog } from './NogginSettings';
import { useSkillExecution } from './NogginSkillsProvider';
import { WorkButton, WorkIndicator } from './WorkIndicator';
import { DropdownActionsMenu, renderRadixDropdownItem } from './internal/TreeContextMenuView';
import { isInternalTreeDragActive } from './internal/attachments';
import { copyText } from './internal/clipboard';
import { openDropped, renameNoggin } from './internal/nogginWork';
import { NogginPaneToolsContext } from './internal/paneToolsContext';
import { PersonButton } from './internal/PersonMenu';
import { UnnamedChangesOffer } from './internal/UnnamedChangesOffer';
import { noteSkillLaunch } from './internal/effects/launches';
import { buildSkillMenuEntries, filterPaneSkills } from './internal/skillMenu';
import {
  displayLocationLabel,
  isUriInWorkspace,
  normalizeStackUri,
  relativePathInWorkspace,
  type NogginStackEntry,
  type NogginStackStore,
} from './nogginStackStore';
import type {
  NogginSkillOption,
  NogginSkillRunMode,
  TreeContextMenuEntry,
} from './types';
import { nogginSpot, startWork, type WorkOptions } from './work.js';
import { nogginInstructionsWork } from './internal/useInstructionsEditor';

/** @public Live or cached data supplied by a host for one pane in {@link NogginPaneStack}. */
export interface NogginPaneData {
  readonly uri: string;
  readonly noggin: Noggin | null;
  /** Bumped on every noggin change event so counts and title recompute. */
  readonly tick?: number;
  readonly loading?: boolean;
  readonly error?: string | null;
  readonly missing?: boolean;
  /** Optional fallback title while `noggin` is loading or missing. */
  readonly title?: string | null;
  /** Optional fallback counts while `noggin` is loading or missing. */
  readonly itemsTotal?: number | null;
  readonly itemsDone?: number | null;
  /** Optional skills available for this noggin pane (whole-noggin / both appear in the header Skills menu). */
  readonly skills?: readonly NogginSkillOption[];
}

/** @public Payload reported when a `.yaml` file or URL is dropped onto {@link NogginPaneStack}. */
export interface StackDropOpenPayload {
  readonly files: readonly File[];
  readonly uri: string | null;
  readonly insertAt: number;
}

/** @public Props for {@link NogginPane}. */
export interface NogginPaneProps {
  readonly entry: NogginStackEntry;
  readonly data: NogginPaneData;
  readonly index: number;
  readonly totalPanes: number;
  readonly focused: boolean;
  /** When true, renders as the single active noggin (always expanded, no pane header or title crown). */
  readonly single?: boolean;
  readonly workspacePath?: string | null;
  readonly settingsEnabled?: boolean;
  readonly globalSettingsPalette?: ReactNode;
  readonly onToggleExpanded: () => void;
  readonly onFocus: () => void;
  readonly onRenameTitle?: (nextTitle: string, opts: WorkOptions) => Promise<unknown>;
  readonly onMoveUp?: () => void;
  readonly onMoveDown?: () => void;
  readonly onClose: () => void;
  readonly onCloseOthers?: () => void;
  readonly onRefreshUri?: () => void;
  readonly onLocateMissing?: (opts: WorkOptions) => Promise<unknown>;
  readonly onRecreateMissing?: (opts: WorkOptions) => Promise<unknown>;
  readonly onSaveLocalCopy?: (opts: WorkOptions) => Promise<unknown>;
  readonly onCopyUri?: (uri: string) => void;
  readonly onViewSource?: (sourceUri: string, opts: WorkOptions) => Promise<unknown>;
  readonly onRunSkill?: (skill: NogginSkillOption, mode?: NogginSkillRunMode) => void | Promise<void>;
  readonly renderBody: (data: NogginPaneData) => ReactNode;
  readonly paneRef?: (el: HTMLElement | null) => void;
}

/** @public Props for {@link NogginPaneStack}. */
export interface NogginPaneStackProps {
  readonly store: NogginStackStore;
  /**
   * Layout mode:
   * - `'stack'` (default): show every open noggin as collapsible panes separated by splitters.
   * - `'single'`: show only the active (`focusedUri`) noggin filling the main area without a pane title tab.
   */
  readonly mode?: 'stack' | 'single';
  /** Lookup live/cached data for each open URI in `store.panes`. */
  readonly getPaneData: (uri: string) => NogginPaneData;
  /** Optional attached workspace folder path (shortens untitled in-folder paths). */
  readonly workspacePath?: string | null;
  /** Whether PerNogginSettings gear is enabled (typically true when SettingsStore is connected). */
  readonly settingsEnabled?: boolean;
  /** Optional bottom-left floating Global Settings palette shown in `'single'` mode. */
  readonly globalSettingsPalette?: ReactNode;
  /** Render the expanded body of one noggin pane (typically `<NogginTree />`). */
  readonly renderPaneBody: (data: NogginPaneData) => ReactNode;
  /** Rendered when `store.panes` is empty (typically `<NogginEmptyLauncher />`). */
  readonly emptyState?: ReactNode;
  /** Called when a pane title is edited inline. Defaults to calling `noggin.setTitle`. */
  readonly onRenameTitle?: (uri: string, nextTitle: string, opts: WorkOptions) => Promise<unknown>;
  /** Called when the user closes a pane (after `store.close(uri)`). */
  readonly onDidClose?: (uri: string) => void;
  /** Called when the user undoes a close (after `store.undoClose()`). */
  readonly onDidUndoClose?: (uri: string) => void;
  /** Refresh a read-only URL or retry a failed open. The pane shows how it goes, from {@link NogginPaneData}. */
  readonly onRefreshUri?: (uri: string) => void;
  /** Locate a missing local file (e.g. via OS file picker). */
  readonly onLocateMissing?: (uri: string, opts: WorkOptions) => Promise<unknown>;
  /** Recreate a missing local `.yaml` file. */
  readonly onRecreateMissing?: (uri: string, opts: WorkOptions) => Promise<unknown>;
  /** Save a local writable copy of a read-only URL noggin. */
  readonly onSaveLocalCopy?: (uri: string, opts: WorkOptions) => Promise<unknown>;
  /** Optional notification when the user copies a pane URI. */
  readonly onCopyUri?: (uri: string) => void;
  /** Show a noggin's source, given its `sourceUri`. */
  readonly onViewSource?: (sourceUri: string, opts: WorkOptions) => Promise<unknown>;
  /**
   * Run a whole-noggin skill against one pane (surfaces the ✦ Skills dropdown when provided).
   * Call {@link startWork} on the `nogginSpot(uri, 'skills')` spot to show how it goes.
   */
  readonly onRunSkill?: (uri: string, skill: NogginSkillOption, mode?: NogginSkillRunMode) => void | Promise<void>;
  /** Handle a `.yaml` file or URL dropped between panes. */
  readonly onDropOpen?: (payload: StackDropOpenPayload, opts: WorkOptions) => Promise<unknown>;
  readonly className?: string;
}

const MIN_PANE_HEIGHT = 56;
const UNDO_TOAST_MS = 5000;

function computeCounts(data: NogginPaneData): { total: number; done: number } | null {
  if (data.noggin) {
    let total = 0;
    let done = 0;
    for (const item of data.noggin.items) {
      if (isLink(item)) continue;
      total += 1;
      if (item.status === 'done') done += 1;
    }
    return { total, done };
  }
  if (typeof data.itemsTotal === 'number' && typeof data.itemsDone === 'number') {
    return { total: data.itemsTotal, done: data.itemsDone };
  }
  return null;
}

function isHttpUri(uri: string): boolean {
  return /^https?:\/\//i.test(uri);
}

function extractDroppedUri(dt: DataTransfer | null): string | null {
  if (!dt) return null;
  const raw = dt.getData('text/uri-list') || dt.getData('text/plain') || '';
  const line = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('#'));
  if (!line) return null;
  if (/^(https?|file):\/\//i.test(line)) return line;
  return null;
}

function isLikelyNogginDrag(dt: DataTransfer | null): boolean {
  if (!dt || isInternalTreeDragActive()) return false;
  const types = Array.from(dt.types ?? []);
  if (types.includes('application/vnd.code.symbols')) return false;
  if (types.includes('Files')) return true;
  if (types.includes('text/uri-list')) return true;
  return false;
}

/** @public One collapsible noggin pane inside a {@link NogginPaneStack}. */
export function NogginPane(props: NogginPaneProps): ReactElement {
  const {
    entry, data, index, totalPanes, focused, single = false, workspacePath,
    settingsEnabled = true, globalSettingsPalette,
    onToggleExpanded, onFocus, onRenameTitle,
    onMoveUp, onMoveDown, onClose, onCloseOthers,
    onRefreshUri, onLocateMissing, onRecreateMissing, onSaveLocalCopy, onCopyUri, onViewSource, onRunSkill,
    renderBody, paneRef,
  } = props;

  const { uri, weight } = entry;
  const expanded = single || entry.expanded;
  const noggin = data.noggin;
  const readOnly = noggin?.readOnly === true || isHttpUri(uri);
  const inWorkspace = isUriInWorkspace(uri, workspacePath);
  const relPath = inWorkspace ? relativePathInWorkspace(uri, workspacePath) : null;
  const fullDisplay = displayLocationLabel(uri);

  const rawTitle = (noggin?.title ?? data.title ?? '').trim();
  const hasTitle = rawTitle.length > 0;
  const canEditTitle = expanded && Boolean(noggin) && !readOnly && !data.missing;

  const [editing, setEditing] = useState<'header' | 'crown' | null>(null);
  const [draft, setDraft] = useState('');
  const [toolsHostedInToolbar, setToolsHostedInToolbar] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!expanded && editing) setEditing(null);
  }, [expanded, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const startEdit = (source: 'header' | 'crown') => {
    if (!canEditTitle) return;
    setDraft(rawTitle);
    setEditing(source);
  };

  const commitEdit = () => {
    setEditing(null);
    const trimmed = draft.trim();
    if (trimmed === rawTitle) return;
    if (onRenameTitle) {
      void renameNoggin(uri, (opts) => onRenameTitle(trimmed, opts));
    } else if (noggin) {
      void renameNoggin(uri, (opts) => noggin.setTitle({ title: trimmed }, opts));
    }
  };

  const bannerButton = (
    className: string,
    label: string,
    what: string,
    doing: string,
    run: ((opts: WorkOptions) => Promise<unknown>) | undefined,
  ) => run && (
    <WorkButton
      spot={nogginSpot(uri, what)}
      className={className}
      onClick={() => {
        void startWork({ spot: nogginSpot(uri, what), doing }, (signal) => run({ signal }));
      }}
    >
      {label}
    </WorkButton>
  );

  const counts = useMemo(
    () => computeCounts(data),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.noggin, data.tick, data.itemsDone, data.itemsTotal],
  );

  const buildMenuEntries = useCallback((): TreeContextMenuEntry[] => {
    const entries: TreeContextMenuEntry[] = [];
    if (!single) {
      if (index > 0 && onMoveUp) {
        entries.push({ kind: 'item', key: 'move-up', label: 'Move up', icon: 'arrow-up', onClick: onMoveUp });
      }
      if (index < totalPanes - 1 && onMoveDown) {
        entries.push({ kind: 'item', key: 'move-down', label: 'Move down', icon: 'arrow-down', onClick: onMoveDown });
      }
      if (entries.length > 0) entries.push({ kind: 'separator', key: 'sep-move' });
    }

    if (isHttpUri(uri) && onRefreshUri) {
      entries.push({ kind: 'item', key: 'refresh', label: 'Refresh URL', icon: 'refresh', onClick: onRefreshUri });
    }
    entries.push({
      kind: 'item',
      key: 'copy-uri',
      label: 'Copy URI',
      icon: 'copy',
      onClick: () => {
        copyText(uri, () => {
          onCopyUri?.(uri);
        });
      },
    });
    if (!single) {
      entries.push({ kind: 'separator', key: 'sep-close' });
      entries.push({ kind: 'item', key: 'close', label: 'Close', icon: 'close', onClick: onClose });
      if (totalPanes > 1 && onCloseOthers) {
        entries.push({ kind: 'item', key: 'close-others', label: 'Close others', icon: 'close-all', onClick: onCloseOthers });
      }
    }
    return entries;
  }, [single, index, totalPanes, uri, onMoveUp, onMoveDown, onRefreshUri, onCopyUri, onClose, onCloseOthers]);

  const renderHeading = () => {
    if (hasTitle) {
      return <span className="noggin-pane-title-text">{rawTitle}</span>;
    }
    if (relPath) {
      return (
        <span className="noggin-pane-title-text noggin-pane-title-path">
          <span className="noggin-pane-rel-prefix">{relPath.slice(0, 2)}</span>
          {relPath.slice(2)}
        </span>
      );
    }
    return <span className="noggin-pane-title-text noggin-pane-title-path">{fullDisplay}</span>;
  };

  const pct = counts && counts.total > 0 ? Math.min(100, Math.round((counts.done / counts.total) * 100)) : 0;

  const paneLabel = hasTitle ? rawTitle : fullDisplay;
  const renderChevronButton = () => (
    <button
      type="button"
      className="noggin-stack-pane-chevron-btn"
      aria-expanded={expanded}
      aria-label={`${expanded ? 'Collapse' : 'Expand'} ${paneLabel}`}
      onClick={(e) => { e.stopPropagation(); onToggleExpanded(); }}
    >
      <Icon name={expanded ? 'chevron-down' : 'chevron-right'} className="noggin-stack-pane-chevron" />
    </button>
  );

  const renderTitleAndBadges = (source: 'header' | 'crown') => (
    <>
      {editing === source ? (
        <input
          ref={inputRef}
          type="text"
          className="noggin-stack-pane-title-input"
          aria-label="Noggin title"
          value={draft}
          placeholder={fullDisplay}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onBlur={commitEdit}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') { e.preventDefault(); commitEdit(); }
            else if (e.key === 'Escape') { e.preventDefault(); setEditing(null); }
          }}
        />
      ) : (
        <button
          type="button"
          className={cn(
            'noggin-stack-pane-title-btn',
            !hasTitle && 'noggin-stack-pane-title-btn--path',
            canEditTitle && 'noggin-stack-pane-title-btn--editable',
          )}
          title={canEditTitle ? `${fullDisplay} (click to edit title)` : fullDisplay}
          onClick={(e) => {
            e.stopPropagation();
            if (canEditTitle) startEdit(source);
            else onToggleExpanded();
          }}
        >
          {renderHeading()}
        </button>
      )}
      {editing !== source && <WorkIndicator spots={[nogginSpot(uri, 'title')]} />}

      {readOnly && (
        <span className="noggin-stack-pane-readonly" title="Read-only" aria-label="Read-only">
          <Icon name="lock-small" />
        </span>
      )}
    </>
  );

  const renderIdentityRow = (source: 'header' | 'crown') => (
    <>
      {renderChevronButton()}
      {renderTitleAndBadges(source)}
    </>
  );

  const closeButton = (
    <button
      type="button"
      className="noggin-stack-pane-tool noggin-stack-pane-close"
      aria-label={`Close ${paneLabel}`}
      title="Close pane"
      onClick={(e) => { e.stopPropagation(); onClose(); }}
    >
      <Icon name="close" />
    </button>
  );

  const { onManageSkills } = useSkillExecution();

  const paneSkills = useMemo(
    () => filterPaneSkills(data.skills),
    [data.skills],
  );

  const paneSkillEntries = useMemo(() => {
    const entries: TreeContextMenuEntry[] = onRunSkill
      ? buildSkillMenuEntries(paneSkills, (skill, mode, from) => {
        if (from) noteSkillLaunch(noggin?.location ?? uri, from);
        void onRunSkill(skill, mode);
      })
      : [];
    if (onManageSkills) {
      if (entries.length > 0) entries.push({ kind: 'separator', key: 'sep-manage-skills' });
      entries.push({
        kind: 'item',
        key: 'manage-skills',
        label: 'Manage skills…',
        icon: 'settings-gear',
        onClick: () => { onManageSkills(noggin); },
      });
    }
    return entries;
  }, [paneSkills, onRunSkill, onManageSkills, noggin, uri]);

  const [skillsMenuOpen, setSkillsMenuOpen] = useState(false);

  const skillsButton = expanded && paneSkillEntries.length > 0 && !data.missing ? (
    <DropdownMenu.Root open={skillsMenuOpen} onOpenChange={setSkillsMenuOpen}>
      <DropdownMenu.Trigger asChild>
        <WorkButton
          spot={nogginSpot(uri, 'skills')}
          className={cn(
            'noggin-stack-pane-tool',
            'noggin-skills-trigger',
            single && 'noggin-tools-island-btn',
          )}
          icon={<Icon name="sparkle" />}
          iconClassName={single ? 'noggin-palette-icon' : undefined}
          aria-label={`Run skill (${paneLabel})`}
          title="Run or manage noggin skills"
        >
          {single && (
            <span className="noggin-tools-island-meta">
              <span className="noggin-tools-island-meta-inner">
                <span className="noggin-palette-label">Skills</span>
              </span>
            </span>
          )}
        </WorkButton>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="ctx-menu noggin-skill-menu"
          side={single ? 'left' : 'bottom'}
          align={single ? 'start' : 'end'}
          sideOffset={single ? 8 : 4}
          collisionPadding={8}
          onKeyDown={(e) => { e.stopPropagation(); }}
        >
          {paneSkillEntries.map((e, i, a) => renderRadixDropdownItem(e, i, a, true))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  ) : null;

  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const instructionsDisabled = !noggin;
  const hasInstructions = Boolean(noggin?.instructions?.trim());
  const instructionsIcon = (
    <WorkIndicator spots={[nogginInstructionsWork(noggin?.location ?? '').spot]} passive>
      <Icon name="book" />
    </WorkIndicator>
  );

  const instructionsButton = expanded ? (
    <button
      type="button"
      className={cn('noggin-stack-pane-tool', single && 'noggin-tools-island-btn')}
      data-active={hasInstructions ? 'true' : undefined}
      aria-label={`Instructions for agents (${paneLabel})`}
      title={hasInstructions ? 'Instructions for agents (configured)' : 'Instructions for agents'}
      disabled={instructionsDisabled}
      onClick={(e) => {
        setInstructionsOpen(true);
        if (single && e.detail > 0) e.currentTarget.blur();
      }}
    >
      {single ? (
        <>
          <span className="noggin-tools-island-meta">
            <span className="noggin-tools-island-meta-inner">
              <span className="noggin-palette-label">Instructions</span>
              {hasInstructions && <span className="noggin-palette-hint">Set</span>}
            </span>
          </span>
          <span className="noggin-palette-icon">
            {instructionsIcon}
            {hasInstructions && <span className="noggin-tree-search-dot" aria-hidden="true" />}
          </span>
        </>
      ) : (
        instructionsIcon
      )}
    </button>
  ) : null;

  const instructionsDialog = expanded ? (
    <NogginInstructionsDialog
      noggin={noggin}
      onViewSource={onViewSource}
      open={instructionsOpen}
      onOpenChange={setInstructionsOpen}
    />
  ) : null;

  const personButton = expanded && noggin && !data.missing && !readOnly
    ? <PersonButton location={noggin.location} />
    : null;

  const paneCrown = (
    <div
      className="noggin-tree-toolbar-crown-title"
      onClick={() => onToggleExpanded()}
      title={fullDisplay}
    >
      {renderChevronButton()}
      {renderTitleAndBadges('crown')}
      <span className="noggin-tree-toolbar-crown-actions" onClick={(e) => e.stopPropagation()}>
        {personButton}
        {closeButton}
      </span>
    </div>
  );

  const paneActionButtons = (
    <>
      {skillsButton}
      {instructionsButton}
      {personButton}

      <DropdownActionsMenu
        buildEntries={buildMenuEntries}
        trigger={(
          <button
            type="button"
            className="noggin-stack-pane-tool"
            aria-label={`Pane actions (${paneLabel})`}
            title="Pane actions"
          >
            <Icon name="ellipsis" />
          </button>
        )}
      />

      {closeButton}
    </>
  );

  const paneToolsContext = useMemo(
    () => ({
      noggin,
      single,
      crown: single ? null : paneCrown,
      skillsButton,
      skillsMenuOpen,
      skillMenuEntries: expanded && !data.missing ? paneSkillEntries : [],
      instructionsButton,
      onOpenInstructions: expanded ? () => { setInstructionsOpen(true); } : undefined,
      instructionsDisabled,
      hasInstructions,
      globalSettingsPalette: single ? globalSettingsPalette : undefined,
      paneLabel,
      buildPaneMenuEntries: buildMenuEntries,
      setHostedInToolbar: setToolsHostedInToolbar,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [single, expanded, noggin, uri, paneLabel, settingsEnabled, instructionsDisabled, hasInstructions, globalSettingsPalette, skillsMenuOpen, buildMenuEntries, onClose, editing, draft, rawTitle, relPath, inWorkspace, workspacePath, readOnly, canEditTitle, onToggleExpanded, paneSkills, paneSkillEntries, onRunSkill, onManageSkills, data.missing],
  );

  const showHeader = !single && (!expanded || !toolsHostedInToolbar);

  return (
    <section
      ref={paneRef}
      className={cn(
        'noggin-stack-pane',
        expanded && 'noggin-stack-pane--expanded',
        single && 'noggin-stack-pane--single',
        focused && 'noggin-stack-pane--focused',
        inWorkspace && 'noggin-stack-pane--in-workspace',
      )}
      data-pane-uri={uri}
      data-open={expanded}
      aria-label={paneLabel}
      style={expanded ? { flex: single ? '1 1 0' : `${weight} 1 0` } : undefined}
      onMouseDown={onFocus}
    >
      {showHeader && (
        <div
          className="noggin-stack-pane-header"
          onClick={() => onToggleExpanded()}
          title={fullDisplay}
        >
          {renderIdentityRow('header')}

          {!expanded && data.missing && (
            <span className="noggin-stack-pane-missing-pill">Missing</span>
          )}

          <div className="noggin-stack-pane-tools" onClick={(e) => e.stopPropagation()}>
            {!expanded && !data.missing && counts && (
              <span
                className="noggin-stack-pane-progress"
                title={`${counts.done} of ${counts.total} done`}
                aria-label={`${counts.done} of ${counts.total} done`}
              >
                <span className="noggin-stack-pane-progress-track" aria-hidden="true">
                  <span className="noggin-stack-pane-progress-fill" style={{ width: `${pct}%` }} />
                </span>
                <span>{counts.done}/{counts.total}</span>
              </span>
            )}

            {paneActionButtons}
          </div>
        </div>
      )}

      {expanded && (
        <div className="noggin-stack-pane-body">
          {data.missing && (
            <div className="noggin-stack-pane-banner">
              <NogginBanner
                tone="warning"
                action={(
                  <span className="noggin-stack-pane-banner-actions">
                    {bannerButton('noggin-banner-action', 'Locate…', 'locate', 'Locating the noggin', onLocateMissing)}
                    {bannerButton('noggin-banner-action', 'Recreate', 'recreate', 'Recreating the noggin', onRecreateMissing)}
                    <button type="button" className="noggin-banner-action" onClick={onClose}>
                      Close
                    </button>
                  </span>
                )}
              >
                File not found: <code className="noggin-stack-pane-banner-path">{fullDisplay}</code>
              </NogginBanner>
            </div>
          )}

          {!data.missing && data.error && (
            <div className="noggin-stack-pane-banner">
              <NogginBanner
                tone="error"
                action={(
                  <span className="noggin-stack-pane-banner-actions">
                    {onRefreshUri && (
                      <button type="button" className="noggin-banner-action" onClick={onRefreshUri}>
                        Retry
                      </button>
                    )}
                    <button type="button" className="noggin-banner-action" onClick={onClose}>
                      Close
                    </button>
                  </span>
                )}
              >
                {data.error}
              </NogginBanner>
            </div>
          )}

          {!data.missing && !data.error && isHttpUri(uri) && (onRefreshUri || onSaveLocalCopy) && (
            <div className="noggin-stack-pane-banner">
              <div className="noggin-stack-url-bar" role="status">
                <span className="noggin-stack-url-bar-label">
                  <Icon name="globe" />
                  <span>Public URL · read-only</span>
                </span>
                <span className="noggin-stack-pane-banner-actions">
                  {onRefreshUri && (
                    <button type="button" className="noggin-stack-inline-btn" onClick={onRefreshUri}>
                      <Icon name="refresh" /> Refresh
                    </button>
                  )}
                  {bannerButton('noggin-stack-inline-btn primary', 'Save local copy…', 'local-copy', 'Saving a local copy', onSaveLocalCopy)}
                </span>
              </div>
            </div>
          )}

          {data.noggin && !data.missing && !readOnly && <UnnamedChangesOffer noggin={data.noggin} />}

          {data.missing && !data.noggin ? (
            <div className="noggin-stack-missing-body">
              {counts ? `Last observed: ${counts.done}/${counts.total} done` : 'This noggin file could not be found on disk.'}
            </div>
          ) : (
            <NogginPaneToolsContext.Provider value={paneToolsContext}>
              {renderBody(data)}
            </NogginPaneToolsContext.Provider>
          )}
          {single && !toolsHostedInToolbar && globalSettingsPalette}
        </div>
      )}
      {instructionsDialog}
    </section>
  );
}

/** @public Vertical stack of collapsible {@link NogginPane} instances with draggable splitters and undo-close toast. */
export function NogginPaneStack(props: NogginPaneStackProps): ReactElement {
  const {
    store, mode = 'stack', getPaneData, workspacePath, settingsEnabled, globalSettingsPalette,
    renderPaneBody, emptyState,
    onRenameTitle, onDidClose, onDidUndoClose,
    onRefreshUri, onLocateMissing, onRecreateMissing, onSaveLocalCopy, onCopyUri, onViewSource, onRunSkill,
    onDropOpen, className,
  } = props;
  const isSingle = mode === 'single';

  const [, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => store.onDidChange(bump).dispose, [store]);

  const panes = store.panes;
  const focusedUri = store.focusedUri;
  const lastClosed = store.lastClosed;

  // Auto-dismiss the undo-close toast after 5s.
  useEffect(() => {
    if (!lastClosed) return;
    const timer = window.setTimeout(() => store.dismissUndo(), UNDO_TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [lastClosed, store]);

  const paneRefs = useRef<Map<string, HTMLElement>>(new Map());
  const setPaneRef = useCallback((uri: string) => (el: HTMLElement | null) => {
    if (el) paneRefs.current.set(uri, el);
    else paneRefs.current.delete(uri);
  }, []);

  const [draggingSplit, setDraggingSplit] = useState<string | null>(null);
  const startSplitResize = useCallback(
    (topEntry: NogginStackEntry, botEntry: NogginStackEntry, e: ReactMouseEvent) => {
      e.preventDefault();
      const topEl = paneRefs.current.get(topEntry.uri);
      const botEl = paneRefs.current.get(botEntry.uri);
      if (!topEl || !botEl) return;
      const startY = e.clientY;
      const startTopH = topEl.getBoundingClientRect().height;
      const startBotH = botEl.getBoundingClientRect().height;
      const totalH = startTopH + startBotH;
      if (totalH <= MIN_PANE_HEIGHT * 2) return;
      const totalWeight = topEntry.weight + botEntry.weight;

      const splitKey = `${topEntry.uri}::${botEntry.uri}`;
      setDraggingSplit(splitKey);
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';

      const onMove = (ev: MouseEvent) => {
        const dy = ev.clientY - startY;
        const nextTopH = Math.max(MIN_PANE_HEIGHT, Math.min(totalH - MIN_PANE_HEIGHT, startTopH + dy));
        const ratio = nextTopH / totalH;
        store.setWeights(topEntry.uri, botEntry.uri, totalWeight * ratio, totalWeight * (1 - ratio));
      };
      const onUp = () => {
        setDraggingSplit(null);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    [store],
  );

  // Drop-between-panes state for opening `.yaml` files or URLs.
  const [dropInsertAt, setDropInsertAt] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const isOverAttachmentDropZone = (target: EventTarget | null): boolean =>
    Boolean((target as HTMLElement | null)?.closest?.('[data-attachment-drop-zone="true"]'));

  const computeInsertIndex = (clientY: number): number => {
    for (let i = 0; i < panes.length; i++) {
      const el = paneRefs.current.get(panes[i]!.uri);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) return i;
    }
    return panes.length;
  };

  const onDragOver = (e: ReactDragEvent<HTMLDivElement>) => {
    if (!onDropOpen) return;
    if (isOverAttachmentDropZone(e.target)) {
      if (dropInsertAt !== null) setDropInsertAt(null);
      return;
    }
    if (!isLikelyNogginDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDropInsertAt(computeInsertIndex(e.clientY));
  };

  const onDragLeave = (e: ReactDragEvent<HTMLDivElement>) => {
    const related = e.relatedTarget as Node | null;
    if (!related || !rootRef.current?.contains(related)) {
      setDropInsertAt(null);
    }
  };

  const onDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    const insertAt = dropInsertAt ?? 0;
    setDropInsertAt(null);
    if (!onDropOpen || e.defaultPrevented || isOverAttachmentDropZone(e.target)) return;
    const files = Array.from(e.dataTransfer?.files ?? []);
    const uri = extractDroppedUri(e.dataTransfer);
    if (files.length === 0 && !uri) return;
    e.preventDefault();
    void openDropped((opts) => onDropOpen({ files, uri, insertAt }, opts));
  };

  const handleClose = useCallback((uri: string) => {
    store.close(uri);
    onDidClose?.(uri);
  }, [store, onDidClose]);

  const handleUndoClose = useCallback(() => {
    const restored = store.undoClose();
    if (restored) onDidUndoClose?.(restored);
  }, [store, onDidUndoClose]);

  const anyExpanded = isSingle ? panes.length > 0 : panes.some((p) => p.expanded);
  const activeEntry = useMemo(() => {
    if (!isSingle || panes.length === 0) return null;
    if (focusedUri) {
      const target = normalizeStackUri(focusedUri);
      const match = panes.find((p) => normalizeStackUri(p.uri) === target);
      if (match) return match;
    }
    return panes[0] ?? null;
  }, [isSingle, panes, focusedUri]);
  const closedLabel = lastClosed
    ? (getPaneData(lastClosed.uri).title?.trim() || displayLocationLabel(lastClosed.uri))
    : '';

  return (
    <div
      ref={rootRef}
      className={cn(
        'noggin-pane-stack',
        isSingle && 'noggin-pane-stack--single',
        !anyExpanded && panes.length > 0 && 'noggin-pane-stack--all-collapsed',
        className,
      )}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {panes.length === 0 ? (
        <div className="noggin-pane-stack-empty">
          {dropInsertAt !== null && (
            <div className="noggin-pane-drop-line" role="status">
              <Icon name="file" />
              <span>Drop to open noggin</span>
            </div>
          )}
          {emptyState ?? null}
          {isSingle && globalSettingsPalette}
        </div>
      ) : isSingle && activeEntry ? (
        <>
          {dropInsertAt !== null && (
            <div className="noggin-pane-drop-line" role="status">
              <Icon name="file" />
              <span>Drop to open noggin</span>
            </div>
          )}
          <NogginPane
            key={activeEntry.uri}
            entry={activeEntry}
            data={getPaneData(activeEntry.uri)}
            index={0}
            totalPanes={panes.length}
            focused
            single
            workspacePath={workspacePath}
            settingsEnabled={settingsEnabled}
            globalSettingsPalette={globalSettingsPalette}
            paneRef={setPaneRef(activeEntry.uri)}
            onToggleExpanded={() => {}}
            onFocus={() => store.setFocused(activeEntry.uri)}
            onRenameTitle={onRenameTitle ? (next, opts) => onRenameTitle(activeEntry.uri, next, opts) : undefined}
            onClose={() => handleClose(activeEntry.uri)}
            onRefreshUri={onRefreshUri ? () => onRefreshUri(activeEntry.uri) : undefined}
            onLocateMissing={onLocateMissing ? (opts) => onLocateMissing(activeEntry.uri, opts) : undefined}
            onRecreateMissing={onRecreateMissing ? (opts) => onRecreateMissing(activeEntry.uri, opts) : undefined}
            onSaveLocalCopy={onSaveLocalCopy ? (opts) => onSaveLocalCopy(activeEntry.uri, opts) : undefined}
            onCopyUri={onCopyUri}
            onViewSource={onViewSource}
            onRunSkill={onRunSkill ? (skill, mode) => onRunSkill(activeEntry.uri, skill, mode) : undefined}
            renderBody={renderPaneBody}
          />
        </>
      ) : (
        <>
          {panes.map((entry, idx) => {
            const data = getPaneData(entry.uri);
            const nextEntry = panes[idx + 1];
            const showSplitter = entry.expanded && Boolean(nextEntry?.expanded);
            const splitKey = nextEntry ? `${entry.uri}::${nextEntry.uri}` : '';
            return (
              <Fragment key={entry.uri}>
                {dropInsertAt === idx && (
                  <div className="noggin-pane-drop-line" role="status">
                    <Icon name="file" />
                    <span>Drop here to open as pane</span>
                  </div>
                )}
                <NogginPane
                  entry={entry}
                  data={data}
                  index={idx}
                  totalPanes={panes.length}
                  focused={focusedUri === entry.uri}
                  workspacePath={workspacePath}
                  settingsEnabled={settingsEnabled}
                  paneRef={setPaneRef(entry.uri)}
                  onToggleExpanded={() => store.toggleExpanded(entry.uri)}
                  onFocus={() => store.setFocused(entry.uri)}
                  onRenameTitle={onRenameTitle ? (next, opts) => onRenameTitle(entry.uri, next, opts) : undefined}
                  onMoveUp={idx > 0 ? () => store.move(entry.uri, -1) : undefined}
                  onMoveDown={idx < panes.length - 1 ? () => store.move(entry.uri, 1) : undefined}
                  onClose={() => handleClose(entry.uri)}
                  onCloseOthers={panes.length > 1 ? () => {
                    const others = panes.filter((p) => p.uri !== entry.uri).map((p) => p.uri);
                    store.closeOthers(entry.uri);
                    for (const u of others) onDidClose?.(u);
                  } : undefined}
                  onRefreshUri={onRefreshUri ? () => onRefreshUri(entry.uri) : undefined}
                  onLocateMissing={onLocateMissing ? (opts) => onLocateMissing(entry.uri, opts) : undefined}
                  onRecreateMissing={onRecreateMissing ? (opts) => onRecreateMissing(entry.uri, opts) : undefined}
                  onSaveLocalCopy={onSaveLocalCopy ? (opts) => onSaveLocalCopy(entry.uri, opts) : undefined}
                  onCopyUri={onCopyUri}
                  onViewSource={onViewSource}
                  onRunSkill={onRunSkill ? (skill, mode) => onRunSkill(entry.uri, skill, mode) : undefined}
                  renderBody={renderPaneBody}
                />
                {showSplitter && nextEntry && (
                  <div
                    className={cn(
                      'noggin-pane-splitter',
                      draggingSplit === splitKey && 'noggin-pane-splitter--dragging',
                    )}
                    role="separator"
                    tabIndex={0}
                    aria-label="Resize panes"
                    aria-orientation="horizontal"
                    title="Drag to resize panes · Double-click to equalize"
                    onMouseDown={(e) => startSplitResize(entry, nextEntry, e)}
                    onDoubleClick={() => store.resetWeights(entry.uri, nextEntry.uri)}
                  />
                )}
              </Fragment>
            );
          })}
          {dropInsertAt === panes.length && (
            <div className="noggin-pane-drop-line" role="status">
              <Icon name="file" />
              <span>Drop here to open as pane</span>
            </div>
          )}
        </>
      )}

      {lastClosed && (
        <div className="noggin-pane-undo-toast" role="status" aria-live="polite">
          <span className="noggin-pane-undo-msg">
            Closed <strong>{closedLabel}</strong>
          </span>
          <button type="button" className="noggin-pane-undo-btn" onClick={handleUndoClose}>
            Undo
          </button>
          <button
            type="button"
            className="noggin-stack-pane-tool"
            aria-label="Dismiss"
            title="Dismiss"
            onClick={() => store.dismissUndo()}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
    </div>
  );
}
