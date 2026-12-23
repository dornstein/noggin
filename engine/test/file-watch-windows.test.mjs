// On Windows a long-lived fs.watch on a noggin's folder can keep a CPU core
// busy, so a watching noggin polls there instead.

import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { SCHEMA_VERSION } from '../noggin-api.mjs';
import { openFileNoggin } from '../providers/file.mjs';
import { toYaml } from '../serializers/yaml.mjs';
import { waitFor } from './provider-fixtures.mjs';

const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

async function openOnWindows(opts, run) {
  Object.defineProperty(process, 'platform', { ...realPlatform, value: 'win32' });
  const watch = mock.method(fs, 'watch');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-win-watch-'));
  const file = path.join(dir, '.noggin.yaml');
  fs.writeFileSync(file, toYaml({ schemaVersion: SCHEMA_VERSION, title: 'before', items: [] }));
  const noggin = await openFileNoggin(file, { watch: true, shared: false, ...opts });
  try {
    await run({ noggin, file, watchCalls: () => watch.mock.callCount() });
  } finally {
    await noggin.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('file:// watching on Windows', () => {
  afterEach(() => {
    mock.restoreAll();
    Object.defineProperty(process, 'platform', realPlatform);
  });

  it('sees external writes without fs.watch, sooner than the normal poll', async () => {
    await openOnWindows({}, async ({ noggin, file, watchCalls }) => {
      assert.equal(watchCalls(), 0);
      fs.writeFileSync(file, toYaml({ schemaVersion: SCHEMA_VERSION, title: 'after', items: [] }));
      await waitFor(() => noggin.title === 'after', { label: 'external write arrives', timeoutMs: 1500 });
    });
  });

  it('still uses fs.watch when polling is turned off', async () => {
    await openOnWindows({ pollIntervalMs: 0 }, async ({ watchCalls }) => {
      assert.equal(watchCalls(), 1);
    });
  });
});
