// Golden tests — prerequisites.
//
// An item's `after` list names other items that must be done before
// it. Only item keys are stored (a path that lands on a link adds the
// linked item). "Waiting" is computed: an open item with an open
// prerequisite. Loops are refused at the data layer, deletes clean up
// references, and closing a waiting item is refused unless `force`.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { verbs, NogginError, validateDocument, normalizeDocument, diffDocuments } from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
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
//   ->beta (link)           2.2
function seed(mut) {
  const d = {
    schemaVersion: 1,
    items: [
      item('r1', null, 'root1'),
      item('a', 'r1', 'alpha'),
      item('a1', 'a', 'alpha-child'),
      item('b', 'r1', 'beta'),
      item('r2', null, 'root2'),
      item('c', 'r2', 'gamma'),
      { key: 'lb', parentKey: 'r2', linkTo: 'b', createdAt: TS },
    ],
  };
  if (mut) mut(d);
  return d;
}

const open = (mut) => openMemoryNoggin({ initialDocument: seed(mut) });
const withAfter = (key, after) => (d) => { d.items.find((i) => i.key === key).after = after; };
const flat = (nodes) => nodes.flatMap((v) => [v, ...flat(v.children ?? [])]);
const viewOf = async (n, path) => {
  const v = await verbs.show(n, { path });
  return flat(v.items).find((x) => x.key === v.targetKey);
};
const rejectsWith = (p, code) => assert.rejects(p, (e) => e instanceof NogginError && e.code === code);

describe('prerequisites: editing', () => {
  test('addPrerequisites stores item keys; the view shows them and the waiting state', async () => {
    const n = await open();
    await verbs.edit(n, { by: 'test', path: '1.1', addPrerequisites: ['1.2', 'c'] });
    assert.deepEqual(n.findByKey('a').after, ['b', 'c']);
    const v = await viewOf(n, '1.1');
    assert.equal(v.waiting, true);
    assert.deepEqual(v.prerequisites, [
      { key: 'b', path: '1.2', title: 'beta', status: 'pending', waiting: false },
      { key: 'c', path: '2.1', title: 'gamma', status: 'pending', waiting: false },
    ]);
  });

  test('a path that lands on a link adds the linked item; editing through a link edits the item', async () => {
    const n = await open();
    await verbs.edit(n, { by: 'test', path: '2.1', addPrerequisites: ['2.2'] });
    assert.deepEqual(n.findByKey('c').after, ['b']);
    await verbs.edit(n, { by: 'test', path: '2.2', addPrerequisites: ['1.1.1'] });
    assert.deepEqual(n.findByKey('b').after, ['a1']);
    assert.equal('after' in n.findByKey('lb'), false);
    assert.equal((await viewOf(n, '2.2')).waiting, true);
  });

  test('adding a listed one or removing an unlisted one does nothing; removes apply before adds', async () => {
    const n = await open(withAfter('a', ['b']));
    await verbs.edit(n, { by: 'test', path: '1.1', addPrerequisites: ['1.2'], removePrerequisites: ['2.1'] });
    assert.deepEqual(n.findByKey('a').after, ['b']);
    await verbs.edit(n, { by: 'test', path: '1.1', addPrerequisites: ['1.2'], removePrerequisites: ['1.2'] });
    assert.deepEqual(n.findByKey('a').after, ['b']);
    await verbs.edit(n, { by: 'test', path: '1.1', removePrerequisites: ['1.2'] });
    assert.equal('after' in n.findByKey('a'), false);
    assert.equal((await viewOf(n, '1.1')).waiting, false);
  });

  test('loops are refused with cycle: self, direct, and through other items', async () => {
    const n = await open(withAfter('b', ['c']));
    await assert.rejects(
      verbs.edit(n, { by: 'test', path: '1.1', addPrerequisites: ['1.1'] }),
      (e) => e.code === 'cycle' && e.data.prerequisite === true && e.data.path === '1.1',
    );
    await rejectsWith(verbs.edit(n, { by: 'test', path: '2.1', addPrerequisites: ['1.2'] }), 'cycle');
    await verbs.edit(n, { by: 'test', path: '2.1', addPrerequisites: ['1.1'] });
    await assert.rejects(
      verbs.edit(n, { by: 'test', path: '1.1', addPrerequisites: ['2.2'] }),
      (e) => e.code === 'cycle' && e.data.prerequisitePath === '1.2' && e.data.prerequisiteTitle === 'beta',
    );
    assert.equal('after' in n.findByKey('a'), false);
  });

  test('a failed add leaves the whole edit unapplied', async () => {
    const n = await open(withAfter('b', ['a']));
    await rejectsWith(verbs.edit(n, { by: 'test', path: '1.1', title: 'renamed', addPrerequisites: ['2.1', '1.2'] }), 'cycle');
    assert.equal(n.findByKey('a').title, 'alpha');
    assert.equal('after' in n.findByKey('a'), false);
  });

  test('prerequisite options must be lists of paths; they count as something to edit', async () => {
    const n = await open();
    await rejectsWith(verbs.edit(n, { by: 'test', path: '1.1', addPrerequisites: '1.2' }), 'option-misused');
    await rejectsWith(verbs.edit(n, { by: 'test', path: '1.1', removePrerequisites: [3] }), 'option-misused');
    await rejectsWith(verbs.edit(n, { by: 'test', path: '1.1', addPrerequisites: [] }), 'nothing-to-edit');
  });

  test('a done item is not waiting; neither is an item whose prerequisites are done', async () => {
    const n = await open((d) => {
      withAfter('a', ['b'])(d);
      withAfter('c', ['a1'])(d);
      d.items.find((i) => i.key === 'a').status = 'done';
      d.items.find((i) => i.key === 'a1').status = 'done';
    });
    assert.equal((await viewOf(n, '1.1')).waiting, false);
    const c = await viewOf(n, '2.1');
    assert.equal(c.waiting, false);
    assert.equal(c.prerequisites[0].status, 'done');
  });
});

