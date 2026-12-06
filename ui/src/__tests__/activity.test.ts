import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChangeEvent } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import {
  ActivityTracker,
  agentChanges,
  nextPresenceChangeMs,
  presenceLevelForAge,
  presenceLevelOf,
  projectItemActivity,
  type ItemActivity,
} from '../activity';

const A = 'agent:copilot/s1';
const B = 'agent:claude-code';

describe('presence levels', () => {
  it('classifies ages across active (<=5s), recent (<=30s), idle (<=10m), and inactive (>10m)', () => {
    expect(presenceLevelForAge(0)).toBe('active');
    expect(presenceLevelForAge(5_000)).toBe('active');
    expect(presenceLevelForAge(5_001)).toBe('recent');
    expect(presenceLevelForAge(30_000)).toBe('recent');
    expect(presenceLevelForAge(30_001)).toBe('idle');
    expect(presenceLevelForAge(10 * 60_000)).toBe('idle');
    expect(presenceLevelForAge(10 * 60_000 + 1)).toBe('inactive');

    const now = Date.parse('2026-12-06T12:00:00.000Z');
    expect(presenceLevelOf('2026-12-06T11:59:58.000Z', now)).toBe('active');
    expect(presenceLevelOf('2026-12-06T11:59:40.000Z', now)).toBe('recent');
    expect(presenceLevelOf('2026-12-06T11:55:00.000Z', now)).toBe('idle');
    expect(presenceLevelOf('2026-12-06T11:40:00.000Z', now)).toBe('inactive');
    expect(presenceLevelOf(undefined, now)).toBe('inactive');

    expect(nextPresenceChangeMs('2026-12-06T11:59:58.000Z', now)).toBe(3_001);
    expect(nextPresenceChangeMs('2026-12-06T11:59:40.000Z', now)).toBe(10_001);
    expect(nextPresenceChangeMs('2026-12-06T11:40:00.000Z', now)).toBeNull();
  });
});

describe('projectItemActivity', () => {
  it('derives active/recent/idle row presence for all collaborators (agents and user) and clears inactive items', async () => {
    const noggin = await openMemoryNoggin();
    const added = await noggin.add({ by: A, byName: 'Noggin Plugin', title: 'Agent item' });
    const userAdded = await noggin.add({ by: 'user', title: 'User item' });
    const item = noggin.findByKey(added.targetKey)!;
    const userItem = noggin.findByKey(userAdded.targetKey)!;
    const stampedMs = Math.max(
      Date.parse((item as { lastChangedAt: string }).lastChangedAt),
      Date.parse((userItem as { lastChangedAt: string }).lastChangedAt),
    );

    const active = projectItemActivity(noggin, stampedMs + 2_000);
    expect(active.activity.size).toBe(2);
    expect(active.activity.get(added.targetKey)).toMatchObject({
      phase: 'active',
      by: A,
      name: 'Noggin Plugin',
      color: 0,
      icon: 'copilot',
    });
    expect(active.activity.get(userAdded.targetKey)).toMatchObject({
      phase: 'active',
      by: 'user',
      color: 1,
      icon: 'account',
    });
    expect(active.nextChangeMs).toBeGreaterThan(0);
    expect(active.nextChangeMs).toBeLessThanOrEqual(3_001);

    const recent = projectItemActivity(noggin, stampedMs + 10_000);
    expect(recent.activity.get(added.targetKey)?.phase).toBe('recent');
    expect(recent.activity.get(userAdded.targetKey)?.phase).toBe('recent');
    expect(recent.nextChangeMs).toBeLessThanOrEqual(20_001);

    const idle = projectItemActivity(noggin, stampedMs + 60_000);
    expect(idle.activity.get(added.targetKey)?.phase).toBe('idle');
    expect(idle.activity.get(userAdded.targetKey)?.phase).toBe('idle');
    expect(idle.nextChangeMs).toBeLessThanOrEqual(540_001);

    const inactive = projectItemActivity(noggin, stampedMs + 10 * 60_000 + 1);
    expect(inactive.activity.size).toBe(0);
    expect(inactive.nextChangeMs).toBeNull();
  });
});

describe('agentChanges', () => {
  it('counts the items agents added or changed, with who changed each, and not the user', async () => {
    const noggin = await openMemoryNoggin();
    const seen: ReturnType<typeof agentChanges>[] = [];
    noggin.onDidChange((changes: ChangeEvent) => seen.push(agentChanges(noggin, changes)));

    const a = await noggin.add({ by: A, title: 'agent item' });
    await noggin.add({ by: 'user', title: 'user item' });
    await noggin.edit({ by: 'user', path: '1', title: 'user renamed it' });
    await noggin.edit({ by: B, path: '2', title: 'another agent renamed it' });

    const userItem = noggin.resolvePath('2');
    expect(seen).toEqual([[{ key: a.targetKey, by: A }], [], [], [{ key: userItem.key, by: B }]]);
  });
});

describe('ActivityTracker', () => {
  afterEach(() => vi.useRealTimers());

  it('steps through active (5s) -> recent (30s) -> idle (10m) -> cleared, restarting on touch', () => {
    vi.useFakeTimers();
    let current: ItemActivity = new Map();
    const tracker = new ActivityTracker({ onChange: (a) => { current = a; } });

    tracker.touch([{ key: 'k', by: A }]);
    expect(current.get('k')?.phase).toBe('active');

    vi.advanceTimersByTime(4_999);
    expect(current.get('k')?.phase).toBe('active');
    vi.advanceTimersByTime(1);
    expect(current.get('k')?.phase).toBe('recent');

    vi.advanceTimersByTime(24_999);
    expect(current.get('k')?.phase).toBe('recent');
    vi.advanceTimersByTime(1);
    expect(current.get('k')?.phase).toBe('idle');

    // A fresh touch restarts back at active.
    tracker.touch([{ key: 'k', by: A }]);
    expect(current.get('k')?.phase).toBe('active');
    vi.advanceTimersByTime(5_000);
    expect(current.get('k')?.phase).toBe('recent');
    vi.advanceTimersByTime(25_000);
    expect(current.get('k')?.phase).toBe('idle');
    vi.advanceTimersByTime(569_999);
    expect(current.get('k')?.phase).toBe('idle');
    vi.advanceTimersByTime(1);
    expect(current.has('k')).toBe(false);
    tracker.dispose();
  });

  it('gives each showing agent its own color and frees it once its rows clear', () => {
    vi.useFakeTimers();
    let current: ItemActivity = new Map();
    const tracker = new ActivityTracker({ colors: 2, onChange: (a) => { current = a; } });

    tracker.touch([{ key: 'k1', by: A }, { key: 'k2', by: A }]);
    vi.advanceTimersByTime(2_000);
    tracker.touch([{ key: 'k3', by: B }]);
    expect([current.get('k1')?.color, current.get('k2')?.color, current.get('k3')?.color]).toEqual([0, 0, 1]);

    // A's rows clear at 600_000 ms; B's is still idle, so a new agent gets A's color.
    vi.advanceTimersByTime(598_000);
    expect(current.has('k1')).toBe(false);
    tracker.touch([{ key: 'k4', by: 'agent:other' }]);
    expect(current.get('k4')?.color).toBe(0);
    expect(current.get('k3')?.color).toBe(1);
    tracker.dispose();
  });
});
