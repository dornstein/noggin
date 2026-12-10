// NogginPaneStack + NogginPane — shared stackable collapsible panes for
// multi-noggin hosts (Copilot Canvas and Electron Desktop).
//
// Each open noggin renders as a collapsible pane in a vertical stack:
//   - Header: chevron + title (if set) or path/URI (never both; no leading icon).
//   - In-workspace noggins carry a small tinted folder superscript on the title
//     (and untitled in-workspace noggins shorten to `.\relative\path`).
//   - Adjacent expanded panes get a draggable horizontal splitter (double-click equalizes).
//   - Collapsed panes show a compact done/total completion micro-bar.
//   - Each pane isolates its own settings, overflow menu, close button, and
//     recovery banners (missing file, error, read-only URL refresh/copy).

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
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
import { Icon } from './Icon';
import {
  WorkspaceFolderIcon,
  createWorkspaceFolderIconElement,
} from './WorkspaceFolderIcon';
import { cn } from './cn';
import { NogginBanner } from './NogginBanner';
import { PerNogginSettings } from './NogginSettings';
import { DropdownActionsMenu } from './internal/TreeContextMenuView';
import { copyText } from './internal/clipboard';
import { NogginPaneToolsContext } from './internal/paneToolsContext';
import {
  displayLocationLabel,
  isUriInWorkspace,
  normalizeWorkspacePath,
  relativePathInWorkspace,
  type NogginStackEntry,
  type NogginStackStore,
} from './nogginStackStore';
import type { TreeContextMenuEntry } from './types';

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
  readonly workspacePath?: string | null;
  readonly settingsEnabled?: boolean;
  readonly onToggleExpanded: () => void;
  readonly onFocus: () => void;
  readonly onRenameTitle?: (nextTitle: string) => void | Promise<void>;
  readonly onMoveUp?: () => void;
  readonly onMoveDown?: () => void;
  readonly onClose: () => void;
  readonly onCloseOthers?: () => void;
  readonly onRefreshUri?: () => void;
  readonly onLocateMissing?: () => void;
  readonly onRecreateMissing?: () => void;
  readonly onSaveLocalCopy?: () => void;
  readonly onCopyUri?: (uri: string) => void;
  readonly renderBody: (data: NogginPaneData) => ReactNode;
  readonly paneRef?: (el: HTMLElement | null) => void;
}

/** @public Props for {@link NogginPaneStack}. */
export interface NogginPaneStackProps {
  readonly store: NogginStackStore;
  /** Lookup live/cached data for each open URI in `store.panes`. */
  readonly getPaneData: (uri: string) => NogginPaneData;
  /** Optional attached workspace folder path (highlights in-folder panes). */
  readonly workspacePath?: string | null;
  /** Increment to replay the Kinetic Handoff flying folder badge (e.g. on cross-session reveal). */
  readonly workspaceTransitionKey?: number;
  /** Whether PerNogginSettings gear is enabled (typically true when SettingsStore is connected). */
  readonly settingsEnabled?: boolean;
  /** Render the expanded body of one noggin pane (typically `<NogginTree />`). */
  readonly renderPaneBody: (data: NogginPaneData) => ReactNode;
  /** Rendered when `store.panes` is empty (typically `<NogginEmptyLauncher />`). */
  readonly emptyState?: ReactNode;
  /** Called when a pane title is edited inline. Defaults to calling `noggin.setTitle`. */
  readonly onRenameTitle?: (uri: string, nextTitle: string) => void | Promise<void>;
  /** Called when the user closes a pane (after `store.close(uri)`). */
  readonly onDidClose?: (uri: string) => void;
  /** Called when the user undoes a close (after `store.undoClose()`). */
  readonly onDidUndoClose?: (uri: string) => void;
  /** Refresh a read-only URL or retry a failed open. */
  readonly onRefreshUri?: (uri: string) => void;
  /** Locate a missing local file (e.g. via OS file picker). */
  readonly onLocateMissing?: (uri: string) => void;
  /** Recreate a missing local `.yaml` file. */
  readonly onRecreateMissing?: (uri: string) => void;
  /** Save a local writable copy of a read-only URL noggin. */
  readonly onSaveLocalCopy?: (uri: string) => void;
  /** Optional notification when the user copies a pane URI. */
  readonly onCopyUri?: (uri: string) => void;
  /** Handle a `.yaml` file or URL dropped between panes. */
  readonly onDropOpen?: (payload: StackDropOpenPayload) => void;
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
  if (!dt) return false;
  const types = Array.from(dt.types ?? []);
  if (types.includes('application/vnd.code.symbols')) return false;
  if (types.includes('Files')) return true;
  if (types.includes('text/uri-list')) return true;
  return false;
}

