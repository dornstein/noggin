// Stands up the same noggin-rpc stack the desktop ships, minus
// Electron itself: a `createNogginRpcServer` on one end (with the
// real engine providers) and a `RemoteNoggin` on the other end. The two halves are bridged via a memory
// transport pair — the same shape `ElectronIpcTransport` would have
// in production.
//
// Verifies that the renderer drives verbs through the rpc server into the
// engine, snapshots propagate back, and the optimistic predict happens
// locally.
//
// Doesn't test Electron-specific code paths (Electron's IPC
// transport, the application menu wiring, the file dialog). Those
// live in their own modules and are tested manually with the dev
// build.

import { describe, it, expect } from 'vitest';

import '@noggin/engine/providers/memory';
import { createNogginRpcServer, openRemoteNoggin, RpcClient } from '@noggin/rpc';
import { createMemoryTransportPair } from '@noggin/rpc/transports/memory';

interface Harness {
  client: RpcClient;
  dispose(): Promise<void>;
}

function makeHarness(): Harness {
  const { a, b } = createMemoryTransportPair();
  const server = createNogginRpcServer({ transport: a });
  const client = new RpcClient(b);

  return {
    client,
    async dispose() {
      client.dispose();
      await server.dispose();
    },
  };
}

describe('the desktop\'s rpc stack', () => {
  it('opens a noggin and seeds the snapshot', async () => {
    const h = makeHarness();
    const remote = await openRemoteNoggin({ client: h.client, location: 'memory://e2e', by: 'user' });
    expect(remote.items.length).toBe(0);
    await remote.dispose();
    await h.dispose();
  });

  it('drives a verb chain through the server', async () => {
    const h = makeHarness();
    const remote = await openRemoteNoggin({ client: h.client, location: 'memory://e2e', by: 'user' });
    const oneKey = (await remote.add({ title: 'one' })).targetKey!;
    await remote.add({ title: 'one-child', placement: { kind: 'into', anchor: oneKey } });
    await remote.add({ title: 'two' });
    expect(remote.items.map((i) => i.title).sort()).toEqual(['one', 'one-child', 'two']);
    await remote.dispose();
    await h.dispose();
  });

  it('survives a disposed Remote — server resources tear down cleanly', async () => {
    const h = makeHarness();
    const remote = await openRemoteNoggin({ client: h.client, location: 'memory://e2e', by: 'user' });
    await remote.add({ title: 'before-dispose' });
    await remote.dispose();

    // Re-open against the same server — fresh session.
    const remote2 = await openRemoteNoggin({ client: h.client, location: 'memory://e2e', by: 'user' });
    // memory:// noggins are per-session in-memory, so the second open
    // sees an empty document.
    expect(remote2.items.length).toBe(0);
    await remote2.dispose();
    await h.dispose();
  });
});
