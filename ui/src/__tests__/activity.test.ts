import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChangeEvent, Item } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import {
  ActivityTracker,
  agentChanges,
  collaboratorDisplayName,
  collaboratorIcon,
  lastActiveAt,
  nextPresenceChangeMs,
  presenceLevelForAge,
  presenceLevelOf,
  projectItemActivity,
  readingIn,
  resolveRowAttention,
  type ItemActivity,
} from '../activity';
import type { NogginNode } from '../types';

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

describe('how people look', () => {
  it('uses their initials, or a person when there is nothing to take them from', () => {
    expect(collaboratorIcon('person:github/583', undefined, 'Priya Shah')).toBe('initials:PS');
    expect(collaboratorIcon('person:github/583', undefined, 'Priya van der Shah')).toBe('initials:PS');
    expect(collaboratorIcon('person:email/sam@example.com')).toBe('initials:S');
    expect(collaboratorIcon('person:github/583')).toBe('account');
    expect(collaboratorIcon('person:github/583', 'rocket', 'Priya Shah')).toBe('rocket');
  });

  it('has something readable to call someone with no name saved', () => {
    expect(collaboratorDisplayName('person:email/sam@example.com')).toBe('sam@example.com');
    expect(collaboratorDisplayName('person:github/583')).not.toContain('person:');
  });
});

describe('projectItemActivity', () => {
  it('returns one attention cursor per collaborator (agents track reads + writes, user tracks writes only) and clears inactive', async () => {
    let clock = Date.parse('2026-12-06T12:00:00.000Z');
    const noggin = await openMemoryNoggin({ now: () => new Date(clock += 100) });
    const first = await noggin.add({ by: A, byName: 'Noggin Plugin', title: 'Agent item 1' });
    const second = await noggin.add({ by: A, byName: 'Noggin Plugin', title: 'Agent item 2' });
    const userAdded = await noggin.add({ by: 'user', title: 'User item' });

    const stampedMs = clock;

    // Agent A touched two items, but appears only once — on its latest target (`second`).
    const active = projectItemActivity(noggin, stampedMs + 2_000);
    expect(active.activity.size).toBe(2);
    expect(active.activity.get(A)).toMatchObject({
      phase: 'active',
      by: A,
      name: 'Noggin Plugin',
      color: 0,
      icon: 'copilot',
      kind: 'write',
      targetKey: second.targetKey,
    });
    expect(active.activity.get('user')).toMatchObject({
      phase: 'active',
      by: 'user',
      color: null,
      icon: 'account',
      kind: 'write',
      targetKey: userAdded.targetKey,
    });
    expect(active.nextChangeMs).toBeGreaterThan(0);
    expect(active.nextChangeMs).toBeLessThanOrEqual(3_001);

    // Reading an item moves another collaborator's attention (`kind: 'read'`),
    // while reads by `user` are ignored so user stays on their latest write.
    const afterReadsMs = clock + 100;
    const readNow = (key: string) => {
      const at = new Date(afterReadsMs).toISOString();
      return { lastActivityAt: at, reading: { nogginUri: noggin.location, key, at } };
    };
    const livePresence = new Map([[A, readNow(first.targetKey!)], ['user', readNow(second.targetKey!)]]);
    const afterReads = projectItemActivity(noggin, afterReadsMs + 1_000, { livePresence });
    expect(afterReads.activity.get(A)).toMatchObject({
      by: A,
      kind: 'read',
      targetKey: first.targetKey,
      phase: 'active',
    });
    expect(afterReads.activity.get('user')).toMatchObject({
      by: 'user',
      kind: 'write',
      targetKey: userAdded.targetKey,
    });

    const recent = projectItemActivity(noggin, afterReadsMs + 10_000, { livePresence });
    expect(recent.activity.get(A)?.phase).toBe('recent');
    expect(recent.nextChangeMs).toBeLessThanOrEqual(20_001);

    const idle = projectItemActivity(noggin, afterReadsMs + 60_000, { livePresence });
    expect(idle.activity.get(A)?.phase).toBe('idle');
    expect(idle.nextChangeMs).toBeLessThanOrEqual(540_001);

    const inactive = projectItemActivity(noggin, afterReadsMs + 10 * 60_000 + 1, { livePresence });
    expect(inactive.activity.size).toBe(0);
    expect(inactive.nextChangeMs).toBeNull();
  });

  it('keeps a busy collaborator on its last item, then clears it 10 minutes after its chat goes quiet', async () => {
    const noggin = await openMemoryNoggin();
    const added = await noggin.add({ by: A, title: 'Long build' });
    const touchedMs = Date.parse((noggin.items[0] as Item).lastChangedAt!);
    const anHourLater = touchedMs + 60 * 60_000;

    const busy = projectItemActivity(noggin, anHourLater, { livePresence: new Map([[A, { busy: true }]]) });
    expect(busy.activity.get(A)).toMatchObject({ targetKey: added.targetKey, phase: 'idle', presence: 'active' });

    const livePresence = new Map([[A, { lastActivityAt: new Date(anHourLater).toISOString() }]]);
    const quiet = projectItemActivity(noggin, anHourLater + 60_000, { livePresence });
    expect(quiet.activity.has(A)).toBe(true);
    expect(quiet.nextChangeMs).toBe(9 * 60_000 + 1);
    expect(projectItemActivity(noggin, anHourLater + 10 * 60_000 + 1, { livePresence }).activity.size).toBe(0);
  });
});

