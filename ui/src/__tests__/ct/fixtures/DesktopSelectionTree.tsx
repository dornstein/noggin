// Fixture that mirrors the desktop renderer's selection-tracking
// pattern over a real in-memory noggin, with probes for every piece
// of state CT tests need to assert: selection (key + path + title),
// renaming path, and a flat dump of the engine's items list.
//
// Tests pick an initial tree shape via the `seedKind` string prop.
// Functions can't survive Playwright CT's Node → browser prop
// serialization, so each shape lives as a named entry in SEEDS
// inside this module; the test selects one by name.

import { useEffect, useMemo, useState, useCallback } from 'react';
import { NogginTree } from '../../../NogginTree';
import { createNogginActions } from '../../../actions';
import { projectTree } from '../../../treeOps';
import type { NogginNode } from '../../../types';
import type { Noggin } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { NogginSettingsProvider } from '../../../settings';
import { withBy } from '../../withBy';

function findNodeByKey(nodes: NogginNode[], key: string): NogginNode | null {
  for (const n of nodes) {
    if (n.key === key) return n;
    const inChild = findNodeByKey(n.children, key);
    if (inChild) return inChild;
  }
  return null;
}

function flatten(nodes: NogginNode[]): NogginNode[] {
  const out: NogginNode[] = [];
  const walk = (list: NogginNode[]) => {
    for (const n of list) { out.push(n); walk(n.children); }
  };
  walk(nodes);
  return out;
}

export type SeedKind =
  /** parent + 8 children task-0..task-7 (default). */
  | 'tasks-8'
  /** parent + 4 children task-0..task-3. */
  | 'tasks-4'
  /** parent + 3 children task-0..task-2. */
  | 'tasks-3'
  /** parent > A > A.1 (a nested row for promote). */
  | 'nested-A-A1'
  /** Just one root item titled 'pizza'. Mirrors the smallest
   *  possible noggin — the case where add+rename has the fewest
   *  surrounding rows to mask bugs. */
  | 'single-root-pizza';

export interface DesktopSelectionTreeProps {
  /** Pick the initial tree shape. Default 'tasks-8'. */
  seedKind?: SeedKind;
  /**
   * Title of the row to start selected. Resolved against the seeded
   * tree at mount time so tests don't have to know exact paths.
   */
  initialSelectedTitle?: string;
}

async function applySeed(kind: SeedKind, n: Noggin): Promise<void> {
  if (kind === 'tasks-8' || kind === 'tasks-4' || kind === 'tasks-3') {
    const count = kind === 'tasks-8' ? 8 : kind === 'tasks-4' ? 4 : 3;
    const parentKey = (await n.add({ title: 'parent' })).targetKey!;
    for (let i = 0; i < count; i++) {
      await n.add({
        title: `task-${i}`,
        placement: { kind: 'into', anchor: parentKey },
      });
    }
    return;
  }
  if (kind === 'nested-A-A1') {
    const parentKey = (await n.add({ title: 'parent' })).targetKey!;
    const aKey = (await n.add({ title: 'A', placement: { kind: 'into', anchor: parentKey } })).targetKey!;
    await n.add({ title: 'A.1', placement: { kind: 'into', anchor: aKey } });
    return;
  }
  if (kind === 'single-root-pizza') {
    await n.add({ title: 'pizza' });
    return;
  }
  throw new Error(`DesktopSelectionTree: unknown seedKind ${kind}`);
}

