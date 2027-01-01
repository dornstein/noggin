// Smoke test: `node noggin.mjs help` exits 0 and prints the help banner.
// The 174-test engine suite lives in engine/test/ — this file just
// asserts the CLI still bootstraps against the extracted engine.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, '..', 'noggin.mjs');
// Otherwise these would look up, and save, who's running them.
process.env.NOGGIN_BY = 'test';
const withoutKeys = (text) => text.replace(/\[[a-z0-9-]+\]/g, '[k]');

test('noggin help bootstraps and prints the banner', () => {
  const r = spawnSync(process.execPath, [CLI, 'help'], { encoding: 'utf8' });
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
  assert.match(r.stdout, /working-memory tree CLI/);
});

test('noggin (no args) prints help (exit 0)', () => {
  const r = spawnSync(process.execPath, [CLI], { encoding: 'utf8' });
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
  assert.match(r.stdout, /working-memory tree CLI/);
});

test('edit takes repeated --add-prerequisite; waiting items show ⊖ and list their prerequisites', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'noggin-cli-'));
  try {
    const file = path.join(dir, 'n.yaml');
    const run = (...args) => spawnSync(process.execPath, [CLI, '--noggin', file, ...args], { encoding: 'utf8' });
    for (const title of ['first', 'second', 'third']) assert.equal(run('add', title).status, 0);
    const r = run('edit', '3', '--add-prerequisite', '1', '--add-prerequisite', '2');
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.equal(withoutKeys(r.stdout),
      '- 3 ⊖ third [k]\n  - prerequisites:\n    - 1 ○ first [k]\n    - 2 ○ second [k]\n');
    const refused = run('done', '3');
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /waiting on 2 open prerequisite\(s\): 1 first, 2 second; pass --force/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('edit takes repeated --add-attachment and --remove-attachment and prints them under - attachments:', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'noggin-cli-'));
  try {
    const file = path.join(dir, 'n.yaml');
    const run = (...args) => spawnSync(process.execPath, [CLI, '--noggin', file, ...args], { encoding: 'utf8' });
    assert.equal(run('add', 'spec task').status, 0);
    const added = run('edit', '1', '--add-attachment', 'docs/spec.md', '--add-attachment', 'https://example.com');
    assert.equal(added.status, 0, `stderr: ${added.stderr}`);
    assert.equal(withoutKeys(added.stdout),
      '- 1 ○ spec task [k]\n  - attachments:\n    - docs/spec.md\n    - https://example.com\n');
    const removed = run('edit', '1', '--remove-attachment', 'docs/spec.md');
    assert.equal(removed.status, 0, `stderr: ${removed.stderr}`);
    assert.equal(withoutKeys(removed.stdout),
      '- 1 ○ spec task [k]\n  - attachments:\n    - https://example.com\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('who made a change: --by, then NOGGIN_BY, then the ID picked for the noggin', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'noggin-cli-'));
  try {
    const file = path.join(dir, 'n.yaml');
    const run = (env, ...args) => spawnSync(process.execPath, [CLI, '--noggin', file, ...args], {
      encoding: 'utf8',
      env: { ...process.env, NOGGIN_HOME: dir, NOGGIN_BY: '', ...env },
    });
    writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({
      format: 'noggin-settings', version: 1,
      global: { 'identity.mine': [{ id: 'person:github/42', name: 'Octo Cat' }] },
      noggins: { [pathToFileURL(file).href.replace(/^file:\/\/\/[A-Z]:/, (drive) => drive.toLowerCase())]: { 'identity.current': 'person:github/42' } },
    }));
    assert.equal(run({}, 'add', 'plain').status, 0);
    assert.equal(run({ NOGGIN_BY: 'script' }, 'add', 'from env').status, 0);
    assert.equal(run({ NOGGIN_BY: 'script' }, 'add', 'from flag', '--by', 'agent:x').status, 0);
    const items = JSON.parse(run({}, 'show', '--json').stdout).data.items;
    assert.match(readFileSync(file, 'utf8'), /name: Octo Cat/);
    assert.deepEqual(items.map((i) => [i.title, i.lastChangedBy]), [
      ['plain', 'person:github/42'], ['from env', 'script'], ['from flag', 'agent:x'],
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('instructions: print, --replace, --append, --replace "" clears', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'noggin-cli-'));
  try {
    const file = path.join(dir, 'n.yaml');
    const run = (...args) => spawnSync(process.execPath, [CLI, '--noggin', file, ...args], { encoding: 'utf8' });
    assert.equal(run('instructions').stdout, '(no instructions)\n');
    assert.equal(run('instructions', '--replace', 'Keep open questions.').stdout, 'Keep open questions.\n');
    assert.equal(run('instructions', '--append', 'UX apart from platform.').stdout,
      'Keep open questions.\n\nUX apart from platform.\n');
    assert.deepEqual(JSON.parse(run('instructions', '--json').stdout).data,
      { instructions: 'Keep open questions.\n\nUX apart from platform.' });
    assert.equal(run('instructions', '--replace', '').stdout, '(no instructions)\n');
    assert.equal(run('instructions', '--replace', 'a', '--append', 'b').status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('skill lists, sets, inspects, and deletes custom skills on a noggin', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'noggin-cli-'));
  try {
    const file = path.join(dir, 'n.yaml');
    const run = (...args) => spawnSync(process.execPath, [CLI, '--noggin', file, ...args], { encoding: 'utf8' });

    const listBuiltins = run('skill');
    assert.equal(listBuiltins.status, 0, listBuiltins.stderr);
    assert.match(listBuiltins.stdout, /- plan \(builtin, scope: item; applies to: /);

    const setRes = run('skill', 'set', 'release-check', '--description', 'Check ship gates', '--scope', 'noggin', '--body', 'Run verify-ship.');
    assert.equal(setRes.status, 0, setRes.stderr);
    assert.match(setRes.stdout, /Saved skill 'release-check'/);

    const showRes = run('skill', 'release-check');
    assert.equal(showRes.status, 0, showRes.stderr);
    assert.match(showRes.stdout, /^# Noggin skill: release-check/);
    assert.match(showRes.stdout, /Run verify-ship\./);

    const limitedRes = run('skill', 'set', 'ship', '--scope', 'item', '--applies-to', 'pending,in_progress,not-waiting', '--body', 'Ship.', '--json');
    assert.equal(limitedRes.status, 0, limitedRes.stderr);
    assert.deepEqual(JSON.parse(limitedRes.stdout).data.skill.appliesTo, { status: ['pending', 'in_progress'], waiting: false });
    const badTerm = run('skill', 'set', 'ship', '--scope', 'item', '--applies-to', 'ready', '--body', 'Ship.');
    assert.equal(badTerm.status, 2);
    assert.match(badTerm.stderr, /unknown --applies-to condition 'ready'/);

    const shadowRes = run('skill', 'set', 'status', '--description', 'Custom status', '--scope', 'both', '--body', 'Custom status.');
    assert.equal(shadowRes.status, 0, shadowRes.stderr);
    assert.match(shadowRes.stdout, /Warning: 'status' has the same name as a built-in skill/);

    const delRes = run('skill', 'delete', 'release-check', '--json');
    assert.equal(delRes.status, 0, delRes.stderr);
    assert.equal(JSON.parse(delRes.stdout).data.deleted, 'release-check');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('paths are outline numbers or keys; bare show prints the whole tree; targeting verbs need a path', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'noggin-cli-'));
  try {
    const file = path.join(dir, 'n.yaml');
    const run = (...args) => spawnSync(process.execPath, [CLI, '--noggin', file, ...args], { encoding: 'utf8' });
    assert.equal(run('show').stdout, '');
    assert.equal(run('add', 'parent').status, 0);
    assert.equal(run('add', 'child', '--into', '1').status, 0);
    assert.equal(withoutKeys(run('add', 'sibling').stdout), '- 2 ○ sibling [k]\n');

    assert.equal(withoutKeys(run('show').stdout), '- 1 ○ parent [k]\n  - 1.1 ○ child [k]\n- 2 ○ sibling [k]\n');

    const key = JSON.parse(run('show', '1.1', '--json').stdout).data.targetKey;
    const noted = run('note', key, 'by key');
    assert.equal(noted.status, 0, `stderr: ${noted.stderr}`);
    assert.equal(noted.stdout, `- 1.1 ○ child [${key}]\n`);
    assert.match(run('show', key, '--with-notes').stdout, /\n {4}- notes:\n {6}- \d{4}-\d\d-\d\dT[^\n]+\n {8}by key\n/);

    const deleted = run('delete', '2');
    assert.equal(deleted.stdout, 'Deleted 2 "sibling".\n');

    for (const [verb, ...flags] of [['done'], ['edit', '--done'], ['move', '--into', '1']]) {
      const r = run(verb, ...flags);
      assert.equal(r.status, 2, `${verb}: ${r.stderr}`);
      assert.match(r.stderr, new RegExp(`^noggin: ${verb}: path required \\(an outline number like 1\\.2, or an item key\\)`));
    }
    assert.match(run('note', 'just text').stderr, /^noggin: note: text required; usage: noggin note <path> <text…>/);

    const slash = run('done', '/1/1');
    assert.equal(slash.status, 1);
    assert.match(slash.stderr, /paths are outline numbers like 1\.2/);

    for (const removed of ['push', 'goto', 'pop']) {
      assert.match(run(removed, 'x').stderr, new RegExp(`unknown command: ${removed}`));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('add supports rich single-item flags, --from-json, and --from-file - (stdin)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'noggin-cli-'));
  try {
    const file = path.join(dir, 'n.yaml');
    const run = (args, opts = {}) => spawnSync(process.execPath, [CLI, '--noggin', file, ...args], { encoding: 'utf8', ...opts });

    assert.equal(run(['add', 'Blocker']).status, 0);
    const rich = run([
      'add', 'Rich item',
      '--status', 'in-progress',
      '--pause',
      '--note', 'First note',
      '--note', 'Second note',
      '--add-prerequisite', '1',
      '--add-attachment', 'docs/spec.md',
    ]);
    assert.equal(rich.status, 0, `stderr: ${rich.stderr}`);
    assert.equal(withoutKeys(rich.stdout), [
      '- 2 ⦷ Rich item [k]',
      '  - prerequisites:',
      '    - 1 ○ Blocker [k]',
      '  - attachments:',
      '    - docs/spec.md',
      '',
    ].join('\n'));
    assert.match(run(['show', '2', '--with-notes']).stdout, /First note[\s\S]*Second note/);

    const subtreeJson = JSON.stringify({
      title: 'Feature',
      status: 'in-progress',
      children: [
        { ref: '%a', title: 'Step A', status: 'done' },
        { title: 'Step B', prerequisites: ['%a', '1'] },
      ],
    });
    const bulk = run(['add', '--from-json', subtreeJson]);
    assert.equal(bulk.status, 0, `stderr: ${bulk.stderr}`);
    assert.equal(withoutKeys(bulk.stdout), [
      '- 3 ◑ Feature [k]',
      '  - 3.1 ✓ Step A [k]',
      '  - 3.2 ⊖ Step B [k]',
      '    - prerequisites:',
      '      - 3.1 ✓ Step A [k]',
      '      - 1 ○ Blocker [k]',
      '',
    ].join('\n'));

    const stdinJson = JSON.stringify([{ title: 'Child C' }, { title: 'Child D' }]);
    const fromStdin = run(['add', '--into', '3', '--from-file', '-'], { input: stdinJson });
    assert.equal(fromStdin.status, 0, `stderr: ${fromStdin.stderr}`);
    assert.equal(withoutKeys(fromStdin.stdout), '- 3.3 ○ Child C [k]\n- 3.4 ○ Child D [k]\n');

    const bad = run(['add', 'Conflict', '--from-json', '{"title":"X"}']);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /cannot be combined/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
