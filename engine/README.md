# @noggin/engine

The noggin engine — pure data model, verbs, change-event machinery,
and the file/memory providers. Host-agnostic; no CLI argv parsing,
no host UI, no IPC.

## What this package contains

- `noggin-api.{mjs,d.mts}` — the engine surface:
  - `NogginDocument`, `Item`, `Note`, `AtomicOp`, `applyOps`
  - `Noggin` interface — the canonical consumer handle (read
    accessors, bound verb methods, lifecycle, events). Implemented
    by every in-process provider's class AND by `RemoteNoggin`
    from `@noggin/rpc`; UI code consumes `Noggin` and doesn't care
    which transport it sits behind.
  - `NogginStore extends Noggin` — the provider-side contract that
    adds `apply(ops)` and throwing `resolvePath`. Verbs consume
    `NogginStore` (they need `apply`).
  - `verbs.*` — free-function verbs (`add`, `move`, `done`, `edit`,
    `note`, `delete`, `link`, `show`, `copy`). The
    bound methods on `Noggin` are sugar over these.
  - `bindNogginVerbs(store)` — attaches the bound verb methods onto
    a `NogginStore`. Providers call this in their constructors so
    consumers can do `noggin.add(opts)` instead of
    `verbs.add(noggin, opts)`.
  - `parsePersonId` / `isPersonId` / `emailPersonId` — read and make
    a person's collaborator ID (`person:<kind>/<ID>`), and
    `LEGACY_PERSON_ID`, what older noggins say instead. The engine
    never finds out who anyone is: callers pass `by`, usually from
    [`@noggin/identity`](../identity/)
  - `providers` registry + `openNoggin(location)`
  - `formatSuccess` / `formatError` envelope helpers
  - `formatTree` / `formatTarget` / `formatDeleteResult` /
    `formatErrorText` and `STATE_MARKS` — the compact text tree that
    agent tools and the CLI's human output return
    ([grammar](https://dornstein.github.io/noggin/text-format/))
  - `SCHEMA_VERSION` (on-disk document) and
    `RESPONSE_ENVELOPE_VERSION` (CLI `--json` wire format)
- `providers/file.mjs` — file provider (`openNoggin('file:///…')`
  or a bare absolute path) with cross-process locking, atomic
  writes, watchers
- `providers/memory.mjs` — in-memory provider for tests + sandboxes
  (`openMemoryNoggin(opts?)` or `openNoggin('memory://label')`)
- `serializers/{yaml,json}.{mjs,d.mts}` — round-tripping serializers
- `noggin.schema.json` — canonical JSON Schema for the on-disk format
- `SKILL.md` — agent-facing behavioural protocol for the noggin verbs
- `test/` — the golden test suite

This package also carries the **canonical version** for the whole
repo. Every other package's `version` is propagated from
`engine/package.json` by [`scripts/bump-version.mjs`](../scripts/bump-version.mjs).

## Who uses it

- [`cli/`](../cli/) — the `noggin` argv CLI (npm: `noggin-cli`)
- [`mcp/`](../mcp/) — the `noggin-mcp` stdio MCP server (npm: `noggin-mcp`)
- [`rpc/`](../rpc/) — `@noggin/rpc`: server adapter + `RemoteNoggin`
  client over noggin-rpc transports
- [`copilot/`](../copilot/) — Copilot SDK extension (live canvas +
  native tools)
- [`desktop/`](../desktop/) — Electron desktop app
- [`ui/`](../ui/) — `@noggin/ui` shared React components (consumes
  the engine's `Noggin` interface for type-only imports)
- [`plugin/`](../plugin/) — agent-plugin distribution (Copilot, Claude
  Code, Codex)

Most consumers import the engine directly as `@noggin/engine`
(workspace dep). `plugin/` additionally ships a synced copy of the
engine source + `SKILL.md` under `plugin/skills/noggin/`; the sync is
driven by [`scripts/sync-skill.mjs`](../scripts/sync-skill.mjs).

## Tests

```
cd engine
npm install
npm test          # node's built-in test runner
```

Tests in `engine/test/` cover both pure engine behaviour
(`change-events`, `empty-titles`, `memory-backend`, `serializers`,
`public-api-conformance`) and end-to-end semantics via the CLI
(`add`, `copy`, `lifecycle`, `link`, `move`, `paths`, `where`, …) —
those spawn `../cli/noggin.mjs` in a subprocess.

## See also

- [`SKILL.md`](SKILL.md) — agent-facing behavioural protocol
- [`cli/README.md`](../cli/README.md) — CLI package overview
- [`mcp/README.md`](../mcp/README.md) — MCP package overview
- [`CONTRIBUTING.md`](../CONTRIBUTING.md) — repo conventions and
  release flow

