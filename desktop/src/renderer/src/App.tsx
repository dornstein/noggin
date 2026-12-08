// Top-level desktop app shell. Drives the engine over noggin-rpc and
// composes @noggin/ui components.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Icon,
  NogginBanner,
  NogginTree,
  NogginDetails,
  Splitter,
  createMRUManager,
  createNogginActions,
  createNogginListStore,
  createNogginProviderRegistry,
  defaultNogginListPrefs,
  detailsItemAt,
  findById,
  keyFromRowId,
  uiErrorMessage,
  useSetting,
  type MRUManager,
  type NogginActions,
  type NogginListPrefs,
  type NogginProviderType,
    type TreeContextMenuEntry,
} from '@noggin/ui';
import type { Attachment, NogginError } from '@noggin/engine';
import { useNogginState, projectTree } from './noggin';
import { getRpcClient } from './rpc-client';
import * as providerFlows from './provider-flows';
import { Sidebar } from './Sidebar';
import { pathToFileUri } from './uri';
import { HostServicesReactImpl } from './HostServicesReactImpl';
import { usePromptText } from './PromptModal';
import { ProvidersModal } from './ProvidersModal';
import { buildDesktopProviderTypes, findPickerById } from './providers';
import { loadEntries, saveEntries, loadPrefs as loadListPrefs, savePrefs as saveListPrefs, loadMRU, saveMRU } from './list-persistence';
import { matchAccelerator } from './keymap';
import { buildAppMenuEntries, type DetailsLocation } from './appMenuEntries';
import { TitleBar } from './TitleBar';
import { NogginOpenDialog } from './NogginOpenDialog';

import type { DndBridge } from '../../preload/index';

declare global {
  interface Window {
    dnd?: DndBridge;
  }
}

const UI_PREFS_KEY = 'noggin:ui:prefs:v1';

interface UiPrefs {
  sidebarOpen: boolean;
  sidebarWidth: number;
  detailsLocation: DetailsLocation;
  detailsRightWidth: number;
  detailsBelowHeight: number;
  detailsCollapsed: boolean;
}

