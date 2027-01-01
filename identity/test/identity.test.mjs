import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { createIdentity } from '../index.mjs';
import { findEntra, findGit, findGitHub } from '../accounts.mjs';
import { runCommand } from '../run-command.mjs';

/** Settings kept in memory. */
function fakeChoices(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    get: (id, noggin) => values.get(noggin === undefined ? id : `${id} ${noggin}`) ?? (id === 'identity.mine' ? [] : ''),
    set: async (id, value, noggin) => { values.set(noggin === undefined ? id : `${id} ${noggin}`, value); },
  };
}

/** Answers commands from a table of `command and arguments` → output. */
function fakeRun(answers) {
  const calls = [];
  const run = async (command, args, options) => {
    const line = [command, ...args].join(' ').replace(/-C \S+ /, '');
    calls.push(line);
    const answer = answers[line];
    return typeof answer === 'function' ? answer(options) : answer;
  };
  return Object.assign(run, { calls });
}

const GIT = {
  'xcode-select -p': '/Library/Developer/CommandLineTools\n',
  'git config --get-all user.email': 'Work@Example.com\nhome@example.com\n',
  'git config user.name': 'Ada Lovelace\n',
};
const NOGGIN = pathToFileURL(path.join(os.tmpdir(), 'a noggin', '.noggin.yaml')).href;

test('git: the folder\'s own email comes first, and IDs are lowercase', async () => {
  assert.deepEqual(await findGit({ folder: '/x', run: fakeRun(GIT), platform: 'linux' }), [
    { id: 'person:email/home@example.com', label: 'home@example.com', name: 'Ada Lovelace' },
    { id: 'person:email/work@example.com', label: 'Work@Example.com', name: 'Ada Lovelace' },
  ]);
});

test('git: a Mac without its developer tools isn\'t asked to install them', async () => {
  const run = fakeRun({ ...GIT, 'xcode-select -p': undefined });
  assert.deepEqual(await findGit({ folder: '/x', run, platform: 'darwin' }), []);
  assert.deepEqual(run.calls, ['xcode-select -p']);
});

test('GitHub: a company\'s account is asked for as itself, without its secret', async () => {
  const folders = [];
  const people = await findGitHub({
    run: fakeRun({
      'gh auth status --json hosts': JSON.stringify({ hosts: { 'github.com': [{ login: 'ada' }, { login: 'ada_corp' }, { login: 'gone' }] } }),
      'gh api --hostname github.com users/ada': '{"id":1,"login":"ada","name":"Ada Lovelace"}',
      'gh api --hostname github.com user': ({ env }) => {
        folders.push(env.GH_CONFIG_DIR);
        assert.equal(env.GH_TOKEN, undefined);
        const hosts = fs.readFileSync(path.join(env.GH_CONFIG_DIR, 'hosts.yml'), 'utf8');
        assert.doesNotMatch(hosts, /token/);
        // Whoever is asked for, this is who answers.
        return '{"id":2,"login":"Ada_Corp","name":null}';
      },
    }),
  });
  assert.deepEqual(people, [
    { id: 'person:github/1', label: 'ada', name: 'Ada Lovelace' },
    { id: 'person:github/2', label: 'Ada_Corp', name: 'Ada_Corp' },
  ]);
  assert.equal(folders.length, 2);
  for (const folder of folders) assert.equal(fs.existsSync(folder), false);
});

test('Entra: nobody signed in means the slow question isn\'t asked', async () => {
  const run = fakeRun({});
  assert.deepEqual(await findEntra({ run }), []);
  assert.deepEqual(run.calls, ['az account show --output json']);
});

test('Entra: the ID has the tenant and the person', async () => {
  const run = fakeRun({
    'az account show --output json': '{"tenantId":"T1","user":{"name":"ada@corp.com","type":"user"}}',
    'az ad signed-in-user show --output json': '{"id":"O1","userPrincipalName":"ada@corp.com","displayName":"Ada Lovelace"}',
  });
  assert.deepEqual(await findEntra({ run }), [{ id: 'person:entra/t1/o1', label: 'ada@corp.com', name: 'Ada Lovelace' }]);
});

test('current: picks the folder\'s email once, and keeps it when git changes', async () => {
  const choices = fakeChoices();
  const answers = { ...GIT };
  const run = fakeRun(answers);
  const identity = createIdentity({ choices, run });
  const [first, again] = await Promise.all([identity.current(NOGGIN), identity.current(NOGGIN)]);
  assert.equal(first.id, 'person:email/home@example.com');
  assert.equal(again, first);
  assert.equal(run.calls.filter((call) => call.includes('user.email')).length, 1);
  assert.equal(choices.get('identity.mine').length, 2);

  answers['git config --get-all user.email'] = 'new@example.com\n';
  assert.equal((await identity.current(NOGGIN)).id, 'person:email/home@example.com');
});

test('current: without git, it\'s whoever is signed in to the computer', async () => {
  const person = await createIdentity({ choices: fakeChoices(), run: fakeRun({}) }).current('memory://x');
  assert.match(person.id, /^person:local\/\S+@\S+$/);
});

test('current: still answers when the choice can\'t be saved', async () => {
  const errors = [];
  const choices = { ...fakeChoices(), set: async () => { throw new Error('locked'); } };
  const person = await createIdentity({ choices, run: fakeRun(GIT), onError: (e) => errors.push(e.message) }).current(NOGGIN);
  assert.equal(person.id, 'person:email/home@example.com');
  assert.ok(errors.includes('locked'));
});

test('find: looking in several places at once loses nobody', async () => {
  const choices = fakeChoices();
  const identity = createIdentity({
    choices: { ...choices, set: async (...args) => { await new Promise((r) => setTimeout(r, 5)); await choices.set(...args); } },
    run: fakeRun({
      ...GIT,
      'gh auth status --json hosts': '{"hosts":{"github.com":[{"login":"ada"}]}}',
      'gh api --hostname github.com users/ada': '{"id":1,"login":"ada"}',
    }),
  });
  await Promise.all([identity.find(NOGGIN, 'git'), identity.find(NOGGIN, 'github')]);
  assert.deepEqual(choices.get('identity.mine').map((p) => p.id).sort(), [
    'person:email/home@example.com', 'person:email/work@example.com', 'person:github/1',
  ]);
});

test('recognize: looks only for kinds of ID it knows none of, and only once', async () => {
  const run = fakeRun({});
  const identity = createIdentity({ choices: fakeChoices({ 'identity.mine': [{ id: 'person:email/me@example.com' }] }), run });
  const ids = ['user', 'agent:copilot/1', 'person:email/you@example.com', 'person:github/7'];
  await identity.recognize(NOGGIN, ids);
  await identity.recognize(NOGGIN, ids);
  assert.deepEqual([...new Set(run.calls.map((call) => call.split(' ')[0]))], ['gh']);
  assert.equal(run.calls.filter((call) => call.includes('auth status')).length, 1);
});

test('runCommand: missing and failing commands give nothing; canceling rejects', async () => {
  assert.equal(await runCommand('noggin-no-such-command', []), undefined);
  assert.equal(await runCommand(process.execPath, ['-e', 'process.exit(3)']), undefined);
  assert.equal(await runCommand(process.execPath, ['-e', 'console.log(process.env.X)'], { env: { X: 'hi' } }), 'hi\n');
  const stop = new AbortController();
  const waiting = runCommand(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { signal: stop.signal });
  stop.abort();
  await assert.rejects(waiting, { name: 'AbortError' });
});
