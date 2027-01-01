# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> **Versioning:** as of v0.4.0 noggin uses **one unified version** across
> every artifact — the VS Code extension, the `noggin-cli` and
> `noggin-mcp` npm packages, and both plugin manifests. New release
> headings are `## [v0.X.Y]`; older per-artifact headings
> (`[extension-v…]`, `[cli-v…]`) are kept for historical reference. The
> source of truth is `engine/package.json`; see
> [CONTRIBUTING.md](CONTRIBUTING.md#releasing) for the release
> pipeline.

## [Unreleased]

### Changed

- **Repo restructure.** Three changes:
  1. The MCP server moved from `cli/noggin-mcp.mjs` to its own top-level
     folder, `mcp/`, and is now published as a separate npm package
     (`noggin-mcp`). Install with `npm i -g noggin-mcp` or wire up via
     `npx -y noggin-mcp@latest`. The `noggin-cli` package no longer
     ships a `noggin-mcp` bin.
  2. `desktop/` and `ui/` no longer carry a vendored `skills/noggin/`
     copy of the engine source; both now depend on `@noggin/engine` as
     a workspace package like `extension/` already did.
  3. The agent skill protocol (`SKILL.md`) moved from `cli/` to
     `engine/`. It always described the verb protocol, not the CLI
     binary specifically; the new home matches that. The canonical
     repo version source also moved from `cli/package.json` to
     `engine/package.json` for the same reason.

### Added

- **MCP server** (`mcp/noggin-mcp.mjs`) — stdio Model Context Protocol
  server that exposes the 11 noggin verbs as `tools/call` actions for
  hosts that don't see the VS Code language-model tools (GitHub Copilot CLI,
  Claude Code, Codex CLI). Returns the same canonical JSON envelope
  as the CLI. Codex plugins auto-launch it via `plugin/.mcp.json`;
  other hosts can wire it up manually — see `plugin/README.md` and
  `mcp/README.md`.

### Changed

- **JSON contract overhaul.** Every verb now emits a stable envelope
  (`ok`, `verb`, `view`, plus verb-specific payload). `view` is a
  recursive `ViewNode` tree (spine + peers + optional descendants)
  with a whitelisted node shape. Field rename: `pushedAt` →
  `createdAt`. Absolute paths are canonical `/1/2/3`.
- **Lifecycle verbs unified.** `set-state` and `retitle` collapsed
  into a single `set` verb — then renamed to **`edit`** for clarity.
  `edit --done` / `edit --open` / `edit --title <text>` (combinable).
  Closing is idempotent; reopening with `--open` does NOT touch notes.
- **Flag naming consistency pass.** All multi-word flags now use
  hyphens and a `--with-*` prefix where they extend output:
  - `--undone` → `--open`
  - `--closeall` → `--close-all`
  - `--nokids` → `--no-children`
  - `--notes` → `--with-notes`
  - `--allup` / `--alldown` / `--all` → `--with-siblings` /
    `--with-descendants` / `--with-all`
  - `--debug` → `--with-json`
- **Extension** — language-model tool `noggin_set` → `noggin_edit`;
  state enum `"undone"` → `"open"`; command `noggin.undone` →
  `noggin.reopen` ("Mark Undone" → "Reopen").
- **Error code** `nothing-to-set` → `nothing-to-edit`.

## [v0.29.0] - 2026-12-31

### Added

- **Several people can share a noggin.** Your changes are now saved under your
  own ID instead of `user`, so yours and a teammate's stay apart. noggin starts
  with your git email.
- **Choose who you work as** from the button with your initials, at the lower
  left in the panel and at the top of each noggin in the desktop app. Pick an
  email or account set up in git, GitHub, or Microsoft Entra, or type another
  email. noggin never signs you in, and doesn't check who you are.
- **Put your name to older changes.** When you open a noggin that has changes
  saved as `user`, noggin asks whether they're yours.

### Changed

- The `noggin` command saves changes under the same ID as noggin's apps. Pass
  `--by`, or set `NOGGIN_BY`, to record someone else.

### Fixed

- The palettes around the edge of the panel no longer stay open after you pick
  something from their menus.

## [v0.28.0] - 2026-12-31

### Added

- **Rename a chat from noggin.** Double-click a chat's name on its pill or its
  card. The chat is renamed in VS Code too, and renaming a session's main chat
  renames the session. This works only where VS Code lets noggin rename chats;
  elsewhere, names can't be edited.
- **Orient shows waiting items,** in their own **Waiting** group, with what each
  one is waiting on.
- **Archive a chat from its empty view.** When you narrow a view to a chat that
  has no unfinished work and no cards, the view offers to archive it.
