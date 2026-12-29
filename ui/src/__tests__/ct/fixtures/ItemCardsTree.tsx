import { useEffect, useMemo, useState } from 'react';
import type { Noggin } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { createNogginActions } from '../../../actions';
import { NogginNotificationsProvider } from '../../../NogginNotificationsProvider';
import { NogginSettingsProvider } from '../../../settings';
import { NogginTree } from '../../../NogginTree';
import { projectTree } from '../../../treeOps';

const LONG_NOTE = [
  'Where the stream left off',
  '- branch **main**, in `src/a.ts`',
  '- see [the plan](https://example.com/plan)',
  '',
  '## Results',
  '',
  '| Case | Result |',
  '| --- | --- |',
  '| Narrow | Pass |',
  '',
  '```ts',
  `const line = '${'a very wide line of code '.repeat(8)}';`,
  '```',
  '',
  ...Array.from({ length: 30 }, (_, i) => `${i + 1}. Step ${i + 1} of what happened`),
].join('\n');

/** Two streams, a dimmed parent, and nested items, each with a card. */
export function ItemCardsTree({ view, width = 640, show = 'path', wrap = false }: {
  view: 'orient' | 'natural' | 'flow' | 'timeline';
  width?: number;
  show?: 'path' | 'position' | 'key' | 'none';
  wrap?: boolean;
}) {
  const [noggin, setNoggin] = useState<Noggin | null>(null);
  const store = useMemo(() => createBrowserSettingsStore({ storage: window.sessionStorage }), []);
  useEffect(() => {
    let doc: Noggin | undefined;
    void (async () => {
      doc = await openMemoryNoggin();
      const add = async (title: string, status: 'pending' | 'in_progress', parent?: string) => (
        await doc!.add({ by: 'user', title, status, ...(parent ? { placement: { kind: 'into', anchor: parent } as const } : {}) })
      ).targetKey!;
      const root = await add('Root stream', 'in_progress');
      const child = await add('Active child', 'in_progress', root);
      const pending = await add('Pending parent', 'pending', root);
      const parent = await add('Dimmed parent', 'pending', child);
      const step = await add('Deep step', 'in_progress', parent);
      const other = await add('Other stream', 'in_progress');
      await add('Later step', 'pending', other);
      await doc.note({ by: 'user', key: root, text: 'Where the parent left off, in a note that is much too long to fit on one line at any of the widths this is shown at, so it gets cut off' });
      await doc.note({ by: 'user', key: child, text: 'Where the child left off' });
      await doc.note({ by: 'user', key: pending, text: 'A note on an item nobody has started' });
      await doc.note({ by: 'user', key: other, text: LONG_NOTE });
      await doc.note({ by: 'user', key: step, text: 'Where the step left off' });
      await store.set('tree.view', view, doc.location);
      await store.set('item.titlePrefix', show, doc.location);
      await store.set('tree.wordWrap', wrap);
      setNoggin(doc);
    })();
    return () => { void doc?.dispose(); };
  }, [store, view, show, wrap]);

  if (!noggin) return null;
  const now = new Date().toISOString();
  return (
    <NogginSettingsProvider store={store}>
      <NogginNotificationsProvider onAction={async () => {}} notifications={noggin.items.map(({ key, ...entry }, seq) => ({
        id: `notification-${seq}`,
        seq,
        itemKey: key,
        nogginUri: noggin.location,
        collaboratorId: 'agent:copilot/test',
        summary: `About ${'title' in entry ? entry.title : ''}`,
        allowReply: false,
        createdAt: now,
        updatedAt: now,
      }))}>
        <NogginTree
          nodes={projectTree(noggin)}
          fileId={noggin.location}
          actions={createNogginActions(noggin)}
          listWidth={width}
          listHeight={700}
          onSelect={() => {}}
        />
      </NogginNotificationsProvider>
    </NogginSettingsProvider>
  );
}
