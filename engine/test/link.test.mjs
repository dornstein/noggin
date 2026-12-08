// Golden tests — links.
//
// A link is a second placement of an existing item: same item, not a
// copy. Item-acting verbs (done, edit, note, `into` anchors)
// follow a link to its item; placement-acting verbs (move, delete,
// before/after anchors) act on the link itself.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { verbs, isLink, NogginError, validateDocument, normalizeDocument, openNoggin } from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
import '../providers/file.mjs';
import { fromYaml, toYaml } from '../serializers/yaml.mjs';

const TS = '2026-01-01T00:00:00.000Z';
const item = (key, parentKey, title, extra = {}) =>
  ({ key, parentKey, title, status: 'pending', createdAt: TS, notes: [], ...extra });

// root1                     1
//   alpha                   1.1
//     alpha-child           1.1.1
//   beta                    1.2
// root2                     2
//   gamma                   2.1
function seed() {
  return {
    schemaVersion: 1,
    items: [
      item('r1', null, 'root1'),
      item('a', 'r1', 'alpha'),
      item('a1', 'a', 'alpha-child'),
      item('b', 'r1', 'beta'),
      item('r2', null, 'root2'),
      item('c', 'r2', 'gamma'),
    ],
  };
}

const open = () => openMemoryNoggin({ initialDocument: seed() });
const INTO_ROOT1 = { kind: 'into', anchor: 'r1' };
const titlesUnder = (n, parentKey) =>
  n.childrenOf(parentKey).map((e) => (isLink(e) ? `->${n.findByKey(e.linkTo).title}` : e.title));

