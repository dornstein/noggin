import { useEffect, useState } from 'react';
import type { Noggin } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createNogginActions } from '../../../actions';
import { NogginNotificationsProvider } from '../../../NogginNotificationsProvider';
import { NogginTree } from '../../../NogginTree';
import { projectTree } from '../../../treeOps';

export function TreeWithNotifications({ canReply = false }: { canReply?: boolean }) {
  const [noggin, setNoggin] = useState<Noggin | null>(null);
  useEffect(() => {
    const ready = (async () => {
      const doc = await openMemoryNoggin();
      const parentKey = (await doc.add({ by: 'user', title: 'Parent item' })).targetKey!;
      const placement = { kind: 'into', anchor: parentKey } as const;
      await doc.add({ by: 'user', title: 'First child', placement });
      await doc.add({ by: 'user', title: 'Last child', placement });
      return doc;
    })();
    let active = true;
    void ready.then((doc) => { if (active) setNoggin(doc); });
    return () => {
      active = false;
      void ready.then((doc) => doc.dispose());
    };
  }, []);

  if (!noggin) return null;
  const now = new Date().toISOString();
  return (
    <NogginNotificationsProvider canReply={canReply} onAction={async () => {}} notifications={noggin.items.map(({ key }, seq) => ({
      id: `notification-${seq}`,
      seq,
      itemKey: key,
      nogginUri: noggin.location,
      collaboratorId: 'agent:copilot/test',
      summary: 'Inline note',
      allowReply: canReply,
      ...(canReply ? { choices: [{ id: 'c-1', label: 'Go ahead', action: 'reply' as const }] } : {}),
      createdAt: now,
      updatedAt: now,
    }))}>
      <NogginTree
        nodes={projectTree(noggin)}
        fileId={noggin.location}
        actions={createNogginActions(noggin)}
        listWidth={480}
        listHeight={320}
        onSelect={() => {}}
      />
    </NogginNotificationsProvider>
  );
}
