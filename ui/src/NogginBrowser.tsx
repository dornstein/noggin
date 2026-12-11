// NogginBrowser — unified Radix Dialog modal for browsing, searching,
// opening from real providers (Workspace, Local file, Public URL),
// pasting paths/URIs directly, and creating a new noggin.
//
// Shared by Copilot Canvas and Electron Desktop so both hosts get the
// exact same multi-noggin open/create experience.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Icon } from './Icon';
import { WorkspaceFolderIcon } from './WorkspaceFolderIcon';
import { cn } from './cn';
import type { NogginBrowserEntry } from './NogginEmptyLauncher';
import {
  displayLocationLabel,
  folderDisplayName,
  normalizeStackUri,
  normalizeWorkspacePath,
  relativePathInWorkspace,
  rewriteGithubBlobUrl,
  slugifyNogginFilename,
} from './nogginStackStore';

/** @public Source filter tabs in {@link NogginBrowser}. */
export type NogginBrowserTab = 'all' | 'workspace' | 'file' | 'url';

/** @public Active view inside {@link NogginBrowser}. */
export type NogginBrowserMode = 'browse' | 'new';

/** @public Props for {@link NogginBrowser}. */
export interface NogginBrowserProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly initialMode?: NogginBrowserMode;
  readonly initialTab?: NogginBrowserTab;
  /** Optional attached workspace folder path (enables `Workspace` tab and create destination). */
  readonly workspacePath?: string | null;
  /** Auto-discovered noggins inside `workspacePath`. */
  readonly workspaceNoggins?: readonly NogginBrowserEntry[];
  /** Currently open pane URIs in stack order. */
  readonly openUris: readonly string[];
  /** Shared User recent noggin URIs, most recent first. */
  readonly recents: readonly string[];
  /** Optional known metadata (title, counts) keyed by URI. */
  readonly metadataByUri?: Readonly<Record<string, Omit<NogginBrowserEntry, 'uri'>>>;
  /** Open a URI (or raw path/URL input typed into the omnibox; host resolves bare paths). */
  readonly onOpenLocation: (locationOrUri: string) => void | Promise<void>;
  /** Optional close button for currently open panes listed under `Open`. */
  readonly onCloseUri?: (uri: string) => void;
  /** Trigger native OS file picker (`provider.open('file://')`). Returns chosen canonical URI or null. */
  readonly onBrowseOsFile?: () => Promise<string | null>;
  /** Create a new noggin directly inside `workspacePath` (returns created canonical URI or null). */
  readonly onCreateInWorkspace?: (opts: { title: string; filename: string }) => Promise<string | null>;
  /** Trigger native OS save dialog (`provider.create('file://')`). Returns created canonical URI or null. */
  readonly onCreateChooseFolder?: (opts: { title: string; defaultFilename: string }) => Promise<string | null>;
}

function isHttpUri(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function isDirectLocationInput(value: string): 'url' | 'path' | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return 'url';
  if (/^file:\/\//i.test(trimmed)) return 'path';
  if (/^([~./\\]|[A-Za-z]:[\\/])/.test(trimmed)) return 'path';
  if (/\.(ya?ml)$/i.test(trimmed) && !/\s/.test(trimmed)) return 'path';
  return null;
}

function ProgressMini({ done, total }: { done?: number | null; total?: number | null }): ReactElement | null {
  if (typeof done !== 'number' || typeof total !== 'number') return null;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <span className="noggin-stack-pane-progress" title={`${done} of ${total} done`}>
      <span className="noggin-stack-pane-progress-track" aria-hidden="true">
        <span className="noggin-stack-pane-progress-fill" style={{ width: `${pct}%` }} />
      </span>
      <span>{done}/{total}</span>
    </span>
  );
}

