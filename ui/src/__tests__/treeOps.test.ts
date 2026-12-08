// Path helpers — exhaustive tests for the small algebra over
// `NogginNode[]` forests used by the gesture executor and the tree
// component. Imports directly from the source so any drift is caught
// here rather than at a much later integration boundary.

import { describe, it, expect } from 'vitest';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import {
  findByPath,
  siblingsOf,
  parentOf,
  prevSibling,
  nextSibling,
  firstSibling,
  lastSibling,
  projectTree,
  nodeIdAtPath,
  pathNear,
  detailsItemAt,
} from '../treeOps';
import type { NogginNode } from '../types';

function node(key: string, path: string, title: string, children: NogginNode[] = []): NogginNode {
  return { id: key, key, path, title, status: 'pending', noteCount: 0, children };
}

const SAMPLE: NogginNode[] = [
  node('r1', '1', 'A', [
    node('r1c1', '1.1', 'A.1'),
    node('r1c2', '1.2', 'A.2', [
      node('r1c2g1', '1.2.1', 'A.2.1'),
    ]),
    node('r1c3', '1.3', 'A.3'),
  ]),
  node('r2', '2', 'B'),
  node('r3', '3', 'C'),
];

describe('treeOps path helpers', () => {
  it('findByPath returns the right node at any depth', () => {
    expect(findByPath(SAMPLE, '1')?.title).toBe('A');
    expect(findByPath(SAMPLE, '1.2')?.title).toBe('A.2');
    expect(findByPath(SAMPLE, '1.2.1')?.title).toBe('A.2.1');
    expect(findByPath(SAMPLE, '3')?.title).toBe('C');
    expect(findByPath(SAMPLE, '9')).toBeNull();
  });

  it('siblingsOf returns the sibling list at the right depth', () => {
    expect(siblingsOf(SAMPLE, '1')).toHaveLength(3);    // roots
    expect(siblingsOf(SAMPLE, '1.2')).toHaveLength(3);  // A's children
    expect(siblingsOf(SAMPLE, '1.2.1')).toHaveLength(1); // A.2's children
  });

  it('parentOf returns null for roots and parent for deeper paths', () => {
    expect(parentOf(SAMPLE, '1')).toBeNull();
    expect(parentOf(SAMPLE, '1.2')?.title).toBe('A');
    expect(parentOf(SAMPLE, '1.2.1')?.title).toBe('A.2');
  });

  it('prev/nextSibling respect edges', () => {
    expect(prevSibling(SAMPLE, '1')).toBeNull();
    expect(nextSibling(SAMPLE, '3')).toBeNull();
    expect(prevSibling(SAMPLE, '2')?.title).toBe('A');
    expect(nextSibling(SAMPLE, '2')?.title).toBe('C');
    expect(prevSibling(SAMPLE, '1.2')?.title).toBe('A.1');
    expect(nextSibling(SAMPLE, '1.2')?.title).toBe('A.3');
  });

  it('first/lastSibling on a path in a single-child group returns the same node', () => {
    expect(firstSibling(SAMPLE, '1.2.1')?.path).toBe('1.2.1');
    expect(lastSibling(SAMPLE, '1.2.1')?.path).toBe('1.2.1');
  });

  it('first/lastSibling on multi-child group returns extremes', () => {
    expect(firstSibling(SAMPLE, '1.2')?.path).toBe('1.1');
    expect(lastSibling(SAMPLE, '1.2')?.path).toBe('1.3');
    expect(firstSibling(SAMPLE, '2')?.path).toBe('1');
    expect(lastSibling(SAMPLE, '2')?.path).toBe('3');
  });
});

