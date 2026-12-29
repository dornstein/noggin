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
- **add** = create one or more items atomically. With no placement it
  goes at the end of the top level; `--into <item>` makes it a child
  (a side-quest, or a todo to remember for later). Supports nested
  `children`, multi-sibling `items`, rich initial fields (`status`,
  `paused`, `notes`, `attachments`, `prerequisites`), and intra-batch
  `%ref` handles (starting with `%`, e.g. `%step1`) to wire
  prerequisites between items created in the same call. Prefer one
  bulk `add` call over looping single adds when creating a subtree or
  multiple siblings.
- **link** = show an existing item in a second place — the same item,
  not a copy (e.g. pull two items from different branches under a new
  "do these next" parent). A link has a position but no title, state,
  or notes of its own; in the tree a link row shows the item's state
  and title, and its brackets hold the link's key, `→`, and the
  item's key.
  Verbs that act on the item (`done`, `edit`, `note`) follow
  a link path to the item; `move` and `delete` on a link path move or
  remove just the link. A link can sit at the top level. Paths go
  through a link: if `1.4` links to `2`, then `1.4.1` is `2.1`
  (tree UIs show a link's descendants under it, numbered that way).
  Nothing may end up inside itself — `link` or `move` fails with
  `cycle` if the result would show an item inside its own subtree,
  directly or through other links.
- **status** = `draft` (pre-committed), `pending` (not started),
  `in_progress`, or `done`. Several items can be in progress at once.
  Separately, an open item can be **paused** — set aside because it
  isn't ready to work on, whether or not anyone knows why. Pausing
  keeps the status; closing lifts the pause. Independently, any item
  can be **archived** — shelved in place while keeping its status and
  position. The tree marks archived `⌹`, done `✓`, paused `⦷`, in
  progress `◑`, draft `◌`, waiting `⊖`, and ready `○` (first match
  wins).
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
  timestamp, prerequisites, attachments (files or URLs), and
  append-only history/notes. Nothing else. If something matters, write
  a `note`. Each status or pause change appends a structured history
  entry whose timestamp is the change time.

## Outline numbers and keys

| Token | Meaning |
|---|---|
| `1.2.21` | **path**: an outline number — 1-based positions from the top level, dot-separated. Shown for human reading and accepted by the CLI. |
| `<key>` | **key**: the item's stable opaque ID (in brackets at the end of its row; lowercase kebab-case starting with a letter). |

**Always pass keys to `noggin_*` tools.** Outline numbers shift whenever
anyone adds, moves, or deletes a sibling; keys never change, and
`noggin_*` tools reject outline paths. When the user refers to an item
by outline path in chat (e.g. "close 1.2"), call `noggin_show` to find
its `[key]` first, then pass that key to the tool. On a side-quest,
`add` with `into=<current key>` and keep the keys of both the side-quest
and the item you came from in your context. Every path in the output is
an outline number for display.

## Reading the tree

`show` returns the tree as text, one row per item, children indented
two spaces under their parent:

```text
- 1 ◑ Ship text results [i-20261205-142652-5bbd21]
  - prerequisites:
    - 2 ✓ Lock the grammar [i-20261205-145257-00b122]
  - 1.1 ○ Write the formatter [i-20261205-150102-0a1b2c]
  - 1.2 ⊖ Docs page [i-20261205-150311-9f8e7d]
  - 1.3 ✓ Lock the grammar [i-20261205-151500-77aa00 → i-20261205-145257-00b122]
- 2 ✓ Lock the grammar [i-20261205-145257-00b122]
```

- A row is `- <path> <state> <title> [<key>]`. The state is `⌹`
  archived, `✓` done, `⦷` paused, `◑` in progress, `◌` draft, `⊖`
  waiting, or `○` ready.
- A link row (1.3 above) ends `[<link key> → <item key>]`.
- An item's description (`withDescriptions` / `--with-descriptions`,
  also included with notes/history), prerequisites, attachments, prose
  notes (`withNotes` / `--with-notes`), or full structured history
  (`withHistory` / `--with-history`) are listed under it as
  `- description:`, `- prerequisites:`, `- attachments:`, `- notes:`,
  or `- history:`. Each note starts with its timestamp (and optional
  `(actor)`), with the text indented under it.
- An empty result means the noggin has no items.
- Verbs that change an item (`edit`, `done`, `note`, `move`, `link`)
  return just that item's row, with its prerequisites; `add` returns
  the added item(s) and their full added subtree(s); `delete` returns
  one sentence. Errors are one line: `Error (<code>): <message>`.

Leave notes off unless you need them: they are most of a noggin's
size.

## Verb selection (the main job)

