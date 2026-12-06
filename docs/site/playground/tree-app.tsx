// React mount for the playground's "Tree" tab. Uses the real
// `@noggin/ui` components against a LocalStorage-backed noggin so the
// playground demonstrates the same widget set the Copilot canvas and
// desktop app ship.

import React, { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  NogginTree,
  NogginDetails,
  NogginList,
  NogginSettingsProvider,
  createNogginActions,
  detailsItemAt,
  findByPath,
  projectTree,
  type NogginDetailsItem,
  type NogginListPrefs,
  type NogginListStore,
  type NogginNode,
  type NogginProviderTypeReader,
  type MRUReader,
} from '@noggin/ui';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import type { Noggin } from '@noggin/engine';

import '@noggin/ui/styles.css';
import '@noggin/ui/themes/auto.css';

// LocalStorageNoggin satisfies the engine's `Noggin` interface via
// `bindNogginVerbs` — same shape the desktop app and Copilot canvas consume.
type PlaygroundNoggin = Noggin;

// Tree-tab gestures are the user's. The hosts get this from their
// noggin-rpc client (`openRemoteNoggin({ by: 'user' })`); the playground
// drives the noggin in process, so it fills in `by` itself.
const USER_VERBS = new Set(['add', 'move', 'done', 'edit', 'note', 'delete', 'link']);
function asUser(noggin: PlaygroundNoggin): PlaygroundNoggin {
  return new Proxy(noggin, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof prop === 'string' && USER_VERBS.has(prop) && typeof value === 'function') {
        return (opts: object) => value.call(target, { by: 'user', ...opts });
      }
      return value;
    },
  });
}

function findNodeByKey(nodes: NogginNode[], key: string): NogginNode | null {
  for (const n of nodes) {
    if (n.key === key) return n;
    const inChild = findNodeByKey(n.children, key);
    if (inChild) return inChild;
  }
  return null;
}

function PlaygroundTreeApp({ noggin }: { noggin: PlaygroundNoggin }) {
  const [tick, setTick] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);

  useEffect(() => {
    const sub = noggin.onDidChange(() => setTick((t) => t + 1));
    return () => sub.dispose();
  }, [noggin]);

  const nodes = useMemo(() => projectTree(noggin), [noggin, tick]);
  const selectedPath = selectedKey ? findNodeByKey(nodes, selectedKey)?.path ?? null : null;

  useEffect(() => {
    if (selectedKey && findNodeByKey(nodes, selectedKey)) return;
    setSelectedKey(nodes.length ? nodes[0].key : null);
  }, [nodes, selectedKey]);

  const detailsItem = useMemo<NogginDetailsItem | null>(
    () => (selectedPath ? detailsItemAt(noggin, nodes, selectedPath) : null),
    [noggin, nodes, selectedPath],
  );

  const actions = useMemo(() => createNogginActions(asUser(noggin), {
    middleware: async (fn) => {
      try { return await fn(); }
      catch (err) {
        // eslint-disable-next-line no-console
        console.error('[playground] action failed', err);
        throw err;
      }
    },
  }), [noggin]);

  // The tree handles default post-action UI orchestration internally
  // (newly-added rows enter rename mode; moved rows pull selection
  // forward). Our `onRequestRename` only needs to flip `renamingPath`
  // — fresh adds still arrive here (with `opts.isNew === true`) but
  // the playground doesn't distinguish that case from a user-driven
  // F2 rename.

  const onSelect = useCallback((path: string) => {
    const node = findByPath(nodes, path);
    if (node) setSelectedKey(node.key);
  }, [nodes]);

  return (
    <div className="pg-tree-app">
      <div className="pg-tree-pane">
        <NogginTree
          nodes={nodes}
          selectedPath={selectedPath}
          renamingPath={renamingPath}
          actions={actions}
          onSelect={onSelect}
          onRequestRename={(p) => setRenamingPath(p)}
          onRenameEnd={() => setRenamingPath(null)}
        />
      </div>
      <div className="pg-details-pane">
        <NogginDetails
          item={detailsItem}
          actions={actions}
        />
      </div>
    </div>
  );
}

let activeRoot: Root | null = null;
// Settings (e.g. the tree's IDs toggle) persist in this browser's localStorage.
let settings: ReturnType<typeof createBrowserSettingsStore> | null = null;

export function mountTreeApp({ root, noggin }: { root: HTMLElement; noggin: PlaygroundNoggin }): { unmount(): void } {
  if (activeRoot) {
    activeRoot.unmount();
    activeRoot = null;
  }
  settings ??= createBrowserSettingsStore();
  const r = createRoot(root);
  activeRoot = r;
  r.render(React.createElement(
    NogginSettingsProvider,
    { store: settings },
    React.createElement(PlaygroundTreeApp, { noggin }),
  ));
  return {
    unmount() {
      r.unmount();
      if (activeRoot === r) activeRoot = null;
    },
  };
}

// ── List rail ─────────────────────────────────────────────────────

/**
 * The playground-state shape `mountListRail` consumes. Kept
 * structurally typed (not imported from playground-state.mjs)
 * because that module is plain JS — TypeScript here just sees the
 * surface it cares about.
 */
interface PlaygroundStateLike {
  store: NogginListStore;
  providers: NogginProviderTypeReader;
  mru?: MRUReader;
  prefs: NogginListPrefs;
  setPrefs(next: NogginListPrefs): void;
  onPrefsChange(cb: (next: NogginListPrefs) => void): { dispose(): void };
  setCurrentUri(uri: string): void;
}

function PlaygroundListRail({ state }: { state: PlaygroundStateLike }) {
  const [, bumpPrefs] = useReducer((x: number) => x + 1, 0);

  // Mirror the host-side prefs into a state-change tick so React
  // re-renders when something other than the component itself
  // (e.g. a future host control) updates them.
  useEffect(() => {
    const sub = state.onPrefsChange(() => bumpPrefs());
    return () => sub.dispose();
  }, [state]);

  return (
    <NogginList
      store={state.store}
      providers={state.providers}
      prefs={state.prefs}
      onPrefsChange={(next) => { state.setPrefs(next); bumpPrefs(); }}
      onActivate={(uri) => state.setCurrentUri(uri)}
      headerTitle="Noggins"
      recent={state.mru}
    />
  );
}

let listRoot: Root | null = null;

export function mountListRail({ root, state }: { root: HTMLElement; state: PlaygroundStateLike }): { unmount(): void } {
  if (listRoot) {
    listRoot.unmount();
    listRoot = null;
  }
  const r = createRoot(root);
  listRoot = r;
  r.render(React.createElement(PlaygroundListRail, { state }));
  return {
    unmount() {
      r.unmount();
      if (listRoot === r) listRoot = null;
    },
  };
}
