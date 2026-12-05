import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { projectTree } from '../treeOps';
import { buildTimeline, TimelineTracker, useTimeline } from '../internal/timelineView';

describe('Timeline', () => {
  it('starts empty, observes nested items once, and updates the latest preview in arrival order', async () => {
    const n = await openMemoryNoggin();
    try {
      await n.add({ by: 'user', title: 'Parent' });
      await n.add({ by: 'user', title: 'Child', placement: { kind: 'into', anchor: '1' } });
      const tracker = new TimelineTracker(n);
      let recent = tracker.observe([]);
      const sub = n.onDidChange((changes) => { recent = tracker.observe(changes); });
      expect(recent.size).toBe(0);
      await n.note({ by: 'agent:test', path: '1.1', text: 'First note' });
      await n.note({ by: 'user', path: '1', text: 'Parent note' });
      await n.note({ by: 'agent:test', path: '1.1', text: 'Latest note' });
      await n.link({ by: 'user', path: '1', placement: { kind: 'after', anchor: '1' } });
      const rows = buildTimeline(projectTree(n), recent);
      expect(rows.map((row) => row.title)).toEqual(['Child', 'Parent']);
      expect(rows.every((row) => row.children.length === 0)).toBe(true);
      expect(recent.get(rows[0]!.key)?.text).toBe('Latest note');
      sub.dispose();
    } finally { await n.dispose(); }
  });

  it('describes rename, state, and prerequisite changes, and removes deleted entries', async () => {
    const n = await openMemoryNoggin();
    try {
      await n.add({ by: 'user', title: 'A' });
      await n.add({ by: 'user', title: 'B' });
      const tracker = new TimelineTracker(n);
      let recent = tracker.observe([]);
      n.onDidChange((changes) => { recent = tracker.observe(changes); });
      const key = n.resolvePath('1').key;
      await n.edit({ by: 'user', path: '1', title: 'Renamed' });
      expect(recent.get(key)?.text).toBe('Renamed from "A"');
      await n.edit({ by: 'user', path: '1', status: 'in_progress' });
      expect(recent.get(key)?.text).toBe('started');
      await n.edit({ by: 'user', path: '1', addPrerequisites: ['2'] });
      expect(recent.get(key)?.text).toBe('Prerequisites changed');
      await n.delete({ by: 'user', path: '1' });
      expect(recent.has(key)).toBe(false);
    } finally { await n.dispose(); }
  });

  it('ignores sibling position shifts and timestamp-only confirmation', async () => {
    let tick = 0;
    const n = await openMemoryNoggin({ now: () => new Date(++tick * 1000) });
    try {
      await n.add({ by: 'user', title: 'A' });
      await n.add({ by: 'user', title: 'B' });
      const tracker = new TimelineTracker(n);
      let recent = tracker.observe([]);
      n.onDidChange((changes) => { recent = tracker.observe(changes); });
      const a = n.resolvePath('1').key;
      const b = n.resolvePath('2').key;
      await n.move({ by: 'user', path: b, placement: { kind: 'before', anchor: a } });
      expect([...recent.keys()]).toEqual([b]);
      expect(recent.get(b)?.text).toBe('Moved');
      await n.apply([{ type: 'set', key: b, patch: { lastChangedAt: new Date(9000).toISOString() } }]);
      expect([...recent.keys()]).toEqual([b]);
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
      await n.note({ by: 'user', path: key, text: 'Rejected note' });
      await n.apply([
        { type: 'remove', keys: [key] },
        { type: 'add', item: before, parentKey: null, position: 'end' },
      ]);
      expect(recent.get(key)?.text).toBe('Notes changed');
    } finally { await n.dispose(); }
  });

  it('collects while mounted and clears on changing files or reopening', async () => {
    const n = await openMemoryNoggin();
    try {
      const hook = renderHook(({ fileId }) => useTimeline(n, fileId), { initialProps: { fileId: 'first' } });
      await act(async () => { await n.add({ by: 'user', title: 'A' }); });
      expect(hook.result.current.size).toBe(1);
      hook.rerender({ fileId: 'second' });
      expect(hook.result.current.size).toBe(0);
      hook.unmount();
      const reopened = renderHook(() => useTimeline(n, 'second'));
      expect(reopened.result.current.size).toBe(0);
      reopened.unmount();
    } finally { await n.dispose(); }
  });
});
