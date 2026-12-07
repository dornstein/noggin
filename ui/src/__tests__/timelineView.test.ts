import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { projectTree } from '../treeOps';
import { buildTimeline, TimelineTracker, useTimeline } from '../internal/timelineView';
import { ActivityTracker, type ItemActivity } from '../activity';

describe('Timeline', () => {
  it('shares captured agent colors with activity and retains them after animation expiry', async () => {
    vi.useFakeTimers();
    const n = await openMemoryNoggin();
    const timeline = new TimelineTracker(n);
    let activity: ItemActivity = new Map();
    const live = new ActivityTracker({ noggin: n, onChange: (value) => { activity = value; } });
    try {
      let recent = timeline.observe([]);
      n.onDidChange((changes) => { recent = timeline.observe(changes); });
      await n.add({ by: 'agent:alice', title: 'A' });
      const bobAdded = await n.add({ by: 'agent:bob', title: 'B' });
      const key = n.resolvePath('1').key;
      const captured = recent.get(key)!.agent!;
      expect(captured).toEqual({ by: 'agent:alice', color: 0, icon: 'robot' });
      live.touch([{ key: bobAdded.targetKey, by: 'agent:bob' }, { key, by: 'agent:alice' }]);
      expect(activity.get(key)?.color).toBe(captured.color);
      expect(activity.get(bobAdded.targetKey)?.color).not.toBe(captured.color);
      vi.advanceTimersByTime(600_000);
      expect(activity.size).toBe(0);
      expect(recent.get(key)?.agent).toEqual(captured);
      live.touch([{ key: 'new', by: 'agent:charlie' }, { key, by: 'agent:alice' }]);
      expect(activity.get(key)?.color).toBe(captured.color);
      await n.note({ by: 'user', key, text: 'User update' });
      expect(recent.get(key)?.agent).toMatchObject({ by: 'user', icon: 'account' });
    } finally {
      live.dispose();
      timeline.dispose();
      await n.dispose();
      vi.useRealTimers();
    }
  });

  it('releases captured colors when the Timeline is disposed', async () => {
    const n = await openMemoryNoggin();
    const first = new TimelineTracker(n);
    try {
      const sub = n.onDidChange((changes) => first.observe(changes));
      await n.add({ by: 'agent:alice', title: 'A' });
      first.dispose();
      sub.dispose();
      const second = new TimelineTracker(n);
      try {
        let recent = second.observe([]);
        n.onDidChange((changes) => { recent = second.observe(changes); });
        for (let i = 0; i < 6; i++) {
          await n.add({ by: `agent:new-${i}`, title: `New ${i}` });
        }
        expect(new Set([...recent.values()].map((change) => change.agent?.color)).size).toBe(6);
      } finally { second.dispose(); }
    } finally { await n.dispose(); }
  });

  it('seeds from persisted stamps and updates the latest preview in arrival order', async () => {
    let tick = 0;
    const n = await openMemoryNoggin({ now: () => new Date(++tick * 5_000) });
    try {
      const pKey = (await n.add({ by: 'user', title: 'Parent' })).targetKey!;
      const cKey = (await n.add({ by: 'user', title: 'Child', placement: { kind: 'into', anchor: pKey } })).targetKey!;
      await n.edit({ by: 'agent:alice', key: pKey, status: 'in_progress' });
      await n.edit({ by: 'user', key: cKey, title: 'Child renamed' });
      const tracker = new TimelineTracker(n);
      let recent = tracker.snapshot();
      const sub = n.onDidChange((changes) => { recent = tracker.observe(changes); });
      // Seeded newest-first from persisted lastChangedAt + lifecycle notes.
      const seededRows = buildTimeline(projectTree(n), recent);
      expect(seededRows.map((row) => row.title)).toEqual(['Child renamed', 'Parent']);
      expect(recent.get(seededRows[0]!.key)?.text).toBe('Updated');
      expect(recent.get(seededRows[0]!.key)?.kind).toBe('edited');
      expect(recent.get(seededRows[1]!.key)?.text).toBe('started');
      expect(recent.get(seededRows[1]!.key)?.kind).toBe('in_progress');
      expect(recent.get(seededRows[1]!.key)?.agent?.by).toBe('agent:alice');

      await n.note({ by: 'agent:test', key: cKey, text: 'First note' });
      await n.note({ by: 'user', key: pKey, text: 'Parent note' });
      await n.note({ by: 'agent:test', key: cKey, text: 'Latest note' });
      await n.link({ by: 'user', key: pKey, placement: { kind: 'after', anchor: pKey } });
      const rows = buildTimeline(projectTree(n), recent);
      expect(rows.map((row) => row.title)).toEqual(['Child renamed', 'Parent']);
      expect(rows.every((row) => row.children.length === 0)).toBe(true);
      expect(recent.get(rows[0]!.key)?.text).toBe('Latest note');
      expect(recent.get(rows[0]!.key)?.kind).toBe('note');
      sub.dispose();
    } finally { await n.dispose(); }
  });

  it('describes rename, state, prerequisite, delete tombstone, and restore changes', async () => {
    const n = await openMemoryNoggin();
    try {
      const key = (await n.add({ by: 'user', title: 'A' })).targetKey!;
      const bKey = (await n.add({ by: 'user', title: 'B' })).targetKey!;
      const tracker = new TimelineTracker(n);
      let recent = tracker.observe([]);
      n.onDidChange((changes) => { recent = tracker.observe(changes); });
      await n.edit({ by: 'user', key, title: 'Renamed' });
      expect(recent.get(key)?.text).toBe('Renamed from "A"');
      await n.edit({ by: 'user', key, status: 'in_progress' });
      expect(recent.get(key)?.text).toBe('started');
      await n.edit({ by: 'user', key, addPrerequisites: [bKey] });
      expect(recent.get(key)?.text).toBe('Prerequisites changed');
      await n.delete({ by: 'user', key });
      expect(recent.get(key)?.kind).toBe('deleted');
      expect(recent.get(key)?.text).toBe('deleted');
      expect(recent.get(key)?.deletedItem?.title).toBe('Renamed');
      const rowsWhileDeleted = buildTimeline(projectTree(n), recent);
      expect(rowsWhileDeleted[0]?.id).toBe(`deleted:${key}`);
      expect(rowsWhileDeleted[0]?.title).toBe('Renamed');

      // Reopening seeds the deleted tombstone too.
      const reopened = new TimelineTracker(n);
      expect(reopened.snapshot().get(key)?.kind).toBe('deleted');
      reopened.dispose();

      // Restoring brings the item back into the live tree and updates Timeline.
      await n.restore({ by: 'user', key });
      expect(n.findByKey(key)).not.toBeNull();
      expect(n.deleted).toHaveLength(0);
      expect(recent.get(key)?.text).toBe('restored');
      expect(recent.get(key)?.deletedItem).toBeUndefined();

      // Atomic paused -> in_progress transition summarizes as a single "started" change.
      await n.edit({ by: 'user', key, status: 'pending', paused: true });
      expect(recent.get(key)?.text).toBe('paused');
      expect(recent.get(key)?.kind).toBe('paused');
      await n.edit({ by: 'user', key, status: 'in_progress', paused: false });
      expect(recent.get(key)?.text).toBe('started');
      expect(recent.get(key)?.kind).toBe('in_progress');
    } finally { await n.dispose(); }
  });

  it('ignores sibling position shifts and timestamp-only confirmation', async () => {
    let tick = 0;
    const n = await openMemoryNoggin({ now: () => new Date(++tick * 1000) });
    try {
      const a = (await n.add({ by: 'user', title: 'A' })).targetKey!;
      const b = (await n.add({ by: 'user', title: 'B' })).targetKey!;
      const tracker = new TimelineTracker(n);
      let recent = tracker.observe([]);
      n.onDidChange((changes) => { recent = tracker.observe(changes); });
      await n.move({ by: 'user', key: b, placement: { kind: 'before', anchor: a } });
      expect([...recent.keys()].at(-1)).toBe(b);
      expect(recent.get(b)?.text).toBe('Moved');
      expect(recent.get(a)?.text).toBe('Added');
      await n.transact(() => ({ ops: [{ type: 'set', key: b, patch: { lastChangedAt: new Date(9000).toISOString() } }] }));
      expect([...recent.keys()].at(-1)).toBe(b);
      expect(recent.get(b)?.text).toBe('Moved');
    } finally { await n.dispose(); }
  });

  it('does not keep rolled-back note text as the latest change', async () => {
    const n = await openMemoryNoggin();
    try {
      await n.add({ by: 'user', title: 'A' });
      const tracker = new TimelineTracker(n);
      let recent = tracker.observe([]);
      n.onDidChange((changes) => { recent = tracker.observe(changes); });
      const key = n.resolvePath('1').key;
      const before = n.resolvePath('1');
      await n.note({ by: 'user', key, text: 'Rejected note' });
      await n.transact(() => ({
        ops: [
          { type: 'remove', keys: [key] },
          { type: 'add', item: before, parentKey: null, position: 'end' },
        ],
      }));
      expect(recent.get(key)?.text).toBe('Notes changed');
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
            notes: [{ timestamp: '2026-12-01T00:00:00.000Z', text: 'closed' }],
          },
        }],
      }));
      const tracker = new TimelineTracker(n);
      try {
        const entry = tracker.snapshot().get('k-old');
        expect(entry?.agent).toEqual({
          by: 'agent:copilot/legacy-session',
          color: null,
          icon: 'copilot',
        });
      } finally { tracker.dispose(); }
    } finally { await n.dispose(); }
  });

  it('seeds persisted entries when mounted or reopened', async () => {
    const n = await openMemoryNoggin();
    try {
      const hook = renderHook(({ fileId }) => useTimeline(n, fileId), { initialProps: { fileId: 'first' } });
      await act(async () => { await n.add({ by: 'user', title: 'A' }); });
      expect(hook.result.current.size).toBe(1);
      hook.unmount();
      const reopened = renderHook(() => useTimeline(n, 'first'));
      expect(reopened.result.current.size).toBe(1);
      expect([...reopened.result.current.values()][0]?.text).toBe('Added');
      reopened.unmount();
    } finally { await n.dispose(); }
  });
});
