// CLI golden tests — done, edit.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runCli, makeTempNoggin, buildFixture, summarize, getTarget } from './helpers.mjs';

function tree() {
  // 1 root1
  //   1.1 alpha
  //   1.2 beta
  //     1.2.1 beta-kid
  // 2 root2
  return buildFixture({
    roots: [
      { title: 'root1', children: [{ title: 'alpha' }, { title: 'beta', children: [{ title: 'beta-kid' }] }] },
      { title: 'root2' },
    ],
  });
}

describe('done', () => {
  test('mark by path; view targets the item', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['done', '1.1', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const sum = summarize(n.read());
      assert.equal(sum.roots[0].children[0].done, true);
      assert.equal(getTarget(r.json.data).path, '1.1');
    } finally { n.cleanup(); }
  });

  test('mark by key', () => {
    const n = makeTempNoggin(tree());
    try {
      const alpha = n.read().items.find((i) => i.title === 'alpha');
      const r = runCli(['done', alpha.key, '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      assert.equal(r.json.data.targetKey, alpha.key);
      assert.equal(summarize(n.read()).roots[0].children[0].done, true);
    } finally { n.cleanup(); }
  });

  test('refuses when target has open descendants', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['done', '1.2', '--json'], { file: n.file });
      assert.equal(r.code, 1);
      assert.match(r.stderr, /open descendant/);
    } finally { n.cleanup(); }
  });

  test('--force closes the target leaving open descendants alone', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['done', '1.2', '--force', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const items = n.read().items;
      const beta = items.find((i) => i.title === 'beta');
      const betaKid = items.find((i) => i.title === 'beta-kid');
      assert.equal(beta.done, true, 'target closed');
      assert.equal(betaKid.done, false, 'descendant left open');
    } finally { n.cleanup(); }
  });

  test('--close-all closes every open descendant first, then the target', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['done', '1.2', '--close-all', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const items = n.read().items;
      const beta = items.find((i) => i.title === 'beta');
      const betaKid = items.find((i) => i.title === 'beta-kid');
      assert.equal(betaKid.done, true, 'descendant closed');
      assert.equal(beta.done, true, 'target closed');
      // Each got its own system close note.
      assert.equal(beta.notes[beta.notes.length - 1].text, 'closed');
      assert.equal(betaKid.notes[betaKid.notes.length - 1].text, 'closed');
    } finally { n.cleanup(); }
  });

  test('done on an already-done item is idempotent (no error)', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'root', children: [{ title: 'kid', done: true }] }],
    }));
    try {
      const r = runCli(['done', '1.1', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      // No duplicate close note (it was never explicitly closed via the CLI
      // either, but more importantly: idempotent means no new note added).
      const kid = n.read().items.find((i) => i.title === 'kid');
      assert.equal(kid.done, true);
      assert.deepEqual(kid.notes ?? [], [], 'already-done idempotent: no extra notes');
    } finally { n.cleanup(); }
  });

  test('no path → path-required (exit 2)', () => {
    const n = makeTempNoggin(buildFixture({ roots: [{ title: 'x' }] }));
    try {
      const r = runCli(['done', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /path required/);
      assert.equal(n.read().items[0].done, false);
    } finally { n.cleanup(); }
  });

  test('appends system close note on close', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'x' }],
    }));
    try {
      runCli(['done', '1', '--json'], { file: n.file });
      const item = n.read().items[0];
      assert.equal(item.done, true);
      assert.equal(item.closedAt, undefined, 'closedAt should not exist');
      assert.ok(Array.isArray(item.notes), 'notes array exists');
      const closeNote = item.notes[item.notes.length - 1];
      assert.equal(closeNote.text, 'closed');
      assert.match(closeNote.timestamp, /\d{4}-\d{2}-\d{2}T/);
    } finally { n.cleanup(); }
  });
});

describe('edit', () => {
  test('--done marks target done', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.1', '--done', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const sum = summarize(n.read());
      assert.equal(sum.roots[0].children[0].done, true);
      assert.equal(getTarget(r.json.data).path, '1.1');
    } finally { n.cleanup(); }
  });

  test('--open reopens without adding a note', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'root', children: [{ title: 'kid', done: true }] }],
    }));
    try {
      const r = runCli(['edit', '1.1', '--open', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const item = n.read().items.find((i) => i.title === 'kid');
      assert.equal(item.done, false);
      assert.deepEqual(item.notes ?? [], [], '--open does not add or modify notes');
    } finally { n.cleanup(); }
  });

  test('--done is idempotent (no second close note on a done item)', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'root', children: [{ title: 'kid', done: true, notes: ['closed'] }] }],
    }));
    try {
      const r = runCli(['edit', '1.1', '--done', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const item = n.read().items.find((i) => i.title === 'kid');
      assert.equal(item.done, true);
      assert.equal(item.notes.length, 1, 'no extra close note');
    } finally { n.cleanup(); }
  });

  test('--open is idempotent on an already-open item', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.1', '--open', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      assert.equal(summarize(n.read()).roots[0].children[0].done, false);
    } finally { n.cleanup(); }
  });

  test('--done and --open together → exit 2', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.1', '--done', '--open', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /mutually exclusive/);
    } finally { n.cleanup(); }
  });

  test('no state and no title → exit 2', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.1', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /nothing to edit/);
    } finally { n.cleanup(); }
  });

  test('--done refused on item with open descendants (no --force/--close-all)', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.2', '--done', '--json'], { file: n.file });
      assert.equal(r.code, 1);
      assert.match(r.stderr, /open descendant/);
    } finally { n.cleanup(); }
  });

  test('--done --force closes the target and leaves descendants open', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.2', '--done', '--force', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const items = n.read().items;
      assert.equal(items.find((i) => i.title === 'beta').done, true);
      assert.equal(items.find((i) => i.title === 'beta-kid').done, false);
    } finally { n.cleanup(); }
  });

  test('--done --close-all closes descendants too', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.2', '--done', '--close-all', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const items = n.read().items;
      assert.equal(items.find((i) => i.title === 'beta').done, true);
      assert.equal(items.find((i) => i.title === 'beta-kid').done, true);
    } finally { n.cleanup(); }
  });

  test('--force without --done → exit 2', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.1', '--open', '--force', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /--force only applies when closing/);
    } finally { n.cleanup(); }
  });

  test('--close-all without --done → exit 2', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.1', '--title', 'X', '--close-all', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /--close-all only applies when closing/);
    } finally { n.cleanup(); }
  });

  test('--title alone renames without touching state', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.1', '--title', 'renamed', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const sum = summarize(n.read());
      assert.equal(sum.roots[0].children[0].title, 'renamed');
      assert.equal(sum.roots[0].children[0].done, false);
    } finally { n.cleanup(); }
  });

  test('--done + --title in one call', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.1', '--done', '--title', 'finished', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const items = n.read().items;
      const it = items.find((i) => i.title === 'finished');
      assert.ok(it, 'renamed');
      assert.equal(it.done, true, 'closed');
    } finally { n.cleanup(); }
  });

  test('no path → path-required (exit 2)', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '--title', 'x', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /path required/);
    } finally { n.cleanup(); }
  });
});
