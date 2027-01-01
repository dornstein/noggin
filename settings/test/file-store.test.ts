import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
    expect(store.get('theme')).toBe('system');
    await store.set('theme', 'dark');
    expect(store.get('theme')).toBe('dark');
    expect(open({ watch: false }).get('theme')).toBe('dark');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
      format: 'noggin-settings', version: 1, global: { theme: 'dark' },
    });

    const nogginUri = 'file:///c:/x/.noggin.yaml';
    expect(store.get('item.titlePrefix', nogginUri)).toBe('path');
    await store.set('item.titlePrefix', 'none', nogginUri);
    expect(open({ watch: false }).get('item.titlePrefix', nogginUri)).toBe('none');
  });

  it('rejects unknown ids, wrong types, missing noggin on per-noggin, and a noggin on a global setting', async () => {
    const store = open();
    await expect(store.set('nope' as 'theme', 'dark')).rejects.toMatchObject({ code: 'unknown-setting' });
    await expect(store.set('theme', 3 as unknown as string)).rejects.toMatchObject({ code: 'invalid-value' });
    await expect(store.set('theme', 'dark', '/x/.noggin.yaml')).rejects.toMatchObject({ code: 'noggin-not-allowed' });
    await expect(store.set('item.titlePrefix', 'none')).rejects.toMatchObject({ code: 'noggin-required' });
    expect(fs.existsSync(file)).toBe(false);
  });

  it('leaves the file and the value alone when canceled before saving', async () => {
    const store = open();
    await expect(store.set('theme', 'dark', undefined, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
    expect(store.get('theme')).toBe('system');
    expect(fs.existsSync(file)).toBe(false);
  });

  it('saves a list setting, rejects a list with non-strings, and sees equal lists as unchanged', async () => {
    const store = open();
    expect(store.get('agentTodos.hiddenStatuses')).toEqual([]);
    await expect(store.set('agentTodos.hiddenStatuses', ['done', 3] as unknown as string[])).rejects.toMatchObject({ code: 'invalid-value' });
    await store.set('agentTodos.hiddenStatuses', ['done', 'paused']);
    expect(open({ watch: false }).get('agentTodos.hiddenStatuses')).toEqual(['done', 'paused']);

    expect(store.get('panes.autoCollapseOnOpen')).toBe(true);
    await store.set('panes.autoCollapseOnOpen', false);
    expect(open({ watch: false }).get('panes.autoCollapseOnOpen')).toBe(false);

    expect(store.get('recents')).toEqual([]);
    await store.set('recents', ['file:///c:/repo/.noggin.yaml', 'https://example.com/sample.yaml']);
    expect(open({ watch: false }).get('recents')).toEqual([
      'file:///c:/repo/.noggin.yaml',
      'https://example.com/sample.yaml',
    ]);

    const saved = (list: string[]) => withSetting(emptySettingsDocument(), 'agentTodos.hiddenStatuses', list, null);
    expect(diffSettingsDocuments(saved(['done']), saved(['done']))).toEqual([]);
    expect(diffSettingsDocuments(saved(['done']), saved(['done', 'paused']))).toEqual([
      { id: 'agentTodos.hiddenStatuses', value: ['done', 'paused'] },
    ]);
  });

  it('saves the IDs a person can work under, and rejects a list with anything else', async () => {
    const store = open();
    const mine = [{ id: 'person:github/583', label: 'priya-s', name: 'Priya Shah' }, { id: 'person:email/priya@example.com' }];
    await store.set('identity.mine', mine);
    expect(open({ watch: false }).get('identity.mine')).toEqual(mine);
    for (const bad of [['person:github/583'], [{ label: 'priya-s' }], [{ id: 'person:github/583', name: 3 }]]) {
      await expect(store.set('identity.mine', bad as unknown as typeof mine)).rejects.toMatchObject({ code: 'invalid-value' });
    }
  });

  it('saves, validates, and diffs structured agent.skills records', async () => {
    const store = open();
    expect(store.get('agent.skills')).toEqual([]);

    const skillA = { name: 'weekly-exec', description: 'Weekly exec digest', scope: 'both' as const, body: 'Summarize the week.' };
    const skillB = { name: 'triage', description: 'Triage item', scope: 'item' as const, body: 'Inspect item.' };

    await expect(store.set('agent.skills', [{ ...skillA, name: 'Bad Name' }])).rejects.toMatchObject({ code: 'invalid-value' });
    await expect(store.set('agent.skills', [skillA, { ...skillA }])).rejects.toMatchObject({ code: 'invalid-value' });
    await expect(store.set('agent.skills', [{ ...skillA, body: '   ' }])).rejects.toMatchObject({ code: 'invalid-value' });

    await expect(store.set('agent.skills', [{ ...skillA, appliesTo: { status: [] } }])).rejects.toMatchObject({ code: 'invalid-value' });
    await expect(store.set('agent.skills', [{ ...skillA, scope: 'noggin', appliesTo: { paused: false } }])).rejects.toMatchObject({ code: 'invalid-value' });

    await store.set('agent.skills', [skillA]);
    expect(open({ watch: false }).get('agent.skills')).toEqual([skillA]);

    const docA = withSetting(emptySettingsDocument(), 'agent.skills', [skillA], null);
    const docASame = withSetting(emptySettingsDocument(), 'agent.skills', [{ ...skillA }], null);
    const docAB = withSetting(emptySettingsDocument(), 'agent.skills', [skillA, skillB], null);
    expect(diffSettingsDocuments(docA, docASame)).toEqual([]);
    expect(diffSettingsDocuments(docA, docAB)).toEqual([{ id: 'agent.skills', value: [skillA, skillB] }]);

    const limited = (waiting: boolean) => withSetting(emptySettingsDocument(), 'agent.skills', [{ ...skillB, appliesTo: { status: ['pending'], waiting } }], null);
    expect(diffSettingsDocuments(limited(false), limited(false))).toEqual([]);
    expect(diffSettingsDocuments(limited(false), limited(true))).toHaveLength(1);
  });

  it('picks up a change another process writes', async () => {
    const watcher = open();
    const seen = new Promise<SettingChange>((resolve) => {
      watcher.onDidChange((change) => resolve(change));
    });
    await open({ watch: false }).set('theme', 'dark');
    expect(await seen).toEqual({ id: 'theme', value: 'dark' });
    expect(watcher.get('theme')).toBe('dark');
  });

  it('reports a corrupt file, uses defaults, and never overwrites it', async () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{ not json');
    const errors: string[] = [];
    const store = open({ onError: (err) => errors.push(err.code) });
    expect(store.get('theme')).toBe('system');
    await vi.waitFor(() => expect(errors).toEqual(['corrupt-settings']));
    await expect(store.set('theme', 'dark')).rejects.toMatchObject({ code: 'corrupt-settings', message: expect.stringMatching(/^NOT saved\. /) });
    expect(fs.readFileSync(file, 'utf8')).toBe('{ not json');
    expect(errors).toEqual(['corrupt-settings']);
  });

  it('keeps showing the last values of an emptied file, and never saves over it', async () => {
    const errors: string[] = [];
    const store = open({ onError: (err) => errors.push(err.message) });
    await store.set('theme', 'dark');
    fs.writeFileSync(file, '');
    await expect(store.set('panes.autoCollapseOnOpen', false)).rejects.toThrow(/^NOT saved\. The file is empty\. Delete it to go back to the default settings\./);
    expect(fs.readFileSync(file, 'utf8')).toBe('');
    await vi.waitFor(() => expect(errors).toEqual([expect.stringMatching(/^The file is empty\./)]));
    expect(store.get('theme')).toBe('dark');
  }, 10_000);

  it('goes back to the defaults when the file is deleted, and can save again', async () => {
    const store = open();
    await store.set('theme', 'dark');
    fs.rmSync(file);
    await vi.waitFor(() => expect(store.get('theme')).toBe('system'), { timeout: 6000 });
    await store.set('panes.autoCollapseOnOpen', false);
    expect(open({ watch: false }).get('theme')).toBe('system');
    expect(open({ watch: false }).get('panes.autoCollapseOnOpen')).toBe(false);
  }, 15_000);

  it('keeps values it does not understand when it writes', async () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({
      format: 'noggin-settings', version: 1,
      global: { 'future.thing': 3 },
      noggins: { 'file:///c:/x/.noggin.yaml': { 'future.other': 'a' } },
    }));
    await open({ watch: false }).set('theme', 'dark');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toMatchObject({
      global: { 'future.thing': 3, theme: 'dark' },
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
