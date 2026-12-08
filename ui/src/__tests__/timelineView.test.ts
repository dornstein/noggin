import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { projectTree } from '../treeOps';
import { buildTimeline, projectHistoryEvents, useTimeline } from '../internal/timelineView';

describe('Timeline (unrolled Pulse over history[])', () => {
  it('projects an unrolled newest-first event feed across items and preserves multiple events per item', async () => {
    let tick = 0;
    const n = await openMemoryNoggin({ now: () => new Date(++tick * 5_000) });
    try {
      const pKey = (await n.add({ by: 'user', title: 'Parent' })).targetKey!;
      const cKey = (await n.add({ by: 'user', title: 'Child', placement: { kind: 'into', anchor: pKey } })).targetKey!;
      await n.edit({ by: 'agent:alice', key: pKey, status: 'in_progress' });
      await n.edit({ by: 'user', key: cKey, title: 'Child renamed' });
      await n.note({ by: 'agent:alice', key: cKey, text: 'First note' });
      await n.note({ by: 'user', key: cKey, text: 'Second note' });

      const events = projectHistoryEvents(n);
      expect(events.map((e) => [e.itemTitle, e.verbLabel, e.kind, e.text, e.agent?.by])).toEqual([
        ['Child renamed', 'Note', 'note', 'Second note', 'user'],
        ['Child renamed', 'Note', 'note', 'First note', 'agent:alice'],
        ['Child renamed', 'Renamed', 'edited', 'Renamed from "Child" to "Child renamed"', 'user'],
        ['Parent', 'Started', 'in_progress', 'Started', 'agent:alice'],
        ['Child renamed', 'Added', 'added', 'Added', 'user'],
        ['Parent', 'Added', 'added', 'Added', 'user'],
      ]);

      // Filtering by collaborator returns all of that collaborator's events even after someone else edited the item.
      const aliceAll = projectHistoryEvents(n, { by: 'agent:alice' });
      expect(aliceAll.map((e) => [e.itemTitle, e.text])).toEqual([
        ['Child renamed', 'First note'],
        ['Parent', 'Started'],
      ]);

      // Filtering by collaborator + item scopes strictly to that item.
      const aliceOnChild = projectHistoryEvents(n, { by: 'agent:alice', itemKey: cKey });
      expect(aliceOnChild.map((e) => e.text)).toEqual(['First note']);
    } finally { await n.dispose(); }
  });

  it('describes rename, state, prerequisite, move, link, delete tombstone, and restore changes', async () => {
    let tick = 0;
    const n = await openMemoryNoggin({ now: () => new Date(++tick * 1_000) });
    try {
      const key = (await n.add({ by: 'user', title: 'A' })).targetKey!;
      const bKey = (await n.add({ by: 'user', title: 'B' })).targetKey!;
      await n.edit({ by: 'user', key, title: 'Renamed' });
      await n.edit({ by: 'user', key, status: 'in_progress' });
      await n.edit({ by: 'user', key, addPrerequisites: [bKey] });
      await n.move({ by: 'user', key: bKey, placement: { kind: 'before', anchor: key } });
      await n.link({ by: 'user', key, placement: { kind: 'into', anchor: bKey } });
      await n.delete({ by: 'user', key });

      const hook = renderHook(() => useTimeline(n, 'f'));
      const rowsWhileDeleted = buildTimeline(projectTree(n), hook.result.current);
      expect(rowsWhileDeleted[0]?.id).toMatch(new RegExp(`^deleted:${key}#`));
      expect(rowsWhileDeleted[0]?.title).toBe('Renamed');
      expect([...hook.result.current.values()][0]).toMatchObject({ kind: 'deleted', text: 'Deleted' });

      await act(async () => { await n.restore({ by: 'user', key }); });
      expect(n.deleted).toHaveLength(0);
      expect([...hook.result.current.values()][0]).toMatchObject({ kind: 'ready', text: 'Restored', itemKey: key });
      const texts = [...hook.result.current.values()].map((c) => c.text);
      expect(texts).toContain('Renamed from "A" to "Renamed"');
      expect(texts).toContain('Started');
      expect(texts).toContain('Added prerequisite "B"');
      expect(texts).toContain('Reordered (#2 → #1)');
      expect(texts).toContain('Linked under "B"');
      hook.unmount();
    } finally { await n.dispose(); }
  });

  it('uses neutral color (null) for unrecognized historical agent IDs not in collaborators', async () => {
    const n = await openMemoryNoggin();
    try {
      await n.transact(() => ({
        ops: [{
          type: 'add',
          parentKey: null,
          position: 'end',
          item: {
            key: 'k-old',
            parentKey: null,
            title: 'Legacy item',
            status: 'done',
            createdAt: '2026-12-01T00:00:00.000Z',
            lastChangedBy: 'agent:copilot/legacy-session',
            lastChangedAt: '2026-12-01T00:00:00.000Z',
            history: [{ timestamp: '2026-12-01T00:00:00.000Z', by: 'agent:copilot/legacy-session', kind: 'status', to: 'done' }],
          },
        }],
      }));
      const events = projectHistoryEvents(n);
      expect(events[0]?.agent).toEqual({
        by: 'agent:copilot/legacy-session',
        color: null,
        icon: 'copilot',
      });
    } finally { await n.dispose(); }
  });
});
