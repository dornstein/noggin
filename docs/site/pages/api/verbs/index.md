---
title: Verbs
slug: "api/verbs/"
---

# Verbs

Every mutation to a noggin's state flows through a **verb**. Eight
built-in verbs (`add`, `move`, `done`, `edit`, `show`, `note`,
`delete`, `link`) plus one two-noggin verb
(`copy`), all bundled as the [`verbs`](verbs/) singleton and
exposed as bound methods on every noggin.

- [`verbs`](verbs/) — the singleton + `Verbs` interface. Each
  verb runs inside `noggin.transact(plan)` — reading fresh locked
  state, composing a list of [`AtomicOp`](../atomic-ops/atomic-op/)s,
  committing atomically, and returning the resulting view (or a
  `DeleteResult` / `CopyResult`).
- [Verb options](verb-options/) — one interface per verb (`AddOptions`,
  `MoveOptions`, `DoneOptions`, ...) plus the `CloseOptions` mixin
  shared by the closing verbs and the `AttributionOptions` mixin
  that carries `by`.
- [`bindNogginVerbs`](bind-noggin-verbs/) — attach bound verb
  methods onto a noggin instance. Providers call this in their
  constructors so consumers can use the ergonomic `noggin.add(opts)`
  form.
- [`VerbContext` and `newKey`](verb-context/) — optional context for one
  call: a signal that can stop it, a function that's told what was saved,
  and a clock and keys to use instead of the engine's own. `newKey` makes
  a key the way the engine does.
- [`CopyResult`](copy-result/) — the `copy` verb's return shape
  (mapping of source-key → dest-key, plus a count).

## Who made the change

Every mutating verb requires `by` in its options: a string naming who
is making the change, such as `'person:email/priya@example.com'`
([how a person's ID is made](../core-data-model/person-ids/)) or
`'agent:claude-code'`. The verb records it as `lastChangedBy`, with
`lastChangedAt` from the engine's clock, on each item it changes. Hosts
fill `by` in once rather than at each call site: the noggin-rpc client
and the CLI use the ID the person works under, and the MCP server uses
the client's name. A call without `by` fails with `by-required`.

## Stopping a change

Saving can take a while, for example when another process is saving
the same file. To let someone stop it, pass an
[`AbortSignal`](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal):

```ts
const stopping = new AbortController();
const adding = noggin.add({ title: 'Buy milk', by: 'person:email/priya@example.com' }, { signal: stopping.signal });
stopping.abort();
```

The change either stops completely or was already saved, and is never
left half done. If it stopped, the call rejects with the signal's
`reason`. If it was already saved, the call resolves as usual.

## Keys, not paths

Verbs take a path — an outline number like `1.2.21` — or an item
key wherever they need an item. The UI-facing intent surface
(`@noggin/ui`'s `NogginActions`) uses opaque item keys. Both
funnel into the same verb calls; the key vs path distinction is
where the caller draws the line between "human-friendly
coordinate" and "stable identifier". Paths shift as siblings
change; keys don't.

## Bound methods vs free functions

`noggin.add(opts)` and `verbs.add(noggin, opts)` do the same
thing. Bound methods exist for ergonomics; free functions exist
so the CLI, MCP server, and RPC layer can take a noggin as a
parameter. UI code prefers the bound form; in-tree tooling
prefers the free form. Both call the exact same implementation.
