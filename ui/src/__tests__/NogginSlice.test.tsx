import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { NogginNode } from '../types';
import { buildNogginSlice } from '../sliceTree';
import { NogginSlice } from '../NogginSlice';

function node(
  key: string,
  path: string,
  title: string,
  opts: Partial<NogginNode> = {},
): NogginNode {
  return {
    id: key,
    key,
    path,
    title,
    status: 'pending',
    noteCount: 0,
    children: [],
    ...opts,
  };
}

describe('buildNogginSlice', () => {
  it('preserves member parent-child relationships in natural outline order under a shared scaffold fork', () => {
    const tree: NogginNode[] = [
      node('r10', '10', 'Markdown plans', {
        paused: true,
        children: [
          node('p0', '10.3', 'Phase 0', {
            children: [node('p0a', '10.3.1', 'Parser spike')],
          }),
          node('p1', '10.4', 'Phase 1', {
            children: [node('p1a', '10.4.1', 'Item description')],
          }),
        ],
      }),
    ];

    const slice = buildNogginSlice(tree, new Set(['p1a', 'p1', 'p0', 'p0a']));
    expect(slice).toHaveLength(1);
    expect(slice[0]!.kind).toBe('scaffold');
    if (slice[0]!.kind === 'scaffold') {
      expect(slice[0]!.items.map((i) => i.key)).toEqual(['r10']);
      expect(slice[0]!.children.map((c) => (c.kind === 'member' ? c.item.key : ''))).toEqual(['p0', 'p1']);
      expect(slice[0]!.children[0]!.children.map((c) => (c.kind === 'member' ? c.item.key : ''))).toEqual(['p0a']);
      expect(slice[0]!.children[1]!.children.map((c) => (c.kind === 'member' ? c.item.key : ''))).toEqual(['p1a']);
    }
  });

  it('compacts unbranched scaffold chains at root, after a fork, and between two members', () => {
    const tree: NogginNode[] = [
      node('r10', '10', 'Markdown plans', {
        children: [
          node('pf', '10.2', 'Pre-flight', {
            status: 'in_progress',
            children: [
              node('blk', '10.2.1', 'Blockers', {
                children: [
                  node('b1', '10.2.1.1', 'Blocker 1', { status: 'draft' }),
                  node('b2', '10.2.1.2', 'Blocker 2', { status: 'draft' }),
                ],
              }),
            ],
          }),
          node('p0', '10.3', 'Phase 0'),
        ],
      }),
      node('r20', '20', 'Solo branch', {
        children: [
          node('d1', '20.1', 'Nested A', {
            children: [
              node('d2', '20.1.1', 'Nested B', {
                children: [node('leaf', '20.1.1.1', 'Deep leaf', { status: 'draft' })],
              }),
            ],
          }),
        ],
      }),
      node('r26', '26', 'Onramp', {
        children: [
          node('m1', '26.1', 'Brainstorm', {
            children: [
              node('m2', '26.1.1', 'Empty states', {
                children: [node('m3', '26.1.1.1', 'Pick CTA copy', { status: 'draft' })],
              }),
            ],
          }),
        ],
      }),
    ];

    const slice = buildNogginSlice(tree, new Set(['b1', 'b2', 'p0', 'leaf', 'r26', 'm3']));
    expect(slice).toHaveLength(3);

    // 10 forks -> stays single scaffold, while 10.2 -> 10.2.1 compacts under it
    const s0 = slice[0]!;
    expect(s0.kind).toBe('scaffold');
    if (s0.kind === 'scaffold') {
      expect(s0.items.map((i) => i.key)).toEqual(['r10']);
      const compactedChild = s0.children[0]!;
      expect(compactedChild.kind).toBe('scaffold');
      if (compactedChild.kind === 'scaffold') {
        expect(compactedChild.items.map((i) => i.key)).toEqual(['pf', 'blk']);
        expect(compactedChild.children.map((c) => (c.kind === 'member' ? c.item.key : ''))).toEqual(['b1', 'b2']);
      }
      expect(s0.children[1]!.kind).toBe('member');
    }

    // 20 -> 20.1 -> 20.1.1 is an unbranched top-level scaffold chain -> single 3-item chain
    const s1 = slice[1]!;
    expect(s1.kind).toBe('scaffold');
    if (s1.kind === 'scaffold') {
      expect(s1.items.map((i) => i.key)).toEqual(['r20', 'd1', 'd2']);
      expect(s1.children.map((c) => (c.kind === 'member' ? c.item.key : ''))).toEqual(['leaf']);
    }

    // 26 (member) -> 26.1 › 26.1.1 (compacted scaffold) -> 26.1.1.1 (member)
    const s2 = slice[2]!;
    expect(s2.kind).toBe('member');
    if (s2.kind === 'member') {
      expect(s2.item.key).toBe('r26');
      const bridge = s2.children[0]!;
      expect(bridge.kind).toBe('scaffold');
      if (bridge.kind === 'scaffold') {
        expect(bridge.items.map((i) => i.key)).toEqual(['m1', 'm2']);
        expect(bridge.children.map((c) => (c.kind === 'member' ? c.item.key : ''))).toEqual(['m3']);
      }
    }
  });

  it('strips a non-member scopedKey from scaffolding while keeping a member scopedKey at root', () => {
    const tree: NogginNode[] = [
      node('r1', '1', 'Root', {
        children: [
          node('p1', '1.1', 'Phase', {
            children: [node('c1', '1.1.1', 'Child')],
          }),
        ],
      }),
    ];

    const nonMemberScope = buildNogginSlice(tree, new Set(['c1']), { scopedKey: 'p1' });
    expect(nonMemberScope).toHaveLength(1);
    expect(nonMemberScope[0]!.kind).toBe('member');
    if (nonMemberScope[0]!.kind === 'member') {
      expect(nonMemberScope[0]!.item.key).toBe('c1');
    }

    const memberScope = buildNogginSlice(tree, new Set(['p1', 'c1']), { scopedKey: 'p1' });
    expect(memberScope).toHaveLength(1);
    expect(memberScope[0]!.kind).toBe('member');
    if (memberScope[0]!.kind === 'member') {
      expect(memberScope[0]!.item.key).toBe('p1');
      expect(memberScope[0]!.children).toHaveLength(1);
    }
  });
});

describe('<NogginSlice />', () => {
  it('renders compacted scaffold segments individually selectable and double-clickable', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onOpenDetails = vi.fn();

    const tree: NogginNode[] = [
      node('r10', '10', 'Markdown plans', {
        children: [
          node('d1', '10.7', 'Open decisions', {
            children: [node('leaf', '10.7.1', 'Decide title ownership', { status: 'draft' })],
          }),
        ],
      }),
    ];

    const slice = buildNogginSlice(tree, new Set(['leaf']));
    render(
      <NogginSlice
        nodes={slice}
        show="path"
        onSelect={onSelect}
        onOpenDetails={onOpenDetails}
      />,
    );

    const firstSeg = screen.getByText('Markdown plans').closest('[role="button"]') as HTMLElement;
    const secondSeg = screen.getByText('Open decisions').closest('[role="button"]') as HTMLElement;
    const leafRow = screen.getByText('Decide title ownership').closest('[role="button"]') as HTMLElement;

    await user.click(firstSeg);
    expect(onSelect).toHaveBeenCalledWith('r10');

    await user.dblClick(secondSeg);
    expect(onOpenDetails).toHaveBeenCalledWith('d1');

    await user.click(leafRow);
    expect(onSelect).toHaveBeenCalledWith('leaf');
  });
});
