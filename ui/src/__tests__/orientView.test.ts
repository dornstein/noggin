import { afterEach, describe, expect, it } from 'vitest';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import type { Noggin } from '@noggin/engine';
import { projectTree } from '../treeOps';
import {
  formatAncestryEyebrow,
  formatCompactAge,
  latestNoteFirstLine,
  projectOrientation,
  STALE_THRESHOLD_MS,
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
  it('groups active top-level items with focal leaves, literal first-line notes, and completion progress', async () => {
    const noggin = await makeNoggin();
    const root = (await noggin.add({ by: 'user', title: 'Markdown plans' })).targetKey!;
    await noggin.edit({ by: 'user', key: root, status: 'in_progress' });
    const doneChild = (await noggin.add({ by: 'user', title: 'Write spec', placement: { kind: 'into', anchor: root } })).targetKey!;
    await noggin.done({ by: 'user', key: doneChild });
    const mid = (await noggin.add({ by: 'user', title: 'Phase 0', placement: { kind: 'into', anchor: root } })).targetKey!;
    await noggin.edit({ by: 'user', key: mid, status: 'in_progress' });
    const leaf = (await noggin.add({ by: 'agent:copilot/s1', title: 'Parser spike', placement: { kind: 'into', anchor: mid } })).targetKey!;
    await noggin.edit({ by: 'agent:copilot/s1', key: leaf, status: 'in_progress' });
    await noggin.note({ by: 'agent:copilot/s1', key: leaf, text: 'Older note' });
    await noggin.note({ by: 'agent:copilot/s1', key: leaf, text: '\n  First real line\nSecond line' });

    const doneRoot = (await noggin.add({ by: 'user', title: 'Completed stream' })).targetKey!;
    await noggin.done({ by: 'user', key: doneRoot });

    const leafRoot = (await noggin.add({ by: 'user', title: 'Single active item' })).targetKey!;
    await noggin.edit({ by: 'user', key: leafRoot, status: 'in_progress' });

    const zeroChildRoot = (await noggin.add({ by: 'user', title: 'Fresh epic' })).targetKey!;
    await noggin.edit({ by: 'user', key: zeroChildRoot, status: 'in_progress' });
    await noggin.add({ by: 'user', title: 'Not started yet', placement: { kind: 'into', anchor: zeroChildRoot } });

    const proj = projectOrientation(noggin, projectTree(noggin), { now: Date.now() + 5_000 });
    expect(proj.now).toHaveLength(3);
    const rootBranch = proj.now.find((b) => b.key === root)!;
    // 1 done out of 3 non-archived descendants (doneChild, mid, leaf) => 33%
    expect(rootBranch.pctDone).toBe(33);
    // Focal leaf skips intermediate in_progress parent `mid`
    expect(rootBranch.children.map((c) => c.key)).toEqual([leaf]);
    expect(rootBranch.children[0]!.notePreview).toBe('First real line');
    // Both leaf items and 0%-done branches report 0% so every Now row shows the completion bar
    expect(proj.now.find((b) => b.key === leafRoot)!.pctDone).toBe(0);
    expect(proj.now.find((b) => b.key === zeroChildRoot)!.pctDone).toBe(0);
  });

  it('ranks prerequisite bottlenecks and open drafts in Up next, and places paused heads in Paused', async () => {
    const noggin = await makeNoggin();
    const root = (await noggin.add({ by: 'user', title: 'Markdown plans' })).targetKey!;
    const phase = (await noggin.add({ by: 'user', title: 'Phase 0', placement: { kind: 'into', anchor: root } })).targetKey!;
    const blocker = (await noggin.add({ by: 'user', title: 'Implement parser', placement: { kind: 'into', anchor: phase } })).targetKey!;
    const w1 = (await noggin.add({ by: 'user', title: 'Tests', placement: { kind: 'into', anchor: phase } })).targetKey!;
    const w2 = (await noggin.add({ by: 'user', title: 'Wire provider', placement: { kind: 'into', anchor: phase } })).targetKey!;
    await noggin.edit({ by: 'user', key: w1, addPrerequisites: [blocker] });
    await noggin.edit({ by: 'user', key: w2, addPrerequisites: [blocker] });

    const draft = (await noggin.add({ by: 'user', title: 'Decide title ownership', status: 'draft', placement: { kind: 'into', anchor: root } })).targetKey!;

    // An in_progress root whose only open descendants are paused should stay out of Now,
    // surfacing only the paused head in Paused (not every paused child underneath it).
    const coMaint = (await noggin.add({ by: 'user', title: 'Agent co-maintenance' })).targetKey!;
    await noggin.edit({ by: 'user', key: coMaint, status: 'in_progress' });
    const pausedGroup = (await noggin.add({ by: 'user', title: 'Conditional follow-ups', placement: { kind: 'into', anchor: coMaint } })).targetKey!;
    await noggin.edit({ by: 'user', key: pausedGroup, paused: true });
    const pausedChild = (await noggin.add({ by: 'user', title: 'Revisit nudge', placement: { kind: 'into', anchor: pausedGroup } })).targetKey!;
    await noggin.edit({ by: 'user', key: pausedChild, paused: true });

    const proj = projectOrientation(noggin, projectTree(noggin), {
      now: Date.now() + STALE_THRESHOLD_MS + 60_000,
    });

    expect(proj.now.map((b) => b.key)).not.toContain(coMaint);
    expect(proj.upNext.map((i) => i.key)).toEqual([blocker, draft]);
    expect(proj.upNext[0]!.unblocks).toBe(2);
    expect(proj.upNext[0]!.ancestry).toEqual(['Markdown plans', 'Phase 0']);
    expect(formatAncestryEyebrow(proj.upNext[0]!.ancestry)).toBe('Markdown plans › Phase 0');
    expect(formatAncestryEyebrow(proj.upNext[0]!.ancestry, 1)).toBe('Phase 0');

    // Only the paused head shows in Paused, with ancestry and stale marker
    expect(proj.paused.map((i) => i.key)).toEqual([pausedGroup]);
    expect(proj.paused[0]!.ancestry).toEqual(['Agent co-maintenance']);
    expect(proj.paused[0]!.stale).toBe(true);

    // Scoping to the paused container drills into its paused children
    const scopedPaused = projectOrientation(noggin, projectTree(noggin), {
      scopedKey: pausedGroup,
      now: Date.now() + STALE_THRESHOLD_MS + 60_000,
    });
    expect(scopedPaused.now).toHaveLength(0);
    expect(scopedPaused.paused.map((i) => i.key)).toEqual([pausedChild]);
    expect(scopedPaused.paused[0]!.ancestry).toEqual([]);

    // Scoping to a nested node (Phase 0) filters to its subtree and strips its ancestry prefix
    const scopedToPhase = projectOrientation(noggin, projectTree(noggin), {
      scopedKey: phase,
      now: Date.now() + STALE_THRESHOLD_MS + 60_000,
    });
    expect(scopedToPhase.scopedTitle).toBe('Phase 0');
    expect(scopedToPhase.upNext.map((i) => i.key)).toEqual([blocker]);
    expect(scopedToPhase.upNext[0]!.ancestry).toEqual([]);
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
    const recentKeys = all.recent.map((r) => r.key);
    expect(new Set(recentKeys).size).toBe(recentKeys.length);
    expect(recentKeys).toContain(aChild);
    expect(recentKeys).toContain(b);

    const scoped = projectOrientation(noggin, projectTree(noggin), { scopedKey: a });
    expect(scoped.scopedTitle).toBe('Branch A');
    expect(scoped.now.map((n) => n.key)).toEqual([a]);
    expect(scoped.recent.every((r) => r.rootKey === a)).toBe(true);

    const byB = projectOrientation(noggin, projectTree(noggin), {
      selectedCollaborators: new Set(['agent:copilot/b']),
    });
    expect(byB.now).toHaveLength(0);
    expect(byB.recent.map((r) => r.key)).toEqual([b]);
  });

  it('formats compact ages and latestNoteFirstLine cleanly', async () => {
    const base = 1_700_000_000_000;
    expect(formatCompactAge(base - 20_000, base)).toBe('now');
    expect(formatCompactAge(base - 5 * 60_000, base)).toBe('5m');
    expect(formatCompactAge(base - 3 * 3600_000, base)).toBe('3h');
    expect(formatCompactAge(base - 4 * 86_400_000, base)).toBe('4d');
    expect(formatCompactAge(base - 21 * 86_400_000, base)).toBe('3w');
    expect(latestNoteFirstLine(undefined)).toBeNull();
  });

  it('prunes entire subtrees for :branch hides across Now, Up next, Paused, and Recent', async () => {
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

    // Item-only paused hide leaves children visible by their own states.
    const itemOnly = projectOrientation(noggin, projectTree(noggin), {
      hiddenStates: ['paused'],
      now: Date.now() + 5_000,
    });
    expect(itemOnly.upNext.map((i) => i.key)).toContain(draftUnderPaused);
    expect(itemOnly.recent.map((i) => i.key)).toContain(doneUnderPaused);

    // Branch hide prunes pausedBranch and all descendants (including done) across every section.
    const branchHidden = projectOrientation(noggin, projectTree(noggin), {
      hiddenStates: ['paused:branch'],
      now: Date.now() + 5_000,
    });
    expect(branchHidden.now.find((b) => b.key === activeRoot)?.children).toEqual([]);
    expect(branchHidden.upNext.map((i) => i.key)).not.toContain(draftUnderPaused);
    expect(branchHidden.recent.map((i) => i.key)).not.toContain(activeUnderPaused);
    expect(branchHidden.recent.map((i) => i.key)).not.toContain(draftUnderPaused);
    expect(branchHidden.recent.map((i) => i.key)).not.toContain(doneUnderPaused);
  });
});
