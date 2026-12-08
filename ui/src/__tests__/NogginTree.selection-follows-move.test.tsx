// Regression test for a selection-snap bug observed in the desktop
// app:
//
//   1. Select a row in the middle of a sibling list (e.g. task-0
//      sitting at 1.6).
//   2. Press Alt+Down to move it down by one.
//   3. The row moves and selection follows it to 1.7 — correct.
//   4. Moments later, selection snaps BACK to 1.7 \u2014 but now 1.7
//      is the row that was swapped in (task-7), not the row the user
//      moved. The user's row has effectively been "lost".
//
// The fix this test pins: after a move action, the row keyed to the
// moved item must remain selected, regardless of how many extra
// onDidChange events the engine emits or how arborist's internal
// focus reconciliation interacts with the new node positions.

import { useEffect, useState } from 'react';
import { describe, it, expect } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';

import { NogginTree } from '../NogginTree';
import { createNogginActions } from '../actions';
import { projectTree } from '../treeOps';
import type { NogginNode } from '../types';
import { verbs, type Noggin } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { withBy } from './withBy';

/**
 * Mount NogginTree against a real in-memory noggin so `nodes`
 * actually re-projects on every engine onDidChange, and the action
 * surface returns real result envelopes the tree's orchestrator
 * consumes.
 */
function Harness({ noggin, initialSelectedId, onSelectionChange }: {
  noggin: Noggin;
  initialSelectedId: string;
  onSelectionChange: (id: string | null) => void;
}) {
  const [nodes, setNodes] = useState<NogginNode[]>(() => projectTree(noggin));
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);

  useEffect(() => {
    const sub = noggin.onDidChange(() => {
      setNodes(projectTree(noggin));
    });
    return () => sub.dispose();
  }, [noggin]);

  useEffect(() => { onSelectionChange(selectedId); }, [selectedId, onSelectionChange]);

  const actions = createNogginActions(withBy(noggin));

  return (
    <div style={{ width: 480, height: 320 }}>
      <NogginTree
        nodes={nodes}
        fileId="regression"
        selectedId={selectedId}
        renamingId={null}
        listWidth={480}
        listHeight={320}
        actions={actions}
        onSelect={setSelectedId}
      />
    </div>
  );
}

function getTreeRoot(): HTMLElement {
  const el = document.querySelector<HTMLElement>('[role="tree"]');
  if (!el) throw new Error('tree root not mounted');
  return el;
}

describe('<NogginTree> — selection follows a moved row, does not snap back', () => {
  it('Alt+Down on task-0 leaves selection anchored on task-0’s key after moving', async () => {
    const noggin = await openMemoryNoggin();
    const parentKey = (await verbs.add(noggin, { by: 'test', title: 'parent' })).targetKey!;
    for (let i = 0; i < 8; i++) {
      await verbs.add(noggin, {
        by: 'test',
        title: `task-${i}`,
        placement: { kind: 'into', anchor: parentKey },
      });
    }
    const startNode = projectTree(noggin)[0]!.children.find((c) => c.title === 'task-0');
    if (!startNode) throw new Error('fixture: no task-0 row');
    const startKey = startNode.key;

    const selections: (string | null)[] = [];
    render(
      <Harness
        noggin={noggin}
        initialSelectedId={startNode.id}
        onSelectionChange={(id) => selections.push(id)}
      />,
    );

    act(() => { getTreeRoot().focus(); });

    await act(async () => {
      fireEvent.keyDown(getTreeRoot(), { key: 'ArrowDown', code: 'ArrowDown', altKey: true });
      await new Promise((r) => setTimeout(r, 50));
    });

    const movedNode = projectTree(noggin)[0]!.children.find((c) => c.key === startKey);
    if (!movedNode) throw new Error('post-move: task-0 vanished from tree');
    expect(movedNode.path).toBe('1.2');
    expect(selections[selections.length - 1]).toBe(startNode.id);

    const finalNode = projectTree(noggin)[0]!.children.find(
      (c) => c.id === selections[selections.length - 1],
    );
    expect(finalNode?.key).toBe(startKey);
    expect(finalNode?.title).toBe('task-0');

    await noggin.dispose();
  });
});
