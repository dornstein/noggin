// RemoteNoggin multi-session concurrency behavioral tests (TDD foundation).
//
// Models a UI client (`RemoteNoggin` — Canvas, Desktop, VS Code webview)
// making optimistic edits while 1–4 other sessions concurrently mutate the
// same noggin on the server.
//
// Uses a real `createNogginRpcServer`, real `RemoteNoggin`, real `@noggin/engine`
// shared noggin, and a deterministic gateable `MemoryTransport` that holds
// client→server `verb.*` requests in flight while letting server→client
// `noggin.changed` notifications arrive immediately.

import { describe, it, expect } from 'vitest';
import '@noggin/engine/providers/memory';

import { openNoggin, verbs, type Entry, type Item, type NogginStore } from '@noggin/engine';
import { RpcClient } from '../src/client.ts';
import type { RpcMessage } from '../src/envelope.ts';
import { createNogginRpcServer } from '../src/server-adapter.ts';
import { openRemoteNoggin } from '../src/open-remote-noggin.ts';
import type { RemoteNoggin } from '../src/remote-noggin.ts';
import { createMemoryTransportPair } from '../src/transports/memory.ts';
import type { Transport } from '../src/transport.ts';

interface Gate {
  /** Hold all subsequent client→server `verb.*` requests until `release()` or `releaseNext()`. */
  holdVerbs(): void;
  /** Release the oldest held verb request. */
  releaseNext(): void;
  /** Release all held verb requests and resume immediate pass-through. */
  releaseAll(): void;
  /** Number of verb requests currently held in transit. */
  readonly heldCount: number;
}

interface Harness {
  remote: RemoteNoggin;
  /** Independent handle to the same server-side noggin, representing another session. */
  peer: NogginStore;
  gate: Gate;
  dispose: () => Promise<void>;
}

/**
 * Wrap a client-side Transport so outgoing `verb.*` requests can be paused
 * deterministically while incoming `noggin.changed` notifications still flow.
 */
function withVerbGate(transport: Transport): { gated: Transport; gate: Gate } {
  let holding = false;
  const held: RpcMessage[] = [];
  const originalSend = transport.send.bind(transport);

  const gated: Transport = {
    send(msg: RpcMessage) {
      if (holding && msg.type === 'request' && msg.method.startsWith('verb.')) {
        held.push(msg);
        return;
      }
      originalSend(msg);
    },
    onMessage: (h) => transport.onMessage(h),
    onDisconnect: (h) => transport.onDisconnect(h),
    close: () => transport.close(),
  };

  const gate: Gate = {
    holdVerbs() { holding = true; },
    releaseNext() {
      const next = held.shift();
      if (next) originalSend(next);
    },
    releaseAll() {
      holding = false;
      while (held.length > 0) originalSend(held.shift()!);
    },
    get heldCount() { return held.length; },
  };

  return { gated, gate };
}

let seq = 0;

async function makeMultiSessionHarness(): Promise<Harness> {
  const location = `memory://rpc-concur-${++seq}`;
  // Server and peer both open the same `memory://` URL so `openNoggin`
  // deduplicates them onto one shared backing noggin — mirroring two sessions
  // sharing one `.noggin.yaml` where peer writes fire `onDidChange` on the server.
  const peer = await openNoggin(location);
  const { a, b } = createMemoryTransportPair();
  const { gated, gate } = withVerbGate(b);

  const server = createNogginRpcServer({ transport: a });
  const client = new RpcClient(gated);
  const remote = await openRemoteNoggin({ client, location, by: 'user' });

  return {
    remote,
    peer,
    gate,
    dispose: async () => {
      gate.releaseAll();
      await remote.dispose();
      client.dispose();
      await server.dispose();
      await peer.dispose();
    },
  };
}

/** Wait a few macrotask ticks so queued notifications / optimistic rebuilds settle. */
const flush = () => new Promise<void>((r) => setTimeout(r, 20));

const titlesOf = (items: readonly Entry[]) => items.map((i) => ('title' in i ? i.title : undefined));

// ── Tests ────────────────────────────────────────────────────────────

