// The canvas page: @noggin/ui's tree and details dialog over a RemoteNoggin.
// The page shows exactly one noggin — the one the canvas was opened for,
// read from the server's `config` endpoint — and drives it over noggin-rpc
// (see http-transport.ts). Edits made here, by agent tools, or by any other
// noggin client on the same file all arrive through the same change stream.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';

import {
  NogginBanner,
  NogginDetailsDialog,
  NogginSettings,
  NogginSettingsProvider,
  NogginTree,
  PerNogginSettings,
  createNogginActions,
  detailsItemAt,
  findById,
  Icon,
  keyFromRowId,
  projectTree,
  uiErrorMessage,
  useAgentActivity,
  useNogginTheme,
  type NogginNode,
  type SettingsStore,
} from '@noggin/ui';
import { RpcClient, createRemoteSettings, openRemoteNoggin } from '@noggin/rpc';
import type { Attachment, Noggin, NogginError } from '@noggin/engine';

import { AgentTodosPanel } from './AgentTodos';
import { buildDraggedSymbol } from './dragSymbol';
import { createHttpTransport } from './http-transport';
import { Pane } from './Pane';

function errorText(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) return uiErrorMessage(err as NogginError);
  return err instanceof Error ? err.message : String(err);
}

// Convert a file:// noggin location URL to an OS filesystem path for
// VS Code's application/vnd.code.symbols drag-to-chat payload.
function fileUrlToFsPath(loc: string | null): string | null {
  if (!loc || !/^file:\/\//i.test(loc)) return null;
  try {
    const pathname = decodeURIComponent(new URL(loc).pathname);
    if (/^\/[A-Za-z]:\//.test(pathname)) return pathname.slice(1).replace(/\//g, '\\');
    return pathname;
  } catch {
    return null;
  }
}

interface BannerNotice {
  message: string;
  tone: 'error' | 'warning';
}

interface CanvasNoggin {
  noggin: Noggin | null;
  location: string | null;
  /** Bumped on every change event so projections recompute. */
  tick: number;
  notice: BannerNotice | null;
  setError: (message: string | null) => void;
  setWarning: (message: string | null) => void;
  dismissNotice: () => void;
  disconnected: boolean;
  stale: boolean;
  canReload: boolean;
  reloading: boolean;
  triggerReload: () => void;
  settings: SettingsStore | null;
}

function useCanvasNoggin(): CanvasNoggin {
  const [noggin, setNoggin] = useState<Noggin | null>(null);
  const [location, setLocation] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [notice, setNotice] = useState<BannerNotice | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [stale, setStale] = useState(false);
  const [canReload, setCanReload] = useState(false);
  const [reloading, setReloading] = useState(false);
  const disconnectedRef = useRef(false);
  const [settings, setSettings] = useState<SettingsStore | null>(null);

  const setError = useCallback((message: string | null) => {
    setNotice(message ? { message, tone: 'error' } : null);
  }, []);
  const setWarning = useCallback((message: string | null) => {
    setNotice(message ? { message, tone: 'warning' } : null);
  }, []);
  const dismissNotice = useCallback(() => setNotice(null), []);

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

  useEffect(() => {
    let cancelled = false;
    let opened: Noggin | null = null;
    const subs: { dispose(): void }[] = [];
    const transport = createHttpTransport({
      onStale: () => { if (!cancelled) setStale(true); },
      onReloadError: (message) => {
        if (cancelled) return;
        setReloading(false);
        setError(`Couldn't reload extensions: ${message}`);
      },
    });
    const client = new RpcClient(transport);
    // Created before the noggin is opened so the saved settings arrive
    // before the tree first renders.
    const remoteSettings = createRemoteSettings(client);
    subs.push(remoteSettings);
    setSettings(remoteSettings);
    subs.push(transport.onDisconnect(() => {
      if (cancelled) return;
      disconnectedRef.current = true;
      setDisconnected(true);
    }));

    (async () => {
      try {
        const res = await fetch('config', { cache: 'no-store' });
        if (!res.ok) throw new Error(`Couldn't load the canvas configuration (HTTP ${res.status}).`);
        const config = (await res.json()) as { location: string; stale?: boolean; canReload?: boolean };
        if (config.stale && !cancelled) setStale(true);
        if (config.canReload && !cancelled) setCanReload(true);
        const n = await openRemoteNoggin({ client, location: config.location, by: 'user' });
        if (cancelled) { await n.dispose(); return; }
        opened = n;
        subs.push(n.onDidChange(() => setTick((t) => t + 1)));
        subs.push(n.onDidError((err) => setError(errorText(err))));
        setLocation(config.location);
        setNoggin(n);
      } catch (err) {
        if (!cancelled) setError(errorText(err));
      }
    })();

    return () => {
      cancelled = true;
      for (const sub of subs) sub.dispose();
      if (opened) void opened.dispose();
      transport.close();
    };
  }, [setError]);

  return { noggin, location, tick, notice, setError, setWarning, dismissNotice, disconnected, stale, canReload, reloading, triggerReload, settings };
}

export function App(): ReactElement {
  const { noggin, location, tick, notice, setError, setWarning, dismissNotice, disconnected, stale, canReload, reloading, triggerReload, settings } = useCanvasNoggin();
  const [staleDismissed, setStaleDismissed] = useState(false);
  const activity = useAgentActivity(noggin);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const nodes = useMemo(() => (noggin ? projectTree(noggin) : []), [noggin, tick]);

  // Selection is a canonical row id (`NogginNode.id`), built from keys:
  // equals `key` for home rows, or `<linkRowId>><key>` under a link.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const onSelect = useCallback((id: string | null) => {
    setSelectedId(id);
  }, []);
  const onOpenDetails = useCallback((id: string) => {
    setSelectedId(id);
    setDetailsId(id);
  }, []);

  // If the item currently shown in the details modal is deleted, clear its id
  // so the dialog stays closed cleanly.
  useEffect(() => {
    if (detailsId && !findById(nodes, detailsId)) setDetailsId(null);
  }, [detailsId, nodes]);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingIsNew, setRenamingIsNew] = useState(false);
  const [pendingRenameKey, setPendingRenameKey] = useState<string | null>(null);
  const [nogginOpen, setNogginOpen] = useState(true);

  // The empty-state form adds through the noggin directly, not the tree,
  // so it hands the new row to the tree once the change has landed.
  useEffect(() => {
    if (!pendingRenameKey) return;
    if (!findById(nodes, pendingRenameKey)) return;
    setSelectedId(pendingRenameKey);
    setRenamingId(pendingRenameKey);
    setRenamingIsNew(true);
    setPendingRenameKey(null);
  }, [pendingRenameKey, nodes]);

  const runVerb = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    try { return await fn(); }
    catch (err) { setError(errorText(err)); return null; }
  }, [setError]);

  const actions = useMemo(() => {
    if (!noggin) return null;
    return createNogginActions(noggin, {
      middleware: async (fn) => {
        try { return await fn(); }
        catch (err) { setError(errorText(err)); throw err; }
      },
    });
  }, [noggin, setError]);

  const onRequestRename = useCallback((id: string, opts?: { isNew?: boolean }) => {
    setRenamingId(id);
    setRenamingIsNew(opts?.isNew === true);
  }, []);

  // A brand-new row abandoned without a title is deleted rather than left
  // behind as an empty item.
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

  const fsPath = useMemo(() => fileUrlToFsPath(location), [location]);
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
        body: JSON.stringify({ target: rawTarget }),
      });
      if (!res.ok) return rawTarget.trim();
      const data = (await res.json()) as { target?: string };
      return data.target ?? rawTarget.trim();
    } catch {
      return rawTarget.trim();
    }
  }, []);

  const onOpenAttachment = useCallback((att: Attachment) => {
    void (async () => {
      try {
        const res = await fetch('attachments/open', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ target: att.target }),
        });
        const data = (await res.json().catch(() => ({}))) as { opened?: boolean; error?: string };
        if (!res.ok || !data.opened) {
          setError(data.error || `Could not open attachment: ${att.target}`);
        }
      } catch (err) {
        setError(errorText(err));
      }
    })();
  }, [setError]);

  return (
    <NogginSettingsProvider store={settings}>
      <ThemeFromSetting />
      <div className="noggin-canvas">
        <div className="canvas-top-bar">
          <NogginSettings
            trigger={(
              <button type="button" className="canvas-pane-tool" aria-label="Global settings" title="Global settings" disabled={!settings}>
                <Icon name="settings-gear" />
              </button>
            )}
          />
        </div>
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

        <Pane
          className="noggin-pane"
          label="Noggin"
          heading={noggin?.title || location || 'Noggin'}
          headingTitle={location ?? undefined}
          editableHeading={noggin && !noggin.readOnly ? {
            value: noggin.title ?? '',
            placeholder: location ?? 'Noggin title',
            onCommit: (next) => { void runVerb(() => noggin.setTitle({ title: next })); },
          } : undefined}
          tools={(
            <PerNogginSettings
              noggin={noggin}
              location={location}
              trigger={(
                <button
                  type="button"
                  className="canvas-pane-tool"
                  aria-label="Noggin settings"
                  title="Noggin settings"
                  disabled={!noggin || !settings}
                >
                  <Icon name="settings-gear" />
                </button>
              )}
            />
          )}
          open={nogginOpen}
          onOpenChange={setNogginOpen}
        >
          <div className="noggin-zones">
            <section className="noggin-section noggin-zone-major noggin-tree-section" aria-label="Noggin tree">
              {!noggin || !actions ? (
                <div className="noggin-empty" role="status">{notice ? null : <p>Opening noggin…</p>}</div>
              ) : (
                <NogginTree
                  nodes={nodes}
                  emptyState={<EmptyTree onAdd={onAddFirstItem} />}
                  fileId={location}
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
                  onAttachmentDropError={setWarning}
                  activity={activity}
                />
              )}
            </section>
          </div>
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
        </Pane>

        <AgentTodosPanel />
      </div>
    </NogginSettingsProvider>
  );
}

// Applies the `theme` setting to the whole page.
function ThemeFromSetting(): null {
  useNogginTheme();
  return null;
}

function EmptyTree({ onAdd }: { onAdd: (title: string) => void }): ReactElement {
  const [value, setValue] = useState('');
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
