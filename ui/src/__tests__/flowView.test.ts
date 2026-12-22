import { describe, it, expect } from 'vitest';
import { buildFlowForest, canChangeToGroup, flowRowIds, type FlowNode } from '../internal/flowView';
import type { NogginNode } from '../types';

function item(key: string, path: string, extra: Partial<NogginNode> = {}, children: NogginNode[] = []): NogginNode {
  return { id: key, key, path, title: key, status: 'pending', noteCount: 0, children, ...extra };
}

// 1 in progress      2 paused             3 ready
//   1.1 done           2.1 in progress      3.1 link to 1.2
//   1.2 waiting        2.2 done
function tree(): NogginNode[] {
  return [
    item('plan', '1', { status: 'in_progress' }, [
      item('draft', '1.1', { status: 'done' }),
      item('review', '1.2', { waiting: true }),
    ]),
    item('parked', '2', { paused: true }, [
      item('sub', '2.1', { status: 'in_progress' }),
      item('finished', '2.2', { status: 'done' }),
    ]),
    item('idea', '3', {}, [
      item('link', '3.1', { title: 'review', waiting: true, linkTo: 'review' }),
    ]),
  ];
}

/** Each group as `count: rows`, context rows marked with `~`. */
function outline(forest: FlowNode[]): Record<string, string> {
  const rows = (list: FlowNode[]): string[] =>
    list.flatMap((n) => [n.path + (n.flow.role === 'context' ? '~' : ''), ...rows(n.children)]);
  return Object.fromEntries(forest.map((g) => [g.flow.group, `${g.flow.count}: ${rows(g.children).join(' ')}`]));
}

describe('buildFlowForest', () => {
  it('applies hard-shelf branch semantics to paused/archived (head-only, no leaked descendants) and soft-gate semantics to waiting', () => {
    expect(outline(buildFlowForest(tree(), new Set()))).toEqual({
      draft: '0: ',
      ready: '1: 3',
      in_progress: '1: 1',
      done: '1: 1~ 1.1',
      paused: '1: 2',
      waiting: '1: 1~ 1.2 3~ 3.1',
      archived: '0: ',
    });

    // Waiting soft-gate: ready/draft children stay out of Ready/Draft, while
    // explicitly in_progress and done children still surface.
    const waitingTree = [
      item('gate', '1', { waiting: true }, [
        item('gated-ready', '1.1', { status: 'pending' }),
        item('gated-draft', '1.2', { status: 'draft' }),
        item('prep-active', '1.3', { status: 'in_progress' }),
        item('prep-done', '1.4', { status: 'done' }),
      ]),
    ];
    expect(outline(buildFlowForest(waitingTree, new Set()))).toEqual({
      draft: '0: ',
      ready: '0: ',
      in_progress: '1: 1~ 1.3',
      done: '1: 1~ 1.4',
      paused: '0: ',
      waiting: '1: 1',
      archived: '0: ',
    });
  });

  it('omits hidden groups and prunes paused/archived branches automatically when hidden', () => {
    const groups = buildFlowForest(tree(), new Set(['done', 'ready', 'archived'])).map((g) => g.flow.group);
    expect(groups).toEqual(['draft', 'in_progress', 'paused', 'waiting']);

    // Hiding paused automatically hides 2 and all of its descendants across every group.
    expect(outline(buildFlowForest(tree(), ['paused']))).toEqual({
      draft: '0: ',
      ready: '1: 3',
      in_progress: '1: 1',
      done: '1: 1~ 1.1',
      waiting: '1: 1~ 1.2 3~ 3.1',
      archived: '0: ',
    });
  });

  it('keeps archived items under a paused parent shelved behind the paused head', () => {
    const nodes = [
      item('parked', '1', { paused: true }, [
        item('shelved', '1.1', { status: 'draft', archived: true }),
      ]),
    ];
    expect(outline(buildFlowForest(nodes, new Set()))).toMatchObject({
      paused: '1: 1',
      archived: '0: ',
      draft: '0: ',
    });
  });
});

describe('canChangeToGroup', () => {
  const ready = { group: 'ready' as const, blocked: false };
  const groups = ['draft', 'ready', 'in_progress', 'done', 'paused', 'waiting', 'archived'] as const;
  const allowed = (from: Parameters<typeof canChangeToGroup>[0]) => groups.filter((g) => canChangeToGroup(from, g));

  it('allows a state drop only where the state change puts the item in that group', () => {
    expect(allowed(ready)).toEqual(['draft', 'in_progress', 'done', 'paused', 'archived']);
    // Unfinished prerequisites make it Waiting rather than Ready.
    expect(allowed({ group: 'done', blocked: true })).toEqual(['draft', 'in_progress', 'paused', 'archived']);
  });
});

describe('flowRowIds', () => {
  it('maps each canonical row id to its member row, else its first context row', () => {
    const ids = flowRowIds(buildFlowForest(tree(), new Set()));
    expect(ids.get('parked')).toBe('paused|parked');
    expect(ids.get('link')).toBe('waiting|link');
    expect(flowRowIds(buildFlowForest(tree(), new Set(['in_progress']))).get('plan')).toBe('done|plan');
  });
});
