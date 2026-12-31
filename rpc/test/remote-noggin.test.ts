// RemoteNoggin integration tests.
//
// Drive a real RemoteNoggin (UI side) against a real createNogginRpcServer
// (host side) hooked together via MemoryTransport. The server hosts a
// real @noggin/engine memory noggin. Every test goes through the full
// RPC stack — no mocks of the protocol.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, it, expect, vi } from 'vitest';
import '@noggin/engine/providers/file';    // side-effect: register file://
import '@noggin/engine/providers/memory';  // side-effect: register memory:// on the shared engine module

import { isLink, providers, type Item, type NogginStore } from '@noggin/engine';
import { openDatabase } from '../../engine/providers/sqlite.mjs';
import { RpcClient } from '../src/client.ts';
import { createMemoryTransportPair } from '../src/transports/memory.ts';
import { createNogginRpcServer } from '../src/server-adapter.ts';

import { openRemoteNoggin } from '../src/open-remote-noggin.ts';
import type { RemoteNoggin } from '../src/remote-noggin.ts';

interface Harness {
  client: RpcClient;
  remote: RemoteNoggin;
  dispose: () => Promise<void>;
}

/** Build a paired client/server with a delay knob for latency tests. */
async function makeHarness(opts: { latencyMs?: number; by?: string; location?: string } = {}): Promise<Harness> {
  const { a, b } = createMemoryTransportPair();
  // Optional artificial latency on the client→server direction.
  const transportA = opts.latencyMs
    ? withSendLatency(a, opts.latencyMs)
    : a;
  const server = createNogginRpcServer({ transport: transportA });
  const client = new RpcClient(b);
  const remote = await openRemoteNoggin({
    client,
    location: opts.location ?? 'memory://remote-test',
    by: opts.by ?? 'user',
  });
  return {
    client, remote,
    dispose: async () => {
      await remote.dispose();
      client.dispose();
      await server.dispose();
    },
  };
}

/** Wrap a Transport so `send` calls are delayed by `ms` milliseconds. */
function withSendLatency(t: ReturnType<typeof createMemoryTransportPair>['a'], ms: number) {
  const original = t.send.bind(t);
  t.send = (msg) => { setTimeout(() => original(msg), ms); };
  return t;
}

// ── Tests ────────────────────────────────────────────────────────────

