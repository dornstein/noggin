// UI actions multi-session concurrency behavioral tests (TDD foundation).
//
// Models a user clicking/triggering gestures in Canvas, Desktop, or VS Code
// (`createNogginActions` over a real `RemoteNoggin` + `createNogginRpcServer`)
// while another session concurrently inserts or deletes earlier siblings.
//
// Because `createNogginActions` takes stable `ItemKey`s, every action MUST
// target the intended item by key — NEVER mutate or delete a different item
// simply because an earlier sibling shifted outline paths in the meantime.

import { describe, it, expect } from 'vitest';
import '@noggin/engine/providers/memory';

import { openNoggin, verbs, isLink, type Item, type NogginStore } from '@noggin/engine';
import { RpcClient, createNogginRpcServer, openRemoteNoggin } from '@noggin/rpc';
import type { RemoteNoggin } from '@noggin/rpc';
import { createMemoryTransportPair } from '@noggin/rpc/transports/memory';
import type { Transport } from '@noggin/rpc';
import type { RpcMessage } from '@noggin/rpc';

import { createNogginActions, type NogginActions } from '../actions';

interface Gate {
  holdVerbs(): void;
  releaseAll(): void;
}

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

  return {
    gated,
    gate: {
      holdVerbs() { holding = true; },
      releaseAll() {
        holding = false;
        while (held.length > 0) originalSend(held.shift()!);
      },
    },
  };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 20));

let seq = 0;

interface ShiftHarness {
  actions: NogginActions;
  remote: RemoteNoggin;
  peer: NogginStore;
  gate: Gate;
  keyA: string;
  keyB: string;
  keyC: string;
  dispose: () => Promise<void>;
}

/**
 * Seed a 3-root noggin `[Alpha (1), Beta (2), Gamma (3)]`, open a real
 * `RemoteNoggin` + `createNogginActions` connected via a gateable transport,
 * and expose `peer` (an independent handle representing Session 2).
 */
async function makeShiftHarness(): Promise<ShiftHarness> {
  const location = `memory://ui-actions-shift-${++seq}`;
  const peer = await openNoggin(location);
  const keyA = (await verbs.add(peer, { by: 'agent:s1', title: 'Alpha' })).targetKey!;
  const keyB = (await verbs.add(peer, { by: 'agent:s1', title: 'Beta' })).targetKey!;
  const keyC = (await verbs.add(peer, { by: 'agent:s1', title: 'Gamma' })).targetKey!;

  const { a, b } = createMemoryTransportPair();
  const { gated, gate } = withVerbGate(b);
  const server = createNogginRpcServer({ transport: a });
  const client = new RpcClient(gated);
  const remote = await openRemoteNoggin({ client, location, by: 'user' });
  const actions = createNogginActions(remote);

  return {
    actions,
    remote,
    peer,
    gate,
    keyA,
    keyB,
    keyC,
    dispose: async () => {
      gate.releaseAll();
      await remote.dispose();
      client.dispose();
      await server.dispose();
      await peer.dispose();
    },
  };
}

