---
title: noggin
slug: ""
---

<div class="hero">
  <h1>noggin</h1>
  <p>A working-memory tree for in-flight work — your second brain for the stuff you can't fit in your head.</p>
  <a class="cta" href="quickstart/">Get started</a>
</div>

Items form a tree, numbered like an outline. Several items can be in
flight at once. Done items stay in the tree so you can see what got
finished.

```
1 ◑ ship v1 of noggin
  1.1 ✓ build a demo script
  1.2 ✓ create a documentation file
  1.3 ○ perform final testing
  1.4 ○ create a PR
  1.5 ○ complete the PR
```

## Quick taste

```bash
$ noggin add "ship v1"
$ noggin add "write the README" --into 1
$ noggin add "wire up tests" --into 1     # side-quest under ship v1
$ noggin note 1.2 "tried jest, going with node:test"
$ noggin done 1.2                         # finish the side-quest
$ noggin show
- 1 ○ ship v1 [i-20260616-184501-3c9a1e]
  - 1.1 ○ write the README [i-20260616-184512-7b2f40]
  - 1.2 ✓ wire up tests [i-20260616-184644-f04bf5]
```

The CLI is the source of truth. Everything else — Copilot plugin canvas,
desktop app, agent plugin, MCP server — wraps the same verbs.

## Where noggin runs

| Environment | Visual UI | Agent skill | Agent tools | Bare CLI |
|---|:---:|:---:|:---:|:---:|
| **GitHub Copilot** — agent plugin | <span class="yes">✓</span> canvas | <span class="yes">✓</span> auto | <span class="yes">✓</span> native tools / MCP | <span class="yes">✓</span> |
| **Desktop app** — standalone Windows app | <span class="yes">✓</span> | <span class="no">—</span> | <span class="no">—</span> | <span class="yes">✓</span> |
| **Claude Code** — agent plugin | <span class="no">—</span> | <span class="yes">✓</span> via plugin | <span class="yes">✓</span> MCP | <span class="yes">✓</span> |
| **OpenAI Codex** — CLI + app | <span class="no">—</span> | <span class="yes">✓</span> via plugin | <span class="yes">✓</span> MCP | <span class="yes">✓</span> |
| **VS Code** — agent plugin / `.vscode/mcp.json` | <span class="no">—</span> | <span class="yes">✓</span> via plugin | <span class="yes">✓</span> MCP | <span class="yes">✓</span> |
| **Any terminal** | <span class="no">—</span> | <span class="no">—</span> | <span class="no">—</span> | <span class="yes">✓</span> |

The four experiences:

- **Visual UI** — the noggin tree with drag-and-drop and a details
  pane with inline-editable notes. The **Copilot plugin canvas** shows
  your workspace noggin live alongside chat (plus a read-only panel for
  the agent's session todos); the [desktop app](quickstart/desktop/)
  adds a sidebar that can list more than one noggin at once. Both share
  the same `@noggin/ui` components, so the interactions are identical.
- **Agent skill** — the behavioral guide
  ([`SKILL.md`](https://github.com/dornstein/noggin/blob/main/engine/SKILL.md))
  the LLM reads to decide when to `add`, `note`, `done`, etc. Loaded
  automatically wherever skills are supported.
- **Agent tools** — the verbs exposed to the LLM as tools so it can
  invoke them directly. The Copilot plugin extension provides native
  tools when active (inside VS Code or the Copilot CLI); other harnesses
  and hosts use the stdio [MCP server](mcp/). See
  [Hosts, harnesses, and collaborators](quickstart/agent/#hosts-harnesses-and-collaborators)
  for how sessions, nested chats, and CLI runs show up as collaborators.
- **Bare CLI** — `noggin add`, `noggin show`, etc., in any terminal.
  Always available; the YAML file is the source of truth.

## Explore

<div class="card-grid">
  <a class="card" href="quickstart/"><h3>Quickstart</h3><p>Pick your environment, install it, and make your first noggin in five minutes.</p></a>
  <a class="card" href="cli/"><h3>CLI reference</h3><p>Every verb, every flag, generated from the binary.</p></a>
  <a class="card" href="demo/"><h3>Verb demo</h3><p>Side-by-side human vs JSON output, real CLI runs.</p></a>
  <a class="card" href="api/"><h3>JavaScript API</h3><p>Embedding noggin in Node — Noggin class, pure functions, serializers.</p></a>
  <a class="card" href="mcp/"><h3>MCP server</h3><p>Tools the agent sees in Copilot CLI, Claude Code, and Codex — the same verbs over stdio.</p></a>
  <a class="card" href="schema/"><h3>Document schema</h3><p>The NogginDocument shape, formal JSON Schema, field semantics.</p></a>
  <a class="card" href="envelope/"><h3>Response envelope</h3><p>JSON wrapper around the CLI's <code>--json</code> output.</p></a>
</div>