| What the user said | Verb |
|---|---|
| "Pause this — chase X first" / "side-quest" | `add <title> --description <why and what> --into <current item>` (keep the new key) |
| "While we're here, jot down Y" / "don't forget Z" | `add <title> --description <why and what>` (place with `--before` / `--after` / `--into` if order matters) |
| "Start on X" / "I'm working on X now" | `edit <key> --status in-progress` |
| "Put X on hold" / "X isn't ready yet" / "block X for now" | `edit <key> --pause` |
| "Pick X back up" / "X is ready now" | `edit <key> --resume` |
| "This is finished" / "that one's finished too" | `done <key>` |
| "Back to where I was" | `done <side-quest key>` if it's finished, then `show <key you came from>` |
| "Actually not finished, undo it" | `edit <key> --open` |
| "Close X and everything under it" | `edit <key> --done --close-all` (or `done <key> --close-all`) |
| "Close X anyway" (open kids or prerequisites stay open) | `done <key> --force` |
| "Do X before Y" / "Y is blocked on X" | `edit <Y key> --add-prerequisite <X key>` |
| "Y doesn't need X anymore" | `edit <Y key> --remove-prerequisite <X key>` |
| "Attach this file / URL to X" | `edit <X key> --add-attachment <target>` (MCP: `addAttachments: [{ target, label? }]`) |
| "Remove attachment T from X" | `edit <X key> --remove-attachment <target>` |
| "Where was I?" / "what's on my noggin?" | `show` |
| "Reorder these" / "move that one up" | `move <key> (--before\|--after\|--into <anchor key>)` |
| "Add a note about X" | `note <key> <text>` |
| "From now on, keep open questions under 3" / "don't track test fixes as items" | `instructions --append <text>` (this noggin's instructions for agents) |
| "Run a noggin skill" / "list noggin skills" / `/noggin-skill` | `noggin_skill` (MCP/Copilot tool: omit `name` to list skills, pass `name` to load its recipe) |
| "Create/edit/delete a noggin skill" | `noggin_skill` with `layer: 'noggin'\|'user'`, `name`, and `body` (+ `description`, `scope`, `appliesTo` to limit which items offer it) or `delete: true` — **only when the user explicitly asks** |
| "Rename this" | `edit <key> --title <new title>` |
| "Drop this" / "never mind, delete it" | `delete <key>` (add `--recursive` if it has children) |
| "Also put X under Y" / "group these without moving them" / "do X along with Z" | `link <key> (--before\|--after\|--into <anchor key>)` — remove the link later with `delete <link key>` |
| "Migrate my noggin into this repo" / "copy the home noggin into this folder" | `copy <from> <to>` (whole-noggin, append-only; preserves notes and timestamps) |

When the user says "we should also…" or "don't forget…", capture it
with `add` rather than letting it evaporate. For what you add
without being asked, see [What deserves an item](#what-deserves-an-item).

## Which tools to use

- **GitHub Copilot, when the noggin plugin's extension is running:**
  its `noggin_*` tools. Every noggin-scoped tool requires an explicit
  `noggin` URI (e.g. `file:///abs/path/.noggin.yaml` or a read-only
  `https://...` URL) — there is no implicit default noggin. When a
  workspace is attached, the context at the start of the chat gives you the workspace
  noggin's canonical `file://` URI to pass.
- **Hosts with the noggin MCP server** (Claude Code, Codex, VS Code
  with `.vscode/mcp.json`, or Copilot without the extension): the
  `noggin_*` MCP tools. They return the same text tree as the other
  tools, with no spawn cost. The server is multi-noggin: **every call
  needs a `noggin` parameter**, a location like `file:///abs/path.yaml`,
  `./.noggin.yaml`, or `~/.noggin.yaml`. There's no server-wide
  default; pass the noggin the user is working with, and ask if you
  don't know. `noggin_where` confirms a noggin is reachable;
  `noggin_providers` lists the location forms the server accepts.
- **The CLI** (`node noggin.mjs ...`), only when no tool surface is
  available. **Pass `--by agent:<host>`** (for example `--by
  agent:claude-code`) on every change, or set `NOGGIN_BY` once, so
  your changes aren't recorded as the user's. The CLI honors the
  `NOGGIN` env var; `noggin where` shows which file it would touch.

<!-- noggin:protocol — the Copilot extension injects everything from here to /noggin:protocol into its chats. A rule wrapped in switch:<setting id> and /switch:<setting id> markers is left out while that boolean setting is off. -->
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

- It **outlives this chat**: someone will still care tomorrow.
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
  "Parser work". For a multi-step feature or initiative, name a parent
  item for the feature ("Markdown view") and put specific tasks under
  it.
- **Every item you add gets a description,** children included: a few
  plain sentences on why it exists, what it covers, and where it came
  from (what the user asked, a finding, a plan doc). Write it as you
  add the item. A title alone means little once this chat is gone.
  What happens later goes in notes.
- **An item put off for later says when to pick it up,** as an
  if-then: "When the parser lands, add multiline tests."

### When to update it

Without being asked:

1. **Before your first change in a chat, look at the tree**, so
   what you add lands in the right place. After that, read it only
   when you need to.
2. **Starting work** that deserves an item: find the item, or create
   it, and mark it in progress. Do it as soon as you know what the
   work is, and always before you change any files. Until you know,
   look around first. When starting the first phase of a
   larger feature (like a design, spike, or plan), create a parent
   item for the feature in the right place in the tree and put the
   phase under it — don't silently move already-done items later.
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

Custom noggin skills (`noggin_skill` writes/deletes) are different:
only create, edit, or delete a skill when the user explicitly asks you
to — never author or modify skills autonomously.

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

### Notifications (`noggin_notify`)

When a skill or task finishes for user review/wrap-up, surfaces an
actionable outcome, or hits a decision fork that needs human input,
call `noggin_notify` (whether this is a main chat or a nested one) and
end your turn cleanly.

- Pass `itemKey` to anchor the notification directly under that item,
  or omit it for a noggin-level notification.
- Keep `summary` to one crisp line; put concise Markdown context in
  `body`.
- Use `choices` for concrete buttons (`reply` sends the user's choice
  back to wake this chat; `close_item` closes the item;
  `archive_session` and `close_and_archive` also archive this chat
  directly without another turn). In a main chat those archive the whole
  session with its nested chats, so offer them there only when the
  session was started just for that item. You write the labels of
  `reply` buttons only; the others are always "Done", "Archive", and
  "Done & Archive".
- Give a `reply` button a `description` when its short label doesn't
  fully say what you'll do. It's shown as the button's tooltip.
- Use `fields` to ask several questions at once, to let the user pick
  several answers, or to offer more than six. They show as a small form,
  and can be combined with `choices`.
- The answer arrives as the user's next message. When you need it to
  finish what you're doing, use `ask_user` if you have it (Copilot shows
  its questions in the noggin too), or pass `wait: true` to get the
  answer as the call's result.
- Reserve notifications for real outcomes, checkpoints, and decisions.
  Progress goes on the running card instead (below).
- A notification stays up until the user answers or dismisses it, or you
  replace it or clear it (`dismiss: true`). When the user answers one by
  typing in the chat instead, clear it.
- When the user types a request about a specific item and you start
  working on it, call `noggin_notify` with that `itemKey` and
  `running: true`. The item shows that you're on it until your work
  ends. Skills and replies sent from the noggin show this already.
- While an item shows that you're on it, say there what you're doing: call
  `noggin_notify` with the same `itemKey`, `running: true`, and a
  one-line `summary`. Post the first one alongside your first tool call,
  however short the work, and make it specific to the request ("Checking
  which sub-items still need a decision", not "Starting"). Update it once
  you know what the work involves, when you move to a new phase, and at
  least about every two minutes, with what's done and what you're doing
  now. Leave out `itemKey` when the work is on the noggin as a whole.

### Reporting in chat

<!-- switch:agent.changeSummary -->
At the end of a reply in which you changed the noggin, add one line
that lists the changes.

**If noggin tool results give you the line, copy it.** Some hosts
build the line from the turn's tool calls: each result that changed
the noggin ends with `Summary line:` and the line so far. End your
reply with the text after `Summary line: ` from the last such result
in this turn, exactly as given, dollar signs and backslashes included.
Don't edit, shorten, or reorder it, and don't add to it.

**Otherwise, write it yourself:**

```text
✓ `Add the instructions verb`  + `Fix multiline note parsing`  ⦷ `Desktop app polish`  ≡ `Settle the mark set`
```

- Each change is a mark, a space, and the item's title in a code
  span.
- A state change shows the item's new state with the tree's marks:
  `◑` in progress (started, or reopened or resumed into progress),
  `✓` done, `⦷` paused, `◌` draft, `⌹` archived, `⊖` waiting
  (resumed with an open prerequisite), `○` not started (reopened or
  resumed, not started).
- Other changes use a plain mark: `+` added, `×` deleted, `→`
  moved, `≡` note. A change to instructions is `§ this noggin` or
  `§ all my noggins`, with no code span. Anything else is a word
  before the title, such as renamed `Settle the mark set`.
- Put two em spaces (U+2003) before each change after the first.
  Chat rendering collapses ordinary spaces into one.
- If the line starts with `+`, write `\+` instead, because a line
  that starts with "+ " is a list item.
- If a title contains a backtick, wrap it in double backticks with a
  space inside each end.
- One entry per item. If an item changed more than once, show only
  its most significant change: deleted, added, state change, moved,
  note. A note made along with a state change isn't listed.
- No line when nothing changed.
<!-- /switch:agent.changeSummary -->

Don't show the tree after a change. Show it only when the user asks
for it.
<!-- /noggin:protocol -->
