// Multi-noggin Copilot canvas page: mounts @noggin/ui's shared
// NogginStackBar, NogginPaneStack, NogginOpenDialog, NogginNewDialog,
// and NogginEmptyLauncher above the session's read-only AgentTodosPanel,
// driving multiple live RemoteNoggin sessions over one noggin-rpc SSE+POST connection.

import {
  Fragment,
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
  DEMOS,
  DemoBar,
  GlobalSettingsPalette,
  MayFinishProvider,
  NogginBanner,
  NogginDetailsDialog,
  NogginEmptyLauncher,
  NogginExportDialog,
  NogginNewDialog,
  NogginNotificationsProvider,
  NogginOpenDialog,
  NogginPaneStack,
  NogginIdentityProvider,
  NogginSettingsProvider,
  NogginSkillsProvider,
  NogginTree,
  SESSION_WORK,
  WorkButton,
  createNogginActions,
  createNogginStackStore,
  detailsItemAt,
  errorText,
  fileUriToFsPath,
  findById,
  itemSpot,
  keyFromRowId,
  nogginSpot,
  normalizeStackUri,
  projectTree,
  quickAddSpot,
  slugifyNogginFilename,
  setBackgroundWait,
  startWork,
  touchRecentUri,
  useIsWaiting,
  useNogginTheme,
  useSetting,
  type ConnectedSessionInfo,
  type AppSettingId,
  type DemoApp,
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
  type WorkOptions,
  type FindPeople,
} from '@noggin/ui';
import {
  RpcClient,
  createAppClient,
  createProviderFlowsClient,
  createRemoteSettings,
  feedbackUrl,
  openRemoteNoggin,
  type AppClient,
  type IdentityFindResponse,
  type ProviderFlowsClient,
} from '@noggin/rpc';
import type { Attachment, Noggin, NogginError } from '@noggin/engine';
import { resolveSkills } from '@noggin/engine/skills';
import { LEGACY_PERSON_ID } from '../../engine/noggin-api.mjs';
import { version } from '../../engine/package.json';

import { AgentTodosPanel } from './AgentTodos';
import { buildDraggedSymbol } from './dragSymbol';
import { createHttpTransport } from './http-transport';
import { liveActivityOf } from './live-activity';
import type { AgentTodoSnapshot, PanelRequests, PanelSession, PanelUpdates, VsCodeWait } from './panel-requests';
import { returnKeyboard } from './return-keyboard';

type PanelClient = AppClient<PanelRequests, PanelUpdates>;

