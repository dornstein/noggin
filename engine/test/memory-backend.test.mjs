// Smoke tests for the memory backend. Verifies that the same verbs
// that work against the file backend also work against memory:// —
// any behavioural divergence would mean browser-iteration screenshots
// could mislead UI work.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  openNoggin,
  verbs,
} from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';

describe('memory backend', () => {
  it('registers under memory:// and openNoggin resolves it', async () => {
    const n = await openNoggin('memory://test');
    assert.equal(n.describe(), 'memory://test');
    assert.equal(n.items.length, 0);
    await n.dispose();
  });

  it('runs the full add/done/move/note cycle', async () => {
    const n = await openMemoryNoggin();

    const v1 = await verbs.add(n, { by: 'test', title: 'A' });
    const aKey = v1.targetKey;
    assert.equal(n.items.length, 1);
    assert.equal(v1.items[0].path, '1');

    const v2 = await verbs.add(n, { by: 'test', title: 'A.1', placement: { kind: 'into', anchor: aKey } });
    const a1Key = v2.targetKey;
    assert.equal(n.items.length, 2);
    assert.equal(n.findByKey(a1Key)?.parentKey, aKey);

    // add with placement after → sibling of anchor.
    const v3 = await verbs.add(n, { by: 'test', title: 'A.2', placement: { kind: 'after', anchor: a1Key } });
    const a2Key = v3.targetKey;
    assert.equal(n.items.length, 3);
    const a2 = n.tryResolvePath('1.2');
    assert.equal(a2?.title, 'A.2');

    // note appends a timestamped note entry to history.
    await verbs.note(n, { by: 'test', key: a1Key, text: 'hello' });
    const a1 = n.tryResolvePath('1.1');
    const a1Notes = a1?.history.filter((h) => h.kind === 'note');
    assert.equal(a1Notes?.length, 1);
    assert.equal(a1Notes?.[0].text, 'hello');

    // done marks closed + appends a structured status→done entry.
    await verbs.done(n, { by: 'test', key: a2Key });
    const a2done = n.tryResolvePath('1.2');
    assert.equal(a2done?.status, 'done');
    assert.equal(a2done?.history.at(-1)?.kind, 'status');
    assert.equal(a2done?.history.at(-1)?.to, 'done');

    // move (before/after/into).
    const bKey = (await verbs.add(n, { by: 'test', title: 'B', placement: { kind: 'into', anchor: aKey } })).targetKey;
    // Tree is now 1 (A) → 1.1 (A.1), 1.2 (A.2 done), 1.3 (B)
    // Move B to be a root after A.
    await verbs.move(n, { by: 'test', key: bKey, placement: { kind: 'after', anchor: aKey } });
    assert.equal(n.tryResolvePath('2')?.title, 'B');

    await n.dispose();
  });

  it('fires onDidChange on every mutation', async () => {
    const n = await openMemoryNoggin();
    let count = 0;
    const sub = n.onDidChange(() => { count++; });
    const xKey = (await verbs.add(n, { by: 'test', title: 'X' })).targetKey;
    await verbs.note(n, { by: 'test', key: xKey, text: 'note' });
    await verbs.done(n, { by: 'test', key: xKey });
    assert.ok(count >= 3, `expected >=3 change events, got ${count}`);
    sub.dispose();
    await n.dispose();
  });

  it('seeds from an initial document', async () => {
    const n = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [
          { key: 'i-seed-aaa', parentKey: null, title: 'seeded', status: 'pending', notes: [], createdAt: '2026-01-01T00:00:00.000Z' },
        ],
      },
    });
    assert.equal(n.items.length, 1);
    assert.equal(n.tryResolvePath('1')?.title, 'seeded');
    await n.dispose();
  });
});
