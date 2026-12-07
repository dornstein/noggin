// Noggin title: the optional document-level `title` field, the setTitle
// verb, YAML placement, and the change event it fires.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { verbs, NogginError } from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
import { fromYaml, toYaml } from '../serializers/yaml.mjs';

describe('title', () => {
  it('sets, trims, clears, and emits a title change event', async () => {
    const n = await openMemoryNoggin();
    assert.equal(n.title, '');

    const seen = [];
    n.onDidChange((changes) => seen.push(changes));

    assert.deepEqual(await n.setTitle({ title: '  Canvas redesign  ' }), { title: 'Canvas redesign' });
    assert.equal(n.title, 'Canvas redesign');

    // Setting the same title is a no-op (no extra change event).
    await n.setTitle({ title: 'Canvas redesign' });
    assert.deepEqual(seen, [[{ kind: 'title' }]]);

    // Whitespace clears it back to empty.
    assert.deepEqual(await n.setTitle({ title: '   ' }), { title: '' });
    assert.equal(n.title, '');
    assert.deepEqual(seen, [[{ kind: 'title' }], [{ kind: 'title' }]]);
    await n.dispose();
  });

  it('rejects missing or multi-line titles', async () => {
    const n = await openMemoryNoggin();
    await assert.rejects(verbs.setTitle(n, {}), (e) => e instanceof NogginError && e.code === 'title-required');
    await assert.rejects(n.setTitle({ title: 'line 1\nline 2' }), (e) => e instanceof NogginError && e.code === 'invalid-title');
    await n.dispose();
  });

  it('round-trips through YAML placed ahead of items and omitted when empty', () => {
    const yaml = toYaml({ schemaVersion: 1, title: 'My Noggin', items: [] });
    assert.ok(yaml.indexOf('title: My Noggin') < yaml.indexOf('items:'));
    assert.equal(fromYaml(yaml).title, 'My Noggin');

    const untitled = toYaml({ schemaVersion: 1, items: [] });
    assert.ok(!untitled.includes('title:'));
  });
});
