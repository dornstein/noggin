import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BUILTIN_SKILLS,
  isValidSkillName,
  isBuiltinSkillName,
  normalizeSkill,
  resolveSkills,
  findSkill,
  formatSkillCatalog,
  formatSkillMarkdown,
  skillCatalogSignature,
} from '../skills.mjs';
import { NogginError, applyOps, diffDocuments, documentsEqual } from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
import { openFileNoggin } from '../providers/file.mjs';
import { fromYaml, toYaml } from '../serializers/yaml.mjs';
import { fromJson, toJson } from '../serializers/json.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('ships the six read-only built-in skills with expected scopes', () => {
  assert.deepEqual(
    BUILTIN_SKILLS.map((s) => [s.name, s.scope, s.layer]),
    [
      ['status', 'both', 'builtin'],
      ['plan', 'item', 'builtin'],
      ['build', 'item', 'builtin'],
      ['validate', 'item', 'builtin'],
      ['close', 'item', 'builtin'],
      ['explain', 'item', 'builtin'],
    ],
  );
  for (const skill of BUILTIN_SKILLS) {
    assert.ok(skill.description.length > 0);
    assert.ok(skill.body.length > 0);
  }
});

test('resolveSkills applies precedence: noggin > user > builtin', () => {
  const resolved = resolveSkills({
    nogginSkills: [
      { name: 'status', description: 'Repo report', scope: 'noggin', body: 'Repo body' },
      { name: 'release-check', description: 'Check release gates', scope: 'noggin', body: 'Check gates' },
    ],
    userSkills: [
      { name: 'STATUS', description: 'User report', scope: 'both', body: 'User body' },
      { name: 'email-update', description: 'Send status email', scope: 'both', body: 'Draft email' },
    ],
  });

  assert.deepEqual(
    resolved.map((s) => [s.name, s.layer]),
    [
      ['status', 'noggin'],
      ['release-check', 'noggin'],
      ['email-update', 'user'],
      ['plan', 'builtin'],
      ['build', 'builtin'],
      ['validate', 'builtin'],
      ['close', 'builtin'],
      ['explain', 'builtin'],
    ],
  );
  assert.equal(resolved[0].body, 'Repo body');
});

test('findSkill matches case-insensitively and strips leading slash or noggin: prefix', () => {
  const skills = resolveSkills();
  assert.equal(findSkill('status', skills)?.name, 'status');
  assert.equal(findSkill('STATUS', skills)?.name, 'status');
  assert.equal(findSkill('/plan', skills)?.name, 'plan');
  assert.equal(findSkill('noggin:build', skills)?.name, 'build');
  assert.equal(findSkill('VALIDATE', skills)?.name, 'validate');
  assert.equal(findSkill('noggin:close', skills)?.name, 'close');
  assert.equal(findSkill('/explain', skills)?.name, 'explain');
  assert.equal(findSkill('progress-report', skills), undefined);
  assert.equal(findSkill('decompose', skills), undefined);
  assert.equal(findSkill('missing', skills), undefined);
});

