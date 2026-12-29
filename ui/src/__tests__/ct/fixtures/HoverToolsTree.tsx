import { useEffect, useMemo, useState } from 'react';
import type { Noggin } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { createNogginActions } from '../../../actions';
import { projectItemActivity } from '../../../activity';
import { NogginSettingsProvider } from '../../../settings';
import { NogginTree } from '../../../NogginTree';
import { projectTree } from '../../../treeOps';

const LONG = 'a title that is much too long to fit on one line beside the icons at the right of its row, at any width this is shown at';

/** Streams with long and short titles, each with a chat's icon at the right of its row. */
export function HoverToolsTree({ view, width = 640, wrap = false }: {
  view: 'orient' | 'natural' | 'flow' | 'timeline';
  width?: number;
  wrap?: boolean;
}) {
  const [noggin, setNoggin] = useState<Noggin | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const store = useMemo(() => createBrowserSettingsStore({ storage: window.sessionStorage }), []);
  useEffect(() => {
    let doc: Noggin | undefined;
    void (async () => {
      doc = await openMemoryNoggin();
      const add = async (chat: string, title: string, status: 'pending' | 'in_progress', parent?: string) => (
        await doc!.add({
          by: `agent:copilot/${chat}`,
          byName: `Chat ${chat}`,
          title,
          status,
          ...(parent ? { placement: { kind: 'into', anchor: parent } as const } : {}),
        })
      ).targetKey!;
      const root = await add('a', `Long stream, ${LONG}`, 'in_progress');
      const parent = await add('b', 'Grey parent', 'pending', root);
      const step = await add('c', `Long step, ${LONG}`, 'in_progress', parent);
      await add('d', 'Short step', 'in_progress', parent);
      await doc.note({ by: 'agent:copilot/c', byName: 'Chat c', key: step, text: 'Where the step left off' });
      await store.set('tree.view', view, doc.location);
      await store.set('tree.wordWrap', wrap);
      setNoggin(doc);
    })();
    return () => { void doc?.dispose(); };
  }, [store, view, wrap]);

  if (!noggin) return null;
  return (
    <NogginSettingsProvider store={store}>
      <NogginTree
        nodes={projectTree(noggin)}
        fileId={noggin.location}
        actions={createNogginActions(noggin)}
        activity={projectItemActivity(noggin).activity}
        selectedId={selected}
        listWidth={width}
        listHeight={600}
        onSelect={setSelected}
      />
    </NogginSettingsProvider>
  );
}
