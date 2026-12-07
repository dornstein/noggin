// CLI golden tests — add verb.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runCli, makeTempNoggin, buildFixture, summarize, getTarget } from './helpers.mjs';

function withTree() {
  // 1 root1
  //   1.1 alpha
  //   1.2 beta
  // 2 root2
  return buildFixture({
    roots: [
      { title: 'root1', children: [{ title: 'alpha' }, { title: 'beta' }] },
      { title: 'root2' },
    ],
  });
}

describe('add', () => {
  test('default placement is the end of the top level', () => {
    const n = makeTempNoggin(withTree());
    try {
      const r = runCli(['add', 'gamma', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const sum = summarize(n.read());
      assert.deepEqual(sum.roots.map((c) => c.title), ['root1', 'root2', 'gamma']);
      assert.deepEqual(sum.roots[0].children.map((c) => c.title), ['alpha', 'beta']);
      assert.equal(r.json.data.targetKey, getTarget(r.json.data).key);
      assert.equal(getTarget(r.json.data).title, 'gamma');
      assert.equal(getTarget(r.json.data).path, '3');
    } finally { n.cleanup(); }
  });

  test('--into <key> places under the keyed item', () => {
    const n = makeTempNoggin(withTree());
    try {
      const alphaKey = n.read().items.find((i) => i.title === 'alpha').key;
      const r = runCli(['add', 'inner', '--into', alphaKey, '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      assert.equal(getTarget(r.json.data).path, '1.1.1');
    } finally { n.cleanup(); }
  });

  test('anchor path with a trailing dot resolves', () => {
    const n = makeTempNoggin(withTree());
    try {
      const r = runCli(['add', 'inner', '--into', '1.2.', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      assert.equal(getTarget(r.json.data).path, '1.2.1');
    } finally { n.cleanup(); }
  });

  test('--into <path> appends as last child of anchor', () => {
    const n = makeTempNoggin(withTree());
    try {
      const r = runCli(['add', 'inner', '--into', '1.1', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const sum = summarize(n.read());
      assert.equal(sum.roots[0].children[0].children[0].title, 'inner');
      assert.equal(getTarget(r.json.data).path, '1.1.1');
    } finally { n.cleanup(); }
  });

  test('--before <path> inserts as sibling before anchor', () => {
    const n = makeTempNoggin(withTree());
    try {
      const r = runCli(['add', 'pre-alpha', '--before', '1.1', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const sum = summarize(n.read());
      assert.deepEqual(
        sum.roots[0].children.map((c) => c.title),
        ['pre-alpha', 'alpha', 'beta'],
      );
      assert.equal(getTarget(r.json.data).path, '1.1');
    } finally { n.cleanup(); }
  });

  test('--after <path> inserts as sibling after anchor', () => {
    const n = makeTempNoggin(withTree());
    try {
      const r = runCli(['add', 'mid', '--after', '1.1', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const sum = summarize(n.read());
      assert.deepEqual(
        sum.roots[0].children.map((c) => c.title),
        ['alpha', 'mid', 'beta'],
      );
      assert.equal(getTarget(r.json.data).path, '1.2');
    } finally { n.cleanup(); }
  });

  test('mutually exclusive: --before and --after together → exit 2', () => {
    const n = makeTempNoggin(withTree());
    try {
      const r = runCli(['add', 'x', '--before', '1.1', '--after', '1.2', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /mutually exclusive/);
    } finally { n.cleanup(); }
  });

  test('placement flag without value → exit 2', () => {
    const n = makeTempNoggin(withTree());
    try {
      const r = runCli(['add', 'x', '--into', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /requires a value/);
    } finally { n.cleanup(); }
  });

  test('multi-word title via positional; --title flag overrides positional', () => {
    const n = makeTempNoggin();
    try {
      const r1 = runCli(['add', 'review', 'design', 'doc', '--json'], { file: n.file });
      assert.equal(r1.code, 0, r1.stderr);
      assert.equal(getTarget(r1.json.data).title, 'review design doc');
      const r2 = runCli(['add', 'ignored', '--title', 'wins', '--json'], { file: n.file });
      assert.equal(r2.code, 0, r2.stderr);
      assert.equal(getTarget(r2.json.data).title, 'wins');
    } finally { n.cleanup(); }
  });

  test('records createdAt, createdBy, and initial created history entry; no legacy fields', () => {
    const n = makeTempNoggin();
    try {
      runCli(['add', 'x', '--json'], { file: n.file });
      const store = n.read();
      const item = store.items[0];
      assert.ok(item.createdAt, 'createdAt should be set');
      assert.ok(item.createdBy, 'createdBy should be set');
      assert.equal(item.pushedAt, undefined);
      assert.equal(item.closedAt, undefined);
      assert.equal('active' in store, false);
      assert.equal(item.notes, undefined);
      assert.equal(item.history.length, 1);
      assert.equal(item.history[0].kind, 'created');
      assert.equal(item.history[0].by, item.createdBy);
      assert.equal(item.status, 'pending');
    } finally { n.cleanup(); }
  });

  test('JSON output: recursive tree trims ancestor-siblings, target depth lists peers', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [
        { title: 'a', children: [{ title: 'a1' }] },
        { title: 'b' }, // sibling of root ancestor — must be trimmed
      ],
    }));
    try {
      const r = runCli(['add', 'new', '--into', '1', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const { items, targetKey } = r.json.data;
      assert.equal(getTarget(r.json.data).path, '1.2');
      assert.equal(items.length, 1);
      assert.equal(items[0].title, 'a');
      assert.deepEqual(items[0].children.map((c) => c.title), ['a1', 'new']);
      const a1 = items[0].children.find((c) => c.title === 'a1');
      const target = items[0].children.find((c) => c.key === targetKey);
      assert.equal('children' in a1, false);
      assert.deepEqual(target.children, []);
    } finally { n.cleanup(); }
  });

  test('missing title → exit 2', () => {
    const n = makeTempNoggin(withTree());
    try {
      const r = runCli(['add', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /title required/);
    } finally { n.cleanup(); }
  });

  test('into empty store with no placement → root', () => {
    const n = makeTempNoggin();
    try {
      const r = runCli(['add', 'first', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const sum = summarize(n.read());
      assert.deepEqual(sum.roots.map((r) => r.title), ['first']);
      assert.equal(getTarget(r.json.data).path, '1');
    } finally { n.cleanup(); }
  });
});