describe('projectTree with links', () => {
  const TS = '2026-01-01T00:00:00.000Z';
  const item = (key: string, parentKey: string | null, title: string) =>
    ({ key, parentKey, title, status: 'pending' as const, createdAt: TS, history: [] });
  // A        1
  //   A.1    1.1
  //     A.1.1 1.1.1
  // B        2
  //   -> A.1 2.1   (shows A.1.1 under it at 2.1.1)
  const open = () => openMemoryNoggin({
    initialDocument: {
      schemaVersion: 1,
      items: [
        item('a', null, 'A'), item('a1', 'a', 'A.1'), item('a11', 'a1', 'A.1.1'),
        item('b', null, 'B'), { key: 'l', parentKey: 'b', linkTo: 'a1' },
      ],
    },
  });

  it('shows the linked item\'s descendants under the link, as the same items with their own row ids', async () => {
    const n = await open();
    const nodes = projectTree(n);
    const link = findByPath(nodes, '2.1')!;
    expect(link.linkTo).toBe('a1');
    const under = findByPath(nodes, '2.1.1')!;
    expect(under.key).toBe('a11');
    expect(under.title).toBe('A.1.1');
    expect(under.id).toBe('l>a11');
    expect(findByPath(nodes, '1.1.1')!.id).toBe('a11');
  });

  it('nodeIdAtPath matches the projection', async () => {
    const n = await open();
    expect(nodeIdAtPath(n, '2.1.1')).toBe('l>a11');
    expect(nodeIdAtPath(n, '1.1.1')).toBe('a11');
    expect(nodeIdAtPath(n, '2.9')).toBeNull();
  });

  it('pathNear prefers the row near the one acted from', async () => {
    const n = await open();
    expect(pathNear(n, 'a11', '2.1.1')).toBe('2.1.1');
    expect(pathNear(n, 'a11', '2.1')).toBe('2.1.1');
    expect(pathNear(n, 'a11', '1.1')).toBe('1.1.1');
    expect(pathNear(n, 'a11', null)).toBe('1.1.1');
    expect(pathNear(n, 'l', '2.1.1')).toBe('2.1');
  });

  it('detailsItemAt keeps the row\'s own key and path, and names a link\'s item', async () => {
    const n = await open();
    const nodes = projectTree(n);
    expect(detailsItemAt(n, nodes, 'l')).toMatchObject({
      key: 'l', path: '2.1', title: 'A.1',
      linkTo: { key: 'a1', path: '1.1' },
      linkedFrom: [],
    });
    expect(detailsItemAt(n, nodes, 'a1')!.linkedFrom).toEqual([{ key: 'l', path: '2.1', parentTitle: 'B' }]);
    const under = detailsItemAt(n, nodes, 'l>a11')!;
    expect(under).toMatchObject({ key: 'a11', path: '2.1.1', title: 'A.1.1' });
    expect(under.linkTo).toBeUndefined();
    expect(detailsItemAt(n, nodes, 'missing')).toBeNull();
  });

  it('detailsItemAt gives a link the last change of the item it shows', async () => {
    const n = await open();
    await n.note({ by: 'agent:copilot/s1', key: 'a1', text: 'x' });
    const linked = detailsItemAt(n, projectTree(n), 'l')!;
    expect(linked.lastChangedBy).toBe('agent:copilot/s1');
    expect(linked.lastChangedAt).toEqual(expect.any(String));
  });

  it('stops expanding a link that loops back on itself instead of hanging', async () => {
    const n = await open();
    // The engine rejects this loop, so hand projectTree the raw entries:
    // a link under A.1.1 back to A.1.
    const items = [...n.items, { key: 'l2', parentKey: 'a11', linkTo: 'a1' }];
    const nodes = projectTree({ items } as unknown as Parameters<typeof projectTree>[0]);
    expect(findByPath(nodes, '2.1.1.1')?.linkTo).toBe('a1');
    expect(findByPath(nodes, '2.1.1.1')!.children).toEqual([]);
  });
});

describe('projectTree with prerequisites', () => {
  const TS = '2026-01-01T00:00:00.000Z';
  // A   1  after [B]
  // B   2  after [C]
  // C   3
  // ->A 4
  const open = () => openMemoryNoggin({
    initialDocument: {
      schemaVersion: 1,
      items: [
        { key: 'a', parentKey: null, title: 'A', status: 'pending', createdAt: TS, history: [], after: ['b'] },
        { key: 'b', parentKey: null, title: 'B', status: 'pending', createdAt: TS, history: [], after: ['c'] },
        { key: 'c', parentKey: null, title: 'C', status: 'pending', createdAt: TS, history: [] },
        { key: 'l', parentKey: null, linkTo: 'a' },
      ],
    },
  });

  it('marks items (and links to them) waiting while a prerequisite is open', async () => {
    const n = await open();
    const waiting = () => projectTree(n).map((r) => `${r.title}${r.waiting ? ' waiting' : ''}`);
    expect(waiting()).toEqual(['A waiting', 'B waiting', 'C', 'A waiting']);
    await n.edit({ by: 'test', key: 'c', status: 'done' });
    expect(waiting()).toEqual(['A waiting', 'B', 'C', 'A waiting']);
    await n.edit({ by: 'test', key: 'b', status: 'done' });
    expect(waiting()).toEqual(['A', 'B', 'C', 'A']);
  });

  it('detailsItemAt lists the item\'s prerequisites and the items waiting on it, with their own state', async () => {
    const n = await open();
    const nodes = projectTree(n);
    const expected = [{ key: 'b', path: '2', title: 'B', status: 'pending', waiting: true }];
    expect(detailsItemAt(n, nodes, 'a')).toMatchObject({ waiting: true, prerequisites: expected });
    expect(detailsItemAt(n, nodes, 'l')).toMatchObject({ key: 'l', waiting: true, prerequisites: expected });
    expect(detailsItemAt(n, nodes, 'c')!.prerequisites).toBeUndefined();
    expect(detailsItemAt(n, nodes, 'c')!.prerequisiteFor).toMatchObject([{ key: 'b', path: '2', title: 'B' }]);
    expect(detailsItemAt(n, nodes, 'a')!.prerequisiteFor).toBeUndefined();
  });
});
