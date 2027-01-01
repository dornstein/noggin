# Contributing to noggin

Thanks for poking at noggin. This file is for people **working on**
noggin (any of the published artifacts — the CLI, the MCP server, the
agent plugin & Copilot canvas, or the desktop app). If you just
want to **use** noggin, start at the root [README.md](README.md)
instead.

## Repo layout

| Folder | Purpose |
|---|---|
| [`engine/`](engine/) | `@noggin/engine` — the engine source of truth. Data model + verbs (`noggin-api.mjs`), the file/memory providers, the YAML/JSON serializers, the JSON schema, and the agent skill protocol (`SKILL.md`). Host-agnostic; no CLI argv, no host UI. Carries the **canonical repo version** in its `package.json`. |
| [`cli/`](cli/) | The `noggin` CLI — a thin client of `@noggin/engine`. Published to npm as `noggin-cli` (bundled bin in `dist/` produced at `prepack`). |
| [`mcp/`](mcp/) | The `noggin-mcp` stdio MCP server — another thin client of `@noggin/engine`. Published to npm as `noggin-mcp` (bundled bin in `dist/` produced at `prepack`). The tool table lives in the side-effect-free `tools.mjs`, shared with `copilot/`. |
| [`copilot/`](copilot/) | Source for the plugin's Copilot SDK extension: a canvas showing the workspace noggin live, plus native tools built from `mcp/tools.mjs`. The canvas page (`copilot/canvas/`) mounts the shared `@noggin/ui` tree and details (the details, with their splitter, only while a row is selected) and talks noggin-rpc to the per-panel server in `canvas-server.mjs` (server-sent events one way, POST the other). Everything the page can ask that server for is listed in `canvas/panel-requests.ts`. Every call to Copilot goes through `copilot/copilot-bridge/`, and every call to VS Code through `copilot/vscode-bridge/`. Each collaborator's icon sits on the last item it read or changed (from any channel), and goes away once it has been inactive for 10 minutes; the shared tree works this out itself, in every host. A chat that joins a noggin gets an icon that fits its topic, chosen by a small model call that doesn't show in the chat (`collaborator-icon.mjs`). Below them, a separate read-only panel (`canvas/AgentTodos.tsx`, fed by `agent-todos.mjs`) shows the runtime's session todo list. `scripts/sync-skill.mjs` bundles the extension and the page into `plugin/extensions/noggin/` (with no `extension.json`, so the extension starts with the session); building the page needs `npm install` in `ui/` and `rpc/`. Experimental spike. |
| [`plugin/`](plugin/) | The plugin distribution. Carries three manifests side-by-side: `plugin.json` for VS Code / GitHub Copilot (`mcpServers: {}`, using the extension's native tools), `.claude-plugin/plugin.json` for Claude Code (inline `mcpServers`), and `.codex-plugin/plugin.json` for OpenAI Codex (`codex.mcp.json`). All three point at the same synced copy of `engine/` + `cli/` + `mcp/`. |
| [`.agents/plugins/marketplace.json`](.agents/plugins/marketplace.json) | The Codex marketplace manifest. Lets `codex plugin marketplace add dornstein/noggin` resolve to this repo and surface the plugin in the Codex plugin directory. |
| [`desktop/`](desktop/) | Standalone Electron + React desktop app. Hosts the engine in the main process behind `createNogginRpcServer` and renders the shared `@noggin/ui` components over Electron IPC. Windows-first. |
| [`ui/`](ui/) | `@noggin/ui` — a workspace package of React components (Tree, Details, NoteEditor, ContextMenu, Icon) shared by the Copilot plugin canvas, the desktop app, and the docs playground. Pure presentation with handler props — no host APIs. Consumed via `file:` deps. |
| [`settings/`](settings/) | `@noggin/settings` — machine-wide settings shared by every host: a declared list of settings, each global or per-noggin, stored in `~/.noggin/settings.json` (or `$NOGGIN_HOME/settings.json`). Hosts serve it to their UIs over noggin-rpc (`settings.*`); components read it with `useSetting` from `@noggin/ui`. See [`settings/README.md`](settings/README.md). |
| [`identity/`](identity/) | `@noggin/identity` — finds the IDs a person can work under on this computer (from git, GitHub, or Entra) and picks the one to start with. The apps' backends and the CLI use it, so a person is the same everywhere. It has no dependencies, and never sees a password or token: it runs `git`, `gh`, and `az`, and reads what they print. |
| [`docs/`](docs/) | Documentation about the project itself. See [`docs/plans/`](docs/plans/) for historical design proposals. |
| [`scripts/sync-skill.mjs`](scripts/sync-skill.mjs) | Copies `engine/*` + `cli/noggin.mjs` + `mcp/noggin-mcp.mjs` into the consumer skill folders. Run after editing anything under `engine/`, `cli/`, or `mcp/`. CI rejects merges where the copies have drifted. |

The canvas's Agent todos header has icon-only status filters while expanded.
A pressed filter hides that status, using the same glyph and color as the rows.
Filters start off (all statuses visible). Which statuses are filtered out and
whether the panel is collapsed are the global settings
`agentTodos.hiddenStatuses` and `agentTodos.open`, so both survive reloads.

In multi-session Hosts such as VS Code Agent Host, a **Host Session**
(`hostSessionId`) contains one `main` **Host Chat** plus zero or more sibling
nested **Host Chats** (`hostChatId`), each backed 1:1 by a flat **Harness
Conversation** (`harnessConversationId`, which the Copilot SDK exposes as
`sessionId`). Each Copilot extension instance resolves its exact `hostChatId`
with `copilot/own-chat.mjs`: VS Code doesn't say which chat an extension is in,
but `send_message` refuses the chat that calls it, so asking it to cancel a
message that doesn't exist tells them apart. This runs in the background, only
in allow-all mode (in others VS Code may ask the user to approve it), and the
answer is kept in `~/.noggin/state.db` by conversation. Never call
`get_session_context` on other chats: reading a chat wakes it and starts its
extensions, noggin included. Opening the panel waits only for
`get_current_session`. Each instance stamps Collaborators as
`agent:copilot/<hostChatId>`, and refreshes live per-Host-Chat titles
(including manual UI renames) and `busy` presence from `get_current_session`
and `list_sessions` every five seconds (two while a chat is working on an item)
while a canvas can be seen, and at once when it comes back into view. Single-conversation CLI Hosts without
`get_current_session` fall back to `agent:copilot/<harnessConversationId>` with
titles from `session.title_changed` / `events.jsonl`. The noggin each chat has
open is kept in `~/.noggin/state.db` by `harnessConversationId`. A new nested
chat starts on the one its Host Session's main chat has open.

Archiving a chat from noggin (a notification card or a collaborator's archive
button) goes through `copilot/chat-archiver.mjs`, which works for any chat,
including the one you're in. VS Code's `archive_chat` refuses the chat that
calls it, so the request is left in `~/.noggin/state.db` for a noggin in
another chat, or for a short-lived helper chat when none is running.
Only a user's click may ask for this. Don't expose it as an agent tool.

The promise to users is that a collaborator is archived exactly when its chat
is. `copilot/collaborator-sync.mjs` keeps it by copying each chat's current
state, so don't add code that reacts to a single archive or unarchive. A chat
VS Code doesn't list isn't necessarily deleted: it may belong to a command-line
agent, another computer, or another copy of VS Code.

## How saving works

Any number of chats, apps, and commands can change the same things at once,
and any of them can be killed or frozen at any moment.

- **Noggin files and `settings.json`** are saved by
  [`engine/providers/safe-file.mjs`](engine/providers/safe-file.mjs). It's the
  only code that may write them.
- **Everything else noggin keeps on a machine** (cards, the noggin each chat
  has open, chats waiting to be archived, and each chat's folder, branch, last
  activity, and what it's reading) is in one SQLite database,
  `~/.noggin/state.db`, through
  [`settings/src/state-db.ts`](settings/src/state-db.ts). Noggins appear in it
  only as URIs, so it works the same for every provider.
- **SQLite is Node's own** (`node:sqlite`), which is why noggin needs Node
  22.16 or later. Always open it through `engine/providers/sqlite.mjs`.
- **Nothing but SQLite may open `state.db` or a `lock.db`,** not even to read
  or copy it. On Mac and Linux, closing the file any other way silently drops
  the locks the process holds on it.

Each step is there because leaving it out loses someone's work in some rare
order of events. After changing either file, run:

```bash
node scripts/check-protections.mjs
```

It takes each protection out in turn and checks that a test notices. If you
add one, add it to the list there. The design and its reasons are in
[docs/plans/2026-12-reliable-saving.md](docs/plans/2026-12-reliable-saving.md).

## How the synced skill bundle works

`engine/` (engine + skill protocol), `cli/` (CLI), and `mcp/` (MCP server)
are the sources of truth. `plugin/skills/noggin/` is an auto-synced flat
copy of those three source roots, refreshed by
[`scripts/sync-skill.mjs`](scripts/sync-skill.mjs) (which also builds
`plugin/extensions/noggin/` from `copilot/`). The other consumers
(`desktop/`, `ui/`) depend on `@noggin/engine` as a workspace package and
have no `skills/` folder.

The sync also produces two **self-contained `.bundle.mjs` files** in each
destination via esbuild:

- `noggin.bundle.mjs` — bundled CLI (entry: `cli/noggin.mjs`).
- `noggin-mcp.bundle.mjs` — bundled MCP server (entry: `mcp/noggin-mcp.mjs`).

Each bundle inlines the MCP SDK, `js-yaml`, and the engine
(`noggin-api.mjs` + providers + serializers), so it runs with just
Node 22.16+ and no `npm install`. The plugin distribution
(`plugin/skills/noggin/`) ships those bundles to Codex and any other
host that loads the plugin folder as-is.

Workflow:

1. Edit something under `engine/`, `cli/`, or `mcp/` (e.g. add a verb,
   tweak the skill, fix a doc).
2. Run `node scripts/sync-skill.mjs` from the repo root.
3. Commit the changes (both the source edits and the synced copies).

The release pipeline and the CI workflow both run the sync script and
fail the build if the working tree shows drift after running it. So
even if you forget step 2 locally, you'll catch it before merging.

The synced files all start with an `<!-- AUTO-SYNCED FROM engine/… -->`
or `// AUTO-SYNCED FROM cli/…` banner. **Don't edit them directly** —
your edits will be overwritten the next time anyone runs the sync
script.

## Building

### CLI

```bash
cd cli
npm install
npm test            # node --check + CLI smoke tests
```

The CLI has zero build step — it's plain JS modules.

### Plugin

The plugin is the generated `skills/noggin/` and `extensions/noggin/`
directories (both produced by `node scripts/sync-skill.mjs`) plus three
manifests:

- `plugin/plugin.json` — VS Code / GitHub Copilot agent-plugin format
  (declares `"mcpServers": {}` so Copilot uses the extension's native
  tools without spawning `noggin-mcp`). Install via the Command Palette
  with `Chat: Install Plugin From Source` pointing at the repo.
- `plugin/.claude-plugin/plugin.json` — Claude Code plugin format
  (declares `noggin-mcp` inline under `mcpServers`). Surfaced via
  [`.claude-plugin/marketplace.json`](.claude-plugin/marketplace.json).
- `plugin/.codex-plugin/plugin.json` — OpenAI Codex plugin format.
  Surfaced via [`.agents/plugins/marketplace.json`](.agents/plugins/marketplace.json)
  at the repo root; users install with
  `codex plugin marketplace add dornstein/noggin`.

The manifests are hand-maintained — they're not generated. If you
change one (version bump, new `interface` field, etc.), consider
whether the others need the same edit.

A local install copies `plugin/` into `~/.copilot/installed-plugins/`,
and Copilot loads that copy, not your working tree. After rebuilding
with `node scripts/sync-skill.mjs`, refresh the copy with
`copilot plugin update noggin` (it re-copies from the recorded source
path even when the version is unchanged), then reload extensions in
the running session with the agent's `extensions_reload` tool.

## Testing

```bash
cd engine
npm install
npm test            # engine + CLI golden test suite
```

The golden suite exercises pure engine semantics and spawns the CLI as a
subprocess, asserting on its JSON / stderr / exit code. See the
[testing strategy](docs/site/pages/contributors/testing.md) for the
full four-tier matrix across `engine/`, `cli/`, `mcp/`, `rpc/`,
`settings/`, `identity/`, `ui/`, `desktop/`, and the docs playground.

## Words

What noggin calls things, on screen and in code, is in
[docs/words.md](docs/words.md). Read it before naming anything or changing text
users see. Words change only with David's agreement.

## Architecture in one paragraph

What each part is responsible for, and what must not leak between them, is in
[docs/architecture-boundaries.md](docs/architecture-boundaries.md). Read it
before changing code. Boundaries change only with David's agreement.
`node scripts/check-boundaries.mjs` checks that each part imports only what
the map there says it may.

`engine/noggin-api.mjs` is the source of truth for noggin's behaviour.
It exports stateless verb functions (`verbs.add`, `verbs.done`, …) and
provider-backed `Noggin` handles (cached store + file watcher + events).
`cli/noggin.mjs` is a thin CLI wrapper around `@noggin/engine`;
`mcp/noggin-mcp.mjs` is the stdio MCP server. The Copilot plugin
extension (`copilot/`) and the desktop app (`desktop/`) each host the
engine behind `createNogginRpcServer` and render `@noggin/ui` against a
`RemoteNoggin`. One code path; many surfaces.

For the detailed pre-implementation design, see
[`docs/plans/2026-06-api-extraction.md`](docs/plans/2026-06-api-extraction.md).

## Docs stay in sync via a build-time audit

The docs site's API reference (`docs/site/pages/api/**`) is generated
per-symbol from `engine/**/*.d.mts` and routed to pages by an
explicit manifest in
[`docs/site/generators/api.mjs`](docs/site/generators/api.mjs).
`buildApiPages()` runs a drift audit as part of the docs build:

- Every `@public` engine export must be referenced by some entry in
  the `PAGES` manifest. Orphans fail the build.
- Every `PAGES` entry must reference a symbol TypeDoc still emits.
  Ghosts fail the build.

So **adding a public export means also adding a page manifest entry**
— the same commit, not "we'll write the docs later." When you add a
new export the failure message tells you exactly what to add and
where. Full checklist + patterns are in
[`docs/site/README.md`](docs/site/README.md) under "API-reference
authoring."

## Why noggin is shaped this way

The product shape (tree, several items in flight, append-only notes,
closure-as-note, plain-text-on-disk, non-blocking verbs, the
agent's one-line change summary, …) is grounded in cognitive-science research
about working memory, interruption, prospective memory, and the
emerging cognitive costs of LLM use. The framework lives in
[`docs/cognitive-foundations/`](docs/cognitive-foundations/):

- [`principles.md`](docs/cognitive-foundations/principles.md) —
  the eight design principles.
- [`design-rationale.md`](docs/cognitive-foundations/design-rationale.md) —
  every significant decision mapped to the principle(s) it serves.
- [`research/`](docs/cognitive-foundations/research/) — the
  underlying literature, one file per topic.
- [`open-questions.md`](docs/cognitive-foundations/open-questions.md) —
  disputed claims and live tensions in the framework.

Before adding a major feature, check whether it sits cleanly
against the principles. If it works against one, the framework
isn't a veto — but the proposal needs an explicit justification.

## Releasing

Releases are **unified and fully automated**. One source-of-truth
version lives in `engine/package.json`. Every push to `main` may bump
that version and publish **everything** at once: the `noggin-cli` npm
package, the `noggin-mcp` npm package, and a GitHub Release tagged
`v<X.Y.Z>` with the Windows desktop installer attached.

### The workflow

[`.github/workflows/release.yml`](.github/workflows/release.yml)
runs on every push to `main` and decides whether to release using
the rules below. When it does release:

1. Runs `node scripts/bump-version.mjs <kind>` to bump the unified
   version in `engine/package.json` and propagate it to every other
   `package.json` (`cli/`, `mcp/`, `desktop/`, `ui/`, `rpc/`,
   `settings/`, `identity/`), plus `plugin/plugin.json`,
   `plugin/.claude-plugin/plugin.json`,
   `plugin/.codex-plugin/plugin.json`,
   `.claude-plugin/marketplace.json`, and the matching
   `package-lock.json` files.
2. Runs `node scripts/sync-skill.mjs` so the synced copies under
   `plugin/skills/noggin/`, the `.bundle.mjs` artifacts, and
   `plugin/extensions/noggin/` all pick up the new version.
3. Smoke-tests both bundles.
4. Commits the bump (with `[skip release]` to break the loop), tags
   it `v<X.Y.Z>`, pushes both.
5. Publishes `noggin-cli` and `noggin-mcp` to npm (via OIDC Trusted
   Publishing — no tokens; the trust relationship is configured on
   each package against the workflow filename `release.yml`).
6. Creates a GitHub Release with links to the packages in the body,
   then runs the `desktop-installer` job on Windows to build and
   attach the NSIS installer (`noggin-<X.Y.Z>-win-x64.exe`).

### When does it actually release?

Whether a push triggers a release is decided in priority order:

1. **Loop guard.** Skip if the head commit is from `github-actions[bot]`
   (the workflow's own bump commit).
2. **Explicit opt-out.** Skip if the commit message contains
   `[skip release]`.
3. **Explicit opt-in.** Release if the commit message contains
   `[force release]` (overrides the path-allowlist check below).
4. **Path allowlist.** Skip if every changed file is in the
   non-shipping set; otherwise release.

The non-shipping set:

- `docs/**`, `memories/**`
- `README.md` (repo root)
- `CONTRIBUTING.md`
- `LICENSE`
- `CHANGELOG.md` *(deliberately non-shipping — release notes are
  edited as part of the same commit that bumps the version, not as
  standalone pushes)*
- `.github/**`, `.vscode/**`
- `.gitignore`, `.gitattributes`, `.editorconfig`, `.npmrc`,
  `.prettierrc*`, `.eslintrc*`

Anything outside that set — `cli/**`, `mcp/**`, `engine/**`,
`copilot/**`, `plugin/**`, `desktop/**`, `ui/**`, `rpc/**`,
`settings/**`, `identity/**`, `scripts/**` — is shipping and triggers a release.

### Why `main` is unprotected

The release workflow uses the default `GITHUB_TOKEN` (with
`permissions.contents: write`) to push its version-bump commit
directly to `main`. That means **the `main` branch ruleset must
not contain a `pull_request` or `required_status_checks` rule** —
both would reject the bot's push. The current ruleset on `main`
only enforces `deletion` and `non_fast_forward` (no force-push, no
branch deletion). CI still runs on every push and surfaces failures,
but it doesn't gate the push.

If you ever want PR-gated `main`, you'll need to swap the workflow
over to a fine-grained PAT stored as a secret (e.g. `RELEASE_PAT`)
and add that PAT's owner to the ruleset bypass list. The default
`GITHUB_TOKEN` can't be added as a bypass actor on a personal repo.

### Controlling the bump

Default behaviour is a **patch** bump. Override per commit by
including a marker in the commit message:

| Marker | Effect |
|---|---|
| `[minor]` | Bump the minor version (`0.4.x` → `0.5.0`) |
| `[major]` | Bump the major version (`0.x.y` → `1.0.0`) |
| `[release X.Y.Z]` | Set the version explicitly (e.g. `[release 1.0.0]`) |
| `[skip release]` | Don't release at all (use even when shipping paths changed but you don't want to publish) |
| `[force release]` | Release even if only non-shipping paths changed |

The bump-commit the workflow creates back-references itself with
`[skip release]` so it never re-triggers the workflow. GitHub Actions
also won't re-trigger workflows on commits authored by `GITHUB_TOKEN`,
so the loop is doubly guarded.

### Bumping the version locally (without releasing)

```bash
node scripts/bump-version.mjs                # print current
node scripts/bump-version.mjs patch          # 0.4.0 -> 0.4.1
node scripts/bump-version.mjs minor          # 0.4.0 -> 0.5.0
node scripts/bump-version.mjs 1.0.0          # explicit
node scripts/sync-skill.mjs                  # propagate to synced copies + bundles
```

Useful when you want to commit a manual version change inside a
larger commit, or to dry-run what the workflow would do.

### Typical flow

```bash
# Working on main directly
git add .
git commit -m "Polish details pane spacing"
git push origin main      # → workflow bumps patch, publishes everything
```

```bash
# Docs-only change — no release
git commit -m "Tighten README intro"
git push origin main      # → workflow skips (README is non-shipping)
```

```bash
# Big change worth a minor bump
git commit -m "Add `archive` verb [minor]"
git push origin main      # → workflow bumps 0.4.x -> 0.5.0
```

```bash
# Bigger change: minor bump
git commit -m "Add inline rename to tree rows [minor]"
git push origin main      # → 0.x.0 release
```

```bash
# Docs-only edit; don't burn a version
git commit -m "Fix typo in CHANGELOG [skip release]"
git push origin main
```

### Things that can go wrong

- **Sync drift.** CI fails with "plugin/skills is out of sync". Run
  `node scripts/sync-skill.mjs` and commit.
- **npm version already exists.** You bumped to a version that's
  already published. Bump again.

## npm Trusted Publishing (OIDC)

There is **no `NPM_TOKEN` secret**. Both npm packages (`noggin-cli` and
`noggin-mcp`) authenticate to npm via OIDC: GitHub Actions mints a
short-lived token at publish time, npm validates it against a trust
relationship configured on each package. Benefits over a long-lived
token:

- Nothing to rotate.
- Nothing to leak.
- npm auto-generates provenance attestations for each publish.

Trust is configured at
[npmjs.com → noggin-cli → Settings → Trusted Publishers](https://www.npmjs.com/package/noggin-cli/access)
and
[npmjs.com → noggin-mcp → Settings → Trusted Publishers](https://www.npmjs.com/package/noggin-mcp/access)
with the GitHub repo `dornstein/noggin` and workflow filename
`release.yml`. **If the workflow file is ever renamed, both npm-side
configs must be updated to match** — otherwise the publish steps fail
with `ENEEDAUTH`.

## Commit conventions

No strict convention. Reasonable advice:

- One concern per commit (refactor vs feature vs docs).
- First line a complete sentence, capitalised. Imperative tense
  preferred ("Add inline rename" not "Added inline rename").
- Body wraps at ~72 columns. Explain *why*, not what — the diff shows
  what.
- Use the `[minor]` / `[major]` / `[skip release]` markers (above) when
  you want non-default release behaviour.

## License

MIT. See [LICENSE](LICENSE). By contributing you agree that your
contributions are licensed under the same terms.
