// Multi-session concurrency behavioral test suite (TDD foundation).
//
// Models 5 independent sessions (Copilot sessions, MCP servers, CLI, Desktop,
// VS Code) operating concurrently on the same `.noggin.yaml` file.
//
// Structure:
//   1. Baseline guarantees — existing invariants that pass today and MUST stay
//      green throughout concurrency refactors.
//   2. Seam #1 (Transactional read-validate-write) — deterministic TOCTOU
//      scenarios using independent handles whose in-memory snapshots are stale
//      relative to disk (mirroring the real-world 50ms fs.watch debounce,
//      2000ms poll window, or lock-wait gap).
//   3. Seam #3 (Read/write hygiene & file-provider lock robustness) — read-only
//      `show` behavior, fresh reads without watcher, orphaned lock recovery,
//      and a 5-session mixed concurrent workload stress test.
//
// Behavioral only: tests assert observable outcomes through the public engine
// API (`openNoggin`, `openFileNoggin`, `verbs.*`) without coupling to internal
// implementation details (such as `transact` method names or op shapes).

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { openNoggin, verbs, isLink } from '../noggin-api.mjs';
import '../providers/file.mjs';
import { openFileNoggin } from '../providers/file.mjs';
import { fromYaml } from '../serializers/yaml.mjs';
import { waitFor } from './provider-fixtures.mjs';

async function withTempNoggin(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-multi-sess-'));
  const file = path.join(dir, '.noggin.yaml');
  try {
    return await fn({ dir, file, uri: `file://${file}` });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Open `count` independent handles pointing at `file` with watcher and poll
 * disabled (`shared: false`, `watch: false`, `pollIntervalMs: 0`).
 *
 * This reproduces the exact real-world staleness window (between another
 * session committing to disk and this handle reloading) deterministically,
 * without depending on timer races.
 */
async function openStaleHandles(file, count) {
  const handles = [];
  for (let i = 0; i < count; i++) {
    handles.push(await openFileNoggin(file, { watch: false, pollIntervalMs: 0, shared: false }));
  }
  return handles;
}

/** Open `count` independent watched handles (simulating live peer sessions). */
async function openWatchedHandles(file, count) {
  const handles = [];
  for (let i = 0; i < count; i++) {
    handles.push(await openFileNoggin(file, { watch: true, pollIntervalMs: 200, shared: false }));
  }
  return handles;
}

async function disposeAll(handles) {
  await Promise.all(handles.map((h) => h.dispose().catch(() => {})));
}

function readDiskDoc(file) {
  return fromYaml(fs.readFileSync(file, 'utf8'));
}

function diskItem(file, key) {
  return readDiskDoc(file).items.find((i) => i.key === key) || null;
}

// ── 1. Baseline guarantees (must stay GREEN) ─────────────────────────────────

describe('multi-session baseline guarantees (must stay green)', () => {
  it('5 concurrent handles adding items at top level lose no items and produce unique keys', async () => {
    await withTempNoggin(async ({ file }) => {
      const handles = await openWatchedHandles(file, 5);
      try {
        const perSession = 4;
        await Promise.all(
          handles.flatMap((h, s) =>
            Array.from({ length: perSession }, (_, i) =>
              verbs.add(h, { by: `agent:copilot/s${s + 1}`, title: `s${s + 1}-item-${i}` }),
            ),
          ),
        );

        const doc = readDiskDoc(file);
        assert.equal(doc.items.length, 5 * perSession);
        const keys = new Set(doc.items.map((i) => i.key));
        assert.equal(keys.size, 5 * perSession, 'every added item must have a unique key');

        await waitFor(
          () => handles.every((h) => h.items.length === 5 * perSession),
          { label: 'all 5 handles converge to 20 items', timeoutMs: 3000 },
        );
      } finally {
        await disposeAll(handles);
      }
    });
  });

  it('5 concurrent handles appending notes to the same item by key lose no notes', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const added = await verbs.add(seed, { by: 'user', title: 'Shared target' });
      const targetKey = added.targetKey;
      await seed.dispose();

      const handles = await openStaleHandles(file, 5);
      try {
        await Promise.all(
          handles.map((h, i) =>
            verbs.note(h, { by: `agent:copilot/s${i + 1}`, key: targetKey, text: `note from s${i + 1}` }),
          ),
        );

        const item = diskItem(file, targetKey);
        const texts = item.history.filter((h) => h.kind === 'note').map((n) => n.text).sort();
        assert.deepEqual(texts, [
          'note from s1',
          'note from s2',
          'note from s3',
          'note from s4',
          'note from s5',
        ]);
      } finally {
        await disposeAll(handles);
      }
    });
  });

  it('concurrent edits to distinct fields on the same item by key (title, status, note) all land', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const added = await verbs.add(seed, { by: 'user', title: 'Original' });
      const key = added.targetKey;
      await seed.dispose();

      const [hTitle, hStatus, hNote] = await openStaleHandles(file, 3);
      try {
        await verbs.edit(hTitle, { by: 'agent:s1', key: key, title: 'Renamed by s1' });
        await verbs.edit(hStatus, { by: 'agent:s2', key: key, status: 'in_progress' });
        await verbs.note(hNote, { by: 'agent:s3', key: key, text: 'Note by s3' });

        const item = diskItem(file, key);
        assert.equal(item.title, 'Renamed by s1');
        assert.equal(item.status, 'in_progress');
        assert.ok(item.history.some((h) => h.kind === 'note' && h.text === 'Note by s3'));
      } finally {
        await disposeAll([hTitle, hStatus, hNote]);
      }
    });
  });
});