/** @public One collapsible noggin pane inside a {@link NogginPaneStack}. */
export function NogginPane(props: NogginPaneProps): ReactElement {
  const {
    entry, data, index, totalPanes, focused, workspacePath,
    settingsEnabled = true,
    onToggleExpanded, onFocus, onRenameTitle,
    onMoveUp, onMoveDown, onClose, onCloseOthers,
    onRefreshUri, onLocateMissing, onRecreateMissing, onSaveLocalCopy, onCopyUri,
    renderBody, paneRef,
  } = props;

  const { uri, expanded, weight } = entry;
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
      void onRenameTitle(trimmed);
    } else if (noggin) {
      void noggin.setTitle({ title: trimmed });
    }
  };

  const counts = useMemo(
    () => computeCounts(data),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.noggin, data.tick, data.itemsDone, data.itemsTotal],
  );

  const buildMenuEntries = useCallback((): TreeContextMenuEntry[] => {
    const entries: TreeContextMenuEntry[] = [];
    if (index > 0 && onMoveUp) {
      entries.push({ kind: 'item', key: 'move-up', label: 'Move up', icon: 'arrow-up', onClick: onMoveUp });
    }
    if (index < totalPanes - 1 && onMoveDown) {
      entries.push({ kind: 'item', key: 'move-down', label: 'Move down', icon: 'arrow-down', onClick: onMoveDown });
    }
    if (entries.length > 0) entries.push({ kind: 'separator', key: 'sep-move' });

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
    entries.push({ kind: 'separator', key: 'sep-close' });
    entries.push({ kind: 'item', key: 'close', label: 'Close', icon: 'close', onClick: onClose });
    if (totalPanes > 1 && onCloseOthers) {
      entries.push({ kind: 'item', key: 'close-others', label: 'Close others', icon: 'close-all', onClick: onCloseOthers });
    }
    return entries;
  }, [index, totalPanes, uri, onMoveUp, onMoveDown, onRefreshUri, onCopyUri, onClose, onCloseOthers]);

  const renderWsSuperscript = (trackAnimation: boolean) => (inWorkspace ? (
    <sup
      className="noggin-pane-ws-sup"
      data-workspace-sup={trackAnimation ? 'true' : undefined}
      title={workspacePath ? `In ${workspacePath}` : 'In active folder'}
      aria-label="In active folder"
    >
      <WorkspaceFolderIcon size={11} />
    </sup>
  ) : null);

  const renderHeading = (trackAnimation: boolean) => {
    const sup = renderWsSuperscript(trackAnimation);
    if (hasTitle) {
      return (
        <>
          <span className="noggin-pane-title-text">{rawTitle}</span>
          {sup}
        </>
      );
    }
    if (relPath) {
      return (
        <>
          <span className="noggin-pane-title-text noggin-pane-title-path">
            <span className="noggin-pane-rel-prefix">{relPath.slice(0, 2)}</span>
            {relPath.slice(2)}
          </span>
          {sup}
        </>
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

  const renderTitleAndBadges = (source: 'header' | 'crown', trackAnimation: boolean) => (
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
          {renderHeading(trackAnimation)}
        </button>
      )}

      {readOnly && (
        <span className="noggin-stack-pane-readonly" title="Read-only" aria-label="Read-only">
          <Icon name="lock-small" />
        </span>
      )}
    </>
  );

  const renderIdentityRow = (source: 'header' | 'crown', trackAnimation: boolean) => (
    <>
      {renderChevronButton()}
      {renderTitleAndBadges(source, trackAnimation)}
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

  const settingsButton = expanded ? (
    <PerNogginSettings
      noggin={noggin}
      location={uri}
      trigger={(
        <button
          type="button"
          className="noggin-stack-pane-tool"
          aria-label={`Noggin settings (${paneLabel})`}
          title="Noggin settings"
          disabled={!noggin || !settingsEnabled}
        >
          <Icon name="settings-gear" />
        </button>
      )}
    />
  ) : null;

  const paneCrown = (
    <div
      className="noggin-tree-toolbar-crown-title"
      onClick={() => onToggleExpanded()}
      title={fullDisplay}
    >
      {renderTitleAndBadges('crown', true)}
      <span className="noggin-tree-toolbar-crown-actions" onClick={(e) => e.stopPropagation()}>
        {renderChevronButton()}
        {closeButton}
      </span>
    </div>
  );

  const paneActionButtons = (
    <>
      {settingsButton}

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
      crown: paneCrown,
      settingsButton,
      paneLabel,
      buildPaneMenuEntries: buildMenuEntries,
      setHostedInToolbar: setToolsHostedInToolbar,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [expanded, noggin, uri, paneLabel, settingsEnabled, buildMenuEntries, onClose, editing, draft, rawTitle, relPath, inWorkspace, workspacePath, readOnly, canEditTitle, onToggleExpanded],
  );

  const showHeader = !expanded || !toolsHostedInToolbar;

  return (
    <section
      ref={paneRef}
      className={cn(
        'noggin-stack-pane',
        expanded && 'noggin-stack-pane--expanded',
        focused && 'noggin-stack-pane--focused',
        inWorkspace && 'noggin-stack-pane--in-workspace',
      )}
      data-pane-uri={uri}
      data-open={expanded}
      aria-label={paneLabel}
      style={expanded ? { flex: `${weight} 1 0` } : undefined}
      onMouseDown={onFocus}
    >
      {showHeader && (
        <div
          className="noggin-stack-pane-header"
          onClick={() => onToggleExpanded()}
          title={fullDisplay}
        >
          {renderIdentityRow('header', true)}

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
                    {onLocateMissing && (
                      <button type="button" className="noggin-banner-action" onClick={onLocateMissing}>
                        Locate…
                      </button>
                    )}
                    {onRecreateMissing && (
                      <button type="button" className="noggin-banner-action" onClick={onRecreateMissing}>
                        Recreate
                      </button>
                    )}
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
                  {onSaveLocalCopy && (
                    <button type="button" className="noggin-stack-inline-btn primary" onClick={onSaveLocalCopy}>
                      Save local copy…
                    </button>
                  )}
                </span>
              </div>
            </div>
          )}

          {data.missing ? (
            <div className="noggin-stack-missing-body">
              {counts ? `Last observed: ${counts.done}/${counts.total} done` : 'This noggin file could not be found on disk.'}
            </div>
          ) : (
            <NogginPaneToolsContext.Provider value={paneToolsContext}>
              {renderBody(data)}
            </NogginPaneToolsContext.Provider>
          )}
        </div>
      )}
    </section>
  );
}

