# Copilot project instructions

You're working on **noggin** — a working-memory tree tool for in-flight
work. Read these before suggesting changes.

## Architectural boundaries

[`docs/architecture-boundaries.md`](../docs/architecture-boundaries.md) says
what each part of noggin is responsible for and what must not leak between
them. It's in force.

- **Read it before you design, plan, change, or review anything in `engine/`,
  `cli/`, `mcp/`, `rpc/`, `settings/`, `ui/`, `copilot/`, or `desktop/`.** Skip
  it only for changes that can't affect a boundary, such as a typo or styling.
- **Only David can agree to add, change, remove, or make an exception to a
  boundary.** If the work seems to need that, stop, tell him which boundary and
  why, and wait for his answer.
- **Before changing a file named under a boundary's "Drawn in", reread that
  boundary.** The change could move it. The list isn't complete: a boundary
  applies in every file.
- When he agrees, update the document in the same change as the code.
- If you find code that breaks a boundary and isn't listed there, tell him.
  Don't copy it.

If this file and that one disagree about a boundary, that one wins. Tell David,
so they can be brought back in line.

## Where things live

- `engine/` is the **engine source of truth**: the in-process API
  (`noggin-api.mjs` + `.d.mts`), the file/memory providers, the
  YAML/JSON serializers, and the JSON schema. Pure data model + verbs,
  no CLI or host knowledge. The agent guide (`SKILL.md`) is kept here
  too, but isn't part of the engine, so it may name hosts. Also carries
  the **canonical repo version** in its `package.json` (propagated to
  every other manifest by `scripts/bump-version.mjs`).
- `cli/` is the `noggin` argv CLI — a thin client of `@noggin/engine`,
  published as `noggin-cli` on npm. Contains `noggin.mjs`,
  `error-messages.mjs` (CLI-flavored error catalog), and the
  CLI-flavored `README.md`.
- `mcp/` is the `noggin-mcp` stdio MCP server — another thin client
  of `@noggin/engine`, published as `noggin-mcp` on npm. Contains
  `noggin-mcp.mjs`, its own `error-messages.mjs`, and its own
  `README.md`. The tool table is in side-effect-free `tools.mjs`.
