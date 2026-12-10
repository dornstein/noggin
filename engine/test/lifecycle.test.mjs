// CLI golden tests — done, edit. Engine golden tests — status and pause.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { runCli, makeTempNoggin, buildFixture, summarize, getTarget } from './helpers.mjs';
import { verbs, NogginError, normalizeDocument, STATE_MARKS } from '../noggin-api.mjs';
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
      // Each got its own structured status→done history entry.
      assert.equal(beta.history.at(-1).kind, 'status');
      assert.equal(beta.history.at(-1).to, 'done');
      assert.equal(betaKid.history.at(-1).kind, 'status');
      assert.equal(betaKid.history.at(-1).to, 'done');
    } finally { n.cleanup(); }
  });

  test('done on an already-done item is idempotent (no error)', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'root', children: [{ title: 'kid', status: 'done' }] }],
    }));
    try {
      const r = runCli(['done', '1.1', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const kid = n.read().items.find((i) => i.title === 'kid');
      assert.equal(kid.status, 'done');
      assert.deepEqual(kid.history ?? [], [], 'already-done idempotent: no extra history entries');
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

  test('appends structured status→done history entry on close', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'x' }],
    }));
    try {
      runCli(['done', '1', '--json'], { file: n.file });
      const item = n.read().items[0];
      assert.equal(item.status, 'done');
      assert.equal(item.closedAt, undefined, 'closedAt should not exist');
      assert.ok(Array.isArray(item.history), 'history array exists');
      const closeEntry = item.history.at(-1);
      assert.equal(closeEntry.kind, 'status');
      assert.equal(closeEntry.from, 'pending');
      assert.equal(closeEntry.to, 'done');
      assert.match(closeEntry.timestamp, /\d{4}-\d{2}-\d{2}T/);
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

  test('--open reopens and logs a done→pending status history entry', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'root', children: [{ title: 'kid', status: 'done' }] }],
    }));
    try {
      const r = runCli(['edit', '1.1', '--open', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const item = n.read().items.find((i) => i.title === 'kid');
      assert.equal(item.status, 'pending');
      assert.equal(item.history.length, 1);
      assert.equal(item.history[0].kind, 'status');
      assert.equal(item.history[0].from, 'done');
      assert.equal(item.history[0].to, 'pending');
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
      assert.deepEqual(
        kid.history.map((h) => (h.kind === 'status' ? `status:${h.from}->${h.to}` : `${h.kind}:${h.paused}`)),
        ['status:pending->in_progress', 'paused:true'],
      );
      const bad = runCli(['edit', '1.1', '--status', 'later', '--json'], { file: n.file });
      assert.equal(bad.code, 2);
      assert.match(bad.stderr, /--status must be draft, pending, in-progress, or done/);
    } finally { n.cleanup(); }
  });

  test('--done is idempotent (no second close entry on a done item)', () => {
    const n = makeTempNoggin(buildFixture({
      roots: [{ title: 'root', children: [{ title: 'kid', status: 'done', history: [{ timestamp: '2026-01-01T00:00:00.000Z', kind: 'status', to: 'done' }] }] }],
    }));
    try {
      const r = runCli(['edit', '1.1', '--done', '--json'], { file: n.file });
      assert.equal(r.code, 0, r.stderr);
      const item = n.read().items.find((i) => i.title === 'kid');
      assert.equal(item.status, 'done');
      assert.equal(item.history.length, 1, 'no extra close entry');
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
  const historySummary = (n) => n.findByKey('a').history.map((h) => (
    h.kind === 'status' ? `${h.from}->${h.to}`
    : h.kind === 'paused' ? (h.paused ? 'paused' : 'resumed')
    : h.kind
  ));
  const rejectsMisused = (p) => assert.rejects(p, (e) => e instanceof NogginError && e.code === 'option-misused');

  test('each status change logs a structured status entry; a no-op logs none', async () => {
    const n = await open();
    await verbs.edit(n, { by: 'test', key: 'a', status: 'in_progress' });
    await verbs.edit(n, { by: 'test', key: 'a', status: 'in_progress' });
    await verbs.edit(n, { by: 'test', key: 'a', status: 'pending' });
    await verbs.edit(n, { by: 'test', key: 'a', status: 'done' });
    await verbs.edit(n, { by: 'test', key: 'a', status: 'in_progress' });
    assert.equal(n.findByKey('a').status, 'in_progress');
    assert.deepEqual(historySummary(n), ['pending->in_progress', 'in_progress->pending', 'pending->done', 'done->in_progress']);
  });

  test('pause and resume keep the status and log paused entries', async () => {
    const n = await open({ status: 'in_progress' });
    await verbs.edit(n, { by: 'test', key: 'a', paused: true });
    await verbs.edit(n, { by: 'test', key: 'a', paused: true });
    assert.equal(n.findByKey('a').paused, true);
    assert.equal(n.findByKey('a').status, 'in_progress');
    await verbs.edit(n, { by: 'test', key: 'a', paused: false });
    assert.equal(n.findByKey('a').paused, undefined);
    assert.deepEqual(historySummary(n), ['paused', 'resumed']);
  });

  test('closing a paused item lifts the pause and logs only status→done', async () => {
    const n = await open({ paused: true });
    await verbs.done(n, { by: 'test', key: 'a' });
    assert.equal(n.findByKey('a').status, 'done');
    assert.equal(n.findByKey('a').paused, undefined);
    assert.deepEqual(historySummary(n), ['pending->done']);
  });

  test('refuses pausing a done item, closing while pausing, and an unknown status', async () => {
    const n = await open({ status: 'done' });
    await rejectsMisused(verbs.edit(n, { by: 'test', key: 'a', paused: true }));
    await rejectsMisused(verbs.edit(n, { by: 'test', key: 'a', status: 'done', paused: true }));
    await rejectsMisused(verbs.edit(n, { by: 'test', key: 'a', status: 'later' }));
    assert.deepEqual(historySummary(n), []);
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

describe('draft, archive, and show state filters (engine)', () => {
  const TS = '2026-01-01T00:00:00.000Z';

  test('add supports status: draft and edit transitions draft <-> pending and paused draft', async () => {
    const n = await openMemoryNoggin();
    const added = await verbs.add(n, { by: 'test', title: 'sketch', status: 'draft' });
    const key = added.targetKey;
    assert.equal(n.findByKey(key).status, 'draft');

    // Pausing a draft is allowed and resuming restores draft.
    await verbs.edit(n, { by: 'test', key, paused: true });
    assert.equal(n.findByKey(key).status, 'draft');
    assert.equal(n.findByKey(key).paused, true);
    await verbs.edit(n, { by: 'test', key, paused: false });
    assert.equal(n.findByKey(key).status, 'draft');
    assert.equal(n.findByKey(key).paused, undefined);

    await verbs.edit(n, { by: 'test', key, status: 'pending' });
    assert.equal(n.findByKey(key).status, 'pending');
  });

  test('archiving a parent with unarchived descendants refuses unless subtree or force', async () => {
    const n = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [
          { key: 'p', parentKey: null, title: 'parent', status: 'done', createdAt: TS, history: [] },
          { key: 'c1', parentKey: 'p', title: 'child 1', status: 'done', createdAt: TS, history: [] },
          { key: 'c2', parentKey: 'p', title: 'child 2', status: 'pending', createdAt: TS, history: [] },
        ],
      },
    });

    await assert.rejects(
      verbs.edit(n, { by: 'test', key: 'p', archived: true }),
      (e) => e instanceof NogginError && e.code === 'unarchived-descendants' && e.data.unarchivedCount === 2,
    );

    // force archives only the parent
    await verbs.edit(n, { by: 'test', key: 'p', archived: true, force: true });
    assert.equal(n.findByKey('p').archived, true);
    assert.equal(n.findByKey('c1').archived, undefined);

    // unarchive parent, then archive with subtree: true
    await verbs.edit(n, { by: 'test', key: 'p', archived: false });
    await verbs.edit(n, { by: 'test', key: 'p', archived: true, subtree: true });
    assert.equal(n.findByKey('p').archived, true);
    assert.equal(n.findByKey('c1').archived, true);
    assert.equal(n.findByKey('c2').archived, true);
    assert.equal(n.findByKey('c2').status, 'pending');

    // unarchive with subtree: true restores entire subtree with original statuses
    await verbs.edit(n, { by: 'test', key: 'p', archived: false, subtree: true });
    assert.equal(n.findByKey('p').archived, undefined);
    assert.equal(n.findByKey('c1').archived, undefined);
    assert.equal(n.findByKey('c2').archived, undefined);
    assert.equal(n.findByKey('c2').status, 'pending');
  });

  test('archived descendants do not block closing parent and are skipped by closeAll', async () => {
    const n = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [
          { key: 'p', parentKey: null, title: 'feature', status: 'in_progress', createdAt: TS, history: [] },
          { key: 'c1', parentKey: 'p', title: 'shelved idea', status: 'draft', archived: true, createdAt: TS, history: [] },
          { key: 'c2', parentKey: 'p', title: 'open task', status: 'pending', createdAt: TS, history: [] },
        ],
      },
    });

    // Only c2 blocks closing p; closeAll closes c2 + p and leaves archived c1 as draft + archived.
    await verbs.done(n, { by: 'test', key: 'p', closeAll: true });
    assert.equal(n.findByKey('p').status, 'done');
    assert.equal(n.findByKey('c2').status, 'done');
    assert.equal(n.findByKey('c1').status, 'draft');
    assert.equal(n.findByKey('c1').archived, true);

    // A parent with ONLY archived open descendants closes cleanly without force/closeAll.
    const n2 = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [
          { key: 'p', parentKey: null, title: 'feature', status: 'in_progress', createdAt: TS, history: [] },
          { key: 'c1', parentKey: 'p', title: 'shelved', status: 'pending', archived: true, createdAt: TS, history: [] },
        ],
      },
    });
    await verbs.done(n2, { by: 'test', key: 'p' });
    assert.equal(n2.findByKey('p').status, 'done');
    assert.equal(n2.findByKey('c1').status, 'pending');
  });

  test('show supports includeStates and excludeStates, keeping ancestors as context', async () => {
    const n = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [
          { key: 'a', parentKey: null, title: 'parent', status: 'in_progress', createdAt: TS, history: [] },
          { key: 'b', parentKey: 'a', title: 'draft kid', status: 'draft', createdAt: TS, history: [] },
          { key: 'c', parentKey: 'a', title: 'archived kid', status: 'done', archived: true, createdAt: TS, history: [] },
          { key: 'd', parentKey: null, title: 'archived root', status: 'done', archived: true, createdAt: TS, history: [] },
        ],
      },
    });

    // Default show returns everything (no default exclusions).
    const all = await verbs.show(n);
    assert.deepEqual(all.items.map((x) => x.key), ['a', 'd']);
    assert.deepEqual(all.items[0].children.map((x) => x.key), ['b', 'c']);

    // excludeStates: ['archived'] drops archived items everywhere.
    const live = await verbs.show(n, { excludeStates: ['archived'] });
    assert.deepEqual(live.items.map((x) => x.key), ['a']);
    assert.deepEqual(live.items[0].children.map((x) => x.key), ['b']);

    // includeStates: ['draft'] keeps parent 'a' as context for matching child 'b'.
    const drafts = await verbs.show(n, { includeStates: ['draft'] });
    assert.deepEqual(drafts.items.map((x) => x.key), ['a']);
    assert.deepEqual(drafts.items[0].children.map((x) => x.key), ['b']);

    // Text marks use ◌ for draft and ⌹ for archived.
    assert.equal(STATE_MARKS.draft, '◌');
    assert.equal(STATE_MARKS.archived, '⌹');
  });

  test('show state filters treat unfinished descendants of a paused item as effectively paused', async () => {
    const n = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [
          { key: 'p', parentKey: null, title: 'paused tranche', status: 'in_progress', paused: true, createdAt: TS, history: [] },
          { key: 'c1', parentKey: 'p', title: 'open child', status: 'pending', createdAt: TS, history: [] },
          { key: 'c2', parentKey: 'c1', title: 'active grandchild', status: 'in_progress', createdAt: TS, history: [] },
          { key: 'd1', parentKey: 'p', title: 'done child', status: 'done', createdAt: TS, history: [] },
          { key: 'a', parentKey: null, title: 'active root', status: 'pending', createdAt: TS, history: [] },
          { key: 'l', parentKey: 'a', linkTo: 'c1', createdAt: TS },
          { key: 'ap', parentKey: null, title: 'archived paused parent', status: 'pending', paused: true, archived: true, createdAt: TS, history: [] },
          { key: 'ac', parentKey: 'ap', title: 'live child under archived paused', status: 'pending', createdAt: TS, history: [] },
        ],
      },
    });

    // Hiding paused hides p's unfinished subtree (c1, c2) and link l -> c1,
    // keeps done child d1 (with p as context), and does not treat archived-paused ap as holding live child ac.
    const hidePaused = await verbs.show(n, { excludeStates: ['paused'] });
    assert.deepEqual(hidePaused.items.map((x) => x.key), ['p', 'a', 'ap']);
    assert.deepEqual(hidePaused.items[0].children.map((x) => x.key), ['d1']);
    assert.deepEqual(hidePaused.items[1].children.map((x) => x.key), []);
    assert.deepEqual(hidePaused.items[2].children.map((x) => x.key), ['ac']);

    // Hiding both paused and done drops p entirely.
    const hidePausedAndDone = await verbs.show(n, { excludeStates: ['paused', 'done'] });
    assert.deepEqual(hidePausedAndDone.items.map((x) => x.key), ['a', 'ap']);

    // includeStates: ['paused'] includes p, c1, c2, and link l -> c1, while excluding d1 and ac.
    const onlyPaused = await verbs.show(n, { includeStates: ['paused'] });
    assert.deepEqual(onlyPaused.items.map((x) => x.key), ['p', 'a']);
    assert.deepEqual(onlyPaused.items[0].children.map((x) => x.key), ['c1']);
    assert.deepEqual(onlyPaused.items[0].children[0].children.map((x) => x.key), ['c2']);
    assert.deepEqual(onlyPaused.items[1].children.map((x) => x.key), ['l']);
  });

  test('copy preserves archived flag', async () => {
    const src = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [{ key: 'a', parentKey: null, title: 'alpha', status: 'draft', archived: true, createdAt: TS, history: [] }],
      },
    });
    const dest = await openMemoryNoggin();
    await verbs.copy(src, dest, { by: 'test' });
    assert.equal(dest.items[0].status, 'draft');
    assert.equal(dest.items[0].archived, true);
  });
});