const DEFAULT_PREFS: UiPrefs = {
  sidebarOpen: true,
  sidebarWidth: 220,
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

export interface AppProps {
  /** Where to open on first mount. File path or memory:// URL.
   *  When null the welcome state is shown until the user picks one. */
  initialLocation: string | null;
}

export function App({ initialLocation }: AppProps) {
  const initial = useMemo(loadPrefs, []);
  const [sidebarOpen, setSidebarOpen] = useState(initial.sidebarOpen);
  const [sidebarWidth, setSidebarWidth] = useState(initial.sidebarWidth);
  const [detailsLocation, setDetailsLocation] = useState<DetailsLocation>(initial.detailsLocation);
  const [detailsRightWidth, setDetailsRightWidth] = useState(initial.detailsRightWidth);
  const [detailsBelowHeight, setDetailsBelowHeight] = useState(initial.detailsBelowHeight);
  const [detailsCollapsed, setDetailsCollapsed] = useState(initial.detailsCollapsed);

  useEffect(() => {
    savePrefs({ sidebarOpen, sidebarWidth, detailsLocation, detailsRightWidth, detailsBelowHeight, detailsCollapsed });
  }, [sidebarOpen, sidebarWidth, detailsLocation, detailsRightWidth, detailsBelowHeight, detailsCollapsed]);

  const state = useNogginState(initialLocation);
  const { noggin, nodes, openState, error, setError, open: openNoggin, close: closeNoggin } = state;
  const [treeView] = useSetting('tree.view', openState.location ?? undefined);
  const markdownView = treeView === 'markdown';

  // NogginList store + MRU. The MRU lives next to the list and is
  // updated exclusively through `store.onUriActivity`, which fires on
  // observed noggin change events. Pure open/focus does not touch
  // the MRU. Persisted to localStorage.
  const { store, mru } = useMemo(() => {
    const mru: MRUManager = createMRUManager({
      initial: loadMRU(),
      onStateChange: ({ entries: ts }) => saveMRU(ts),
    });
    const store = createNogginListStore({
      initialEntries: loadEntries(),
      onStateChange: ({ entries: es }) => saveEntries(es),
      onUriActivity: (uri) => mru.touch(uri),
    });
    return { store, mru };
  }, []);
  const [prefs, setPrefs] = useState<NogginListPrefs>(() => ({
    ...defaultNogginListPrefs,
    ...loadListPrefs(),
  }));
  useEffect(() => { saveListPrefs(prefs); }, [prefs]);

  // Bridge the open noggin into the NogginList store. The store's
  // observe() does all the snapshotting (item counts) and fires
  // onDidChange when anything material changes — we just call
  // observe() once per open and dispose on close.
  useEffect(() => {
    if (!noggin || !openState.location) return;
    const uri = openState.location;
    store.add(uri);
    store.setSelectedIds([uri]);
    const sub = store.observe(uri, noggin);
    return () => {
      sub.dispose();
      // Selection is cleared by sub.dispose() automatically.
    };
  }, [noggin, openState.location, store, mru]);

  // Selection and inline-rename state are anchored directly by canonical
  // row id (`NogginNode.id`, key-based) so concurrent sibling shifts
  // never re-interpret stored outline paths.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  // `renamingIsNew` is true only when the row was just created by an
  // add gesture. Cancelling (Esc, or blur with empty input) on such a
  // row deletes it — the user changed their mind. Cancelling a manual
  // F2 rename, by contrast, just abandons the edit and keeps the title.
  const [renamingIsNew, setRenamingIsNew] = useState(false);
  const [pendingRenameKey, setPendingRenameKey] = useState<string | null>(null);
  // Set after a move gesture so we can re-focus the moved item once
  // its new path settles in the projected tree.
  const [pendingFocusKey, setPendingFocusKey] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  // Help → Installed Providers… modal visibility.
  const [providersOpen, setProvidersOpen] = useState(false);
  // NogginOpenDialog visibility + mode (open existing vs. create new).
  const [openDialogMode, setOpenDialogMode] = useState<'open' | 'new' | null>(null);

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

  // Promote pendingRenameKey → renamingId once the new node appears
  // in the projected tree. Mark renamingIsNew so cancel→delete works.
  useEffect(() => {
    if (!pendingRenameKey) return;
    if (findById(nodes, pendingRenameKey)) {
      setRenamingId(pendingRenameKey);
      setRenamingIsNew(true);
      setSelectedId(pendingRenameKey);
      setPendingRenameKey(null);
    }
  }, [pendingRenameKey, nodes]);

  // After a move gesture, focus the moved item once it settles in the
  // projected tree.
  useEffect(() => {
    if (!pendingFocusKey) return;
    if (!findById(nodes, pendingFocusKey)) return;
    setSelectedId(pendingFocusKey);
    setPendingFocusKey(null);
  }, [pendingFocusKey, nodes]);

  // ── Verb wrappers (call into the RemoteNoggin) ─────────────────────
  // RemoteNoggin optimistically applies each verb to its local memory
  // noggin, fires onDidChange immediately, then ships the verb over
  // noggin-rpc to main. The actions surface bundles every verb call;
  // we use its `middleware` knob to thread our `runVerb` wrapper so
  // every dispatch gets the same busy/error handling treatment.

  const runVerb = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    if (!noggin) return null;
    try { return await fn(); }
    catch (err) {
      setError(uiErrorMessage(err as NogginError));
      return null;
    }
  }, [noggin, setError]);

  const actions = useMemo(() => {
    if (!noggin) return null;
    return createNogginActions(noggin, {
      middleware: async (fn) => {
        try { return await fn(); }
        catch (err) { setError(uiErrorMessage(err as NogginError)); throw err; }
      },
    });
  }, [noggin, setError]);

  // Empty-tree CTA: create the first root item.
  // - With a typed title: add it and select it (via the
  //   pendingFocusKey machinery).
  // - Without a title: add an empty-titled item and drop into
  //   inline-rename mode.
  const onAddFirstItem = useCallback(async (title?: string) => {
    if (!noggin) return;
    const trimmed = (title ?? '').trim();
    if (trimmed) {
      const result = await runVerb(() => noggin.add({ title: trimmed }));
      if (result?.targetKey) setPendingFocusKey(result.targetKey);
    } else {
      const result = await runVerb(() => noggin.add({ title: '' }));
      if (result?.targetKey) setPendingRenameKey(result.targetKey);
    }
  }, [noggin, runVerb]);

  // The tree handles default post-action UI orchestration internally
  // — newly-added rows enter rename mode via onRequestRename, moved
  // rows pull selection forward via onSelect, deletes fall back to a
  // sensible focus target. The host doesn't subscribe to anything
  // extra; if you need different behaviour, wrap `actions` before
  // handing it to the tree.

  // Host-owned UI state callback: the tree asks for rename mode and
  // we toggle the controlled `renamingPath`. The tree passes
  // `{ isNew: true }` when this is its own follow-up after an add
  // action; user-driven requests (F2, double-click, menu pick) omit
  // it. We use the hint to arm the cancel-then-delete fallback for
  // empty-title fresh rows.
  const onRequestRename = useCallback((id: string, opts?: { isNew?: boolean }) => {
    setRenamingId(id);
    setRenamingIsNew(opts?.isNew === true);
  }, []);

  const onRenameEnd = useCallback(async ({ committed }: { committed: boolean }) => {
    const id = renamingId;
    const wasNew = renamingIsNew;
    setRenamingId(null);
    setRenamingIsNew(false);
    // If the user abandoned (Escape, empty blur, empty-on-gesture)
    // while a freshly-added row still had no title, drop the row —
    // they meant "never mind". A committed rename has already
    // dispatched actions.rename(...); racing it with a title-empty
    // check would delete the row whose title is still about to
    // settle.
    if (!committed && wasNew && id && noggin) {
      const key = keyFromRowId(id);
      const live = noggin.findByKey(key);
      if (live && 'title' in live && !live.title.trim()) {
        const hasKids = noggin.childrenOf(live.key).length > 0;
        await runVerb(() => noggin.delete({ key: live.key, recursive: hasKids }));
      }
    }
  }, [renamingId, renamingIsNew, noggin, runVerb]);

  // ── Shell wrappers ────────────────────────────────────────────────
  const prompter = usePromptText();

  // `openLocation` keeps the noggin's URI in the store + selection.
  // Used by every entry point that opens a noggin: pickers, recent
  // click, drop, app menu. The MRU is updated exclusively by
  // `store.onUriActivity` when the noggin actually changes — pure
  // open/focus does not shift the stamp.
  const openLocation = useCallback(async (location: string): Promise<void> => {
    try {
      await openNoggin(location);
      store.add(location);
      // Also stamp the MRU on open. The store's `onUriActivity` bridge
      // only fires on noggin mutations, which means a "just opened and
      // closed without editing" URI wouldn't reach the Recent submenu.
      // Stamping here makes Recent match the user's intuition ("things
      // I opened recently"), while mutation-driven stamps still keep
      // actively-edited noggins near the top.
      mru.touch(location);
    } catch (err) {
      // openNoggin routes engine errors through setError on its own;
      // this catch is the safety net for anything synchronous that
      // slipped through.
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [openNoggin, store, mru, setError]);

  // Provider-type catalog. Built once with bridges to the host's
  // provider flows + prompter + openLocation. Seeds the read-only
  // registry the sidebar's `+` menu and the Providers dialog consume.
  const providerTypes: readonly NogginProviderType[] = useMemo(
    () => buildDesktopProviderTypes({
      providerOpen: (scheme) => providerFlows.open(scheme),
      providerCreate: (scheme) => providerFlows.create(scheme),
      promptText: (opts) => prompter.prompt(opts),
      openNoggin: openLocation,
      showError: (m) => setError(m),
    }),
    [prompter, openLocation, setError],
  );

  const providers = useMemo(
    () => createNogginProviderRegistry(providerTypes),
    [providerTypes],
  );

  // Legacy aliases for the application-menu wiring (File → New /
  // File → Open). Resolve a picker by id from the catalog so the
  // catalog stays the single source of truth.
  const doOpen = useCallback(async () => {
    const found = findPickerById(providerTypes, 'file:open');
    if (found) await found.picker.onSelect();
  }, [providerTypes]);

  const doNew = useCallback(async () => {
    const found = findPickerById(providerTypes, 'file:new');
    if (found) await found.picker.onSelect();
  }, [providerTypes]);

  const doClose = useCallback(async () => {
    await closeNoggin();
  }, [closeNoggin]);

  const onSwitchRecent = useCallback(async (location: string) => {
    if (location === openState.location) return;
    await openLocation(location);
  }, [openState.location, openLocation]);

  // ── Attachment host callbacks ────────────────────────────────────
  const resolveDroppedFile = useCallback((file: File): string | null => {
    const p = window.dnd?.getPathForFile(file) || (file as { path?: string }).path || '';
    return p || null;
  }, []);

  const normalizeAttachmentTarget = useCallback(async (rawTarget: string): Promise<string> => {
    if (window.dnd?.normalizeAttachmentTarget) {
      return window.dnd.normalizeAttachmentTarget(rawTarget, openState.location ?? undefined);
    }
    return rawTarget.trim();
  }, [openState.location]);

  const onOpenAttachment = useCallback((att: Attachment) => {
    void (async () => {
      try {
        const res = await getRpcClient().request<{ opened: boolean }>('host.openExternal', {
          target: att.target,
          nogginLocation: openState.location ?? undefined,
        });
        if (!res.opened) setError(`Could not open attachment: ${att.target}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [openState.location, setError]);

  // ── File-drop on window ──────────────────────────────────────────
  useEffect(() => {
    const isOverAttachmentZone = (target: EventTarget | null) =>
      Boolean((target as HTMLElement | null)?.closest?.('[data-attachment-drop-zone="true"]'));
    const onDragEnter = (e: DragEvent) => {
      if (isOverAttachmentZone(e.target)) { setDragging(false); return; }
      if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setDragging(true); }
    };
    const onDragOver = (e: DragEvent) => {
      if (isOverAttachmentZone(e.target)) { setDragging(false); return; }
      if (e.dataTransfer?.types.includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    };
    const onDragLeave = (e: DragEvent) => { if (e.relatedTarget === null) setDragging(false); };
    const onDrop = async (e: DragEvent) => {
      setDragging(false);
      if (e.defaultPrevented || isOverAttachmentZone(e.target)) return;
      e.preventDefault();
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      // Electron 32 removed `File.path`; the replacement lives on
      // `webUtils.getPathForFile`, exposed via preload as
      // `window.dnd.getPathForFile`. Fall back to the legacy field
      // for hosts (older Electron / other shells) that still set it.
      const path = window.dnd?.getPathForFile(file) || (file as { path?: string }).path || '';
      if (!path) { setError("Could not determine the dropped file's path"); return; }
      await openLocation(pathToFileUri(path));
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
  }, [setError, openLocation]);

  // ── Keyboard accelerators ───────────────────────────────────────
  // The native app menu is now purely native (built-in roles + Help
  // links) and no longer talks to the renderer. The global shortcuts
  // that used to be registered by menu items live here instead.
  // Cut / Copy / Paste / Select-All stay on the native Edit-menu roles.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const action = matchAccelerator(e);
      if (!action) return;
      e.preventDefault();
      switch (action) {
        case 'new': void doNew(); break;
        case 'open': void doOpen(); break;
        case 'close': void doClose(); break;
        case 'toggleSidebar': setSidebarOpen((v) => !v); break;
        case 'shortcuts': showShortcuts(); break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doNew, doOpen, doClose]);

  // App-level actions that used to live on the native menu (details
  // layout, shortcuts, installed providers, about) now hang off the
  // sidebar's ⋮ kebab as host-supplied extra entries.
  const extraMenuEntries: readonly TreeContextMenuEntry[] = useMemo(
    () => buildAppMenuEntries(detailsLocation, {
      setDetailsLocation,
      onShortcuts: showShortcuts,
      onProviders: () => setProvidersOpen(true),
      onAbout: showAbout,
    }),
    [detailsLocation],
  );

  // ── Details target ────────────────────────────────────────────────
  const detailsItem = useMemo(
    () => (noggin && selectedId ? detailsItemAt(noggin, nodes, selectedId) : null),
    [noggin, selectedId, nodes],
  );


  const collapseIcon = detailsLocation === 'right' ? 'chevron-right' : 'chevron-down';
  const expandIcon = detailsLocation === 'right' ? 'chevron-left' : 'chevron-up';

  const detailsPane = detailsCollapsed ? (
    // Collapsed pane: the entire 28px strip is a single button so the
    // whole sliver is a hit target (not just the chevron). Width /
    // height set by parent layout to 28px; the splitter is hidden.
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
        {actions && (
          <NogginDetails
            item={detailsItem}
            actions={actions}
            onSelect={setSelectedId}
            onOpenAttachment={onOpenAttachment}
            resolveDroppedFile={resolveDroppedFile}
            normalizeAttachmentTarget={normalizeAttachmentTarget}
            onCollapse={() => setDetailsCollapsed(true)}
            collapseIcon={collapseIcon}
          />
        )}
      </div>
    </aside>
  );

  return (
    <div className="app">
      <TitleBar
        providers={providers}
        recent={mru}
        onOpenNoggin={() => setOpenDialogMode('open')}
        onNewNoggin={() => setOpenDialogMode('new')}
        onOpenRecent={(uri) => { void openLocation(uri); }}
      />
      <div className="workspace">
        {sidebarOpen && (
          <>
            <div className="sidebar-host" style={{ width: sidebarWidth, flex: `0 0 ${sidebarWidth}px` }}>
              <Sidebar
                store={store}
                providers={providers}
                prefs={prefs}
                onPrefsChange={setPrefs}
                onActivate={onSwitchRecent}
                onCloseActiveEntry={doClose}
                extraMenuEntries={extraMenuEntries}
                recent={mru}
              />
            </div>
            <Splitter
              orientation="vertical"
              onResize={(d) => setSidebarWidth((w) => clamp(w + d, 160, 480))}
              onReset={() => setSidebarWidth(DEFAULT_PREFS.sidebarWidth)}
            />
          </>
        )}

        <main className="main" ref={mainRef}>
          {error && (
            <NogginBanner tone="error" onDismiss={() => setError(null)}>
              {error}
            </NogginBanner>
          )}

          {detailsLocation === 'right' ? (
            <div className="main-row">
              <div className="main-col tree-col">
                <div className="treepane">
                  <TreeOrEmpty
                    openLocation={openState.location}
                    nodes={nodes}
                    selectedId={selectedId}
                    renamingId={renamingId}
                    actions={actions}
                    onSelect={setSelectedId}
                    onRequestRename={onRequestRename}
                    onRenameEnd={onRenameEnd}
                    onOpen={doOpen}
                    onAddFirstItem={onAddFirstItem}
                    onOpenAttachment={onOpenAttachment}
                    resolveDroppedFile={resolveDroppedFile}
                    normalizeAttachmentTarget={normalizeAttachmentTarget}
                    onAttachmentDropError={setError}
                  />
                </div>
              </div>
              {!markdownView && !detailsCollapsed && (
                <Splitter
                  orientation="vertical"
                  onResize={(d) => setDetailsRightWidth((w) => clamp(w - d, 220, Math.max(240, mainSize.w - 220)))}
                  onReset={() => setDetailsRightWidth(DEFAULT_PREFS.detailsRightWidth)}
                />
              )}
              {!markdownView && (
                <div
                  className="details-host"
                  style={detailsCollapsed
                    ? { width: 28, flex: '0 0 28px' }
                    : { width: detailsRightWidth, flex: `0 0 ${detailsRightWidth}px` }}
                >
                  {detailsPane}
                </div>
              )}
            </div>
          ) : (
            <div className="main-col-stack">
              <div className="tree-section">
                <div className="treepane">
                  <TreeOrEmpty
                    openLocation={openState.location}
                    nodes={nodes}
                    selectedId={selectedId}
                    renamingId={renamingId}
                    actions={actions}
                    onSelect={setSelectedId}
                    onRequestRename={onRequestRename}
                    onRenameEnd={onRenameEnd}
                    onOpen={doOpen}
                    onAddFirstItem={onAddFirstItem}
                    onOpenAttachment={onOpenAttachment}
                    resolveDroppedFile={resolveDroppedFile}
                    normalizeAttachmentTarget={normalizeAttachmentTarget}
                    onAttachmentDropError={setError}
                  />
                </div>
              </div>
              {!markdownView && !detailsCollapsed && (
                <Splitter
                  orientation="horizontal"
                  onResize={(d) => setDetailsBelowHeight((h) => clamp(h - d, 140, Math.max(160, mainSize.h - 180)))}
                  onReset={() => setDetailsBelowHeight(DEFAULT_PREFS.detailsBelowHeight)}
                />
              )}
              {!markdownView && (
                <div
                  className="details-host-below"
                  style={detailsCollapsed
                    ? { height: 28, flex: '0 0 28px' }
                    : { height: detailsBelowHeight, flex: `0 0 ${detailsBelowHeight}px` }}
                >
                  {detailsPane}
                </div>
              )}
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

      <HostServicesReactImpl />
      {prompter.element}
      <ProvidersModal open={providersOpen} onClose={() => setProvidersOpen(false)} providers={providers} />
      <NogginOpenDialog
        open={openDialogMode !== null}
        mode={openDialogMode ?? 'open'}
        providers={providers}
        onClose={() => setOpenDialogMode(null)}
      />
    </div>
  );
}

// ── Subcomponents ────────────────────────────────────────────────────

function TreeOrEmpty(props: {
  openLocation: string | null;
  nodes: ReturnType<typeof projectTree>;
  selectedId: string | null;
  renamingId: string | null;
  actions: NogginActions | null;
  onSelect: (id: string) => void;
  onRequestRename: (id: string, opts?: { isNew?: boolean }) => void;
  onRenameEnd: (opts: { committed: boolean }) => void;
  onOpen: () => void;
  onAddFirstItem: (title?: string) => void;
  onOpenAttachment?: (attachment: Attachment) => void;
  resolveDroppedFile?: (file: File) => string | null;
  normalizeAttachmentTarget?: (rawTarget: string) => string | Promise<string>;
  onAttachmentDropError?: (message: string) => void;
}) {
  if (!props.openLocation) return <WelcomeState onOpen={props.onOpen} />;
  // actions is non-null once a noggin is open; the early-returns
  // above cover the no-noggin case.
  if (!props.actions) return null;
  return (
    <NogginTree
      nodes={props.nodes}
      emptyState={<EmptyTreeState onAdd={props.onAddFirstItem} />}
      fileId={props.openLocation}
      selectedId={props.selectedId}
      renamingId={props.renamingId}
      actions={props.actions}
      onSelect={props.onSelect}
      onRequestRename={props.onRequestRename}
      onRenameEnd={props.onRenameEnd}
      onOpenAttachment={props.onOpenAttachment}
      resolveDroppedFile={props.resolveDroppedFile}
      normalizeAttachmentTarget={props.normalizeAttachmentTarget}
      onAttachmentDropError={props.onAttachmentDropError}
    />
  );
}

function WelcomeState({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="empty">
      <Icon name="symbol-misc" className="empty-icon" />
      <div className="empty-title">Welcome to noggin</div>
      <div className="empty-hint">
        A working-memory tree for in-flight work. Open a noggin from the sidebar,
        drop a YAML file on this window, or create a new one.
      </div>
      <button className="empty-cta" onClick={onOpen}>
        <Icon name="folder-opened" /> Open noggin…
      </button>
      <div className="empty-shortcuts">
        <kbd>Ctrl+N</kbd><span>New noggin…</span>
        <kbd>Ctrl+O</kbd><span>Open noggin…</span>
        <kbd>Ctrl+B</kbd><span>Toggle sidebar</span>
      </div>
    </div>
  );
}

function EmptyTreeState({ onAdd }: { onAdd: (title?: string) => void }) {
  const [value, setValue] = useState('');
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
        <button
          type="submit"
          className="empty-add-btn"
          disabled={!value.trim()}
          aria-label="Add item"
        >
          <Icon name="add" /> Add
        </button>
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
    '  Ctrl+N           New noggin',
    '  Ctrl+O           Open noggin',
    '  Ctrl+W           Close noggin',
    '  Ctrl+B           Toggle sidebar',
    '',
    'Tree \u2014 add',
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
function showAbout() {
  alert('noggin\n\nA working-memory tree for in-flight work.\n\nSee the Help menu for documentation and project links.');
}
