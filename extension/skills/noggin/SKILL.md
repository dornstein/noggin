---
name: noggin
description: >
  A working-memory tree for in-flight work — your second brain for
  the work you can't fit in your head. Items form a tree: any item
  can have child items. Add a child of what you're doing when you go
  on a side-quest or want to remember a todo without diving in; mark
  it done when it's finished; use edit for explicit lifecycle
  correction. An item just has a title, a status, and append-only
  notes — no fixed schema for what content matters. Backed by a
  single YAML file via a small CLI; the file is the source of truth.
  USE FOR: I'm pausing this to chase X, side-quest, defer this, jot
  down a todo under what I'm doing, where was I, add a todo, mark
  this done, edit, what was I working on, what's on my noggin, drop
  a resumption note before I context-switch. DO NOT USE FOR: long-term plans
  (use the engineer/plan workflow), team-visible task tracking (use
  ADO/work items), persistent project memory (use repo memory or
  docs).
---
<!-- AUTO-SYNCED FROM engine/SKILL.md — DO NOT EDIT HERE. -->
<!-- Edit the source and run: node scripts/sync-skill.mjs -->

# noggin (agent guide)

A small, single-user working-memory tree. Lives in `~/.noggin.yaml`.
Driven by the noggin verbs — surfaced as a CLI (`noggin.mjs`), an MCP
server (`noggin-mcp`), or in-process language-model tools depending on
where you're running. **Always use a noggin verb to read or write the
tree.** Don't open the YAML file directly.

The full human reference (file schema, atomic-write story, complete
flag list) is in [README.md](README.md). This file is for you, the
agent: when to invoke the skill, what verb to pick, and how to behave
around its output.

## Mental model in 60 seconds

- Items form a tree. Open items are work in flight — several can be
  in flight at once. Done items stay in the tree under their parent
  so the user can see what got finished.
- **add** = create an item. With no placement it goes at the end of
  the top level; `--into <item>` makes it a child (a side-quest, or
  a todo to remember for later).
