// Multi-noggin Copilot canvas page: mounts @noggin/ui's shared
// NogginStackBar, NogginPaneStack, NogginOpenDialog, NogginNewDialog,
// and NogginEmptyLauncher above the session's read-only AgentTodosPanel,
// driving multiple live RemoteNoggin sessions over one noggin-rpc SSE+POST connection.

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
  CollaboratorPresenceProvider,
  GlobalSettingsPalette,
  NogginBanner,
  NogginDetailsDialog,
  NogginEmptyLauncher,
  NogginNewDialog,
  NogginNotificationsProvider,
  NogginOpenDialog,
  NogginPaneStack,
  NogginSettingsProvider,
  NogginSkillsProvider,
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
  useNogginTheme,
  useSetting,
  type ConnectedSessionInfo,
  type AppSettingId,
  type LiveCollaboratorActivity,
  type NogginBrowserEntry,
  type NogginNode,
  type NogginNotification,
  type NogginNotificationActionRequest,
  type NogginPaneData,
  type NogginSkillItemTarget,
  type NogginSkillOption,
  type NogginSkillRunMode,
  type NogginStackSnapshot,
  type OpenNogginProperties,
  type SettingsStore,
  type StackDropOpenPayload,
} from '@noggin/ui';
import {
  RpcClient,
  createProviderFlowsClient,
  createRemoteSettings,
  feedbackUrl,
  openRemoteNoggin,
  type ProviderFlowsClient,
} from '@noggin/rpc';
import type { Attachment, Noggin, NogginError } from '@noggin/engine';
import { resolveSkills } from '@noggin/engine/skills';
import { version } from '../../engine/package.json';

import { AgentTodosPanel } from './AgentTodos';
import { buildDraggedSymbol } from './dragSymbol';
import { createHttpTransport, type ConnectedSessionEventPayload } from './http-transport';

const APP_SETTINGS: readonly AppSettingId[] = [
  'skills.runIn',
  'agentTodos.enabled',
  'agent.sessionStartContext',
  'agent.promptContext',
  'agent.midTurnNudge',
  'agent.progressReminder',
  'agent.stopCheck',
  'agent.nextPromptReminder',
  'agent.changeSummary',
  'agent.subagentContext',
  'agent.replaceAskUser',
];
const AGENT_SETTINGS_DESCRIPTION = 'Agent hooks apply to Copilot sessions. Session-start context applies to new sessions.';
const ATTACHMENT_DROP_HINT = 'drag from VS Code Explorer';

function errorText(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) return uiErrorMessage(err as NogginError);
  return err instanceof Error ? err.message : String(err);
}

