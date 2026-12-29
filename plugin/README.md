# noggin plugin

This folder is noggin's plugin distribution. It carries three manifests
side-by-side so the same skill + CLI can be loaded by different plugin
ecosystems:

- [`plugin.json`](./plugin.json) — VS Code / GitHub [`copilot`](https://github.com/github/copilot-cli) [agent-plugin](https://code.visualstudio.com/docs/agent-customization/agent-plugins) format. Declares the skill and the Copilot SDK extension (with `"mcpServers": {}` so Copilot doesn't also spawn the MCP server).
- [`.claude-plugin/plugin.json`](./.claude-plugin/plugin.json) — Claude Code plugin format. Declares the skill and the stdio MCP server inline.
- [`.codex-plugin/plugin.json`](./.codex-plugin/plugin.json) — [OpenAI Codex](https://developers.openai.com/codex/plugins) plugin format. Works in the Codex CLI and Codex app.

All three manifests point at the same [`skills/noggin/`](./skills/noggin/)
directory, so behaviour is identical across hosts.

## Install in VS Code

Open the Command Palette and run:

```
Chat: Install Plugin From Source
```

Then enter:

```
https://github.com/dornstein/noggin.git
```

VS Code will clone the repo and load the plugin from this directory.

## Install in GitHub Copilot CLI

`copilot` has its own plugin marketplace system — there's no Command
Palette in a terminal app:

```
copilot plugin marketplace add dornstein/noggin
copilot plugin install noggin@noggin
```

Or, in a Copilot CLI chat, the slash-command form:

```
/plugin marketplace add dornstein/noggin
/plugin install noggin@noggin
```

## Install in Claude Code

Also its own marketplace system, not a Command Palette:

```
claude plugin marketplace add dornstein/noggin
claude plugin install noggin@noggin
```

Or, in a chat:

```
/plugin marketplace add dornstein/noggin
/plugin install noggin@noggin
```

## Install in OpenAI Codex

Add the repo as a Codex marketplace, then install the plugin from it:

```
codex plugin marketplace add dornstein/noggin
```

Codex resolves that to [`.agents/plugins/marketplace.json`](../.agents/plugins/marketplace.json)
at the repo root, which lists noggin. Open `/plugins` in the Codex CLI
or the Plugins view in the Codex app, pick the **Noggin** marketplace,
and install.

## What you get

- The `noggin` skill, automatically loaded into Copilot Chat when relevant.
- The full CLI under `skills/noggin/noggin.mjs`, runnable directly with Node.
- A stdio **MCP server** (`skills/noggin/noggin-mcp.mjs`) that exposes the
  same verbs as `tools/call` actions. Claude Code launches it from the
  inline `mcpServers` block in `.claude-plugin/plugin.json`; Codex
  launches it from `codex.mcp.json` (named by
  `.codex-plugin/plugin.json`, since Codex doesn't expand
  `${CLAUDE_PLUGIN_ROOT}`). GitHub Copilot uses the extension's native
  tools instead and declares `"mcpServers": {}` in `plugin.json` so it
  doesn't spawn a duplicate MCP server. For hosts that don't load
  plugins, see [MCP setup](#mcp-setup-other-hosts) below.
- A **Noggin canvas** plus native noggin tools for Copilot hosts that load
  Copilot SDK extensions (`extensions/noggin/`). The canvas shows the
  workspace's noggin (`.noggin.yaml` at the workspace root) live, using the
  same tree and details UI as the desktop app
  (drag-and-drop, note editing), plus a read-only
  panel with the agent's own todo list for the chat (hidden on Copilot
  versions without the todo API). The tools are the
  MCP tool table with `noggin` optional, defaulting to that file. The
  extension starts with the chat and switches the plugin's MCP server
  off for that chat, so the agent sees one set of noggin tools.
  The gear button beside **Color titles by state** opens Settings:
  all eight agent co-maintenance switches, display preferences, and
  agent-todo preferences. Changes save automatically for all noggins
  on the machine; agent hooks apply to Copilot chats. The existing
  book button (also reachable from Settings) edits agent instructions.
  Questions agents ask with Copilot's `ask_user` tool show up as cards in
  the noggin instead of forms in the chat, unless you turn off **Agents
  ask questions in the noggin**.
  The first time a new chat adds or changes an item, the noggin opens by
  itself, showing only that chat's items. If you close it, it stays
  closed. To stop it opening by itself, turn off **Open the noggin in new
  chats**.
  Experimental.

The skill teaches the agent when and how to use noggin's `add`, `done`,
`note`, `show`, `move`, `edit`, `link`, and `delete` commands. Full
human reference is in [`skills/noggin/README.md`](./skills/noggin/README.md).

## MCP setup (other hosts)

The MCP server is a stdio process that reads JSON-RPC from stdin and
writes JSON-RPC to stdout. The easiest way to wire it into a host that
isn't a Codex plugin is via npx — no clone, no install, always the
latest version:

```jsonc
{
  "mcpServers": {
    "noggin": {
      "command": "npx",
      "args": ["-y", "noggin-mcp@latest"]
    }
  }
}
```

The `noggin-mcp` npm package ships a single bin of the same name, so
the usual `npx -y <package>@latest` idiom just works.

Every tool call carries a required `noggin` parameter (a canonical
location string like `~/.noggin.yaml`, `./.noggin.yaml`, or
`file:///abs/path.yaml`) so one MCP server can serve multiple noggins
in the same chat. There is no server-wide env-var fallback.

File locations vary by host — e.g. `~/.config/claude/claude_desktop_config.json`
for Claude Code, or `mcpServers` inside `~/.codex/config.toml` for Codex CLI.

### Local install (no npm)

If you'd rather not pull from npm — e.g. you cloned this repo to hack
on it — point the host at the bundled MCP server. The plugin
directory ships **self-contained `.bundle.mjs` files** that have all
dependencies (MCP SDK, `js-yaml`, `noggin-api.mjs`, backends) inlined,
so they run with just Node 22.16+ and no `npm install`:

```jsonc
{
  "mcpServers": {
    "noggin": {
      "command": "node",
      "args": ["/absolute/path/to/noggin/plugin/skills/noggin/noggin-mcp.bundle.mjs"]
    }
  }
}
```

The sibling [`noggin.bundle.mjs`](./skills/noggin/) is the same idea
for the bare CLI — use it directly:

```
node /absolute/path/to/noggin/plugin/skills/noggin/noggin.bundle.mjs show
```

The unbundled `noggin.mjs` / `noggin-mcp.mjs` are present too but they
import `js-yaml` and the MCP SDK from `node_modules`, which the plugin
folder doesn't ship. Use them only if you `npm install` inside `cli/`
and `mcp/` first.

The MCP server exposes the 11 noggin verbs (`noggin_add`, `noggin_done`,
`noggin_show`, …) and returns the same compact text tree as the CLI and
Copilot plugin tools (see the
[text tree format](https://dornstein.github.io/noggin/text-format/)).

## Structure

```
plugin/
├── plugin.json                 # VS Code / Copilot agent-plugin manifest (mcpServers: {})
├── .claude-plugin/
│   └── plugin.json             # Claude Code plugin manifest (inline mcpServers)
├── .codex-plugin/
│   └── plugin.json             # OpenAI Codex plugin manifest
├── codex.mcp.json              # MCP server config (Codex)
├── extensions/
│   └── noggin/                  # Copilot SDK extension, built from ../../copilot/ — do not edit
│       ├── extension.mjs         # SELF-CONTAINED bundle: canvas, native tools, session hooks
│       └── canvas/               # browser bundle of the canvas page (@noggin/ui), from ../../copilot/canvas/
└── skills/
    └── noggin/                  # mirrors ../../engine/ + ../../cli/ + ../../mcp/ — synced at build time
        ├── SKILL.md
        ├── README.md
        ├── noggin.bundle.mjs     # SELF-CONTAINED CLI (this is what plugin hosts run)
        ├── noggin-mcp.bundle.mjs # SELF-CONTAINED MCP server (this is what Codex launches)
        ├── noggin.mjs            # unbundled CLI source (needs npm install in cli/)
        ├── noggin-mcp.mjs        # unbundled MCP server source (needs npm install in mcp/)
        ├── noggin-api.mjs        # typed in-process API
        ├── noggin-api.d.mts      # TypeScript declarations for the API
        ├── providers/            # opener registry (file://, memory://)
        ├── serializers/          # YAML and JSON document codecs
        └── package.json
```

The `skills/noggin/` directory is a synced flat copy of
[`../engine/`](../engine/) + [`../cli/`](../cli/) + [`../mcp/`](../mcp/)
— those three folders are the sources of truth. See
[CONTRIBUTING.md](../CONTRIBUTING.md) for how the sync works.