const APP_SETTINGS: readonly AppSettingId[] = [
  'skills.runIn',
  'agentTodos.enabled',
  'noggin.openInNewChats',
  'demos.enabled',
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
const AGENT_SETTINGS_DESCRIPTION = 'These apply to Copilot chats. Context at the start of a chat applies only to new ones.';
const ATTACHMENT_DROP_HINT = 'drag from VS Code Explorer';
const LOST_CONNECTION = 'Lost the connection to the noggin.';
const RELOAD_SPOT = 'reload';
/** What may still finish something after it's canceled. */
const HOST = 'VS Code';

const showVsCodeWait = (wait: VsCodeWait | null) => {
  setBackgroundWait(wait && { from: HOST, what: 'Chat names and status', ...wait });
};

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

const labelOf = ({ path, title }: NogginSkillItemTarget) => (path ? `${path} ${title}` : title);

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

/** A noggin shown in place of the user's for a while. See `DemoApp.showForNow`. */
interface ShownForNow {
  uri: string;
  opts: NonNullable<Parameters<DemoApp['showForNow']>[1]>;
  /** What the user has open. */
  back: NogginStackSnapshot;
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
  const [showAgentTodos] = useSetting('agentTodos.enabled');
  const [showDemos] = useSetting('demos.enabled');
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
  const [canRenameChats, setCanRenameChats] = useState(false);
  const [startOnThisChat, setStartOnThisChat] = useState(false);
  const reloading = useIsWaiting(RELOAD_SPOT);
  const disconnectedRef = useRef(false);
  const [notifications, setNotifications] = useState<NogginNotification[]>([]);

  const [workspacePath, setWorkspacePath] = useState<string | null>(null);
  const [sessionInfo, setSessionInfo] = useState<PanelSession | null>(null);
  const [agentTodos, setAgentTodos] = useState<AgentTodoSnapshot | null>(null);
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

  const appRef = useRef<PanelClient | null>(null);
  const request = useCallback<PanelClient['request']>((name, params, options) => (
    appRef.current?.request(name, params, options) ?? Promise.reject(new Error(LOST_CONNECTION))
  ), []);

  const sendFeedback = useCallback(
    (opts: WorkOptions) => request('attachment.open', { target: feedbackUrl(appDetails(navigator.userAgent)) }, opts),
    [request],
  );

  const persistEnabledRef = useRef(false);
  const persistSeqRef = useRef(0);
  const inFlightPersistsRef = useRef(0);
  const shownForNowRef = useRef<ShownForNow | null>(null);
  const persistStack = useCallback((snap: NogginStackSnapshot) => {
    if (!persistEnabledRef.current) return;
    const forNow = shownForNowRef.current;
    if (forNow && (snap.panes.length === 0 || snap.panes.some((p) => p.uri === forNow.uri))) return;
    persistSeqRef.current += 1;
    inFlightPersistsRef.current += 1;
    void request('stack.save', snap)
      .catch(() => {})
      .finally(() => { inFlightPersistsRef.current -= 1; });
  }, [request]);

  const stackStore = useMemo(
    () => createNogginStackStore({ onStateChange: persistStack }),
    [persistStack],
  );

  const [, bumpStack] = useReducer((x: number) => x + 1, 0);
  useEffect(() => stackStore.onDidChange(bumpStack).dispose, [stackStore]);

  // The user closed what's shown for now, or opened something else.
  useEffect(() => stackStore.onDidChange(() => {
    const forNow = shownForNowRef.current;
    if (!forNow || stackStore.has(forNow.uri)) return;
    shownForNowRef.current = null;
    if (stackStore.panes.length > 0) return;
    stackStore.replaceAll(forNow.back);
    stackStore.dismissUndo();
  }).dispose, [stackStore]);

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
      const found = await request('workspace.noggins', undefined);
      setWorkspacePath(found.workspacePath);
      setWorkspaceNoggins(found.noggins);
    } catch {
      /* ignore transient discovery error */
    }
  }, [request]);

  const openHandleForUri = useCallback((uri: string, opts: { forceReload?: boolean; opened?: Noggin } = {}) => {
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
        const n = opts.opened ?? await openRemoteNoggin({ client, location: uri });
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
    const kept = new Set(shownForNowRef.current?.back.panes.map((p) => p.uri));
    for (const [uri, rec] of [...liveMapRef.current.entries()]) {
      if (!desired.has(uri) && !kept.has(uri)) {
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
    if (shownForNowRef.current) {
      shownForNowRef.current = { ...shownForNowRef.current, back: nextStack };
      return;
    }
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
        const stack = await request('stack.read', undefined);
        if (inFlightPersistsRef.current === 0 && persistSeqRef.current === seqBefore) applyExternalStack(stack);
      } catch {
        /* ignore transient activation failure */
      } finally {
        activatingRef.current = false;
      }
    })();
  }, [applyExternalStack, refreshWorkspaceNoggins, request]);

  // Connect HTTP SSE+POST RPC transport and bootstrap config + saved host stack.
  useEffect(() => {
    let cancelled = false;
    const subs: { dispose(): void }[] = [];
    const transport = createHttpTransport();
    const client = new RpcClient(transport);
    const app: PanelClient = createAppClient(client);
    clientRef.current = client;
    appRef.current = app;
    subs.push(
      app.onUpdate('stale', () => setStale(true)),
      app.onUpdate('openNoggin', ({ uri }) => {
        openUriRef.current(uri);
        void refreshWorkspaceNoggins();
      }),
      app.onUpdate('workspace', ({ workspacePath: nextWorkspacePath, ensureUri }) => {
        setWorkspacePath(nextWorkspacePath);
        if (ensureUri) openUriRef.current(ensureUri);
        void refreshWorkspaceNoggins();
      }),
      app.onUpdate('session', setSessionInfo),
      app.onUpdate('stack', applyExternalStack),
      app.onUpdate('notifications', setNotifications),
      app.onUpdate('vscodeWait', showVsCodeWait),
      { dispose: () => setBackgroundWait(null) },
      app.onUpdate('capabilities', (now) => {
        if (now.canRunInNestedSession !== undefined) setCanRunInNestedSession(now.canRunInNestedSession);
        if (now.canStartNewSession !== undefined) setCanStartNewSession(now.canStartNewSession);
        if (now.canRenameChats !== undefined) setCanRenameChats(now.canRenameChats);
      }),
      app.onUpdate('todos', setAgentTodos),
    );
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
        const config = await app.request('config', undefined);
        if (cancelled) return;
        if (config.returnKeyboardMs > 0) {
          subs.push({ dispose: returnKeyboard(() => app.request('keyboard.return', undefined), config.returnKeyboardMs) });
        }
        setStale(config.stale);
        setCanReload(config.canReload);
        setCanRunSkills(config.canRunSkills);
        setCanRunInNestedSession(config.canRunInNestedSession);
        setCanStartNewSession(config.canStartNewSession);
        setCanRenameChats(config.canRenameChats);
        setStartOnThisChat(config.startOnThisChat);
        setWorkspacePath(config.workspacePath);
        setSessionInfo(config.session);
        setNotifications(config.notifications);
        showVsCodeWait(config.vscodeWait);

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
      appRef.current = null;
      flowsRef.current = null;
      transport.close();
    };
  }, [activateSession, applyExternalStack, onSettingsReady, openHandleForUri, refreshWorkspaceNoggins, setError, stackStore]);

  useEffect(() => {
    if (!showAgentTodos) return undefined;
    void request('todos.watch', { on: true }).catch(() => {});
    return () => {
      setAgentTodos(null);
      void request('todos.watch', { on: false }).catch(() => {});
    };
  }, [request, showAgentTodos]);

  // Notify the server whenever this session's canvas webview becomes visible or
  // focused again (covering tab occlusion, CSS display/size hiding, and focus),
  // and keep the extension informed of whether it can be seen: it only
  // refreshes from the Host while it can, and `noggin_open` needs to know
  // whether the canvas needs a close+reopen to reveal a dismissed tab.
  useEffect(() => {
    let hasSize = true;
    let inView = true;
    const reportVisibility = () => {
      const visible = document.visibilityState === 'visible' && hasSize && inView;
      void request('visibility', { visible }).catch(() => {});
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
  }, [activateSession, request]);

  const triggerReload = useCallback(() => {
    void startWork({ spot: RELOAD_SPOT, doing: 'Reloading extensions', mayFinish: HOST }, async (signal) => {
      try {
        await request('reload', undefined, { signal });
      } catch (err) {
        if (!disconnectedRef.current) throw err;
        // Reloading closes the connection and then replaces this page, so it's still going.
        await new Promise(() => {});
      }
    });
  }, [request]);

  const resolveAndOpenLocation = useCallback(async (rawInput: string, opts: WorkOptions) => {
    openUri(await request('noggin.resolve', { input: rawInput }, opts));
  }, [openUri, request]);

  const onBrowseOsFile = useCallback(async (opts: WorkOptions): Promise<string | null> => {
    if (!flowsRef.current) return null;
    return flowsRef.current.open('file://', workspacePath ? { defaultPath: workspacePath } : undefined, opts);
  }, [workspacePath]);

  const onCreateInWorkspace = useCallback(async ({ title, filename }: { title: string; filename: string }, opts: WorkOptions): Promise<string | null> => {
    const uri = await request('noggin.create', { title, filename }, opts);
    void refreshWorkspaceNoggins();
    return uri;
  }, [refreshWorkspaceNoggins, request]);

  const onCreateChooseFolder = useCallback(async ({ title, defaultFilename }: { title: string; defaultFilename: string }, opts: WorkOptions): Promise<string | null> => {
    if (!flowsRef.current) return null;
    const uri = await flowsRef.current.create('file://', {
      ...(workspacePath ? { defaultPath: workspacePath } : {}),
      defaultFilename,
      title,
    }, opts);
    if (uri) void refreshWorkspaceNoggins();
    return uri;
  }, [workspacePath, refreshWorkspaceNoggins]);

  const onLocateMissing = useCallback(async (missingUri: string, opts: WorkOptions) => {
    const picked = await onBrowseOsFile(opts);
    if (!picked) return;
    stackStore.close(missingUri);
    stackStore.dismissUndo();
    openUri(picked);
  }, [onBrowseOsFile, openUri, stackStore]);

  const onRecreateMissing = useCallback(async (missingUri: string, opts: WorkOptions) => {
    await request('noggin.recreate', { uri: missingUri }, opts);
    openHandleForUri(missingUri, { forceReload: true });
    void refreshWorkspaceNoggins();
  }, [openHandleForUri, refreshWorkspaceNoggins, request]);

  const onViewSource = useCallback(
    (sourceUri: string, opts: WorkOptions) => request('attachment.open', { target: sourceUri }, opts),
    [request],
  );

  const onSaveLocalCopy = useCallback(async (sourceUri: string, opts: WorkOptions) => {
    const rec = liveMapRef.current.get(sourceUri);
    const defaultFilename = slugifyNogginFilename(rec?.title || 'copy');
    const saved = await request('noggin.saveCopy', { sourceUri, defaultFilename }, opts);
    if (!saved) return;
    openUri(saved);
    void refreshWorkspaceNoggins();
  }, [openUri, refreshWorkspaceNoggins, request]);

  const onDropOpen = useCallback(async ({ uri, files }: StackDropOpenPayload, opts: WorkOptions) => {
    if (!uri && !files[0]) return;
    const target = uri || (files[0] as { path?: string }).path;
    if (!target) throw new Error("What you dropped doesn't say where the file is. Use Open → From disk… instead.");
    await resolveAndOpenLocation(target, opts);
  }, [resolveAndOpenLocation]);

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
    (
      nogginUri: string,
      skill: NogginSkillOption,
      mode: NogginSkillRunMode = canRunInNestedSession ? 'nested' : 'chat',
      item?: NogginSkillItemTarget,
    ) => {
      void startWork({
        spot: item ? itemSpot(item.key) : nogginSpot(nogginUri, 'skills'),
        name: `skill:${skill.name}`,
        doing: `Starting the ${skill.name} skill`,
        mayFinish: HOST,
      }, async (signal) => {
        const run = await request('skill.run', {
          nogginUri,
          skillName: skill.name,
          mode,
          ...(item ? { itemKey: item.key, itemLabel: labelOf(item), itemTitle: item.title } : {}),
        }, { signal });
        if (run.fallback) {
          if (run.fallbackFrom === 'nested') setCanRunInNestedSession(false);
          if (run.fallbackReason) setWarning(run.fallbackReason);
        }
      });
    },
    [canRunInNestedSession, request, setWarning],
  );

  const startNewSession = useCallback(
    (nogginUri: string, item: NogginSkillItemTarget) => {
      void startWork({
        spot: itemSpot(item.key), name: SESSION_WORK, doing: 'Starting a new session', mayFinish: HOST,
      }, async (signal) => {
        try {
          await request('session.start', { nogginUri, itemKey: item.key, itemLabel: labelOf(item) }, { signal });
        } catch (err) {
          if ((err as { code?: string }).code === 'unavailable') setCanStartNewSession(false);
          throw err;
        }
      });
    },
    [request],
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

  const [exportUri, setExportUri] = useState<string | null>(null);
  const openNogginUri = openSwitcherEntries[0]?.uri;
  const canExport = Boolean(openNogginUri && getPaneData(openNogginUri).noggin && !openSwitcherEntries[0]?.missing);
  const exportNoggin = exportUri && exportUri === openNogginUri ? getPaneData(exportUri).noggin : null;

  const handleRenameNoggin = useCallback(async (uri: string, nextTitle: string, opts: WorkOptions) => {
    const rec = liveMapRef.current.get(uri);
    if (!rec?.noggin || rec.noggin.readOnly) return;
    await rec.noggin.setTitle({ title: nextTitle }, opts);
    void refreshWorkspaceNoggins();
  }, [refreshWorkspaceNoggins]);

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

  const livePresence = useMemo(() => liveActivityOf(sessionInfo), [sessionInfo]);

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
      map.set(cid, { ...map.get(cid), ...connectedSession });
    }
    return map;
  }, [sessionInfo, connectedSession]);

  const showForNow = useCallback<DemoApp['showForNow']>((noggin, opts = {}) => {
    const uri = noggin.location ?? '';
    shownForNowRef.current = { uri, opts, back: shownForNowRef.current?.back ?? stackStore.snapshot() };
    openHandleForUri(uri, { opened: noggin });
    stackStore.replaceAll({ panes: [{ uri, expanded: true, weight: 1 }], focusedUri: uri });
    return () => {
      const forNow = shownForNowRef.current;
      if (forNow?.uri !== uri) return;
      shownForNowRef.current = null;
      stackStore.replaceAll(forNow.back);
    };
  }, [openHandleForUri, stackStore]);

  const demoApp = useMemo<DemoApp | null>(() => settings && {
    noggin: () => liveMapRef.current.get(stackStore.focusedUri ?? '')?.noggin ?? null,
    openNoggin: async (location, openOpts) => {
      const client = clientRef.current;
      if (!client) throw new Error(LOST_CONNECTION);
      // Who's using it doesn't matter in a demo, so it doesn't look.
      return openRemoteNoggin({ client, location, openOpts, by: LEGACY_PERSON_ID });
    },
    showForNow,
    settings,
  }, [settings, showForNow, stackStore]);

  const handleNotificationAction = useCallback(
    async ({ notification, action, replyText, answer, allowRecentlyDismissed }: NogginNotificationActionRequest, opts: WorkOptions) => {
      const answering = replyText !== undefined || answer ? notification.summary : undefined;
      const result = await request('notification.act', {
        id: notification.id, seq: notification.seq, action, replyText, answer, answering, allowRecentlyDismissed,
      }, opts).catch((err) => {
        // TEMPORARY (vscode#351856): see copilot/refused-replies.mjs.
        if (err.code === 'reply-refused') {
          setNotifications((prev) => prev.map((n) => (n.id === notification.id ? { ...n, replyRefused: true } : n)));
        }
        throw err;
      });
      if (result.notification) {
        const updated = result.notification;
        setNotifications((prev) => {
          const filtered = prev.filter((n) => n.id !== notification.id && n.id !== updated.id);
          return [...filtered, updated].sort((a, b) => (a.seq - b.seq) || a.id.localeCompare(b.id));
        });
      } else if (result.dismissed !== false) {
        setNotifications((prev) => prev.filter((n) => n.id !== notification.id));
      }
      if (result.warning) setWarning(result.warning);
      return result.warning ? { warning: result.warning } : undefined;
    },
    [request, setWarning],
  );

  const archiveSession = useCallback(
    (collaboratorId: string, { location }: Noggin, opts: WorkOptions) => request('chat.archive', { collaboratorId, nogginUri: location }, opts),
    [request],
  );
  const openSession = useCallback(
    (collaboratorId: string, { location }: Noggin, opts: WorkOptions) => request('chat.open', { collaboratorId, nogginUri: location }, opts),
    [request],
  );
  const renameChat = useCallback(
    (collaboratorId: string, name: string, { location }: Noggin, opts: WorkOptions) => (
      request('chat.rename', { collaboratorId, name, nogginUri: location }, opts)
    ),
    [request],
  );
  const openChatAttachment = useCallback(
    ({ target }: Attachment, opts: WorkOptions) => request('attachment.open', { target }, opts),
    [request],
  );
  // TEMPORARY (vscode#351856): see copilot/refused-replies.mjs.
  const openChatOf = useCallback(
    ({ collaboratorId, nogginUri }: NogginNotification, opts: WorkOptions) => request('chat.open', { collaboratorId, nogginUri }, opts),
    [request],
  );

  const findPeople = useCallback<FindPeople>(async (noggin, source, opts) => {
    const client = clientRef.current;
    if (!client) throw new Error(LOST_CONNECTION);
    return (await client.request<IdentityFindResponse>('identity.find', { noggin, source }, opts)).people;
  }, []);

  const forNow = shownForNowRef.current;
  const { around: Around = Fragment, onRunSkill, onStartNewSession } = forNow?.opts ?? {};
  let nogginSkillRunner: typeof runSkill | undefined;
  if (!forNow) nogginSkillRunner = canRunSkills ? runSkill : undefined;
  else if (onRunSkill) nogginSkillRunner = (_uri, { name }, _mode, item) => onRunSkill(name, item?.key);
  let sessionStarter: typeof startNewSession | undefined;
  if (!forNow) sessionStarter = canStartNewSession ? startNewSession : undefined;
  else if (onStartNewSession) sessionStarter = (_uri, { key }) => onStartNewSession(key);

  return (
    <MayFinishProvider who={HOST}>
    <CollaboratorPresenceProvider
      presence={livePresence}
      connectedSession={connectedSession}
      sessions={liveSessionsById}
      onArchiveSession={canRunInNestedSession ? archiveSession : undefined}
      onOpenSession={canRunInNestedSession ? openSession : undefined}
      onRenameChat={canRenameChats ? renameChat : undefined}
      onOpenAttachment={openChatAttachment}
    >
    <NogginNotificationsProvider
      notifications={notifications}
      onAction={handleNotificationAction}
      canReply={canRunSkills}
      canArchiveSession={canRunInNestedSession}
      onOpenChat={openChatOf} // vscode#351856
    >
    <NogginIdentityProvider find={forNow ? null : findPeople}>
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
          {reloading ? 'Reloading extensions…' : LOST_CONNECTION}
        </NogginBanner>
      )}
      {stale && !staleDismissed && !disconnected && (
        <NogginBanner
          tone="warning"
          onDismiss={reloading ? undefined : () => setStaleDismissed(true)}
          action={canReload ? (
            <WorkButton spot={RELOAD_SPOT} className="noggin-banner-action" onClick={triggerReload}>
              Reload
            </WorkButton>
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
            onExport={canExport && openNogginUri ? () => setExportUri(openNogginUri) : undefined}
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
        onRunSkill={nogginSkillRunner}
        onDropOpen={onDropOpen}
        renderPaneBody={(pane) => (
          <Around key={pane.uri}>
            <CanvasPaneTree
              pane={pane}
              startOnThisChat={startOnThisChat && !forNow}
              request={request}
              onRunSkill={nogginSkillRunner && ((skill, target, mode) => nogginSkillRunner(pane.uri, skill, mode, target))}
              onStartNewSession={sessionStarter && ((target) => sessionStarter(pane.uri, target))}
            />
          </Around>
        )}
        emptyState={(
          <NogginEmptyLauncher
            workspacePath={workspacePath}
            workspaceNoggins={workspaceNoggins}
            recents={recentEntries}
            onOpenLocation={resolveAndOpenLocation}
            onBrowseOsFile={onBrowseOsFile}
          />
        )}
      />

      {exportNoggin && (
        <NogginExportDialog
          noggin={exportNoggin}
          onClose={() => setExportUri(null)}
          onSave={(text, opts) => request('markdown.save', { text, sourceUri: exportNoggin.sourceUri }, opts)}
        />
      )}
      <NogginOpenDialog
        open={openDialogOpen}
        onOpenChange={setOpenDialogOpen}
        initialUrlOpen={openDialogUrlOpen}
        workspacePath={workspacePath}
        workspaceNoggins={workspaceNoggins}
        openUris={stackStore.panes.map((p) => p.uri)}
        recents={recents}
        metadataByUri={metadataByUri}
        onOpenLocation={resolveAndOpenLocation}
        onBrowseOsFile={onBrowseOsFile}
      />

      <NogginNewDialog
        open={newDialogOpen}
        onOpenChange={setNewDialogOpen}
        workspacePath={workspacePath}
        workspaceNoggins={workspaceNoggins}
        onOpenLocation={resolveAndOpenLocation}
        onCreateInWorkspace={workspacePath ? onCreateInWorkspace : undefined}
        onCreateChooseFolder={onCreateChooseFolder}
      />

      {showAgentTodos && <AgentTodosPanel snapshot={agentTodos} />}
      {showDemos && demoApp && <DemoBar demos={DEMOS} app={demoApp} />}
    </div>
    </NogginSkillsProvider>
    </NogginIdentityProvider>
    </NogginNotificationsProvider>
    </CollaboratorPresenceProvider>
    </MayFinishProvider>
  );
}

// Per-pane tree + details dialog + drag-to-chat + attachment wiring.
function CanvasPaneTree({
  pane,
  startOnThisChat,
  request,
  onRunSkill,
  onStartNewSession,
}: {
  pane: NogginPaneData;
  startOnThisChat: boolean;
  request: PanelClient['request'];
  onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  onStartNewSession?: (target: NogginSkillItemTarget) => void;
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
    const key = keyFromRowId(id);
    const live = noggin.findByKey(key);
    if (live && 'title' in live && !live.title.trim()) {
      void actions.delete(live.key, noggin.childrenOf(live.key).length > 0);
    }
  }, [renamingId, renamingIsNew, noggin, actions]);

  const onAddFirstItem = useCallback(async (title: string) => {
    const added = await actions?.quickAdd({ title });
    if (added?.newKey) setSelectedId(added.newKey);
  }, [actions]);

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

  const normalizeAttachmentTarget = useCallback(
    (target: string, opts: WorkOptions) => request('attachment.normalize', { target, noggin: uri }, opts),
    [request, uri],
  );

  const onOpenAttachment = useCallback(
    (att: Attachment, opts: WorkOptions) => request('attachment.open', { target: att.target, noggin: uri }, opts),
    [request, uri],
  );

  return (
    <div className="noggin-zones">
      <section className="noggin-section noggin-zone-major noggin-tree-section" aria-label="Noggin tree">
        {!noggin || !actions ? (
          <div className="noggin-empty" role="status">{loading ? <p>Opening noggin…</p> : null}</div>
        ) : (
          <NogginTree
            nodes={nodes}
            emptyState={<EmptyTree onAdd={onAddFirstItem} spot={quickAddSpot(noggin)} readOnly={noggin.readOnly === true} />}
            fileId={uri}
            initialScope={startOnThisChat ? 'connected' : 'everything'}
            selectedId={selectedId}
            renamingId={renamingId}
            actions={actions}
            onSelect={onSelect}
            onOpenDetails={onOpenDetails}
            onRequestRename={onRequestRename}
            onRenameEnd={onRenameEnd}
            onRowDragStart={fsPath ? onRowDragStart : undefined}
            normalizeAttachmentTarget={normalizeAttachmentTarget}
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

function EmptyTree({ onAdd, spot, readOnly }: { onAdd: (title: string) => void; spot: string; readOnly?: boolean }): ReactElement {
  const [value, setValue] = useState('');
  const submit = () => {
    const title = value.trim();
    if (!title) return;
    onAdd(title);
    setValue('');
  };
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
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <input
          type="text"
          aria-label="First item title"
          autoFocus
          placeholder="What's on your mind?"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <WorkButton spot={spot} disabled={!value.trim()} onClick={submit}>Add</WorkButton>
      </form>
    </div>
  );
}
