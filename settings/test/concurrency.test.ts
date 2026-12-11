// Cross-process settings concurrency behavioral tests (TDD foundation).
//
// `openFileSettingsStore` writes `~/.noggin/settings.json` via unlocked
// read-modify-write (`loadFile` → `withSetting` → `saveFile`). When multiple
// sessions (5+ Copilot/MCP/Desktop/VS Code processes) update different settings
// simultaneously, last writer silently overwrites earlier writers' keys (or
// hits transient Windows rename contention).
//
// Uses a shared start-timestamp barrier so all child processes complete Node
// startup + module imports first and then hit `store.set()` simultaneously.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openFileSettingsStore } from '../src/file-store.ts';
import type { SettingId, SettingValue } from '../src/definitions.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FILE_STORE_URL = pathToFileURL(path.resolve(HERE, '..', 'src', 'file-store.ts')).href;

let dir: string;
let file: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-settings-concur-'));
  file = path.join(dir, 'settings.json');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

interface SettingWrite<K extends SettingId = SettingId> {
  id: K;
  value: SettingValue<K>;
  noggin?: string;
}

const TEST_NOGGIN = 'file:///work/shared/.noggin.yaml';

/**
 * Spawn an independent Node process that imports `openFileSettingsStore`,
 * waits until `startAtMs` (aligning all children past startup jitter), and
 * performs `writes` against `settingsFile`.
 */
function spawnSettingsWriter(settingsFile: string, writes: SettingWrite[], startAtMs: number): Promise<void> {
  const script = `
    import { openFileSettingsStore } from ${JSON.stringify(FILE_STORE_URL)};
    const store = openFileSettingsStore({ path: ${JSON.stringify(settingsFile)}, watch: false });
    const waitMs = ${startAtMs} - Date.now();
    if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
    for (const { id, value, noggin } of ${JSON.stringify(writes)}) {
      await store.set(id, value, noggin);
    }
    store.dispose();
  `;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code !== 0) reject(new Error(`settings writer exited ${code}: ${stderr}`));
      else resolve();
    });
  });
}

describe('file settings store — cross-process concurrency', () => {
  it('10 parallel processes writing distinct settings simultaneously lose zero updates', async () => {
    // Seed an initial file so all writers perform read-modify-write rather than create.
    const seed = openFileSettingsStore({ path: file, watch: false });
    await seed.set('tree.hiddenStates', ['done'], TEST_NOGGIN);
    seed.dispose();

    // 10 distinct non-default settings — one per concurrent process.
    const writes: SettingWrite[] = [
      { id: 'item.titlePrefix', value: 'key', noggin: TEST_NOGGIN },
      { id: 'tree.view', value: 'flow', noggin: TEST_NOGGIN },
      { id: 'tree.stateColoredTitles', value: false },
      { id: 'theme', value: 'dark' },
      { id: 'agentTodos.open', value: false },
      { id: 'agent.instructions', value: 'Always use stable keys.' },
      { id: 'agent.sessionStartContext', value: false },
      { id: 'agent.stopCheck', value: true },
      { id: 'agent.nextPromptReminder', value: true },
      { id: 'agent.subagentContext', value: true },
    ];

    // Align all 10 child processes to write simultaneously after module load.
    const startAt = Date.now() + 600;
    await Promise.all(writes.map((w) => spawnSettingsWriter(file, [w], startAt)));

    const reader = openFileSettingsStore({ path: file, watch: false });
    try {
      expect(reader.get('tree.hiddenStates', TEST_NOGGIN)).toEqual(['done']);
      for (const { id, value, noggin } of writes) {
        expect(reader.get(id, noggin), `setting "${id}" was lost during concurrent cross-process writes`).toEqual(value);
      }
    } finally {
      reader.dispose();
    }

    // No orphaned temp or lock files left behind.
    const leftovers = fs.readdirSync(dir).filter((f) => f !== 'settings.json');
    expect(leftovers).toEqual([]);
  }, 15_000);

  it('5 parallel processes issuing repeated rapid setting flips preserve final per-key values without I/O errors', async () => {
    const seed = openFileSettingsStore({ path: file, watch: false });
    await seed.set('item.titlePrefix', 'path', TEST_NOGGIN);
    seed.dispose();

    const perProcess: SettingWrite[][] = [
      [{ id: 'item.titlePrefix', value: 'none', noggin: TEST_NOGGIN }, { id: 'item.titlePrefix', value: 'key', noggin: TEST_NOGGIN }, { id: 'item.titlePrefix', value: 'position', noggin: TEST_NOGGIN }],
      [{ id: 'theme', value: 'light' }, { id: 'theme', value: 'dark' }, { id: 'theme', value: 'light' }],
      [{ id: 'agent.stopCheck', value: true }, { id: 'agent.stopCheck', value: false }, { id: 'agent.stopCheck', value: true }],
      [{ id: 'agent.midTurnNudge', value: false }, { id: 'agent.midTurnNudge', value: true }, { id: 'agent.midTurnNudge', value: false }],
      [{ id: 'agentTodos.open', value: false }, { id: 'agentTodos.open', value: true }, { id: 'agentTodos.open', value: false }],
    ];

    const startAt = Date.now() + 600;
    await Promise.all(perProcess.map((batch) => spawnSettingsWriter(file, batch, startAt)));

    const reader = openFileSettingsStore({ path: file, watch: false });
    try {
      expect(reader.get('item.titlePrefix', TEST_NOGGIN)).toBe('position');
      expect(reader.get('theme')).toBe('light');
      expect(reader.get('agent.stopCheck')).toBe(true);
      expect(reader.get('agent.midTurnNudge')).toBe(false);
      expect(reader.get('agentTodos.open')).toBe(false);
    } finally {
      reader.dispose();
    }
  }, 15_000);
});
