---
name: noggin
description: >
  A working-memory tree for in-flight work. Items form a tree: any
  item can have child items. Add a child of what you're doing when
  you go on a side-quest or want to remember a todo without diving
  in; mark it done when it's finished. An item has a title, a
  status, and append-only notes. Backed by a single YAML file.
  The user and their agents keep it current together: as you work,
  start, add, note, and close items without being asked.
  USE FOR: I'm pausing this to chase X, side-quest, defer this, jot
  down a todo under what I'm doing, where was I, add a todo, mark
  this done, edit, what was I working on, what's on my noggin, drop
  a resumption note before I context-switch; starting, finishing, or
  getting stuck on work that has an item; finding an issue, question,
  or follow-up worth keeping. DO NOT USE FOR: long-term plans
  (use the engineer/plan workflow), team-visible task tracking (use
  ADO/work items), persistent project memory (use repo memory or
  docs).
---
<!-- AUTO-SYNCED FROM engine/SKILL.md — DO NOT EDIT HERE. -->
<!-- Edit the source and run: node scripts/sync-skill.mjs -->

# noggin (agent guide)

A working-memory tree for one user's work in flight, kept current by
the user and their agents together. It's a YAML file:
`~/.noggin.yaml` by default, often a `.noggin.yaml` at a workspace
root. Driven by the noggin verbs — surfaced as a CLI (`noggin.mjs`),
an MCP server (`noggin-mcp`), or in-process tools depending on where
you're running. **Always use a noggin verb to read or write the
tree.** Don't open the YAML file directly.

