import { describe, expect, it } from 'vitest';
import type { NogginNode } from '@noggin/ui';

import { buildDraggedSymbol } from './dragSymbol';

function node(overrides: Partial<NogginNode> & Pick<NogginNode, 'key' | 'title'>): NogginNode {
  return {
    id: overrides.key,
    path: '1',
    status: 'pending',
    noteCount: 0,
    children: [],
    ...overrides,
  };
}

describe('buildDraggedSymbol', () => {
  it('assigns distinct positive zero-width line numbers for distinct items', () => {
    const a = buildDraggedSymbol('C:\\repo\\.noggin.yaml', node({ key: 'i-20261208-141058-8f96a0', title: 'First' }));
    const b = buildDraggedSymbol('C:\\repo\\.noggin.yaml', node({ key: 'i-20261208-141059-12ab34', title: 'Second' }));

    expect(a.range.startLineNumber).not.toBe(b.range.startLineNumber);
    for (const sym of [a, b]) {
      expect(sym.range.startLineNumber).toBeGreaterThanOrEqual(1);
      expect(sym.range.startLineNumber).toBeLessThanOrEqual(0x7fffffff);
      expect(sym.range.endLineNumber).toBe(sym.range.startLineNumber);
      expect(sym.range.startColumn).toBe(1);
      expect(sym.range.endColumn).toBe(1);
    }
  });

  it('produces the same line number for re-drags and links to the same canonical item', () => {
    const home = buildDraggedSymbol('C:\\repo\\.noggin.yaml', node({ key: 'i-20261208-141058-8f96a0', title: 'Item' }));
    const homeAgain = buildDraggedSymbol('C:\\repo\\.noggin.yaml', node({ key: 'i-20261208-141058-8f96a0', title: 'Renamed' }));
    const link = buildDraggedSymbol('C:\\repo\\.noggin.yaml', node({
      id: 'i-link-1',
      key: 'i-link-1',
      linkTo: 'i-20261208-141058-8f96a0',
      title: 'Item',
    }));

    expect(homeAgain.range).toEqual(home.range);
    expect(link.range).toEqual(home.range);
    expect(link.name).toBe('Item [i-link-1 → i-20261208-141058-8f96a0]');
  });
});
