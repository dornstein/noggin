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
      const key = n.resolvePath('1').key;
      const captured = recent.get(key)!.agent!;
      expect(captured).toEqual({ by: 'agent:alice', color: 0, icon: 'copilot' });
      live.touch([{ key: 'other', by: 'agent:bob' }, { key, by: 'agent:alice' }]);
      expect(activity.get(key)?.color).toBe(captured.color);
      expect(activity.get('other')?.color).not.toBe(captured.color);
      vi.advanceTimersByTime(125_600);
      expect(activity.size).toBe(0);
      expect(recent.get(key)?.agent).toEqual(captured);
      live.touch([{ key: 'new', by: 'agent:charlie' }, { key, by: 'agent:alice' }]);
      expect(activity.get(key)?.color).toBe(captured.color);
      await n.note({ by: 'user', path: key, text: 'User update' });
      expect(recent.get(key)?.agent).toBeUndefined();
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
