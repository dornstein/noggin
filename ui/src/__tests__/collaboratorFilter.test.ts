import { describe, expect, it } from 'vitest';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { collaboratorFilter } from '../internal/collaboratorFilter';

describe('collaboratorFilter', () => {
  it('includes descendants of an associated item without including its siblings', async () => {
    const me = 'agent:copilot/me';
    const other = 'agent:copilot/other';
    const noggin = await openMemoryNoggin({ label: 'collaborator-filter-test' });
    try {
      const root = (await noggin.add({ by: me, title: 'My branch' })).targetKey!;
      const child = (await noggin.add({
        by: other,
        title: 'Their child',
        placement: { kind: 'into', anchor: root },
      })).targetKey!;
      const grandchild = (await noggin.add({
        by: 'user',
        title: 'Shared grandchild',
        placement: { kind: 'into', anchor: child },
      })).targetKey!;
      const sibling = (await noggin.add({ by: other, title: 'Other branch' })).targetKey!;
      const filter = collaboratorFilter(noggin, me, new Set());

      expect(filter.hasItem(root)).toBe(true);
      expect(filter.hasItem(child)).toBe(true);
      expect(filter.hasItem(grandchild)).toBe(true);
      expect(filter.hasItem(sibling)).toBe(false);
      expect(filter.hasDirectItem(root)).toBe(true);
      expect(filter.hasDirectItem(child)).toBe(false);
    } finally {
      await noggin.dispose();
    }
  });

  it('applies descendant inheritance to carded items and stays live', async () => {
    const me = 'agent:copilot/me';
    const noggin = await openMemoryNoggin({ label: 'collaborator-card-filter-test' });
    try {
      const root = (await noggin.add({ by: 'user', title: 'Carded branch' })).targetKey!;
      const filter = collaboratorFilter(noggin, me, new Set([root]));
      const child = (await noggin.add({
        by: 'agent:copilot/other',
        title: 'Later child',
        placement: { kind: 'into', anchor: root },
      })).targetKey!;

      expect(filter.hasItem(root)).toBe(true);
      expect(filter.hasItem(child)).toBe(true);
    } finally {
      await noggin.dispose();
    }
  });
});
