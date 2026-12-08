// Fixture mirroring the canvas search scenario: a narrow host (~380px),
// a parent with a long-titled child carrying a collaborator attention chip,
// and onOpenDetails enabled (which renders the trailing open-details button
// on selected rows).

import { useEffect, useState } from 'react';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import type { Noggin } from '@noggin/engine';
import { NogginTree } from '../../../NogginTree';
import { createNogginActions } from '../../../actions';
import { projectTree } from '../../../treeOps';
import type { ItemActivity } from '../../../activity';
import type { NogginNode } from '../../../types';

interface ReadyState {
  noggin: Noggin;
  nodes: NogginNode[];
  childKey: string;
  activity: ItemActivity;
}

export function SearchOverflowTree() {
  const [state, setState] = useState<ReadyState | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let opened: Noggin | null = null;
    (async () => {
      const noggin = await openMemoryNoggin();
      opened = noggin;
      const parentKey = (await noggin.add({
        by: 'user',
        title: 'Markdown-backed noggins (Plan as Noggin)',
      })).targetKey!;
      const childKey = (await noggin.add({
        by: 'agent:copilot/test-session',
        byName: 'Markdown view mockups',
        title: 'Pre-flight pressure test: nogginize real Indra plan (shipping-workflow-optimization.md)',
        placement: { kind: 'into', anchor: parentKey },
      })).targetKey!;
      await noggin.done({ by: 'agent:copilot/test-session', byName: 'Markdown view mockups', key: childKey });
      // Add extra items so the unfiltered tree is taller than the host (forcing a vertical scrollbar initially).
      for (let i = 0; i < 12; i++) {
        await noggin.add({ by: 'user', title: `Other item ${i + 1}` });
      }
      if (cancelled) { await noggin.dispose(); return; }
      const activity: ItemActivity = new Map([
        ['agent:copilot/test-session', {
          by: 'agent:copilot/test-session',
          name: 'Markdown view mockups',
          color: 1,
          icon: 'copilot',
          phase: 'active',
          targetKey: childKey,
          kind: 'write',
          at: new Date().toISOString(),
        }],
      ]);
      setSelected(childKey);
      setState({ noggin, nodes: projectTree(noggin), childKey, activity });
    })();
    return () => {
      cancelled = true;
      void opened?.dispose();
    };
  }, []);

  if (!state) return null;

  return (
    <div
      data-testid="tree-host"
      style={{ display: 'flex', flexDirection: 'column', width: 380, height: 300 }}
    >
      <NogginTree
        nodes={state.nodes}
        fileId="ct-search-overflow"
        selectedId={selected}
        renamingId={null}
        actions={createNogginActions(state.noggin)}
        activity={state.activity}
        onSelect={(id) => setSelected(id)}
        onOpenDetails={() => {}}
      />
    </div>
  );
}