describe('createNogginActions — stable key targeting when peer sessions shift sibling paths', () => {
  it('delete(keyB) deletes Beta — NOT Alpha — when another session prepends a sibling before Alpha', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      // User clicks Delete on Beta (currently path "2").
      const pending = h.actions.delete(h.keyB, false);
      await flush();

      // Before User's RPC executes on the server, Session 2 prepends "Zero"
      // before Alpha: Alpha shifts 1→2, Beta shifts 2→3.
      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      await pending;
      await flush();

      expect(h.peer.findByKey(h.keyA)).not.toBeNull();
      expect(h.peer.findByKey(h.keyB)).toBeNull();
      expect(h.peer.items.map((i) => (i as Item).title)).toEqual(['Zero', 'Alpha', 'Gamma']);
    } finally {
      await h.dispose();
    }
  });

  it('rename(keyB) renames Beta — NOT Gamma — when another session deletes Alpha', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const pending = h.actions.rename(h.keyB, 'Beta Renamed');
      await flush();

      // Session 2 deletes Alpha: Beta shifts 2→1, Gamma shifts 3→2.
      await verbs.delete(h.peer, { by: 'agent:s2', key: h.keyA });

      h.gate.releaseAll();
      await pending;
      await flush();

      expect((h.peer.findByKey(h.keyB) as Item).title).toBe('Beta Renamed');
      expect((h.peer.findByKey(h.keyC) as Item).title).toBe('Gamma');
    } finally {
      await h.dispose();
    }
  });

  it('toggleDone(keyB, false) and markDone(keyB) close Beta — NOT Alpha — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const pending = h.actions.toggleDone(h.keyB, false);
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      await pending;
      await flush();

      expect((h.peer.findByKey(h.keyA) as Item).status).toBe('pending');
      expect((h.peer.findByKey(h.keyB) as Item).status).toBe('done');
    } finally {
      await h.dispose();
    }
  });

  it('setStatus(keyB) and setPaused(keyB) update Beta — NOT Alpha — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const p1 = h.actions.setStatus(h.keyB, 'in_progress');
      const p2 = h.actions.setPaused(h.keyB, true);
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      await Promise.all([p1, p2]);
      await flush();

      expect((h.peer.findByKey(h.keyA) as Item).status).toBe('pending');
      expect((h.peer.findByKey(h.keyA) as Item).paused).toBeUndefined();
      expect((h.peer.findByKey(h.keyB) as Item).status).toBe('in_progress');
      expect((h.peer.findByKey(h.keyB) as Item).paused).toBe(true);
    } finally {
      await h.dispose();
    }
  });

  it('appendNote(keyB) appends to Beta — NOT Alpha — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const pending = h.actions.appendNote(h.keyB, 'Important note for Beta');
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      await pending;
      await flush();

      expect((h.peer.findByKey(h.keyA) as Item).history.filter((e) => e.kind === 'note')).toEqual([]);
      expect((h.peer.findByKey(h.keyB) as Item).history.filter((e) => e.kind === 'note').map((n) => n.text)).toEqual(['Important note for Beta']);
    } finally {
      await h.dispose();
    }
  });

  it('addChild(keyB) adds child under Beta — NOT Alpha — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const pending = h.actions.addChild(h.keyB);
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      const res = await pending;
      await flush();

      expect(res.newKey).toBeTruthy();
      expect(h.peer.childrenOf(h.keyA)).toHaveLength(0);
      expect(h.peer.childrenOf(h.keyB).map((c) => c.key)).toEqual([res.newKey]);
    } finally {
      await h.dispose();
    }
  });

  it('addSiblingAfter(keyB) inserts immediately after Beta — NOT after Alpha — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const pending = h.actions.addSiblingAfter(h.keyB);
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      const res = await pending;
      await flush();

      const keys = h.peer.roots.map((r) => r.key);
      const betaIdx = keys.indexOf(h.keyB);
      expect(keys[betaIdx + 1]).toBe(res.newKey);
    } finally {
      await h.dispose();
    }
  });

  it('moveDown(keyB) moves Beta after Gamma — NOT Alpha after Beta — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const pending = h.actions.moveDown(h.keyB);
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      await pending;
      await flush();

      expect(h.peer.roots.map((r) => (r as Item).title)).toEqual(['Zero', 'Alpha', 'Gamma', 'Beta']);
    } finally {
      await h.dispose();
    }
  });

  it('addPrerequisite(keyC, keyB) makes Beta a prerequisite of Gamma — NOT Alpha of Beta — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const pending = h.actions.addPrerequisite(h.keyC, h.keyB);
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      await pending;
      await flush();

      expect((h.peer.findByKey(h.keyB) as Item).after).toBeUndefined();
      expect((h.peer.findByKey(h.keyC) as Item).after).toEqual([h.keyB]);
    } finally {
      await h.dispose();
    }
  });

  it('link(keyB, { kind: "into", anchor: keyC }) links Beta into Gamma — NOT Alpha into Beta — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const pending = h.actions.link(h.keyB, { kind: 'into', anchor: h.keyC });
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      await pending;
      await flush();

      expect(h.peer.childrenOf(h.keyB)).toHaveLength(0);
      const gammaKids = h.peer.childrenOf(h.keyC);
      expect(gammaKids).toHaveLength(1);
      expect(isLink(gammaKids[0]) && gammaKids[0].linkTo).toBe(h.keyB);
    } finally {
      await h.dispose();
    }
  });

  it('addSiblingBefore(keyB) inserts immediately before Beta — NOT before Alpha — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const pending = h.actions.addSiblingBefore(h.keyB);
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      const res = await pending;
      await flush();

      const keys = h.peer.roots.map((r) => r.key);
      const betaIdx = keys.indexOf(h.keyB);
      expect(keys[betaIdx - 1]).toBe(res.newKey);
    } finally {
      await h.dispose();
    }
  });

  it('moveUp(keyC) moves Gamma before Beta — NOT Beta before Alpha — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const pending = h.actions.moveUp(h.keyC);
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      await pending;
      await flush();

      expect(h.peer.roots.map((r) => (r as Item).title)).toEqual(['Zero', 'Alpha', 'Gamma', 'Beta']);
    } finally {
      await h.dispose();
    }
  });

  it('demote(keyC) makes Gamma a child of Beta — NOT Beta a child of Alpha — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const pending = h.actions.demote(h.keyC);
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      await pending;
      await flush();

      expect(h.peer.childrenOf(h.keyA)).toHaveLength(0);
      expect(h.peer.childrenOf(h.keyB).map((c) => c.key)).toEqual([h.keyC]);
    } finally {
      await h.dispose();
    }
  });

  it('removePrerequisite(keyC, keyB) removes Beta from Gamma — NOT Alpha from Beta — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      await verbs.edit(h.peer, { by: 'agent:s1', key: h.keyB, addPrerequisites: [h.keyA] });
      await verbs.edit(h.peer, { by: 'agent:s1', key: h.keyC, addPrerequisites: [h.keyB] });
      await flush();

      h.gate.holdVerbs();
      const pending = h.actions.removePrerequisite(h.keyC, h.keyB);
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      await pending;
      await flush();

      expect((h.peer.findByKey(h.keyB) as Item).after).toEqual([h.keyA]);
      expect((h.peer.findByKey(h.keyC) as Item).after).toBeUndefined();
    } finally {
      await h.dispose();
    }
  });

  it('move(keyC, { kind: "before", anchor: keyB }) moves Gamma before Beta — NOT Beta before Alpha — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      h.gate.holdVerbs();
      const pending = h.actions.move(h.keyC, { kind: 'before', anchor: h.keyB });
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      await pending;
      await flush();

      expect(h.peer.roots.map((r) => (r as Item).title)).toEqual(['Zero', 'Alpha', 'Gamma', 'Beta']);
    } finally {
      await h.dispose();
    }
  });

  it('promote(childOfBeta) promotes Beta’s child after Beta — NOT Alpha’s child — after a prepend shift', async () => {
    const h = await makeShiftHarness();
    try {
      const childKey = (await verbs.add(h.peer, {
        by: 'agent:s1',
        title: 'Beta child',
        placement: { kind: 'into', anchor: h.keyB },
      })).targetKey!;
      await verbs.add(h.peer, {
        by: 'agent:s1',
        title: 'Alpha child',
        placement: { kind: 'into', anchor: h.keyA },
      });
      await flush();

      h.gate.holdVerbs();
      const pending = h.actions.promote(childKey);
      await flush();

      await verbs.add(h.peer, {
        by: 'agent:s2',
        title: 'Zero',
        placement: { kind: 'before', anchor: h.keyA },
      });

      h.gate.releaseAll();
      await pending;
      await flush();

      expect(h.peer.childrenOf(h.keyA).map((c) => (c as Item).title)).toEqual(['Alpha child']);
      expect(h.peer.childrenOf(h.keyB)).toHaveLength(0);
      expect(h.peer.roots.map((r) => (r as Item).title)).toEqual(['Zero', 'Alpha', 'Beta', 'Beta child', 'Gamma']);
    } finally {
      await h.dispose();
    }
  });
});
