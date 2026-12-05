import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { nogginSettingsKey, type SettingChange } from '../src/index.ts';
import { diffSettingsDocuments, emptySettingsDocument, withSetting } from '../src/document.ts';
import { defaultSettingsPath, openFileSettingsStore, type FileSettingsStore } from '../src/file-store.ts';

let dir: string;
let file: string;
const opened: FileSettingsStore[] = [];

function open(opts: Parameters<typeof openFileSettingsStore>[0] = {}): FileSettingsStore {
  const store = openFileSettingsStore({ path: file, pollIntervalMs: 20, ...opts });
  opened.push(store);
  return store;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-settings-'));
  file = path.join(dir, 'nested', 'settings.json');
});

afterEach(() => {
  for (const store of opened.splice(0)) store.dispose();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('file settings store', () => {
  it('returns defaults without a file, and a saved value from a fresh store', async () => {
    const store = open();
    expect(store.get('tree.show')).toBe('path');
    await store.set('tree.show', 'none');
    expect(store.get('tree.show')).toBe('none');
    expect(open({ watch: false }).get('tree.show')).toBe('none');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
      format: 'noggin-settings', version: 1, global: { 'tree.show': 'none' },
    });
  });

  it('rejects unknown ids, wrong types, and a noggin on a global setting', async () => {
    const store = open();
    await expect(store.set('nope' as 'tree.show', 'none')).rejects.toMatchObject({ code: 'unknown-setting' });
    await expect(store.set('tree.show', 3 as unknown as string)).rejects.toMatchObject({ code: 'invalid-value' });
    await expect(store.set('tree.show', 'none', '/x/.noggin.yaml')).rejects.toMatchObject({ code: 'noggin-not-allowed' });
    expect(fs.existsSync(file)).toBe(false);
  });

  it('saves a list setting, rejects a list with non-strings, and sees equal lists as unchanged', async () => {
    const store = open();
    expect(store.get('tree.hiddenStates')).toEqual([]);
    await expect(store.set('tree.hiddenStates', ['done', 3] as unknown as string[])).rejects.toMatchObject({ code: 'invalid-value' });
    await store.set('tree.hiddenStates', ['done', 'paused']);
    expect(open({ watch: false }).get('tree.hiddenStates')).toEqual(['done', 'paused']);

    const saved = (list: string[]) => withSetting(emptySettingsDocument(), 'tree.hiddenStates', list, null);
    expect(diffSettingsDocuments(saved(['done']), saved(['done']))).toEqual([]);
    expect(diffSettingsDocuments(saved(['done']), saved(['done', 'paused']))).toEqual([
      { id: 'tree.hiddenStates', value: ['done', 'paused'] },
    ]);
  });

  it('picks up a change another process writes', async () => {
    const watcher = open();
    const seen = new Promise<SettingChange>((resolve) => {
      watcher.onDidChange((change) => resolve(change));
    });
    await open({ watch: false }).set('tree.show', 'none');
    expect(await seen).toEqual({ id: 'tree.show', value: 'none' });
    expect(watcher.get('tree.show')).toBe('none');
  });

  it('reports a corrupt file, uses defaults, and never overwrites it', async () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{ not json');
    const errors: string[] = [];
    const store = open({ onError: (err) => errors.push(err.code) });
    expect(errors).toEqual(['corrupt-settings']);
    expect(store.get('tree.show')).toBe('path');
    await expect(store.set('tree.show', 'none')).rejects.toMatchObject({ code: 'corrupt-settings' });
    expect(fs.readFileSync(file, 'utf8')).toBe('{ not json');
  });

  it('keeps values it does not understand when it writes', async () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({
      format: 'noggin-settings', version: 1,
      global: { 'future.thing': 3 },
      noggins: { 'file:///c:/x/.noggin.yaml': { 'future.other': 'a' } },
    }));
    await open({ watch: false }).set('tree.show', 'none');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
      global: { 'future.thing': 3, 'tree.show': 'none' },
      noggins: { 'file:///c:/x/.noggin.yaml': { 'future.other': 'a' } },
    });
  });

  it('lives under NOGGIN_HOME when it is set', () => {
    expect(defaultSettingsPath({ NOGGIN_HOME: dir })).toBe(path.join(dir, 'settings.json'));
    expect(defaultSettingsPath({})).toBe(path.join(os.homedir(), '.noggin', 'settings.json'));
  });
});

describe('nogginSettingsKey', () => {
  it('gives one key for every spelling of a file location', () => {
    const key = 'file:///c:/Repo/My%20Notes/.noggin.yaml';
    expect(nogginSettingsKey('C:\\Repo\\My Notes\\.noggin.yaml')).toBe(key);
    expect(nogginSettingsKey('file:///C:/Repo/My%20Notes/.noggin.yaml')).toBe(key);
    expect(nogginSettingsKey('/home/me/.noggin.yaml')).toBe('file:///home/me/.noggin.yaml');
    expect(nogginSettingsKey('memory://demo')).toBe('memory://demo');
    expect(() => nogginSettingsKey('notes.yaml')).toThrow(/absolute/);
  });
});
