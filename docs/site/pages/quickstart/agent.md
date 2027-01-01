---
title: Quickstart — Agent
slug: "quickstart/agent/"
---

# Quickstart: agent

Use noggin through an LLM agent — GitHub Copilot Chat, Claude Code,
OpenAI Codex, or any other host that loads the noggin plugin (see
step 1 below) or its MCP server. The agent reads the noggin
[skill](https://github.com/dornstein/noggin/blob/main/engine/SKILL.md)
and picks verbs for you; you talk in plain English.

## 1. Make sure noggin is wired up

**GitHub Copilot CLI** (`copilot`) — `copilot` has its own plugin
marketplace system:

```
copilot plugin marketplace add dornstein/noggin
copilot plugin install noggin@noggin
```

(In a Copilot CLI chat that's already running, use the
slash-command form instead: `/plugin marketplace add dornstein/noggin`
then `/plugin install noggin@noggin`.) That gets you the skill, the
bundled CLI and MCP server, and — in Copilot hosts that load Copilot
SDK extensions — the live **Noggin canvas** plus native `noggin_*`
tools that default to the workspace's `.noggin.yaml`. The canvas opens by
itself the first time a new chat adds or changes an item, showing only
that chat's items; turn off **Open the noggin in new chats** in Global
settings if you'd rather open it yourself. For Copilot
hosts that don't load the SDK extension, add the
[MCP server](../../mcp/) entry to `~/.copilot/mcp-config.json`
(recommended wiring: `npx -y noggin-mcp@latest`).

> "GitHub Copilot CLI" here means the agentic
> [`copilot`](https://github.com/github/copilot-cli) CLI — not the
> older `gh copilot` extension to the `gh` command, which is just a
> shell-command suggester and doesn't load plugins or MCP servers.

**VS Code + Copilot Chat** — install the agent plugin from the Command
Palette with `Chat: Install Plugin From Source` →
`https://github.com/dornstein/noggin.git`, or wire the
[MCP server](../../mcp/) into `.vscode/mcp.json`.

**Claude Code** — also has its own plugin marketplace system, not a
Command Palette:

```
claude plugin marketplace add dornstein/noggin
claude plugin install noggin@noggin
```

(In a chat, use `/plugin marketplace add
dornstein/noggin` then `/plugin install noggin@noggin`.) Same deal —
that's the skill plus the CLI; add the MCP server entry to your
Claude Code config (see the [MCP reference](../../mcp/) for the exact
file path per OS) separately for the tools.

**OpenAI Codex** —

```
codex plugin marketplace add dornstein/noggin
```

Then `/plugins` in the Codex CLI (or the Plugins view in the Codex
app), pick **Noggin**, install. Skill, CLI, and MCP server ship
together — no extra wiring.

You'll know it's working when typing about pausing or capturing work
makes the agent invoke a `noggin_*` tool. See the
[MCP reference](../../mcp/) for the full list of tools, their
parameters, and host-specific config locations.

## 2. Side-quest when you context-switch

Just say what you mean:

> "Pause this — I need to chase down a regression in the cache layer
> before I forget."

The agent will run `noggin add "regression in cache layer" --into 1`
(under the item you're working on), keep the new item's key so it
can come back to it, and confirm:

> Added `1.2 — regression in cache layer` under `1`.

Working assumption: when you say "pause", "side-quest", "go look at",
"defer this for a sec" — add it under what you're doing.

## 3. Add when you don't want to dive in

> "Don't let me forget to update the README before I ship this."

The agent runs `noggin add "update the README before shipping"`
(with `--into` the item it belongs to). The todo is captured; nothing
else changes.

## 4. Notes for resumption

Before a meaningful context switch, ask the agent to take a resumption
note:

> "Before I switch off this, jot down where I left off."

The agent will follow the noggin skill's
[resumption note template](https://github.com/dornstein/noggin/blob/main/engine/SKILL.md#resumption-note-template):

```
Where I am
  - branch users/me/cache-fix
  - last action: added retry logic in tryFetch()

What I believe
  - root cause is TTL wrap when timezone offsets cross midnight

Ruled out
  - cache key collision (verified with dump)

Decisions in flight
  - whether to backport to v1.x

Resume by
  - run the failing test in tests/cache-ttl.test.ts and step into tryFetch
```

When you (or a new chat) returns, "show me where I left off" reads it
back.

## 5. Done when finished

> "Done with the regression — back to where I was."

The agent runs `noggin done` on the side-quest (by the key it kept),
then `noggin show` on the item you came from. The side-quest item
stays in the tree, marked `✓`, with your notes.

## 6. Where was I?

> "What's on my noggin?"

The agent runs `noggin show` and prints the whole tree inline in the
chat.

## People, chats, and sessions

Everyone who works in a noggin shows up in it, with an icon and a name:

- **People** — you, for example. What you change yourself is recorded as yours.
- **Chats** — each conversation with an agent, in VS Code or in a command-line
  tool such as Copilot CLI or Claude Code. In VS Code, a chat keeps the title you
  see there, and shows when it's busy. When noggin starts a new chat to run a
  skill, its title starts with the skill's name in square brackets, for example
  `[plan] Improve onboarding`.

A **session** in VS Code is a main chat and any chats nested under it. They share
a folder and a git branch, but each one shows up in noggin as its own chat. A
nested chat starts on the noggin its main chat has open, and can switch to
another after that.

In the noggin file, a person is recorded as `person:<kind>/<ID>`, and a chat as
`agent:<tool>/<id>`. Some tools don't tell noggin which chat is which, so all of
that tool's chats show up as one.

### Choosing who you work as

noggin starts with your git email, so your changes and a teammate's stay apart
when you share a noggin. To use another ID, choose the button with your initials:
it's at the lower left in the noggin panel, and at the top of each noggin in the
desktop app. You can pick any email or account set up on your computer in git,
GitHub, or Microsoft Entra, or type another email.

Your choice is for that noggin on this computer. Changes you made under your
other IDs still show as yours here, but to other people each ID is someone
different, so it's best to keep to one.

noggin never signs you in, and doesn't check that you are who you say. Anyone who
can change the noggin file can change what's in it.

Noggins from before this have changes saved as `user`. When you open one, noggin
asks whether they're yours, and puts your name to them if you say yes.

### Archiving

A VS Code chat is the same chat in noggin. **Archive it in either place, and it's
archived in both.** To bring one back, choose
**Restore** (or **Unarchive**, depending on your settings) on the chat in
VS Code. noggin's **Open chat** button takes you there.

- Archiving a main chat archives its whole session, so noggin asks first.
- A chat can't be archived from noggin while it's working.
- noggin catches up within seconds while its panel is open, or the next time you
  open it.
- You and command-line chats have no chat in VS Code, so archiving or restoring
  them changes only the noggin.

## What you've learned

- You don't say "run `noggin add X --into 1`" — you say "pause this, chase X."
- The agent picks the verbs from the skill.
- Resumption notes are how you reload context after a break.

## Next

- [Skill spec](https://github.com/dornstein/noggin/blob/main/engine/SKILL.md) —
  what the agent actually reads.
- [CLI reference](../../cli/) — when you want to peek at the underlying
  commands the agent is running.
- [Desktop quickstart](../desktop/) — a standalone window that watches
  the same `.noggin.yaml` live and can juggle multiple noggins.