- **link** = show an existing item in a second place — the same item,
  not a copy (e.g. pull two items from different branches under a new
  "do these next" parent). A link has a position but no title, state,
  or notes of its own; views show it as `🔗 <title> → <item's path>`.
  Verbs that act on the item (`done`, `edit`, `note`) follow
  a link path to the item; `move` and `delete` on a link path move or
  remove just the link. A link can sit at the top level. Paths go
  through a link: if `1.4` links to `2`, then `1.4.1` is `2.1`
  (tree UIs show a link's descendants under it, numbered that way).
  Nothing may end up inside itself — `link` or `move` fails with
  `cycle` if the result would show an item inside its own subtree,
  directly or through other links.
- **status** = `pending` (not started), `in_progress`, or `done`.
  Several items can be in progress at once. Separately, an open item
  can be **paused** — set aside because it isn't ready to work on,
  whether or not anyone knows why. Pausing keeps the status;
  closing lifts the pause. `show` marks done `✅`, paused `⏸️`, in
  progress `▶️`, and waiting `⏳` (first match wins).
- **prerequisite** = an item that should be done before another
  ("do X first") — before it can start or before it can finish;
  that's left loose. A pending item with an open prerequisite is
  *waiting*. `done` refuses an item with open
  prerequisites (`open-prerequisites`) or open descendants
  (`open-descendants`); `--force` closes just that item anyway, and
  `--close-all` closes its descendants but never its prerequisites.
  Prerequisites can't loop (`cycle`). A link path names its item, so
  the prerequisite is always the real item. Deleting an item removes
  it from every prerequisite list.
- An item has: title, status, an optional paused flag, a `createdAt`
  timestamp, prerequisites, and append-only notes. Nothing else. If
  something matters, write a `note`. Each status or pause change
  appends a system-generated note (`started`, `closed`, `reopened`,
  `not started`, `paused`, `resumed`) whose timestamp is the change
  time.

## Outline numbers and keys

| Token | Meaning |
|---|---|
| `1.2.21` | **path**: an outline number — 1-based positions from the top level, dot-separated. A trailing dot is fine (`1.2.`). |
| `i-…` | **key**: the item's stable ID (`key` in the JSON output). Accepted anywhere a path is. |

Use a path for an immediate action (right after `show` or `add`
told you where the item is). Use the key for anything you'll refer to
later — paths shift when siblings are added, moved, or deleted; keys
never do. On a side-quest, `add <title> --into <current item>` and
keep the keys of both the side-quest and the item you came from in
your own context. Every path in the output is an outline number.

## Verb selection (the main job)

| What the user said | Verb |
|---|---|
| "Pause this — chase X first" / "side-quest" | `add <title> --into <current item>` (keep the new key) |
| "While we're here, jot down Y" / "don't forget Z" | `add <title>` (place with `--before` / `--after` / `--into` if order matters) |
| "Start on X" / "I'm working on X now" | `edit <path> --status in-progress` |
| "Put X on hold" / "X isn't ready yet" / "block X for now" | `edit <path> --pause` |
| "Pick X back up" / "X is ready now" | `edit <path> --resume` |
| "This is finished" / "that one's finished too" | `done <path>` |
| "Back to where I was" | `done <side-quest>` if it's finished, then `show <item you came from>` |
| "Actually not finished, undo it" | `edit <path> --open` |
| "Close X and everything under it" | `edit <path> --done --close-all` (or `done <path> --close-all`) |
| "Close X anyway" (open kids or prerequisites stay open) | `done <path> --force` |
| "Do X before Y" / "Y is blocked on X" | `edit <Y> --add-prerequisite <X>` |
| "Y doesn't need X anymore" | `edit <Y> --remove-prerequisite <X>` |
| "Where was I?" / "what's on my noggin?" | `show` |
| "Reorder these" / "move that one up" | `move <path> (--before\|--after\|--into <anchor>)` |
| "Add a note about X" | `note <path> <text>` |
| "Rename this" | `edit <path> --title <new title>` |
| "Drop this" / "never mind, delete it" | `delete <path>` (add `--recursive` if it has children) |
| "Also put X under Y" / "group these without moving them" / "do X along with Z" | `link <path> (--before\|--after\|--into <anchor>)` — remove the link later with `delete <link path>` |
| "Migrate my noggin into this repo" / "copy the home noggin into this folder" | `copy <from> <to>` (whole-noggin, append-only; preserves notes and timestamps) |

Use `add --into <current item>` for side-quests, and `add` for
everything that can wait. The cost of `add` is near zero — capture
stray "we should also…" remarks rather than letting them evaporate.

## Behavioral protocol

1. **Watch for switch phrases.** "pause this," "side-quest," "defer
   this," "drop this for a sec," "while we're here also…," "where
   were we?" — these are cues to invoke the skill.
2. **Capture state on the outgoing item before leaving it.**
   A short `note`, or a longer resumption note (template below) when
   the switch is non-trivial.
3. **Acknowledge the change in one line.** e.g. "Added `1.2.3 —
   spike storage layer` under `1.2`."
4. **Echo CLI output in chat.** The user shouldn't have to expand
   hidden tool sections to see results. Include the meaningful
   command output in your reply after every noggin call.
5. **Always print `show` output in chat by default**, even when the
   user didn't explicitly ask to "show output."
6. **When the user asks to see output, quote it verbatim** (or a
   clearly labeled trimmed excerpt if it is very large).
7. **Don't background-sync.** The file is the user's; never modify it
   without an explicit user-visible action.
8. **Don't block on it.** If the CLI errors, surface the error, fall
   back to plain conversation, and move on. Noggin is a memory aid,
   not a gate.
9. **Never read or write the YAML file directly.** Don't `Test-Path`,
   `cat`, or grep the noggin file. Use a noggin verb (CLI, MCP tool,
   or LM tool) every time. If the verb's output doesn't answer your
   question, that's a verb bug — file/fix it or accept the answer it
   gave you.
10. **In VS Code, prefer the language model tools** (`#nogginShow`,
   `#nogginAdd`, `#nogginDone`, `#nogginNote`, `#nogginEdit`,
   `#nogginMove`, `#nogginDelete`) over shelling out to `noggin.mjs`. The tools always
   target the noggin the user has open in the editor. If you do shell
   out, the CLI honors the `NOGGIN` env var, which the extension
   sets in every terminal — so `node noggin.mjs ...` in a VS Code
   terminal still hits the right file. Use `noggin where` if you need
   to confirm which file the CLI would touch.
11. **Outside VS Code (GitHub Copilot CLI, Claude Code, Codex), prefer the MCP
   tools** (`noggin_show`, `noggin_add`, etc.) when the host has the
   noggin MCP server wired up — they return the same JSON envelope as
   the CLI with no spawn cost. Fall back to `noggin.mjs` only when no
   tool surface is available.
12. **The MCP server is multi-noggin: every tool call requires a `noggin`
   parameter** — a canonical location string like `~/.noggin.yaml`,
   `./.noggin.yaml`, or `file:///abs/path.yaml`. There is no
   server-wide default. Pass the location the user is working with;
   if you don't know it, ask. Use `noggin_where` to confirm a noggin
   is reachable, or `noggin_providers` to discover what location forms
   the server accepts.

## Resumption note template

When the user is about to context-switch on something non-trivial,
offer to append a structured note in this shape:

```
Where I am
  - branch / file / cursor
  - last action

What I believe
  - the model this work assumes
  - constraints and invariants

Ruled out
  - approaches considered and rejected (and why)

Decisions in flight
  - questions that aren't settled yet

Resume by
  - the literal first thing to do on return
```

It's a regular `note`; the schema doesn't enforce structure. Offer
the template; don't impose it.