describe('link', () => {
  test('default placement is the end of the top level; the entry has no title/done/notes', async () => {
    const n = await open();
    const view = await verbs.link(n, { by: 'test', key: 'c' });
    assert.deepEqual(titlesUnder(n, null), ['root1', 'root2', '->gamma']);
    const link = n.childrenOf(null)[2];
    assert.equal(isLink(link), true);
    assert.equal(link.linkTo, 'c');
    assert.deepEqual(Object.keys(link).sort(), ['createdAt', 'key', 'linkTo', 'parentKey']);
    const target = view.items.flatMap(function flat(v) { return [v, ...(v.children ?? []).flatMap(flat)]; })
      .find((v) => v.key === view.targetKey);
    assert.equal(target.path, '3');
    assert.equal(target.linkTo, 'c');
    assert.equal(target.linkPath, '2.1');
    assert.equal(target.title, 'gamma');
    assert.equal(target.status, 'pending');
    assert.equal('notes' in target, false);
    assert.equal('children' in target, false);
  });

  test('no key → key-required', async () => {
    const n = await open();
    await assert.rejects(verbs.link(n, { by: 'test' }), (e) => e instanceof NogginError && e.code === 'key-required');
  });

  test('before/after anchors place the link itself; a top-level link is allowed', async () => {
    const n = await open();
    await verbs.link(n, { by: 'test', key: 'c', placement: { kind: 'before', anchor: 'r1' } });
    assert.deepEqual(titlesUnder(n, null), ['->gamma', 'root1', 'root2']);
    await verbs.link(n, { by: 'test', key: 'c', placement: { kind: 'after', anchor: 'c' } });
    assert.deepEqual(titlesUnder(n, 'r2'), ['gamma', '->gamma']);
  });

  test('an `into` anchor that is a link means into the linked item', async () => {
    const n = await open();
    const linkKey = (await verbs.link(n, { by: 'test', key: 'b', placement: { kind: 'into', anchor: 'r2' } })).targetKey;
    await verbs.add(n, { by: 'test', title: 'via-link', placement: { kind: 'into', anchor: linkKey } });
    assert.deepEqual(titlesUnder(n, 'b'), ['via-link']);
  });

  test('linking a link key links to its item', async () => {
    const n = await open();
    const linkKey = (await verbs.link(n, { by: 'test', key: 'c', placement: INTO_ROOT1 })).targetKey;
    await verbs.link(n, { by: 'test', key: linkKey, placement: { kind: 'into', anchor: 'a' } });
    assert.equal(n.childrenOf('a').at(-1).linkTo, 'c');
  });

  test('note, edit, and done through a link act on the linked item', async () => {
    const n = await open();
    const linkKey = (await verbs.link(n, { by: 'test', key: 'c', placement: INTO_ROOT1 })).targetKey;
    await verbs.note(n, { by: 'test', key: linkKey, text: 'hello' });
    await verbs.edit(n, { by: 'test', key: linkKey, title: 'gamma2' });
    assert.equal(n.findByKey('c').title, 'gamma2');
    assert.deepEqual(n.findByKey('c').history.filter((h) => h.kind === 'note').map((h) => h.text), ['hello']);
    const view = await verbs.done(n, { by: 'test', key: linkKey });
    assert.equal(n.findByKey('c').status, 'done');
    assert.equal(view.targetKey, 'c');
  });

  test('paths descend through a link into the linked item\'s children', async () => {
    const n = await open();
    await verbs.link(n, { by: 'test', key: 'a', placement: INTO_ROOT1 }); // 1.3 -> alpha
    assert.equal(n.tryResolvePath('1.3.1').key, 'a1');
  });

  test('the file provider resolves paths through a link too', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'noggin-link-'));
    try {
      const n = await openNoggin(`file://${path.join(dir, '.noggin.yaml')}`, { watch: false });
      const pKey = (await verbs.add(n, { by: 'test', title: 'p' })).targetKey;
      await verbs.add(n, { by: 'test', title: 'p-child', placement: { kind: 'into', anchor: pKey } });
      const qKey = (await verbs.add(n, { by: 'test', title: 'q', placement: { kind: 'after', anchor: pKey } })).targetKey;
      await verbs.link(n, { by: 'test', key: pKey, placement: { kind: 'into', anchor: qKey } }); // 2.1 -> p
      assert.equal(n.tryResolvePath('2.1.1').title, 'p-child');
      await n.dispose();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('deleting a link removes only that placement', async () => {
    const n = await open();
    const linkKey = (await verbs.link(n, { by: 'test', key: 'c', placement: INTO_ROOT1 })).targetKey;
    const r = await verbs.delete(n, { by: 'test', key: linkKey });
    assert.equal(r.deleted.linkTo, 'c');
    assert.equal(r.deleted.title, 'gamma');
    assert.deepEqual(titlesUnder(n, 'r1'), ['alpha', 'beta']);
    assert.equal(n.findByKey('c').title, 'gamma');
  });

  test('deleting an item removes links to it and to anything under it', async () => {
    const n = await open();
    await verbs.link(n, { by: 'test', key: 'a', placement: { kind: 'into', anchor: 'r2' } });
    await verbs.link(n, { by: 'test', key: 'a1', placement: { kind: 'into', anchor: 'r2' } });
    assert.equal(n.childrenOf('r2').length, 3);
    await verbs.delete(n, { by: 'test', key: 'a', recursive: true });
    assert.deepEqual(titlesUnder(n, 'r2'), ['gamma']);
    assert.equal(n.items.some((e) => isLink(e)), false);
  });

  test('a link cannot sit inside the item it points at', async () => {
    const n = await open();
    await assert.rejects(
      verbs.link(n, { by: 'test', key: 'a', placement: { kind: 'into', anchor: 'a1' } }),
      (e) => e instanceof NogginError && e.code === 'cycle',
    );
    await assert.rejects(
      verbs.link(n, { by: 'test', key: 'r1', placement: { kind: 'after', anchor: 'b' } }),
      (e) => e instanceof NogginError && e.code === 'cycle',
    );
    // Moving an existing link under its own item is rejected too.
    const linkKey = (await verbs.link(n, { by: 'test', key: 'a', placement: { kind: 'into', anchor: 'r2' } })).targetKey;
    await assert.rejects(
      verbs.move(n, { by: 'test', key: linkKey, placement: { kind: 'into', anchor: 'a' } }),
      (e) => e instanceof NogginError && e.code === 'cycle',
    );
    assert.equal(n.childrenOf('r2').length, 2);
  });

  test('links can never put an item inside itself, even through other links', async () => {
    const n = await open();
    await verbs.link(n, { by: 'test', key: 'r2', placement: { kind: 'into', anchor: 'a' } }); // alpha shows root2
    // root2 -> alpha would now show root2 inside root2 (via alpha's link).
    await assert.rejects(
      verbs.link(n, { by: 'test', key: 'a', placement: { kind: 'into', anchor: 'r2' } }),
      (e) => e instanceof NogginError && e.code === 'cycle' && e.data.title === 'alpha',
    );
    // Moving an existing link into the loop is rejected the same way.
    const linkKey = (await verbs.link(n, { by: 'test', key: 'a', placement: INTO_ROOT1 })).targetKey;
    await assert.rejects(
      verbs.move(n, { by: 'test', key: linkKey, placement: { kind: 'into', anchor: 'c' } }),
      (e) => e instanceof NogginError && e.code === 'cycle',
    );
    // Moving a real item so a link ends up inside its own item is rejected too:
    // alpha's link to root2 would sit under root2 once alpha moves there.
    await assert.rejects(
      verbs.move(n, { by: 'test', key: 'a', placement: { kind: 'into', anchor: 'r2' } }),
      (e) => e instanceof NogginError && e.code === 'cycle',
    );
  });

  test('validation rejects links that put items inside each other', () => {
    const d = seed();
    d.items.push({ key: 'l1', parentKey: 'a', linkTo: 'r2' }, { key: 'l2', parentKey: 'c', linkTo: 'a' });
    assert.throws(() => validateDocument(normalizeDocument(d)), (e) => e.code === 'invalid-document');
  });

  test('a link round-trips through YAML and passes validation', async () => {
    const n = await open();
    await verbs.link(n, { by: 'test', key: 'c' });
    const doc = { schemaVersion: 1, items: n.items.map((e) => ({ ...e })) };
    const back = normalizeDocument(fromYaml(toYaml(doc)));
    validateDocument(back);
    assert.deepEqual(back.items.at(-1), doc.items.at(-1));
  });

  test('validation rejects malformed links', () => {
    const bad = (mut) => {
      const d = seed();
      mut(d);
      assert.throws(() => validateDocument(normalizeDocument(d)), (e) => e.code === 'invalid-document');
    };
    bad((d) => d.items.push({ key: 'l', parentKey: null, linkTo: 'missing' }));
    bad((d) => d.items.push({ key: 'l', parentKey: 'a1', linkTo: 'a' }));
    bad((d) => d.items.push({ key: 'l', parentKey: null, linkTo: 'a', title: 'x' }));
    bad((d) => d.items.push({ key: 'l', parentKey: null, linkTo: 'a' }, item('x', 'l', 'under-link')));
  });

  test('copy remaps links to the copied items', async () => {
    const src = await open();
    await verbs.link(src, { by: 'test', key: 'c', placement: INTO_ROOT1 });
    const dest = await openMemoryNoggin();
    const { mapping } = await verbs.copy(src, dest, { by: 'test' });
    const copiedLink = dest.findByKey(mapping[src.childrenOf('r1')[2].key]);
    assert.equal(copiedLink.linkTo, mapping.c);
  });
});
