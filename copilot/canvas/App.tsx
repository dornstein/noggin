// The canvas page: @noggin/ui's tree and details dialog over a RemoteNoggin.
// The page shows exactly one noggin — the one the canvas was opened for,
// read from the server's `config` endpoint — and drives it over noggin-rpc
// (see http-transport.ts). Edits made here, by agent tools, or by any other
// noggin client on the same file all arrive through the same change stream.

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';

import {
  NogginCollaborators,
  NogginDetailsDialog,
  NogginSettings,
  NogginSettingsProvider,
  NogginTree,
  PerNogginSettings,
  createNogginActions,
  detailsItemAt,
  Icon,
  nodeIdAtPath,
  projectTree,
  uiErrorMessage,
  useAgentActivity,
  useNogginTheme,
  type NogginNode,
  type SettingsStore,
} from '@noggin/ui';
import { RpcClient, createRemoteSettings, openRemoteNoggin } from '@noggin/rpc';
import type { Noggin, NogginError } from '@noggin/engine';

import { AgentTodosPanel } from './AgentTodos';
import { createHttpTransport } from './http-transport';
import { Pane } from './Pane';

function errorText(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) return uiErrorMessage(err as NogginError);
  return err instanceof Error ? err.message : String(err);
}

interface CanvasNoggin {
  noggin: Noggin | null;
  location: string | null;
  /** Bumped on every change event so projections recompute. */
  tick: number;
  error: string | null;
  setError: (message: string | null) => void;
  disconnected: boolean;
  settings: SettingsStore | null;
}

function useCanvasNoggin(): CanvasNoggin {
  const [noggin, setNoggin] = useState<Noggin | null>(null);
  const [location, setLocation] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [settings, setSettings] = useState<SettingsStore | null>(null);

  useEffect(() => {
    let cancelled = false;
    let opened: Noggin | null = null;
    const subs: { dispose(): void }[] = [];
    const transport = createHttpTransport();
    const client = new RpcClient(transport);
    // Created before the noggin is opened so the saved settings arrive
    // before the tree first renders.
    const remoteSettings = createRemoteSettings(client);
    subs.push(remoteSettings);
    setSettings(remoteSettings);
    subs.push(transport.onDisconnect(() => { if (!cancelled) setDisconnected(true); }));

    (async () => {
      try {
        const res = await fetch('config', { cache: 'no-store' });
        if (!res.ok) throw new Error(`Couldn't load the canvas configuration (HTTP ${res.status}).`);
        const config = (await res.json()) as { location: string };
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
  }, []);

  return { noggin, location, tick, error, setError, disconnected, settings };
}

export function App(): ReactElement {
  const { noggin, location, tick, error, setError, disconnected, settings } = useCanvasNoggin();
  const activity = useAgentActivity(noggin);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const nodes = useMemo(() => (noggin ? projectTree(noggin) : []), [noggin, tick]);

  // Selection is a row id, not an item key: an item shows in more than
  // one place when a link (to it or to anything above it) shows it too.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const selectedPath = useMemo(
    () => (selectedId ? findPathById(nodes, selectedId) : null),
    [selectedId, nodes],
  );
  const detailsPath = useMemo(
    () => (detailsId ? findPathById(nodes, detailsId) : null),
    [detailsId, nodes],
  );
  // Resolve against the live noggin, not `nodes`: right after a verb the
  // rendered projection can still be a tick behind (e.g. a new link row).
  const onSelect = useCallback((path: string | null) => {
    setSelectedId(path && noggin ? nodeIdAtPath(noggin, path) : null);
  }, [noggin]);
  const onOpenDetails = useCallback((path: string) => {
    const id = noggin ? nodeIdAtPath(noggin, path) : null;
    if (!id) return;
    setSelectedId(id);
    setDetailsId(id);
  }, [noggin]);

  // If the item currently shown in the details modal is deleted, clear its id
  // so the dialog stays closed cleanly.
  useEffect(() => {
    if (detailsId && !detailsPath) setDetailsId(null);
  }, [detailsId, detailsPath]);

  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renamingIsNew, setRenamingIsNew] = useState(false);
  const [pendingRenameKey, setPendingRenameKey] = useState<string | null>(null);
  const [nogginOpen, setNogginOpen] = useState(true);

  // The empty-state form adds through the noggin directly, not the tree,
  // so it hands the new row to the tree once the change has landed.
  useEffect(() => {
    if (!pendingRenameKey) return;
    const path = findPathById(nodes, pendingRenameKey);
    if (!path) return;
    setSelectedId(pendingRenameKey);
    setRenamingPath(path);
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

  const onRequestRename = useCallback((path: string, opts?: { isNew?: boolean }) => {
    setRenamingPath(path);
    setRenamingIsNew(opts?.isNew === true);
  }, []);

  // A brand-new row abandoned without a title is deleted rather than left
  // behind as an empty item.
  const onRenameEnd = useCallback(async ({ committed }: { committed: boolean }) => {
    const path = renamingPath;
    const wasNew = renamingIsNew;
    setRenamingPath(null);
    setRenamingIsNew(false);
    if (committed || !wasNew || !path || !noggin) return;
    const live = noggin.tryResolvePath(path);
    if (live && 'title' in live && !live.title.trim()) {
      const hasKids = noggin.childrenOf(live.key).length > 0;
      await runVerb(() => noggin.delete({ path, recursive: hasKids }));
    }
  }, [renamingPath, renamingIsNew, noggin, runVerb]);

  const onAddFirstItem = useCallback(async (title: string) => {
    if (!noggin) return;
    const result = await runVerb(() => noggin.add({ title }));
    if (result?.targetKey) setSelectedId(result.targetKey);
  }, [noggin, runVerb]);

  const detailsItem = useMemo(
    () => (noggin && detailsPath ? detailsItemAt(noggin, nodes, detailsPath) : null),
    [noggin, nodes, detailsPath],
  );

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
          <div className="noggin-banner" role="alert">
            Lost the connection to the noggin.{' '}
            <button type="button" onClick={() => window.location.reload()}>Reload</button>
          </div>
        )}
        {error && (
          <div className="noggin-banner" role="alert" title="Click to dismiss" onClick={() => setError(null)}>
            {error}
          </div>
        )}

        <Pane
          className="noggin-pane"
          label="Noggin"
          heading={location ?? 'Noggin'}
          headingTitle={location ?? undefined}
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
          <NogginCollaborators noggin={noggin} activity={activity} />
          <div className="noggin-zones">
            <section className="noggin-section noggin-zone-major noggin-tree-section" aria-label="Noggin tree">
              {!noggin || !actions ? (
                <div className="noggin-empty" role="status">{error ? null : <p>Opening noggin…</p>}</div>
              ) : nodes.length === 0 ? (
                <EmptyTree onAdd={onAddFirstItem} />
              ) : (
                <NogginTree
                  nodes={nodes}
                  fileId={location}
                  selectedPath={selectedPath}
                  renamingPath={renamingPath}
                  actions={actions}
                  onSelect={onSelect}
                  onOpenDetails={onOpenDetails}
                  onRequestRename={onRequestRename}
                  onRenameEnd={onRenameEnd}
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

function findPathById(nodes: NogginNode[], id: string): string | null {
  for (const n of nodes) {
    if (n.id === id) return n.path;
    const found = findPathById(n.children, id);
    if (found) return found;
  }
  return null;
}
