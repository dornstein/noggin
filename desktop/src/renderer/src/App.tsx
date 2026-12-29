// Top-level desktop app shell. Drives the engine over noggin-rpc and
// composes @noggin/ui's shared multi-noggin stack components alongside
// Desktop's docked NogginDetails pane.

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  CollaboratorPresenceProvider,
  Icon,
  NogginDetails,
  NogginEmptyLauncher,
  NogginExportDialog,
  NogginNewDialog,
  NogginOpenDialog,
  NogginPaneStack,
  NogginStackBar,
  NogginTree,
  Splitter,
  WorkButton,
  createNogginActions,
  createNogginProviderRegistry,
  createNogginStackStore,
  detailsItemAt,
  findById,
  keyFromRowId,
  openDropped,
  quickAddSpot,
  rewriteGithubBlobUrl,
  slugifyNogginFilename,
  touchRecentUri,
  useNogginTheme,
  useSetting,
  type NogginBrowserEntry,
  type NogginPaneData,
  type NogginProviderType,
  type StackDropOpenPayload,
  type WorkOptions,
} from '@noggin/ui';
import type { Attachment } from '@noggin/engine';
import { getDesktopClient } from './rpc-client';
import * as providerFlows from './provider-flows';
import { isUri, pathToFileUri } from './uri';
import { ProvidersModal } from './ProvidersModal';
import { buildDesktopProviderTypes } from './providers';
import { matchAccelerator } from './keymap';
import type { DetailsLocation } from './appMenuEntries';
import { TitleBar } from './TitleBar';
import { useMultiNogginPool, type DesktopPaneSession } from './noggin-pool';
import { loadDesktopStack, readLegacyMruUris, saveDesktopStack } from './stack-persistence';

// This app can't act on a chat, and noggin in VS Code would undo a change to
// only the chat's collaborator.
const archiveDisabledReason = (collaboratorId: string, action: 'archive' | 'restore') => (
  /^agent:copilot\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(collaboratorId)
    ? `It can be ${action}d from noggin in VS Code`
    : undefined
);

const UI_PREFS_KEY = 'noggin:ui:prefs:v1';

interface UiPrefs {
  detailsLocation: DetailsLocation;
  detailsRightWidth: number;
  detailsBelowHeight: number;
  detailsCollapsed: boolean;
}

const DEFAULT_PREFS: UiPrefs = {
  detailsLocation: 'right',
  detailsRightWidth: 340,
  detailsBelowHeight: 260,
  detailsCollapsed: false,
};

