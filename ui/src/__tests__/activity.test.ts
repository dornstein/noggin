import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChangeEvent } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { ActivityTracker, agentChanges, type ItemActivity } from '../activity';

const A = 'agent:copilot/s1';
const B = 'agent:claude-code';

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

  it('shows at once, dims after 5s quiet, restarts on new activity, fades after 2 min dimmed, then clears', () => {
    vi.useFakeTimers();
    let current: ItemActivity = new Map();
    const tracker = new ActivityTracker({ onChange: (a) => { current = a; } });

    tracker.touch([{ key: 'k', by: A }]);
    expect(current.get('k')?.phase).toBe('active');

    vi.advanceTimersByTime(4999);
    expect(current.get('k')?.phase).toBe('active');
    vi.advanceTimersByTime(1);
    expect(current.get('k')?.phase).toBe('dimmed');

    vi.advanceTimersByTime(60_000);
    tracker.touch([{ key: 'k', by: A }]);
    expect(current.get('k')?.phase).toBe('active');
    vi.advanceTimersByTime(5000);
    expect(current.get('k')?.phase).toBe('dimmed');
    vi.advanceTimersByTime(119_999);
    expect(current.get('k')?.phase).toBe('dimmed');
    vi.advanceTimersByTime(1);
    expect(current.get('k')?.phase).toBe('fading');
    vi.advanceTimersByTime(600);
    expect(current.has('k')).toBe(false);
    tracker.dispose();
  });

  it('gives each showing agent its own color and frees it once its rows clear', () => {
    vi.useFakeTimers();
    let current: ItemActivity = new Map();
    const tracker = new ActivityTracker({ colors: 2, onChange: (a) => { current = a; } });

    tracker.touch([{ key: 'k1', by: A }, { key: 'k2', by: A }]);
    vi.advanceTimersByTime(2000);
    tracker.touch([{ key: 'k3', by: B }]);
    expect([current.get('k1')?.color, current.get('k2')?.color, current.get('k3')?.color]).toEqual([0, 0, 1]);

    // A's rows clear at 125600 ms; B's is still dimmed, so a new agent gets A's color.
    vi.advanceTimersByTime(123_600);
    expect(current.has('k1')).toBe(false);
    tracker.touch([{ key: 'k4', by: 'agent:other' }]);
    expect(current.get('k4')?.color).toBe(0);
    expect(current.get('k3')?.color).toBe(1);
    tracker.dispose();
  });
});
