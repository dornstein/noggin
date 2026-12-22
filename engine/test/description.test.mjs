import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  verbs,
  validateDocument,
  normalizeDocument,
  documentsEqual,
  diffDocuments,
  formatTree,
  formatTarget,
  SCHEMA_VERSION,
} from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
import { fromYaml, toYaml } from '../serializers/yaml.mjs';
import { fromJson, toJson } from '../serializers/json.mjs';

describe('item.description and HistoryKind "description"', () => {
  it('supports adding, editing, clearing, idempotency, and history auditing', async () => {
    let t = 0;
    const now = () => new Date(1_700_000_000_000 + (++t) * 1_000);
    const n = await openMemoryNoggin({ now });
    try {
      const added = await verbs.add(n, {
        by: 'user',
        title: 'Phase 1',
        description: '  Line 1\r\nLine 2  \r\n',
        children: [
          { title: 'Subtask', description: 'Child spec' },
          { title: 'Blank desc', description: '   \n  ' },
        ],
      });
      const rootKey = added.targetKey;
      const subKey = added.addedKeys[1];
      const blankKey = added.addedKeys[2];

      assert.equal(n.findByKey(rootKey).description, 'Line 1\nLine 2');
      assert.equal(n.findByKey(subKey).description, 'Child spec');
      assert.equal(n.findByKey(blankKey).description, undefined);

      // Idempotent edit emits no extra history entry.
      const histBefore = n.findByKey(rootKey).history.length;
      await verbs.edit(n, { by: 'agent:a', key: rootKey, description: 'Line 1\nLine 2' });
      assert.equal(n.findByKey(rootKey).history.length, histBefore);

      // Editing updates description and appends a compact kind:'description' audit entry.
      await verbs.edit(n, { by: 'agent:a', key: rootKey, description: 'Updated **spec**\n\n- bullet' });
      const updated = n.findByKey(rootKey);
      assert.equal(updated.description, 'Updated **spec**\n\n- bullet');
      assert.equal(updated.lastChangedBy, 'agent:a');
      const lastEntry = updated.history[updated.history.length - 1];
      assert.equal(lastEntry.kind, 'description');
      assert.equal(lastEntry.by, 'agent:a');
      assert.equal('text' in lastEntry, false);

      // Clearing via blank string or null removes the field and records a history entry.
      await verbs.edit(n, { by: 'user', key: rootKey, description: '   ' });
      assert.equal(n.findByKey(rootKey).description, undefined);
      assert.equal(n.findByKey(rootKey).history.at(-1).kind, 'description');

      // Clearing again when already empty is idempotent.
      const histAfterClear = n.findByKey(rootKey).history.length;
      await verbs.edit(n, { by: 'user', key: rootKey, description: null });
      assert.equal(n.findByKey(rootKey).history.length, histAfterClear);
    } finally {
      await n.dispose();
    }
  });

  it('round-trips through YAML, JSON, copy, delete/restore, diffDocuments, and documentsEqual', async () => {
    const src = await openMemoryNoggin();
    const dst = await openMemoryNoggin();
    try {
      const added = await verbs.add(src, {
        by: 'user',
        title: 'Spec item',
        description: 'Paragraph one.\n\nParagraph two.',
      });
      const key = added.targetKey;
      const beforeDoc = { schemaVersion: SCHEMA_VERSION, items: src.items.map((i) => ({ ...i })) };

      // YAML and JSON round-trips preserve description and kind:'description' history.
      await verbs.edit(src, { by: 'user', key, description: 'Revised paragraph.' });
      const afterDoc = { schemaVersion: SCHEMA_VERSION, items: src.items.map((i) => ({ ...i })) };
      assert.equal(documentsEqual(beforeDoc, afterDoc), false);
      const diff = diffDocuments(beforeDoc, afterDoc);
      const upd = diff.find((c) => c.kind === 'updated' && c.key === key);
      assert.ok(upd?.fields.includes('description'));

      const yamlDoc = normalizeDocument(fromYaml(toYaml(afterDoc)));
      validateDocument(yamlDoc);
      assert.equal(yamlDoc.items[0].description, 'Revised paragraph.');

      const jsonDoc = normalizeDocument(fromJson(toJson(afterDoc)));
      validateDocument(jsonDoc);
      assert.equal(jsonDoc.items[0].description, 'Revised paragraph.');

      // Copy preserves description.
      const { mapping } = await verbs.copy(src, dst, { by: 'user' });
      assert.equal(dst.findByKey(mapping[key]).description, 'Revised paragraph.');

      // Delete + restore preserves description.
      await verbs.delete(src, { by: 'user', key });
      assert.equal(src.deleted[0].description, 'Revised paragraph.');
      await verbs.restore(src, { by: 'user', key });
      assert.equal(src.findByKey(key).description, 'Revised paragraph.');

      // Link entries reject description on validation.
      assert.throws(() => normalizeDocument({
        schemaVersion: SCHEMA_VERSION,
        items: [
          { key: 'a', parentKey: null, title: 'A', status: 'pending', history: [] },
          { key: 'l', parentKey: null, linkTo: 'a', description: 'bad' },
        ],
      }), /link entries carry no description/);
    } finally {
      await src.dispose();
      await dst.dispose();
    }
  });

  it('keeps formatTree compact by default and renders descriptions when requested', async () => {
    const n = await openMemoryNoggin();
    try {
      const added = await verbs.add(n, {
        by: 'user',
        title: 'Design doc',
        description: 'Line A\nLine B',
        notes: ['Progress note'],
      });
      const view = await verbs.show(n, { key: added.targetKey });

      const compact = formatTree(view);
      assert.equal(compact.includes('description:'), false);
      assert.equal(compact.includes('Line A'), false);

      const withDesc = formatTree(view, { descriptions: true });
      assert.ok(withDesc.includes('  - description:\n    Line A\n    Line B\n'));
      assert.equal(withDesc.includes('Progress note'), false);

      const withNotes = formatTarget(view, { notes: true });
      assert.ok(withNotes.includes('  - description:\n    Line A\n    Line B\n'));
      assert.ok(withNotes.includes('Progress note'));
    } finally {
      await n.dispose();
    }
  });
});
