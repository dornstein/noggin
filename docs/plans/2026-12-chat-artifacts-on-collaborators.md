---
title: Chat artifacts and references on collaborators
status: proposed
date: 2026-12-27
---

# Chat artifacts and references on collaborators

## The problem

A chat in VS Code keeps a list of what it made and what it looked at: pull
requests, issues, commits, websites, files. VS Code shows that list only in the
chat itself. In a noggin you can see that a chat worked on an item, but not that
it opened a pull request, so you have to go and find the chat to get the link.

## The idea

**Each chat's collaborator card lists that chat's artifacts and references as
links, in every canvas on that computer that has the noggin open.**

The tool VS Code gives an extension returns only its own chat's list. That's enough,
because every chat runs its own copy of our extension. Each copy saves its own
chat's list in the computer's database, and every canvas shows what's saved there.

**This builds on [Live chat details move out of the noggin](2026-12-live-chat-details-in-database.md),
which comes first.** That plan gives each chat one row in the database for what
we know about it, one place that saves it, and one place that shows it. The list
is one more field in that row, handled no differently from the branch.

### Words used here

| Word | Meaning |
|---|---|
| **Artifact** | Something the chat made or changed, as recorded by VS Code |
| **Reference** | Something the chat only looked at, as recorded by VS Code |
| **Attachments** | What we call the two together in what we save |
| **Collaborator** | The noggin's saved record of a chat (or person) that worked in it |
| **Chat details** | What the database keeps about a chat |
| **Own chat** | The one chat a copy of the extension belongs to |

## What's decided

Everything marked "Agreed" was settled in discussion. "Proposed" still needs a yes.

| # | Decision | Why | State |
|---|---|---|---|
| 1 | Copy both artifacts and references, of every type | Showing less later is easy; missing information isn't | Agreed |
| 2 | Save them in the chat's row in the database, not in the noggin | Follows from the plan above | Agreed (was: in the noggin) |
| 3 | Each extension reads and saves its own chat | The tool gives out this list only for the own chat | Agreed, **but see "To look at again"** |
| 4 | One read, one save step, and one set of triggers for all chat details | A separate path for each kind of information becomes a rat's nest | Agreed |
| 5 | No separate or slower timing for artifacts and references | Measured: they're as fast to read as the title | Agreed |
| 6 | The card starts as a plain bulleted list of links | It shows that the information flows; looks come later | Agreed |
| 7 | Also refresh when a chat finishes a turn, even if its canvas is hidden | That's when a new pull request has usually just been recorded | Agreed |
| 8 | The saved form doesn't copy VS Code's | Codex and Claude can fill it later without changing it | Agreed; the form below is proposed |

Three earlier decisions are no longer needed. Private links ending up in the
noggin, saving details without looking active, and who may save another chat's
title were all about saving in the noggin.

### To look at again

Decision 3 rested on VS Code giving out this list only for the own chat. That's true
of the tool, but not of VS Code as a whole. Its command `code agent ps --json --all`
lists all its sessions and chats, with each chat's artifacts and references as
structured data. It took about 0.2 seconds for 268 sessions.

It could replace each chat reading its own list, and the reading of text described
below. Before choosing, find out whether its format is meant to stay the same, and
whether running a command regularly is acceptable. The rest of this plan still
describes the tool.

## What people will see

### On the card

- Between the card's header and its activity list there's a bulleted list. Each
  bullet is the entry's label, as a link.
- It holds artifacts and references together, in VS Code's order. The first
  version doesn't mark which is which.
- It's the same in both places the card appears: from the toolbar and from an
  item's row.
- With nothing to list, there's no list, heading, or placeholder.
- A long list scrolls inside the card. Nothing is cut off or hidden behind a
  count.

### Clicking an entry

| Entry | What happens |
|---|---|
| Web address (pull request, issue, website, most commits) | Opens in the browser |
| File | Opens the way an item's attached file does today |
| Commit with only a hash | Plain text: the label, then the hash |
| Anything we can't open safely | Plain text |
| A type VS Code adds later | Treated by its target, as above |

### How current it is

- **Own chat, canvas visible:** within about 5 seconds, as for the title today.
- **Own chat, canvas hidden:** when the turn ends, or on the next noggin tool
  call.