/** @public Unified Browse / Sources / New noggin modal shared across hosts. */
export function NogginBrowser({
  open,
  onOpenChange,
  initialMode = 'browse',
  initialTab = 'all',
  workspacePath,
  workspaceNoggins = [],
  openUris,
  recents,
  metadataByUri = {},
  onOpenLocation,
  onCloseUri,
  onBrowseOsFile,
  onCreateInWorkspace,
  onCreateChooseFolder,
}: NogginBrowserProps): ReactElement {
  const ws = normalizeWorkspacePath(workspacePath);
  const [mode, setMode] = useState<NogginBrowserMode>(initialMode);
  const [tab, setTab] = useState<NogginBrowserTab>(initialTab);
  const [query, setQuery] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newDest, setNewDest] = useState<'workspace' | 'disk'>(ws ? 'workspace' : 'disk');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement | null>(null);
  const newTitleRef = useRef<HTMLInputElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  // Reset modal state on open.
  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setTab(initialTab === 'workspace' && !ws ? 'all' : initialTab);
    setQuery('');
    setUrlInput('');
    setNewTitle('');
    setNewDest(ws && onCreateInWorkspace ? 'workspace' : 'disk');
    setBusy(false);
    setError(null);
  }, [open, initialMode, initialTab, ws, onCreateInWorkspace]);

  // Focus the right input on view switch.
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      if (mode === 'new') newTitleRef.current?.focus();
      else if (tab === 'url') urlInputRef.current?.focus();
      else searchRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(t);
  }, [open, mode, tab]);

  const effectiveTab: NogginBrowserTab = tab === 'workspace' && !ws ? 'all' : tab;

  const lookupMeta = (uri: string): Omit<NogginBrowserEntry, 'uri'> => {
    const direct = metadataByUri[uri];
    if (direct) return direct;
    const norm = normalizeStackUri(uri);
    for (const [k, v] of Object.entries(metadataByUri)) {
      if (normalizeStackUri(k) === norm) return v;
    }
    const wsMatch = workspaceNoggins.find((w) => normalizeStackUri(w.uri) === norm);
    return wsMatch ?? {};
  };

  const openSet = useMemo(() => new Set(openUris.map(normalizeStackUri)), [openUris]);

  const trimmedQuery = query.trim();
  const queryLower = trimmedQuery.toLowerCase();
  const directKind = isDirectLocationInput(trimmedQuery);
  const directUrlInfo = directKind === 'url' ? rewriteGithubBlobUrl(trimmedQuery) : null;

  const matchesQuery = (uri: string, title?: string | null): boolean => {
    if (!queryLower) return true;
    const display = displayLocationLabel(uri).toLowerCase();
    const rel = (relativePathInWorkspace(uri, ws) ?? '').toLowerCase();
    return uri.toLowerCase().includes(queryLower)
      || display.includes(queryLower)
      || rel.includes(queryLower)
      || (title ?? '').toLowerCase().includes(queryLower);
  };

  const openEntries = useMemo(
    () => openUris
      .map((uri) => ({ uri, ...lookupMeta(uri) }))
      .filter((e) => matchesQuery(e.uri, e.title)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openUris, metadataByUri, workspaceNoggins, queryLower, ws],
  );

  const wsEntriesUnopened = useMemo(
    () => workspaceNoggins.filter((e) => !openSet.has(normalizeStackUri(e.uri)) && matchesQuery(e.uri, e.title)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspaceNoggins, openSet, queryLower, ws],
  );

  const wsEntriesAll = useMemo(
    () => workspaceNoggins.filter((e) => matchesQuery(e.uri, e.title)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspaceNoggins, queryLower, ws],
  );

  const wsUriSet = useMemo(() => new Set(workspaceNoggins.map((w) => normalizeStackUri(w.uri))), [workspaceNoggins]);

  const recentEntries = useMemo(
    () => recents
      .filter((uri) => {
        const norm = normalizeStackUri(uri);
        return !openSet.has(norm) && !wsUriSet.has(norm);
      })
      .map((uri) => ({ uri, ...lookupMeta(uri) }))
      .filter((e) => matchesQuery(e.uri, e.title)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recents, openSet, wsUriSet, metadataByUri, queryLower, ws],
  );

  const localRecentEntries = useMemo(
    () => [...openUris, ...recents]
      .filter((uri, i, arr) => !isHttpUri(uri) && arr.findIndex((x) => normalizeStackUri(x) === normalizeStackUri(uri)) === i)
      .map((uri) => ({ uri, ...lookupMeta(uri) }))
      .filter((e) => matchesQuery(e.uri, e.title)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openUris, recents, metadataByUri, queryLower, ws],
  );

  const urlRecentEntries = useMemo(
    () => [...openUris, ...recents]
      .filter((uri, i, arr) => isHttpUri(uri) && arr.findIndex((x) => normalizeStackUri(x) === normalizeStackUri(uri)) === i)
      .map((uri) => ({ uri, ...lookupMeta(uri) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openUris, recents, metadataByUri],
  );

  const runOpen = async (rawTarget: string) => {
    const trimmed = rawTarget.trim();
    if (!trimmed || busy) return;
    const target = isHttpUri(trimmed) ? rewriteGithubBlobUrl(trimmed).resolved : trimmed;
    setBusy(true);
    setError(null);
    try {
      await onOpenLocation(target);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBrowseOs = async () => {
    if (!onBrowseOsFile || busy) return;
    setBusy(true);
    setError(null);
    try {
      const picked = await onBrowseOsFile();
      if (picked) {
        await onOpenLocation(picked);
        onOpenChange(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const title = newTitle.trim();
    const filename = slugifyNogginFilename(title);
    setBusy(true);
    setError(null);
    try {
      const useWorkspace = newDest === 'workspace' && Boolean(ws && onCreateInWorkspace);
      const created = useWorkspace
        ? await onCreateInWorkspace!({ title, filename })
        : onCreateChooseFolder
          ? await onCreateChooseFolder({ title, defaultFilename: filename })
          : null;
      if (created) {
        await onOpenLocation(created);
        onOpenChange(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const urlProbe = useMemo(() => {
    const t = urlInput.trim();
    if (!t) return null;
    const normalized = /^https?:\/\//i.test(t) ? t : `https://${t}`;
    return rewriteGithubBlobUrl(normalized);
  }, [urlInput]);

  const filenamePreview = slugifyNogginFilename(newTitle);
  const sep = ws && (/^[A-Za-z]:/.test(ws) || ws.startsWith('\\\\')) ? '\\' : '/';
  const createPathPreview = newDest === 'workspace' && ws && onCreateInWorkspace
    ? `${ws.endsWith(sep) ? ws : `${ws}${sep}`}${filenamePreview}`
    : `Choose folder… ${sep} ${filenamePreview}`;

  const canCreate = Boolean((ws && onCreateInWorkspace) || onCreateChooseFolder);

  const renderEntryRow = (entry: NogginBrowserEntry, opts: { showClose?: boolean; showOpenPill?: boolean } = {}) => {
    const isUrl = isHttpUri(entry.uri);
    const rel = relativePathInWorkspace(entry.uri, ws);
    const full = displayLocationLabel(entry.uri);
    const title = entry.title?.trim();
    const sub = title ? (rel ?? full) : null;
    return (
      <div
        key={entry.uri}
        className="noggin-browser-row"
        role="button"
        tabIndex={0}
        title={full}
        onClick={() => { void runOpen(entry.uri); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            void runOpen(entry.uri);
          }
        }}
      >
        <Icon name={isUrl ? 'globe' : 'file'} className="noggin-browser-row-icon" />
        <span className="noggin-browser-row-main">
          <span className="noggin-browser-row-title-row">
            <span className="noggin-browser-row-title">{title || rel || full}</span>
            {isUrl && <Icon name="lock-small" className="noggin-browser-row-lock" title="Read-only" />}
            {opts.showOpenPill && <span className="noggin-browser-open-pill">Open</span>}
          </span>
          {sub && <span className="noggin-browser-row-sub">{sub}</span>}
        </span>
        <span className="noggin-browser-row-right">
          <ProgressMini done={entry.itemsDone} total={entry.itemsTotal} />
          {opts.showClose && onCloseUri && (
            <button
              type="button"
              className="noggin-stack-pane-tool"
              aria-label={`Close ${title || full}`}
              title="Close pane"
              onClick={(e) => { e.stopPropagation(); onCloseUri(entry.uri); }}
            >
              <Icon name="close" />
            </button>
          )}
        </span>
      </div>
    );
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className={cn(
            'noggin-dialog noggin-browser-dialog',
            mode === 'new' && 'noggin-browser-dialog--compact',
          )}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Dialog.Title className="noggin-sr-only">
            {mode === 'new' ? 'New noggin' : 'Browse noggins'}
          </Dialog.Title>
          <Dialog.Description className="noggin-sr-only">
            {mode === 'new'
              ? 'Create a new YAML noggin file and open it.'
              : 'Search open or recent noggins, browse local files, open a public URL, or create a new noggin.'}
          </Dialog.Description>

          {mode === 'new' ? (
            <form className="noggin-browser-new-form" onSubmit={(e) => { void handleCreate(e); }}>
              <div className="noggin-browser-header">
                <button
                  type="button"
                  className="noggin-stack-pane-tool"
                  aria-label="Back to Browse"
                  title="Back to Browse"
                  onClick={() => { setMode('browse'); setError(null); }}
                >
                  <Icon name="arrow-left" />
                </button>
                <span className="noggin-browser-header-title">New noggin</span>
                <Dialog.Close asChild>
                  <button type="button" className="noggin-stack-pane-tool" aria-label="Close" title="Close">
                    <Icon name="close" />
                  </button>
                </Dialog.Close>
              </div>

              <div className="noggin-browser-new-body">
                {error && <div className="noggin-browser-error" role="alert">{error}</div>}
                <label className="noggin-browser-field">
                  <span className="noggin-browser-field-label">Title</span>
                  <input
                    ref={newTitleRef}
                    type="text"
                    className="noggin-browser-input"
                    value={newTitle}
                    placeholder="Optional display title"
                    onChange={(e) => setNewTitle(e.currentTarget.value)}
                  />
                </label>

                <div className="noggin-browser-field">
                  <span className="noggin-browser-field-label">Location</span>
                  <div className="noggin-browser-dest-grid">
                    {ws && onCreateInWorkspace && (
                      <button
                        type="button"
                        className={cn('noggin-browser-dest-tile', newDest === 'workspace' && 'active')}
                        onClick={() => setNewDest('workspace')}
                      >
                        <WorkspaceFolderIcon size={18} />
                        <span className="noggin-browser-dest-text">
                          <span className="noggin-browser-dest-title">Workspace</span>
                          <span className="noggin-browser-dest-sub">{ws}</span>
                        </span>
                      </button>
                    )}
                    {onCreateChooseFolder && (
                      <button
                        type="button"
                        className={cn('noggin-browser-dest-tile', newDest === 'disk' && 'active')}
                        onClick={() => setNewDest('disk')}
                      >
                        <Icon name="folder-opened" />
                        <span className="noggin-browser-dest-text">
                          <span className="noggin-browser-dest-title">Choose folder…</span>
                          <span className="noggin-browser-dest-sub">OS save dialog</span>
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="noggin-browser-path-preview" title={createPathPreview}>
                  <Icon name="file" />
                  <span>{createPathPreview}</span>
                </div>
              </div>

              <div className="noggin-browser-footer">
                <button
                  type="button"
                  className="noggin-browser-btn"
                  onClick={() => { setMode('browse'); setError(null); }}
                >
                  Cancel
                </button>
                <button type="submit" className="noggin-browser-btn primary" disabled={busy}>
                  {busy ? 'Creating…' : (newDest === 'disk' || !ws || !onCreateInWorkspace ? 'Choose location…' : 'Create & open')}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="noggin-browser-header">
                <div className="noggin-browser-omnibox">
                  <Icon name="search" className="noggin-browser-omnibox-icon" />
                  <input
                    ref={searchRef}
                    type="text"
                    aria-label="Search noggins or paste path or URL"
                    placeholder="Search noggins, or paste a file path or URL…"
                    value={query}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => {
                      setQuery(e.currentTarget.value);
                      if (effectiveTab !== 'all') setTab('all');
                      if (error) setError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && trimmedQuery) {
                        e.preventDefault();
                        if (directKind) {
                          void runOpen(trimmedQuery);
                        } else {
                          const first = openEntries[0] ?? wsEntriesUnopened[0] ?? recentEntries[0];
                          if (first) void runOpen(first.uri);
                        }
                      }
                    }}
                  />
                </div>
                {canCreate && (
                  <button
                    type="button"
                    className="noggin-browser-btn primary"
                    onClick={() => { setMode('new'); setError(null); }}
                  >
                    <Icon name="add" /> New…
                  </button>
                )}
                <Dialog.Close asChild>
                  <button type="button" className="noggin-stack-pane-tool" aria-label="Close" title="Close">
                    <Icon name="close" />
                  </button>
                </Dialog.Close>
              </div>

              {error && <div className="noggin-browser-error noggin-browser-error--bar" role="alert">{error}</div>}

              <div className="noggin-browser-body">
                <nav className="noggin-browser-rail" aria-label="Sources">
                  <button
                    type="button"
                    className={cn('noggin-browser-rail-btn', effectiveTab === 'all' && 'active')}
                    onClick={() => setTab('all')}
                  >
                    <Icon name="library" /><span>All</span>
                  </button>
                  {ws && (
                    <button
                      type="button"
                      className={cn('noggin-browser-rail-btn', effectiveTab === 'workspace' && 'active')}
                      onClick={() => setTab('workspace')}
                    >
                      <WorkspaceFolderIcon size={14} /><span>Workspace</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={cn('noggin-browser-rail-btn', effectiveTab === 'file' && 'active')}
                    onClick={() => setTab('file')}
                  >
                    <Icon name="folder-opened" /><span>Local file</span>
                  </button>
                  <button
                    type="button"
                    className={cn('noggin-browser-rail-btn', effectiveTab === 'url' && 'active')}
                    onClick={() => setTab('url')}
                  >
                    <Icon name="globe" /><span>Public URL</span>
                  </button>
                </nav>

                <section className="noggin-browser-pane">
                  {effectiveTab === 'all' && (
                    <div className="noggin-browser-pane-content">
                      {directKind && (
                        <button
                          type="button"
                          className="noggin-browser-direct-btn"
                          disabled={busy}
                          onClick={() => { void runOpen(trimmedQuery); }}
                        >
                          <Icon name={directKind === 'url' ? 'globe' : 'file'} />
                          <span className="noggin-browser-row-main">
                            <span className="noggin-browser-direct-title">
                              {directUrlInfo?.rewritten
                                ? 'Open GitHub YAML as raw URL (read-only)'
                                : directKind === 'url'
                                  ? 'Open URL (read-only)'
                                  : 'Open file'}
                            </span>
                            <span className="noggin-browser-direct-sub">
                              {directUrlInfo ? directUrlInfo.resolved : trimmedQuery}
                            </span>
                          </span>
                        </button>
                      )}

                      {openEntries.length > 0 && (
                        <div className="noggin-browser-section">
                          <div className="noggin-browser-section-head">
                            <span>Open</span>
                            <span>{openEntries.length}</span>
                          </div>
                          <div className="noggin-browser-rows">
                            {openEntries.map((entry) => renderEntryRow(entry, { showClose: true }))}
                          </div>
                        </div>
                      )}

                      {ws && wsEntriesUnopened.length > 0 && (
                        <div className="noggin-browser-section">
                          <div className="noggin-browser-section-head">
                            <span>In {folderDisplayName(ws)} · {ws}</span>
                            <span>{wsEntriesUnopened.length}</span>
                          </div>
                          <div className="noggin-browser-rows">
                            {wsEntriesUnopened.map((entry) => renderEntryRow(entry))}
                          </div>
                        </div>
                      )}

                      {recentEntries.length > 0 && (
                        <div className="noggin-browser-section">
                          <div className="noggin-browser-section-head">
                            <span>Recent</span>
                            <span>{recentEntries.length}</span>
                          </div>
                          <div className="noggin-browser-rows">
                            {recentEntries.map((entry) => renderEntryRow(entry))}
                          </div>
                        </div>
                      )}

                      {!directKind && openEntries.length === 0 && wsEntriesUnopened.length === 0 && recentEntries.length === 0 && (
                        <div className="noggin-browser-empty">
                          {trimmedQuery
                            ? 'No matching noggins. Paste a file path or https:// URL to open directly.'
                            : 'No noggins yet. Use Local file, Public URL, or New… to open one.'}
                        </div>
                      )}
                    </div>
                  )}

                  {effectiveTab === 'workspace' && ws && (
                    <>
                      <div className="noggin-browser-pane-bar">
                        <span className="noggin-browser-pane-bar-path" title={ws}>
                          <WorkspaceFolderIcon size={14} />
                          <span className="noggin-browser-pane-bar-path-text">{ws}</span>
                        </span>
                        <span className="noggin-browser-count-pill">{wsEntriesAll.length} found</span>
                      </div>
                      <div className="noggin-browser-pane-content">
                        {wsEntriesAll.length === 0 ? (
                          <div className="noggin-browser-empty">No noggin YAML files found in this workspace.</div>
                        ) : (
                          <div className="noggin-browser-rows">
                            {wsEntriesAll.map((entry) =>
                              renderEntryRow(entry, { showOpenPill: openSet.has(normalizeStackUri(entry.uri)) }),
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {effectiveTab === 'file' && (
                    <>
                      <div className="noggin-browser-pane-bar">
                        <span className="noggin-browser-pane-bar-title">Local YAML file (file://)</span>
                        {onBrowseOsFile && (
                          <button
                            type="button"
                            className="noggin-browser-btn primary"
                            disabled={busy}
                            onClick={() => { void handleBrowseOs(); }}
                          >
                            <Icon name="folder-opened" /> Browse OS…
                          </button>
                        )}
                      </div>
                      <div className="noggin-browser-pane-content">
                        {localRecentEntries.length === 0 ? (
                          <div className="noggin-browser-empty">
                            No recent local files yet. Click Browse OS… or paste a path in the search box.
                          </div>
                        ) : (
                          <div className="noggin-browser-section">
                            <div className="noggin-browser-section-head">
                              <span>Recent local files</span>
                              <span>{localRecentEntries.length}</span>
                            </div>
                            <div className="noggin-browser-rows">
                              {localRecentEntries.map((entry) =>
                                renderEntryRow(entry, { showOpenPill: openSet.has(normalizeStackUri(entry.uri)) }),
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}

                  {effectiveTab === 'url' && (
                    <>
                      <div className="noggin-browser-pane-bar">
                        <span className="noggin-browser-pane-bar-title">Public URL (https://)</span>
                        <span className="noggin-browser-readonly-pill">
                          <Icon name="lock-small" /> Read-only
                        </span>
                      </div>
                      <div className="noggin-browser-pane-content">
                        <form
                          className="noggin-browser-url-form"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (urlProbe) void runOpen(urlProbe.resolved);
                          }}
                        >
                          <label className="noggin-browser-field">
                            <span className="noggin-browser-field-label">YAML URL</span>
                            <div className="noggin-browser-url-row">
                              <input
                                ref={urlInputRef}
                                type="url"
                                className="noggin-browser-input noggin-browser-input--mono"
                                placeholder="https://example.com/path/to/noggin.yaml"
                                value={urlInput}
                                autoComplete="off"
                                spellCheck={false}
                                onChange={(e) => setUrlInput(e.currentTarget.value)}
                              />
                              <button
                                type="submit"
                                className="noggin-browser-btn primary"
                                disabled={!urlInput.trim() || busy}
                              >
                                {busy ? 'Opening…' : 'Open'}
                              </button>
                            </div>
                          </label>
                        </form>

                        {urlProbe?.rewritten && (
                          <div className="noggin-browser-probe-card">
                            <div className="noggin-browser-probe-head">
                              <span className="noggin-browser-probe-title">
                                <Icon name="check" /> GitHub blob → raw URL
                              </span>
                            </div>
                            <div className="noggin-browser-probe-url" title={urlProbe.resolved}>
                              {urlProbe.resolved}
                            </div>
                          </div>
                        )}

                        {urlRecentEntries.length > 0 && (
                          <div className="noggin-browser-section">
                            <div className="noggin-browser-section-head">
                              <span>Recent URLs</span>
                              <span>{urlRecentEntries.length}</span>
                            </div>
                            <div className="noggin-browser-rows">
                              {urlRecentEntries.map((entry) =>
                                renderEntryRow(entry, { showOpenPill: openSet.has(normalizeStackUri(entry.uri)) }),
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </section>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
