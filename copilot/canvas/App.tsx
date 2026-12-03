// The canvas page: @noggin/ui's tree and details panes over a RemoteNoggin.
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
  NogginDetails,
  NogginTree,
  Splitter,
  createNogginActions,
  nodeIdAtPath,
  projectTree,
  uiErrorMessage,
  type NogginDetailsItem,
  type NogginNode,
} from '@noggin/ui';
import { RpcClient, openRemoteNoggin } from '@noggin/rpc';
import type { Noggin, NogginError } from '@noggin/engine';

import { createHttpTransport } from './http-transport';

const MIN_PANE_HEIGHT = 60;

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
}

function useCanvasNoggin(): CanvasNoggin {
  const [noggin, setNoggin] = useState<Noggin | null>(null);
  const [location, setLocation] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let opened: Noggin | null = null;
    const subs: { dispose(): void }[] = [];
    const transport = createHttpTransport();
    const client = new RpcClient(transport);
    subs.push(transport.onDisconnect(() => { if (!cancelled) setDisconnected(true); }));

    (async () => {
      try {
        const res = await fetch('config', { cache: 'no-store' });
        if (!res.ok) throw new Error(`Couldn't load the canvas configuration (HTTP ${res.status}).`);
        const config = (await res.json()) as { location: string };
        const n = await openRemoteNoggin({ client, location: config.location });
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

  return { noggin, location, tick, error, setError, disconnected };
}

export function App(): ReactElement {
  const { noggin, location, tick, error, setError, disconnected } = useCanvasNoggin();

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const nodes = useMemo(() => (noggin ? projectTree(noggin) : []), [noggin, tick]);
  const activeKey = noggin?.active?.key ?? null;
  const activePath = activeKey ? findPathById(nodes, activeKey) : null;

  // Selection is a row id, not an item key: an item shows in more than
  // one place when a link (to it or to anything above it) shows it too.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedPath = useMemo(
    () => (selectedId ? findPathById(nodes, selectedId) : null),
    [selectedId, nodes],
  );
  // Resolve against the live noggin, not `nodes`: right after a verb the
  // rendered projection can still be a tick behind (e.g. a new link row).
  const onSelect = useCallback((path: string | null) => {
    setSelectedId(path && noggin ? nodeIdAtPath(noggin, path) : null);
  }, [noggin]);

  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renamingIsNew, setRenamingIsNew] = useState(false);
  const [pendingRenameKey, setPendingRenameKey] = useState<string | null>(null);
  const [detailsHeight, setDetailsHeight] = useState(260);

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
    const result = await runVerb(() => noggin.push({ title }));
    if (result?.targetKey) setSelectedId(result.targetKey);
  }, [noggin, runVerb]);

  // Details show the selected item, falling back to the active one. A
  // row shown through a link (the link row or anything under it) shows
  // the item in its own place.
  const detailsItem = useMemo<NogginDetailsItem | null>(() => {
    if (!noggin) return null;
    const selected = selectedPath ?? activePath;
    if (!selected) return null;
    const row = findByPath(nodes, selected);
    if (!row) return null;
    const target = findPathById(nodes, row.linkTo ?? row.key);
    const node = target ? findByPath(nodes, target) : null;
    if (!target || !node) return null;
    const siblings = findParent(nodes, target)?.children ?? nodes;
    const idx = siblings.findIndex((s) => s.path === target);
    const live = noggin.findByKey(node.key);
    return {
      key: node.key,
      path: node.path,
      title: node.title,
      done: node.done,
      notes: live && 'notes' in live ? [...live.notes] : [],
      isActive: node.key === activeKey,
      hasPrevSibling: idx > 0,
      hasNextSibling: idx >= 0 && idx < siblings.length - 1,
    };
  }, [noggin, nodes, selectedPath, activePath, activeKey]);

  return (
    <div className="noggin-canvas">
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

      <section className="noggin-section noggin-tree-section" aria-label="Noggin tree">
        {!noggin || !actions ? (
          <div className="noggin-empty" role="status">{error ? null : <p>Opening noggin…</p>}</div>
        ) : nodes.length === 0 ? (
          <EmptyTree onAdd={onAddFirstItem} />
        ) : (
          <NogginTree
            nodes={nodes}
            fileId={location}
            activeKey={activeKey}
            selectedPath={selectedPath}
            renamingPath={renamingPath}
            actions={actions}
            onSelect={onSelect}
            onRequestRename={onRequestRename}
            onRenameEnd={onRenameEnd}
          />
        )}
      </section>

      <Splitter
        orientation="horizontal"
        onResize={(d) => setDetailsHeight((h) => Math.max(MIN_PANE_HEIGHT, h - d))}
        onReset={() => setDetailsHeight(260)}
      />

      <section
        className="noggin-section noggin-details-section"
        aria-label="Item details"
        style={{ flex: `0 0 ${detailsHeight}px` }}
      >
        {actions && <NogginDetails item={detailsItem} actions={actions} />}
      </section>
    </div>
  );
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

function findByPath(nodes: NogginNode[], path: string): NogginNode | null {
  for (const n of nodes) {
    if (n.path === path) return n;
    const found = findByPath(n.children, path);
    if (found) return found;
  }
  return null;
}

function findParent(nodes: NogginNode[], childPath: string, parent: NogginNode | null = null): NogginNode | null {
  for (const n of nodes) {
    if (n.path === childPath) return parent;
    const found = findParent(n.children, childPath, n);
    if (found !== null) return found;
  }
  return null;
}

function findPathById(nodes: NogginNode[], id: string): string | null {
  for (const n of nodes) {
    if (n.id === id) return n.path;
    const found = findPathById(n.children, id);
    if (found) return found;
  }
  return null;
}
