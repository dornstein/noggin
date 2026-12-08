// Smoke test: `node noggin.mjs help` exits 0 and prints the help banner.
// The 174-test engine suite lives in engine/test/ — this file just
// asserts the CLI still bootstraps against the extracted engine.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(HERE, '..', 'noggin.mjs');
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

test('who made a change: --by, then NOGGIN_BY, then "user"', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'noggin-cli-'));
  try {
    const file = path.join(dir, 'n.yaml');
    const run = (env, ...args) => spawnSync(process.execPath, [CLI, '--noggin', file, ...args], {
      encoding: 'utf8',
      env: { ...process.env, NOGGIN_BY: '', ...env },
    });
    assert.equal(run({}, 'add', 'plain').status, 0);
    assert.equal(run({ NOGGIN_BY: 'script' }, 'add', 'from env').status, 0);
    assert.equal(run({ NOGGIN_BY: 'script' }, 'add', 'from flag', '--by', 'agent:x').status, 0);
    const items = JSON.parse(run({}, 'show', '--json').stdout).data.items;
    assert.deepEqual(items.map((i) => [i.title, i.lastChangedBy]), [
      ['plain', 'user'], ['from env', 'script'], ['from flag', 'agent:x'],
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