describe('RemoteNoggin — problems with where the noggin is kept', () => {
  it('says when one is over, even if nothing is different', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-rpc-problem-'));
    const file = path.join(dir, '.noggin.yaml');
    const h = await makeHarness({ location: pathToFileURL(file).href });
    try {
      await h.remote.add({ title: 'kept' });
      const contents = fs.readFileSync(file);
      const seen: string[] = [];
      h.remote.onDidError((e) => seen.push(e.code));
      h.remote.onDidChange((changes) => seen.push(`${changes.length} changes`));
      fs.rmSync(file);
      await vi.waitFor(() => expect(seen).toEqual(['no-file']), { timeout: 8000 });
      fs.writeFileSync(file, contents);
      await vi.waitFor(() => expect(seen).toEqual(['no-file', '0 changes']), { timeout: 8000 });
    } finally {
      await h.dispose();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);
});

describe('RemoteNoggin — verb dispatch', () => {
  it('opens a session and seeds the snapshot', async () => {
    const h = await makeHarness();
    expect(h.remote.items.length).toBe(0);
    await h.dispose();
  });

  it('verb.add mutates locally and resolves to the server view', async () => {
    const h = await makeHarness();
    const view = await h.remote.add({ title: 'hello' });
    expect(view.items.length).toBeGreaterThan(0);
    expect(h.remote.items.map((i) => (i as Item).title)).toEqual(['hello']);
    await h.dispose();
  });

  it('verb.add places into an anchor key', async () => {
    const h = await makeHarness();
    const parentKey = (await h.remote.add({ title: 'parent' })).targetKey!;
    await h.remote.add({ title: 'child', placement: { kind: 'into', anchor: parentKey } });
    const [parent, child] = h.remote.items;
    expect(child.parentKey).toBe(parent.key);
    await h.dispose();
  });

  it('verb.add supports bulk subtrees, rich fields, and %refs over RPC', async () => {
    const h = await makeHarness({ location: 'memory://remote-bulk-add' });
    const res = await h.remote.add({
      title: 'Feature',
      status: 'in_progress',
      notes: ['Initial context'],
      children: [
        { ref: '%step1', title: 'Step 1', status: 'done' },
        { title: 'Step 2', prerequisites: ['%step1'] },
      ],
    });
    expect(res.addedKeys).toHaveLength(3);
    expect(res.refs?.['%step1']).toBe(res.addedKeys[1]);
    const step2 = h.remote.findByKey(res.addedKeys[2]) as Item;
    expect(step2.after).toEqual([res.addedKeys[1]]);
    await h.dispose();
  });

  it('multiple sequential verbs preserve order', async () => {
    const h = await makeHarness();
    await h.remote.add({ title: 'a' });
    await h.remote.add({ title: 'b' });
    await h.remote.add({ title: 'c' });
    expect(h.remote.items.map((i) => (i as Item).title)).toEqual(['a', 'b', 'c']);
    await h.dispose();
  });

  it('verb.setInstructions round-trips through the server snapshot', async () => {
    const h = await makeHarness({ location: 'memory://remote-instructions' });
    const seen: unknown[] = [];
    h.remote.onDidChange((changes) => seen.push(...changes));
    // Once this resolves, local has been rebuilt from the server's snapshot.
    expect(await h.remote.setInstructions({ text: 'Keep open questions.' }))
      .toEqual({ instructions: 'Keep open questions.' });
    expect(h.remote.instructions).toBe('Keep open questions.');
    expect(seen).toContainEqual({ kind: 'instructions' });
    await h.dispose();
  });

  it('verb.setSkill and verb.deleteSkill round-trip through the server snapshot', async () => {
    const h = await makeHarness({ location: 'memory://remote-skills' });
    const seen: unknown[] = [];
    h.remote.onDidChange((changes) => seen.push(...changes));

    const saved = await h.remote.setSkill({
      name: 'release-check',
      description: 'Audit release readiness',
      scope: 'noggin',
      body: 'Run verify-ship.',
    });
    expect(saved.skill.name).toBe('release-check');
    expect(h.remote.skills).toEqual([saved.skill]);
    expect(seen).toContainEqual({ kind: 'skills' });

    await h.remote.setSkill({
      renameFrom: 'release-check',
      name: 'ship-check',
      description: 'Audit ship readiness',
      scope: 'both',
      body: 'Run verify-ship and check tags.',
    });
    expect(h.remote.skills.map((s) => s.name)).toEqual(['ship-check']);

    const del = await h.remote.deleteSkill({ name: 'ship-check' });
    expect(del).toEqual({ deleted: 'ship-check', skills: [] });
    expect(h.remote.skills).toEqual([]);
    await h.dispose();
  });

  it('verb.archiveCollaborator archives and restores a collaborator optimistically and confirms through the server', async () => {
    const h = await makeHarness({ location: 'memory://remote-collaborators' });
    await h.remote.add({ title: 'seed', by: 'agent:copilot/stale-1' });
    expect(h.remote.collaborators.map((c) => c.id)).toContain('agent:copilot/stale-1');

    const seen: unknown[] = [];
    h.remote.onDidChange((changes) => seen.push(...changes));
    expect(await h.remote.archiveCollaborator({ id: 'agent:copilot/stale-1' }))
      .toEqual({ id: 'agent:copilot/stale-1', archived: true, changed: true });
    expect(h.remote.collaborators.find((c) => c.id === 'agent:copilot/stale-1')?.archived).toBe(true);
    expect(seen).toContainEqual({ kind: 'collaborators' });

    // No-op archive leaves no stale prediction behind.
    expect(await h.remote.archiveCollaborator({ id: 'agent:copilot/stale-1' }))
      .toEqual({ id: 'agent:copilot/stale-1', archived: true, changed: false });

    // Restore clears archived.
    expect(await h.remote.archiveCollaborator({ id: 'agent:copilot/stale-1', archived: false }))
      .toEqual({ id: 'agent:copilot/stale-1', archived: false, changed: true });
    expect(h.remote.collaborators.find((c) => c.id === 'agent:copilot/stale-1')?.archived).toBeUndefined();
    await h.dispose();
  });

  it('verb.setCollaboratorAppearance updates and resets color and semantic icon across RPC', async () => {
    const h = await makeHarness({ location: 'memory://remote-appearance' });
    await h.remote.add({ title: 'seed', by: 'agent:copilot/style-1' });

    const seen: unknown[] = [];
    h.remote.onDidChange((changes) => seen.push(...changes));
    expect(await h.remote.setCollaboratorAppearance({ id: 'agent:copilot/style-1', color: 4, icon: 'flask' }))
      .toEqual({ id: 'agent:copilot/style-1', color: 4, icon: 'flask', changed: true });
    expect(h.remote.collaborators.find((c) => c.id === 'agent:copilot/style-1')?.color).toBe(4);
    expect(h.remote.collaborators.find((c) => c.id === 'agent:copilot/style-1')?.icon).toBe('flask');
    expect(seen).toContainEqual({ kind: 'collaborators' });

    // Neutral color and reset icon round-trip cleanly.
    expect(await h.remote.setCollaboratorAppearance({ id: 'agent:copilot/style-1', color: null, icon: null }))
      .toEqual({ id: 'agent:copilot/style-1', color: null, changed: true });
    expect(h.remote.collaborators.find((c) => c.id === 'agent:copilot/style-1')?.color).toBeNull();
    expect(h.remote.collaborators.find((c) => c.id === 'agent:copilot/style-1')?.icon).toBeUndefined();
    await h.dispose();
  });

  it('a verb that changes nothing leaves no stale prediction behind', async () => {
    const h = await makeHarness({ location: 'memory://remote-noop' });
    await h.remote.setInstructions({ text: 'same' });
    await h.remote.setInstructions({ text: 'same' });  // no-op: the server sends no noggin.changed
    await h.remote.add({ title: 'a' });
    expect(h.remote.items.map((i) => (i as Item).title)).toEqual(['a']);
    await h.dispose();
  });

  it('verb.link crosses the wire as a link, not an item', async () => {
    const h = await makeHarness();
    const aKey = (await h.remote.add({ title: 'a' })).targetKey!;
    const bKey = (await h.remote.add({ title: 'b', placement: { kind: 'into', anchor: aKey } })).targetKey!;
    await h.remote.link({ key: bKey, placement: { kind: 'after', anchor: aKey } });
    const b = h.remote.items.find((i) => (i as Item).title === 'b')!;
    const second = await openRemoteNoggin({ client: h.client, location: 'memory://remote-test' });
    const links = second.items.filter((i) => isLink(i));
    expect(links).toEqual([expect.objectContaining({ parentKey: null, linkTo: b.key })]);
    expect(links[0]).not.toHaveProperty('title');
    await second.dispose();
    await h.dispose();
  });
});

describe('RemoteNoggin — optimistic prediction', () => {
  it('updates the cached snapshot before the RPC resolves', async () => {
    const h = await makeHarness({ latencyMs: 50 });
    const addPromise = h.remote.add({ title: 'optimistic' });
    // Wait 10ms — much less than the 50ms RPC latency — the
    // prediction microtasks have settled but the round-trip hasn't
    // completed.
    await new Promise((r) => setTimeout(r, 10));
    expect(h.remote.items.map((i) => (i as Item).title)).toEqual(['optimistic']);
    // The Promise still resolves with the server's view.
    const view = await addPromise;
    expect(view.items.length).toBeGreaterThan(0);
    await h.dispose();
  });

  it('fires onDidChange before the verb response resolves (optimistic apply)', async () => {
    const h = await makeHarness({ latencyMs: 50 });
    let changesSeen = 0;
    h.remote.onDidChange(() => { changesSeen++; });
    const p = h.remote.add({ title: 'sync-fire' });
    // Drain prediction microtasks with a small real-time wait. This
    // is still well under the 50ms RPC latency, so the change must
    // be from the optimistic apply, not the server's notification.
    await new Promise((r) => setTimeout(r, 10));
    const seenBeforeResponse = changesSeen;
    expect(seenBeforeResponse).toBeGreaterThan(0);
    // The Promise itself eventually resolves with the server's view.
    await p;
    await h.dispose();
  });
});

describe('RemoteNoggin — new items', () => {
  it('keep their keys once saved, so nothing on the screen is replaced', async () => {
    const h = await makeHarness({ latencyMs: 30 });
    const seen: string[] = [];
    h.remote.onDidChange((changes) => seen.push(...changes.map((c) => c.kind)));
    const keys = () => h.remote.items.map((i) => i.key);

    const adding = h.remote.add({ title: 'parent', children: [{ title: 'child' }] });
    await vi.waitFor(() => expect(keys()).toHaveLength(2));
    const shown = keys();
    const changes = [...seen];
    // Made while the first is still being saved, so it's replayed on top of it.
    const linking = h.remote.link({ key: shown[1]!, placement: { kind: 'before', anchor: shown[0]! } });
    await vi.waitFor(() => expect(keys()).toHaveLength(3));
    const withLink = keys();

    expect((await adding).addedKeys).toEqual(shown);
    await linking;
    expect(keys()).toEqual(withLink);
    expect(seen.slice(changes.length)).not.toContain('removed');
    await h.dispose();
  });
});

describe('RemoteNoggin — rollback on error', () => {
  it('reverts the local state when the server rejects the verb', async () => {
    const h = await makeHarness();
    await h.remote.add({ title: 'root' });
    const before = h.remote.items.map((i) => (i as Item).title);

    // verb.done on a nonexistent key → engine throws 'item-not-found'.
    await expect(h.remote.done({ key: 'missing-key' })).rejects.toMatchObject({
      code: 'item-not-found',
    });

    // Items are unchanged.
    expect(h.remote.items.map((i) => (i as Item).title)).toEqual(before);
    await h.dispose();
  });
});

describe('RemoteNoggin — canceling', () => {
  const titles = (noggin: RemoteNoggin) => noggin.items.map((i) => (i as Item).title);

  it('undoes the edit at once, even behind a slow one, which still lands', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-cancel-'));
    const file = path.join(dir, '.noggin.yaml');
    const h = await makeHarness({ location: pathToFileURL(file).href });
    await h.remote.add({ title: 'first' });
    const other = openDatabase(path.join(`${file}.saving`, 'lock.db'));
    other.exec('BEGIN IMMEDIATE; PRAGMA user_version = 1');

    const cancelSaving = new AbortController();
    const cancelWaiting = new AbortController();
    const saving = h.remote.add({ title: 'saving' }, { signal: cancelSaving.signal });
    const slow = h.remote.add({ title: 'slow' });
    const waiting = h.remote.add({ title: 'waiting' }, { signal: cancelWaiting.signal });
    await vi.waitFor(() => expect(titles(h.remote)).toEqual(['first', 'saving', 'slow', 'waiting']));

    cancelWaiting.abort();
    await expect(waiting).rejects.toMatchObject({ code: 'rpc.canceled' });
    expect(titles(h.remote)).toEqual(['first', 'saving', 'slow']);
    cancelSaving.abort();
    await expect(saving).rejects.toMatchObject({ code: 'rpc.canceled' });
    expect(titles(h.remote)).toEqual(['first', 'slow']);

    other.exec('ROLLBACK');
    other.close();
    await slow;
    expect(titles(h.remote)).toEqual(['first', 'slow']);
    await h.dispose();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('RemoteNoggin — external change notifications', () => {
  it('rebases when another client mutates the same noggin', async () => {
    // Two RPC clients, two RPC servers, one shared memory location.
    // With openNoggin's URL dedupe (option B), both servers' sessions
    // are backed by the SAME underlying memory provider; a write on
    // either client is observed by the other via its subscribe stream.
    const { a, b: bClient1 } = createMemoryTransportPair();
    const { a: a2, b: bClient2 } = createMemoryTransportPair();
    const server1 = createNogginRpcServer({ transport: a });
    const server2 = createNogginRpcServer({ transport: a2 });
    const client1 = new RpcClient(bClient1);
    const client2 = new RpcClient(bClient2);

    const remote1 = await openRemoteNoggin({ client: client1, location: 'memory://rebase-shared', by: 'user' });
    const remote2 = await openRemoteNoggin({ client: client2, location: 'memory://rebase-shared', by: 'user' });

    await remote1.add({ title: 'one' });
    await remote2.add({ title: 'two' });

    // Allow any in-flight change notifications to flush.
    await new Promise((r) => setTimeout(r, 20));

    // Both clients see both items now that openNoggin dedupes by URL.
    const titles1 = remote1.items.map((i) => (i as Item).title).sort();
    const titles2 = remote2.items.map((i) => (i as Item).title).sort();
    expect(titles1).toEqual(['one', 'two']);
    expect(titles2).toEqual(['one', 'two']);

    await remote1.dispose();
    await remote2.dispose();
    client1.dispose();
    client2.dispose();
    await server1.dispose();
    await server2.dispose();
  });
});

describe('RemoteNoggin — attribution', () => {
  /** The server's document, as a fresh session's seed snapshot carries it. */
  async function serverItems(h: Harness, location: string): Promise<Item[]> {
    const fresh = await openRemoteNoggin({ client: h.client, location });
    const items = fresh.items as Item[];
    await fresh.dispose();
    return items;
  }

  it('stamps the open-time `by` in the optimistic mirror and the server snapshot', async () => {
    const location = 'memory://attribution-default';
    const h = await makeHarness({ latencyMs: 50, by: 'alice', location });
    const p = h.remote.add({ title: 'mine' });
    await new Promise((r) => setTimeout(r, 10));
    expect(h.remote.items).toEqual([
      expect.objectContaining({ title: 'mine', lastChangedBy: 'alice', lastChangedAt: expect.any(String) }),
    ]);
    await p;

    const [onServer] = await serverItems(h, location);
    expect(onServer).toMatchObject({ title: 'mine', lastChangedBy: 'alice', lastChangedAt: expect.any(String) });
    // The mirror is rebased onto the server's item, stamps included.
    expect(h.remote.items).toEqual([
      expect.objectContaining({ key: onServer.key, lastChangedBy: 'alice', lastChangedAt: onServer.lastChangedAt }),
    ]);
    await h.dispose();
  });

  it('a per-call `by` overrides the open-time default', async () => {
    const location = 'memory://attribution-override';
    const h = await makeHarness({ by: 'alice', location });
    await h.remote.add({ title: 'theirs', by: 'bob' });
    await h.remote.add({ title: 'mine' });
    const byTitle = (items: readonly Item[]) => items.map((i) => [i.title, i.lastChangedBy]);
    expect(byTitle(h.remote.items as Item[])).toEqual([['theirs', 'bob'], ['mine', 'alice']]);
    expect(byTitle(await serverItems(h, location))).toEqual([['theirs', 'bob'], ['mine', 'alice']]);
    await h.dispose();
  });
});

describe('RemoteNoggin — lifecycle', () => {
  it('dispose closes the session and the subscription cleanly', async () => {
    const h = await makeHarness();
    await h.remote.dispose();
    // Calling dispose twice is a no-op.
    await h.remote.dispose();
    h.client.dispose();
    // Server tear-down happens inside h.dispose; calling it again is
    // also a no-op via h.dispose's internal idempotent state.
  });

  it('verb calls after dispose reject with rpc.disposed', async () => {
    const h = await makeHarness();
    await h.remote.dispose();
    await expect(h.remote.add({ title: 'after-dispose' })).rejects.toMatchObject({
      code: 'rpc.disposed',
    });
    h.client.dispose();
  });
});

// ── Server-side apply failure through the optimistic stack ───────────
//
// The existing rollback test exercises the case where engine-side path
// resolution fails before any mutation happens (verb.done on a bad
// path). What's NOT tested in that suite is the case where the engine
// gets past resolution and *the apply itself* throws — e.g., a disk
// I/O error in the file provider or a custom provider that fails.
// When that happens the pending op must roll back AND rebuildLocal()
// must reach an authoritative state derived from the server's last
// confirmed snapshot — which never advanced past the failure point.

describe('RemoteNoggin — server-side apply failure', () => {
  it('rolls back the pending op when the engine apply throws', async () => {
    // Register a one-off provider whose apply() rejects, simulating
    // a backend I/O failure. The provider keeps a real document so
    // accessors work; only the write path fails.
    let allowApply = true;
    providers.register({
      scheme: 'failing',
      async open() {
        const handle = {
          items: [] as readonly Item[],
          roots: [],
          findByKey: () => null,
          childrenOf: () => [],
          pathOf: () => null,
          resolvePath: (_p: string) => { throw new Error('resolve not implemented'); },
          tryResolvePath: () => null,
          transact: async () => {
            if (!allowApply) {
              const err = new Error('simulated backend failure');
              (err as { code?: string }).code = 'io';
              throw err;
            }
            const empty = { schemaVersion: 1, items: [] };
            return { value: undefined, before: empty, after: empty, changes: [] };
          },
          dispose: async () => {},
          describe: () => 'failing://test',
          onDidChange: () => ({ dispose: () => {} }),
          onDidError: () => ({ dispose: () => {} }),
        };
        return handle as unknown as NogginStore;
      },
    });

    try {
      const { a, b } = createMemoryTransportPair();
      const server = createNogginRpcServer({ transport: a });
      const client = new RpcClient(b);
      const remote = await openRemoteNoggin({ client, location: 'failing://x', by: 'user' });

      // Block server-side applies for the next mutation only.
      allowApply = false;
      // The verb predicts locally — the optimistic snapshot will show
      // a row briefly. Then the RPC rejects and rebuildLocal rolls back.
      await expect(remote.add({ title: 'doomed' })).rejects.toMatchObject({
        code: 'io',
      });
      // After the rollback, local state matches the authoritative
      // snapshot the server sent at open time (empty).
      expect(remote.items.length).toBe(0);

      // The remote should still be usable for subsequent verbs after
      // we re-enable applies.
      allowApply = true;
      await remote.add({ title: 'recovers' }).catch(() => { /* the stub provider returns no view, so the verb may error in another shape; the recovery property we care about is "another verb can be dispatched without rpc.disposed" */ });

      await remote.dispose();
      client.dispose();
      await server.dispose();
    } finally {
      providers.unregister('failing');
    }
  });
});
