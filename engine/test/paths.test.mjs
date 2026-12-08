// Golden tests — path resolution. A path is an outline number like
// 1.2.21; an item key is accepted anywhere a path is.
// CLI cases use `show --json` as a read-only probe.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runCli, makeTempNoggin, buildFixture, getTarget } from './helpers.mjs';
import { verbs, validateDocument, resolvePath, tryResolvePath, pathOf } from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';

function tree() {
  // 1 root1
  //   1.1 alpha
  //     1.1.1 alpha-kid
  //   1.2 beta
  //     1.2.1 beta-kid
  //   1.3 gamma
  // 2 root2
  return buildFixture({
    roots: [
      { title: 'root1', children: [
        { title: 'alpha', children: [{ title: 'alpha-kid' }] },
        { title: 'beta', children: [{ title: 'beta-kid' }] },
        { title: 'gamma' },
      ] },
      { title: 'root2' },
    ],
  });
}

function expectPath(file, pathArg, expected) {
  const r = runCli(['show', pathArg, '--json'], { file });
  assert.equal(r.code, 0, `${pathArg}: ${r.stderr}`);
  assert.equal(getTarget(r.json.data).path, expected, `path arg ${pathArg}`);
}

function expectError(file, pathArg, errPattern) {
  const r = runCli(['show', pathArg, '--json'], { file });
  assert.equal(r.code, 1, `${pathArg}: expected error, got code ${r.code}`);
  assert.match(r.stderr, errPattern);
}

function memoryTree() {
  const doc = {
    schemaVersion: 1,
    items: [
      { key: 'k-root', parentKey: null, title: 'root', status: 'pending', notes: [] },
      { key: 'k-a', parentKey: 'k-root', title: 'a', status: 'pending', notes: [] },
      { key: 'k-b', parentKey: 'k-root', title: 'b', status: 'pending', notes: [] },
    ],
  };
  return openMemoryNoggin({ initialDocument: doc });
}

describe('path resolution', () => {
  test('outline numbers resolve from the top level', () => {
    const n = makeTempNoggin(tree());
    try {
      expectPath(n.file, '1', '1');
      expectPath(n.file, '1.2', '1.2');
      expectPath(n.file, '1.2.1', '1.2.1');
      expectPath(n.file, '2', '2');
    } finally { n.cleanup(); }
  });

  test('a trailing dot is accepted; emitted paths never have one', () => {
    const n = makeTempNoggin(tree());
    try {
      expectPath(n.file, '1.2.', '1.2');
      expectPath(n.file, '2.', '2');
    } finally { n.cleanup(); }
  });

  test('an item key is accepted as a path', () => {
    const n = makeTempNoggin(tree());
    try {
      const betaKey = n.read().items.find((i) => i.title === 'beta').key;
      expectPath(n.file, betaKey, '1.2');
    } finally { n.cleanup(); }
  });

  test('unknown key → exit 1', () => {
    const n = makeTempNoggin(tree());
    try { expectError(n.file, 'i-nope', /no item with key 'i-nope'/); } finally { n.cleanup(); }
  });

  test('out-of-range position → exit 1', () => {
    const n = makeTempNoggin(tree());
    try { expectError(n.file, '1.9', /path not found/); } finally { n.cleanup(); }
  });

  test('position 0 → exit 1', () => {
    const n = makeTempNoggin(tree());
    try { expectError(n.file, '1.0', /not a 1-based position/); } finally { n.cleanup(); }
  });

  test('slash and relative forms are rejected', () => {
    const n = makeTempNoggin(tree());
    try {
      for (const p of ['/1', '/1/2', '1/2', '.', '..', '-', '+', './1', '../1', '-/1', '+/1']) {
        expectError(n.file, p, new RegExp(`path '${p.replace(/[.+]/g, '\\$&')}' is not valid: paths are outline numbers like 1\\.2`));
      }
    } finally { n.cleanup(); }
  });

  test('in-process: resolvePath rejects invalid forms and non-strings with path-not-found', async () => {
    const n = await memoryTree();
    try {
      for (const p of ['/1', '1/2', '.', 1, 1.2]) {
        assert.equal(tryResolvePath(n, p), null, `tryResolvePath(${JSON.stringify(p)})`);
      }
      assert.throws(() => resolvePath(n, 1.2), (e) => e.code === 'path-not-found' && /path must be a string/.test(e.message));
    } finally { await n.dispose(); }
  });

  test('in-process: verbs require keys and reject outline paths with invalid-key', async () => {
    const n = await memoryTree();
    try {
      for (const p of ['1', '1.1', '1.2.']) {
        await assert.rejects(verbs.show(n, { key: p }), (e) => e.code === 'invalid-key', p);
        await assert.rejects(verbs.done(n, { by: 'test', key: p }), (e) => e.code === 'invalid-key', p);
        await assert.rejects(verbs.add(n, { by: 'test', title: 'x', placement: { kind: 'into', anchor: p } }), (e) => e.code === 'invalid-key', p);
      }
      await assert.rejects(verbs.note(n, { by: 'test', key: 1, text: 'x' }), (e) => e.code === 'invalid-key' && /must be a string/.test(e.message));
      await assert.rejects(verbs.done(n, { by: 'test', key: 'missing-key' }), (e) => e.code === 'item-not-found');
    } finally { await n.dispose(); }
  });

  test('in-process: key works for note, done, and as a placement anchor', async () => {
    const n = await memoryTree();
    try {
      await verbs.note(n, { by: 'test', key: 'k-a', text: 'by key' });
      assert.deepEqual(n.findByKey('k-a').history.filter((h) => h.kind === 'note').map((h) => h.text), ['by key']);
      const v = await verbs.done(n, { by: 'test', key: 'k-b' });
      assert.equal(v.targetKey, 'k-b');
      assert.equal(n.findByKey('k-b').status, 'done');
      const added = await verbs.add(n, { by: 'test', title: 'c', placement: { kind: 'after', anchor: 'k-a' } });
      assert.equal(pathOf(n, n.findByKey(added.targetKey)), '1.2');
    } finally { await n.dispose(); }
  });

  test('validateDocument rejects any key starting with a digit', () => {
    for (const key of ['12', '1.2', '1.', '0abc', '1-2', '2026-12-06']) {
      assert.throws(
        () => validateDocument({ schemaVersion: 1, items: [{ key, parentKey: null, title: 't', status: 'pending', notes: [] }] }),
        (e) => e.code === 'invalid-document' && e.data.key === key,
        key,
      );
    }
    for (const key of ['a', 'k1', 'auth-fix', 'i-1-2']) {
      validateDocument({ schemaVersion: 1, items: [{ key, parentKey: null, title: 't', status: 'pending', notes: [] }] });
    }
  });

  test('validateDocument rejects a key that is not lowercase kebab-case', () => {
    for (const key of ['Lb', 'a_b', 'i-1.2', 'a--b', '-a', 'a-', 'a b']) {
      assert.throws(
        () => validateDocument({ schemaVersion: 1, items: [{ key, parentKey: null, title: 't', status: 'pending', notes: [] }] }),
        (e) => e.code === 'invalid-document' && e.data.key === key,
        key,
      );
    }
  });
});
