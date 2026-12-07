// CLI golden tests — note, edit (title), show, delete.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runCli, makeTempNoggin, buildFixture, summarize, getTarget } from './helpers.mjs';

function tree() {
  return buildFixture({
    roots: [
      { title: 'root1', children: [{ title: 'alpha' }, { title: 'beta', children: [{ title: 'beta-kid' }] }] },
      { title: 'root2' },
    ],
  });
}

describe('note', () => {
  test('appends to the item at the path; view targets it', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['note', '1.2', 'note', 'on', 'beta', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const sum = summarize(n.read());
      assert.deepEqual(sum.roots[0].children[1].notes, ['note on beta']);
      assert.equal(getTarget(r.json.data).path, '1.2');
    } finally { n.cleanup(); }
  });

  test('appends to the item named by key', () => {
    const n = makeTempNoggin(tree());
    try {
      const key = n.read().items.find((i) => i.title === 'root2').key;
      const r = runCli(['note', key, 'by key', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      assert.deepEqual(summarize(n.read()).roots[1].notes, ['by key']);
    } finally { n.cleanup(); }
  });

  test('first positional is always the path', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['note', 'hello', 'world', '--json'], { file: n.file });
      assert.equal(r.code, 1);
      assert.match(r.stderr, /no item with key 'hello'/);
    } finally { n.cleanup(); }
  });

  test('missing text → exit 2', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['note', '1', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /text required/);
    } finally { n.cleanup(); }
  });

  test('no path → path-required (exit 2)', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['note', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /path required/);
    } finally { n.cleanup(); }
  });

  test('stamps timestamp and author on the note history entry', () => {
    const n = makeTempNoggin(tree());
    try {
      runCli(['note', '1', 'tick', '--json'], { file: n.file });
      const item = n.read().items.find((i) => i.title === 'root1');
      assert.equal(item.history.length, 1);
      assert.equal(item.history[0].kind, 'note');
      assert.match(item.history[0].timestamp, /\d{4}-\d{2}-\d{2}T/);
      assert.ok(item.history[0].by);
      assert.equal(item.history[0].text, 'tick');
    } finally { n.cleanup(); }
  });
});

describe('edit (title operations — formerly `retitle`)', () => {
  test('renames by path', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.1', '--title', 'first', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      assert.equal(summarize(n.read()).roots[0].children[0].title, 'first');
    } finally { n.cleanup(); }
  });

  test('setting the same title is idempotent (no error)', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.1', '--title', 'alpha', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      assert.equal(summarize(n.read()).roots[0].children[0].title, 'alpha');
    } finally { n.cleanup(); }
  });

  test('no state and no title → exit 2', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /nothing to edit/);
    } finally { n.cleanup(); }
  });
});

