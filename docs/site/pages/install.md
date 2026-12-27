---
title: Install
slug: "install/"
---

# Install

Pick the environment you want. The four experiences (visual UI,
agent skill, agent tools, bare CLI) are described on the
[overview page](../).

## Agent plugin + Copilot canvas

For **GitHub Copilot CLI** (`copilot`):

```
copilot plugin marketplace add dornstein/noggin
copilot plugin install noggin@noggin
```

For **Claude Code**:

```
claude plugin marketplace add dornstein/noggin
claude plugin install noggin@noggin
```

For **VS Code** (agent plugin), open the Command Palette and run:

```
> Chat: Install Plugin From Source
  https://github.com/dornstein/noggin.git
```

You get:

- The **agent skill** (`SKILL.md`) plus the bundled CLI and MCP server.
- In Copilot hosts that load Copilot SDK extensions, a live **Noggin
  canvas** (drag-and-drop tree, details pane with inline-editable notes,
  and a read-only agent-todos panel) plus native `noggin_*` tools that
  default to the workspace's `.noggin.yaml`.

For hosts that load MCP servers explicitly rather than agent plugins,
see the [MCP server reference](../mcp/) for the recommended wiring
(`npx -y noggin-mcp@latest`).

> "GitHub Copilot CLI" here means the agentic
> [`copilot`](https://github.com/github/copilot-cli) CLI — not the
> older `gh copilot` extension to the `gh` command, which is just a
> shell-command suggester and doesn't load skills or MCP servers.

## Desktop app

Standalone Windows app — no editor, no terminal. Built from the same
`@noggin/ui` tree and details components the Copilot plugin canvas uses,
plus a sidebar that can list more than one noggin at a time.

1. Grab the latest installer from
   [GitHub Releases](https://github.com/dornstein/noggin/releases/latest) —
   the `noggin-<version>-win-x64.exe` asset.
2. Run it. It's an NSIS installer: pick per-user or per-machine, and
   optionally change the install directory. Desktop and Start Menu
   shortcuts are created for you.
3. Launch **noggin** from the Start Menu.

You get:

- A **sidebar** listing every noggin you've opened — not just the
  current one — with quick switching and an "Open Recent" menu.
- The same **tree + details pane** as the Copilot plugin canvas:
  drag-and-drop, inline-editable notes, and keyboard shortcuts
  (<kbd>Space</kbd> toggles done, <kbd>F2</kbd> renames, and so on).
- **Auto-updates** — the app checks GitHub Releases on launch and
  installs newer versions silently in the background.

There's no agent chat built into the app, but you don't need one
there: point Copilot, Claude Code, Codex, or the CLI at the *same*
`.noggin.yaml` file and the desktop window updates live via its file
watcher — a standing "what am I doing" view while an agent (or you,
elsewhere) drives the changes.

> **Windows only for now.** The app is cross-platform-capable Electron,
> but only the Windows installer is wired into the release pipeline
> today. It also isn't code-signed yet, so Windows SmartScreen will
> flag it as an "unknown publisher" on first run — that doesn't affect
> auto-updates, which verify each download's checksum independently.

## OpenAI Codex

```
codex plugin marketplace add dornstein/noggin
```

Then `/plugins` in the Codex CLI (or the Plugins view in the Codex
app), pick **Noggin**, install. Bundles the skill, the CLI, and the
MCP server.

## Bare CLI

```bash
npm install -g noggin-cli
noggin help

# or, ad-hoc:
npx -y noggin-cli noggin help
```

Runs on Node 22.16+.

For MCP hosts (Claude Code, Codex CLI, Copilot CLI, Cursor, VS Code
via `.vscode/mcp.json`), install the dedicated MCP package instead:

```bash
npm install -g noggin-mcp
# or wire it up via npx in your host's mcpServers config:
#   { "command": "npx", "args": ["-y", "noggin-mcp@latest"] }
```

## What's next

- [Quickstart](../quickstart/) — your first noggin in five minutes.
- [CLI reference](../cli/) — every verb, every flag.
- [MCP server reference](../mcp/) — wiring and the tool list the agent sees.
- [Verb demo](../demo/) — real CLI runs, human vs JSON.
