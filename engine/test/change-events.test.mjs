// diffDocuments + ChangeEvent payload coverage. Verifies the small
// observer-facing vocabulary (added/removed/moved/updated)
// produced by both `diffDocuments` directly and the backends emitting
// onDidChange.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  diffDocuments,
  verbs,
} from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';

function doc(items) {
  return { schemaVersion: 1, items };
}

function item(key, parentKey, title, opts = {}) {
  return {
    key,
    parentKey,
    title,
    status: opts.status ?? 'pending',
    ...(opts.paused ? { paused: true } : {}),
    createdAt: opts.createdAt || '2026-06-01T00:00:00.000Z',
    history: opts.history || [],
  };
}

describe('diffDocuments', () => {
  it('emits no changes for identical documents', () => {
    const a = doc([item('k1', null, 'one')]);
    const b = doc([item('k1', null, 'one')]);
    assert.deepEqual(diffDocuments(a, b), []);
  });

  it('detects added items with parent + position', () => {
    const a = doc([item('k1', null, 'one')]);
    const b = doc([item('k1', null, 'one'), item('k2', null, 'two'), item('k3', 'k1', 'child')]);
    const changes = diffDocuments(a, b);
    assert.deepEqual(changes, [
      { kind: 'added', key: 'k2', parentKey: null, position: 1 },
      { kind: 'added', key: 'k3', parentKey: 'k1', position: 0 },
    ]);
  });

  it('detects removed items', () => {
    const a = doc([item('k1', null, 'one'), item('k2', null, 'two')]);
    const b = doc([item('k1', null, 'one')]);
    assert.deepEqual(diffDocuments(a, b), [
      { kind: 'removed', key: 'k2' },
    ]);
  });

  it('detects moved items (different parent)', () => {
    const a = doc([item('k1', null, 'A'), item('k2', null, 'B'), item('k3', 'k2', 'C')]);
    const b = doc([item('k1', null, 'A'), item('k2', null, 'B'), item('k3', 'k1', 'C')]);
    const changes = diffDocuments(a, b);
    assert.deepEqual(changes, [
      { kind: 'moved', key: 'k3', from: { parentKey: 'k2', position: 0 }, to: { parentKey: 'k1', position: 0 } },
    ]);
  });

  it('detects moved items (sibling reorder)', () => {
    const a = doc([item('k1', null, 'A'), item('k2', null, 'B'), item('k3', null, 'C')]);
    const b = doc([item('k3', null, 'C'), item('k1', null, 'A'), item('k2', null, 'B')]);
    const changes = diffDocuments(a, b);
    // k1 moves from 0→1, k2 from 1→2, k3 from 2→0.
    assert.equal(changes.filter((c) => c.kind === 'moved').length, 3);
    const k3 = changes.find((c) => c.key === 'k3' && c.kind === 'moved');
    assert.deepEqual(k3.from, { parentKey: null, position: 2 });
    assert.deepEqual(k3.to,   { parentKey: null, position: 0 });
  });

  it('detects updated fields', () => {
    const a = doc([item('k1', null, 'old', { status: 'pending' })]);
    const b = doc([item('k1', null, 'new', { status: 'done', history: [{ timestamp: 't', kind: 'note', text: 'n' }] })]);
    assert.deepEqual(diffDocuments(a, b), [
      { kind: 'updated', key: 'k1', fields: ['title', 'status', 'history'] },
    ]);
  });

  it('combines multiple change kinds in one diff', () => {
    const a = doc([item('k1', null, 'A'), item('k3', null, 'C')]);
    const b = doc([item('k1', null, 'A!'), item('k2', null, 'B')]);
    const changes = diffDocuments(a, b);
    assert.equal(changes.length, 3);
    assert.ok(changes.find((c) => c.kind === 'added' && c.key === 'k2'));
    assert.ok(changes.find((c) => c.kind === 'updated' && c.key === 'k1'));
    assert.ok(changes.find((c) => c.kind === 'removed' && c.key === 'k3'));
  });
});

describe('ChangeEvent emission', () => {
  it('fires onDidChange with an ItemChange[] for verb-driven mutations', async () => {
    const n = await openMemoryNoggin();
    const events = [];
    const sub = n.onDidChange((changes) => events.push(changes));

    const a = (await verbs.add(n, { by: 'test', title: 'A' })).targetKey;
    const b = (await verbs.add(n, { by: 'test', title: 'B' })).targetKey;
    await verbs.move(n, { by: 'mover', key: b, placement: { kind: 'into', anchor: a } });

    assert.equal(events.length, 3);
    for (const changes of events) {
      assert.ok(Array.isArray(changes));
      assert.ok(changes.length > 0);
    }
    // First add → `added` for the new root plus `collaborators` for the new participant.
    const first = events[0];
    assert.deepEqual(first.map((c) => c.kind).sort(), ['added', 'collaborators']);

    // move → `moved`, `updated` for the moved item's stamp, plus `collaborators`.
    const last = events[2];
    assert.deepEqual(last.map((c) => c.kind).sort(), ['collaborators', 'moved', 'updated']);
    const stamp = last.find((c) => c.kind === 'updated');
    assert.ok(stamp.fields.includes('lastChangedBy'));

    sub.dispose();
    await n.dispose();
  });

  it('done emits a single updated (history+status)', async () => {
    const n = await openMemoryNoggin();
    const root = (await verbs.add(n, { by: 'test', title: 'root' })).targetKey;
    const child = (await verbs.add(n, { by: 'test', title: 'child', placement: { kind: 'into', anchor: root } })).targetKey;
    const events = [];
    const sub = n.onDidChange((changes) => events.push(changes));

    await verbs.done(n, { by: 'closer', key: child });

    assert.equal(events.length, 1);
    const changes = events[0];
    assert.deepEqual(changes.map((c) => c.kind).sort(), ['collaborators', 'updated']);
    const updated = changes.find((c) => c.kind === 'updated');
    // lastChangedAt only shows up when the clock ticked since the add.
    const fields = updated.fields.filter((f) => f !== 'lastChangedAt').sort();
    assert.deepEqual(fields, ['history', 'lastChangedBy', 'status']);

    sub.dispose();
    await n.dispose();
  });
});
