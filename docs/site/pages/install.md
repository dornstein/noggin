---
title: Install
slug: "install/"
---

# Install

Pick the environment you want. The four experiences (sidebar UI,
agent skill, agent tools, bare CLI) are described on the
[overview page](../).

## VS Code extension

Install from the
[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=davidorn.noggin-vscode).

You get:

- A **sidebar tree** with drag-and-drop reordering.
- A **details pane** with inline-editable notes.
- A **status bar item** showing the active item.
- The **agent skill** loaded into Copilot Chat automatically.
- **Language-model tools** (`#nogginPush`, `#nogginShow`, …) the agent
  can call directly without spawning a CLI subprocess.

See [`extension/README.md`](https://github.com/dornstein/noggin/blob/main/extension/README.md) for
the full feature list.

## Desktop app

Standalone Windows app — no editor, no terminal. Built from the same
`@noggin/ui` tree and details components the VS Code extension uses,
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
- The same **tree + details pane** as the VS Code extension:
  drag-and-drop, inline-editable notes, and keyboard shortcuts
  (<kbd>Space</kbd> toggles done, <kbd>F2</kbd> renames, and so on).
- **Auto-updates** — the app checks GitHub Releases on launch and
  installs newer versions silently in the background.

There's no agent chat built into the app, but you don't need one
there: point the VS Code extension, Copilot CLI, Claude Code, or
Codex at the *same* `.noggin.yaml` file and the desktop window
updates live via its file watcher — a standing "what am I doing"
view while an agent (or you, elsewhere) drives the changes.

> **Windows only for now.** The app is cross-platform-capable Electron,
> but only the Windows installer is wired into the release pipeline
> today. It also isn't code-signed yet, so Windows SmartScreen will
> flag it as an "unknown publisher" on first run — that doesn't affect
> auto-updates, which verify each download's checksum independently.

## Agent plugin

For VS Code, GitHub Copilot CLI, and Claude Code, install via the
Command Palette:

```
> Chat: Install Plugin From Source
  https://github.com/dornstein/noggin.git
```

You get the agent skill plus the bundled CLI. No UI — install the
extension above for that.

For hosts that load MCP servers explicitly rather than agent plugins
(GitHub Copilot CLI, Claude Code), see the
[MCP server reference](../mcp/) for the recommended wiring
(`npx -y noggin-mcp@latest`).

> "GitHub Copilot CLI" here means the agentic
> [`copilot`](https://github.com/github/copilot-cli) CLI — not the
> older `gh copilot` extension to the `gh` command, which is just a
> shell-command suggester and doesn't load skills or MCP servers.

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

Runs on Node 20+.

For MCP hosts (Claude Code, Codex CLI, Copilot CLI, Cursor, VS Code
without the extension), install the dedicated MCP package instead:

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
