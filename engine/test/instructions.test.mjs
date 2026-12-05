// Noggin instructions: the document-level `instructions` field, the
// setInstructions verb, and the change event they fire.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  verbs,
  applyOps,
  diffDocuments,
  documentsEqual,
  normalizeDocument,
  NogginError,
} from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
import { openFileNoggin } from '../providers/file.mjs';
import { fromYaml, toYaml } from '../serializers/yaml.mjs';
import { makeTempNoggin } from './helpers.mjs';

describe('instructions', () => {
  it('replaces, appends a paragraph, and clears, with no `by`', async () => {
    const n = await openMemoryNoggin();
    assert.equal(n.instructions, '');

    assert.deepEqual(await n.setInstructions({ text: 'Keep a list of open questions.' }),
      { instructions: 'Keep a list of open questions.' });
    await n.setInstructions({ text: 'Separate UX from platform work.\n', append: true });
    assert.equal(n.instructions, 'Keep a list of open questions.\n\nSeparate UX from platform work.\n');

    await n.setInstructions({ text: 'Only this.' });
    assert.equal(n.instructions, 'Only this.');
    await n.setInstructions({ text: '  ' });
    assert.equal(n.instructions, '');
    await n.dispose();
  });

  it('appending to no instructions sets them', async () => {
    const n = await openMemoryNoggin();
    await n.setInstructions({ text: 'First.', append: true });
    assert.equal(n.instructions, 'First.');
    await n.dispose();
  });

  it('rejects missing text, and empty text when appending', async () => {
    const n = await openMemoryNoggin();
    await assert.rejects(n.setInstructions({}), (e) => e instanceof NogginError && e.code === 'text-required');
    await assert.rejects(n.setInstructions({ text: ' ', append: true }), (e) => e.code === 'text-required');
    await n.dispose();
  });

  it('fires one instructions change, and nothing when unchanged', async () => {
    const n = await openMemoryNoggin();
    await verbs.add(n, { by: 'test', title: 'A' });
    const seen = [];
    n.onDidChange((changes) => seen.push(changes));
    await n.setInstructions({ text: 'x' });
    await n.setInstructions({ text: 'x' });
    assert.deepEqual(seen, [[{ kind: 'instructions' }]]);
    await n.dispose();
  });

  it('leaves item stamps alone', async () => {
    const n = await openMemoryNoggin();
    await verbs.add(n, { by: 'alice', title: 'A' });
    const before = { ...n.items[0] };
    await n.setInstructions({ text: 'x' });
    assert.deepEqual({ ...n.items[0] }, before);
    await n.dispose();
  });

  it('counts in document equality and diffs', () => {
    const a = { schemaVersion: 1, items: [] };
    const b = { schemaVersion: 1, instructions: 'x', items: [] };
    assert.equal(documentsEqual(a, b), false);
    assert.equal(documentsEqual(a, { schemaVersion: 1, instructions: '', items: [] }), true);
    assert.deepEqual(diffDocuments(a, b), [{ kind: 'instructions' }]);
    assert.deepEqual(diffDocuments(b, a), [{ kind: 'instructions' }]);
  });

  it('the setInstructions op sets and removes the field', () => {
    const doc = applyOps({ schemaVersion: 1, items: [] }, [{ type: 'setInstructions', text: 'x' }]);
    assert.equal(doc.instructions, 'x');
    applyOps(doc, [{ type: 'setInstructions', text: '' }]);
    assert.equal('instructions' in doc, false);
    assert.throws(() => applyOps(doc, [{ type: 'setInstructions' }]), (e) => e.code === 'invalid-op');
  });

  it('normalizes: drops empty instructions, rejects a non-string', () => {
    assert.equal('instructions' in normalizeDocument({ schemaVersion: 1, instructions: '', items: [] }), false);
    assert.throws(() => normalizeDocument({ schemaVersion: 1, instructions: 3, items: [] }),
      (e) => e.code === 'invalid-document');
  });

  it('round-trips through YAML, written ahead of the items', () => {
    const text = toYaml({ schemaVersion: 1, items: [], instructions: 'line 1\nline 2\n' });
    assert.ok(text.indexOf('instructions:') < text.indexOf('items:'));
    assert.equal(fromYaml(text).instructions, 'line 1\nline 2\n');
  });

  it('persists in a file noggin', async () => {
    const tmp = makeTempNoggin();
    try {
      const n = await openFileNoggin(tmp.file, { pollIntervalMs: 0 });
      await verbs.add(n, { by: 'test', title: 'A' });
      await n.setInstructions({ text: 'Use the key, not the path.' });
      await n.dispose();
      assert.equal(tmp.read().instructions, 'Use the key, not the path.');

      const again = await openFileNoggin(tmp.file, { pollIntervalMs: 0 });
      assert.equal(again.instructions, 'Use the key, not the path.');
      await again.dispose();
    } finally {
      tmp.cleanup();
    }
  });
});