- **Another chat:** as soon as that chat saves. The canvas updates by itself.
- **A chat that isn't running:** what it last saved. This can be out of date, and
  the card doesn't say so.
- **On another computer, and in the desktop app:** no list.

### What doesn't change

- Chats that never worked in the noggin don't appear, whatever they've recorded.
- "Busy" and live activity still come from VS Code and are never saved.
- The CLI, other MCP clients, and other hosts have no such list, so their
  collaborators show none.

## How it works

### One read

The refresh that already asks VS Code about the own chat also asks for its
artifacts and references, at the same time. If several things ask for a refresh at
once, they share one, as today.

### One save

The list is saved with the other chat details, by the same step, in the same row.
If nothing differs, nothing is written.

### When

Whenever chat details are refreshed today, plus one new moment: **when the chat
finishes a turn.**

### What's saved

```json
"attachments": [
  { "kind": "pull_request", "target": "https://github.com/octo/app/pull/12",
    "label": "Fix login redirect", "role": "output" },
  { "kind": "file", "target": "file:///c:/repos/app/docs/login.md",
    "label": "Login spec", "role": "reference" }
]
```

| Field | Meaning |
|---|---|
| `kind` | `pull_request`, `issue`, `commit`, `page`, `file`, or `other` |
| `target` | The web address, file address, or commit hash. An entry without one isn't saved |
| `label` | Its title. Left out if the tool gives none |
| `role` | `output` for something the chat made, `reference` for something it looked at. Left out if the tool doesn't say |

- The order is the tool's own.
- Each successful read replaces the whole list, so entries removed in VS Code
  disappear here too.
- From VS Code: `website` becomes `page`, and `resource` or a type we don't know
  becomes `other`.
- Why this fits other tools: Codex keeps a list for each chat, whose documented
  entries are pull requests with only a web address, and doesn't say whether the chat
  made them. Claude Code reports pull requests, commits, and published pages as they
  happen. Both can fill in `kind` and `target`; the rest is optional.

## When things go wrong

| What happens | Result |
|---|---|
| VS Code says the chat has none | The saved list is removed |
| The artifacts call fails, or this VS Code doesn't have it | The saved list stays; everything else is saved as usual |
| The answer isn't in the form we expect | Counts as a failed call. Logged once, not on every refresh |
| We don't know yet which chat this is | The list isn't saved until we do |
| The chat has never used noggin | Nothing is saved, as for its folder and branch |
| The chat isn't a collaborator in this noggin | Its list isn't shown here. A saved row never adds a collaborator |

Everything else, such as a busy or damaged database, is as in the plan this builds on.

VS Code returns this list as text meant for an agent, not as data with a promised
format. An update could change it. That's why unexpected text leaves the saved
list alone instead of emptying it.

## Is it fast enough?

Yes. Reading artifacts and references takes as long as reading the title, about
18 thousandths of a second.

| Call | One at a time (100 each) | All together (40 each) | Every 5 seconds (109 each) |
|---|---|---|---|
| Own chat: title and basics | 17 ms, slowest 71 | 26 ms, slowest 77 | 18 ms, slowest 32 |
| Artifacts and references | 17 ms, slowest 79 | 22 ms, slowest 34 | 18 ms, slowest 152 |
| All chats (already read today) | 124 ms, slowest 162 | 132 ms, slowest 167 | 126 ms, slowest 231 |

The first number in each cell is the median. The 152 ms read was the only one of
249 artifacts reads to take over 100 ms. The computer was in normal use, at 5–51%
processor load, and no call in the paced run failed. The table leaves out 26 one-at-a-time
calls, spread evenly over the three kinds, that failed with "Connection is
disposed": the test extension had lost its connection to VS Code.

An earlier single measurement of 1.7 seconds was misleading. The first call after
the extension restarts takes about 1.4–1.75 seconds, **whichever call it is**, and
the next one is fast. We don't know why. It isn't caused by artifacts, and the
extension already pays it today.

## Code changes

### Database

- The chat's row gets an optional `attachments` list. The engine and the noggin
  file don't change.

### Extension (`copilot/`)

- `chat-title.mjs`: a reader for `list_artifacts_and_references`, next to the
  readers for the other two calls, using the same handling of long results.
  - Each line is `<id> (<type>, artifact|reference) <label> — <target>`.
  - The target follows the *last* ` — `, since labels can contain one.
  - A line that doesn't start a new entry continues the label before it.
  - Only the exact text "No artifacts or references recorded for this chat."
    means empty.
