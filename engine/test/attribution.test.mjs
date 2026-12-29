// Attribution: every mutating verb requires `by` and stamps
// `lastChangedBy`/`lastChangedAt` on each item it changes, and only those.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { verbs, isAssociatedWith, isLink, NogginError } from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';

const byTitle = (n, title) => n.items.find((i) => !isLink(i) && i.title === title);
const stampOf = (i) => ({ by: i.lastChangedBy, at: i.lastChangedAt });

/** Root A with children A1, A2, and a second root B — all added by 'alice'. */
async function seeded() {
  const n = await openMemoryNoggin();
  const a = (await verbs.add(n, { by: 'alice', title: 'A' })).targetKey;
  await verbs.add(n, { by: 'alice', title: 'A1', placement: { kind: 'into', anchor: a } });
  await verbs.add(n, { by: 'alice', title: 'A2', placement: { kind: 'into', anchor: a } });
  await verbs.add(n, { by: 'alice', title: 'B' });
  return n;
}

describe('attribution', () => {
  it('rejects a mutating verb without `by`', async () => {
    const n = await openMemoryNoggin();
    await assert.rejects(verbs.add(n, { title: 'x' }), (e) => e instanceof NogginError && e.code === 'by-required');
    await assert.rejects(verbs.add(n, { title: 'x', by: '' }), (e) => e.code === 'by-required');
    assert.equal(n.items.length, 0);
    await n.dispose();
  });

  it('stamps a created item, then only the item a later verb changes', async () => {
    const n = await seeded();
    const a1 = byTitle(n, 'A1');
    assert.equal(a1.lastChangedBy, 'alice');
    assert.ok(!Number.isNaN(Date.parse(a1.lastChangedAt)));

    const before = Object.fromEntries(n.items.map((i) => [i.title, stampOf(i)]));
    await verbs.note(n, { by: 'bob', key: a1.key, text: 'hi' });
    assert.equal(byTitle(n, 'A1').lastChangedBy, 'bob');
    for (const t of ['A', 'A2', 'B']) assert.deepEqual(stampOf(byTitle(n, t)), before[t], t);
    await n.dispose();
  });

  it('a move stamps the moved item but not the siblings whose order shifts', async () => {
    const n = await seeded();
    const a1Before = stampOf(byTitle(n, 'A1'));
    await verbs.move(n, { by: 'bob', key: byTitle(n, 'A2').key, placement: { kind: 'before', anchor: byTitle(n, 'A1').key } });
    assert.equal(byTitle(n, 'A2').lastChangedBy, 'bob');
    assert.deepEqual(stampOf(byTitle(n, 'A1')), a1Before);
    await n.dispose();
  });

  it('a no-op edit stamps nothing', async () => {
    const n = await seeded();
    const before = stampOf(byTitle(n, 'B'));
    await verbs.edit(n, { by: 'bob', key: byTitle(n, 'B').key, status: 'pending' });
    assert.deepEqual(stampOf(byTitle(n, 'B')), before);
    await n.dispose();
  });

  it('done with closeAll stamps the descendants it closes', async () => {
    const n = await seeded();
    await verbs.done(n, { by: 'bob', key: byTitle(n, 'A').key, closeAll: true });
    for (const t of ['A', 'A1', 'A2']) assert.equal(byTitle(n, t).lastChangedBy, 'bob', t);
    assert.equal(byTitle(n, 'B').lastChangedBy, 'alice');
    await n.dispose();
  });

  it('creating and deleting a link stamps the linked item and records linked/unlinked history', async () => {
    const n = await seeded();
    const bKey = byTitle(n, 'B').key;
    const a1Key = byTitle(n, 'A1').key;
    const linked = await verbs.link(n, { by: 'bob', key: a1Key, placement: { kind: 'into', anchor: bKey } });
    assert.equal(byTitle(n, 'A1').lastChangedBy, 'bob');
    assert.deepEqual(byTitle(n, 'A1').history.at(-1), {
      timestamp: byTitle(n, 'A1').lastChangedAt,
      by: 'bob',
      kind: 'linked',
      parentKey: bKey,
    });
    await verbs.delete(n, { by: 'carol', key: linked.targetKey });
    assert.equal(byTitle(n, 'A1').lastChangedBy, 'carol');
    assert.deepEqual(byTitle(n, 'A1').history.at(-1), {
      timestamp: byTitle(n, 'A1').lastChangedAt,
      by: 'carol',
      kind: 'unlinked',
      parentKey: bKey,
    });
    await n.dispose();
  });

  it('delete stamps nothing on the items that remain', async () => {
    const n = await seeded();
    const before = n.items.filter((i) => i.title !== 'A1').map(stampOf);
    await verbs.delete(n, { by: 'bob', key: byTitle(n, 'A1').key });
    assert.deepEqual(n.items.map(stampOf), before);
    await n.dispose();
  });

  it('copy stamps the copies with the copier, not the source stamps', async () => {
    const src = await seeded();
    const dest = await openMemoryNoggin();
    await verbs.copy(src, dest, { by: 'carol' });
    assert.equal(dest.items.length, 4);
    for (const i of dest.items) {
      assert.equal(i.lastChangedBy, 'carol', i.title);
      assert.equal(i.createdBy, 'alice', i.title);
    }
    assert.ok(src.items.every((i) => i.lastChangedBy === 'alice'));
    await src.dispose();
    await dest.dispose();
  });

  it('records full structured history across add, rename, sibling move, prereqs, delete, and restore', async () => {
    const n = await seeded();
    const a = byTitle(n, 'A');
    const a1 = byTitle(n, 'A1');
    const a2 = byTitle(n, 'A2');
    const b = byTitle(n, 'B');
    assert.equal(a1.createdBy, 'alice');
    assert.deepEqual(a1.history.map((h) => h.kind), ['created']);

    await verbs.edit(n, { by: 'bob', key: a1.key, title: 'A1 renamed', addPrerequisites: [b.key] });
    await verbs.move(n, { by: 'carol', key: a2.key, placement: { kind: 'before', anchor: a1.key } });

    const a1After = n.findByKey(a1.key);
    assert.deepEqual(a1After.history.map((h) => [h.kind, h.by]), [
      ['created', 'alice'],
      ['prerequisites', 'bob'],
      ['renamed', 'bob'],
    ]);
    assert.deepEqual(a1After.history[1].added, [b.key]);
    assert.deepEqual(a1After.history[2], { timestamp: a1After.history[2].timestamp, by: 'bob', kind: 'renamed', from: 'A1', to: 'A1 renamed' });

    const a2Moved = n.findByKey(a2.key).history.at(-1);
    assert.deepEqual(a2Moved, {
      timestamp: a2Moved.timestamp,
      by: 'carol',
      kind: 'moved',
      fromParentKey: a.key,
      toParentKey: a.key,
      fromPosition: 2,
      toPosition: 1,
    });

    // Deleting B logs deleted on B's tombstone and logs prerequisites removed on A1.
    await verbs.delete(n, { by: 'dave', key: b.key });
    assert.deepEqual(n.findByKey(a1.key).history.at(-1).removed, [b.key]);
    assert.equal(n.deleted.find((d) => d.key === b.key).history.at(-1).kind, 'deleted');

    // Recursive delete + restore logs deleted/restored on every item in the subtree.
    await verbs.delete(n, { by: 'eve', key: a.key, recursive: true });
    for (const k of [a.key, a1.key, a2.key]) {
      assert.equal(n.deleted.find((d) => d.key === k).history.at(-1).kind, 'deleted', k);
    }
    await verbs.restore(n, { by: 'frank', key: a.key });
    for (const k of [a.key, a1.key, a2.key]) {
      const last = n.findByKey(k).history.at(-1);
      assert.equal(last.kind, 'restored', k);
      assert.equal(last.by, 'frank', k);
    }

    // Copy remaps keys inside history entries.
    const dest = await openMemoryNoggin();
    const { mapping } = await verbs.copy(n, dest, { by: 'grace' });
    const copiedA2Moved = dest.findByKey(mapping[a2.key]).history.find((h) => h.kind === 'moved');
    assert.equal(copiedA2Moved.fromParentKey, mapping[a.key]);
    assert.equal(copiedA2Moved.toParentKey, mapping[a.key]);
    await dest.dispose();
    await n.dispose();
  });

  it('associates a collaborator with items they added, noted, started, or finished, and no others', async () => {
    const n = await seeded();
    const a = byTitle(n, 'A').key;
    const a1 = byTitle(n, 'A1').key;
    const a2 = byTitle(n, 'A2').key;
    const b = byTitle(n, 'B').key;
    const is = (key, who) => isAssociatedWith(n.findByKey(key), who);

    await verbs.note(n, { by: 'noter', key: a1, text: 'hi' });
    await verbs.edit(n, { by: 'starter', key: a1, status: 'in_progress' });
    await verbs.done(n, { by: 'finisher', key: a1 });
    for (const who of ['alice', 'noter', 'starter', 'finisher']) assert.equal(is(a1, who), true, who);
    assert.equal(is(a, 'noter'), false);

    // Tidying up someone else's item isn't work on it.
    await verbs.edit(n, { by: 'tidier', key: b, title: 'B2', description: 'more' });
    await verbs.move(n, { by: 'tidier', key: a2, placement: { kind: 'after', anchor: b } });
    await verbs.edit(n, { by: 'tidier', key: b, archived: true });
    for (const key of [a2, b]) assert.equal(is(key, 'tidier'), false, key);
    await n.dispose();
  });
});