- **Two more animations:** a title changes in place when a chat renames an item,
  and a skill you run on the whole noggin sends its card out of the menu.

### Changed

- **Everything | This chat** shows which chat it is, with its icon, name, and
  color. Pointing at it opens that chat's card.
- Narrowing a view to one person or chat now also shows everything under the
  items they worked on. Pulse still lists only their own changes.
- The palettes around the edge of the panel open once the pointer rests on them,
  not when it passes over.
- A notification card's tab shows only the chat's icon. Point at it for the name.
- The **Simple** animations now show the same changes as the other looks.

### Fixed

- Orient no longer leaves out work in progress under a finished item, or
  not-started items beside the active work.

## [v0.27.0] - 2026-12-30

### Added

- **Animations show what just changed.** Items slide when they move or go to
  another group, a finished item shows what it frees up, and a chat's work
  flows out of that chat. Choose **Neuron** (the default), **Living cell**,
  **Droplet**, **Simple**, or **Off** under **Animations** in Global settings.
- **Demos** play noggin's features by themselves in the panel, on a sample
  noggin that never touches yours. Turn on **Show demos** in Global settings.
  **Slow** runs them, and every other animation, at half speed.
- **A chat's card lists what it made or looked at:** pull requests, issues,
  commits, websites, and files, each a link. An eye marks what it only looked
  at. Older chats show theirs after they next run.

### Fixed

- A new item no longer changes identity for a moment as it's saved.

## [v0.26.0] - 2026-12-29

### Added

- **The noggin opens by itself in a new chat,** the first time that chat adds
  or changes an item, showing only that chat's items. If you close it, it
  stays closed. To stop it opening by itself, turn off **Open the noggin in
  new chats** in Global settings.
- **Everything | This chat** narrows any view to what one person or chat has
  worked on.
- **Export to Markdown…** in the global menu copies or saves the whole noggin,
  with or without notes.
- Pointing at an item shows its most likely next actions, without selecting it
  first.
- Cards show under their items in Pulse too.

### Changed

- **Orient groups work into streams.** A stream is an item with something
  active in it, plus everything under it. Streams are listed by the day they
  were last active, and stay through the day after their active work is done.
  An item with a card counts as active.
- When a view is empty, it says why, and offers to undo what's hiding items.
- Archiving a main chat asks first only when it takes nested chats or a
  worktree with it, and says which.
- Agents are reminded to start or add an item before they change files, not
  just at the end.
- Noggin says "person", "chat", and "session" the same way everywhere.

### Removed

- The Markdown view. Use **Export to Markdown…** instead.

## [v0.25.0] - 2026-12-29

After updating, restart every chat and app that uses noggin. Older versions
can't open a noggin that this version has saved.

### Changed

- **Live details about chats are no longer saved in the noggin.** When a chat
  was last active, what it's reading, and its folder and branch are kept on
  your computer instead. Reading an item or switching branches no longer
  changes the noggin file, so there's less to commit and merge.
- Folders and branches show only for chats in the app you're looking at. The
  desktop app has no chats of its own, so it no longer shows them.

### Fixed

- A chat no longer looks active in its own canvas long after it has stopped.

## [v0.24.0] - 2026-12-28

### Changed

- **Waiting and failing look the same everywhere.** Whatever you clicked
  turns into a spinner while noggin waits, and you can cancel it there. If
  it fails, the same spot shows the error, with Try again. Errors no longer
  appear in a banner away from what you did. This covers starting,
  archiving, and messaging chats, running skills, edits, dialogs, and the
  settings screens, in both apps.
- An edit that can't be saved is undone, and its item says why.
- The desktop app's window asks the app for everything over one connection,
  so canceling and errors work there the same way.

### Added

- In the plugin, when VS Code is slow to answer or stops answering, one spot
  at the end of the title row says so, and says what may be out of date.

## [v0.23.0] - 2026-12-28

### Changed

- Quick add and the new child box have a separate box for the description.
  Open it with its icon or Shift+Enter. Pasting several lines puts the
  first in the title and the rest in the description.
- Notes and cards show who they're from, the time, and their buttons on
  small tabs along the bottom.
- Each app's settings screen shows only the settings that work in that app.
- Submenus you've pinned open are remembered in your settings, so they're
  the same in every app. Pin yours again after updating.

### Added

- When a VS Code bug would keep your answer from reaching another chat, the
  card says so, and offers to open that chat so you can answer there.

## [v0.22.0] - 2026-12-28

After updating, restart every chat and app that uses noggin. An old and a
new version saving at the same moment can lose a change.

### Changed

- **Noggin needs Node 22.16 or later**, for its built-in SQLite. The
  desktop app moves to Electron 45.