- `extension.mjs`: the refresh reads the own chat and its list together, and saves
  both together. One failing doesn't fail the other. A turn's end starts a refresh
  without holding up the turn.

### Card (`ui/`) and hosts

- `CollaboratorHoverCard.tsx`: the list, in both forms of the card.
- Opening reuses what an item's attachments use (`onOpenAttachment`), which the
  canvas already provides. The card has to be given it.
- Only `http` and `https` become plain links. Everything else goes through the
  host's opener or shows as text, so a target like `javascript:` can never run.

### Documentation

- `docs/site/pages/ui/components.md`, where it describes the card.

## What I left out, and why

- **Icons, grouping by type, PR numbers and status, telling artifacts from
  references.** Better designed once real lists are on screen.
- **Showing how old another chat's list is.** Title and branch don't show it
  either.
- **A limit on list length.** No sign it's needed.
- **Adding or removing entries from the card.** VS Code owns the list; this is
  a copy.
- **Linking entries to the item they were for.** VS Code records them per chat,
  so we'd be guessing.
- **Reading this from Codex and Claude.** Both offer some of it, so the saved
  format must not depend on VS Code. Only the VS Code reader is built here.

## How we'll know it works

### Automatic tests

| Test | Passes when |
|---|---|
| Reading VS Code's text | Handles all types, a commit hash, no target, ` — ` in a label, a line break in a label, and the empty text |
| Turning it into what's saved | Each type gets the right kind and role; an unknown type becomes `other` |
| Unexpected text or failed call | The saved list stays, other details are saved, and it's logged once |
| Nothing changed | A second identical refresh writes nothing |
| Unknown own chat | The list isn't saved until the chat is known |
| Turn end | A refresh runs with the canvas hidden, and doesn't delay the turn |
| Card | Shows labels as links in both forms; no list when empty; unsafe targets are text |

### Trying it for real

In VS Code, with two chats, A and B, that have the same noggin open and have both
worked in it:

1. In A, record a pull request, a web page, and a local file as artifacts, and an
   issue as a reference. **All four appear on A's card in A's canvas within about
   5 seconds.**
2. Look at A's card in B's canvas. **The same four, without B doing anything.**
3. Click each. **Web links open in the browser; the file opens in the editor.**
4. Remove one in A. **It goes from both canvases.**
5. Hide A's canvas, and have A record another. **It's in B's canvas when A's turn
   ends.**
6. Archive A. **Its list is still on its card.**
7. Look at the noggin file. **None of this is in it.**
8. Repeat the timing with about 20 entries recorded. **Still about as fast as
   reading the title.** If not, come back to decision 5.

### Final review checklist

- [ ] The list is read, saved, and shown by the same code as the other chat details.
- [ ] Nothing has its own timer, trigger, or cache just for artifacts.
- [ ] No failed or misunderstood read can empty a saved list.
- [ ] Nothing in what's saved is particular to VS Code.
- [ ] Every row of "When things go wrong" is covered by a test or was tried.
- [ ] All automatic tests pass (`node scripts/verify-ship.mjs --ct`).
- [ ] Every step of "Trying it for real" was done, with results noted.
- [ ] Nothing from "What I left out" crept in.

## What's been checked so far

- **What the call returns, and that it's the own chat's list only.** Read in the
  source of the installed VS Code Insiders. It reads from memory; I found no
  disk, network, or git access.
- **It won't ask for permission.** VS Code approves its own tools without asking
  when they have nothing to confirm, and this one doesn't. The exception is a
  policy, set by an organisation, that requires approval. The title call goes
  through the same check today.
- **Timing**, as above.
- **How today's refresh, save, and "last active" work.** Read in our source.

**Not checked:**

- Timing with a non-empty list. This chat's was empty. Step 8 covers it.
- Whether a label can really contain a line break. The reader handles it anyway.
- Why the first call after a restart is slow.

## Build order

After [the plan this builds on](2026-12-live-chat-details-in-database.md) is done:

1. **Read and save** the list with the other chat details.
2. **Turn end** as a new moment to refresh.
3. **Card:** the list, and opening entries.
4. **Documentation, the real-life steps, and the final review.**