describe('lastActiveAt', () => {
  it('is the newest of what a collaborator changed here, even if since deleted, and what the app knows', async () => {
    let clock = Date.parse('2026-12-06T12:00:00.000Z');
    const noggin = await openMemoryNoggin({ now: () => new Date(clock += 1_000) });
    const added = await noggin.add({ by: A, title: 'Short-lived' });
    const changedAt = new Date(clock).toISOString();
    await noggin.delete({ by: 'user', key: added.targetKey! });
    await noggin.show({ by: B });

    const before = new Date(clock - 60_000).toISOString();
    const after = new Date(clock + 60_000).toISOString();
    expect(lastActiveAt(noggin, A)).toBe(changedAt);
    expect(lastActiveAt(noggin, A, { lastActivityAt: before })).toBe(changedAt);
    expect(lastActiveAt(noggin, A, { lastActivityAt: after })).toBe(after);
    expect(lastActiveAt(noggin, B)).toBeUndefined();
  });
});

describe('where a collaborator is', () => {
  it('is what it last changed or read here, whichever is newer, and moves back when that is deleted', async () => {
    let clock = Date.parse('2026-12-06T12:00:00.000Z');
    const time = () => new Date(clock += 1_000);
    const noggin = await openMemoryNoggin({ now: time });
    const add = async (by: string, title: string) => (await noggin.add({ by, title })).targetKey!;
    const first = await add(A, 'First');
    const read = await add('user', 'Read');
    const reading = { nogginUri: noggin.location, key: read, at: time().toISOString() };
    const at = () => {
      const { activity } = projectItemActivity(noggin, clock, { livePresence: new Map([[A, { lastActivityAt: reading.at, reading }]]) });
      return activity.get(A)?.targetKey;
    };

    expect(at()).toBe(read);
    const second = await add(A, 'Second');
    expect(at()).toBe(second);
    await noggin.delete({ by: 'user', key: second });
    expect(at()).toBe(read);
    await noggin.delete({ by: 'user', key: read });
    expect(at()).toBe(first);
  });
});

describe('readingIn', () => {
  it('is an item only in the noggin it was read in, while the item exists', async () => {
    const at = '2026-12-06T12:00:00.000Z';
    const noggin = await openMemoryNoggin();
    const key = (await noggin.add({ by: 'user', title: 'Read me' })).targetKey!;
    const inFile = Object.create(noggin, { location: { value: 'file:///C:/work/.noggin.yaml' } }) as typeof noggin;
    const read = (nogginUri: string, readKey = key) => readingIn(inFile, { reading: { nogginUri, key: readKey, at } })?.item.title;

    expect(read('file:///C:/work/.noggin.yaml')).toBe('Read me');
    expect(read('file:///c:/work/.noggin.yaml')).toBe('Read me');
    expect(read('file:///c:/other/.noggin.yaml')).toBeUndefined();
    expect(read('file:///c:/work/.noggin.yaml', 'gone')).toBeUndefined();
  });
});

describe('resolveRowAttention', () => {
  const makeNode = (id: string, children: NogginNode[] = []): NogginNode => ({
    id,
    key: id,
    path: id,
    title: id,
    status: 'pending',
    noteCount: 0,
    children,
  });

  it('parks collapsed children on their nearest visible ancestor, co-locates multiple collaborators, and hides filtered items', () => {
    const nodes: NogginNode[] = [
      makeNode('root', [
        makeNode('branch', [makeNode('leaf')]),
      ]),
      makeNode('sibling'),
    ];
    const activity: ItemActivity = new Map([
      [A, { phase: 'active', by: A, color: 0, icon: 'copilot', kind: 'read', targetKey: 'leaf', at: '2026-12-06T12:00:00.000Z' }],
      [B, { phase: 'recent', by: B, color: 1, icon: 'robot', kind: 'write', targetKey: 'branch', at: '2026-12-06T11:59:50.000Z' }],
      ['user', { phase: 'active', by: 'user', color: null, icon: 'account', kind: 'write', targetKey: 'filtered-out', at: '2026-12-06T12:00:00.000Z' }],
    ]);

    // When `branch` is collapsed, Agent A (targeting `leaf`) parks on `branch` alongside Agent B.
    const collapsed = resolveRowAttention(activity, nodes, { isOpen: (id) => id !== 'branch' });
    expect(collapsed.byCollaborator.get(A)).toMatchObject({ renderedRowId: 'branch', targetKey: 'leaf', parkedOnAncestor: true });
    expect(collapsed.byCollaborator.get(B)).toMatchObject({ renderedRowId: 'branch', targetKey: 'branch', parkedOnAncestor: false });
    expect(collapsed.byCollaborator.has('user')).toBe(false);
    expect(collapsed.byRowId.get('branch')?.map((c) => c.by)).toEqual([A, B]);

    // Expanding `branch` moves Agent A down to `leaf`.
    const expanded = resolveRowAttention(activity, nodes, { isOpen: () => true });
    expect(expanded.byCollaborator.get(A)).toMatchObject({ renderedRowId: 'leaf', targetKey: 'leaf', parkedOnAncestor: false });
    expect(expanded.byRowId.get('branch')?.map((c) => c.by)).toEqual([B]);
    expect(expanded.byRowId.get('leaf')?.map((c) => c.by)).toEqual([A]);
  });
});

describe('agentChanges', () => {
  it('counts the items agents added or changed, with who changed each, and not the user', async () => {
    const noggin = await openMemoryNoggin();
    const seen: ReturnType<typeof agentChanges>[] = [];
    noggin.onDidChange((changes: ChangeEvent) => seen.push(agentChanges(noggin, changes)));

    const a = await noggin.add({ by: A, title: 'agent item' });
    const u = await noggin.add({ by: 'user', title: 'user item' });
    await noggin.edit({ by: 'user', key: a.targetKey!, title: 'user renamed it' });
    await noggin.edit({ by: B, key: u.targetKey!, title: 'another agent renamed it' });

    expect(seen).toEqual([[{ key: a.targetKey, by: A }], [], [], [{ key: u.targetKey, by: B }]]);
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
