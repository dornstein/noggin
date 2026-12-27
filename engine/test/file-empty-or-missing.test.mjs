// Editors and git can leave a file empty or missing for a moment while they
// save it. Taking that to mean "a new noggin" replaces everything in it with
// the one change being saved.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { openFileNoggin } from '../providers/file.mjs';
import { waitFor } from './provider-fixtures.mjs';

const by = 'user';
const titles = (noggin) => noggin.items.map((item) => item.title);
const later = (ms, run) => setTimeout(run, ms);

async function withNoggin(opts, run) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-empty-'));
  const file = path.join(dir, '.noggin.yaml');
  const noggin = await openFileNoggin(file, { emptyFileWaitMs: 300, pollIntervalMs: 0, ...opts });
  try {
    await noggin.add({ title: 'kept', by });
    await run({ noggin, file, contents: fs.readFileSync(file) });
  } finally {
    await noggin.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const HAPPENS = {
  emptied: { to: (file) => fs.writeFileSync(file, ''), message: /^NOT saved\. The file is empty\./ },
  removed: { to: (file) => fs.rmSync(file), message: /^NOT saved\. The file is gone\./ },
};

describe('a noggin file that is suddenly empty or missing', () => {
  for (const [what, { to, message }] of Object.entries(HAPPENS)) {
    it(`isn't saved over when it stays ${what}`, () => withNoggin({}, async ({ noggin, file }) => {
      to(file);
      await assert.rejects(noggin.add({ title: 'new', by }), (e) => e.code === 'io' && message.test(e.message));
      assert.equal(fs.existsSync(file) ? fs.statSync(file).size : 0, 0);
      assert.deepEqual(titles(noggin), ['kept']);
    }));

    it(`keeps everything when it was only ${what} for a moment`, () => withNoggin({}, async ({ noggin, file, contents }) => {
      to(file);
      later(100, () => fs.writeFileSync(file, contents));
      await noggin.add({ title: 'new', by });
      assert.deepEqual(titles(noggin), ['kept', 'new']);
    }));

    it(`isn't saved over after the change was noticed, when ${what}`, () => withNoggin({ pollIntervalMs: 20 }, async ({ noggin, file }) => {
      const errors = [];
      noggin.onDidError((e) => errors.push(e));
      to(file);
      await waitFor(() => errors.length > 0, { label: 'the problem is reported', timeoutMs: 3000 });
      assert.match(errors[0].message, message);
      assert.deepEqual(titles(noggin), ['kept']);
      await assert.rejects(noggin.add({ title: 'new', by }), { message });
    }));
  }

  it('starts a new noggin where there was none', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-empty-'));
    const noggin = await openFileNoggin(path.join(dir, 'new', '.noggin.yaml'), { pollIntervalMs: 0 });
    try {
      await noggin.add({ title: 'first', by });
      assert.deepEqual(titles(noggin), ['first']);
    } finally {
      await noggin.dispose();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
