import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { createFileNoggin, openFileNoggin } from '../providers/file.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
import { withFolder } from './saving-helpers.mjs';

const by = 'user';

async function read(file) {
  const noggin = await openFileNoggin(file, { pollIntervalMs: 0 });
  await noggin.dispose();
  return { title: noggin.title, items: noggin.items, instructions: noggin.instructions, skills: noggin.skills, collaborators: noggin.collaborators };
}

describe('createFileNoggin', () => {
  it('saves an empty noggin, and returns its URI', () => withFolder(async (dir) => {
    const file = path.join(dir, 'new', '.noggin.yaml');
    assert.equal(await createFileNoggin(file, { title: 'Mine' }), pathToFileURL(file).href);
    const { title, items } = await read(file);
    assert.deepEqual([title, items.length], ['Mine', 0]);
  }));

  it('leaves an existing file alone', () => withFolder(async (dir) => {
    const file = path.join(dir, '.noggin.yaml');
    fs.writeFileSync(file, 'something else');
    assert.equal(await createFileNoggin(file, { title: 'Mine' }), pathToFileURL(file).href);
    assert.equal(fs.readFileSync(file, 'utf8'), 'something else');
  }));

  it('copies a whole noggin, whatever its provider, over an existing file', () => withFolder(async (dir) => {
    const from = await openMemoryNoggin();
    await from.add({ title: 'one', by });
    await from.setTitle({ title: 'Mine' });
    await from.setInstructions({ text: 'Be kind.' });
    await from.setSkill({ name: 'greet', description: 'Greets', body: 'Say hello.' });
    const file = path.join(dir, 'copy.yaml');
    fs.writeFileSync(file, 'not a noggin');
    await createFileNoggin(file, { from, replace: true });
    const { title, items, instructions, skills, collaborators } = await read(file);
    assert.deepEqual([title, instructions], ['Mine', 'Be kind.']);
    assert.deepEqual([items, skills, collaborators], [from.items, from.skills, from.collaborators]);
  }));

  it('says why when the file cannot be saved', () => withFolder(async (dir) => {
    await assert.rejects(createFileNoggin(dir, { replace: true }), { code: 'io', message: "NOT saved. It isn't a file." });
    fs.rmSync(`${dir}.saving`, { recursive: true, force: true });
  }));
});

describe('a file that is not a noggin', () => {
  it('is left alone, and says what is wrong with it', () => withFolder(async (dir) => {
    const file = path.join(dir, '.noggin.yaml');
    await createFileNoggin(file);
    const noggin = await openFileNoggin(file, { pollIntervalMs: 0 });
    fs.writeFileSync(file, 'items: [broken');
    await assert.rejects(noggin.add({ title: 'new', by }), { message: /^NOT saved\. The file isn't a noggin this version can read: / });
    assert.equal(fs.readFileSync(file, 'utf8'), 'items: [broken');
    await noggin.dispose();
  }));
});
