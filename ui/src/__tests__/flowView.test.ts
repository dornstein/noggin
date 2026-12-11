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
  it('groups items strictly by their own state', () => {
    expect(outline(buildFlowForest(tree(), new Set()))).toEqual({
      draft: '0: ',
      ready: '1: 3',
      in_progress: '2: 1 2~ 2.1',
      done: '2: 1~ 1.1 2~ 2.2',
      paused: '1: 2',
      waiting: '1: 1~ 1.2 3~ 3.1',
      archived: '0: ',
    });
  });

  it('omits hidden groups and prunes entire subtrees for :branch hides across all groups', () => {
    const groups = buildFlowForest(tree(), new Set(['done', 'ready', 'archived'])).map((g) => g.flow.group);
    expect(groups).toEqual(['draft', 'in_progress', 'paused', 'waiting']);

    // Hiding paused as a branch hides 2, 2.1 (in_progress), and 2.2 (done) across every group.
    expect(outline(buildFlowForest(tree(), ['paused:branch']))).toEqual({
      draft: '0: ',
      ready: '1: 3',
      in_progress: '1: 1',
      done: '1: 1~ 1.1',
      waiting: '1: 1~ 1.2 3~ 3.1',
      archived: '0: ',
    });
  });

  it('places archived items in Archived even under a paused parent', () => {
    const nodes = [
      item('parked', '1', { paused: true }, [
        item('shelved', '1.1', { status: 'draft', archived: true }),
      ]),
    ];
    expect(outline(buildFlowForest(nodes, new Set()))).toMatchObject({
      paused: '1: 1',
      archived: '1: 1~ 1.1',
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
