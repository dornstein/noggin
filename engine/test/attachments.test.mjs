// Golden tests — item attachments and file target normalization/resolution.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';

import {
  verbs,
  NogginError,
  formatTree,
  validateDocument,
  normalizeDocument,
  diffDocuments,
} from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
import { normalizeAttachmentTarget, resolveAttachmentTarget } from '../providers/file.mjs';
import { fromYaml, toYaml } from '../serializers/yaml.mjs';
import { fromJson, toJson } from '../serializers/json.mjs';

const TS = '2026-01-01T00:00:00.000Z';
const item = (key, parentKey, title, extra = {}) =>
  ({ key, parentKey, title, status: 'pending', createdAt: TS, history: [], ...extra });

const rejectsWith = (p, code) => assert.rejects(p, (e) => e instanceof NogginError && e.code === code);

describe('attachments: editing, history, formatting, and round-trip', () => {
  test('addAttachments and removeAttachments mutate attachments, deduplicate, update labels, and record history', async () => {
    const n = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [
          item('a', null, 'Alpha'),
          { key: 'la', parentKey: null, linkTo: 'a', createdAt: TS },
        ],
      },
    });
    const events = [];
    const sub = n.onDidChange((c) => events.push(c));

    await verbs.edit(n, {
      by: 'user',
      key: 'a',
      addAttachments: [
        'src/auth/token-refresh.ts',
        { target: 'https://example.com/rfc', label: 'OAuth 2.1 RFC' },
      ],
    });
    assert.deepEqual(n.findByKey('a').attachments, [
      { target: 'src/auth/token-refresh.ts' },
      { target: 'https://example.com/rfc', label: 'OAuth 2.1 RFC' },
    ]);
    const updatedChange = events[0].find((c) => c.kind === 'updated' && c.key === 'a');
    assert.ok(updatedChange.fields.includes('attachments'));
    assert.deepEqual(n.findByKey('a').history.at(-1), {
      timestamp: n.findByKey('a').history.at(-1).timestamp,
      by: 'user',
      kind: 'attachments',
      added: ['src/auth/token-refresh.ts', 'https://example.com/rfc'],
    });

    // Re-adding an existing target as a bare string preserves its label (no-op).
    const beforeCount = n.findByKey('a').history.length;
    await verbs.edit(n, {
      by: 'user',
      key: 'a',
      addAttachments: ['https://example.com/rfc'],
    });
    assert.equal(n.findByKey('a').history.length, beforeCount);
    assert.equal(n.findByKey('a').attachments[1].label, 'OAuth 2.1 RFC');

    // Re-adding with a new label updates the label; editing via transclusion link follows linkTo.
    await verbs.edit(n, {
      by: 'user',
      key: 'la',
      addAttachments: [{ target: 'https://example.com/rfc', label: 'RFC Draft' }],
    });
    assert.equal(n.findByKey('a').attachments[1].label, 'RFC Draft');
    assert.equal('attachments' in n.findByKey('la'), false);

    // formatTree prints - attachments: block and history header.
    const view = await verbs.show(n, { key: 'a', withHistory: true });
    const txt = formatTree(view, { history: true });
    assert.ok(txt.includes('  - attachments:\n'));
    assert.ok(txt.includes('    - src/auth/token-refresh.ts\n'));
    assert.ok(txt.includes('    - [RFC Draft](https://example.com/rfc)\n'));
    assert.ok(txt.includes('attachments: +src/auth/token-refresh.ts, https://example.com/rfc'));

    // Removing attachments strips the property when empty.
    await verbs.edit(n, {
      by: 'user',
      key: 'a',
      removeAttachments: ['src/auth/token-refresh.ts', 'https://example.com/rfc'],
    });
    assert.equal(n.findByKey('a').attachments, undefined);
    assert.deepEqual(n.findByKey('a').history.at(-1).removed, [
      'src/auth/token-refresh.ts',
      'https://example.com/rfc',
    ]);

    sub.dispose();
    await n.dispose();
  });

  test('YAML/JSON serialization, copy, and delete/restore preserve attachments', async () => {
    const src = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        items: [
          item('a', null, 'Alpha', {
            attachments: [{ target: 'docs/spec.md', label: 'Spec' }],
          }),
        ],
      },
    });
    const doc = { schemaVersion: 1, items: [...src.items] };
    assert.deepEqual(fromYaml(toYaml(doc)).items[0].attachments, [{ target: 'docs/spec.md', label: 'Spec' }]);
    assert.deepEqual(fromJson(toJson(doc)).items[0].attachments, [{ target: 'docs/spec.md', label: 'Spec' }]);

    const dest = await openMemoryNoggin();
    const copied = await verbs.copy(src, dest, { by: 'user' });
    const newKey = copied.mapping.a;
    assert.deepEqual(dest.findByKey(newKey).attachments, [{ target: 'docs/spec.md', label: 'Spec' }]);

    await verbs.delete(src, { by: 'user', key: 'a' });
    assert.deepEqual(src.deleted[0].attachments, [{ target: 'docs/spec.md', label: 'Spec' }]);
    await verbs.restore(src, { by: 'user', key: 'a' });
    assert.deepEqual(src.findByKey('a').attachments, [{ target: 'docs/spec.md', label: 'Spec' }]);

    await src.dispose();
    await dest.dispose();
  });

  test('validation rejects invalid attachment shapes, duplicate targets, multiline values, and link attachments', async () => {
    assert.throws(
      () => validateDocument({
        schemaVersion: 1,
        items: [item('a', null, 'A', { attachments: [{ target: 'x' }, { target: 'x' }] })],
      }),
      (e) => e instanceof NogginError && e.code === 'invalid-document',
    );
    assert.throws(
      () => normalizeDocument({
        schemaVersion: 1,
        items: [{ key: 'l', parentKey: null, linkTo: 'a', attachments: [{ target: 'x' }] }],
      }),
      (e) => e instanceof NogginError && e.code === 'invalid-document',
    );
    const n = await openMemoryNoggin({ initialDocument: { schemaVersion: 1, items: [item('a', null, 'A')] } });
    await rejectsWith(verbs.edit(n, { by: 'user', key: 'a', addAttachments: ['line1\nline2'] }), 'option-misused');
    await rejectsWith(verbs.edit(n, { by: 'user', key: 'a', addAttachments: [{ target: 'ok', label: 'a\nb' }] }), 'option-misused');
    await n.dispose();
  });

  test('diffDocuments reports attachments updates', () => {
    const a = { schemaVersion: 1, items: [item('k1', null, 'A')] };
    const b = { schemaVersion: 1, items: [item('k1', null, 'A', { attachments: [{ target: 'a.md' }] })] };
    const changes = diffDocuments(a, b);
    assert.deepEqual(changes, [{ kind: 'updated', key: 'k1', fields: ['attachments'] }]);
  });
});

