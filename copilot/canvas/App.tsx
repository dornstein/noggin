// Multi-noggin Copilot canvas page: mounts @noggin/ui's shared
// NogginStackBar, NogginPaneStack, NogginBrowser, and NogginEmptyLauncher
// above the session's read-only AgentTodosPanel, driving multiple live
// RemoteNoggin sessions over one noggin-rpc SSE+POST connection.

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactElement,
} from 'react';

import {
  NogginBanner,
  NogginBrowser,
  NogginDetailsDialog,
  NogginEmptyLauncher,
  NogginPaneStack,
  NogginSettingsProvider,
  NogginStackBar,
  NogginTree,
  createNogginActions,
  createNogginStackStore,
  detailsItemAt,
  fileUriToFsPath,
  findById,
  keyFromRowId,
  normalizeStackUri,
  projectTree,
  slugifyNogginFilename,
  touchRecentUri,
  uiErrorMessage,
  useAgentActivity,
  useNogginTheme,
  useSetting,
  type NogginBrowserEntry,
  type NogginBrowserMode,
  type NogginBrowserTab,
  type NogginNode,
  type NogginPaneData,
  type NogginStackSnapshot,
  type SettingsStore,
  type StackDropOpenPayload,
} from '@noggin/ui';
import {
  RpcClient,
  createProviderFlowsClient,
  createRemoteSettings,
  openRemoteNoggin,
  type ProviderFlowsClient,
} from '@noggin/rpc';
import type { Attachment, Noggin, NogginError } from '@noggin/engine';

import { AgentTodosPanel } from './AgentTodos';
import { buildDraggedSymbol } from './dragSymbol';
import { createHttpTransport } from './http-transport';

function errorText(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) return uiErrorMessage(err as NogginError);
  return err instanceof Error ? err.message : String(err);
}

function isMissingFileError(err: unknown): boolean {
  const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return code === 'ENOENT' || /ENOENT|no such file|not found/i.test(msg);
}

function stacksEqual(a: NogginStackSnapshot, b: NogginStackSnapshot): boolean {
  if (a.focusedUri !== b.focusedUri || a.panes.length !== b.panes.length) return false;
  for (let i = 0; i < a.panes.length; i++) {
    const pa = a.panes[i]!;
    const pb = b.panes[i]!;
    if (pa.uri !== pb.uri || pa.expanded !== pb.expanded || pa.weight !== pb.weight) return false;
  }
  return true;
}

interface BannerNotice {
  message: string;
  tone: 'error' | 'warning';
}

interface LivePaneRecord {
  uri: string;
  noggin: Noggin | null;
  tick: number;
  loading: boolean;
  error: string | null;
  missing: boolean;
  title?: string | null;
  dispose?: () => void;
}

interface CanvasConfigResponse {
  location?: string;
  workspacePath?: string | null;
  stack?: NogginStackSnapshot;
  stale?: boolean;
  canReload?: boolean;
}

export function App(): ReactElement {
  const [settings, setSettings] = useState<SettingsStore | null>(null);
  return (
    <NogginSettingsProvider store={settings}>
      <ThemeFromSetting />
      <CanvasAppInner settings={settings} onSettingsReady={setSettings} />
    </NogginSettingsProvider>
  );
}