function isMissingFileError(err: unknown): boolean {
  return (err as Partial<NogginError> | null)?.code === 'no-file';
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

/** What the feedback form says about where noggin is running. */
function appDetails(userAgent: string): string[] {
  const vscode = userAgent.match(/\bCode(?:-Insiders)?\/(\S+)/)?.[1];
  const os = [['Windows', /Windows/], ['macOS', /Mac OS/], ['Linux', /Linux/]] as const;
  return [
    `noggin ${version}`,
    'Copilot canvas',
    ...(vscode ? [`VS Code ${vscode}`] : []),
    ...os.filter(([, pattern]) => pattern.test(userAgent)).map(([name]) => name),
  ];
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
  session?: ConnectedSessionEventPayload | null;
  stack?: NogginStackSnapshot;
  stale?: boolean;
  canReload?: boolean;
  canRunSkills?: boolean;
  canRunInNestedSession?: boolean;
  canStartNewSession?: boolean;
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
  const [userSkills] = useSetting('agent.skills');
  const autoCollapseRef = useRef(autoCollapseOnOpen);
  autoCollapseRef.current = autoCollapseOnOpen;
  const recentsRef = useRef(recents);
  recentsRef.current = recents;

  const [notice, setNotice] = useState<BannerNotice | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [stale, setStale] = useState(false);
  const [staleDismissed, setStaleDismissed] = useState(false);
  const [canReload, setCanReload] = useState(false);
  const [canRunSkills, setCanRunSkills] = useState(false);
  const [canRunInNestedSession, setCanRunInNestedSession] = useState(false);
  const [canStartNewSession, setCanStartNewSession] = useState(false);
  const [reloading, setReloading] = useState(false);
  const disconnectedRef = useRef(false);
  const [notifications, setNotifications] = useState<NogginNotification[]>([]);

  const [workspacePath, setWorkspacePath] = useState<string | null>(null);
  const [sessionInfo, setSessionInfo] = useState<ConnectedSessionEventPayload | null>(null);
  const [workspaceNoggins, setWorkspaceNoggins] = useState<readonly NogginBrowserEntry[]>([]);
  const [openDialogOpen, setOpenDialogOpen] = useState(false);
  const [openDialogUrlOpen, setOpenDialogUrlOpen] = useState(false);
  const [newDialogOpen, setNewDialogOpen] = useState(false);

  const setError = useCallback((message: string | null) => {
    setNotice(message ? { message, tone: 'error' } : null);
  }, []);
  const setWarning = useCallback((message: string | null) => {
    setNotice(message ? { message, tone: 'warning' } : null);
  }, []);
  const dismissNotice = useCallback(() => setNotice(null), []);

  const sendFeedback = useCallback(() => {
    void (async () => {
      const res = await fetch('attachments/open', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target: feedbackUrl(appDetails(navigator.userAgent)) }),
      }).catch(() => null);
      if (!res?.ok) setError("Couldn't open GitHub in your browser.");
    })();
  }, [setError]);

  const persistEnabledRef = useRef(false);
  const persistSeqRef = useRef(0);
  const inFlightPersistsRef = useRef(0);
  const persistStack = useCallback((snap: NogginStackSnapshot) => {
    if (!persistEnabledRef.current) return;
    persistSeqRef.current += 1;
    inFlightPersistsRef.current += 1;
    void fetch('host-state', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(snap),
    })
      .catch(() => {})
      .finally(() => {
        inFlightPersistsRef.current = Math.max(0, inFlightPersistsRef.current - 1);
      });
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
          record.error = null;
          record.missing = false;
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

  const openUri = useCallback((uri: string) => {
    stackStore.replaceAll({
      panes: [{ uri, expanded: true, weight: 1 }],
      focusedUri: uri,
    }, { persist: true });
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
    if (disconnectedRef.current) return;
    void refreshWorkspaceNoggins();
    if (activatingRef.current || inFlightPersistsRef.current > 0) return;
    const seqBefore = persistSeqRef.current;
    activatingRef.current = true;
    void (async () => {
      try {
        const res = await fetch('host-state', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          panes?: NogginStackSnapshot['panes'];
          focusedUri?: string | null;
        };
        if (
          Array.isArray(data.panes)
          && inFlightPersistsRef.current === 0
          && persistSeqRef.current === seqBefore
        ) {
          applyExternalStack({
            panes: data.panes,
            focusedUri: typeof data.focusedUri === 'string' ? data.focusedUri : null,
          });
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
          openUriRef.current(ensureUri);
        }
        void refreshWorkspaceNoggins();
      },
      onSession: (nextSession) => {
        if (cancelled) return;
        setSessionInfo(nextSession);
      },
      onHostState: (nextStack) => {
        if (cancelled) return;
        applyExternalStack(nextStack);
      },
      onNotifications: (items) => {
        if (cancelled) return;
        setNotifications(items);
      },
      onCapabilities: (caps) => {
        if (cancelled) return;
        if (typeof caps.canRunInNestedSession === 'boolean') setCanRunInNestedSession(caps.canRunInNestedSession);
        if (typeof caps.canStartNewSession === 'boolean') setCanStartNewSession(caps.canStartNewSession);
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
        if (config.canRunSkills) setCanRunSkills(true);
        if (config.canRunInNestedSession) setCanRunInNestedSession(true);
        if (config.canStartNewSession) setCanStartNewSession(true);
        setWorkspacePath(config.workspacePath ?? null);
        if (config.session !== undefined) setSessionInfo(config.session ?? null);

        void fetch('notifications', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((data: { notifications?: NogginNotification[] } | null) => {
            if (!cancelled && Array.isArray(data?.notifications)) {
              setNotifications(data.notifications);
            }
          })
          .catch(() => {});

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
  // focused again (covering tab occlusion, CSS display/size hiding, and focus),
  // and keep the extension informed of whether it can be seen: it only
  // refreshes from the Host while it can, and `noggin_open` needs to know
  // whether the canvas needs a close+reopen to reveal a dismissed tab.
  useEffect(() => {
    let hasSize = true;
    let inView = true;
    const reportVisibility = () => {
      if (disconnectedRef.current) return;
      const visible = document.visibilityState === 'visible' && hasSize && inView;
      void fetch('visibility', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ visible }),
        keepalive: true,
      }).catch(() => {});
    };
    const onVisibility = () => {
      reportVisibility();
      if (document.visibilityState === 'visible') activateSession();
    };
    const onFocus = () => {
      hasSize = true;
      inView = true;
      reportVisibility();
      activateSession();
    };
    reportVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);

    const rootEl = canvasRootRef.current;
    let ro: ResizeObserver | null = null;
    if (rootEl && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver((entries) => {
        const rect = entries.at(-1)?.contentRect;
        if (!rect) return;
        const hadSize = hasSize;
        hasSize = rect.width > 0 && rect.height > 0;
        if (hasSize === hadSize) return;
        reportVisibility();
        if (hasSize) activateSession();
      });
      ro.observe(rootEl);
    }

    let io: IntersectionObserver | null = null;
    if (rootEl && typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver((entries) => {
        const wasInView = inView;
        inView = entries.at(-1)?.isIntersecting === true;
        if (inView === wasInView) return;
        reportVisibility();
        if (inView) activateSession();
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

  const resolveAndOpenLocation = useCallback(async (rawInput: string) => {
    const res = await fetch('noggin/resolve', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: rawInput }),
    });
    const data = (await res.json().catch(() => ({}))) as { uri?: string; error?: string };
    if (!res.ok || !data.uri) throw new Error(data.error || `Could not resolve location: ${rawInput}`);
    openUri(data.uri);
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

  const onViewSource = useCallback((sourceUri: string) => {
    void (async () => {
      try {
        const res = await fetch('attachments/open', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ target: sourceUri }),
        });
        const data = (await res.json().catch(() => ({}))) as { opened?: boolean; error?: string };
        if (!res.ok || !data.opened) {
          setError(data.error || `Could not open ${sourceUri}`);
        }
      } catch (err) {
        setError(errorText(err));
      }
    })();
  }, [setError]);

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
      void resolveAndOpenLocation(payload.uri).catch((err) => setError(errorText(err)));
      return;
    }
    const file = payload.files[0];
    if (!file) return;
    const rawPath = (file as { path?: string }).path;
    if (rawPath) {
      void resolveAndOpenLocation(rawPath).catch((err) => setError(errorText(err)));
    } else {
      setWarning('Drop a file URI or use Open → From disk… to open files from disk.');
    }
  }, [resolveAndOpenLocation, setError, setWarning]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpenDialogUrlOpen(false);
        setOpenDialogOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const runSkill = useCallback(
    async (
      nogginUri: string,
      skill: NogginSkillOption,
      mode: NogginSkillRunMode = canRunInNestedSession ? 'nested' : 'chat',
      item?: NogginSkillItemTarget,
    ) => {
      try {
        const itemLabel = item
          ? (item.path ? `${item.path} ${item.title}` : item.title)
          : undefined;
        const res = await fetch('skills/run', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            nogginUri,
            skillName: skill.name,
            mode,
            ...(item ? { itemKey: item.key, itemLabel, itemTitle: item.title } : {}),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          fallback?: boolean;
          fallbackFrom?: 'nested';
          fallbackReason?: string;
        };
        if (!res.ok || data.ok === false) {
          setError(data.error || `Could not run skill "${skill.name}" (HTTP ${res.status}).`);
          return;
        }
        if (data.fallback) {
          if (data.fallbackFrom === 'nested') setCanRunInNestedSession(false);
          if (data.fallbackReason) setWarning(data.fallbackReason);
        }
      } catch (err) {
        setError(errorText(err));
      }
    },
    [canRunInNestedSession, setError, setWarning],
  );

  const startNewSession = useCallback(
    async (nogginUri: string, item: NogginSkillItemTarget) => {
      try {
        const itemLabel = item.path ? `${item.path} ${item.title}` : item.title;
        const res = await fetch('sessions/start', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            nogginUri,
            itemKey: item.key,
            itemLabel,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
        };
        if (!res.ok || data.ok === false) {
          if (res.status === 501) setCanStartNewSession(false);
          setError(data.error || `Could not start new session (HTTP ${res.status}).`);
        }
      } catch (err) {
        setError(errorText(err));
      }
    },
    [setError],
  );

  const getPaneData = useCallback((uri: string): NogginPaneData => {
    const live = liveMapRef.current.get(uri);
    const paneKey = normalizeStackUri(uri);
    const wsMeta = workspaceNoggins.find((w) => normalizeStackUri(w.uri) === paneKey);
    const rawNogginSkills = (live?.noggin as { skills?: readonly NogginSkillOption[] } | null)?.skills;
    const skills = resolveSkills({
      nogginSkills: Array.isArray(rawNogginSkills) ? rawNogginSkills : [],
      userSkills,
    });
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
      skills,
    };
  }, [workspaceNoggins, userSkills]);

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

  const openSwitcherEntries = useMemo<OpenNogginProperties[]>(
    () => stackStore.panes.map((pane) => {
      const data = getPaneData(pane.uri);
      const norm = normalizeStackUri(pane.uri);
      const meta = metadataByUri[pane.uri]
        ?? Object.entries(metadataByUri).find(([k]) => normalizeStackUri(k) === norm)?.[1];
      const readOnly = data.noggin?.readOnly === true || /^https?:\/\//i.test(pane.uri);
      return {
        uri: pane.uri,
        title: data.noggin?.title ?? data.title ?? meta?.title ?? null,
        readOnly,
        sourceUri: data.noggin?.sourceUri,
        missing: Boolean(data.missing),
        itemsDone: meta?.itemsDone ?? data.itemsDone ?? null,
        itemsTotal: meta?.itemsTotal ?? data.itemsTotal ?? null,
      };
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openUrisKey, liveVersion, getPaneData, metadataByUri],
  );

  const handleCloseNoggin = useCallback((uri: string) => {
    stackStore.close(uri);
  }, [stackStore]);

  const handleRenameNoggin = useCallback(async (uri: string, nextTitle: string) => {
    const rec = liveMapRef.current.get(uri);
    if (!rec?.noggin || rec.noggin.readOnly) return;
    try {
      await rec.noggin.setTitle({ title: nextTitle });
      void refreshWorkspaceNoggins();
    } catch (err) {
      setError(errorText(err));
    }
  }, [refreshWorkspaceNoggins, setError]);

  const recentEntries = useMemo<NogginBrowserEntry[]>(
    () => recents.map((uri) => ({ uri, ...metadataByUri[uri] })),
    [recents, metadataByUri],
  );

  const showOpenDialog = useCallback((opts?: { urlOpen?: boolean }) => {
    setOpenDialogUrlOpen(Boolean(opts?.urlOpen));
    setOpenDialogOpen(true);
    void refreshWorkspaceNoggins();
  }, [refreshWorkspaceNoggins]);

  const showNewDialog = useCallback(() => {
    setNewDialogOpen(true);
    void refreshWorkspaceNoggins();
  }, [refreshWorkspaceNoggins]);

  const connectedSession = useMemo<ConnectedSessionInfo | null>(() => {
    const effectiveWs = workspacePath ?? sessionInfo?.workspacePath ?? null;
    if (!sessionInfo && !effectiveWs) return null;
    return {
      ...sessionInfo,
      workspacePath: effectiveWs,
    };
  }, [sessionInfo, workspacePath]);

  const livePresence = useMemo(() => {
    const map = new Map<string, LiveCollaboratorActivity>();
    if (Array.isArray(sessionInfo?.sessions)) {
      for (const peer of sessionInfo.sessions) {
        const pid = peer.collaboratorId?.trim();
        if (!pid || (!peer.busy && !peer.lastActivityAt)) continue;
        map.set(pid, {
          ...(peer.busy ? { busy: true } : {}),
          ...(peer.lastActivityAt ? { lastActivityAt: peer.lastActivityAt } : {}),
        });
      }
    }
    const cid = sessionInfo?.collaboratorId?.trim();
    if (cid && (sessionInfo?.busy || sessionInfo?.lastActivityAt)) {
      const prev = map.get(cid);
      const latestAt = sessionInfo.lastActivityAt && (!prev?.lastActivityAt || sessionInfo.lastActivityAt > prev.lastActivityAt)
        ? sessionInfo.lastActivityAt
        : prev?.lastActivityAt;
      map.set(cid, {
        ...(sessionInfo.busy ? { busy: true } : {}),
        ...(latestAt ? { lastActivityAt: latestAt } : {}),
      });
    }
    return map;
  }, [sessionInfo]);

  const liveSessionsById = useMemo(() => {
    const map = new Map<string, ConnectedSessionInfo>();
    if (Array.isArray(sessionInfo?.sessions)) {
      for (const peer of sessionInfo.sessions) {
        const pid = peer.collaboratorId?.trim();
        if (pid) map.set(pid, peer);
      }
    }
    const cid = connectedSession?.collaboratorId?.trim();
    if (cid && connectedSession) {
      map.set(cid, connectedSession);
    }
    return map;
  }, [sessionInfo, connectedSession]);

  const handleNotificationAction = useCallback(
    async ({ notification, action, replyText, answer, allowRecentlyDismissed }: NogginNotificationActionRequest) => {
      const res = await fetch('notifications/action', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: notification.id,
          seq: notification.seq,
          action,
          ...(replyText !== undefined ? { replyText } : {}),
          ...(answer ? { answer } : {}),
          ...(replyText !== undefined || answer ? { answering: notification.summary } : {}),
          ...(allowRecentlyDismissed ? { allowRecentlyDismissed: true } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        code?: string;
        warning?: string;
        dismissed?: boolean;
        notification?: NogginNotification;
      };
      if (!res.ok || data.ok === false) {
        const err = new Error(data.error || `Notification action "${action}" failed (HTTP ${res.status}).`) as Error & { code?: string };
        if (data.code) err.code = data.code;
        // TEMPORARY (vscode#351856): see copilot/refused-replies.mjs.
        if (data.code === 'reply-refused') {
          setNotifications((prev) => prev.map((n) => (n.id === notification.id ? { ...n, replyRefused: true } : n)));
        }
        throw err;
      }
      if (data.notification) {
        const updated = data.notification;
        setNotifications((prev) => {
          const filtered = prev.filter((n) => n.id !== notification.id && n.id !== updated.id);
          return [...filtered, updated].sort((a, b) => (a.seq - b.seq) || a.id.localeCompare(b.id));
        });
      } else if (data.dismissed !== false) {
        setNotifications((prev) => prev.filter((n) => n.id !== notification.id));
      }
      if (data.warning) setWarning(data.warning);
      return data.warning ? { warning: data.warning } : undefined;
    },
    [setWarning],
  );

  const actOnChat = useCallback(async (action: 'archive' | 'open', collaboratorId: string, nogginUri: string) => {
    const res = await fetch(`chats/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ collaboratorId, nogginUri }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(data.error || `Couldn't ${action} the chat (HTTP ${res.status}).`);
  }, []);
  const archiveSession = useCallback((id: string, noggin: Noggin) => actOnChat('archive', id, noggin.location), [actOnChat]);
  const openSession = useCallback((id: string, noggin: Noggin) => actOnChat('open', id, noggin.location), [actOnChat]);
  // TEMPORARY (vscode#351856): see copilot/refused-replies.mjs.
  const openChatOf = useCallback((n: NogginNotification) => actOnChat('open', n.collaboratorId, n.nogginUri), [actOnChat]);

  return (
    <CollaboratorPresenceProvider
      presence={livePresence}
      connectedSession={connectedSession}
      sessions={liveSessionsById}
      onArchiveSession={canRunInNestedSession ? archiveSession : undefined}
      onOpenSession={canRunInNestedSession ? openSession : undefined}
      onArchiveError={setError}
    >
    <NogginNotificationsProvider
      notifications={notifications}
      onAction={handleNotificationAction}
      canReply={canRunSkills}
      canArchiveSession={canRunInNestedSession}
      onOpenChat={openChatOf} // vscode#351856
    >
    <NogginSkillsProvider
      canRunInNestedSession={canRunInNestedSession}
      canRunInCurrentSession={canRunSkills}
    >
    <div className="noggin-canvas" ref={canvasRootRef}>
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
        mode="single"
        store={stackStore}
        workspacePath={workspacePath}
        settingsEnabled={Boolean(settings)}
        globalSettingsPalette={(
          <GlobalSettingsPalette
            openNoggin={openSwitcherEntries[0] ?? null}
            onRenameNoggin={handleRenameNoggin}
            onViewSource={onViewSource}
            onCloseNoggin={handleCloseNoggin}
            onNew={showNewDialog}
            onOpen={() => showOpenDialog()}
            onSendFeedback={sendFeedback}
            disabled={!settings}
            appSettings={APP_SETTINGS}
            agentSettingsDescription={AGENT_SETTINGS_DESCRIPTION}
          />
        )}
        getPaneData={getPaneData}
        onRefreshUri={(uri) => openHandleForUri(uri, { forceReload: true })}
        onLocateMissing={onLocateMissing}
        onRecreateMissing={onRecreateMissing}
        onSaveLocalCopy={onSaveLocalCopy}
        onViewSource={onViewSource}
        onRunSkill={canRunSkills ? (uri, skill, mode) => runSkill(uri, skill, mode) : undefined}
        onDropOpen={onDropOpen}
        renderPaneBody={(pane) => (
          <CanvasPaneTree
            key={pane.uri}
            pane={pane}
            onRunSkill={canRunSkills ? (skill, target, mode) => { void runSkill(pane.uri, skill, mode, target); } : undefined}
            onStartNewSession={canStartNewSession ? (target) => startNewSession(pane.uri, target) : undefined}
            onError={setError}
            onWarning={setWarning}
          />
        )}
        emptyState={(
          <NogginEmptyLauncher
            workspacePath={workspacePath}
            workspaceNoggins={workspaceNoggins}
            recents={recentEntries}
            onOpenLocation={(raw) => resolveAndOpenLocation(raw)}
            onBrowseOsFile={onBrowseOsFile}
          />
        )}
      />

      <NogginOpenDialog
        open={openDialogOpen}
        onOpenChange={setOpenDialogOpen}
        initialUrlOpen={openDialogUrlOpen}
        workspacePath={workspacePath}
        workspaceNoggins={workspaceNoggins}
        openUris={stackStore.panes.map((p) => p.uri)}
        recents={recents}
        metadataByUri={metadataByUri}
        onOpenLocation={(raw) => resolveAndOpenLocation(raw)}
        onBrowseOsFile={onBrowseOsFile}
      />

      <NogginNewDialog
        open={newDialogOpen}
        onOpenChange={setNewDialogOpen}
        workspacePath={workspacePath}
        workspaceNoggins={workspaceNoggins}
        onOpenLocation={(raw) => resolveAndOpenLocation(raw)}
        onCreateInWorkspace={workspacePath ? onCreateInWorkspace : undefined}
        onCreateChooseFolder={onCreateChooseFolder}
      />

      <AgentTodosPanel />
    </div>
    </NogginSkillsProvider>
    </NogginNotificationsProvider>
    </CollaboratorPresenceProvider>
  );
}

// Per-pane tree + details dialog + drag-to-chat + attachment wiring.
function CanvasPaneTree({
  pane,
  onRunSkill,
  onStartNewSession,
  onError,
  onWarning,
}: {
  pane: NogginPaneData;
  onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  onStartNewSession?: (target: NogginSkillItemTarget) => Promise<void>;
  onError: (message: string | null) => void;
  onWarning: (message: string | null) => void;
}): ReactElement {
  const { uri, noggin, tick, loading } = pane;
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
            attachmentDropHint={ATTACHMENT_DROP_HINT}
            skills={pane.skills}
            onRunSkill={onRunSkill}
            onStartNewSession={onStartNewSession}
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
          attachmentDropHint={ATTACHMENT_DROP_HINT}
          onRowDragStart={fsPath ? onRowDragStart : undefined}
          skills={pane.skills}
          onRunSkill={onRunSkill}
          onStartNewSession={onStartNewSession}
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
