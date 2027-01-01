// What `transact` promises on every provider: a change is saved whole or not
// at all, and what's reported is what was saved. A provider may run a plan
// more than once, so running one twice must come out the same.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { openNoggin, runTransactionPlan, verbs } from '../noggin-api.mjs';
import { createFileNoggin, openFileNoggin } from '../providers/file.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
import { localStorageProvider } from '../providers/localstorage.mjs';
import { openDatabase } from '../providers/sqlite.mjs';
import { makeBrowserStoragePair } from './provider-fixtures.mjs';
import { withFolder } from './saving-helpers.mjs';

const by = 'user';
const titles = (noggin) => noggin.items.map((item) => item.title);

/** `saved()` opens the noggin again, or for memory looks at the one there is. */
const PROVIDERS = {
  file: (run) => withFolder(async (dir) => {
    const open = () => openFileNoggin(path.join(dir, '.noggin.yaml'), { pollIntervalMs: 0 });
    const noggin = await open();
    await run(noggin, open);
    await noggin.dispose();
  }),
  memory: async (run) => {
    const noggin = await openMemoryNoggin();
    await run(noggin, async () => noggin);
  },
  localstorage: async (run) => {
    const { storageA, storageB } = makeBrowserStoragePair();
    const open = (storage) => localStorageProvider.open('promises', { storage });
    const noggin = await open(storageA);
    await run(noggin, () => open(storageB));
    await noggin.dispose();
  },
};

const addOp = (title) => ({
  type: 'add',
  item: { key: `i-${title}`, parentKey: null, title, status: 'pending', createdAt: '2026-01-01T00:00:00.000Z', history: [] },
  parentKey: null,
  position: 'end',
});

for (const [name, withNoggin] of Object.entries(PROVIDERS)) {
  describe(`transact: ${name}`, () => {
    const FAILURES = {
      'the plan fails': () => { throw new Error('no good'); },
      'an operation in it fails': () => ({ ops: [addOp('lost'), { type: 'remove', key: 'not there' }] }),
      'building the reply fails': () => ({ ops: [addOp('lost')], result: () => { throw new Error('no good'); } }),
      'the reply could still fail later': () => ({ ops: [addOp('lost')], result: async () => { throw new Error('no good'); } }),
      'the plan is async': async () => { throw new Error('no good'); },
    };
    for (const [what, plan] of Object.entries(FAILURES)) {
      it(`saves nothing, and says it failed, when ${what}`, () => withNoggin(async (noggin, saved) => {
        await noggin.add({ title: 'kept', by });
        let events = 0;
        noggin.onDidChange(() => { events += 1; });
        await assert.rejects(noggin.transact(plan));
        assert.deepEqual([titles(noggin), titles(await saved()), events], [['kept'], ['kept'], 0]);
        await noggin.add({ title: 'after', by });
        assert.deepEqual(titles(await saved()), ['kept', 'after']);
      }));
    }

    it('saves nothing, and gives the reason, when it was stopped first', () => withNoggin(async (noggin, saved) => {
      const reason = new Error('changed my mind');
      const stopping = new AbortController();
      let events = 0;
      noggin.onDidChange(() => { events += 1; });
      const stopped = noggin.add({ title: 'stopped', by }, { signal: stopping.signal });
      stopping.abort(reason);
      await assert.rejects(stopped, reason);
      assert.deepEqual([titles(noggin), titles(await saved()), events], [[], [], 0]);
      await noggin.add({ title: 'after', by }, { signal: new AbortController().signal });
      assert.deepEqual(titles(await saved()), ['after']);
    }));

    it('builds the reply from what was saved', () => withNoggin(async (noggin, saved) => {
      const { value, before, after } = await noggin.transact(() => ({
        ops: [addOp('new')],
        result: (doc) => doc.items.map((item) => item.title),
      }));
      assert.deepEqual(value, ['new']);
      assert.deepEqual([before.items.length, after.items.length], [0, 1]);
      assert.deepEqual(titles(await saved()), value);
    }));
  });
}

describe('stopping a change to a file noggin', () => {
  const reason = new Error('changed my mind');

  it('does not wait for the one before it, and lets the one after it through', () => withFolder(async (dir) => {
    const file = path.join(dir, '.noggin.yaml');
    const noggin = await openNoggin(pathToFileURL(file).href, { pollIntervalMs: 0, shared: false });
    await verbs.add(noggin, { title: 'first', by });
    const other = openDatabase(path.join(`${file}.saving`, 'lock.db'));
    other.exec('BEGIN IMMEDIATE; PRAGMA user_version = 1');
    const stopping = new AbortController();
    const before = verbs.add(noggin, { title: 'before', by });
    const stopped = verbs.add(noggin, { title: 'stopped', by }, { signal: stopping.signal });
    const after = verbs.add(noggin, { title: 'after', by });
    stopping.abort(reason);
    await assert.rejects(stopped, reason);
    assert.deepEqual(titles(noggin), ['first']);
    other.exec('ROLLBACK');
    other.close();
    await Promise.all([before, after]);
    assert.deepEqual(titles(noggin), ['first', 'before', 'after']);
    await noggin.dispose();
  }));

  it('does not create a new one', () => withFolder(async (dir) => {
    const file = path.join(dir, 'new.yaml');
    await assert.rejects(createFileNoggin(file, { signal: AbortSignal.abort(reason) }), reason);
    assert.equal(fs.existsSync(file), false);
  }));
});

