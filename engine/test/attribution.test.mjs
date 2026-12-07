// Attribution: every mutating verb requires `by` and stamps
// `lastChangedBy`/`lastChangedAt` on each item it changes, and only those.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { verbs, isLink, NogginError } from '../noggin-api.mjs';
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

  it('creating or deleting a link does not stamp the linked item', async () => {
    const n = await seeded();
    const before = stampOf(byTitle(n, 'A1'));
    const linked = await verbs.link(n, { by: 'bob', key: byTitle(n, 'A1').key, placement: { kind: 'into', anchor: byTitle(n, 'B').key } });
    assert.deepEqual(stampOf(byTitle(n, 'A1')), before);
    await verbs.delete(n, { by: 'bob', key: linked.targetKey });
    assert.deepEqual(stampOf(byTitle(n, 'A1')), before);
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
    for (const i of dest.items) assert.equal(i.lastChangedBy, 'carol', i.title);
    assert.ok(src.items.every((i) => i.lastChangedBy === 'alice'));
    await src.dispose();
    await dest.dispose();
  });
});