describe('show', () => {
  test('bare show: whole tree, targetKey null, every subtree expanded', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [
        { title: 'r', children: [{ title: 'a', children: [{ title: 'a1' }] }, { title: 'b' }] },
        { title: 's' },
      ],
    }));
    try {
      const r = runCli(['show', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const { items, targetKey } = r.json.data;
      assert.equal(targetKey, null);
      const shape = (node) => ({ path: node.path, title: node.title, children: node.children?.map(shape) });
      assert.deepEqual(items.map(shape), [
        { path: '1', title: 'r', children: [
          { path: '1.1', title: 'a', children: [{ path: '1.1.1', title: 'a1', children: [] }] },
          { path: '1.2', title: 'b', children: [] },
        ] },
        { path: '2', title: 's', children: [] },
      ]);
    } finally { n.cleanup(); }
  });

  test('bare show on an empty noggin: empty items, targetKey null', () => {
    const n = makeTempNoggin();
    try {
      const r = runCli(['show', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      assert.equal(r.json.data.targetKey, null);
      assert.deepEqual(r.json.data.items, []);
    } finally { n.cleanup(); }
  });

  test('by path', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['show', '1.2', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const target = getTarget(r.json.data);
      assert.equal(target.path, '1.2');
      assert.deepEqual(target.children.map((c) => c.title), ['beta-kid']);
    } finally { n.cleanup(); }
  });

  test('--no-children: target.children field is omitted', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['show', '1', '--no-children', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const target = getTarget(r.json.data);
      // --no-children omits the `children` field entirely (no field rather than null).
      assert.equal('children' in target, false);
    } finally { n.cleanup(); }
  });

  test('--with-notes includes note bodies in human output', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'root', notes: ['n1', 'n2'] }],
    }));
    try {
      const r = runCli(['show', '1', '--with-notes'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      assert.match(r.stdout, /n1/);
      assert.match(r.stdout, /n2/);
    } finally { n.cleanup(); }
  });

  test('--with-siblings adds ancestor siblings (as leaves) along the spine', () => {
    // tree: 1 root1{1.1 alpha, 1.2 beta{1.2.1 beta-kid}}, 2 root2
    // Show 1.2.1: default shows only the spine (root1→beta→beta-kid),
    // trimming root1's sibling alpha. --with-siblings keeps alpha as a leaf.
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['show', '1.2.1', '--with-siblings', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const [root1] = r.json.data.items;
      assert.equal(root1.title, 'root1');
      const titles = root1.children.map((c) => c.title);
      // root1's full child row, NOT just the spine descent.
      assert.deepEqual(titles, ['alpha', 'beta']);
      // alpha is a leaf (ancestor sibling): no `children` field.
      const alpha = root1.children.find((c) => c.title === 'alpha');
      assert.equal('children' in alpha, false);
      // beta keeps its expanded subtree.
      const beta = root1.children.find((c) => c.title === 'beta');
      assert.deepEqual(beta.children.map((c) => c.title), ['beta-kid']);
    } finally { n.cleanup(); }
  });

  test('--with-descendants expands the target subtree recursively', () => {
    // Show 1 with --with-descendants: every descendant gets a `children` field.
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['show', '1', '--with-descendants', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const target = getTarget(r.json.data);
      assert.equal(target.title, 'root1');
      const beta = target.children.find((c) => c.title === 'beta');
      // beta normally would be a leaf; with --with-descendants it has its kids.
      assert.deepEqual(beta.children.map((c) => c.title), ['beta-kid']);
      // beta-kid has no kids; --with-descendants still emits an empty `children`.
      const betaKid = beta.children[0];
      assert.deepEqual(betaKid.children, []);
      // alpha (also under root1) is expanded — empty children.
      const alpha = target.children.find((c) => c.title === 'alpha');
      assert.deepEqual(alpha.children, []);
    } finally { n.cleanup(); }
  });

  test('--with-all combines --with-siblings and --with-descendants', () => {
    // Show 1.2.1 with --with-all: root1's siblings appear; beta's whole subtree expands.
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['show', '1.2.1', '--with-all', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      // withSiblings: root1's sibling row in root1.children includes alpha (as leaf).
      const root1 = r.json.data.items[0];
      assert.ok(root1.children.some((c) => c.title === 'alpha'));
      // withDescendants applies at the target (beta-kid) — it gets a children: [].
      const target = getTarget(r.json.data);
      assert.deepEqual(target.children, []);
    } finally { n.cleanup(); }
  });

  test('--with-descendants and --no-children are mutually exclusive', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['show', '1', '--with-descendants', '--no-children', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /mutually exclusive/);
    } finally { n.cleanup(); }
  });
});

describe('delete', () => {
  test('leaf item removed; view is the parent view', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['delete', '1.1', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const sum = summarize(n.read());
      assert.deepEqual(sum.roots[0].children.map((c) => c.title), ['beta']);
      const parent = getTarget(r.json.data.view);
      assert.equal(parent.title, 'root1');
      assert.equal(parent.path, '1');
      assert.deepEqual(parent.children.map((c) => c.title), ['beta']);
    } finally { n.cleanup(); }
  });

  test('refuses item with descendants without --recursive', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['delete', '1.2', '--json'], { file: n.file });
      assert.equal(r.code, 1);
      assert.match(r.stderr, /descendant/);
    } finally { n.cleanup(); }
  });

  test('--recursive removes whole subtree', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['delete', '1.2', '--recursive', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const sum = summarize(n.read());
      assert.deepEqual(sum.roots[0].children.map((c) => c.title), ['alpha']);
    } finally { n.cleanup(); }
  });

  test('deleting a top-level item → view is null', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'only' }],
    }));
    try {
      const r = runCli(['delete', '1', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      assert.equal(r.json.data.deleted.path, '1');
      assert.equal(r.json.data.deleted.title, 'only');
      // descendantCount:0 and view:null both pruned (their defaults).
      assert.equal(r.json.data.descendantCount, undefined);
      assert.equal(r.json.data.view, undefined);
      assert.deepEqual(n.read().items, []);
    } finally { n.cleanup(); }
  });

  test('missing path → exit 2', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['delete', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /path required/);
    } finally { n.cleanup(); }
  });
});