// ── 2. Seam #1: Transactional read-validate-write (TOCTOU contracts) ─────────

describe('Seam #1 — transactional read-validate-write across concurrent sessions', () => {
  it('concurrent addPrerequisites on the same item preserves prerequisites from all sessions', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const t = (await verbs.add(seed, { by: 'user', title: 'Target' })).targetKey;
      const p1 = (await verbs.add(seed, { by: 'user', title: 'Prereq 1' })).targetKey;
      const p2 = (await verbs.add(seed, { by: 'user', title: 'Prereq 2' })).targetKey;
      const p3 = (await verbs.add(seed, { by: 'user', title: 'Prereq 3' })).targetKey;
      await seed.dispose();

      const [s1, s2, s3] = await openStaleHandles(file, 3);
      try {
        await verbs.edit(s1, { by: 'agent:s1', key: t, addPrerequisites: [p1] });
        await verbs.edit(s2, { by: 'agent:s2', key: t, addPrerequisites: [p2] });
        await verbs.edit(s3, { by: 'agent:s3', key: t, addPrerequisites: [p3] });

        const item = diskItem(file, t);
        assert.deepEqual([...(item.after ?? [])].sort(), [p1, p2, p3].sort(),
          'later stale session must not wipe prerequisites added by earlier sessions');
      } finally {
        await disposeAll([s1, s2, s3]);
      }
    });
  });

  it('concurrent addPrerequisite and removePrerequisite on the same item merges both edits', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const t = (await verbs.add(seed, { by: 'user', title: 'Target' })).targetKey;
      const p1 = (await verbs.add(seed, { by: 'user', title: 'Prereq 1' })).targetKey;
      const p2 = (await verbs.add(seed, { by: 'user', title: 'Prereq 2' })).targetKey;
      await verbs.edit(seed, { by: 'user', key: t, addPrerequisites: [p1] });
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        // s1 adds p2 → disk has [p1, p2]
        await verbs.edit(s1, { by: 'agent:s1', key: t, addPrerequisites: [p2] });
        // s2 (stale: thinks after is [p1]) removes p1 → disk must keep p2!
        await verbs.edit(s2, { by: 'agent:s2', key: t, removePrerequisites: [p1] });

        const item = diskItem(file, t);
        assert.deepEqual(item.after, [p2], 'removing p1 from stale state must preserve concurrently added p2');
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('concurrent setInstructions({ append: true }) across 5 sessions preserves every appended paragraph', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      await verbs.setInstructions(seed, { text: 'Base rule.' });
      await seed.dispose();

      const handles = await openStaleHandles(file, 5);
      try {
        for (let i = 0; i < handles.length; i++) {
          await verbs.setInstructions(handles[i], { text: `Session ${i + 1} rule.`, append: true });
        }

        const doc = readDiskDoc(file);
        assert.ok(doc.instructions.includes('Base rule.'), 'base instructions preserved');
        for (let i = 0; i < 5; i++) {
          assert.ok(
            doc.instructions.includes(`Session ${i + 1} rule.`),
            `missing appended paragraph from session ${i + 1}; got:\n${doc.instructions}`,
          );
        }
      } finally {
        await disposeAll(handles);
      }
    });
  });

  it('done() rejects with open-descendants when another session added an open child in the meantime', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const parentKey = (await verbs.add(seed, { by: 'user', title: 'Parent' })).targetKey;
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        await verbs.add(s1, {
          by: 'agent:s1',
          title: 'Newly added open child',
          placement: { kind: 'into', anchor: parentKey },
        });

        await assert.rejects(
          () => verbs.done(s2, { by: 'agent:s2', key: parentKey }),
          (err) => err && err.code === 'open-descendants',
          'closing a parent with a concurrently added open child must reject with open-descendants',
        );

        assert.equal(diskItem(file, parentKey).status, 'pending', 'parent must remain open on disk');
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('done({ closeAll: true }) also closes a child added concurrently by another session', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const parentKey = (await verbs.add(seed, { by: 'user', title: 'Parent' })).targetKey;
      const c1 = (await verbs.add(seed, { by: 'user', title: 'Child 1', placement: { kind: 'into', anchor: parentKey } })).targetKey;
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        const c2 = (await verbs.add(s1, {
          by: 'agent:s1',
          title: 'Child 2 added concurrently',
          placement: { kind: 'into', anchor: parentKey },
        })).targetKey;

        await verbs.done(s2, { by: 'agent:s2', key: parentKey, closeAll: true });

        assert.equal(diskItem(file, parentKey).status, 'done');
        assert.equal(diskItem(file, c1).status, 'done');
        assert.equal(diskItem(file, c2).status, 'done', 'concurrently added child must also be closed by closeAll');
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('done() rejects with open-prerequisites when another session added an open prerequisite in the meantime', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const targetKey = (await verbs.add(seed, { by: 'user', title: 'Target' })).targetKey;
      const preKey = (await verbs.add(seed, { by: 'user', title: 'Blocker' })).targetKey;
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        await verbs.edit(s1, { by: 'agent:s1', key: targetKey, addPrerequisites: [preKey] });

        await assert.rejects(
          () => verbs.done(s2, { by: 'agent:s2', key: targetKey }),
          (err) => err && err.code === 'open-prerequisites',
          'closing an item with a concurrently added open prerequisite must reject with open-prerequisites',
        );

        assert.equal(diskItem(file, targetKey).status, 'pending');
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('non-recursive delete() rejects with has-descendants (not invalid-document) when another session added a child', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const parentKey = (await verbs.add(seed, { by: 'user', title: 'Parent' })).targetKey;
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        const childKey = (await verbs.add(s1, {
          by: 'agent:s1',
          title: 'Child added concurrently',
          placement: { kind: 'into', anchor: parentKey },
        })).targetKey;

        await assert.rejects(
          () => verbs.delete(s2, { by: 'agent:s2', key: parentKey }),
          (err) => err && err.code === 'has-descendants',
          'non-recursive delete must report has-descendants instead of invalid-document',
        );

        assert.ok(diskItem(file, parentKey), 'parent remains intact');
        assert.ok(diskItem(file, childKey), 'child remains intact');
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('recursive delete() removes children added concurrently under the deleted subtree without invalid-document', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const parentKey = (await verbs.add(seed, { by: 'user', title: 'Parent' })).targetKey;
      const c1 = (await verbs.add(seed, { by: 'user', title: 'Child 1', placement: { kind: 'into', anchor: parentKey } })).targetKey;
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        const c2 = (await verbs.add(s1, {
          by: 'agent:s1',
          title: 'Child 2',
          placement: { kind: 'into', anchor: parentKey },
        })).targetKey;

        const res = await verbs.delete(s2, { by: 'agent:s2', key: parentKey, recursive: true });
        assert.equal(res.descendantCount, 2, 'descendantCount should include the concurrently added child');
        assert.equal(diskItem(file, parentKey), null);
        assert.equal(diskItem(file, c1), null);
        assert.equal(diskItem(file, c2), null);
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('delete() also removes a link added concurrently pointing at the deleted item', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const aKey = (await verbs.add(seed, { by: 'user', title: 'Item A' })).targetKey;
      const bKey = (await verbs.add(seed, { by: 'user', title: 'Item B' })).targetKey;
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        const linkKey = (await verbs.link(s1, {
          by: 'agent:s1',
          key: aKey,
          placement: { kind: 'into', anchor: bKey },
        })).targetKey;

        await verbs.delete(s2, { by: 'agent:s2', key: aKey });

        assert.equal(diskItem(file, aKey), null);
        assert.equal(diskItem(file, linkKey), null, 'concurrently added link must be removed with its target');
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('delete() cleaning a prerequisite preserves other prerequisites added concurrently to a surviving item', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const aKey = (await verbs.add(seed, { by: 'user', title: 'Prereq A' })).targetKey;
      const bKey = (await verbs.add(seed, { by: 'user', title: 'Prereq B' })).targetKey;
      const sKey = (await verbs.add(seed, { by: 'user', title: 'Survivor' })).targetKey;
      await verbs.edit(seed, { by: 'user', key: sKey, addPrerequisites: [aKey] });
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        // s1 adds B to Survivor's prerequisites → [A, B]
        await verbs.edit(s1, { by: 'agent:s1', key: sKey, addPrerequisites: [bKey] });
        // s2 (stale: thinks Survivor only has [A]) deletes A → Survivor must keep [B]!
        await verbs.delete(s2, { by: 'agent:s2', key: aKey });

        const survivor = diskItem(file, sKey);
        assert.deepEqual(survivor.after, [bKey], 'deleting A must not erase concurrently added prerequisite B');
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('concurrent move() forming a parent cycle rejects with code "cycle" rather than "invalid-document"', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const aKey = (await verbs.add(seed, { by: 'user', title: 'A' })).targetKey;
      const bKey = (await verbs.add(seed, { by: 'user', title: 'B' })).targetKey;
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        await verbs.move(s1, { by: 'agent:s1', key: aKey, placement: { kind: 'into', anchor: bKey } });

        await assert.rejects(
          () => verbs.move(s2, { by: 'agent:s2', key: bKey, placement: { kind: 'into', anchor: aKey } }),
          (err) => err && err.code === 'cycle',
          'concurrent cycle must surface stable code "cycle"',
        );
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('concurrent prerequisite loop rejects with code "cycle" rather than "invalid-document"', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const aKey = (await verbs.add(seed, { by: 'user', title: 'A' })).targetKey;
      const bKey = (await verbs.add(seed, { by: 'user', title: 'B' })).targetKey;
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        await verbs.edit(s1, { by: 'agent:s1', key: aKey, addPrerequisites: [bKey] });

        await assert.rejects(
          () => verbs.edit(s2, { by: 'agent:s2', key: bKey, addPrerequisites: [aKey] }),
          (err) => err && err.code === 'cycle',
          'concurrent prerequisite loop must surface stable code "cycle"',
        );
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('add() with placement { kind: "before", anchor: key } lands immediately before the anchor even after earlier siblings were inserted', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const aKey = (await verbs.add(seed, { by: 'user', title: 'A' })).targetKey;
      const bKey = (await verbs.add(seed, { by: 'user', title: 'B' })).targetKey;
      await verbs.add(seed, { by: 'user', title: 'C' });
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        // s1 prepends X1 and X2 before A → [X1, X2, A, B, C]
        await verbs.add(s1, { by: 'agent:s1', title: 'X1', placement: { kind: 'before', anchor: aKey } });
        await verbs.add(s1, { by: 'agent:s1', title: 'X2', placement: { kind: 'before', anchor: aKey } });

        // s2 (stale: thinks B is at index 1) inserts Before-B immediately before B by stable key.
        await verbs.add(s2, { by: 'agent:s2', title: 'Before-B', placement: { kind: 'before', anchor: bKey } });

        const titles = readDiskDoc(file).items.map((i) => i.title);
        assert.deepEqual(titles, ['X1', 'X2', 'A', 'Before-B', 'B', 'C']);
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('move() with placement { kind: "after", anchor: key } lands immediately after the anchor even after earlier siblings shifted', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const aKey = (await verbs.add(seed, { by: 'user', title: 'A' })).targetKey;
      await verbs.add(seed, { by: 'user', title: 'B' });
      const cKey = (await verbs.add(seed, { by: 'user', title: 'C' })).targetKey;
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        await verbs.add(s1, { by: 'agent:s1', title: 'X1', placement: { kind: 'before', anchor: aKey } });
        await verbs.add(s1, { by: 'agent:s1', title: 'X2', placement: { kind: 'before', anchor: aKey } });

        await verbs.move(s2, { by: 'agent:s2', key: cKey, placement: { kind: 'after', anchor: aKey } });

        const titles = readDiskDoc(file).items.map((i) => i.title);
        assert.deepEqual(titles, ['X1', 'X2', 'A', 'C', 'B']);
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('concurrent identical status/pause transitions do not append duplicate system notes', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const tStart = (await verbs.add(seed, { by: 'user', title: 'Start race' })).targetKey;
      const tPause = (await verbs.add(seed, { by: 'user', title: 'Pause race' })).targetKey;
      const tDone = (await verbs.add(seed, { by: 'user', title: 'Done race' })).targetKey;
      await seed.dispose();

      const [s1, s2, s3] = await openStaleHandles(file, 3);
      try {
        await Promise.all([
          verbs.edit(s1, { by: 'agent:s1', key: tStart, status: 'in_progress' }),
          verbs.edit(s2, { by: 'agent:s2', key: tStart, status: 'in_progress' }),
          verbs.edit(s3, { by: 'agent:s3', key: tStart, status: 'in_progress' }),
        ]);
        const startEntries = diskItem(file, tStart).history.filter((h) => h.kind === 'status' && h.to === 'in_progress');
        assert.equal(startEntries.length, 1, `expected 1 "in_progress" transition, got ${startEntries.length}`);
      } finally {
        await disposeAll([s1, s2, s3]);
      }

      const [p1, p2, p3] = await openStaleHandles(file, 3);
      try {
        await Promise.all([
          verbs.edit(p1, { by: 'agent:s1', key: tPause, paused: true }),
          verbs.edit(p2, { by: 'agent:s2', key: tPause, paused: true }),
          verbs.edit(p3, { by: 'agent:s3', key: tPause, paused: true }),
        ]);
        const pauseEntries = diskItem(file, tPause).history.filter((h) => h.kind === 'paused' && h.paused === true);
        assert.equal(pauseEntries.length, 1, `expected 1 "paused" transition, got ${pauseEntries.length}`);
      } finally {
        await disposeAll([p1, p2, p3]);
      }

      const [d1, d2, d3] = await openStaleHandles(file, 3);
      try {
        await Promise.all([
          verbs.done(d1, { by: 'agent:s1', key: tDone }),
          verbs.done(d2, { by: 'agent:s2', key: tDone }),
          verbs.done(d3, { by: 'agent:s3', key: tDone }),
        ]);
        const doneEntries = diskItem(file, tDone).history.filter((h) => h.kind === 'status' && h.to === 'done');
        assert.equal(doneEntries.length, 1, `expected 1 "done" transition, got ${doneEntries.length}`);
      } finally {
        await disposeAll([d1, d2, d3]);
      }
    });
  });

  it('Session 2 acting on a newly created item key from Session 1 succeeds even before watcher reload', async () => {
    await withTempNoggin(async ({ file }) => {
      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        const added = await verbs.add(s1, { by: 'agent:s1', title: 'Fresh item from s1' });
        const freshKey = added.targetKey;

        // s2 has not reloaded yet, but it was handed `freshKey` (e.g. via chat or subagent handoff).
        await verbs.note(s2, { by: 'agent:s2', key: freshKey, text: 'Picked up by s2' });
        const item = diskItem(file, freshKey);
        assert.ok(item.history.some((h) => h.kind === 'note' && h.text === 'Picked up by s2'));
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });

  it('editing or noting an item concurrently deleted by another session rejects with item-not-found (not invalid-op)', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const key = (await verbs.add(seed, { by: 'user', title: 'Soon deleted' })).targetKey;
      await seed.dispose();

      const [s1, s2, s3] = await openStaleHandles(file, 3);
      try {
        await verbs.delete(s1, { by: 'agent:s1', key: key });

        await assert.rejects(
          () => verbs.note(s2, { by: 'agent:s2', key: key, text: 'late note' }),
          (err) => err && err.code === 'item-not-found',
          'noting a concurrently deleted item should report item-not-found rather than invalid-op',
        );

        await assert.rejects(
          () => verbs.edit(s3, { by: 'agent:s3', key: key, title: 'late rename' }),
          (err) => err && err.code === 'item-not-found',
          'editing a concurrently deleted item should report item-not-found rather than invalid-op',
        );
      } finally {
        await disposeAll([s1, s2, s3]);
      }
    });
  });

  it('adding a child under a parent concurrently deleted by another session rejects with item-not-found (not invalid-document)', async () => {
    await withTempNoggin(async ({ file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const parentKey = (await verbs.add(seed, { by: 'user', title: 'Parent' })).targetKey;
      await seed.dispose();

      const [s1, s2] = await openStaleHandles(file, 2);
      try {
        await verbs.delete(s1, { by: 'agent:s1', key: parentKey });

        await assert.rejects(
          () => verbs.add(s2, { by: 'agent:s2', title: 'Orphan child', placement: { kind: 'into', anchor: parentKey } }),
          (err) => err && err.code === 'item-not-found',
          'adding into a concurrently deleted parent should report item-not-found rather than invalid-document',
        );
      } finally {
        await disposeAll([s1, s2]);
      }
    });
  });
});

// ── 3. Seam #3: Read/write hygiene & file-provider lock robustness ───────────

describe('Seam #3 — read/write hygiene and file-provider lock robustness', () => {
  it('repeated show() calls by an already-recorded collaborator do not rewrite the file or trigger peer onDidChange storms', async () => {
    await withTempNoggin(async ({ file }) => {
      const [peer, reader] = await openWatchedHandles(file, 2);
      try {
        await verbs.add(peer, { by: 'agent:copilot/s1', title: 'Initial item' });
        await waitFor(() => reader.items.length === 1, { label: 'reader sees initial item', timeoutMs: 2000 });

        // First read may record `reader` as a collaborator (existing feature).
        await verbs.show(reader, { by: 'agent:copilot/s2' });
        await waitFor(
          () => peer.collaborators.some((c) => c.id === 'agent:copilot/s2'),
          { label: 'peer sees initial collaborator registration', timeoutMs: 2000 },
        );
        // Let any watcher debounce settle completely.
        await new Promise((r) => setTimeout(r, 150));

        const bytesBefore = fs.readFileSync(file, 'utf8');
        const mtimeBefore = fs.statSync(file).mtimeMs;
        let peerChangeCount = 0;
        const sub = peer.onDidChange(() => { peerChangeCount++; });

        // Simulate 5 rapid reads within a short window by the same collaborator.
        for (let i = 0; i < 5; i++) {
          await new Promise((r) => setTimeout(r, 20));
          await verbs.show(reader, { by: 'agent:copilot/s2' });
        }
        await new Promise((r) => setTimeout(r, 150));
        sub.dispose();

        assert.equal(fs.readFileSync(file, 'utf8'), bytesBefore, 'repeated show() must not rewrite the noggin file');
        assert.equal(fs.statSync(file).mtimeMs, mtimeBefore, 'repeated show() must not bump file mtime');
        assert.equal(peerChangeCount, 0, 'repeated show() must not trigger onDidChange storms on peer sessions');
      } finally {
        await disposeAll([peer, reader]);
      }
    });
  });

  it('show() returns fresh on-disk state even when called without `by` on an unwatched handle', async () => {
    await withTempNoggin(async ({ file }) => {
      const [writer, reader] = await openStaleHandles(file, 2);
      try {
        await verbs.add(writer, { by: 'agent:s1', title: 'Written by s1' });

        // Calling show() without `by` must still read fresh disk state rather than
        // returning an arbitrarily stale in-memory snapshot.
        const view = await verbs.show(reader, {});
        assert.deepEqual(
          view.items.map((i) => i.title),
          ['Written by s1'],
          'show() should reflect external writes on disk',
        );
      } finally {
        await disposeAll([writer, reader]);
      }
    });
  });

  it('reclaims a crash-orphaned lock directory that has no pid file once past stale threshold', async () => {
    await withTempNoggin(async ({ file }) => {
      const h = await openFileNoggin(file, { watch: false, pollIntervalMs: 0, lockTimeout: 600 });
      try {
        // Simulate a process crashing immediately after mkdirSync(lockDir)
        // before writeHeartbeat() created the `pid` file, aged 60s in the past.
        const lockDir = `${file}.lock`;
        fs.mkdirSync(lockDir);
        const past = new Date(Date.now() - 60_000);
        fs.utimesSync(lockDir, past, past);

        await verbs.add(h, { by: 'agent:s1', title: 'Recovered after crash' });
        assert.deepEqual(readDiskDoc(file).items.map((i) => i.title), ['Recovered after crash']);
      } finally {
        await h.dispose();
      }
    });
  });

  it('5 competing handles racing to reclaim a dead-PID stale lock all succeed with zero lost updates', async () => {
    await withTempNoggin(async ({ file }) => {
      // Plant a stale lock owned by a non-existent PID, aged 60s.
      const lockDir = `${file}.lock`;
      fs.mkdirSync(lockDir);
      fs.writeFileSync(path.join(lockDir, 'pid'), `99999999\n${Date.now() - 60_000}\n`, 'utf8');

      const handles = await openStaleHandles(file, 5);
      try {
        await Promise.all(
          handles.map((h, i) => verbs.add(h, { by: `agent:s${i + 1}`, title: `racer-${i + 1}` })),
        );
        const titles = readDiskDoc(file).items.map((i) => i.title).sort();
        assert.deepEqual(titles, ['racer-1', 'racer-2', 'racer-3', 'racer-4', 'racer-5']);
      } finally {
        await disposeAll(handles);
      }
    });
  });

  it('5 sessions running a realistic mixed concurrent workload lose zero updates, emit zero errors, and converge', async () => {
    await withTempNoggin(async ({ dir, file }) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const sharedTarget = (await verbs.add(seed, { by: 'user', title: 'Shared epic' })).targetKey;
      const prereqs = [];
      for (let i = 0; i < 5; i++) {
        prereqs.push((await verbs.add(seed, { by: 'user', title: `Prereq ${i + 1}` })).targetKey);
      }
      await verbs.setInstructions(seed, { text: 'Initial rules.' });
      await seed.dispose();

      const handles = await openWatchedHandles(file, 5);
      const errors = [];
      const subs = handles.map((h) => h.onDidError((err) => errors.push(err)));
      try {
        // Fire each wave simultaneously across all 5 handles so sessions
        // genuinely race against each other (rather than refreshing between
        // sequential per-session steps).
        await Promise.all(handles.map((h, idx) => verbs.show(h, { by: `agent:copilot/session-${idx + 1}` })));
        await Promise.all(handles.map((h, idx) => verbs.add(h, {
          by: `agent:copilot/session-${idx + 1}`,
          title: `Child from session ${idx + 1}`,
          placement: { kind: 'into', anchor: sharedTarget },
        })));
        await Promise.all(handles.map((h, idx) => verbs.edit(h, {
          by: `agent:copilot/session-${idx + 1}`,
          key: sharedTarget,
          addPrerequisites: [prereqs[idx]],
        })));
        await Promise.all(handles.map((h, idx) => verbs.note(h, {
          by: `agent:copilot/session-${idx + 1}`,
          key: sharedTarget,
          text: `Progress note from session ${idx + 1}`,
        })));
        await Promise.all(handles.map((h, idx) => verbs.setInstructions(h, {
          text: `Instruction from session ${idx + 1}.`,
          append: true,
        })));

        assert.deepEqual(errors, [], `unexpected provider errors: ${errors.map((e) => e.message).join('; ')}`);

        const doc = readDiskDoc(file);
        const epic = doc.items.find((i) => i.key === sharedTarget);
        assert.ok(epic);

        // All 5 children landed under sharedTarget.
        const childTitles = doc.items
          .filter((i) => !isLink(i) && i.parentKey === sharedTarget)
          .map((i) => i.title)
          .sort();
        assert.deepEqual(childTitles, [
          'Child from session 1',
          'Child from session 2',
          'Child from session 3',
          'Child from session 4',
          'Child from session 5',
        ]);

        // All 5 prerequisites survived.
        assert.deepEqual([...(epic.after ?? [])].sort(), [...prereqs].sort());

        // All 5 notes survived.
        for (let i = 0; i < 5; i++) {
          assert.ok(epic.history.some((h) => h.kind === 'note' && h.text === `Progress note from session ${i + 1}`));
        }

        // All 5 instruction appends survived.
        for (let i = 0; i < 5; i++) {
          assert.ok(doc.instructions.includes(`Instruction from session ${i + 1}.`));
        }

        // No orphaned temp files left behind.
        const leftovers = fs.readdirSync(dir).filter((f) => f.includes('.tmp-') || f.endsWith('.lock'));
        assert.deepEqual(leftovers, [], `leftover temp/lock files: ${leftovers.join(', ')}`);

        // All 5 live handles converge to the exact same final item set.
        await waitFor(
          () => handles.every((h) => h.items.length === doc.items.length),
          { label: 'all 5 handles converge after mixed workload', timeoutMs: 3000 },
        );
      } finally {
        for (const s of subs) s.dispose();
        await disposeAll(handles);
      }
    });
  });
});