The full human reference (file schema, atomic-write story, complete
flag list) is in [README.md](README.md). This file is for you, the
agent: what verb to pick, which tools to use, and how to keep the
noggin up to date as you work.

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
| "From now on, keep open questions under 3" / "don't track test fixes as items" | `instructions --append <text>` (this noggin's instructions for agents) |
| "Rename this" | `edit <path> --title <new title>` |
| "Drop this" / "never mind, delete it" | `delete <path>` (add `--recursive` if it has children) |
| "Also put X under Y" / "group these without moving them" / "do X along with Z" | `link <path> (--before\|--after\|--into <anchor>)` — remove the link later with `delete <link path>` |
| "Migrate my noggin into this repo" / "copy the home noggin into this folder" | `copy <from> <to>` (whole-noggin, append-only; preserves notes and timestamps) |

When the user says "we should also…" or "don't forget…", capture it
with `add` rather than letting it evaporate. For what you add
without being asked, see [What deserves an item](#what-deserves-an-item).

## Which tools to use

- **GitHub Copilot, when the noggin plugin's extension is running:**
  its `noggin_*` tools. Omit `noggin` to use the workspace's
  `.noggin.yaml`.
- **VS Code:** the language model tools (`#nogginShow`, `#nogginAdd`,
  `#nogginDone`, `#nogginNote`, `#nogginEdit`, `#nogginMove`,
  `#nogginDelete`). They always target the noggin the user has open
  in the editor.
- **Hosts with the noggin MCP server** (Claude Code, Codex, or
  Copilot without the extension): the `noggin_*` MCP tools. They
  return the same JSON envelope as the CLI, with no spawn cost. The
  server is multi-noggin: **every call needs a `noggin` parameter**,
  a location like `./.noggin.yaml`, `~/.noggin.yaml`, or
  `file:///abs/path.yaml`. There's no server-wide default; pass the
  noggin the user is working with, and ask if you don't know.
  `noggin_where` confirms a noggin is reachable; `noggin_providers`
  lists the location forms the server accepts.
- **The CLI** (`node noggin.mjs ...`), only when no tool surface is
  available. **Pass `--by agent:<host>`** (for example `--by
  agent:claude-code`) on every change, or set `NOGGIN_BY` once, so
  your changes aren't recorded as the user's. The CLI honors the
  `NOGGIN` env var, which the VS Code extension sets in every
  terminal; `noggin where` shows which file it would touch.

<!-- noggin:protocol — the Copilot extension injects everything from here to /noggin:protocol into its sessions. A rule wrapped in switch:<setting id> and /switch:<setting id> markers is left out while that boolean setting is off. -->
## Keeping the noggin up to date

The noggin is shared. The user keeps it current with what they know
(a new question, a decision, that something is done or on hold), and
so do you with what you know: what you're working on, what you've
found, what's blocked, and what depends on what. Between you, it
should show all the work underway.

**Make the changes yourself; don't ask first.** The user sees what
you changed through the summary line at the end of your reply, the
tree, and the record of who last changed each item.

Everything here except the hard rules is a default. The noggin's own
instructions and the user's instructions override it; where those
two conflict, the noggin's win.

### Hard rules

These hold whatever the instructions say.

1. **Read and write the noggin only through the noggin verbs** (tools
   or CLI). Never read, grep, or edit the noggin file directly. If a
   verb's output doesn't answer your question, that's a verb bug:
   report it, or accept the answer it gave.
2. **Never delete an item that has notes or children without asking
   the user first.**
3. **A noggin failure never blocks the real work.** If a verb fails,
   say so in one line and carry on with the task.

### What deserves an item

Add an item when any one of these is true:

- It **outlives this session**: someone will still care tomorrow.
- It **needs a human**: a decision, an input, or a review.
- It **changes the shape of the work**: a new area, a new phase, or
  a split.
- It **blocks, or is blocked by,** something.

Typical items: a major increment of functionality, a key design
area, an open question or decision, an issue or risk found and put
off, an investigation whose outcome matters, an external dependency
or wait, a follow-up for later.

- **Execution steps stay in your own todo list.** "Run the tests"
  and "fix the import" don't go in the noggin. Promote a todo to an
  item when it starts to meet a test above, for example when it
  turns out to need a decision.
- **When unsure, add a note, not an item.** A note on the nearest
  item is cheap and doesn't change the shape of the tree.
- **Titles are specific cues:** "Fix multiline note parsing", not
  "Parser work".
- **An item put off for later says when to pick it up,** as an
  if-then: "When the parser lands, add multiline tests."

### When to update it

Without being asked:

1. **Before your first change in a session, look at the tree**, so
   what you add lands in the right place. After that, read it only
   when you need to.
2. **Starting work** that deserves an item: find the item, or create
   it, and mark it in progress.
3. **Discovering** something that deserves an item (an issue, a
   question, a follow-up): add it under the most closely related
   item. Only a genuinely new area goes at the top level.
4. **Learning** something about an item (a decision made, an
   approach ruled out, a finding): add a note to it.
5. **Stuck** waiting on the user or on something outside your
   control: add that as an item and make it a prerequisite of the
   stuck item, which then shows as waiting.
6. **Finishing:** mark the item done. Add a closing note only when
   the outcome isn't obvious from the title.
7. **Stopping partway:** leave a handoff note (below).
8. **Corrected by the user:** record the lesson (below).
9. **Ending a reply that changed the noggin:** add the summary line
   (below).

The user's own words are cues too: "pause this", "side-quest",
"defer this", "don't forget X", and "where were we?" each call for a
noggin change or a look at the tree.

### Learning from corrections

When the user deletes, merges, moves, or reshapes something you
added, or tells you how they want the noggin kept, append the lesson
to this noggin's instructions (the `instructions` verb), for example
"Don't track test fixes as items." Put it in the user's own
instructions (the `user` layer of `noggin_instructions`) only when
they say it applies everywhere ("in all my projects, ...").

### Handoff notes

Before you leave an item partway through, capture where it stands:
when you switch to something else, when you're blocked waiting on the
user, or when the user says they're stopping. Add a resumption note
to the item, in this shape:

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

It's a regular note; leave out sections with nothing to say. Don't
write one at the end of every reply: most replies end with work
unfinished, and a note every time would bury the item.

### Reporting in chat

<!-- switch:agent.changeSummary -->
At the end of a reply in which you changed the noggin, add one line
that groups the changes:

```text
➕2.4 Fix multiline note parsing ✅2.1 Add the instructions verb ⏸️3 ✏️1.2
```

- `➕` added, `▶️` started, `✅` done, `⏸️` paused, `↩️` reopened or
  resumed, `✏️` note, `🔀` moved, `🗑️` deleted, `📋` instructions
  (`📋this noggin` or `📋all my noggins`). Anything else in a word
  ("renamed 2.3").
- No space between an emoji and its path. Put an em space (U+2003)
  before each change after the first: chat rendering collapses
  ordinary double spaces into one.
- New items, closures, deletions, and moves give the title too, so
  the user can see what changed without looking it up. Notes and
  other status changes give just the path.
- One entry per item. If an item changed more than once, show only
  its most significant change: deleted, added, done, paused /
  resumed / reopened, started, moved, note. A note made along with a
  status change isn't listed.
- No line when nothing changed.
<!-- /switch:agent.changeSummary -->

Don't show the tree after a change. Show it only when the user asks
for it.
<!-- /noggin:protocol -->