describe('attachments: file target normalization & resolution', () => {
  test('anchors inside enclosing git root, falls back to noggin dir, uses ~/ for home, file:// for outside, and keeps URLs', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-att-'));
    try {
      // 1. Inside a git repo, even when the noggin lives in a subdirectory.
      const repoRoot = path.join(tmp, 'repo');
      const subDir = path.join(repoRoot, 'docs', 'plans');
      fs.mkdirSync(path.join(repoRoot, '.git'), { recursive: true });
      fs.mkdirSync(subDir, { recursive: true });
      const nogginInRepo = url.pathToFileURL(path.join(subDir, '.noggin.yaml')).href;
      const srcFile = path.join(repoRoot, 'src', 'auth.ts');

      assert.equal(normalizeAttachmentTarget(srcFile, nogginInRepo), 'src/auth.ts');
      assert.equal(normalizeAttachmentTarget(url.pathToFileURL(srcFile).href, nogginInRepo), 'src/auth.ts');
      assert.deepEqual(resolveAttachmentTarget('src/auth.ts', nogginInRepo), { kind: 'file', path: path.resolve(srcFile) });

      // 2. Outside any git repo: anchors to noggin file's directory.
      const plainDir = path.join(tmp, 'plain');
      fs.mkdirSync(path.join(plainDir, 'notes'), { recursive: true });
      const nogginPlain = url.pathToFileURL(path.join(plainDir, '.noggin.yaml')).href;
      const noteFile = path.join(plainDir, 'notes', 'spec.md');

      assert.equal(normalizeAttachmentTarget(noteFile, nogginPlain), 'notes/spec.md');
      assert.deepEqual(resolveAttachmentTarget('notes/spec.md', nogginPlain), { kind: 'file', path: path.resolve(noteFile) });

      // 3. Outside repo/noggin dir but inside home -> ~/...
      const homeFile = path.join(os.homedir(), 'noggin-test-doc.pdf');
      assert.equal(normalizeAttachmentTarget(homeFile, nogginInRepo), '~/noggin-test-doc.pdf');
      assert.equal(normalizeAttachmentTarget(`"${homeFile}"`, nogginInRepo), '~/noggin-test-doc.pdf');
      assert.deepEqual(resolveAttachmentTarget('~/noggin-test-doc.pdf', nogginInRepo), {
        kind: 'file',
        path: path.resolve(homeFile),
      });

      // 4. URLs pass through unchanged.
      assert.equal(normalizeAttachmentTarget('https://github.com/dornstein/noggin', nogginInRepo), 'https://github.com/dornstein/noggin');
      assert.deepEqual(resolveAttachmentTarget('https://github.com/dornstein/noggin', nogginInRepo), {
        kind: 'url',
        url: 'https://github.com/dornstein/noggin',
      });

      // 5. Already-relative paths normalize slashes without resolving against cwd.
      assert.equal(normalizeAttachmentTarget('docs\\plans\\auth.md', nogginInRepo), 'docs/plans/auth.md');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