describe('running every plan twice', () => {
  /** Everything that can change a noggin, one after another. */
  const STEPS = [
    ['add', () => ({ title: 'one', attachments: ['https://example.com/a'] })],
    ['add', () => ({ items: [{ title: 'two', ref: '%two', children: [{ title: 'two-a' }] }, { title: 'three', prerequisites: ['%two'] }] })],
    ['add', ({ key }) => ({ title: 'last', placement: { kind: 'after', anchor: key('three') } })],
    ['move', ({ key }) => ({ key: key('last'), placement: { kind: 'before', anchor: key('one') } })],
    ['edit', ({ key }) => ({ key: key('one'), status: 'in_progress', title: 'one!', addPrerequisites: [key('two-a')] })],
    ['note', ({ key }) => ({ key: key('one!'), text: 'a note' })],
    ['link', ({ key }) => ({ key: key('one!'), placement: { kind: 'into', anchor: key('two') } })],
    ['done', ({ key }) => ({ key: key('two-a') })],
    ['edit', ({ key }) => ({ key: key('two-a'), archived: true })],
    ['delete', ({ key }) => ({ key: key('last') })],
    ['restore', ({ deleted }) => ({ key: deleted })],
    ['copy', ({ key }) => ({ keys: [key('two')] })],
    ['setTitle', () => ({ title: 'Title' })],
    ['setInstructions', () => ({ text: 'Be kind.' })],
    ['setInstructions', () => ({ text: 'Always.', append: true })],
    ['setSkill', () => ({ name: 'greet', description: 'Greets', body: 'Say hello.' })],
    ['deleteSkill', () => ({ name: 'greet' })],
    ['setCollaboratorAppearance', () => ({ id: by, color: 2 })],
    ['archiveCollaborator', () => ({ id: 'agent:copilot' })],
    ['replaceCollaborator', () => ({ from: 'agent:copilot', to: 'agent:other' })],
    ['show', ({ key }) => ({ key: key('one!') })],
  ];

  async function run(prepare) {
    let keys = 0;
    const noggin = await openMemoryNoggin({ newKey: () => `k-${keys += 1}`, now: new Date('2026-01-01T00:00:00.000Z') });
    await noggin.add({ title: 'by an agent', by: 'agent:copilot' });
    prepare(noggin);
    const at = {
      key: (title) => noggin.items.find((item) => item.title === title).key,
      get deleted() { return noggin.deleted.at(-1).key; },
    };
    const replies = [];
    for (const [verb, opts] of STEPS) {
      try {
        const given = { by, ...opts(at) };
        replies.push([verb, verb === 'copy' ? await verbs.copy(noggin, noggin, given, noggin._verbCtx) : await noggin[verb](given)]);
      } catch (error) {
        throw new Error(`${verb}: ${error.message}`, { cause: error });
      }
    }
    return { noggin, replies };
  }

  /** New keys differ, because the first run used some up. */
  function withoutKeys(value) {
    const names = new Map();
    return JSON.parse(JSON.stringify(value).replace(/"k-\d+"/g, (key) => {
      if (!names.has(key)) names.set(key, `"key ${names.size + 1}"`);
      return names.get(key);
    }));
  }

  it('covers every operation', () => {
    assert.deepEqual([...new Set(STEPS.map(([verb]) => verb))].sort(), Object.keys(verbs).sort());
  });

  it('saves and reports only the last run', async () => {
    const once = await run(() => {});
    let ranTwice = 0;
    const twice = await run((noggin) => {
      const { transact } = noggin;
      noggin.transact = (plan, options) => transact.call(noggin, (doc) => {
        // The first run sees contents that turn out to be out of date.
        const earlier = structuredClone(doc);
        earlier.items.unshift({ key: 'k-0', parentKey: null, title: 'gone since', status: 'pending', createdAt: '2026-01-01T00:00:00.000Z', history: [] });
        runTransactionPlan(earlier, plan);
        ranTwice += 1;
        return plan(doc);
      }, options);
    });
    assert.ok(ranTwice >= STEPS.length - 1);
    const doc = ({ items, title, instructions, skills, collaborators, deleted }) => ({ items, title, instructions, skills, collaborators, deleted });
    assert.deepEqual(withoutKeys(twice.replies), withoutKeys(once.replies));
    assert.deepEqual(withoutKeys(doc(twice.noggin)), withoutKeys(doc(once.noggin)));
  });
});

describe('where a file noggin says it is', () => {
  it('is the same URI however it was opened', () => withFolder(async (dir) => {
    const file = path.join(dir, 'my noggin.yaml');
    const expected = pathToFileURL(file).href;
    const written = [file, path.relative(process.cwd(), file), `file://${file.replaceAll('\\', '/')}`, expected];
    for (const way of written) {
      const noggin = way.startsWith('file:') ? await openNoggin(way) : await openFileNoggin(way);
      assert.deepEqual([noggin.location, noggin.sourceUri], [expected, expected], way);
      assert.equal(noggin.describe(), way);
      await noggin.dispose();
    }
    assert.deepEqual(fs.readdirSync(dir), []);
  }));
});
