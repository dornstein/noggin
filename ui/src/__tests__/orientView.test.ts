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

    const proj = projectOrientation(noggin, projectTree(noggin), { now: Date.now() + 5_000 });
    expect(proj.now).toHaveLength(1);
    expect(proj.now[0]!.key).toBe(root);
    // 1 done out of 3 non-archived descendants (doneChild, mid, leaf) => 33%
    expect(proj.now[0]!.pctDone).toBe(33);
    // Focal leaf skips intermediate in_progress parent `mid`
    expect(proj.now[0]!.children.map((c) => c.key)).toEqual([leaf]);
    expect(proj.now[0]!.children[0]!.notePreview).toBe('First real line');
  });

  it('ranks prerequisite bottlenecks, open drafts, and paused leaves in Up next with ancestry', async () => {
    const noggin = await makeNoggin();
    const root = (await noggin.add({ by: 'user', title: 'Markdown plans' })).targetKey!;
    const phase = (await noggin.add({ by: 'user', title: 'Phase 0', placement: { kind: 'into', anchor: root } })).targetKey!;
    const blocker = (await noggin.add({ by: 'user', title: 'Implement parser', placement: { kind: 'into', anchor: phase } })).targetKey!;
    const w1 = (await noggin.add({ by: 'user', title: 'Tests', placement: { kind: 'into', anchor: phase } })).targetKey!;
    const w2 = (await noggin.add({ by: 'user', title: 'Wire provider', placement: { kind: 'into', anchor: phase } })).targetKey!;
    await noggin.edit({ by: 'user', key: w1, addPrerequisites: [blocker] });
    await noggin.edit({ by: 'user', key: w2, addPrerequisites: [blocker] });

    const draft = (await noggin.add({ by: 'user', title: 'Decide title ownership', status: 'draft', placement: { kind: 'into', anchor: root } })).targetKey!;
    const paused = (await noggin.add({ by: 'user', title: 'Revisit nudge', placement: { kind: 'into', anchor: root } })).targetKey!;
    await noggin.edit({ by: 'user', key: paused, paused: true });

    const proj = projectOrientation(noggin, projectTree(noggin), {
      now: Date.now() + STALE_THRESHOLD_MS + 60_000,
    });

    expect(proj.upNext.map((i) => i.key)).toEqual([blocker, draft, paused]);
    expect(proj.upNext[0]!.unblocks).toBe(2);
    expect(proj.upNext[0]!.ancestry).toEqual(['Markdown plans', 'Phase 0']);
    expect(proj.upNext[2]!.stale).toBe(true);
    expect(formatAncestryEyebrow(proj.upNext[0]!.ancestry, null)).toBe('Markdown plans › Phase 0');
    expect(formatAncestryEyebrow(proj.upNext[0]!.ancestry, root)).toBe('Phase 0');
  });

  it('deduplicates Recent to one row per item and filters by scopedRootKey and collaborators', async () => {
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

    const scoped = projectOrientation(noggin, projectTree(noggin), { scopedRootKey: a });
    expect(scoped.scopedRootTitle).toBe('Branch A');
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
});
