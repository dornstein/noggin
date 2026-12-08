// Noggin conformance suite (tier 1 · conformance).
//
// The `Noggin` interface has two implementations that MUST behave
// identically: the in-process engine noggin, and `RemoteNoggin` — the
// optimistic client proxy every UI (desktop, extension) drives over
// RPC. This suite runs the same scenarios against both and asserts the
// resulting tree STRUCTURE matches. Keys are independent
// per instance, so we compare by title / status / paused / note-count / order —
// not by key.
//
// Scenarios call verbs without `by`, as the UI does: the remote fills
// it in from its open-time default, and the engine side gets it from a
// wrapper. Both must stamp the same `lastChangedBy`. `lastChangedAt`
// values differ between the two runs, so only its presence is compared.

import { describe, it, expect } from 'vitest';
import '@noggin/engine/providers/memory'; // register memory://

import type { Item, Noggin } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { RpcClient } from '../src/client.ts';
import { createNogginRpcServer } from '../src/server-adapter.ts';
import { openRemoteNoggin } from '../src/open-remote-noggin.ts';
import { createMemoryTransportPair } from '../src/transports/memory.ts';

const BY = 'test';
const MUTATING_VERBS = new Set(['add', 'move', 'done', 'edit', 'note', 'delete', 'link']);

/** Fill in `by` on the engine noggin's verbs, as RemoteNoggin does. */
function withBy(noggin: Noggin): Noggin {
  return new Proxy(noggin, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof prop === 'string' && MUTATING_VERBS.has(prop) && typeof value === 'function') {
        return (opts: object) => value.call(target, { by: BY, ...opts });
      }
      return value;
    },
  });
}

interface Node {
  title: string;
  status: Item['status'];
  paused: boolean;
  notes: number;
  attachments: ReadonlyArray<{ target: string; label?: string }>;
  lastChangedBy: string | null;
  stamped: boolean;
  children: Node[];
}

function structure(noggin: { items: readonly Item[] }): Node[] {
  const byParent = new Map<string | null, Item[]>();
  for (const it of noggin.items) {
    const k = it.parentKey ?? null;
    const list = byParent.get(k);
    if (list) list.push(it);
    else byParent.set(k, [it]);
  }
  const build = (parentKey: string | null): Node[] =>
    (byParent.get(parentKey) ?? []).map((it) => ({
      title: it.title,
      status: it.status,
      paused: !!it.paused,
      notes: Array.isArray(it.history) ? it.history.filter((h) => h.kind === 'note').length : 0,
      attachments: (it.attachments ?? []).map((a) => ({ ...a })),
      lastChangedBy: it.lastChangedBy ?? null,
      stamped: it.lastChangedAt !== undefined,
      children: build(it.key),
    }));
  return build(null);
}

type Scenario = { name: string; run: (n: Noggin) => Promise<void> };

const scenarios: Scenario[] = [
  {
    name: 'add then add children',
    run: async (n) => {
      const root = (await n.add({ title: 'root' })).targetKey!;
      await n.add({ title: 'c1', placement: { kind: 'into', anchor: root } });
      await n.add({ title: 'c2', placement: { kind: 'into', anchor: root } });
    },
  },
  {
    name: 'nested add chain',
    run: async (n) => {
      const a = (await n.add({ title: 'a' })).targetKey!;
      const b = (await n.add({ title: 'b', placement: { kind: 'into', anchor: a } })).targetKey!;
      await n.add({ title: 'c', placement: { kind: 'into', anchor: b } });
    },
  },
  {
    name: 'done appends a close note',
    run: async (n) => {
      const parent = (await n.add({ title: 'parent' })).targetKey!;
      const child = (await n.add({ title: 'child', placement: { kind: 'into', anchor: parent } })).targetKey!;
      await n.done({ key: child });
    },
  },
  {
    name: 'edit renames',
    run: async (n) => {
      const k = (await n.add({ title: 'old' })).targetKey!;
      await n.edit({ key: k, title: 'new' });
    },
  },
  {
    name: 'notes append',
    run: async (n) => {
      const k = (await n.add({ title: 't' })).targetKey!;
      await n.note({ key: k, text: 'hi' });
      await n.note({ key: k, text: 'bye' });
    },
  },
  {
    name: 'edit adds and removes attachments',
    run: async (n) => {
      const k = (await n.add({ title: 'with links' })).targetKey!;
      await n.edit({
        key: k,
        addAttachments: ['src/index.ts', { target: 'https://example.com', label: 'Example' }],
      });
      await n.edit({ key: k, removeAttachments: ['src/index.ts'] });
    },
  },
  {
    name: 'delete a subtree',
    run: async (n) => {
      const p = (await n.add({ title: 'p' })).targetKey!;
      await n.add({ title: 'c', placement: { kind: 'into', anchor: p } });
      await n.delete({ key: p, recursive: true });
    },
  },
];

async function runEngine(run: Scenario['run']) {
  const n = (await openMemoryNoggin({ label: 'conf-engine' })) as unknown as Noggin;
  try {
    await run(withBy(n));
    return { structure: structure(n as unknown as { items: readonly Item[] }) };
  } finally {
    await (n as unknown as { dispose(): Promise<void> }).dispose();
  }
}

async function runRemote(run: Scenario['run']) {
  const { a, b } = createMemoryTransportPair();
  const server = createNogginRpcServer({ transport: a });
  const client = new RpcClient(b);
  const n = (await openRemoteNoggin({ client, location: 'memory://conf-remote', by: BY })) as unknown as Noggin;
  try {
    await run(n);
    return { structure: structure(n as unknown as { items: readonly Item[] }) };
  } finally {
    await (n as unknown as { dispose(): Promise<void> }).dispose();
    client.dispose();
    await server.dispose();
  }
}

describe('Noggin conformance: engine ≡ RemoteNoggin', () => {
  for (const sc of scenarios) {
    it(sc.name, async () => {
      const engine = await runEngine(sc.run);
      const remote = await runRemote(sc.run);
      expect(remote.structure).toEqual(engine.structure);
    });
  }
});