function CanvasAppInner({
  settings,
  onSettingsReady,
}: {
  settings: SettingsStore | null;
  onSettingsReady: (store: SettingsStore) => void;
}): ReactElement {
  const [autoCollapseOnOpen] = useSetting('panes.autoCollapseOnOpen');
  const [recents, setRecents] = useSetting('recents');
  const autoCollapseRef = useRef(autoCollapseOnOpen);
  autoCollapseRef.current = autoCollapseOnOpen;
  const recentsRef = useRef(recents);
  recentsRef.current = recents;

  const [notice, setNotice] = useState<BannerNotice | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [stale, setStale] = useState(false);
  const [staleDismissed, setStaleDismissed] = useState(false);
  const [canReload, setCanReload] = useState(false);
  const [reloading, setReloading] = useState(false);
  const disconnectedRef = useRef(false);

  const [workspacePath, setWorkspacePath] = useState<string | null>(null);
  const [workspaceTransitionKey, setWorkspaceTransitionKey] = useState(0);
  const [workspaceNoggins, setWorkspaceNoggins] = useState<readonly NogginBrowserEntry[]>([]);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserMode, setBrowserMode] = useState<NogginBrowserMode>('browse');
  const [browserTab, setBrowserTab] = useState<NogginBrowserTab>('all');

  const setError = useCallback((message: string | null) => {
    setNotice(message ? { message, tone: 'error' } : null);
  }, []);
  const setWarning = useCallback((message: string | null) => {
    setNotice(message ? { message, tone: 'warning' } : null);
  }, []);
  const dismissNotice = useCallback(() => setNotice(null), []);

  const persistEnabledRef = useRef(false);
  const persistStack = useCallback((snap: NogginStackSnapshot) => {
    if (!persistEnabledRef.current) return;
    void fetch('host-state', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(snap),
    }).catch(() => {});
  }, []);

  const stackStore = useMemo(
    () => createNogginStackStore({ onStateChange: persistStack }),
    [persistStack],
  );

  const [, bumpStack] = useReducer((x: number) => x + 1, 0);
  useEffect(() => stackStore.onDidChange(bumpStack).dispose, [stackStore]);

  const clientRef = useRef<RpcClient | null>(null);
  const flowsRef = useRef<ProviderFlowsClient | null>(null);
  const liveMapRef = useRef<Map<string, LivePaneRecord>>(new Map());
  const [liveVersion, bumpLive] = useReducer((x: number) => x + 1, 0);

  const recordRecent = useCallback((uri: string) => {
    if (!uri) return;
    const next = touchRecentUri(recentsRef.current, uri);
    const same = next.length === recentsRef.current.length
      && next.every((v, i) => v === recentsRef.current[i]);
    if (!same) setRecents(next);
  }, [setRecents]);

  const refreshWorkspaceNoggins = useCallback(async () => {
    try {
      const res = await fetch('workspace/noggins', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { workspacePath?: string | null; noggins?: NogginBrowserEntry[] };
      if (data.workspacePath !== undefined) setWorkspacePath(data.workspacePath ?? null);
      if (Array.isArray(data.noggins)) setWorkspaceNoggins(data.noggins);
    } catch {
      /* ignore transient discovery error */
    }
  }, []);

  const openHandleForUri = useCallback((uri: string, opts: { forceReload?: boolean } = {}) => {
    const client = clientRef.current;
    if (!client) return;
    const existing = liveMapRef.current.get(uri);
    if (existing && !opts.forceReload) return;
    if (existing?.dispose) existing.dispose();

    let cancelled = false;
    let opened: Noggin | null = null;
    const subs: { dispose(): void }[] = [];

    const record: LivePaneRecord = {
      uri,
      noggin: null,
      tick: (existing?.tick ?? 0) + 1,
      loading: true,
      error: null,
      missing: false,
      title: existing?.title ?? null,
      dispose: () => {
        cancelled = true;
        for (const s of subs) s.dispose();
        subs.length = 0;
        if (opened) {
          const toClose = opened;
          opened = null;
          void toClose.dispose();
        }
      },
    };
    liveMapRef.current.set(uri, record);
    bumpLive();

    void (async () => {
      try {
        const n = await openRemoteNoggin({ client, location: uri, by: 'user' });
        if (cancelled) {
          await n.dispose();
          return;
        }
        opened = n;
        record.noggin = n;
        record.loading = false;
        record.error = null;
        record.missing = false;
        record.title = n.title ?? null;
        record.tick += 1;
        subs.push(n.onDidChange(() => {
          record.title = n.title ?? null;
          record.tick += 1;
          bumpLive();
        }));
        subs.push(n.onDidError((err) => {
          record.error = errorText(err);
          record.missing = isMissingFileError(err);
          record.tick += 1;
          bumpLive();
        }));
        bumpLive();
      } catch (err) {
        if (cancelled) return;
        record.loading = false;
        record.error = errorText(err);
        record.missing = isMissingFileError(err);
        record.tick += 1;
        bumpLive();
      }
    })();
  }, []);

  // Reconcile open RemoteNoggin handles whenever `stackStore.panes` changes.
  const openUrisKey = stackStore.panes.map((p) => p.uri).join('\0');
  useEffect(() => {
    const desired = new Set(stackStore.panes.map((p) => p.uri));
    for (const [uri, rec] of [...liveMapRef.current.entries()]) {
      if (!desired.has(uri)) {
        rec.dispose?.();
        liveMapRef.current.delete(uri);
      }
    }
    for (const uri of desired) {
      if (!liveMapRef.current.has(uri)) {
        openHandleForUri(uri);
      }
    }
    bumpLive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openUrisKey, openHandleForUri]);

  const openUri = useCallback((uri: string, opts?: { insertAt?: number }) => {
    stackStore.open(uri, {
      autoCollapse: autoCollapseRef.current,
      expand: true,
      ...(opts?.insertAt !== undefined ? { insertAt: opts.insertAt } : {}),
    });
    recordRecent(uri);
  }, [stackStore, recordRecent]);

  // Keep latest callbacks in refs so the mount-only transport effect never
  // tears down and reconnects when `settings` arrives and updates `setRecents`.
  const openUriRef = useRef(openUri);
  openUriRef.current = openUri;
  const recordRecentRef = useRef(recordRecent);
  recordRecentRef.current = recordRecent;
  const canvasRootRef = useRef<HTMLDivElement | null>(null);
  const activatingRef = useRef(false);

  const applyExternalStack = useCallback((nextStack: NogginStackSnapshot) => {
    if (stacksEqual(stackStore.snapshot(), nextStack)) return;
    stackStore.replaceAll(nextStack);
  }, [stackStore]);

  const activateSession = useCallback(() => {
    if (activatingRef.current || disconnectedRef.current) return;
    activatingRef.current = true;
    void (async () => {
      try {
        const res = await fetch('session/activate', { method: 'POST' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          panes?: NogginStackSnapshot['panes'];
          focusedUri?: string | null;
          workspaceChanged?: boolean;
        };
        if (Array.isArray(data.panes)) {
          applyExternalStack({
            panes: data.panes,
            focusedUri: typeof data.focusedUri === 'string' ? data.focusedUri : null,
          });
        }
        if (data.workspaceChanged) {
          setWorkspaceTransitionKey((k) => k + 1);
          void refreshWorkspaceNoggins();
        }
      } catch {
        /* ignore transient activation failure */
      } finally {
        activatingRef.current = false;
      }
    })();
  }, [applyExternalStack, refreshWorkspaceNoggins]);

  // Connect HTTP SSE+POST RPC transport and bootstrap config + saved host stack.
  useEffect(() => {
    let cancelled = false;
    const subs: { dispose(): void }[] = [];
    const transport = createHttpTransport({
      onStale: () => { if (!cancelled) setStale(true); },
      onReloadError: (message) => {
        if (cancelled) return;
        setReloading(false);
        setError(`Couldn't reload extensions: ${message}`);
      },
      onOpenNoggin: (uri) => {
        if (cancelled) return;
        openUriRef.current(uri);
        void refreshWorkspaceNoggins();
      },
      onWorkspaceChanged: ({ workspacePath: nextWs, ensureUri }) => {
        if (cancelled) return;
        setWorkspacePath(nextWs ?? null);
        if (ensureUri) {
          stackStore.open(ensureUri, { autoCollapse: autoCollapseRef.current, expand: true });
          recordRecentRef.current(ensureUri);
        }
        setWorkspaceTransitionKey((k) => k + 1);
        void refreshWorkspaceNoggins();
      },
      onHostState: (nextStack) => {
        if (cancelled) return;
        applyExternalStack(nextStack);
      },
    });
    const client = new RpcClient(transport);
    clientRef.current = client;
    flowsRef.current = createProviderFlowsClient(client);

    const remoteSettings = createRemoteSettings(client);
    subs.push(remoteSettings);
    onSettingsReady(remoteSettings);

    subs.push(transport.onDisconnect(() => {
      if (cancelled) return;
      disconnectedRef.current = true;
      setDisconnected(true);
    }));

    void (async () => {
      try {
        const res = await fetch('config', { cache: 'no-store' });
        if (!res.ok) throw new Error(`Couldn't load the canvas configuration (HTTP ${res.status}).`);
        const config = (await res.json()) as CanvasConfigResponse;
        if (cancelled) return;
        if (config.stale) setStale(true);
        if (config.canReload) setCanReload(true);
        setWorkspacePath(config.workspacePath ?? null);

        if (config.stack && config.stack.panes.length > 0) {
          stackStore.replaceAll(config.stack);
        } else if (config.location) {
          stackStore.replaceAll({
            panes: [{ uri: config.location, expanded: true, weight: 1 }],
            focusedUri: config.location,
          });
        }
        persistEnabledRef.current = true;
        for (const p of stackStore.panes) {
          openHandleForUri(p.uri);
        }
        activateSession();
        void refreshWorkspaceNoggins();
      } catch (err) {
        if (!cancelled) setError(errorText(err));
      }
    })();

    return () => {
      cancelled = true;
      persistEnabledRef.current = false;
      for (const rec of liveMapRef.current.values()) rec.dispose?.();
      liveMapRef.current.clear();
      for (const sub of subs) sub.dispose();
      clientRef.current = null;
      flowsRef.current = null;
      transport.close();
    };
  }, [activateSession, applyExternalStack, onSettingsReady, openHandleForUri, refreshWorkspaceNoggins, setError, stackStore]);

  // Notify the server whenever this session's canvas webview becomes visible or
  // focused again (covering tab occlusion, CSS display/size hiding, and focus).
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') activateSession();
    };
    const onFocus = () => activateSession();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);

    const rootEl = canvasRootRef.current;
    let ro: ResizeObserver | null = null;
    let wasZeroSize = false;
    if (rootEl && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect) return;
        const zero = rect.width === 0 || rect.height === 0;
        if (zero) {
          wasZeroSize = true;
        } else if (wasZeroSize) {
          wasZeroSize = false;
          activateSession();
        }
      });
      ro.observe(rootEl);
    }

    let io: IntersectionObserver | null = null;
    let wasHidden = false;
    if (rootEl && typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver((entries) => {
        const visible = entries[0]?.isIntersecting === true;
        if (!visible) {
          wasHidden = true;
        } else if (wasHidden) {
          wasHidden = false;
          activateSession();
        }
      }, { threshold: 0 });
      io.observe(rootEl);
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      ro?.disconnect();
      io?.disconnect();
    };
  }, [activateSession]);

  const triggerReload = useCallback(() => {
    setReloading(true);
    setNotice(null);
    void (async () => {
      try {
        const res = await fetch('reload', { method: 'POST' });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          setReloading(false);
          setError(data.error || `Couldn't reload extensions (HTTP ${res.status}).`);
        }
      } catch (err) {
        if (!disconnectedRef.current) {
          setReloading(false);
          setError(errorText(err));
        }
      }
    })();
  }, [setError]);

  const resolveAndOpenLocation = useCallback(async (rawInput: string, opts?: { insertAt?: number }) => {
    const res = await fetch('noggin/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: rawInput }),
    });
    const data = (await res.json().catch(() => ({}))) as { uri?: string; error?: string };
    if (!res.ok || !data.uri) throw new Error(data.error || `Could not resolve location: ${rawInput}`);
    openUri(data.uri, opts);
  }, [openUri]);

  const onBrowseOsFile = useCallback(async (): Promise<string | null> => {
    if (!flowsRef.current) return null;
    return flowsRef.current.open('file://', workspacePath ? { defaultPath: workspacePath } : undefined);
  }, [workspacePath]);

  const onCreateInWorkspace = useCallback(async ({ title, filename }: { title: string; filename: string }): Promise<string | null> => {
    const res = await fetch('noggin/create', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title, filename }),
    });
    const data = (await res.json().catch(() => ({}))) as { uri?: string; error?: string };
    if (!res.ok || !data.uri) throw new Error(data.error || 'Could not create noggin');
    void refreshWorkspaceNoggins();
    return data.uri;
  }, [refreshWorkspaceNoggins]);

  const onCreateChooseFolder = useCallback(async ({ title, defaultFilename }: { title: string; defaultFilename: string }): Promise<string | null> => {
    if (!flowsRef.current) return null;
    const uri = await flowsRef.current.create('file://', {
      ...(workspacePath ? { defaultPath: workspacePath } : {}),
      defaultFilename,
      title,
    });
    if (uri) void refreshWorkspaceNoggins();
    return uri;
  }, [workspacePath, refreshWorkspaceNoggins]);

  const onLocateMissing = useCallback((missingUri: string) => {
    void (async () => {
      try {
        const picked = await onBrowseOsFile();
        if (!picked) return;
        stackStore.close(missingUri);
        stackStore.dismissUndo();
        openUri(picked);
      } catch (err) {
        setError(errorText(err));
      }
    })();
  }, [onBrowseOsFile, openUri, setError, stackStore]);

  const onRecreateMissing = useCallback((missingUri: string) => {
    void (async () => {
      try {
        const res = await fetch('noggin/recreate', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ uri: missingUri }),
        });
        const data = (await res.json().catch(() => ({}))) as { uri?: string; error?: string };
        if (!res.ok) throw new Error(data.error || 'Could not recreate noggin');
        openHandleForUri(missingUri, { forceReload: true });
        void refreshWorkspaceNoggins();
      } catch (err) {
        setError(errorText(err));
      }
    })();
  }, [openHandleForUri, refreshWorkspaceNoggins, setError]);

  const onSaveLocalCopy = useCallback((sourceUri: string) => {
    void (async () => {
      try {
        const rec = liveMapRef.current.get(sourceUri);
        const defaultFilename = slugifyNogginFilename(rec?.title || 'copy');
        const res = await fetch('noggin/save-copy', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sourceUri, defaultFilename }),
        });
        const data = (await res.json().catch(() => ({}))) as { uri?: string | null; error?: string };
        if (!res.ok) throw new Error(data.error || 'Could not save local copy');
        if (data.uri) {
          openUri(data.uri);
          void refreshWorkspaceNoggins();
        }
      } catch (err) {
        setError(errorText(err));
      }
    })();
  }, [openUri, refreshWorkspaceNoggins, setError]);

  const onDropOpen = useCallback((payload: StackDropOpenPayload) => {
    if (payload.uri) {
      void resolveAndOpenLocation(payload.uri, { insertAt: payload.insertAt }).catch((err) => setError(errorText(err)));
      return;
    }
    const file = payload.files[0];
    if (!file) return;
    const rawPath = (file as { path?: string }).path;
    if (rawPath) {
      void resolveAndOpenLocation(rawPath, { insertAt: payload.insertAt }).catch((err) => setError(errorText(err)));
    } else {
      setWarning('Drop a file URI or use Browse → Local file to open files from disk.');
    }
  }, [resolveAndOpenLocation, setError, setWarning]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setBrowserMode('browse');
        setBrowserTab('all');
        setBrowserOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const getPaneData = useCallback((uri: string): NogginPaneData => {
    const live = liveMapRef.current.get(uri);
    const wsMeta = workspaceNoggins.find((w) => normalizeStackUri(w.uri) === normalizeStackUri(uri));
    return {
      uri,
      noggin: live?.noggin ?? null,
      tick: live?.tick ?? 0,
      loading: live?.loading ?? false,
      error: live?.error ?? null,
      missing: live?.missing ?? false,
      title: live?.title ?? wsMeta?.title ?? null,
      itemsDone: wsMeta?.itemsDone ?? null,
      itemsTotal: wsMeta?.itemsTotal ?? null,
    };
  }, [workspaceNoggins]);

  const metadataByUri = useMemo(() => {
    const out: Record<string, Omit<NogginBrowserEntry, 'uri'>> = {};
    for (const w of workspaceNoggins) {
      out[w.uri] = { title: w.title, itemsDone: w.itemsDone, itemsTotal: w.itemsTotal };
    }
    for (const [uri, rec] of liveMapRef.current.entries()) {
      if (rec.noggin) {
        let total = 0;
        let done = 0;
        for (const item of rec.noggin.items) {
          if ('linkTo' in item) continue;
          total += 1;
          if (item.status === 'done') done += 1;
        }
        out[uri] = { title: rec.noggin.title ?? undefined, itemsDone: done, itemsTotal: total };
      } else if (rec.title) {
        out[uri] = { ...out[uri], title: rec.title };
      }
    }
    return out;
  }, [workspaceNoggins, openUrisKey, liveVersion]);

  const recentEntries = useMemo<NogginBrowserEntry[]>(
    () => recents.map((uri) => ({ uri, ...metadataByUri[uri] })),
    [recents, metadataByUri],
  );

  const openBrowser = useCallback((opts?: { mode?: NogginBrowserMode; tab?: NogginBrowserTab }) => {
    setBrowserMode(opts?.mode ?? 'browse');
    setBrowserTab(opts?.tab ?? 'all');
    setBrowserOpen(true);
    void refreshWorkspaceNoggins();
  }, [refreshWorkspaceNoggins]);

  return (
    <div className="noggin-canvas" ref={canvasRootRef}>
      <NogginStackBar
        onBrowse={() => openBrowser({ mode: 'browse', tab: 'all' })}
        workspacePath={workspacePath}
        workspaceTransitionKey={workspaceTransitionKey}
        onBrowseWorkspace={() => openBrowser({ mode: 'browse', tab: 'workspace' })}
        settingsEnabled={Boolean(settings)}
      />

      {disconnected && (
        <NogginBanner
          tone={reloading ? 'warning' : 'error'}
          action={(
            <button
              type="button"
              className="noggin-banner-action"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          )}
        >
          {reloading ? 'Reloading extensions…' : 'Lost the connection to the noggin.'}
        </NogginBanner>
      )}
      {stale && !staleDismissed && !disconnected && (
        <NogginBanner
          tone="warning"
          onDismiss={reloading ? undefined : () => setStaleDismissed(true)}
          action={canReload ? (
            <button
              type="button"
              className="noggin-banner-action"
              disabled={reloading}
              onClick={triggerReload}
            >
              {reloading ? 'Reloading…' : 'Reload'}
            </button>
          ) : undefined}
        >
          Plugin updated on disk — reload extensions to use the new version.
        </NogginBanner>
      )}
      {notice && (
        <NogginBanner tone={notice.tone} onDismiss={dismissNotice}>
          {notice.message}
        </NogginBanner>
      )}

      <NogginPaneStack
        className="canvas-pane-stack"
        store={stackStore}
        workspacePath={workspacePath}
        workspaceTransitionKey={workspaceTransitionKey}
        settingsEnabled={Boolean(settings)}
        getPaneData={getPaneData}
        onRefreshUri={(uri) => openHandleForUri(uri, { forceReload: true })}
        onLocateMissing={onLocateMissing}
        onRecreateMissing={onRecreateMissing}
        onSaveLocalCopy={onSaveLocalCopy}
        onDropOpen={onDropOpen}
        renderPaneBody={(pane) => (
          <CanvasPaneTree
            key={pane.uri}
            pane={pane}
            onError={setError}
            onWarning={setWarning}
          />
        )}
        emptyState={(
          <NogginEmptyLauncher
            workspacePath={workspacePath}
            workspaceNoggins={workspaceNoggins}
            recents={recentEntries}
            onOpenUri={(uri) => openUri(uri)}
            onBrowse={() => openBrowser({ mode: 'browse', tab: 'all' })}
            onNew={() => openBrowser({ mode: 'new' })}
            onOpenUrl={() => openBrowser({ mode: 'browse', tab: 'url' })}
          />
        )}
      />

      <NogginBrowser
        open={browserOpen}
        onOpenChange={setBrowserOpen}
        initialMode={browserMode}
        initialTab={browserTab}
        workspacePath={workspacePath}
        workspaceNoggins={workspaceNoggins}
        openUris={stackStore.panes.map((p) => p.uri)}
        recents={recents}
        metadataByUri={metadataByUri}
        onOpenLocation={(raw) => resolveAndOpenLocation(raw)}
        onCloseUri={(uri) => stackStore.close(uri)}
        onBrowseOsFile={onBrowseOsFile}
        onCreateInWorkspace={workspacePath ? onCreateInWorkspace : undefined}
        onCreateChooseFolder={onCreateChooseFolder}
      />

      <AgentTodosPanel />
    </div>
  );
}