export function DesktopSelectionTree({
  seedKind = 'tasks-8',
  initialSelectedTitle = 'task-0',
}: DesktopSelectionTreeProps) {
  const [noggin, setNoggin] = useState<Noggin | null>(null);
  const [nodes, setNodes] = useState<NogginNode[]>([]);

  // Seed the noggin once on mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Stands in for the host's RemoteNoggin, which fills in `by`.
      const n = withBy(await openMemoryNoggin());
      await applySeed(seedKind, n);
      if (cancelled) { await n.dispose(); return; }
      setNoggin(n);
      setNodes(projectTree(n));
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-project on every change.
  useEffect(() => {
    if (!noggin) return;
    const sub = noggin.onDidChange(() => {
      setNodes(projectTree(noggin));
    });
    return () => sub.dispose();
  }, [noggin]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selectedPath = useMemo(
    () => (selectedId ? findNodeByKey(nodes, selectedId)?.path ?? null : null),
    [selectedId, nodes],
  );

  // Rename plumbing — mirrors the desktop renderer's behaviour:
  //   - `renamingIsNew` flips on for tree-driven add-then-rename
  //     (`onRequestRename(id, { isNew: true })`), off for
  //     user-driven F2 renames.
  //   - On cancel of a fresh-add rename where the user didn't type
  //     anything, the row is deleted (matches "I hit Enter by accident,
  //     never mind").
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingIsNew, setRenamingIsNew] = useState(false);
  const renamingPath = useMemo(
    () => (renamingId ? findNodeByKey(nodes, renamingId)?.path ?? null : null),
    [renamingId, nodes],
  );
  const onRequestRename = useCallback((id: string, opts?: { isNew?: boolean }) => {
    setRenamingId(id);
    setRenamingIsNew(opts?.isNew === true);
  }, []);
  const onRenameEnd = useCallback(async ({ committed }: { committed: boolean }) => {
    const id = renamingId;
    const wasNew = renamingIsNew;
    setRenamingId(null);
    setRenamingIsNew(false);
    // Only the "abandoned" path triggers the delete-fresh-empty-row
    // policy. A committed rename has already dispatched
    // actions.rename(...) — racing it with a title-empty check (and
    // then deleting) is exactly the bug NogginTree.rename-commits.ct
    // pins.
    if (!committed && wasNew && id && noggin) {
      const live = noggin.findByKey(id);
      if (live && 'title' in live && !live.title.trim()) {
        const hasKids = noggin.childrenOf(live.key).length > 0;
        await noggin.delete({ key: live.key, recursive: hasKids });
      }
    }
  }, [renamingId, renamingIsNew, noggin]);

  // Land the initial selection (by title) once the seed has settled.
  useEffect(() => {
    if (selectedId || nodes.length === 0) return;
    const match = flatten(nodes).find((n) => n.title === initialSelectedTitle);
    if (match) setSelectedId(match.id);
  }, [nodes, selectedId, initialSelectedTitle]);

  const actions = useMemo(
    () => (noggin ? createNogginActions(noggin) : null),
    [noggin],
  );

  if (!noggin || !actions) return <div data-testid="not-ready">loading…</div>;

  const selectedNode = selectedId ? findNodeByKey(nodes, selectedId) : null;

  // Encode the whole engine state in one probe so a test can pin a
  // post-action shape with one toHaveText assertion. Format:
  //   path:title[:done] | path:title …
  const itemsSummary = flatten(nodes)
    .map((n) => `${n.path}:${n.title || '(empty)'}${n.status === 'done' ? ':done' : ''}`)
    .join(' | ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 12, fontFamily: 'monospace', fontSize: 12 }}>
        <span data-testid="selected-path">{selectedPath ?? '(none)'}</span>
        <span data-testid="selected-title">{selectedNode?.title ?? '(none)'}</span>
        <span data-testid="renaming-path">{renamingPath ?? '(none)'}</span>
        <span data-testid="item-count">{flatten(nodes).length}</span>
      </div>
      <div data-testid="items-summary" style={{ fontFamily: 'monospace', fontSize: 11, whiteSpace: 'pre-wrap' }}>
        {itemsSummary}
      </div>
      <div style={{ width: 480, height: 360 }}>
        <NogginTree
          nodes={nodes}
          fileId="memory://desktop-sel"
          selectedId={selectedId}
          renamingId={renamingId}
          listWidth={480}
          listHeight={360}
          actions={actions}
          onSelect={setSelectedId}
          onRequestRename={onRequestRename}
          onRenameEnd={onRenameEnd}
        />
      </div>
    </div>
  );
}

/** The same tree with every action of the selected item showing. */
export function ExpandedActionsTree(props: DesktopSelectionTreeProps) {
  const [store] = useState(() => {
    const settings = createBrowserSettingsStore({ storage: window.localStorage });
    void settings.set('item.cardExpanded', true);
    return settings;
  });
  return (
    <NogginSettingsProvider store={store}>
      <DesktopSelectionTree {...props} />
    </NogginSettingsProvider>
  );
}
