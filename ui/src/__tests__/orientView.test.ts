import { afterEach, describe, expect, it } from 'vitest';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import type { Noggin } from '@noggin/engine';
import { itemFor, projectTree } from '../treeOps';
import { shownNoteOf } from '../internal/ItemNote';
import { collaboratorFilter } from '../internal/collaboratorFilter';
import {
  buildOrientGutterRows,
  type OrientRole,
  formatAncestryEyebrow,
  activeStreamAnchorKeys,
  formatCompactAge,
  orientStreamRecency,
  projectOrientation,
  STALE_THRESHOLD_MS,
  startOfLocalDay,
} from '../internal/orientView';

const opened: Noggin[] = [];

afterEach(async () => {
  for (const n of opened.splice(0)) await n.dispose();
});

async function makeNoggin() {
  const n = await openMemoryNoggin();
  opened.push(n);
  return n;
}

describe('projectOrientation', () => {
  it('heads each stream with its top-level item once started, or else the sub-item with the work, leaving the rest to the backlog', async () => {
    const noggin = await makeNoggin();

    // In-progress root where only Phase 0 is active -> the root is the heading, with every phase in it
    const umbrella = (await noggin.add({ by: 'user', title: 'Markdown plans' })).targetKey!;
    await noggin.edit({ by: 'user', key: umbrella, status: 'in_progress' });
    const phase0 = (await noggin.add({ by: 'user', title: 'Phase 0', placement: { kind: 'into', anchor: umbrella } })).targetKey!;
    await noggin.edit({ by: 'user', key: phase0, status: 'in_progress' });
    const parserSpike = (await noggin.add({ by: 'agent:copilot/s1', title: 'Parser spike', placement: { kind: 'into', anchor: phase0 } })).targetKey!;
    await noggin.edit({ by: 'agent:copilot/s1', key: parserSpike, status: 'in_progress' });
    const phase0Next = (await noggin.add({ by: 'user', title: 'Write round-trip tests', placement: { kind: 'into', anchor: phase0 } })).targetKey!;
    const phase1 = (await noggin.add({ by: 'user', title: 'Phase 1', placement: { kind: 'into', anchor: umbrella } })).targetKey!;
    const phase1Task = (await noggin.add({ by: 'user', title: 'Wire provider', placement: { kind: 'into', anchor: phase1 } })).targetKey!;
    const phase2 = (await noggin.add({ by: 'user', title: 'Phase 2', placement: { kind: 'into', anchor: umbrella } })).targetKey!;
    await noggin.edit({ by: 'user', key: phase2, addPrerequisites: [phase1Task] });

    // Not-started root with a single active child -> that child is the heading
    const research = (await noggin.add({ by: 'user', title: 'Research improvements' })).targetKey!;
    const coldReturn = (await noggin.add({ by: 'user', title: 'Cold return', status: 'draft', placement: { kind: 'into', anchor: research } })).targetKey!;
    const parallel = (await noggin.add({ by: 'agent:copilot/s2', title: 'Parallel threads', placement: { kind: 'into', anchor: research } })).targetKey!;
    await noggin.edit({ by: 'agent:copilot/s2', key: parallel, status: 'in_progress' });

    // A nested draft subtree collapses to its single draft head in Next.
    const gh = (await noggin.add({ by: 'user', title: 'GitHub Issues provider' })).targetKey!;
    await noggin.edit({ by: 'user', key: gh, status: 'in_progress' });
    const ghDesign = (await noggin.add({ by: 'user', title: 'Design provider', placement: { kind: 'into', anchor: gh } })).targetKey!;
    await noggin.edit({ by: 'user', key: ghDesign, status: 'in_progress' });
    const ghFuture = (await noggin.add({ by: 'user', title: 'Future plans', status: 'draft', placement: { kind: 'into', anchor: gh } })).targetKey!;
    await noggin.add({ by: 'user', title: 'GHE support', status: 'draft', placement: { kind: 'into', anchor: ghFuture } });

    // Just-completed root stays listed, after everything active
    const doneRoot = (await noggin.add({ by: 'user', title: 'Completed stream' })).targetKey!;
    await noggin.done({ by: 'user', key: doneRoot });

    const proj = projectOrientation(noggin, projectTree(noggin), { now: Date.now() + 5_000 });
    expect(proj.streams.slice(0, 3).map((s) => s.anchorKey).sort()).toEqual([umbrella, parallel, gh].sort());
    expect(proj.streams.slice(3).map((s) => s.anchorKey)).toEqual([doneRoot]);

    const umbrellaStream = proj.streams.find((s) => s.anchorKey === umbrella)!;
    expect(umbrellaStream.title).toBe('Markdown plans');
    expect(umbrellaStream.now.map((n) => n.key)).toEqual([parserSpike]);
    expect(umbrellaStream.next.map((n) => n.key)).toEqual([phase0Next, phase1Task]);
    expect(umbrellaStream.actors.map((a) => a.identity.by)).toContain('agent:copilot/s1');

    const parallelStream = proj.streams.find((s) => s.anchorKey === parallel)!;
    expect(parallelStream.title).toBe('Parallel threads');
    expect(parallelStream.now.map((n) => n.key)).toEqual([parallel]);

    const ghStream = proj.streams.find((s) => s.anchorKey === gh)!;
    expect(ghStream.title).toBe('GitHub Issues provider');
    expect(ghStream.now.map((n) => n.key)).toEqual([ghDesign]);
    expect(ghStream.next.map((n) => n.key)).toEqual([ghFuture]);
    expect(proj.backlog.next.map((n) => n.key)).toEqual([coldReturn]);
  });

  it('lists what is closest to the active work first in Next, and never the parent of active work', async () => {
    let clock = new Date(2026, 5, 17, 8).getTime();
    const noggin = await openMemoryNoggin({ now: () => new Date(clock) });
    opened.push(noggin);
    const add = async (title: string, status: 'draft' | 'pending' | 'in_progress', parent?: string) => (
      await noggin.add({ by: 'user', title, status, ...(parent ? { placement: { kind: 'into', anchor: parent } } : {}) })
    ).targetKey!;
    const root = await add('Root', 'in_progress');
    const ready = await add('Ready', 'pending', root);
    const unblocker = await add('Unblocks something', 'pending', root);
    const waiting = await add('Waiting', 'pending', root);
    await noggin.edit({ by: 'user', key: waiting, addPrerequisites: [unblocker] });
    const phase = await add('Phase', 'pending', root);
    const group = await add('Group', 'pending', phase);
    const step = await add('Step', 'in_progress', group);
    const inPhase = await add('In the same phase', 'pending', phase);
    const inGroup = await add('Idea in the same group', 'draft', group);
    const alone = await add('Phase with nothing else in it', 'pending', root);
    const aloneStep = await add('Its only step', 'in_progress', alone);

    const project = (options: Parameters<typeof projectOrientation>[2] = {}) =>
      projectOrientation(noggin, projectTree(noggin), { now: clock, ...options });
    const closestFirst = [inGroup, inPhase, unblocker, ready];
    expect(project().streams.map((s) => s.anchorKey)).toEqual([root]);
    expect(project().streams[0]!.next.map((n) => n.key)).toEqual(closestFirst);
    expect(project({ scopedKey: root }).scoped!.next.map((n) => n.key)).toEqual(closestFirst);

    // Once the active work is finished, what's near the last of it still comes first.
    await noggin.edit({ by: 'user', key: root, status: 'pending' });
    await noggin.done({ by: 'user', key: aloneStep });
    clock += 60_000;
    await noggin.done({ by: 'user', key: step });
    const [finished] = project().streams;
    expect([finished!.anchorKey, finished!.finished]).toEqual([phase, true]);
    expect(finished!.next.map((n) => n.key)).toEqual([inGroup, inPhase]);
  });

  it('never heads a stream with anything deeper than a direct child of the top level, and excludes paused subtrees from active streams and Next', async () => {
    const noggin = await makeNoggin();

    // Deep active leaf inside Phase 2 -> Blockers: Phase 2 is the heading until the root is started
    const root = (await noggin.add({ by: 'user', title: 'Entra migration' })).targetKey!;
    const phase1 = (await noggin.add({ by: 'user', title: 'Phase 1', placement: { kind: 'into', anchor: root } })).targetKey!;
    await noggin.done({ by: 'user', key: phase1 });
    const phase2 = (await noggin.add({ by: 'user', title: 'Phase 2: Sidecar', placement: { kind: 'into', anchor: root } })).targetKey!;
    await noggin.edit({ by: 'user', key: phase2, status: 'in_progress' });
    const blockers = (await noggin.add({ by: 'user', title: 'Blockers', placement: { kind: 'into', anchor: phase2 } })).targetKey!;
    await noggin.edit({ by: 'user', key: blockers, status: 'in_progress' });
    const leaf = (await noggin.add({ by: 'user', title: 'Fix audience check', placement: { kind: 'into', anchor: blockers } })).targetKey!;
    await noggin.edit({ by: 'user', key: leaf, status: 'in_progress' });

    // Paused parent with in_progress and ready children stays strictly in Paused, never in streams or Next
    const pausedRoot = (await noggin.add({ by: 'user', title: 'Paused initiative' })).targetKey!;
    await noggin.edit({ by: 'user', key: pausedRoot, status: 'in_progress', paused: true });
    const activeUnderPaused = (await noggin.add({ by: 'user', title: 'Stale child', placement: { kind: 'into', anchor: pausedRoot } })).targetKey!;
    await noggin.edit({ by: 'user', key: activeUnderPaused, status: 'in_progress' });
    const readyUnderPaused = (await noggin.add({ by: 'user', title: 'Ready child', placement: { kind: 'into', anchor: pausedRoot } })).targetKey!;
    const waiterUnderPaused = (await noggin.add({ by: 'user', title: 'Waiting child', placement: { kind: 'into', anchor: pausedRoot } })).targetKey!;
    await noggin.edit({ by: 'user', key: waiterUnderPaused, addPrerequisites: [readyUnderPaused] });

    const proj = projectOrientation(noggin, projectTree(noggin));
    expect(proj.streams.map((s) => s.anchorKey)).toEqual([phase2]);
    expect(proj.streams[0]!.now.map((n) => n.key)).toEqual([leaf]);
    // Sibling completion Phase 1 appears in the stream's Recent without echoing Phase 2 / Blockers
    expect(proj.streams[0]!.recent.map((r) => r.key)).toEqual([phase1]);
    await noggin.edit({ by: 'user', key: root, status: 'in_progress' });
    expect(projectOrientation(noggin, projectTree(noggin)).streams.map((s) => s.anchorKey)).toEqual([root]);
    expect(proj.backlog.next.map((n) => n.key)).not.toContain(readyUnderPaused);
    expect(proj.backlog.paused.map((p) => p.key)).toEqual([pausedRoot]);
  });

  it('makes any item with a card an active stream until the card clears, and leaves the rest of paused work out', async () => {
    const noggin = await makeNoggin();
    const add = async (title: string, status: 'pending' | 'in_progress' | 'done' | 'draft', parent?: string) => (
      await noggin.add({ by: 'user', title, status, ...(parent ? { placement: { kind: 'into', anchor: parent } } : {}) })
    ).targetKey!;
    const working = await add('Working', 'in_progress');
    const paused = await add('Paused', 'in_progress');
    await add('Child of paused', 'in_progress', paused);
    await noggin.edit({ by: 'user', key: paused, paused: true });
    const done = await add('Done', 'done');
    const ready = await add('Ready', 'pending');
    const archived = await add('Archived', 'done');
    await noggin.edit({ by: 'user', key: archived, archived: true });

    const nodes = projectTree(noggin);
    const later = Date.now() + 60_000;
    const cardTimes = new Map([[ready, later], [done, later + 1], [paused, later + 2], [archived, later + 3]]);
    const proj = projectOrientation(noggin, nodes, { cardTimes });
    // The newest card counts as the stream's latest activity.
    expect(proj.streams.map((s) => [s.anchorKey, s.state])).toEqual([
      [paused, 'paused'], [done, 'done'], [ready, 'ready'], [working, 'in_progress'],
    ]);
    for (const stream of proj.streams) {
      expect(stream.now.map((n) => n.key)).toEqual([stream.anchorKey]);
      expect([...stream.next, ...stream.recent, ...stream.paused]).toEqual([]);
    }
    expect(proj.hasBacklog).toBe(false);
    expect(activeStreamAnchorKeys(nodes, cardTimes)).toEqual(new Set([working, paused, done, ready]));

    const cleared = projectOrientation(noggin, nodes);
    expect(cleared.streams.map((s) => [s.anchorKey, s.finished])).toEqual([[working, false], [done, true]]);
    expect(cleared.backlog.paused.map((p) => p.key)).toEqual([paused]);
  });

  it('keeps finished work as a stream until the end of the day after it was finished', async () => {
    const now = new Date(2026, 5, 17, 9).getTime();
    let clock = now;
    const noggin = await openMemoryNoggin({ now: () => new Date(clock) });
    opened.push(noggin);
    const add = async (title: string, status: 'pending' | 'in_progress' | 'done', parent?: string) => (
      await noggin.add({ by: 'user', title, status, ...(parent ? { placement: { kind: 'into', anchor: parent } } : {}) })
    ).targetKey!;
    const at = (day: number, hour: number) => { clock = new Date(2026, 5, day, hour).getTime(); };
    const project = (time = now) => projectOrientation(noggin, projectTree(noggin), { now: time });
    const listed = (time?: number) => project(time).streams.map((s) => [s.title, s.recency]);

    at(10, 9);
    const active = await add('Active', 'in_progress');
    const plan = await add('Plan', 'pending');
    const phase = await add('Phase', 'pending', plan);
    const step = await add('Step', 'in_progress', phase);
    const nextStep = await add('Next step', 'pending', phase);
    at(15, 23);
    const old = await add('Two days ago', 'done');
    at(16, 0);
    const yesterday = await add('Yesterday', 'done');
    at(17, 8);
    const today = await add('Today', 'done');
    // Goes by when it was finished, not by when it was last touched.
    await noggin.note({ by: 'user', key: old, text: 'Thanks!' });
    await noggin.note({ by: 'user', key: yesterday, text: 'Thanks!' });

    expect(listed()).toEqual([['Active', 'recent'], ['Phase', 'recent'], ['Today', 'today'], ['Yesterday', 'yesterday']]);
    expect(project().backlog.recent.map((r) => r.key)).toEqual([old]);
    expect(activeStreamAnchorKeys(projectTree(noggin))).toEqual(new Set([active, phase]));

    // Finishing a step keeps the stream and its heading, with what's next in it.
    await noggin.done({ by: 'user', key: step });
    expect(listed()).toEqual([['Active', 'recent'], ['Phase', 'today'], ['Today', 'today'], ['Yesterday', 'yesterday']]);
    const phaseStream = project().streams[1]!;
    expect(phaseStream.next.map((n) => n.key)).toEqual([nextStep]);
    expect(phaseStream.recent.map((r) => r.key)).toEqual([step]);

    await noggin.done({ by: 'user', key: active });
    expect(project().streams.every((s) => s.finished)).toBe(true);

    await noggin.edit({ by: 'user', key: today, archived: true });
    expect(listed().map(([title]) => title)).not.toContain('Today');
    expect(listed(new Date(2026, 5, 18, 23).getTime()).every(([, recency]) => recency === 'yesterday')).toBe(true);
    expect(listed(new Date(2026, 5, 19, 0).getTime())).toEqual([]);
  });

  it('labels every stream by where all of its work stands, whatever its own item or a filter says', async () => {
    // One fixed time, so items finished in a branch tie for latest and the branch itself is the heading.
    const time = Date.now();
    const noggin = await openMemoryNoggin({ now: () => new Date(time) });
    opened.push(noggin);
    type Status = 'draft' | 'pending' | 'in_progress' | 'done';
    const add = async (title: string, status: Status, parent?: string) => (
      await noggin.add({ by: 'user', title, status, ...(parent ? { placement: { kind: 'into', anchor: parent } } : {}) })
    ).targetKey!;
    const pause = (key: string) => noggin.edit({ by: 'user', key, paused: true });
    const prerequisite = await add('Prerequisite', 'pending');
    const wait = (key: string) => noggin.edit({ by: 'user', key, addPrerequisites: [prerequisite] });
    const finishTwo = async (parent: string) => {
      await add('Finished', 'done', parent);
      await add('Finished too', 'done', parent);
    };

    const active = await add('Active inside', 'pending');
    await add('Finished', 'done', active);
    const phase = await add('Phase', 'pending', active);
    await add('Step', 'in_progress', phase);
    await add('Later step', 'pending', phase);

    const next = await add('Something not started', 'pending');
    await finishTwo(next);
    await pause(await add('Paused', 'pending', next));
    await add('Idea', 'draft', next);

    const unclosed = await add('Only itself left', 'pending');
    await finishTwo(unclosed);

    const paused = await add('Only paused left', 'in_progress');
    await finishTwo(paused);
    await pause(await add('Paused', 'in_progress', paused));

    const nested = await add('Only paused left, deeper', 'pending');
    await finishTwo(nested);
    await pause(await add('Paused', 'pending', await add('Group', 'pending', nested)));

    const waiting = await add('Only waiting and paused left', 'pending');
    await finishTwo(waiting);
    await pause(await add('Paused', 'pending', waiting));
    await wait(await add('Waiting', 'pending', await add('Group', 'pending', waiting)));

    const gated = await add('Waiting itself', 'pending');
    await finishTwo(gated);
    await add('Not started', 'pending', gated);
    await wait(gated);

    const done = await add('Done', 'in_progress');
    await add('Finished', 'done', done);
    const leftover = await add('Left unfinished', 'pending', done);
    await noggin.done({ by: 'user', key: done, force: true });

    const roles = (options: Parameters<typeof projectOrientation>[2] = {}) => Object.fromEntries(
      projectOrientation(noggin, projectTree(noggin), options).streams.map((s) => [s.title, s.role]),
    );
    expect(roles()).toEqual({
      Phase: 'now',
      'Something not started': 'next',
      'Only itself left': 'next',
      'Only paused left': 'paused',
      'Only paused left, deeper': 'paused',
      'Only waiting and paused left': 'waiting',
      'Waiting itself': 'waiting',
      Done: 'recent',
    });
    expect(roles({ search: 'Finished' })).toMatchObject({ 'Something not started': 'next', 'Only paused left': 'paused' });
    expect(roles({ cardTimes: new Map([[leftover, Date.now()]]) })).toMatchObject({ 'Left unfinished': 'now' });
  });

  it('keeps in-progress work under a finished item in an active stream, with the rest of that item', async () => {
    let clock = new Date(2026, 5, 10, 9).getTime();
    const now = new Date(2026, 5, 17, 9).getTime();
    const noggin = await openMemoryNoggin({ now: () => new Date(clock) });
    opened.push(noggin);
    const add = async (title: string, status: 'pending' | 'in_progress' | 'done', parent?: string) => (
      await noggin.add({ by: 'user', title, status, ...(parent ? { placement: { kind: 'into', anchor: parent } } : {}) })
    ).targetKey!;

    const finished = await add('Finished', 'in_progress');
    const step = await add('Finished step', 'done', finished);
    await noggin.done({ by: 'user', key: finished });
    const followUp = await add('Follow-up', 'in_progress', finished);
    const later = await add('Later follow-up', 'pending', finished);
    const paused = await add('Paused', 'in_progress', finished);
    await add('Inside paused', 'in_progress', paused);
    await noggin.edit({ by: 'user', key: paused, paused: true });

    const project = () => projectOrientation(noggin, projectTree(noggin), { now });
    const { streams, hasBacklog } = project();
    expect(streams.map((s) => [s.anchorKey, s.state, s.role, s.finished])).toEqual([[finished, 'done', 'now', false]]);
    const [stream] = streams;
    expect(stream!.now.map((n) => n.key)).toEqual([followUp]);
    expect(stream!.next.map((n) => n.key)).toEqual([later]);
    expect(stream!.recent.map((r) => r.key)).toEqual([step]);
    expect(stream!.paused.map((p) => p.key)).toEqual([paused]);
    expect(hasBacklog).toBe(false);
    expect(activeStreamAnchorKeys(projectTree(noggin))).toEqual(new Set([finished]));

    // Once only paused work is in progress, nothing in it is active.
    clock = new Date(2026, 5, 11, 9).getTime();
    await noggin.done({ by: 'user', key: followUp });
    expect(project().streams).toEqual([]);
    expect(activeStreamAnchorKeys(projectTree(noggin))).toEqual(new Set());
  });

  it('lists the highest waiting items with what they still wait on, and never makes a stream of them', async () => {
    const noggin = await makeNoggin();
    const add = async (title: string, parent?: string, after: string[] = []) => {
      const key = (await noggin.add({ by: 'user', title, ...(parent ? { placement: { kind: 'into', anchor: parent } } : {}) })).targetKey!;
      if (after.length) await noggin.edit({ by: 'user', key, addPrerequisites: after });
      return key;
    };
    const edit = (key: string, change: { status?: 'in_progress'; paused?: boolean }) => noggin.edit({ by: 'user', key, ...change });

    const work = await add('Work');
    await edit(work, { status: 'in_progress' });
    const step = await add('Step', work);
    await edit(step, { status: 'in_progress' });
    const finished = await add('Finished', work);
    const ready = await add('Ready', work);
    const top = await add('Waits on two', work, [finished, step, ready]);
    const inside = await add('Waits inside', top, [step]);
    const unstarted = await add('Not started inside', top);
    const activeWaiter = await add('Waiting, with active work inside', work, [ready]);
    await edit(await add('Prep', activeWaiter), { status: 'in_progress' });
    const underActive = await add('Waits beside the prep', activeWaiter, [step]);
    const paused = await add('Paused', work);
    const underPaused = await add('Waits inside paused', paused, [step]);
    await edit(paused, { paused: true });
    await noggin.done({ by: 'user', key: finished });

    const later = await add('Later');
    const inBacklog = await add('Waits in the backlog', later, [step]);

    const project = (options: Parameters<typeof projectOrientation>[2] = {}) =>
      projectOrientation(noggin, projectTree(noggin), options);
    const keys = (items: readonly { key: string }[]) => items.map((i) => i.key);

    const { streams, backlog } = project();
    expect(streams.map((s) => s.anchorKey)).toEqual([work]);
    expect(streams[0]!.waiting.map((w) => [w.key, w.waitingOn.map((p) => p.path)])).toEqual([
      [top, ['1.1', '1.3']],
      [underActive, ['1.1']],
    ]);
    expect(keys(streams[0]!.next)).toEqual([ready]);
    expect(keys(backlog.waiting)).toEqual([inBacklog]);
    expect(backlog.waitingCount).toBe(1);

    // A waiting item that a filter leaves out doesn't hide the one inside it.
    expect(keys(project({ search: 'waits inside' }).streams[0]!.waiting)).toEqual([inside]);
    const hidden = project({ hiddenStates: ['waiting'] });
    expect([...hidden.streams.flatMap((s) => s.waiting), ...hidden.backlog.waiting]).toEqual([]);

    // Filtered to an item, its own heading gives way to what's waiting inside it.
    expect(keys(project({ scopedKey: work }).scoped!.waiting)).toEqual([top, underActive]);
    expect(keys(project({ scopedKey: top }).scoped!.waiting)).toEqual([inside]);
    expect(keys(project({ scopedKey: top }).scoped!.next)).toEqual([unstarted]);
    expect(keys(project({ scopedKey: inside }).scoped!.waiting)).toEqual([inside]);
    expect(keys(project({ scopedKey: paused }).scoped!.waiting)).toEqual([underPaused]);
  });

  it('uses the literal first note line without parsing and never hides plain ready items behind drafts in backlog', async () => {
    const noggin = await makeNoggin();
    const draft = (await noggin.add({ by: 'user', title: 'Speculative idea', status: 'draft' })).targetKey!;
    const ready = (await noggin.add({ by: 'user', title: 'Ship patch release' })).targetKey!;

    const proj = projectOrientation(noggin, projectTree(noggin));
    expect(proj.streams).toHaveLength(0);
    // Plain ready item ranks ahead of draft when there are no bottlenecks
    expect(proj.backlog.next.map((n) => n.key)).toEqual([ready, draft]);

    const active = (await noggin.add({ by: 'user', title: 'Active task' })).targetKey!;
    await noggin.edit({ by: 'user', key: active, status: 'in_progress' });
    expect(projectOrientation(noggin, projectTree(noggin)).streams[0]!.now[0]!.key).toBe(active);
  });

  it('shows the first line of the latest note on in-progress items only', async () => {
    const noggin = await makeNoggin();
    const key = (await noggin.add({ by: 'user', title: 'Task' })).targetKey!;
    await noggin.note({ by: 'user', key, text: 'Older note' });
    await noggin.note({ by: 'user', key, text: '\n  Where I am\n  - src/a.ts' });
    const shown = () => shownNoteOf(itemFor(noggin, key))?.line;
    expect(shown()).toBeUndefined();
    await noggin.edit({ by: 'user', key, status: 'in_progress' });
    expect(shown()).toBe('Where I am');
    await noggin.edit({ by: 'user', key, paused: true });
    expect(shown()).toBeUndefined();
    await noggin.edit({ by: 'user', key, paused: false });
    await noggin.done({ by: 'user', key });
    expect(shown()).toBeUndefined();
  });

  it('keeps two active sibling subtrees under one root as a single stream at their LCA (Option A)', async () => {
    const noggin = await makeNoggin();
    const umbrella = (await noggin.add({ by: 'user', title: 'Research improvements' })).targetKey!;
    const s1 = (await noggin.add({ by: 'user', title: 'Cold return', placement: { kind: 'into', anchor: umbrella } })).targetKey!;
    await noggin.edit({ by: 'user', key: s1, status: 'in_progress' });
    const s2 = (await noggin.add({ by: 'user', title: 'Parallel threads', placement: { kind: 'into', anchor: umbrella } })).targetKey!;
    await noggin.edit({ by: 'user', key: s2, status: 'in_progress' });

    const proj = projectOrientation(noggin, projectTree(noggin));
    expect(proj.streams).toHaveLength(1);
    expect(proj.streams[0]!.anchorKey).toBe(umbrella);
    expect(proj.streams[0]!.now.map((n) => n.key).sort()).toEqual([s1, s2].sort());
  });

  it('ranks prerequisite bottlenecks, then ready items, then open drafts in backlog Next, flags stale Now & Paused, and supports explicit scopedKey', async () => {
    const noggin = await makeNoggin();
    const ready = (await noggin.add({ by: 'user', title: 'Update the changelog' })).targetKey!;
    const root = (await noggin.add({ by: 'user', title: 'Markdown plans' })).targetKey!;
    const phase = (await noggin.add({ by: 'user', title: 'Phase 0', placement: { kind: 'into', anchor: root } })).targetKey!;
    const blocker = (await noggin.add({ by: 'user', title: 'Implement parser', placement: { kind: 'into', anchor: phase } })).targetKey!;
    const w1 = (await noggin.add({ by: 'user', title: 'Tests', placement: { kind: 'into', anchor: phase } })).targetKey!;
    const w2 = (await noggin.add({ by: 'user', title: 'Wire provider', placement: { kind: 'into', anchor: phase } })).targetKey!;
    await noggin.edit({ by: 'user', key: w1, addPrerequisites: [blocker] });
    await noggin.edit({ by: 'user', key: w2, addPrerequisites: [blocker] });

    const draft = (await noggin.add({ by: 'user', title: 'Decide title ownership', status: 'draft', placement: { kind: 'into', anchor: root } })).targetKey!;

    // An in_progress root whose only open descendants are paused should NOT become an active stream;
    // its paused head lands in backlog Paused.
    const coMaint = (await noggin.add({ by: 'user', title: 'Agent co-maintenance' })).targetKey!;
    await noggin.edit({ by: 'user', key: coMaint, status: 'in_progress' });
    const pausedGroup = (await noggin.add({ by: 'user', title: 'Conditional follow-ups', placement: { kind: 'into', anchor: coMaint } })).targetKey!;
    await noggin.edit({ by: 'user', key: pausedGroup, paused: true });
    const pausedChild = (await noggin.add({ by: 'user', title: 'Revisit nudge', placement: { kind: 'into', anchor: pausedGroup } })).targetKey!;
    await noggin.edit({ by: 'user', key: pausedChild, paused: true });

    // A quiet active stream is marked stale after STALE_THRESHOLD_MS
    const quietActive = (await noggin.add({ by: 'user', title: 'Quiet thread' })).targetKey!;
    await noggin.edit({ by: 'user', key: quietActive, status: 'in_progress' });

    const futureNow = Date.now() + STALE_THRESHOLD_MS + 60_000;
    const proj = projectOrientation(noggin, projectTree(noggin), { now: futureNow });

    expect(proj.streams.map((s) => s.anchorKey)).toEqual([quietActive]);
    expect(proj.streams[0]!.stale).toBe(true);
    expect(proj.streams[0]!.now[0]!.stale).toBe(true);

    expect(proj.backlog.next.map((i) => i.key)).toEqual([blocker, ready, draft]);
    expect(proj.backlog.next[0]!.unblocks).toBe(2);
    expect(proj.backlog.next[0]!.ancestry).toEqual(['Markdown plans', 'Phase 0']);
    expect(formatAncestryEyebrow(proj.backlog.next[0]!.ancestry)).toBe('Markdown plans › Phase 0');
    expect(formatAncestryEyebrow(proj.backlog.next[0]!.ancestry, 1)).toBe('Phase 0');

    // Only the paused head shows in backlog Paused, with stale marker
    expect(proj.backlog.paused.map((i) => i.key)).toEqual([pausedGroup]);
    expect(proj.backlog.paused[0]!.ancestry).toEqual(['Agent co-maintenance']);
    expect(proj.backlog.paused[0]!.stale).toBe(true);

    // Explicit scoping to the paused container drills into its paused children
    const scopedPaused = projectOrientation(noggin, projectTree(noggin), {
      scopedKey: pausedGroup,
      now: futureNow,
    });
    expect(scopedPaused.scoped?.now).toHaveLength(0);
    expect(scopedPaused.scoped?.paused.map((i) => i.key)).toEqual([pausedChild]);
    expect(scopedPaused.scoped?.paused[0]!.ancestry).toEqual([]);

    // Explicit scoping to a nested node (Phase 0) filters to its subtree and strips its ancestry prefix
    const scopedToPhase = projectOrientation(noggin, projectTree(noggin), {
      scopedKey: phase,
      now: futureNow,
    });
    expect(scopedToPhase.scoped?.title).toBe('Phase 0');
    expect(scopedToPhase.scoped?.next.map((i) => i.key)).toEqual([blocker]);
    expect(scopedToPhase.scoped?.next[0]!.ancestry).toEqual([]);
  });

  it('deduplicates Recent to one row per item and filters by scopedKey and collaborators', async () => {
    const noggin = await makeNoggin();
    const a = (await noggin.add({ by: 'agent:copilot/a', title: 'Branch A' })).targetKey!;
    await noggin.edit({ by: 'agent:copilot/a', key: a, status: 'in_progress' });
    const aChild = (await noggin.add({ by: 'agent:copilot/a', title: 'Task A1', placement: { kind: 'into', anchor: a } })).targetKey!;
    await noggin.note({ by: 'agent:copilot/a', key: aChild, text: 'Note 1' });
    await noggin.done({ by: 'agent:copilot/a', key: aChild });

    const b = (await noggin.add({ by: 'agent:copilot/b', title: 'Branch B' })).targetKey!;
    await noggin.done({ by: 'agent:copilot/b', key: b });

    const all = projectOrientation(noggin, projectTree(noggin));
    expect(all.streams.map((s) => s.anchorKey)).toEqual([a, b]);
    const streamRecentKeys = all.streams[0]!.recent.map((r) => r.key);
    expect(new Set(streamRecentKeys).size).toBe(streamRecentKeys.length);
    expect(streamRecentKeys).toContain(aChild);
    expect(all.backlog.recent).toEqual([]);

    const scoped = projectOrientation(noggin, projectTree(noggin), { scopedKey: a });
    expect(scoped.scoped?.title).toBe('Branch A');
    expect(scoped.scoped?.now.map((n) => n.key)).toEqual([a]);
    expect(scoped.scoped?.recent.every((r) => r.rootKey === a)).toBe(true);

    const byB = projectOrientation(noggin, projectTree(noggin), {
      collaborator: collaboratorFilter(noggin, 'agent:copilot/b', new Set()),
    });
    expect(byB.streams.map((s) => s.anchorKey)).toEqual([b]);
    expect(byB.streams[0]!.recent.map((r) => r.key)).toEqual([b]);
  });

  it('formats compact ages, and recency buckets cleanly', async () => {
    const base = 1_700_000_000_000;
    expect(formatCompactAge(base - 20_000, base)).toBe('now');
    expect(formatCompactAge(base - 5 * 60_000, base)).toBe('5m');
    expect(formatCompactAge(base - 3 * 3600_000, base)).toBe('3h');
    expect(formatCompactAge(base - 4 * 86_400_000, base)).toBe('4d');
    expect(formatCompactAge(base - 21 * 86_400_000, base)).toBe('3w');

    const midnight = startOfLocalDay(base);
    expect(orientStreamRecency(midnight, base)).toBe('today');
    expect(orientStreamRecency(base, base)).toBe('today');
    expect(orientStreamRecency(midnight - 1, base)).toBe('yesterday');
    expect(orientStreamRecency(startOfLocalDay(base, 1), base)).toBe('yesterday');
    expect(orientStreamRecency(startOfLocalDay(base, 1) - 1, base)).toBe('recent');
    expect(orientStreamRecency(0, base)).toBe('recent');
  });

  it('prunes paused branches automatically when hidden and soft-gates unstarted children under waiting parents', async () => {
    const noggin = await makeNoggin();
    const activeRoot = (await noggin.add({ by: 'user', title: 'Active stream' })).targetKey!;
    await noggin.edit({ by: 'user', key: activeRoot, status: 'in_progress' });
    const pausedBranch = (await noggin.add({ by: 'user', title: 'Paused sub-branch', placement: { kind: 'into', anchor: activeRoot } })).targetKey!;
    await noggin.edit({ by: 'user', key: pausedBranch, paused: true });
    const activeUnderPaused = (await noggin.add({ by: 'user', title: 'Active under paused', placement: { kind: 'into', anchor: pausedBranch } })).targetKey!;
    await noggin.edit({ by: 'user', key: activeUnderPaused, status: 'in_progress' });
    const draftUnderPaused = (await noggin.add({ by: 'user', title: 'Draft under paused', status: 'draft', placement: { kind: 'into', anchor: pausedBranch } })).targetKey!;
    const doneUnderPaused = (await noggin.add({ by: 'user', title: 'Done under paused', placement: { kind: 'into', anchor: pausedBranch } })).targetKey!;
    await noggin.done({ by: 'user', key: doneUnderPaused });

    // Waiting soft-gate: unstarted child under a waiting parent stays out of Next,
    // while an explicitly in_progress child under a waiting parent surfaces as Active.
    const blocker = (await noggin.add({ by: 'user', title: 'Engine prerequisite' })).targetKey!;
    const waitingParent = (await noggin.add({ by: 'user', title: 'UI phase' })).targetKey!;
    await noggin.edit({ by: 'user', key: waitingParent, addPrerequisites: [blocker] });
    const gatedChild = (await noggin.add({ by: 'user', title: 'Gated UI detail', placement: { kind: 'into', anchor: waitingParent } })).targetKey!;
    const activePrepChild = (await noggin.add({ by: 'user', title: 'Active UI prep', placement: { kind: 'into', anchor: waitingParent } })).targetKey!;
    await noggin.edit({ by: 'user', key: activePrepChild, status: 'in_progress' });

    // Hiding paused automatically prunes pausedBranch and all descendants (including done).
    const hiddenPaused = projectOrientation(noggin, projectTree(noggin), {
      hiddenStates: ['paused'],
      now: Date.now() + 5_000,
    });
    const stream = hiddenPaused.streams.find((s) => s.anchorKey === activeRoot)!;
    expect(stream.now.map((n) => n.key)).toEqual([activeRoot]);
    expect(stream.next.map((i) => i.key)).not.toContain(draftUnderPaused);
    expect(stream.recent.map((i) => i.key)).not.toContain(activeUnderPaused);
    expect(stream.recent.map((i) => i.key)).not.toContain(draftUnderPaused);
    expect(stream.recent.map((i) => i.key)).not.toContain(doneUnderPaused);
    expect(hiddenPaused.backlog.next.map((i) => i.key)).not.toContain(draftUnderPaused);
    expect(hiddenPaused.backlog.recent.map((i) => i.key)).not.toContain(doneUnderPaused);

    // Gated child does not leak into Next; explicitly started prep child surfaces in a stream.
    const allNextKeys = [
      ...hiddenPaused.streams.flatMap((s) => s.next.map((i) => i.key)),
      ...hiddenPaused.backlog.next.map((i) => i.key),
    ];
    expect(allNextKeys).not.toContain(gatedChild);
    expect(hiddenPaused.streams.flatMap((s) => s.now.map((n) => n.key))).toContain(activePrepChild);
  });

  it('builds unified Left Margin Gutter rows preserving parent-child hierarchy, role ordering, and repeat suppression', async () => {
    const noggin = await makeNoggin();

    // Parent 1 (Now) -> Child 1.1 (Next): must remain parent/child (depth 0 -> depth 1) with gutter switching Now -> Next
    const userId = (await noggin.add({ by: 'user', title: 'User identity' })).targetKey!;
    await noggin.edit({ by: 'user', key: userId, status: 'in_progress' });
    const userDesign = (await noggin.add({ by: 'user', title: 'Design identity model', status: 'draft', placement: { kind: 'into', anchor: userId } })).targetKey!;

    const nodes1 = projectTree(noggin);
    const proj1 = projectOrientation(noggin, nodes1);
    const s = proj1.streams.find((st) => st.anchorKey === userId)!;
    const streamRows = buildOrientGutterRows({
      nodes: nodes1,
      now: s.now,
      next: s.next,
      waiting: s.waiting,
      recent: s.recent,
      paused: s.paused,
      scopedKey: s.anchorKey,
    });
    expect(streamRows.map((r) => ({ key: r.item?.key, depth: r.depth, role: r.role, gutter: r.gutterRole }))).toEqual([
      { key: userId, depth: 0, role: 'now', gutter: 'now' },
      { key: userDesign, depth: 1, role: 'next', gutter: 'next' },
    ]);
    expect(streamRows[0]!.hasChildren).toBe(true);
    expect(streamRows[1]!.isLastChild).toBe(true);

    // Mixed backlog branches in arbitrary outline order (Paused -> Recent -> Mixed Next+Recent -> Pure Next -> Waiting):
    // must sort roots as Pure Next -> Mixed Next+Recent -> Waiting -> Pure Recent -> Paused and suppress duplicate gutter labels.
    const noggin2 = await makeNoggin();
    const pausedRoot = (await noggin2.add({ by: 'user', title: 'Paused project' })).targetKey!;
    await noggin2.edit({ by: 'user', key: pausedRoot, paused: true });

    const doneRoot = (await noggin2.add({ by: 'user', title: 'Shipped win' })).targetKey!;
    await noggin2.done({ by: 'user', key: doneRoot });

    const mixedRoot = (await noggin2.add({ by: 'user', title: 'Mixed initiative' })).targetKey!;
    const mixedDraft = (await noggin2.add({ by: 'user', title: 'Draft idea', status: 'draft', placement: { kind: 'into', anchor: mixedRoot } })).targetKey!;
    const mixedDone = (await noggin2.add({ by: 'user', title: 'Shipped subitem', placement: { kind: 'into', anchor: mixedRoot } })).targetKey!;
    await noggin2.done({ by: 'user', key: mixedDone });

    const blockerRoot = (await noggin2.add({ by: 'user', title: 'Core blocker' })).targetKey!;
    const blockerWaiter = (await noggin2.add({ by: 'user', title: 'Blocked task' })).targetKey!;
    await noggin2.edit({ by: 'user', key: blockerWaiter, addPrerequisites: [blockerRoot] });

    const nodes2 = projectTree(noggin2);
    // Late enough that the finished work is no longer listed as streams.
    const proj2 = projectOrientation(noggin2, nodes2, { now: Date.now() + 3 * 86_400_000 });
    const backlogRows = buildOrientGutterRows({
      nodes: nodes2,
      now: [],
      next: proj2.backlog.next,
      waiting: proj2.backlog.waiting,
      recent: proj2.backlog.recent,
      paused: proj2.backlog.paused,
      scopedKey: null,
    });

    expect(backlogRows.map((r) => ({
      kind: r.kind,
      key: r.item?.key ?? r.chain?.[0]?.key,
      depth: r.depth,
      role: r.role,
      gutter: r.gutterRole,
    }))).toEqual([
      { kind: 'member', key: blockerRoot, depth: 0, role: 'next', gutter: 'next' },
      { kind: 'scaffold', key: mixedRoot, depth: 0, role: null, gutter: null },
      { kind: 'member', key: mixedDraft, depth: 1, role: 'next', gutter: null },
      { kind: 'member', key: mixedDone, depth: 1, role: 'recent', gutter: 'recent' },
      { kind: 'member', key: blockerWaiter, depth: 0, role: 'waiting', gutter: 'waiting' },
      { kind: 'member', key: doneRoot, depth: 0, role: 'recent', gutter: 'recent' },
      { kind: 'member', key: pausedRoot, depth: 0, role: 'paused', gutter: 'paused' },
    ]);
  });

  it('replaces a collapsed role with one row in place, keeping parents of visible items and the order of the rest', async () => {
    const noggin = await makeNoggin();
    const add = async (title: string, into?: string) =>
      (await noggin.add({ by: 'user', title, ...(into ? { placement: { kind: 'into' as const, anchor: into } } : {}) })).targetKey!;
    const root = await add('Root');
    const active = await add('Active parent', root);
    const next1 = await add('Next 1', active);
    const next2 = await add('Next 2', active);
    const doneChild = await add('Done child', active);
    const paused = await add('Paused', root);
    await noggin.edit({ by: 'user', key: active, status: 'in_progress' });
    await noggin.done({ by: 'user', key: doneChild });
    await noggin.edit({ by: 'user', key: paused, paused: true });

    const nodes = projectTree(noggin);
    const stage = projectOrientation(noggin, nodes, { scopedKey: root }).scoped!;
    const rowsWith = (...collapsed: OrientRole[]) => buildOrientGutterRows({
      nodes,
      now: stage.now,
      next: stage.next,
      waiting: stage.waiting,
      recent: stage.recent,
      paused: stage.paused,
      scopedKey: null,
      collapsedRoles: new Set(collapsed),
    }).map((r) => [r.kind, r.item?.key ?? r.chain?.map((c) => c.key).join('>') ?? r.role, r.depth, r.gutterRole]);

    expect(rowsWith()).toEqual([
      ['scaffold', root, 0, null],
      ['member', active, 1, 'now'],
      ['member', next1, 2, 'next'],
      ['member', next2, 2, null],
      ['member', doneChild, 2, 'recent'],
      ['member', paused, 1, 'paused'],
    ]);
    // A nested group collapses where it was, not at the end of the tree.
    expect(rowsWith('next')).toEqual([
      ['scaffold', root, 0, null],
      ['member', active, 1, 'now'],
      ['collapsed', 'next', 2, 'next'],
      ['member', doneChild, 2, 'recent'],
      ['member', paused, 1, 'paused'],
    ]);
    // A collapsed item with visible children stays as a dimmed parent.
    expect(rowsWith('now')).toEqual([
      ['scaffold', root, 0, null],
      ['collapsed', 'now', 1, 'now'],
      ['scaffold', active, 1, null],
      ['member', next1, 2, 'next'],
      ['member', next2, 2, null],
      ['member', doneChild, 2, 'recent'],
      ['member', paused, 1, 'paused'],
    ]);
    expect(rowsWith('now', 'next', 'recent', 'paused')).toEqual([
      ['collapsed', 'now', 0, 'now'],
      ['collapsed', 'next', 0, 'next'],
      ['collapsed', 'recent', 0, 'recent'],
      ['collapsed', 'paused', 0, 'paused'],
    ]);

    // The line under Root runs past Active parent's children to reach Paused.
    const nested = buildOrientGutterRows({ nodes, ...stage, scopedKey: null }).find((r) => r.item?.key === next1)!;
    expect(nested.continues[0]).toBe(true);
  });
});