describe('prerequisites: closing', () => {
  test('closing a waiting item is refused with open-prerequisites; force closes it', async () => {
    const n = await open(withAfter('c', ['b', 'a1']));
    await assert.rejects(verbs.done(n, { by: 'test', path: '2.1' }), (e) => {
      assert.equal(e.code, 'open-prerequisites');
      assert.equal(e.data.path, '2.1');
      assert.equal(e.data.openCount, 2);
      assert.deepEqual(e.data.prerequisites, [
        { key: 'b', path: '1.2', title: 'beta' },
        { key: 'a1', path: '1.1.1', title: 'alpha-child' },
      ]);
      return true;
    });
    await verbs.done(n, { by: 'test', path: '2.1', force: true });
    assert.equal(n.findByKey('c').status, 'done');
    assert.equal(n.findByKey('b').status, 'pending');
  });

  test('closeAll closes descendants but never prerequisites', async () => {
    const n = await open(withAfter('r2', ['b']));
    await rejectsWith(verbs.done(n, { by: 'test', path: '2', closeAll: true }), 'open-prerequisites');
    assert.equal(n.findByKey('c').status, 'pending');
  });

  test('a prerequisite that the same close also closes does not count', async () => {
    const n = await open(withAfter('a', ['a1']));
    await verbs.done(n, { by: 'test', path: '1.1', closeAll: true });
    assert.equal(n.findByKey('a').status, 'done');
    assert.equal(n.findByKey('a1').status, 'done');
  });

  test('with closeAll, a descendant waiting on an item outside the close refuses the close', async () => {
    const n = await open(withAfter('a1', ['c']));
    await assert.rejects(
      verbs.done(n, { by: 'test', path: '1.1', closeAll: true }),
      (e) => e.code === 'open-prerequisites' && e.data.path === '1.1.1' && e.data.prerequisites[0].key === 'c',
    );
    assert.equal(n.findByKey('a1').status, 'pending');
  });

  test('edit checks the list it is about to store', async () => {
    const n = await open(withAfter('c', ['b']));
    await verbs.edit(n, { by: 'test', path: '2.1', status: 'done', removePrerequisites: ['1.2'] });
    assert.equal(n.findByKey('c').status, 'done');
    await rejectsWith(verbs.edit(n, { by: 'test', path: '1.2', status: 'done', addPrerequisites: ['1.1.1'] }), 'open-prerequisites');
    assert.equal('after' in n.findByKey('b'), false);
  });

  test('reopening ignores prerequisites', async () => {
    const n = await open((d) => {
      withAfter('c', ['b'])(d);
      d.items.find((i) => i.key === 'c').status = 'done';
    });
    await verbs.edit(n, { by: 'test', path: '2.1', status: 'pending' });
    assert.equal(n.findByKey('c').status, 'pending');
    assert.equal((await viewOf(n, '2.1')).waiting, true);
  });
});

describe('prerequisites: integrity', () => {
  test('deleting an item removes it from every prerequisite list', async () => {
    const n = await open((d) => {
      withAfter('c', ['b', 'a1'])(d);
      withAfter('b', ['a1'])(d);
    });
    await verbs.delete(n, { by: 'test', path: '1.1', recursive: true });
    assert.deepEqual(n.findByKey('c').after, ['b']);
    assert.equal('after' in n.findByKey('b'), false);
  });

  test('deleting a link to a prerequisite leaves the prerequisite in place', async () => {
    const n = await open(withAfter('c', ['b']));
    await verbs.delete(n, { by: 'test', path: '2.2' });
    assert.deepEqual(n.findByKey('c').after, ['b']);
  });

  test('validation rejects malformed prerequisite lists', () => {
    const bad = (mut) => assert.throws(
      () => validateDocument(normalizeDocument(seed(mut))),
      (e) => e.code === 'invalid-document',
    );
    bad(withAfter('a', 'b'));
    bad(withAfter('a', ['missing']));
    bad(withAfter('a', ['lb']));
    bad(withAfter('a', ['a']));
    bad(withAfter('a', ['b', 'b']));
    bad((d) => { withAfter('a', ['b'])(d); withAfter('b', ['c'])(d); withAfter('c', ['a'])(d); });
    bad((d) => { d.items.find((i) => i.key === 'lb').after = ['c']; });
  });

  test('an empty list is dropped; a list round-trips through YAML', () => {
    const empty = normalizeDocument(seed(withAfter('a', [])));
    assert.equal('after' in empty.items.find((i) => i.key === 'a'), false);
    const doc = normalizeDocument(seed(withAfter('a', ['b', 'c'])));
    const back = normalizeDocument(fromYaml(toYaml(doc)));
    validateDocument(back);
    assert.deepEqual(back.items.find((i) => i.key === 'a').after, ['b', 'c']);
  });

  test('change events report after as an updated field', () => {
    const prev = normalizeDocument(seed());
    const next = normalizeDocument(seed(withAfter('a', ['b'])));
    assert.deepEqual(diffDocuments(prev, next), [{ kind: 'updated', key: 'a', fields: ['after'] }]);
  });

  test('copy remaps prerequisites to the copied items', async () => {
    const src = await open(withAfter('a', ['c']));
    const dest = await openMemoryNoggin();
    const { mapping } = await verbs.copy(src, dest, { by: 'test' });
    assert.deepEqual(dest.findByKey(mapping.a).after, [mapping.c]);
  });
});