test('formatSkillCatalog and formatSkillMarkdown render expected headings and metadata', () => {
  const skills = resolveSkills();
  const catalog = formatSkillCatalog(skills);
  assert.match(catalog, /## Noggin skills/);
  assert.match(catalog, /`status` \(builtin, scope: noggin & item\)/);
  assert.match(catalog, /`plan` \(builtin, scope: item\)/);
  assert.match(catalog, /`build` \(builtin, scope: item\)/);
  assert.match(catalog, /`validate` \(builtin, scope: item\)/);
  assert.match(catalog, /`close` \(builtin, scope: item\)/);
  assert.match(catalog, /`explain` \(builtin, scope: item\)/);
  assert.match(catalog, /noggin_skill/);

  const md = formatSkillMarkdown(skills[0]);
  assert.match(md, /^# Noggin skill: status/);
  assert.match(md, /Layer: builtin \| Scope: noggin & item/);
  assert.ok(md.includes(skills[0].body));
});

test('skillCatalogSignature changes when skill metadata changes', () => {
  const a = skillCatalogSignature(resolveSkills());
  const b = skillCatalogSignature(resolveSkills({
    nogginSkills: [{ name: 'custom', description: 'desc', scope: 'noggin', body: 'body' }],
  }));
  assert.notEqual(a, b);
});

test('isValidSkillName, isBuiltinSkillName, and normalizeSkill validate skill records', () => {
  assert.equal(isValidSkillName('release-check'), true);
  assert.equal(isValidSkillName('a1-b2'), true);
  assert.equal(isValidSkillName('Release-Check'), false);
  assert.equal(isValidSkillName('has space'), false);
  assert.equal(isValidSkillName('-leading'), false);
  assert.equal(isValidSkillName('a'.repeat(65)), false);
  assert.equal(isBuiltinSkillName('plan'), true);
  assert.equal(isBuiltinSkillName('STATUS'), true);
  assert.equal(isBuiltinSkillName('release-check'), false);

  const s = normalizeSkill({ name: '  release-check ', description: ' Check gates ', scope: 'both', body: ' Do checks\n' });
  assert.deepEqual(s, { name: 'release-check', description: 'Check gates', scope: 'both', body: 'Do checks' });
  assert.throws(() => normalizeSkill({ name: 'bad name', description: '', scope: 'noggin', body: 'x' }));
  assert.throws(() => normalizeSkill({ name: 'ok', description: 'line1\nline2', scope: 'noggin', body: 'x' }));
  assert.throws(() => normalizeSkill({ name: 'ok', description: '', scope: 'invalid', body: 'x' }));
  assert.throws(() => normalizeSkill({ name: 'ok', description: '', scope: 'noggin', body: '   ' }));
});

test('setSkill and deleteSkill verbs mutate doc.skills, emit change events, and round-trip YAML/JSON', async () => {
  const n = await openMemoryNoggin('skills-test');
  const events = [];
  n.onDidChange((ev) => events.push(ev));

  assert.deepEqual(n.skills, []);

  const r1 = await n.setSkill({
    name: 'release-check',
    description: 'Check release gates',
    scope: 'noggin',
    body: 'Run verify-ship.',
  });
  assert.equal(r1.skill.name, 'release-check');
  assert.equal(n.skills.length, 1);
  assert.deepEqual(events.at(-1), [{ kind: 'skills' }]);

  await n.setSkill({
    name: 'triage',
    description: 'Triage item',
    scope: 'item',
    body: 'Inspect item.',
  });
  assert.deepEqual(n.skills.map((s) => s.name), ['release-check', 'triage']);

  // Rename in place preserves order.
  await n.setSkill({
    renameFrom: 'release-check',
    name: 'ship-check',
    description: 'Check ship gates',
    scope: 'both',
    body: 'Run verify-ship and check tags.',
  });
  assert.deepEqual(n.skills.map((s) => s.name), ['ship-check', 'triage']);
  assert.equal(n.skills[0].scope, 'both');

  // Rename collision is rejected.
  await assert.rejects(
    n.setSkill({ renameFrom: 'ship-check', name: 'triage', description: '', scope: 'noggin', body: 'x' }),
    (e) => e instanceof NogginError && e.code === 'duplicate-skill',
  );

  // Invalid skill name rejected.
  await assert.rejects(
    n.setSkill({ name: 'Bad Name', description: '', scope: 'noggin', body: 'x' }),
    (e) => e instanceof NogginError && e.code === 'invalid-skill',
  );

  // Delete removes entry; deleting last removes field cleanly.
  const del1 = await n.deleteSkill({ name: 'ship-check' });
  assert.equal(del1.deleted, 'ship-check');
  assert.deepEqual(n.skills.map((s) => s.name), ['triage']);

  await assert.rejects(
    n.deleteSkill({ name: 'missing' }),
    (e) => e instanceof NogginError && e.code === 'skill-not-found',
  );

  await n.deleteSkill({ name: 'triage' });
  assert.deepEqual(n.skills, []);

  // YAML and JSON serializer round-trip & file provider persistence.
  const doc = applyOps({ schemaVersion: 1, items: [] }, [
    { type: 'setSkill', skill: { name: 'alpha', description: 'First', scope: 'noggin', body: 'Step 1' } },
  ]);
  const yamlText = toYaml(doc);
  assert.ok(yamlText.indexOf('skills:') < yamlText.indexOf('items:'));
  assert.equal(documentsEqual(doc, fromYaml(yamlText)), true);
  assert.equal(documentsEqual(doc, fromJson(toJson(doc))), true);
  assert.deepEqual(diffDocuments({ schemaVersion: 1, items: [] }, doc), [{ kind: 'skills' }]);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-skills-'));
  const filePath = path.join(dir, 'work.yaml');
  try {
    const f1 = await openFileNoggin(filePath);
    await f1.setSkill({ name: 'alpha', description: 'First', scope: 'item', body: 'Body' });
    await f1.dispose();
    const f2 = await openFileNoggin(filePath);
    assert.deepEqual(f2.skills, [{ name: 'alpha', description: 'First', scope: 'item', body: 'Body' }]);
    await f2.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  await n.dispose();
});
