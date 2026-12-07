import test from 'node:test';
import assert from 'node:assert/strict';

import { fromYaml, toYaml } from '../serializers/yaml.mjs';
import { fromJson, toJson } from '../serializers/json.mjs';
import { normalizeDocument } from '../noggin-api.mjs';

const SAMPLE = {
  schemaVersion: 1,
  items: [
    {
      key: 'i-20260616-184644-f04bf5',
      parentKey: null,
      title: 'root',
      status: 'pending',
      createdAt: '2026-06-16T18:46:44.071Z',
      createdBy: 'user',
      history: [
        { timestamp: '2026-06-16T18:46:44.071Z', by: 'user', kind: 'created' },
        { timestamp: '2026-06-16T18:46:45.625Z', by: 'user', kind: 'note', text: 'a note' },
      ],
    },
  ],
};

test('yaml: round-trips a sample document', () => {
  const text = toYaml(SAMPLE);
  assert.equal(typeof text, 'string');
  const parsed = fromYaml(text);
  assert.deepEqual(parsed, SAMPLE);
});

test('yaml: empty string yields an empty document', () => {
  const doc = fromYaml('');
  assert.deepEqual(doc, { schemaVersion: 1, items: [] });
});

test('yaml: rejects unsupported schemaVersion', () => {
  const text = 'schemaVersion: 99\nitems: []\n';
  assert.throws(() => fromYaml(text), { code: 'unsupported-schema' });
});

test('yaml: rejects malformed YAML', () => {
  assert.throws(() => fromYaml(': : : not yaml'), { code: 'invalid-document' });
});

test('yaml: rejects missing items', () => {
  const text = 'schemaVersion: 1\n';
  assert.throws(() => fromYaml(text), { code: 'invalid-document' });
});

test('json: round-trips a sample document', () => {
  const text = toJson(SAMPLE);
  assert.equal(typeof text, 'string');
  assert.ok(text.endsWith('\n'), 'pretty output ends with newline');
  const parsed = fromJson(text);
  assert.deepEqual(parsed, SAMPLE);
});

test('json: compact form has no trailing newline', () => {
  const text = toJson(SAMPLE, { pretty: false });
  assert.ok(!text.endsWith('\n'));
});

test('json: empty string yields an empty document', () => {
  const doc = fromJson('');
  assert.deepEqual(doc, { schemaVersion: 1, items: [] });
});

test('json: rejects unsupported schemaVersion', () => {
  const text = JSON.stringify({ schemaVersion: 99, items: [] });
  assert.throws(() => fromJson(text), { code: 'unsupported-schema' });
});

test('json: rejects malformed JSON', () => {
  assert.throws(() => fromJson('{ not json'), { code: 'invalid-document' });
});

test('yaml + json + normalizeDocument: a legacy `active` field is dropped on read', () => {
  const legacy = { ...SAMPLE, active: SAMPLE.items[0].key };
  assert.deepEqual(fromYaml(toYaml(legacy)), SAMPLE);
  assert.deepEqual(fromJson(JSON.stringify(legacy)), SAMPLE);
  assert.equal('active' in normalizeDocument(legacy), false);
});

test('yaml ↔ json: cross-encoder round-trip', () => {
  const yamlText = toYaml(SAMPLE);
  const doc = fromYaml(yamlText);
  const jsonText = toJson(doc);
  const doc2 = fromJson(jsonText);
  assert.deepEqual(doc2, SAMPLE);
});

test('yaml + json: transparently lifts legacy `notes:` into structured `history:` on read', () => {
  const legacyDoc = {
    schemaVersion: 1,
    items: [
      {
        key: 'i-1',
        parentKey: null,
        title: 'legacy item',
        status: 'done',
        createdAt: '2026-06-16T18:46:44.071Z',
        notes: [
          { timestamp: '2026-06-16T18:46:45.000Z', text: 'started' },
          { timestamp: '2026-06-16T18:46:46.000Z', text: 'paused' },
          { timestamp: '2026-06-16T18:46:47.000Z', text: 'resumed' },
          { timestamp: '2026-06-16T18:46:48.000Z', text: 'free-form thought' },
          { timestamp: '2026-06-16T18:46:49.000Z', text: 'closed' },
        ],
      },
    ],
  };
  const expectedHistory = [
    { timestamp: '2026-06-16T18:46:45.000Z', kind: 'status', to: 'in_progress' },
    { timestamp: '2026-06-16T18:46:46.000Z', kind: 'paused', paused: true },
    { timestamp: '2026-06-16T18:46:47.000Z', kind: 'paused', paused: false },
    { timestamp: '2026-06-16T18:46:48.000Z', kind: 'note', text: 'free-form thought' },
    { timestamp: '2026-06-16T18:46:49.000Z', kind: 'status', to: 'done' },
  ];
  const fromY = fromYaml(toYaml(legacyDoc));
  assert.equal('notes' in fromY.items[0], false);
  assert.deepEqual(fromY.items[0].history, expectedHistory);
  const fromJ = fromJson(JSON.stringify(legacyDoc));
  assert.equal('notes' in fromJ.items[0], false);
  assert.deepEqual(fromJ.items[0].history, expectedHistory);
});
