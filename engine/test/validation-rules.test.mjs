// Rules that keep an item writable as one row of the text tree:
// titles are one line, and every note has an RFC 3339 timestamp.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { verbs, validateDocument, normalizeHistoryEntry } from '../noggin-api.mjs';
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
      () => validateDocument({ schemaVersion: 1, items: [{ key: 'a', parentKey: null, title: 'x\ny', status: 'pending', history: [] }] }),
      (e) => e.code === 'invalid-document' && e.data.key === 'a',
    );
  });
});

describe('history entry timestamps and shapes are validated', () => {
  it('normalizeHistoryEntry refuses a missing or malformed timestamp', () => {
    for (const timestamp of [undefined, null, '', 't', '2026-12-05', '2026-12-05 14:00:00Z']) {
      assert.throws(() => normalizeHistoryEntry({ timestamp, kind: 'note', text: 'x' }), { code: 'invalid-history' }, String(timestamp));
    }
  });

  it('normalizeHistoryEntry accepts RFC 3339 and converts a Date', () => {
    for (const timestamp of ['2026-12-05T14:52:57Z', '2026-12-05T14:52:57.123Z', '2026-12-05T14:52:57+01:00']) {
      assert.equal(normalizeHistoryEntry({ timestamp, kind: 'note', text: 'x' }).timestamp, timestamp);
    }
    assert.equal(normalizeHistoryEntry({ timestamp: new Date('2026-12-05T14:52:57.123Z'), kind: 'note', text: 'x' }).timestamp, '2026-12-05T14:52:57.123Z');
  });

  it('a YAML history or legacy note without a timestamp is refused on load', () => {
    const legacyText = 'schemaVersion: 1\nitems:\n  - key: a\n    parentKey: null\n    title: t\n    status: pending\n    notes:\n      - text: no time\n';
    assert.throws(() => fromYaml(legacyText), { code: 'invalid-history' });
    const historyText = 'schemaVersion: 1\nitems:\n  - key: a\n    parentKey: null\n    title: t\n    status: pending\n    history:\n      - kind: note\n        text: no time\n';
    assert.throws(() => fromYaml(historyText), { code: 'invalid-history' });
  });
});
