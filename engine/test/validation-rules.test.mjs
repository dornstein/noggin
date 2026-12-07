// Rules that keep an item writable as one row of the text tree:
// titles are one line, and every note has an RFC 3339 timestamp.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { verbs, validateDocument, normalizeNote } from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
import { fromYaml } from '../serializers/yaml.mjs';

describe('titles are one line', () => {
  it('add and edit refuse a title with a line break', async () => {
    const n = await openMemoryNoggin();
    try {
      for (const title of ['a\nb', 'a\r\nb', 'a\rb']) {
        await assert.rejects(verbs.add(n, { by: 'test', title }), { code: 'invalid-title' });
      }
      const oneKey = (await verbs.add(n, { by: 'test', title: 'one' })).targetKey;
      await assert.rejects(verbs.edit(n, { by: 'test', key: oneKey, title: 'two\nlines' }), { code: 'invalid-title' });
      // Surrounding whitespace is trimmed by edit before the check.
      await verbs.edit(n, { by: 'test', key: oneKey, title: 'renamed\n' });
      assert.equal(n.tryResolvePath('1')?.title, 'renamed');
    } finally { await n.dispose(); }
  });

  it('validateDocument refuses a stored title with a line break', () => {
    assert.throws(
      () => validateDocument({ schemaVersion: 1, items: [{ key: 'a', parentKey: null, title: 'x\ny', status: 'pending', notes: [] }] }),
      (e) => e.code === 'invalid-document' && e.data.key === 'a',
    );
  });
});

describe('note timestamps are required', () => {
  it('normalizeNote refuses a missing or malformed timestamp', () => {
    for (const timestamp of [undefined, null, '', 't', '2026-12-05', '2026-12-05 14:00:00Z']) {
      assert.throws(() => normalizeNote({ timestamp, text: 'x' }), { code: 'invalid-note' }, String(timestamp));
    }
  });

  it('normalizeNote accepts RFC 3339 and converts a Date', () => {
    for (const timestamp of ['2026-12-05T14:52:57Z', '2026-12-05T14:52:57.123Z', '2026-12-05T14:52:57+01:00']) {
      assert.equal(normalizeNote({ timestamp, text: 'x' }).timestamp, timestamp);
    }
    assert.equal(normalizeNote({ timestamp: new Date('2026-12-05T14:52:57.123Z'), text: 'x' }).timestamp, '2026-12-05T14:52:57.123Z');
  });

  it('a YAML note without a timestamp is refused on load', () => {
    const text = 'schemaVersion: 1\nitems:\n  - key: a\n    parentKey: null\n    title: t\n    status: pending\n    notes:\n      - text: no time\n';
    assert.throws(() => fromYaml(text), { code: 'invalid-note' });
  });
});
