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
  it('groups items by state, with a paused item holding its unfinished subtree', () => {
    expect(outline(buildFlowForest(tree(), new Set()))).toEqual({
      ready: '1: 3',
      in_progress: '1: 1',
      done: '2: 1~ 1.1 2~ 2.2',
      paused: '2: 2 2.1',
      waiting: '1: 1~ 1.2 3~ 3.1',
    });
  });

  it('omits hidden groups', () => {
    const groups = buildFlowForest(tree(), new Set(['done', 'ready'])).map((g) => g.flow.group);
    expect(groups).toEqual(['in_progress', 'paused', 'waiting']);
  });
});

describe('canChangeToGroup', () => {
  const ready = { group: 'ready' as const, held: false, blocked: false };
  const groups = ['ready', 'in_progress', 'done', 'paused', 'waiting'] as const;
  const allowed = (from: Parameters<typeof canChangeToGroup>[0]) => groups.filter((g) => canChangeToGroup(from, g));

  it('allows a state drop only where the state change puts the item in that group', () => {
    expect(allowed(ready)).toEqual(['in_progress', 'done', 'paused']);
    // A paused ancestor keeps it in Paused unless it's done.
    expect(allowed({ group: 'paused', held: true, blocked: false })).toEqual(['done']);
    // Unfinished prerequisites make it Waiting rather than Ready.
    expect(allowed({ group: 'done', held: false, blocked: true })).toEqual(['in_progress', 'paused']);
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
