// CLI golden tests — done, edit. Engine golden tests — status and pause.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runCli, makeTempNoggin, buildFixture, summarize, getTarget } from './helpers.mjs';
import { verbs, NogginError, normalizeDocument } from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';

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
      assert.equal(sum.roots[0].children[0].status, 'done');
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
      assert.equal(summarize(n.read()).roots[0].children[0].status, 'done');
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
      assert.equal(beta.status, 'done', 'target closed');
      assert.equal(betaKid.status, 'pending', 'descendant left open');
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
      assert.equal(betaKid.status, 'done', 'descendant closed');
      assert.equal(beta.status, 'done', 'target closed');
      // Each got its own system close note.
      assert.equal(beta.notes[beta.notes.length - 1].text, 'closed');
      assert.equal(betaKid.notes[betaKid.notes.length - 1].text, 'closed');
    } finally { n.cleanup(); }
  });

  test('done on an already-done item is idempotent (no error)', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'root', children: [{ title: 'kid', status: 'done' }] }],
    }));
    try {
      const r = runCli(['done', '1.1', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      // No duplicate close note (it was never explicitly closed via the CLI
      // either, but more importantly: idempotent means no new note added).
      const kid = n.read().items.find((i) => i.title === 'kid');
      assert.equal(kid.status, 'done');
      assert.deepEqual(kid.notes ?? [], [], 'already-done idempotent: no extra notes');
    } finally { n.cleanup(); }
  });

  test('no path → path-required (exit 2)', () => {
    const n = makeTempNoggin(buildFixture({ roots: [{ title: 'x' }] }));
    try {
      const r = runCli(['done', '--json'], { file: n.file });
      assert.equal(r.code, 2);
      assert.match(r.stderr, /path required/);
      assert.equal(n.read().items[0].status, 'pending');
    } finally { n.cleanup(); }
  });

  test('appends system close note on close', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'x' }],
    }));
    try {
      runCli(['done', '1', '--json'], { file: n.file });
      const item = n.read().items[0];
      assert.equal(item.status, 'done');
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
      assert.equal(sum.roots[0].children[0].status, 'done');
      assert.equal(getTarget(r.json.data).path, '1.1');
    } finally { n.cleanup(); }
  });

  test('--open reopens and leaves a "reopened" note', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'root', children: [{ title: 'kid', status: 'done' }] }],
    }));
    try {
      const r = runCli(['edit', '1.1', '--open', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const item = n.read().items.find((i) => i.title === 'kid');
      assert.equal(item.status, 'pending');
      assert.deepEqual(item.notes.map((x) => x.text), ['reopened']);
    } finally { n.cleanup(); }
  });

  test('--status in-progress and --pause map to status and paused', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.1', '--status', 'in-progress', '--pause', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const kid = summarize(n.read()).roots[0].children[0];
      assert.equal(kid.status, 'in_progress');
      assert.equal(kid.paused, true);
      assert.deepEqual(kid.notes, ['started', 'paused']);
      const bad = runCli(['edit', '1.1', '--status', 'later', '--json'], { file: n.file });
      assert.equal(bad.code, 2);
      assert.match(bad.stderr, /--status must be pending, in-progress, or done/);
    } finally { n.cleanup(); }
  });

  test('--done is idempotent (no second close note on a done item)', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'root', children: [{ title: 'kid', status: 'done', notes: ['closed'] }] }],
    }));
    try {
      const r = runCli(['edit', '1.1', '--done', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const item = n.read().items.find((i) => i.title === 'kid');
      assert.equal(item.status, 'done');
      assert.equal(item.notes.length, 1, 'no extra close note');
    } finally { n.cleanup(); }
  });

  test('--open is idempotent on an already-open item', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.1', '--open', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      assert.equal(summarize(n.read()).roots[0].children[0].status, 'pending');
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
      assert.equal(items.find((i) => i.title === 'beta').status, 'done');
      assert.equal(items.find((i) => i.title === 'beta-kid').status, 'pending');
    } finally { n.cleanup(); }
  });

  test('--done --close-all closes descendants too', () => {
    const n = makeTempNoggin(tree());
    try {
      const r = runCli(['edit', '1.2', '--done', '--close-all', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const items = n.read().items;
      assert.equal(items.find((i) => i.title === 'beta').status, 'done');
      assert.equal(items.find((i) => i.title === 'beta-kid').status, 'done');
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
      assert.equal(sum.roots[0].children[0].status, 'pending');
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
      assert.equal(it.status, 'done', 'closed');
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

describe('status and pause (engine)', () => {
  const TS = '2026-01-01T00:00:00.000Z';
  const open = (extra = {}) => openMemoryNoggin({
    initialDocument: {
      schemaVersion: 1,
      items: [{ key: 'a', parentKey: null, title: 'alpha', status: 'pending', createdAt: TS, notes: [], ...extra }],
    },
  });
  const notesOf = (n) => n.findByKey('a').notes.map((x) => x.text);
  const rejectsMisused = (p) => assert.rejects(p, (e) => e instanceof NogginError && e.code === 'option-misused');

  test('each status change leaves its note; a no-op change leaves none', async () => {
    const n = await open();
    await verbs.edit(n, { by: 'test', path: '1', status: 'in_progress' });
    await verbs.edit(n, { by: 'test', path: '1', status: 'in_progress' });
    await verbs.edit(n, { by: 'test', path: '1', status: 'pending' });
    await verbs.edit(n, { by: 'test', path: '1', status: 'done' });
    await verbs.edit(n, { by: 'test', path: '1', status: 'in_progress' });
    assert.equal(n.findByKey('a').status, 'in_progress');
    assert.deepEqual(notesOf(n), ['started', 'not started', 'closed', 'reopened']);
  });

  test('pause and resume keep the status and leave notes', async () => {
    const n = await open({ status: 'in_progress' });
    await verbs.edit(n, { by: 'test', path: '1', paused: true });
    await verbs.edit(n, { by: 'test', path: '1', paused: true });
    assert.equal(n.findByKey('a').paused, true);
    assert.equal(n.findByKey('a').status, 'in_progress');
    await verbs.edit(n, { by: 'test', path: '1', paused: false });
    assert.equal(n.findByKey('a').paused, undefined);
    assert.deepEqual(notesOf(n), ['paused', 'resumed']);
  });

  test('closing a paused item lifts the pause and writes only "closed"', async () => {
    const n = await open({ paused: true });
    await verbs.done(n, { by: 'test', path: '1' });
    assert.equal(n.findByKey('a').status, 'done');
    assert.equal(n.findByKey('a').paused, undefined);
    assert.deepEqual(notesOf(n), ['closed']);
  });

  test('refuses pausing a done item, closing while pausing, and an unknown status', async () => {
    const n = await open({ status: 'done' });
    await rejectsMisused(verbs.edit(n, { by: 'test', path: '1', paused: true }));
    await rejectsMisused(verbs.edit(n, { by: 'test', path: '1', status: 'done', paused: true }));
    await rejectsMisused(verbs.edit(n, { by: 'test', path: '1', status: 'later' }));
    assert.deepEqual(notesOf(n), []);
  });

  test('a legacy `done` flag is read as status', () => {
    const doc = normalizeDocument({
      schemaVersion: 1,
      items: [
        { key: 'x', parentKey: null, title: 'x', done: true, createdAt: TS, notes: [] },
        { key: 'y', parentKey: null, title: 'y', done: false, createdAt: TS, notes: [] },
      ],
    });
    assert.deepEqual(doc.items.map((i) => [i.status, 'done' in i]), [['done', false], ['pending', false]]);
  });

  test('copy preserves status and paused', async () => {
    const src = await open({ status: 'in_progress', paused: true });
    const dest = await openMemoryNoggin();
    await verbs.copy(src, dest, { by: 'test' });
    const copied = dest.items[0];
    assert.equal(copied.status, 'in_progress');
    assert.equal(copied.paused, true);
  });
});
