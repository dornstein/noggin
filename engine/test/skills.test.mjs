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
  skillAppliesTo,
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
    assert.match(skill.body, /noggin_notify/, `built-in skill ${skill.name} should mention noggin_notify`);
  }
});

test('built-in skills are offered only on items where they have something to do', () => {
  const offered = (item) => BUILTIN_SKILLS.filter((s) => skillAppliesTo(s, item)).map((s) => s.name);
  assert.deepEqual(offered({ status: 'draft' }), ['status', 'plan', 'explain']);
  assert.deepEqual(offered({ status: 'pending' }), ['status', 'plan', 'build', 'close', 'explain']);
  assert.deepEqual(offered({ status: 'in_progress' }), ['status', 'plan', 'build', 'validate', 'close', 'explain']);
  assert.deepEqual(offered({ status: 'done' }), ['status', 'validate', 'explain']);
  assert.deepEqual(offered({ status: 'pending', waiting: true }), ['status', 'plan', 'close', 'explain']);
  assert.deepEqual(offered({ status: 'in_progress', paused: true }), ['status', 'plan', 'validate', 'close', 'explain']);
  assert.deepEqual(offered({ status: 'in_progress', archived: true }), ['status', 'explain']);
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
  assert.match(catalog, /`plan` \(builtin, scope: item; applies to: /);
  assert.match(catalog, /`build` \(builtin, scope: item; applies to: /);
  assert.match(catalog, /`validate` \(builtin, scope: item; applies to: /);
  assert.match(catalog, /`close` \(builtin, scope: item; applies to: /);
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

test('appliesTo combines status with independent flags, normalizes, and rejects rules that cannot match', () => {
  const skill = (appliesTo, scope = 'item') => normalizeSkill({ name: 'ship', description: '', scope, appliesTo, body: 'x' });

  const ready = skill({ status: ['in_progress', 'pending', 'pending'], waiting: false, paused: false });
  assert.deepEqual(ready.appliesTo, { status: ['pending', 'in_progress'], waiting: false, paused: false });
  assert.equal(skillAppliesTo(ready, { status: 'in_progress' }), true);
  assert.equal(skillAppliesTo(ready, { status: 'in_progress', archived: true }), true);
  assert.equal(skillAppliesTo(ready, { status: 'in_progress', waiting: true }), false);
  assert.equal(skillAppliesTo(ready, { status: 'pending', paused: true }), false);
  assert.equal(skillAppliesTo(ready, { status: 'done' }), false);
  assert.equal(skillAppliesTo(skill({ paused: true }), { status: 'draft', paused: true }), true);
  assert.equal(skillAppliesTo(skill(undefined), { status: 'done', archived: true }), true);

  assert.ok(!('appliesTo' in skill({})));
  assert.ok(!('appliesTo' in skill({ status: ['done', 'draft', 'pending', 'in_progress'] })));

  assert.throws(() => skill({ status: [] }), /one or more of/);
  assert.throws(() => skill({ state: ['done'] }), /unknown condition 'state'/);
  assert.throws(() => skill({ paused: 'no' }), /must be true or false/);
  assert.throws(() => skill({ status: ['done'], waiting: true }), /never waiting/);
  assert.throws(() => skill({ paused: false }, 'noggin'), /needs scope item or both/);
});

test('appliesTo survives saving, copying, and YAML, and an edit to it alone counts as a change', async () => {
  const noggin = await openMemoryNoggin();
  const base = { name: 'ship', description: 'Ship it', scope: 'item', body: 'Ship.' };
  await noggin.setSkill({ ...base, appliesTo: { status: ['in_progress'], waiting: false } });
  const expected = { ...base, appliesTo: { status: ['in_progress'], waiting: false } };
  assert.deepEqual(noggin.skills, [expected]);
  assert.deepEqual(fromYaml(toYaml({ schemaVersion: 1, items: [], skills: noggin.skills })).skills, [expected]);

  const before = resolveSkills({ nogginSkills: noggin.skills });
  assert.match(formatSkillCatalog(before), /ship.*scope: item; applies to: in_progress, not waiting\)/);

  const kinds = [];
  noggin.onDidChange((changes) => kinds.push(...changes.map((c) => c.kind)));
  await noggin.setSkill({ ...base, appliesTo: { status: ['in_progress'], waiting: true } });
  assert.deepEqual(kinds, ['skills']);
  assert.notEqual(skillCatalogSignature(before), skillCatalogSignature(resolveSkills({ nogginSkills: noggin.skills })));
  await noggin.dispose();
});

test('a custom skill with appliesTo replaces the built-in of the same name on every item', () => {
  const plan = resolveSkills({
    nogginSkills: [{ name: 'plan', description: '', scope: 'item', appliesTo: { status: ['draft'] }, body: 'x' }],
  }).filter((s) => s.name === 'plan');
  assert.equal(plan.length, 1);
  assert.equal(plan[0].layer, 'noggin');
  assert.equal(skillAppliesTo(plan[0], { status: 'pending' }), false);
});