describe('RemoteNoggin — optimistic queue vs interleaved external session changes', () => {
  it('external change arriving while 1 optimistic edit is in flight preserves the optimistic edit', async () => {
    const h = await makeMultiSessionHarness();
    try {
      const added = await verbs.add(h.peer, { by: 'agent:s1', title: 'Original A' });
      const keyA = added.targetKey!;
      await flush();
      expect(titlesOf(h.remote.items)).toEqual(['Original A']);

      // Pause client→server verb RPCs, then start an optimistic rename.
      h.gate.holdVerbs();
      const editPromise = h.remote.edit({ key: keyA, title: 'User renamed A' });
      await flush();

      expect(h.gate.heldCount).toBe(1);
      expect(titlesOf(h.remote.items)).toEqual(['User renamed A']);

      // While User's RPC is still in flight, Session 2 adds a new item!
      // The server broadcasts `noggin.changed` to the client.
      await verbs.add(h.peer, { by: 'agent:s2', title: 'From Session 2' });
      await flush();

      // CRITICAL CONTRACT: the external notification must NOT pop User's
      // still-unconfirmed pending edit! User must see BOTH their optimistic
      // edit AND Session 2's new item without flicker/vanishing.
      expect(titlesOf(h.remote.items)).toEqual(['User renamed A', 'From Session 2']);

      // Release User's RPC and verify final converged state.
      h.gate.releaseAll();
      await editPromise;
      await flush();
      expect(titlesOf(h.remote.items)).toEqual(['User renamed A', 'From Session 2']);
    } finally {
      await h.dispose();
    }
  });

  it('no-op edit followed by an add does not double-replay the add when the server confirms it', async () => {
    const h = await makeMultiSessionHarness();
    try {
      const keyA = (await verbs.add(h.peer, { by: 'agent:s1', title: 'A' })).targetKey!;
      await flush();

      h.gate.holdVerbs();
      // 1st op is a no-op (already pending -> server emits no noggin.changed);
      // 2nd op adds a new item (server emits noggin.changed containing it).
      const pNoop = h.remote.edit({ key: keyA, status: 'pending' });
      const pAdd = h.remote.add({ title: 'Created once' });
      await flush();

      const seenCounts: number[] = [];
      const sub = h.remote.onDidChange(() => {
        seenCounts.push(h.remote.items.filter((i) => (i as Item).title === 'Created once').length);
      });

      // Release only the no-op first, then the add.
      h.gate.releaseAll();
      await Promise.all([pNoop, pAdd]);
      await flush();
      sub.dispose();

      // The UI must never transiently show duplicate copies of "Created once"
      // because `pAdd`'s notification popped `pNoop` and replayed `pAdd` on top.
      expect(seenCounts.every((c) => c <= 1), `saw transient duplicate counts: ${JSON.stringify(seenCounts)}`).toBe(true);
      expect(titlesOf(h.remote.items)).toEqual(['A', 'Created once']);
    } finally {
      await h.dispose();
    }
  });

  it('optimistic edit by key survives external sibling prepend and lands on the right item', async () => {
    const h = await makeMultiSessionHarness();
    try {
      const keyA = (await verbs.add(h.peer, { by: 'agent:s1', title: 'Alpha' })).targetKey!;
      const keyB = (await verbs.add(h.peer, { by: 'agent:s1', title: 'Beta' })).targetKey!;
      await flush();

      h.gate.holdVerbs();
      const editPromise = h.remote.edit({ key: keyB, title: 'Beta-local' });
      await flush();

      // External session prepends Zero before Alpha (shifting Beta 2→3).
      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: keyA },
      });
      await flush();

      // Rebase must replay the key-addressed optimistic edit onto Beta, not Alpha!
      expect(titlesOf(h.remote.items)).toEqual(['Zero', 'Alpha', 'Beta-local']);

      h.gate.releaseAll();
      await editPromise;
      await flush();
      expect(titlesOf(h.remote.items)).toEqual(['Zero', 'Alpha', 'Beta-local']);
    } finally {
      await h.dispose();
    }
  });

  it('multiple external changes arriving while 2 optimistic edits are queued preserve both local edits', async () => {
    const h = await makeMultiSessionHarness();
    try {
      const keyA = (await verbs.add(h.peer, { by: 'agent:s1', title: 'A' })).targetKey!;
      const keyB = (await verbs.add(h.peer, { by: 'agent:s1', title: 'B' })).targetKey!;
      await flush();

      h.gate.holdVerbs();
      const p1 = h.remote.edit({ key: keyA, title: 'A-local' });
      const p2 = h.remote.edit({ key: keyB, title: 'B-local' });
      await flush();
      expect(h.gate.heldCount).toBe(2);

      // Two other sessions both mutate the noggin while both of User's RPCs are still held.
      await verbs.add(h.peer, { by: 'agent:s2', title: 'Peer 1' });
      await verbs.add(h.peer, { by: 'agent:s3', title: 'Peer 2' });
      await flush();

      expect(titlesOf(h.remote.items)).toEqual(['A-local', 'B-local', 'Peer 1', 'Peer 2']);

      h.gate.releaseAll();
      await Promise.all([p1, p2]);
      await flush();
      expect(titlesOf(h.remote.items)).toEqual(['A-local', 'B-local', 'Peer 1', 'Peer 2']);
    } finally {
      await h.dispose();
    }
  });

  it('external change arriving during an optimistic add does not drop the pending add before confirmation', async () => {
    const h = await makeMultiSessionHarness();
    try {
      h.gate.holdVerbs();
      const addPromise = h.remote.add({ title: 'User quick-add' });
      await flush();
      expect(titlesOf(h.remote.items)).toEqual(['User quick-add']);

      // External session adds an item while User's add is still in flight.
      await verbs.add(h.peer, { by: 'agent:s2', title: 'Agent item' });
      await flush();

      // Both items must remain visible immediately after the external snapshot lands.
      expect(titlesOf(h.remote.items).sort()).toEqual(['Agent item', 'User quick-add']);

      h.gate.releaseAll();
      await addPromise;
      await flush();
      expect(titlesOf(h.remote.items).sort()).toEqual(['Agent item', 'User quick-add']);
    } finally {
      await h.dispose();
    }
  });

  it('external invalidation rolls back only the rejected optimistic edit while keeping peer changes', async () => {
    const h = await makeMultiSessionHarness();
    try {
      const parentKey = (await verbs.add(h.peer, { by: 'user', title: 'Parent' })).targetKey!;
      await flush();

      h.gate.holdVerbs();
      // User optimistically closes Parent (currently a leaf).
      const donePromise = h.remote.done({ key: parentKey });
      await flush();
      expect((h.remote.findByKey(parentKey) as Item).status).toBe('done');

      // Before User's RPC lands, Session 2 adds an open child under Parent.
      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Blocking child',
        placement: { kind: 'into', anchor: parentKey },
      });
      await flush();

      // Now release User's `done` RPC: server rejects with open-descendants.
      h.gate.releaseAll();
      await expect(donePromise).rejects.toMatchObject({ code: 'open-descendants' });
      await flush();

      expect((h.remote.findByKey(parentKey) as Item).status).toBe('pending');
      expect(titlesOf(h.remote.items)).toEqual(['Parent', 'Blocking child']);
    } finally {
      await h.dispose();
    }
  });

  it('5 RemoteNoggin clients concurrently mutating the same noggin converge with zero lost edits', async () => {
    const location = `memory://rpc-five-clients-${++seq}`;
    const clients: Array<{ remote: RemoteNoggin; dispose: () => Promise<void> }> = [];
    try {
      for (let i = 0; i < 5; i++) {
        const { a, b } = createMemoryTransportPair();
        const server = createNogginRpcServer({ transport: a });
        const client = new RpcClient(b);
        const remote = await openRemoteNoggin({ client, location, by: `user-${i + 1}` });
        clients.push({
          remote,
          dispose: async () => {
            await remote.dispose();
            client.dispose();
            await server.dispose();
          },
        });
      }

      await Promise.all(
        clients.flatMap((c, i) => [
          c.remote.add({ title: `c${i + 1}-first` }),
          c.remote.add({ title: `c${i + 1}-second` }),
        ]),
      );
      await flush();

      const expected = Array.from({ length: 5 }, (_, i) => [`c${i + 1}-first`, `c${i + 1}-second`]).flat().sort();
      for (const c of clients) {
        expect(titlesOf(c.remote.items).sort()).toEqual(expected);
      }
    } finally {
      for (const c of clients) await c.dispose();
    }
  });
});
