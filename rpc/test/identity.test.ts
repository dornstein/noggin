// identity.* over the wire, and how a RemoteNoggin fills in who made a change.

import { describe, it, expect, vi } from 'vitest';
import { createBrowserSettingsStore } from '@noggin/settings/browser';

import { createMemoryTransportPair } from '../src/transports/memory.ts';
import { RpcClient } from '../src/client.ts';
import { createNogginRpcServer, type IdentityLookup } from '../src/server-adapter.ts';
import { createRemoteSettings } from '../src/remote-settings.ts';
import { openRemoteNoggin } from '../src/open-remote-noggin.ts';
import { memoryStorage } from './helpers.ts';

const me = { id: 'person:email/me@example.com', label: 'me@example.com', name: 'Me' };
const work = { id: 'person:github/42', label: 'octocat' };

function connect(withIdentity = true) {
  const settings = createBrowserSettingsStore({ storage: memoryStorage() });
  const recognize = vi.fn(async () => {});
  const identity: IdentityLookup = {
    current: async (location) => (settings.get('identity.current', location) === work.id ? work : me),
    find: async (_location, source) => (source === 'github' ? [work] : []),
    recognize,
  };
  const { a, b } = createMemoryTransportPair();
  const server = createNogginRpcServer({ transport: a, settings, ...(withIdentity ? { identity } : {}) });
  const client = new RpcClient(b);
  const remoteSettings = createRemoteSettings(client);
  return {
    client, recognize, remoteSettings,
    dispose: async () => { remoteSettings.dispose(); client.dispose(); await server.dispose(); },
  };
}

describe('identity over noggin-rpc', () => {
  it('saves changes under the person, and follows them when they pick another ID', async () => {
    const { client, recognize, remoteSettings, dispose } = connect();
    const noggin = await openRemoteNoggin({ client, location: 'memory://identity-follow' });

    await noggin.add({ title: 'one' });
    expect(noggin.collaborators).toMatchObject([{ id: me.id, name: 'Me' }]);

    await remoteSettings.set('identity.current', work.id, noggin.location);
    await noggin.add({ title: 'two' });
    await noggin.add({ title: 'three', by: 'agent:test' });
    expect(noggin.roots.map((item) => 'createdBy' in item && item.createdBy)).toEqual([me.id, work.id, 'agent:test']);

    await noggin.replaceCollaborator({ from: me.id, to: work.id });
    expect(noggin.collaborators.map((c) => c.id)).toEqual([work.id, 'agent:test']);
    expect(recognize).toHaveBeenCalledWith(noggin.location, []);
    await noggin.dispose();
    await dispose();
  });

  it('finds the IDs in one place', async () => {
    const { client, dispose } = connect();
    expect(await client.request('identity.find', { noggin: 'memory://x', source: 'github' })).toEqual({ people: [work] });
    await dispose();
  });

  it('needs `by` when the server can\'t say who the person is', async () => {
    const { client, dispose } = connect(false);
    const noggin = await openRemoteNoggin({ client, location: 'memory://identity-none' });
    await expect(noggin.add({ title: 'x' })).rejects.toMatchObject({ code: 'by-required' });
    await noggin.add({ title: 'x', by: 'agent:test' });
    await noggin.dispose();
    await dispose();
  });
});