// Per-pane tree + details dialog + drag-to-chat + attachment wiring.
function CanvasPaneTree({
  pane,
  onError,
  onWarning,
}: {
  pane: NogginPaneData;
  onError: (message: string | null) => void;
  onWarning: (message: string | null) => void;
}): ReactElement {
  const { uri, noggin, tick, loading } = pane;
  const activity = useAgentActivity(noggin);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const nodes = useMemo(() => (noggin ? projectTree(noggin) : []), [noggin, tick]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingIsNew, setRenamingIsNew] = useState(false);

  const onSelect = useCallback((id: string | null) => setSelectedId(id), []);
  const onOpenDetails = useCallback((id: string) => {
    setSelectedId(id);
    setDetailsId(id);
  }, []);

  useEffect(() => {
    if (detailsId && !findById(nodes, detailsId)) setDetailsId(null);
  }, [detailsId, nodes]);

  const runVerb = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    try { return await fn(); }
    catch (err) { onError(errorText(err)); return null; }
  }, [onError]);

  const actions = useMemo(() => {
    if (!noggin) return null;
    return createNogginActions(noggin, {
      middleware: async (fn) => {
        try { return await fn(); }
        catch (err) { onError(errorText(err)); throw err; }
      },
    });
  }, [noggin, onError]);

  const onRequestRename = useCallback((id: string, opts?: { isNew?: boolean }) => {
    setRenamingId(id);
    setRenamingIsNew(opts?.isNew === true);
  }, []);

  const onRenameEnd = useCallback(async ({ committed }: { committed: boolean }) => {
    const id = renamingId;
    const wasNew = renamingIsNew;
    setRenamingId(null);
    setRenamingIsNew(false);
    if (committed || !wasNew || !id || !noggin) return;
    const key = keyFromRowId(id);
    const live = noggin.findByKey(key);
    if (live && 'title' in live && !live.title.trim()) {
      const hasKids = noggin.childrenOf(live.key).length > 0;
      await runVerb(() => noggin.delete({ key: live.key, recursive: hasKids }));
    }
  }, [renamingId, renamingIsNew, noggin, runVerb]);

  const onAddFirstItem = useCallback(async (title: string) => {
    if (!noggin) return;
    const result = await runVerb(() => noggin.add({ title }));
    if (result?.targetKey) setSelectedId(result.targetKey);
  }, [noggin, runVerb]);

  const detailsItem = useMemo(
    () => (noggin && detailsId ? detailsItemAt(noggin, nodes, detailsId) : null),
    [noggin, nodes, detailsId],
  );

  const fsPath = useMemo(() => fileUriToFsPath(uri), [uri]);
  const onRowDragStart = useCallback((node: NogginNode, e: DragEvent) => {
    if (!fsPath || !e.dataTransfer) return;
    e.dataTransfer.setData('application/vnd.code.symbols', JSON.stringify([
      buildDraggedSymbol(fsPath, node),
    ]));
  }, [fsPath]);

  const normalizeAttachmentTarget = useCallback(async (rawTarget: string): Promise<string> => {
    try {
      const res = await fetch('attachments/normalize', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target: rawTarget, noggin: uri }),
      });
      if (!res.ok) return rawTarget.trim();
      const data = (await res.json()) as { target?: string };
      return data.target ?? rawTarget.trim();
    } catch {
      return rawTarget.trim();
    }
  }, [uri]);

  const onOpenAttachment = useCallback((att: Attachment) => {
    void (async () => {
      try {
        const res = await fetch('attachments/open', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ target: att.target, noggin: uri }),
        });
        const data = (await res.json().catch(() => ({}))) as { opened?: boolean; error?: string };
        if (!res.ok || !data.opened) {
          onError(data.error || `Could not open attachment: ${att.target}`);
        }
      } catch (err) {
        onError(errorText(err));
      }
    })();
  }, [uri, onError]);

  return (
    <div className="noggin-zones">
      <section className="noggin-section noggin-zone-major noggin-tree-section" aria-label="Noggin tree">
        {!noggin || !actions ? (
          <div className="noggin-empty" role="status">{loading ? <p>Opening noggin…</p> : null}</div>
        ) : (
          <NogginTree
            nodes={nodes}
            emptyState={<EmptyTree onAdd={onAddFirstItem} readOnly={noggin.readOnly === true} />}
            fileId={uri}
            selectedId={selectedId}
            renamingId={renamingId}
            actions={actions}
            onSelect={onSelect}
            onOpenDetails={onOpenDetails}
            onRequestRename={onRequestRename}
            onRenameEnd={onRenameEnd}
            onRowDragStart={fsPath ? onRowDragStart : undefined}
            onOpenAttachment={onOpenAttachment}
            normalizeAttachmentTarget={normalizeAttachmentTarget}
            onAttachmentDropError={onWarning}
            activity={activity}
          />
        )}
      </section>
      {actions && (
        <NogginDetailsDialog
          item={detailsItem}
          actions={actions}
          onSelect={onOpenDetails}
          onOpenAttachment={onOpenAttachment}
          normalizeAttachmentTarget={normalizeAttachmentTarget}
          onClose={() => setDetailsId(null)}
        />
      )}
    </div>
  );
}

// Applies the `theme` setting to the whole page.
function ThemeFromSetting(): null {
  useNogginTheme();
  return null;
}

function EmptyTree({ onAdd, readOnly }: { onAdd: (title: string) => void; readOnly?: boolean }): ReactElement {
  const [value, setValue] = useState('');
  if (readOnly) {
    return (
      <div className="noggin-empty">
        <p>This read-only noggin is empty.</p>
      </div>
    );
  }
  return (
    <div className="noggin-empty">
      <p>This noggin is empty.</p>
      <form onSubmit={(e) => {
        e.preventDefault();
        const title = value.trim();
        if (!title) return;
        onAdd(title);
        setValue('');
      }}>
        <input
          type="text"
          aria-label="First item title"
          autoFocus
          placeholder="What's on your mind?"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="submit" disabled={!value.trim()}>Add</button>
      </form>
    </div>
  );
}
