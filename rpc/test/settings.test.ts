// settings.* over the wire: createNogginRpcServer({ settings }) on one
// end, createRemoteSettings(client) on the other.

import { describe, it, expect, vi } from 'vitest';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import type { SettingChange, SettingsStore } from '@noggin/settings';

import { createMemoryTransportPair } from '../src/transports/memory.ts';
import { RpcClient } from '../src/client.ts';
import { createNogginRpcServer } from '../src/server-adapter.ts';
import { createRemoteSettings } from '../src/remote-settings.ts';

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => { data.delete(k); },
    setItem: (k, v) => { data.set(k, String(v)); },
  };
}

function connect(settings?: SettingsStore) {
  const { a, b } = createMemoryTransportPair();
  const server = createNogginRpcServer({ transport: a, settings });
  const client = new RpcClient(b);
  const remote = createRemoteSettings(client);
  return {
    remote,
    dispose: async () => { remote.dispose(); client.dispose(); await server.dispose(); },
  };
}

const stored = (values: Record<string, unknown>) => JSON.stringify({
  format: 'noggin-settings', version: 1, global: values, noggins: {},
});

describe('settings over noggin-rpc', () => {
  it('loads the server values and reports them as a change', async () => {
    const storage = memoryStorage({ 'noggin.settings': stored({ 'tree.show': 'none' }) });
    const { remote, dispose } = connect(createBrowserSettingsStore({ storage }));
    const changes: SettingChange[] = [];
    remote.onDidChange((c) => changes.push(c));

    expect(remote.get('tree.show')).toBe('path');
    await vi.waitFor(() => expect(remote.get('tree.show')).toBe('none'));
    expect(changes).toEqual([{ id: 'tree.show', value: 'none' }]);
    await dispose();
  });

  it('writes through to the server store and reaches other clients', async () => {
    const storage = memoryStorage();
    const store = createBrowserSettingsStore({ storage });
    const one = connect(store);
    const two = connect(store);
    const seen: SettingChange[] = [];
    two.remote.onDidChange((c) => seen.push(c));

    await one.remote.set('tree.show', 'none');
    expect(one.remote.get('tree.show')).toBe('none');
    expect(JSON.parse(storage.getItem('noggin.settings')!).global).toEqual({ 'tree.show': 'none' });
    await vi.waitFor(() => expect(two.remote.get('tree.show')).toBe('none'));
    expect(seen).toEqual([{ id: 'tree.show', value: 'none' }]);
    await one.dispose();
    await two.dispose();
  });

  it('validates before sending', async () => {
    const { remote, dispose } = connect(createBrowserSettingsStore({ storage: memoryStorage() }));
    expect(() => remote.get('nope' as never)).toThrow(expect.objectContaining({ code: 'unknown-setting' }));
    await expect(remote.set('tree.show', 3 as never)).rejects.toMatchObject({ code: 'invalid-value' });
    await expect(remote.set('tree.show', 'none', 'file:///x.yaml' as never)).rejects.toMatchObject({ code: 'noggin-not-allowed' });
    expect(remote.get('tree.show')).toBe('path');
    await dispose();
  });

  it('keeps a local value when the server has no settings store', async () => {
    const { remote, dispose } = connect();
    await expect(remote.set('tree.show', 'none')).rejects.toMatchObject({ code: 'not-implemented' });
    expect(remote.get('tree.show')).toBe('none');
    await dispose();
  });
});