function isMotionReduced(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return true;
  if (document.documentElement.dataset.nogginIgnoreReducedMotion === 'true') return false;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

/** @public Vertical stack of collapsible {@link NogginPane} instances with draggable splitters and undo-close toast. */
export function NogginPaneStack(props: NogginPaneStackProps): ReactElement {
  const {
    store, getPaneData, workspacePath, workspaceTransitionKey = 0, settingsEnabled,
    renderPaneBody, emptyState,
    onRenameTitle, onDidClose, onDidUndoClose,
    onRefreshUri, onLocateMissing, onRecreateMissing, onSaveLocalCopy, onCopyUri,
    onDropOpen, className,
  } = props;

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

  // Kinetic Handoff ("Flying Folder Badge"): on workspace switch (in-place or
  // cross-session reveal via `workspaceTransitionKey`), launch a transient folder
  // badge from the global workspace pill (or previous in-folder pane superscript)
  // along a curved arc directly into each matching pane's superscript slot.
  const normalizedWs = normalizeWorkspacePath(workspacePath);
  const prevWsRef = useRef<string | null>(normalizedWs);
  const prevKeyRef = useRef<number>(workspaceTransitionKey);
  const lastMatchSupRectRef = useRef<{ left: number; top: number; width: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const rootEl = rootRef.current;
    const prevWs = prevWsRef.current;
    const prevKey = prevKeyRef.current;
    const wsChangedInPlace = prevWs !== normalizedWs && Boolean(prevWs);
    const keyChanged = prevKey !== workspaceTransitionKey;
    prevWsRef.current = normalizedWs;
    prevKeyRef.current = workspaceTransitionKey;

    const prevSupRect = lastMatchSupRectRef.current;
    const measureFirstMatchSup = () => {
      const first = rootEl?.querySelector<HTMLElement>('[data-workspace-sup="true"]');
      if (!first) return null;
      const r = first.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
    };

    const shouldAnimate = Boolean(normalizedWs) && (wsChangedInPlace || keyChanged);
    if (!shouldAnimate || !rootEl || isMotionReduced()) {
      lastMatchSupRectRef.current = measureFirstMatchSup();
      return;
    }

    const targets = Array.from(rootEl.querySelectorAll<HTMLElement>('[data-workspace-sup="true"]'))
      .map((sup) => ({ sup, rect: sup.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width > 0 && rect.height > 0);

    lastMatchSupRectRef.current = targets[0]
      ? { left: targets[0].rect.left, top: targets[0].rect.top, width: targets[0].rect.width, height: targets[0].rect.height }
      : null;

    if (targets.length === 0 || typeof Element === 'undefined' || typeof Element.prototype.animate !== 'function') {
      return;
    }

    // Prefer the previous matching pane's superscript on an in-place swap;
    // fall back to the global workspace pill's folder icon on session-switch reveal.
    const pillIcon = (rootEl.parentElement?.querySelector<HTMLElement>('[data-workspace-pill-icon="true"]')
      ?? document.querySelector<HTMLElement>('[data-workspace-pill-icon="true"]'));
    const pillRect = pillIcon?.getBoundingClientRect();
    const validPillRect = pillRect && pillRect.width > 0 && pillRect.height > 0 ? pillRect : null;
    const originRect = (wsChangedInPlace && !keyChanged && prevSupRect) || validPillRect;
    if (!originRect) return;

    const startX = originRect.left + originRect.width / 2 - 9;
    const startY = originRect.top + originRect.height / 2 - 9;

    const cleanups: Array<() => void> = [];
    const timers: number[] = [];

    targets.forEach(({ sup, rect }, idx) => {
      const header = sup.closest<HTMLElement>('.noggin-stack-pane-header, .noggin-tree-toolbar-crown-title');
      const endX = rect.left + rect.width / 2 - 9;
      const endY = rect.top + rect.height / 2 - 9;
      const midX = (startX + endX) / 2 + (startX > endX ? -24 : 24);
      const midY = (startY + endY) / 2 - 14;

      sup.classList.remove('noggin-pane-ws-sup--land');
      sup.classList.add('noggin-pane-ws-sup--in-flight');

      const flyer = document.createElement('span');
      flyer.className = 'noggin-ws-flying-folder';
      flyer.setAttribute('aria-hidden', 'true');
      flyer.appendChild(createWorkspaceFolderIconElement(12));
      document.body.appendChild(flyer);

      const anim = flyer.animate([
        { transform: `translate(${startX}px, ${startY}px) scale(1.12)`, opacity: 0.95 },
        { transform: `translate(${midX}px, ${midY}px) scale(0.95)`, opacity: 1, offset: 0.52 },
        { transform: `translate(${endX}px, ${endY}px) scale(0.78)`, opacity: 0.95 },
      ], {
        duration: 400,
        delay: idx * 55,
        easing: 'cubic-bezier(0.25, 0.85, 0.3, 1)',
        fill: 'forwards',
      });

      let finished = false;
      const finish = (showLanding: boolean) => {
        if (finished) return;
        finished = true;
        flyer.remove();
        sup.classList.remove('noggin-pane-ws-sup--in-flight');
        if (!showLanding) return;
        sup.classList.remove('noggin-pane-ws-sup--land');
        void sup.offsetWidth;
        sup.classList.add('noggin-pane-ws-sup--land');
        if (header) {
          header.classList.remove('noggin-stack-pane-header--ws-land');
          void header.offsetWidth;
          header.classList.add('noggin-stack-pane-header--ws-land');
        }
        const t = window.setTimeout(() => {
          sup.classList.remove('noggin-pane-ws-sup--land');
          header?.classList.remove('noggin-stack-pane-header--ws-land');
        }, 420);
        timers.push(t);
      };

      anim.onfinish = () => finish(true);
      anim.oncancel = () => finish(false);
      cleanups.push(() => {
        try { anim.cancel(); } catch { /* ignore */ }
        finish(false);
      });
    });

    return () => {
      for (const fn of cleanups) fn();
      for (const t of timers) window.clearTimeout(t);
    };
  }, [normalizedWs, workspaceTransitionKey]);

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
    onDropOpen({ files, uri, insertAt });
  };

  const handleClose = useCallback((uri: string) => {
    store.close(uri);
    onDidClose?.(uri);
  }, [store, onDidClose]);

  const handleUndoClose = useCallback(() => {
    const restored = store.undoClose();
    if (restored) onDidUndoClose?.(restored);
  }, [store, onDidUndoClose]);

  const anyExpanded = panes.some((p) => p.expanded);
  const closedLabel = lastClosed
    ? (getPaneData(lastClosed.uri).title?.trim() || displayLocationLabel(lastClosed.uri))
    : '';

  return (
    <div
      ref={rootRef}
      className={cn(
        'noggin-pane-stack',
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
              <span>Drop to open as noggin pane</span>
            </div>
          )}
          {emptyState ?? null}
        </div>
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
                  onRenameTitle={onRenameTitle ? (next) => onRenameTitle(entry.uri, next) : undefined}
                  onMoveUp={idx > 0 ? () => store.move(entry.uri, -1) : undefined}
                  onMoveDown={idx < panes.length - 1 ? () => store.move(entry.uri, 1) : undefined}
                  onClose={() => handleClose(entry.uri)}
                  onCloseOthers={panes.length > 1 ? () => {
                    const others = panes.filter((p) => p.uri !== entry.uri).map((p) => p.uri);
                    store.closeOthers(entry.uri);
                    for (const u of others) onDidClose?.(u);
                  } : undefined}
                  onRefreshUri={onRefreshUri ? () => onRefreshUri(entry.uri) : undefined}
                  onLocateMissing={onLocateMissing ? () => onLocateMissing(entry.uri) : undefined}
                  onRecreateMissing={onRecreateMissing ? () => onRecreateMissing(entry.uri) : undefined}
                  onSaveLocalCopy={onSaveLocalCopy ? () => onSaveLocalCopy(entry.uri) : undefined}
                  onCopyUri={onCopyUri}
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
