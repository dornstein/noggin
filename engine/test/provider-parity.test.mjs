// Provider parity smoke.
//
// Runs a representative slice of verb-driven mutations against every
// provider so a new verb (or a provider tweak) cannot silently break
// one backend while passing on another. This is a small suite by
// design — the full verb coverage lives in the per-verb test files
// against the memory provider; here we only check that *every*
// provider executes the same recipe to the same shape.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { openNoggin, verbs } from '../noggin-api.mjs';
import '../providers/file.mjs';
import '../providers/memory.mjs';
import '../providers/localstorage.mjs';

import { makeBrowserStoragePair } from './provider-fixtures.mjs';

// Each provider gets opened the same way via a small factory. Tests
// run identically across all three so any divergence shows up as a
// test failure on just that provider.
const FACTORIES = [
  {
    name: 'file://',
    open: async () => {
      const dir = mkdtempSync(path.join(tmpdir(), 'noggin-parity-'));
      const file = path.join(dir, '.noggin.yaml');
      const n = await openNoggin(`file://${file}`);
      return {
        noggin: n,
        sourceUri: pathToFileURL(file).href,
        cleanup: async () => { await n.dispose(); rmSync(dir, { recursive: true, force: true }); },
      };
    },
  },
  {
    name: 'memory://',
    open: async () => {
      const n = await openNoggin('memory://parity');
      return { noggin: n, cleanup: () => n.dispose() };
    },
  },
  {
    name: 'localstorage://',
    open: async () => {
      const { storageA } = makeBrowserStoragePair();
      const n = await openNoggin('localstorage://parity', { storage: storageA });
      return { noggin: n, cleanup: () => n.dispose() };
    },
  },
];

for (const { name, open } of FACTORIES) {
  describe(`provider parity: ${name}`, () => {
    it('add → add into → note → done: each verb mutates the doc as expected', async () => {
      const { noggin, cleanup } = await open();
      try {
        // add: new top-level item.
        const rootKey = (await verbs.add(noggin, { by: 'test', title: 'root' })).targetKey;
        assert.equal(noggin.items.length, 1);
        assert.equal(noggin.tryResolvePath('1')?.title, 'root');

        // add into: child of root.
        const kidKey = (await verbs.add(noggin, { by: 'test', title: 'kid', placement: { kind: 'into', anchor: rootKey } })).targetKey;
        assert.equal(noggin.items.length, 2);
        assert.equal(noggin.tryResolvePath('1.1')?.title, 'kid');

        // note: appends a note history entry to the child.
        await verbs.note(noggin, { by: 'test', key: kidKey, text: 'thought' });
        const kid = noggin.tryResolvePath('1.1');
        const kidNotes = kid.history.filter((h) => h.kind === 'note');
        assert.equal(kidNotes.length, 1);
        assert.equal(kidNotes[0].text, 'thought');

        // done: closes the child.
        await verbs.done(noggin, { by: 'test', key: kidKey });
        const kidAfter = noggin.tryResolvePath('1.1');
        assert.equal(kidAfter.status, 'done');
        assert.equal(kidAfter.history.at(-1)?.kind, 'status');
        assert.equal(kidAfter.history.at(-1)?.to, 'done');
      } finally { await cleanup(); }
    });

    it('move: relocates an item to a new parent', async () => {
      const { noggin, cleanup } = await open();
      try {
        const aKey = (await verbs.add(noggin, { by: 'test', title: 'A' })).targetKey;
        const bKey = (await verbs.add(noggin, { by: 'test', title: 'B', placement: { kind: 'into', anchor: aKey } })).targetKey;
        // C goes at the end of the top level → 2.
        const cKey = (await verbs.add(noggin, { by: 'test', title: 'C' })).targetKey;
        assert.equal(noggin.tryResolvePath('2')?.title, 'C');

        // Move B from under A to be a child of C.
        await verbs.move(noggin, { by: 'test', key: bKey, placement: { kind: 'into', anchor: cKey } });

        assert.equal(noggin.tryResolvePath('1.1'), null, 'no longer under A');
        assert.equal(noggin.tryResolvePath('2.1')?.title, 'B');
      } finally { await cleanup(); }
    });

    it('onDidChange fires once per apply', async () => {
      const { noggin, cleanup } = await open();
      try {
        let count = 0;
        const sub = noggin.onDidChange(() => { count++; });
        const oneKey = (await verbs.add(noggin, { by: 'test', title: 'one' })).targetKey;
        const twoKey = (await verbs.add(noggin, { by: 'test', title: 'two' })).targetKey;
        await verbs.move(noggin, { by: 'test', key: twoKey, placement: { kind: 'into', anchor: oneKey } });
        assert.equal(count, 3, 'one event per apply');
        sub.dispose();
      } finally { await cleanup(); }
    });

    it('apply queue serializes within one handle', async () => {
      const { noggin, cleanup } = await open();
      try {
        const N = 15;
        await Promise.all(
          Array.from({ length: N }, (_, i) => verbs.add(noggin, { by: 'test', title: `t-${i}` })),
        );
        assert.equal(noggin.items.length, N);
        const titles = noggin.items.map((i) => i.title).sort();
        const want = Array.from({ length: N }, (_, i) => `t-${i}`).sort();
        assert.deepEqual(titles, want);
      } finally { await cleanup(); }
    });

    it('every provider sets a concrete location and readOnly flag', async () => {
      const { noggin, cleanup } = await open();
      try {
        assert.equal(typeof noggin.location, 'string', 'location must be a string on every provider');
        assert.ok(noggin.location.length > 0, 'location must be non-empty');
        assert.equal(typeof noggin.readOnly, 'boolean', 'readOnly must be a real boolean, not undefined');
      } finally { await cleanup(); }
    });

    it('says where its source is, or that there is none', async () => {
      const { noggin, sourceUri, cleanup } = await open();
      try {
        assert.equal(noggin.sourceUri, sourceUri);
      } finally { await cleanup(); }
    });
  });
}