- `copilot/` is the source of the plugin's Copilot SDK extension
  (canvas + native tools built from `mcp/tools.mjs`). The canvas page in
  `copilot/canvas/` mounts the shared `@noggin/ui` React app over
  noggin-rpc (an HTTP transport: server-sent events + POST) served by
  `copilot/canvas-server.mjs`; what the page can ask for is listed in
  `copilot/canvas/panel-requests.ts`. Every call to Copilot goes through
  `copilot/copilot-bridge/`, and every call to VS Code through
  `copilot/vscode-bridge/`. It's bundled by
  `node scripts/sync-skill.mjs` into `plugin/extensions/noggin/`
  (generated — don't edit).
- `plugin/` is the agent-plugin distribution.
- `desktop/` is the Electron desktop app. The **engine runs in the main
  process** behind a `createNogginRpcServer`; the renderer is a
  sandboxed browser bundle that drives verbs via `RemoteNoggin`
  (`@noggin/rpc`) over `ElectronIpcTransport`. `BrowserWindow` uses
  standard secure defaults (`contextIsolation: true`,
  `nodeIntegration: false`, `sandbox: true`). The window asks main for
  everything over that one connection: `renderer/src/desktop-requests.ts`
  lists the app's own requests and `main/index.ts` answers them. The only
  other preload bridge is `window.dnd` (a dropped file's path).
- `ui/` is `@noggin/ui` — shared React components used by the Copilot
  plugin canvas, the desktop app, and the docs playground.
- `settings/` is `@noggin/settings` — machine-wide settings in
  `~/.noggin/settings.json` (`NOGGIN_HOME` overrides the folder),
  shared by every host. Each setting is declared in
  `settings/src/definitions.ts` as either global or per-noggin
  (never both). No settings go in noggin files. UIs read them via
  `useSetting` (`@noggin/ui`) over noggin-rpc's `settings.*`.
- `plugin/skills/noggin/` is an **auto-synced** flat copy of `engine/`
  + `cli/noggin.mjs` + `mcp/noggin-mcp.mjs` plus bundled CLI and MCP
  servers. Don't edit it — edit `engine/`, `cli/`, or `mcp/` and run
  `node scripts/sync-skill.mjs`. Other consumers (`desktop/`, `ui/`)
  depend on `@noggin/engine` as a workspace package and have no
  `skills/` folder.

## Architecture in one paragraph

The **engine** lives in `engine/noggin-api.mjs`: the `verbs` object,
which defines every verb once for all providers; the atomic ops that
verbs are built from (`applyOps`); the provider registry and
`openNoggin(uri)`; error types; and the response envelope helpers
(`formatSuccess`/`formatError`). A verb calls `noggin.transact(plan)`:
the plan reads the current document and returns ops, and the provider
applies and saves them as one change. **Providers**
(`engine/providers/*.mjs`) implement `NogginStore` (live document,
`transact`, `onDidChange`/`onDidError` events) and get their verb
methods from `bindNogginVerbs`. The file provider is `file.mjs`
(`openFileNoggin(path, opts?)`). YAML/JSON **serializers** are in
`engine/serializers/{yaml,json}.mjs`. `cli/noggin.mjs` is the thin
CLI that parses argv, opens a noggin, and calls verb methods. The Copilot plugin extension
(`copilot/`) and the desktop app (`desktop/`) each host the engine
behind a `createNogginRpcServer` (over HTTP SSE+POST and Electron IPC,
respectively) and mount the shared `@noggin/ui` React components
against a `RemoteNoggin`. Separate processes watching the same
`file://` stay in sync via the file provider's watching and polling. All verbs are
**async**; the file provider runs one Noggin's calls in order through an
internal Promise chain.

## Core concepts & terminology

Use these exact terms in discussions, docs, comments, and code identifiers —
never overload bare `sessionId` when the distinction between a Host Session,
Host Chat, and Harness Conversation matters.

| Term | Code identifier | What it is | Owned by | Examples |
|---|---|---|---|---|
| **Host** | — | User-facing app/shell that owns workspaces, UI surfaces (such as canvases), and — for multi-session Hosts like VS Code Agent Host — session/chat orchestration. Every run has a Host. | — | VS Code (Agent Host), Copilot CLI, Claude Code CLI, Codex CLI, Noggin Desktop |
| **Harness** | `harness` | AI agent runtime executing the LLM + tool loop (matches VS Code's `harness` axis). Runs inside a multi-session Host or self-hosted in its own CLI Host. | — | `copilot`, `claude`, `codex` |
| **Host Session** | `hostSessionId` | Top-level container in a multi-session Host (e.g. VS Code's sidebar row). Owns workspace/worktree, git branch, PR/diff, and a flat list of 1+ Host Chats (which may use different Harnesses). Absent in single-conversation CLI Hosts. | Multi-session Host | `4535638d-...` (`ahp-session:/...`) |
| **Host Chat** | `hostChatId` | One user-facing conversation inside a Host Session: the single `main` chat or a sibling nested chat (nesting is strictly 1 level — no sub-nesting). Owns the Host's live title (including manual UI renames), live status (`inProgress`/`idle`/`archived`), and `openLink`. Absent in CLI Hosts. | Multi-session Host | Main: `4535638d-...`<br>Nested: `30707d0e-...` (`?chat=...`) |
| **Harness Conversation** | `harnessConversationId` | The Harness's own flat conversation — knows nothing about Host Sessions or Host Chats. (Copilot SDK calls it `sessionId`; Claude Code calls it `session_id`; Codex calls it `thread_id`.) Maps 1:1 behind a Host Chat in VS Code, or stands alone in a CLI Host. | Harness | `dfb4e64f-...` |
| **Collaborator** | `collaboratorId` (`by`) | Noggin's actor identity stamped in `.noggin.yaml` and shown as a chip/avatar with presence. Format: `user`, `workflow:<harness>/<runId>`, or `agent:<harness>/<id>` (`hostChatId` in a multi-session Host so `list_sessions` presence joins across Harnesses; `harnessConversationId` in a CLI Host; bare `agent:<harness>` when a transport like basic MCP exposes no ID). | Noggin | `agent:copilot/30707d0e-...`, `agent:claude-code`, `workflow:copilot/wf-1`, `user` |

Invariants for this model:

- **Subagents ≠ nested Host Chats:** subagents run *inside* a Harness
  Conversation. Regular tool subagents share their parent Collaborator;
  Dynamic Workflow runs get their own `workflow:<harness>/<runId>`
  Collaborator.
- **Presence enriches, never creates:** Host Chats discovered via
  `list_sessions` only enrich *existing* Collaborators in memory (live title,
  busy dot, workspace/branch) — unrelated chats in the Host never appear as
  chips.
- **Never read other Host Chats to find your own:** `get_session_context`
  wakes the chat it reads and starts its extensions. `copilot/own-chat.mjs`
  finds the current `hostChatId` without waking any, in the background. Until
  it has, the chat goes by its `harnessConversationId`; never guess.
- **Archived together:** a Collaborator with a Host Chat is archived exactly
  when that chat is (`copilot/collaborator-sync.mjs`). Only VS Code can
  unarchive a chat.
- **What each chat has open is per-chat:** `~/.noggin/state.db` keys it by
  `harnessConversationId` (known synchronously at Turn 0). A new nested Host
  Chat starts on the noggin its Host Session's `main` chat has open, and
  chooses for itself after that.

## Conventions

- The engine + a provider is **the only sanctioned way** to read or
  write a noggin. Don't `fs.readFile` the YAML directly. For raw
  document I/O without a live `Noggin`, use
  `cli/serializers/{yaml,json}.mjs`. If you need behaviour the API
  doesn't expose, add it to the engine or the file provider.
- **Shared state is saved in two ways only.** Noggin files and
  `settings.json` go through `engine/providers/safe-file.mjs`; everything
  else a machine keeps goes in `~/.noggin/state.db` through
  `settings/src/state-db.ts`, which knows noggins only as URIs. Never add
  another shared file, and never open `state.db` or a `lock.db` except with
  `engine/providers/sqlite.mjs`. After changing either, run
  `node scripts/check-protections.mjs`. See "How saving works" in
  [`CONTRIBUTING.md`](../CONTRIBUTING.md).
- Path syntax: outline numbers like `1.2.3` (1-based positions from
  the top level; a trailing dot is accepted on input). An item's
  opaque `key` is accepted anywhere a path is. Don't store paths
  long-term — they shift when siblings change; use the `key`.
- Item shape: `{ key, parentKey, title, status, paused?, createdAt, lastChangedBy?, lastChangedAt?, notes[], after? }`.
  `status` is `pending`, `in_progress`, or `done`; `paused: true` is
  independent of status, omitted when false, and never set on a done
  item (closing lifts it).
  Every mutating verb requires `by` (the `collaboratorId` making the change,
  e.g. `user`, `agent:copilot/<hostChatId>` in a multi-session Host,
  `agent:copilot/<harnessConversationId>` in a CLI Host, or `agent:<harness>`)
  and stamps `lastChangedBy`/`lastChangedAt` on each item it changes. Each
  calling layer fills `by` in once (the noggin-rpc client, the CLI's
  `--by`/`NOGGIN_BY`, the MCP server), not each call site; `apply` takes no
  `by`.
  There is no active/current item: verbs that act on an item take an
  explicit path or key, and the document has no cursor.
  No `closedAt` — closing appends a system note `{ timestamp, text:
  'closed' }`. The note's timestamp is the close time. Every status or
  pause change likewise appends a note (`started`, `reopened`,
  `not started`, `paused`, `resumed`); reopening leaves the historical
  `closed` note in the log.
- Two distinct versions: `SCHEMA_VERSION` versions the on-disk
  `NogginDocument`; `RESPONSE_ENVELOPE_VERSION` versions the
  `{ status, envelopeVersion, verb, data|error }` wrapper used by
  CLI `--json` output. They rev independently.
- **Schema v1 is unreleased** (noggin has no users yet). Evolve the
  v1 schema and engine in place — even with otherwise-breaking
  changes — with no `SCHEMA_VERSION` bump and no migration code,
  until the maintainer says v1 has shipped.
- All `Noggin` verb methods return `Promise`. The CLI's main(),
  every cmdX handler, and every host call site needs `await`.
- **UI primitives** (menus, dialogs, popovers, tooltips, comboboxes,
  any other generic overlay/keyboard-managed widgets) use
  `@radix-ui/react-*`. Do not hand-roll these and do not pull in a
  competing library (MUI, Chakra, Ant, Headless UI, etc.). The
  constraint is: `@noggin/ui` must not force consumers to install a
  theme provider, a CSS reset, or a style system (Tailwind, CSS-in-JS,
  etc.) — Radix is unstyled and provider-free, which preserves that.
  Domain widgets stay specialized (`react-arborist` for the tree,
  `@codemirror/*` for the note editor); the Radix rule is for the
  generic primitives layer underneath them.
- The engine's golden test suite (`engine/test/*.test.mjs`) is the
  safety net for any refactor of `noggin-api.mjs`. Don't change
  behaviour without updating tests; don't change tests without thinking
  about whether you're locking in a bug. `cli/test/*.test.mjs` and
  `mcp/test/*.test.mjs` are just smoke tests for CLI / MCP bootstrap.

## Project workflow

- Releases are **continuous on push to main**. Every push runs
  [`.github/workflows/release.yml`](workflows/release.yml)
  which auto-bumps the patch version and publishes `noggin-cli`,
  `noggin-mcp`, and a GitHub Release with the Windows desktop
  installer.
- Override the bump with `[minor]` or `[major]` in the commit message.
- Skip the release entirely with `[skip release]` (use this for
  docs-only edits).
- After editing anything in `engine/`, `cli/`, `mcp/`, or `copilot/`,
  run `node scripts/sync-skill.mjs` before committing. CI rejects
  merges where the synced copies have drifted.
- **Reloading the live Copilot plugin / canvas UI after local edits:**
  Copilot loads a copied install from `~/.copilot/installed-plugins/`,
  not `plugin/` directly. To test or show updated `ui/` or `copilot/`
  canvas changes in the current session, run these three steps in order
  (no investigation needed):
  1. `node scripts/sync-skill.mjs` (rebuilds `plugin/extensions/noggin/`).
  2. `copilot plugin update noggin` (re-copies `plugin/` into the local
     installed-plugins cache even when the version is unchanged).
  3. Call `extensions_reload`, then `open_canvas` (`canvasId: "noggin-workspace"`).
- **Before opening or pushing a PR to `main`:** run
  `node scripts/verify-ship.mjs` once (after merging `origin/main` and
  combining any concurrent sessions' changes). It runs `sync-skill.mjs`
  followed by every package's typecheck, unit tests (`ui/` also runs
  `copilot/` tests), bundle smoke tests, and the docs API-drift build in
  parallel (~25s). Pass `--ct` when changing UI layout, view labels,
  state buttons, or sizing so Playwright CT tests are verified locally
  too. Note that `engine/test/` spawns `cli/noggin.mjs`, so CLI flag or
  error-message edits can break `engine` tests.

## When suggesting code

- Prefer adding to `engine/noggin-api.mjs` (engine) or
  `engine/providers/file.mjs` (file provider) over duplicating logic in
  host packages (`copilot/`, `desktop/`, `ui/`). If a host wants
  something behavioural, it usually belongs in one of those.
- Keep `cli/noggin.mjs` thin: argv parsing + output formatting only.
- New verbs require:
  1. An async `verbX(noggin, opts, ctx)` function in `noggin-api.mjs`,
     listed in `verbs`. Do its reads, checks, and changes in the plan
     passed to `runTransaction`, which returns `{ ops, result }`. A plan
     can run more than once, so it must be safe to repeat. Throw
     `NogginError` with a stable `code`. Add an `AtomicOp` (type and
     `applyOp` case) only if the existing ones can't express the change.
  2. A line in `bindNogginVerbs`, which gives every provider the method.
     Don't implement verbs in a provider.
  3. Type declarations in `noggin-api.d.mts`: the options and result
     types, and the method on both `Verbs` and `Noggin`
     (Promise-returning).
  4. The connection, so screens can call it: `rpc/src/protocol.ts`,
     `server-adapter.ts`, and `remote-noggin.ts`.
  5. If agents should have it, a tool in `mcp/tools.mjs`.
  6. CLI dispatcher entry in `noggin.mjs` (async cmdX + await on the
     noggin verb call).
  7. Golden tests in `engine/test/` (for the verb itself) and a
     CLI smoke test in `cli/test/` if the argv mapping is non-trivial.
  8. Documentation in `cli/README.md` and (if agent-relevant)
     `engine/SKILL.md`.
  9. **A page in `docs/site/generators/api.mjs`'s `PAGES` manifest.**
     Verb options usually go on the `Verb options` page; the verb
     method itself is already reflected on the `verbs` page via the
     `Verbs` interface. See "Documentation guardrails" below.
- Any **new public engine export** (a `@public` type, function, class,
  or constant added to `engine/noggin-api.d.mts` or a provider
  `.d.mts`) must be routed to a page in the API-reference tree. The
  docs site's build has a drift audit that fails if a public symbol
  isn't referenced by any page. See "Documentation guardrails" below
  for the checklist.
- New UI gestures should call existing verbs through `NogginActions` /
  `Noggin` and `await` the result. Don't reach into the YAML or spawn
  the CLI.
- Don't introduce a `closedAt` field or anything similar. Closure is
  recorded as a note. (We removed `closedAt` deliberately — see
  [`docs/plans/2026-06-api-extraction.md`](../docs/plans/2026-06-api-extraction.md)
  and the surrounding commits.)

## Documentation guardrails

The docs site (`docs/site/`) has three drift-prevention mechanisms.
Understand them before touching the API reference:

- **The API-reference tree is generated per-symbol.**
  [`docs/site/generators/api.mjs`](../docs/site/generators/api.mjs)
  runs TypeDoc against the `.d.mts` entry points listed in
  [`docs/site/typedoc.json`](../docs/site/typedoc.json), then splits
  the output into one page per exported symbol (or a tight cluster of
  related symbols) driven by the `PAGES` manifest at the top of that
  file. Each entry maps `{ slug, title, intro, symbols: [{module, name}] }`
  to a rendered page under `api/`.
- **Every group has a hand-authored overview.** Group index pages
  live under [`docs/site/pages/api/<group>/index.md`](../docs/site/pages/api/)
  and appear at the top of the group in the sidebar. When you add a
  new group in `PAGES`, also add its overview markdown file and its
  nav entry in [`docs/site/template.mjs`](../docs/site/template.mjs).
- **The build audits drift.** `buildApiPages()` fails the whole
  docs build if a public engine symbol isn't referenced by any page
  in `PAGES` (orphaned symbol) or if `PAGES` references a symbol
  TypeDoc didn't emit (ghost entry). The failure message names the
  symbol and the fix. Do not paper over drift by adding the symbol
  to `EXPECTED_ORPHANS` — prefer either routing it to a page or
  marking it `@internal` in the source.

### When you add a public engine export

1. **Type / interface / class** → add an entry to `PAGES` under the
   most-appropriate group. Small related types (e.g. all the verb
   options) share a page; substantial ones (a new `Noggin`-scale
   interface) get their own.
2. **Function** → same. Small related pure functions can share a
   page (see `Path utilities`, `Document utilities`). Standalone
   entry points (`openNoggin`, `bindNogginVerbs`) get their own page.
3. **Constant** → the `Constants` page unless it belongs with a
   specific type semantically.
4. **New provider** → add the `.d.mts` to `typedoc.json`, add the
   module name to `MODULE_FILES` in `api.mjs`, add a
   `MODULE_FALLBACK_SLUGS` entry pointing at the narrative
   `providers/<name>/` page, and write the narrative page. Do NOT
   create per-symbol API pages for provider-specific symbols
   (`openXNoggin`, `xProvider`, `OpenXOptions`, ...); the narrative
   page owns them.
5. **New group of pages under API/** → new PAGES entries + new
   `pages/api/<group>/index.md` overview + new subgroup block in
   `template.mjs`'s `NAV` under the `API` top-level group.
6. Run `node docs/site/build.mjs --out docs/site/dist` locally. The
   drift audit will tell you what's missing.

### When you rename / remove a public engine export

- The audit will flag the manifest entry as a ghost. Update or
  remove the entry in `PAGES`.
- Grep the narrative markdown (`docs/site/pages/**/*.md`) for the
  old name in case anything cross-refs it.

### Other generated pages

The narrative sections stay in `docs/site/pages/**/*.md` — normal
markdown, no generator. Sources of truth for other generated pages
are listed in [`docs/site/README.md`](../docs/site/README.md).

## Documentation hierarchy

- [`README.md`](../README.md) — end-user landing.
- [`CONTRIBUTING.md`](../CONTRIBUTING.md) — anything about *working on*
  noggin (build, test, release, architecture). When in doubt, this is
  where contributor-facing docs go.
- [`cli/README.md`](../cli/README.md) — user reference for the CLI
  binary surface (install, argv, exit codes). Verb/schema/JSON
  envelope reference lives in [`engine/README.md`](../engine/README.md).
- [`engine/SKILL.md`](../engine/SKILL.md) — what the LLM sees when
  invoking noggin. Behavioural protocol for chat agents.
- [`docs/plans/`](../docs/plans/) — historical design proposals,
  frozen at the time they were written. Don't update them when the
  code changes; they're snapshots.