- **Saving is reliable when several chats, apps, and commands save at
  once,** or when one of them is killed or stuck. Noggin files and
  `settings.json` are saved under an operating-system lock that can't be
  left behind, and a file that's suddenly empty or missing is never saved
  over. If noggin says a change wasn't saved, it wasn't.
- **Cards, the noggin each chat has open, and archive requests** are kept
  in one database, `~/.noggin/state.db`. Old cards and panel state aren't
  carried over.
- **An item's full list of actions opens from a "…" button** or by
  right-clicking the item. The selected item shows only its most likely
  next actions.
- Notes and cards line up with the item they belong to, and notes have
  the same icon everywhere.

### Added

- In-progress items show the first line of their latest note. Hover it to
  read the whole note, formatted.
- Agents say what they're doing on the card that shows they're working,
  from the start and about every two minutes. The
  `agent.progressReminder` setting turns the reminders off.
- Quick add can be collapsed to a "+", and grows to fit long text.

### Fixed

- Opening noggin no longer shows a warning when VS Code hasn't finished
  registering the chat yet.
- A failed background save no longer stops the chat's noggin.

## [extension-v0.1.2] - 2026-06-18

Retry release: `0.1.1` published successfully per the workflow log but
did not appear in the Marketplace gallery within 10 minutes. Bumping
to `0.1.2` to retry through the same pipeline.

## [extension-v0.1.1] - 2026-06-18

First exercise of the GitHub-Actions release pipeline (no behavioural
changes vs `0.1.0`, which was published manually). All `[Unreleased]`
items below moved into this release.

### Added

- **CLI** (`cli/noggin.mjs`) — single-file ES module, depends only on
  `js-yaml`. Verbs: `push`, `add`, `move`, `goto`, `done`, `pop`,
  `edit`, `show`, `note`, `delete`, `where`, `help`.
  Stable `--json` output contract; exit code 1 = runtime/state, exit code
  2 = usage/parse/invalid.
- **In-process API** (`cli/noggin-api.mjs` + `cli/noggin-api.d.mts`) —
  source of truth for noggin behaviour. Stateless verb functions
  (`apiPush`, `apiAdd`, …) plus a `Noggin` class with cached store,
  file watcher, `onDidChange` / `onDidError`, and deep-frozen snapshots.
  Both the CLI and the VS Code extension consume it.
- **Golden CLI test suite** — 108 tests covering every verb, placement,
  path syntax, error code, JSON shape, and file-resolution path.
- **Agent plugin** (`plugin/`) — VS Code / GitHub Copilot CLI / Claude
  Code-compatible plugin that ships the skill and CLI.
- **VS Code extension** (`extension/`) — ESM extension built with tsc
  (host) + esbuild (webview):
  - Custom React tree view (react-arborist) with full path numbering,
    inline state-toggle icon, and drag-and-drop that supports dropping
    on a parent or between siblings with a labeled insertion cursor.
  - Details webview with inline-editable title, Markdown-rendered notes,
    quick-add affordance, and view-title icons for Add Child / Move Up /
    Move Down / Delete.
  - Status bar item with friendly file label and full-path tooltip.
  - 11 language model tools (`#nogginPush`, `#nogginAdd`, etc.) so the
    Copilot agent can drive noggin without spawning the CLI.
  - Per-workspace noggin file tracking via workspace state.
- **Skill** (`cli/SKILL.md`) — agent guide for the working-memory
  tree, kept in sync into both consumer packages by
  `scripts/sync-skill.mjs`.
- **Item schema**: `key`, `parentKey`, `title`, `done`, `createdAt`,
  `notes[]`. A system-generated `closed` note is appended whenever an
  item transitions from open to done; its timestamp is the close time
  (no separate `closedAt` field).
- **CI** runs the CLI smoke test and the full golden test suite, plus
  verifies that the skill copies are in sync with `cli/`.

### Architecture notes

- The CLI is a thin wrapper over the API. Both end-user interfaces
  (the CLI and the extension) share the same code path.
- The extension is fully ESM (`type: module`, `module: Node16`,
  `.js`-suffixed relative imports). The tree view runs as a React
  webview bundled by esbuild; React/react-dnd/react-arborist are
  inlined into the bundle, not shipped as runtime dependencies.
- Reading: extension reads from the API's deep-frozen in-memory
  snapshot, kept fresh by an `fs.watch` on the YAML file.
- Writing: extension calls verb methods on the API in process.
  No `child_process.spawn`, no JSON round-trip.

See [`docs/plans/2026-06-api-extraction.md`](docs/plans/2026-06-api-extraction.md)
for the original design proposal that drove the extraction.