function loadPrefs(): UiPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}');
    return { ...DEFAULT_PREFS, ...raw };
  } catch { return DEFAULT_PREFS; }
}
function savePrefs(p: UiPrefs) {
  try { localStorage.setItem(UI_PREFS_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

function normalizeUserLocationInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return rewriteGithubBlobUrl(trimmed).resolved;
  if (isUri(trimmed)) return trimmed;
  return pathToFileUri(trimmed);
}

const resolveDroppedFile = (file: File): string | null => (
  window.dnd?.getPathForFile(file) || (file as { path?: string }).path || null
);

function droppedFileUri(file: File): string {
  const path = resolveDroppedFile(file);
  if (!path) throw new Error("What you dropped doesn't say where the file is. Use Open → From disk… instead.");
  return pathToFileUri(path);
}

export interface AppProps {
  /** Initial location hint (e.g. ?mock → memory://demo or legacy MRU top). */
  initialLocation: string | null;
}

interface ActiveSelection {
  uri: string;
  id: string;
}

export function App({ initialLocation }: AppProps) {
  useNogginTheme();

  const initial = useMemo(loadPrefs, []);
  const [detailsLocation, setDetailsLocation] = useState<DetailsLocation>(initial.detailsLocation);
  const [detailsRightWidth, setDetailsRightWidth] = useState(initial.detailsRightWidth);
  const [detailsBelowHeight, setDetailsBelowHeight] = useState(initial.detailsBelowHeight);
  const [detailsCollapsed, setDetailsCollapsed] = useState(initial.detailsCollapsed);

  useEffect(() => {
    savePrefs({ detailsLocation, detailsRightWidth, detailsBelowHeight, detailsCollapsed });
  }, [detailsLocation, detailsRightWidth, detailsBelowHeight, detailsCollapsed]);

  const [autoCollapseOnOpen] = useSetting('panes.autoCollapseOnOpen');
  const [recents, setRecents] = useSetting('recents');
  const autoCollapseRef = useRef(autoCollapseOnOpen);
  autoCollapseRef.current = autoCollapseOnOpen;
  const recentsRef = useRef(recents);
  recentsRef.current = recents;

  // One-time seed of shared User `recents` from legacy desktop localStorage MRU.
  const migratedMruRef = useRef(false);
  useEffect(() => {
    if (migratedMruRef.current) return;
    migratedMruRef.current = true;
    if (recentsRef.current.length > 0) return;
    const legacy = readLegacyMruUris();
    if (legacy.length > 0) setRecents(legacy.slice(0, 30));
  }, [setRecents]);

  const [dragging, setDragging] = useState(false);
  const [providersOpen, setProvidersOpen] = useState(false);
  const [openDialogOpen, setOpenDialogOpen] = useState(false);
  const [openDialogUrlOpen, setOpenDialogUrlOpen] = useState(false);
  const [newDialogOpen, setNewDialogOpen] = useState(false);
  const [exportUri, setExportUri] = useState<string | null>(null);

  const stackStore = useMemo(
    () => createNogginStackStore({
      initial: loadDesktopStack(initialLocation),
      onStateChange: saveDesktopStack,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [, bumpStack] = useReducer((x: number) => x + 1, 0);
  useEffect(() => stackStore.onDidChange(bumpStack).dispose, [stackStore]);

  const openUris = stackStore.panes.map((p) => p.uri);
  const pool = useMultiNogginPool(openUris);

  const [activeSelection, setActiveSelection] = useState<ActiveSelection | null>(null);
  const [selectedByUri, setSelectedByUri] = useState<Record<string, string | null>>({});

  // Drop active details selection if its pane was closed or item deleted.
  useEffect(() => {
    if (!activeSelection) return;
    if (!openUris.includes(activeSelection.uri)) {
      setActiveSelection(null);
      return;
    }
    const session = pool.getSession(activeSelection.uri);
    if (session?.noggin && !findById(session.nodes, activeSelection.id)) {
      setActiveSelection(null);
    }
  }, [activeSelection, openUris, pool]);

  const focusedUri = stackStore.focusedUri ?? openUris[0];
  const focusedSession = focusedUri ? pool.getSession(focusedUri) : undefined;
  const exportNoggin = exportUri ? pool.getSession(exportUri)?.noggin : null;

  const recordRecent = useCallback((uri: string) => {
    if (!uri) return;
    const next = touchRecentUri(recentsRef.current, uri);
    const same = next.length === recentsRef.current.length
      && next.every((v, i) => v === recentsRef.current[i]);
    if (!same) setRecents(next);
  }, [setRecents]);

  const openLocation = useCallback(async (raw: string, opts?: { insertAt?: number }): Promise<void> => {
    const uri = normalizeUserLocationInput(raw);
    if (!uri) return;
    stackStore.open(uri, {
      autoCollapse: autoCollapseRef.current,
      expand: true,
      ...(opts?.insertAt !== undefined ? { insertAt: opts.insertAt } : {}),
    });
    recordRecent(uri);
  }, [stackStore, recordRecent]);

  const showOpenDialog = useCallback((opts?: { urlOpen?: boolean }) => {
    setOpenDialogUrlOpen(Boolean(opts?.urlOpen));
    setOpenDialogOpen(true);
  }, []);

  const showNewDialog = useCallback(() => {
    setNewDialogOpen(true);
  }, []);

  const providerTypes: readonly NogginProviderType[] = useMemo(
    () => buildDesktopProviderTypes({
      providerOpen: (scheme, opts) => providerFlows.open(scheme, undefined, opts),
      providerCreate: (scheme, opts) => providerFlows.create(scheme, undefined, opts),
      openNoggin: (location) => openLocation(location),
    }),
    [openLocation],
  );

  const providers = useMemo(
    () => createNogginProviderRegistry(providerTypes),
    [providerTypes],
  );

  const mainRef = useRef<HTMLElement | null>(null);
  const [mainSize, setMainSize] = useState({ w: 1000, h: 700 });
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const update = () => setMainSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setDetailsRightWidth((w) => clamp(w, 220, Math.max(240, mainSize.w - 220)));
    setDetailsBelowHeight((h) => clamp(h, 140, Math.max(160, mainSize.h - 180)));
  }, [mainSize.w, mainSize.h]);

  // ── Attachment host helpers (per-pane) ────────────────────────────
  const makeNormalizeAttachmentTarget = useCallback((paneUri: string) => {
    return async (rawTarget: string, opts: WorkOptions): Promise<string> => (
      window.nogginRpcIpc
        ? getDesktopClient().request('attachment.normalize', { target: rawTarget, noggin: paneUri }, opts)
        : rawTarget.trim()
    );
  }, []);

  const makeOnOpenAttachment = useCallback((paneUri: string) => {
    return (att: Attachment, opts: WorkOptions) => (
      getDesktopClient().request('attachment.open', { target: att.target, noggin: paneUri }, opts)
    );
  }, []);

  const onViewSource = useCallback((sourceUri: string, opts: WorkOptions) => (
    getDesktopClient().request('attachment.open', { target: sourceUri }, opts)
  ), []);

  // ── Missing-file & read-only copy flows ──────────────────────────
  const onBrowseOsFile = useCallback(
    (opts: WorkOptions) => providerFlows.open('file://', undefined, opts),
    [],
  );

  const onCreateChooseFolder = useCallback(
    ({ title, defaultFilename }: { title: string; defaultFilename: string }, opts: WorkOptions) => (
      providerFlows.create('file://', { title, defaultFilename }, opts)
    ),
    [],
  );

  const onLocateMissing = useCallback(async (missingUri: string, opts: WorkOptions) => {
    const picked = await onBrowseOsFile(opts);
    if (!picked) return;
    stackStore.close(missingUri);
    stackStore.dismissUndo();
    await openLocation(picked);
  }, [onBrowseOsFile, openLocation, stackStore]);

  const onRecreateMissing = useCallback(async (missingUri: string, opts: WorkOptions) => {
    const recreated = await providerFlows.create('file://', { exactUri: missingUri }, opts);
    if (recreated) pool.reloadUri(missingUri);
  }, [pool]);

  const onSaveLocalCopy = useCallback(async (sourceUri: string, opts: WorkOptions) => {
    const session = pool.getSession(sourceUri);
    const defaultFilename = slugifyNogginFilename(session?.title || 'copy');
    const created = await providerFlows.create('file://', { copyFromUri: sourceUri, defaultFilename }, opts);
    if (created) await openLocation(created);
  }, [openLocation, pool]);

  const onDropOpen = useCallback(async ({ uri, files, insertAt }: StackDropOpenPayload) => {
    if (!uri && !files[0]) return;
    await openLocation(uri || droppedFileUri(files[0]), { insertAt });
  }, [openLocation]);

  // Window-level file drop fallback (e.g., empty launcher or outside panes).
  useEffect(() => {
    const isOverAttachmentZone = (target: EventTarget | null) =>
      Boolean((target as HTMLElement | null)?.closest?.('[data-attachment-drop-zone="true"]'));
    const isOverStack = (target: EventTarget | null) =>
      Boolean((target as HTMLElement | null)?.closest?.('.noggin-pane-stack'));
    const onDragEnter = (e: DragEvent) => {
      if (isOverAttachmentZone(e.target) || isOverStack(e.target)) { setDragging(false); return; }
      if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setDragging(true); }
    };
    const onDragOver = (e: DragEvent) => {
      if (isOverAttachmentZone(e.target) || isOverStack(e.target)) { setDragging(false); return; }
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    };
    const onDragLeave = (e: DragEvent) => { if (e.relatedTarget === null) setDragging(false); };
    const onDrop = (e: DragEvent) => {
      setDragging(false);
      if (e.defaultPrevented || isOverAttachmentZone(e.target) || isOverStack(e.target)) return;
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      void openDropped(async () => openLocation(droppedFileUri(file)));
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [openLocation]);

  // ── Keyboard accelerators ───────────────────────────────────────
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = matchAccelerator(e);
      if (!action) return;
      e.preventDefault();
      switch (action) {
        case 'browse':
        case 'open':
          showOpenDialog();
          break;
        case 'new':
          showNewDialog();
          break;
        case 'close': {
          const target = stackStore.focusedUri ?? stackStore.panes[0]?.uri;
          if (target) stackStore.close(target);
          break;
        }
        case 'shortcuts':
          showShortcuts();
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showOpenDialog, showNewDialog, stackStore]);

  // ── Active details target (for the pane where user last selected a row) ──
  const activeSession = activeSelection ? pool.getSession(activeSelection.uri) : undefined;
  const activeDetailsItem = useMemo(() => {
    if (!activeSelection || !activeSession?.noggin) return null;
    return detailsItemAt(activeSession.noggin, activeSession.nodes, activeSelection.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSelection, activeSession, activeSession?.tick]);

  const activeDetailsActions = useMemo(
    () => (activeSession?.noggin ? createNogginActions(activeSession.noggin) : null),
    [activeSession?.noggin],
  );

  const activeDetailsNormalize = useMemo(
    () => (activeSelection ? makeNormalizeAttachmentTarget(activeSelection.uri) : undefined),
    [activeSelection, makeNormalizeAttachmentTarget],
  );
  const activeDetailsOpenAttachment = useMemo(
    () => (activeSelection ? makeOnOpenAttachment(activeSelection.uri) : undefined),
    [activeSelection, makeOnOpenAttachment],
  );

  const metadataByUri = useMemo(() => pool.metadataByUri(), [pool, pool.version]);
  const recentEntries = useMemo<NogginBrowserEntry[]>(
    () => recents.map((uri) => ({ uri, ...metadataByUri[uri] })),
    [recents, metadataByUri],
  );

  const collapseIcon = detailsLocation === 'right' ? 'chevron-right' : 'chevron-down';
  const expandIcon = detailsLocation === 'right' ? 'chevron-left' : 'chevron-up';

  const detailsPane = detailsCollapsed ? (
    <button
      type="button"
      className={`details details-collapsed details-collapsed-${detailsLocation}`}
      onClick={() => setDetailsCollapsed(false)}
      title="Expand details pane"
      aria-label="Expand details pane"
    >
      <Icon name={expandIcon} />
    </button>
  ) : (
    <aside className="details">
      <div className="details-pane-body">
        {activeDetailsActions && activeSelection ? (
          <NogginDetails
            item={activeDetailsItem}
            actions={activeDetailsActions}
            onSelect={(id) => {
              setSelectedByUri((prev) => ({ ...prev, [activeSelection.uri]: id }));
              setActiveSelection({ uri: activeSelection.uri, id });
            }}
            onOpenAttachment={activeDetailsOpenAttachment}
            resolveDroppedFile={resolveDroppedFile}
            normalizeAttachmentTarget={activeDetailsNormalize}
            onCollapse={() => setDetailsCollapsed(true)}
            collapseIcon={collapseIcon}
          />
        ) : (
          <div className="details-empty-placeholder">
            <button
              type="button"
              className="details-collapse-only"
              onClick={() => setDetailsCollapsed(true)}
              title="Collapse details pane"
              aria-label="Collapse details pane"
            >
              <Icon name={collapseIcon} />
            </button>
            <div className="details-empty-copy">Select an item to view details</div>
          </div>
        )}
      </div>
    </aside>
  );

  const stackArea = (
    <div className="desktop-stack-area">
      <NogginStackBar
        onNew={showNewDialog}
        onOpen={() => showOpenDialog()}
        workspacePath={null}
        settingsEnabled
      />
      <NogginPaneStack
        className="desktop-pane-stack"
        store={stackStore}
        workspacePath={null}
        settingsEnabled
        getPaneData={pool.getPaneData}
        onRefreshUri={pool.reloadUri}
        onLocateMissing={onLocateMissing}
        onRecreateMissing={onRecreateMissing}
        onSaveLocalCopy={onSaveLocalCopy}
        onViewSource={onViewSource}
        onDropOpen={onDropOpen}
        renderPaneBody={(pane) => {
          const session = pool.getSession(pane.uri);
          return (
            <DesktopPaneTree
              key={pane.uri}
              pane={pane}
              session={session}
              selectedId={selectedByUri[pane.uri] ?? null}
              onSelect={(id) => {
                setSelectedByUri((prev) => ({ ...prev, [pane.uri]: id }));
                if (id) setActiveSelection({ uri: pane.uri, id });
              }}
              resolveDroppedFile={resolveDroppedFile}
              normalizeAttachmentTarget={makeNormalizeAttachmentTarget(pane.uri)}
            />
          );
        }}
        emptyState={(
          <NogginEmptyLauncher
            workspacePath={null}
            recents={recentEntries}
            onOpenLocation={(raw) => openLocation(raw)}
            onBrowseOsFile={onBrowseOsFile}
          />
        )}
      />
    </div>
  );

  return (
    <CollaboratorPresenceProvider
      presence={null}
      archiveDisabledReason={archiveDisabledReason}
    >
    <div className="app">
      <TitleBar
        providers={providers}
        recents={recents}
        onBrowseNoggins={() => showOpenDialog()}
        onNewNoggin={showNewDialog}
        onExport={focusedUri && focusedSession?.noggin && !focusedSession.missing ? () => setExportUri(focusedUri) : undefined}
        onOpenRecent={(uri) => { void openLocation(uri); }}
        detailsLocation={detailsLocation}
        onDetailsLocationChange={setDetailsLocation}
        onShortcuts={showShortcuts}
        onProviders={() => setProvidersOpen(true)}
      />
      <div className="workspace">
        <main className="main" ref={mainRef}>
          {detailsLocation === 'right' ? (
            <div className="main-row">
              <div className="main-col tree-col">
                {stackArea}
              </div>
              {!detailsCollapsed && (
                <Splitter
                  orientation="vertical"
                  onResize={(d) => setDetailsRightWidth((w) => clamp(w - d, 220, Math.max(240, mainSize.w - 220)))}
                  onReset={() => setDetailsRightWidth(DEFAULT_PREFS.detailsRightWidth)}
                />
              )}
              <div
                className="details-host"
                style={detailsCollapsed
                  ? { width: 28, flex: '0 0 28px' }
                  : { width: detailsRightWidth, flex: `0 0 ${detailsRightWidth}px` }}
              >
                {detailsPane}
              </div>
            </div>
          ) : (
            <div className="main-col-stack">
              <div className="tree-section">
                {stackArea}
              </div>
              {!detailsCollapsed && (
                <Splitter
                  orientation="horizontal"
                  onResize={(d) => setDetailsBelowHeight((h) => clamp(h - d, 140, Math.max(160, mainSize.h - 180)))}
                  onReset={() => setDetailsBelowHeight(DEFAULT_PREFS.detailsBelowHeight)}
                />
              )}
              <div
                className="details-host-below"
                style={detailsCollapsed
                  ? { height: 28, flex: '0 0 28px' }
                  : { height: detailsBelowHeight, flex: `0 0 ${detailsBelowHeight}px` }}
              >
                {detailsPane}
              </div>
            </div>
          )}
        </main>
      </div>

      {dragging && (
        <div className="drop-overlay">
          <Icon name="cloud-upload" className="drop-overlay-icon" />
          <div className="drop-overlay-text">Open as noggin</div>
          <div className="drop-overlay-hint">Drop a .yaml file</div>
        </div>
      )}

      {exportNoggin && (
        <NogginExportDialog
          noggin={exportNoggin}
          onClose={() => setExportUri(null)}
          onSave={(text, opts) => getDesktopClient().request('markdown.save', { text, sourceUri: exportNoggin.sourceUri }, opts)}
        />
      )}
      <NogginOpenDialog
        open={openDialogOpen}
        onOpenChange={setOpenDialogOpen}
        initialUrlOpen={openDialogUrlOpen}
        workspacePath={null}
        openUris={openUris}
        recents={recents}
        metadataByUri={metadataByUri}
        onOpenLocation={(raw) => openLocation(raw)}
        onBrowseOsFile={onBrowseOsFile}
      />

      <NogginNewDialog
        open={newDialogOpen}
        onOpenChange={setNewDialogOpen}
        workspacePath={null}
        onOpenLocation={(raw) => openLocation(raw)}
        onCreateChooseFolder={onCreateChooseFolder}
      />

      <ProvidersModal open={providersOpen} onClose={() => setProvidersOpen(false)} providers={providers} />
    </div>
    </CollaboratorPresenceProvider>
  );
}

// ── Per-pane tree inside Desktop's NogginPaneStack ────────────────────

function DesktopPaneTree({
  pane,
  session,
  selectedId,
  onSelect,
  resolveDroppedFile,
  normalizeAttachmentTarget,
}: {
  pane: NogginPaneData;
  session: DesktopPaneSession | undefined;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  resolveDroppedFile: (file: File) => string | null;
  normalizeAttachmentTarget: (raw: string, opts: WorkOptions) => Promise<string>;
}) {
  const noggin = session?.noggin ?? null;
  const nodes = session?.nodes ?? [];

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingIsNew, setRenamingIsNew] = useState(false);

  const actions = useMemo(() => (noggin ? createNogginActions(noggin) : null), [noggin]);

  const onRequestRename = useCallback((id: string, opts?: { isNew?: boolean }) => {
    setRenamingId(id);
    setRenamingIsNew(opts?.isNew === true);
  }, []);

  const onRenameEnd = useCallback(({ committed }: { committed: boolean }) => {
    const id = renamingId;
    const wasNew = renamingIsNew;
    setRenamingId(null);
    setRenamingIsNew(false);
    if (committed || !wasNew || !id || !noggin || !actions) return;
    const live = noggin.findByKey(keyFromRowId(id));
    if (live && 'title' in live && !live.title.trim()) {
      void actions.delete(live.key, noggin.childrenOf(live.key).length > 0);
    }
  }, [renamingId, renamingIsNew, noggin, actions]);

  const onAddFirstItem = useCallback(async (title: string) => {
    const added = await actions?.quickAdd({ title });
    if (added?.newKey) onSelect(added.newKey);
  }, [actions, onSelect]);

  if (!noggin || !actions) {
    return (
      <div className="treepane">
        <div className="empty" role="status">
          {pane.loading ? <div className="empty-hint">Opening noggin…</div> : null}
        </div>
      </div>
    );
  }

  return (
    <div className="treepane">
      <NogginTree
        nodes={nodes}
        emptyState={<EmptyTreeState onAdd={onAddFirstItem} spot={quickAddSpot(noggin)} readOnly={noggin.readOnly === true} />}
        fileId={pane.uri}
        selectedId={selectedId}
        renamingId={renamingId}
        actions={actions}
        onSelect={onSelect}
        onRequestRename={onRequestRename}
        onRenameEnd={onRenameEnd}
        resolveDroppedFile={resolveDroppedFile}
        normalizeAttachmentTarget={normalizeAttachmentTarget}
      />
    </div>
  );
}

function EmptyTreeState({ onAdd, spot, readOnly }: { onAdd: (title: string) => void; spot: string; readOnly?: boolean }) {
  const [value, setValue] = useState('');
  if (readOnly) {
    return (
      <div className="empty">
        <Icon name="list-tree" className="empty-icon" />
        <div className="empty-title">No items in this read-only noggin</div>
      </div>
    );
  }
  const submit = () => {
    const v = value.trim();
    if (!v) return;
    onAdd(v);
    setValue('');
  };
  return (
    <div className="empty">
      <Icon name="list-tree" className="empty-icon" />
      <div className="empty-title">No items yet</div>
      <form
        className="empty-add"
        onSubmit={(e) => { e.preventDefault(); submit(); }}
      >
        <input
          className="empty-add-input"
          type="text"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="What's on your mind? Type and press Enter…"
          aria-label="First item title"
        />
        <WorkButton
          spot={spot}
          icon={<Icon name="add" />}
          className="empty-add-btn"
          disabled={!value.trim()}
          onClick={submit}
          aria-label="Add item"
        >
          Add
        </WorkButton>
      </form>
      <div className="empty-hint">
        After your first item, use keyboard gestures:{' '}
        <kbd className="inline-kbd">Enter</kbd> sibling after ·{' '}
        <kbd className="inline-kbd">Ctrl+Enter</kbd> child ·{' '}
        <kbd className="inline-kbd">Tab</kbd> demote ·{' '}
        <kbd className="inline-kbd">Alt+↑↓</kbd> reorder.
      </div>
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function showShortcuts() {
  alert([
    'Keyboard shortcuts',
    '',
    'Application',
    '  Ctrl+K / Ctrl+O  Browse noggins',
    '  Ctrl+N           New noggin',
    '  Ctrl+W           Close focused noggin',
    '  Ctrl+/           Keyboard shortcuts',
    '',
    'Tree \u2014 add',
    '  Q                Quick add item',
    '  Enter            Add sibling after',
    '  Shift+Enter      Add sibling before',
    '  Ctrl+Enter       Add child',
    '  Ctrl+Home        Add as first sibling',
    '  Ctrl+End         Add as last sibling',
    '',
    'Tree \u2014 move',
    '  Tab              Demote (make child of previous sibling)',
    '  Shift+Tab        Promote (move out to parent\u2019s level)',
    '  Alt+\u2191 / Alt+\u2193    Move up / down among siblings',
    '  Alt+Home         Move to first sibling',
    '  Alt+End          Move to last sibling',
    '',
    'Tree \u2014 misc',
    '  F2               Rename',
    '  Space            Toggle done',
    '  Delete           Delete item',
    '  \u2191 / \u2193            Navigate',
    '',
    'Editors',
    '  Enter            (title edit) Save',
    '  Escape           (title edit) Cancel',
    '  Ctrl+Enter       (note editor) Submit note',
    '  Escape           (note editor) Cancel note',
  ].join('\n'));
}
