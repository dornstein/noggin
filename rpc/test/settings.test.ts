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
    const storage = memoryStorage({ 'noggin.settings': stored({ theme: 'dark' }) });
    const { remote, dispose } = connect(createBrowserSettingsStore({ storage }));
    const changes: SettingChange[] = [];
    remote.onDidChange((c) => changes.push(c));

    expect(remote.get('theme')).toBe('system');
    await vi.waitFor(() => expect(remote.get('theme')).toBe('dark'));
    expect(changes).toEqual([{ id: 'theme', value: 'dark' }]);
    await dispose();
  });

  it('writes through to the server store and reaches other clients', async () => {
    const storage = memoryStorage();
    const store = createBrowserSettingsStore({ storage });
    const one = connect(store);
    const two = connect(store);
    const seen: SettingChange[] = [];
    two.remote.onDidChange((c) => seen.push(c));

    await one.remote.set('theme', 'dark');
    expect(one.remote.get('theme')).toBe('dark');
    expect(JSON.parse(storage.getItem('noggin.settings')!).global).toEqual({ theme: 'dark' });
    await vi.waitFor(() => expect(two.remote.get('theme')).toBe('dark'));
    expect(seen).toEqual([{ id: 'theme', value: 'dark' }]);
    await one.dispose();
    await two.dispose();
  });

  it('validates before sending', async () => {
    const { remote, dispose } = connect(createBrowserSettingsStore({ storage: memoryStorage() }));
    expect(() => remote.get('nope' as never)).toThrow(expect.objectContaining({ code: 'unknown-setting' }));
    await expect(remote.set('theme', 3 as never)).rejects.toMatchObject({ code: 'invalid-value' });
    await expect(remote.set('theme', 'dark', 'file:///x.yaml' as never)).rejects.toMatchObject({ code: 'noggin-not-allowed' });
    await expect(remote.set('item.titlePrefix', 'none')).rejects.toMatchObject({ code: 'noggin-required' });
    expect(remote.get('theme')).toBe('system');
    await dispose();
  });

  it('puts the old value back when a save is canceled', async () => {
    const { remote, dispose } = connect({
      ...createBrowserSettingsStore({ storage: memoryStorage() }),
      set: async (_id, _value, _noggin, opts) => {
        const signal = opts!.signal!;
        signal.throwIfAborted();
        await new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
      },
    });
    const canceling = new AbortController();
    const saving = remote.set('theme', 'dark', undefined, { signal: canceling.signal });
    expect(remote.get('theme')).toBe('dark');
    canceling.abort();
    await expect(saving).rejects.toMatchObject({ code: 'rpc.canceled' });
    expect(remote.get('theme')).toBe('system');
    await dispose();
  });

  it('keeps a local value when the server has no settings store', async () => {
    const { remote, dispose } = connect();
    await expect(remote.set('theme', 'dark')).rejects.toMatchObject({ code: 'not-implemented' });
    expect(remote.get('theme')).toBe('dark');
    await dispose();
  });
});
