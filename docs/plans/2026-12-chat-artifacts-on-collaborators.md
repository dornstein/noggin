---
title: Chat artifacts and references on collaborators
status: implemented
date: 2026-12-27
revised: 2026-12-29
---

# Chat artifacts and references on collaborators

> **Built on 29 December 2026.** "What happened when we tried it" says what was
> tried and what wasn't. It builds on
> [Live chat details move out of the noggin](2026-12-live-chat-details-in-database.md),
> which shipped in v0.25.0.

## The problem

A chat in VS Code keeps a list of what it made and what it looked at: pull
requests, issues, commits, websites, files. VS Code shows that list only in the
chat itself. In a noggin you can see that a chat worked on an item, but not that
it opened a pull request, so you have to go and find the chat to get the link.

## The idea

**Each chat's card lists that chat's artifacts and references as links.**

VS Code lets a chat read its own list. Every running chat has its own copy of our
extension, so each copy reads its own chat's list and saves it in the computer's
database, next to the chat's folder and branch. Every noggin panel on the computer
shows what's saved there.

### Words used here

| Word | Meaning |
|---|---|
| **Artifact** | Something the chat made or changed, as recorded by VS Code |
| **Reference** | Something the chat only looked at, as recorded by VS Code |
| **Chat list** | One chat's artifacts and references together. Saved as `attachments` |
| **Card** | What appears when you point at a collaborator |
| **Row** | What the computer's database keeps about one chat |

## What's decided

| # | Decision | Why | State |
|---|---|---|---|
| 1 | Show both artifacts and references, of every type | Showing less later is easy | Agreed |
| 2 | Each chat reads its own list, with VS Code's `list_artifacts_and_references` tool | See "Why each chat reads its own" | Agreed 29 December, knowing that most old chats will never show a list |
| 3 | Save it in the chat's row, by the same code as its folder and branch | A separate path for each kind of information becomes a rat's nest | Agreed |
| 4 | Read it whenever the other chat details are read, and also when a chat finishes a turn | It's as fast as reading the title. A new pull request has usually just been recorded when a turn ends | Agreed |
| 5 | On the card, each entry is a pill with its type's icon, and each type has its own line | David chose it from mockups. The first version was a plain bulleted list | Agreed 29 December |
| 6 | The saved form doesn't copy VS Code's | Codex and Claude can fill it later | Agreed |
| 7 | An app shows these only for its own sessions | The desktop app has none, so it shows none | Agreed |
| 8 | Add chat lists to what the computer keeps, in boundary 9 | Boundary 9 says exactly what's kept | Agreed 29 December |
| 9 | The exact saved form, in "What's saved" | | Went ahead as proposed, with David's go-ahead of 29 December |

### Why each chat reads its own

The other way was VS Code's command `code agent ps --json --all`, which gives every
chat's list at once. This plan proposed it for a while; that version is in this
file's history.

| | Each chat reads its own | VS Code's command |
|---|---|---|
| **Chats from before the update** | No list until they use noggin again | Shown at once |
| **If VS Code changes it** | Saved lists stay, but stop updating | Lists disappear from every card |
| **How it runs** | Like the call we already make for the chat's title | A separate program that we'd have to find, on each kind of computer |
| **Track record** | No breakage found | Couldn't list any sessions in stable 1.141.0 ([microsoft/vscode#340674](https://github.com/microsoft/vscode/issues/340674)) |

**Neither is officially supported.** VS Code documents neither the command, nor the
tool, nor the lists themselves. An official form is proposed, not agreed
([microsoft/agent-host-protocol#507](https://github.com/microsoft/agent-host-protocol/issues/507)).
Only `$vscode-bridge` knows where the lists come from, so moving to an official form
later changes only that part.

## What people will see

### On the card

- Between the card's header and its activity, each entry is a pill: an icon for its
  type, then its name, as a link. Pointing at it shows the full address.
- Each type has its own line, which wraps: pull requests, issues, commits, websites,
  files, then anything else.
- The icon comes only from the saved type (`kind`), never from a file's extension or a
  web address. Every file has the same icon.
- A pull request or issue shows its number, and a commit its short hash, unless the
  name already says it.
- A file goes by its file name, as in VS Code. Pointing at it also shows its label.
- It holds artifacts and references together. An eye marks a reference, as it does for
  an item the chat read. Within a line, the newest comes first.
- It's the same everywhere the card appears: the toolbar, the "more" menu, item
  rows, Orient, Pulse, and notifications.
- With nothing to list, there's no list, heading, or placeholder.
- A long list scrolls inside the card. In a short panel the list and the activity
  below it shrink, so the card stays on screen.

### Clicking an entry

| Entry | What happens |
|---|---|
| Web address | Opens in the browser |
| File | Opens the way an item's attached file does |
| Commit with no web address | Plain text: its name and short hash |
| Any other kind of address | The entry says it can't open this kind of link |

Waiting and errors show on the entry you clicked, as for an item's attachments.

### Older chats

**A chat from before the update shows no list until it uses noggin again.** After that
its list stays on its card, even once it's archived. An archived chat's card appears only
in Pulse, as before.

Opening the chat isn't enough. VS Code usually shows an old chat without starting it,
and our extension runs only in a chat that has started. An archived chat also has to be
restored first, because VS Code refuses messages to it.

So this fills in from the update onward, not backward. On 29 December, 16 of the 109
chats in noggin's own noggin had a list, and 15 of the 16 were archived. Those 15 will
most likely never show theirs.

A session's nested chats each have their own list, and each fills in separately.

### How current it is

- **A chat with its panel visible:** within about 5 seconds, as for its title.
- **A chat with its panel hidden:** when its turn ends.
- **A chat that hasn't used noggin yet:** as soon as it does.
- **Everyone else's panels:** as soon as that chat saves.
- **A chat that isn't running:** what it last saved. If you change its list in VS Code
  without the chat running, the card is out of date and doesn't say so.
- **On another computer, and in the desktop app:** no list.

### What doesn't change

- A chat that never worked in the noggin doesn't appear, whatever it recorded.
- Reading a chat's list doesn't make the chat look recently active.
- Nothing new is saved in the noggin.
- Chats outside VS Code (the command line, Codex, or Claude Code on their own) show
  no list.

## How it works

1. **Read.** `$vscode-bridge` asks VS Code for this chat's list and returns it in our
   own form.
2. **Save.** `$plugin-backend` saves it in the chat's row, whenever it saves the folder
   and branch. If nothing differs, nothing is written.
3. **Send.** Every panel already gets the rows, and hears when one changes.
4. **Show.** `$plugin-ui` hands the list to `$shared-ui`, whose card shows it.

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
| `target` | The web address, file address or path, or commit hash. An entry without one isn't saved |
| `label` | Its name. Left out if there's none, and then the card shows the target. For a file, the card always shows the file name |
| `role` | `output` for something the chat made, `reference` for something it looked at. Left out if not known |

- Newest first. VS Code's tool gives the oldest first, so we turn it around.
- Each successful read replaces the whole list, so entries removed in VS Code
  disappear here too.
- From VS Code: `website` becomes `page`, and `resource` or a type we don't know
  becomes `other`.
- The card uses `kind` for an entry's line and icon, and `role` for the eye.
- Codex and Claude Code can both fill in `kind` and `target`. The rest is optional.

### Which chats get a row

The same as today: a chat gets one the first time it uses noggin. The list is saved
along with that first use, so anything recorded earlier in the chat is there too. A
chat that never uses noggin saves nothing.

## When things go wrong

| What happens | Result |
|---|---|
| VS Code says the chat has none | The saved list is removed |
| The call fails, times out, or doesn't exist in this VS Code | The saved list stays; everything else is saved as usual |
| The answer isn't in the form we expect | Counts as a failed call. Logged once, without the answer |
| We don't know yet which VS Code chat this is | The list isn't saved until we do |
| VS Code hasn't finished registering the chat yet | Noggin already asks again until it has. The list is read after that |
| The chat has never used noggin | Nothing is saved |
| The chat isn't a collaborator in the noggin you're looking at | Not shown. A row never adds a collaborator |
| An older noggin is running too | It ignores the list, and keeps it when it changes other details |

- The rest of the refresh never fails because of the list.
- **An unexpected answer never empties a saved list.** The tool's answer is text meant
  for an agent, so an update could change it.

## Code changes

### `$vscode-bridge` (`copilot/vscode-bridge/`)

- `bridge.mjs`: `readOwnAttachments(options)`, which calls the tool and can be
  canceled like the other calls. It handles long answers with the existing
  `readOffloadedToolText`.
- `chats.mjs`: reading the text, beside the other parsing:
  - Each entry is `<id> (<type>, artifact|reference) <label> — <target>`.
  - The target is what follows the *last* ` — `, because names often contain one (35
    of today's entries do). It counts only if it looks like an address, a path, or a
    commit hash (7 to 64 hex digits). Otherwise it's part of the name.
  - A line that doesn't start an entry continues the name before it. Line breaks in a
    name become spaces.
  - Only the exact text `No artifacts or references recorded for this chat.` means
    empty. Any other text without entries counts as a failed call.

### `$chat-state` (`settings/src/`)

- `collaborators.ts`:
  - Add `attachments`. An empty list removes it.
  - A list is saved with its `host`, so it shows even for a chat without a folder.
  - **Compare lists by what's in them.** Fields are compared with `===` today, and each
    read makes a new list, so every refresh would write to the database.
- `state-db.ts` and the database's layout don't change.

### `$plugin-backend` (`copilot/`)

- `extension.mjs`:
  - `runHostRefresh` also reads the list, when VS Code is the host. It does so after
    `readOwnHostSession` succeeds, so being too early is already handled. A failure here
    doesn't fail the refresh.
  - When a turn ends, the `onActivity` hook starts a refresh, after any that's already
    running, and doesn't hold up the turn. **It starts at once, with no delay:** VS Code
    can stop a chat 10 seconds after its turn ends.
- `own-details.mjs`: keep the last list read, and save it wherever the folder is saved.
  That covers the chat's first use of noggin.

### `$plugin-ui` (`copilot/canvas/`)

- `live-activity.ts`: pass the list on, in the part that's only for the same host.
- `App.tsx`: hand `CollaboratorPresenceProvider` a way to open an entry. It uses the
  existing `attachment.open` request.

### `$shared-ui` (`ui/`)

- `activity.ts`: the list on `LiveCollaboratorActivity`.
- `collaboratorPresence.tsx`: one optional prop, the opener. All six places that show
  the card are inside this provider, so none of them changes.
- `CollaboratorHoverCard.tsx`: the list, before `noggin-collab-card-body`. The list
  itself is in `internal/CollaboratorAttachments.tsx`. It reuses
  what item attachments use: `useOpenAttachment`, `attachmentSpot`,
  `formatAttachmentDisplay`, and `WorkIndicator`.
- Without an opener, only `http` and `https` entries are links.

### Documentation

- `docs/site/pages/ui/components.md`, where it describes the card and the provider.
- `docs/architecture-boundaries.md`, boundary 9, in the same change as the code.

### Boundaries

**[Boundary 9](../architecture-boundaries.md) changes. David agreed on 29 December.**
Its line about what the computer keeps for each collaborator becomes:

> When each collaborator last used noggin, its folder and branch, the item it's
> reading, **and its artifacts and references**

The others hold:

| Boundary | How this keeps to it |
|---|---|
| 4 | `$shared-ui` is handed the list and the opener, and doesn't name VS Code |
| 5 | The panel gets the list, and opens entries, through its backend |
| 7 | The list goes in the existing database, through `$chat-state` |
| 8 | A chat reads only its own list, so no other chat is woken |
| 11 | Nothing in what's saved is particular to VS Code |
| 12 | Opening an entry goes through `startWork` |

## What I left out, and why

- **Whether a pull request is open or merged.** The list doesn't say, so it would mean
  asking GitHub or Azure DevOps.
- **Filling in old chats.** That needs the command. A chat's own copy of our extension
  can't do it, because VS Code starts it only when the chat is used.
- **Saying how old a list is, or that a chat from before the update has none yet.**
  Title and branch don't say it either.
- **Adding or removing entries from the card.** VS Code owns the list; this is a copy.
- **Linking entries to the item they were for.** VS Code records them per chat, so
  we'd be guessing.
- **Lists from Codex and Claude Code outside VS Code.** The saved form allows for
  them; nothing fills it.

## How we'll know it works

### Automatic tests

| Test | Passes when |
|---|---|
| Reading VS Code's text | Handles every type, a commit hash, no target, ` — ` in a name with and without a target, a line break in a name, and the empty text; the newest comes first |
| Turning it into what's saved | Each type gets the right kind and role; an unknown type becomes `other` |
| Unexpected text or a failed call | The saved list stays, other details are saved, and it's logged once |
| Nothing changed | A second identical read writes nothing |
| First use of noggin | A list read before it is saved with it; without a use, nothing is saved |
| Unknown chat | The list isn't saved until the chat is known |
| Turn end | A refresh starts at once with the panel hidden, and doesn't delay the turn |
| Another app's rows | Their lists aren't shown |
| Card | Shows links, a line for each type, with the right icons and numbers; no list when empty; a failed opening shows on that entry; without an opener, files are plain text |

### Trying it for real

In VS Code, with two chats, A and B, that have both worked in the same noggin:

1. In A, record a pull request, a web page, and a local file as artifacts, and an
   issue as a reference. **All four are on A's card within about 5 seconds**, in A's
   panel and in B's.
2. Click each. **Web links open in the browser; the file opens in the editor.**
3. Open A's card from an item row, Orient, Pulse, and a notification. **The same list
   in each.**
4. Remove one in A. **It goes from both panels.**
5. Hide A's panel, and have A record another. **It's in B's panel when A's turn ends.**
6. Record one in a nested chat of A. **It's on the nested chat's card, not A's.**
7. Archive A. **Its list is still on its card.**
8. Take a chat from before this was built that has a list, restore it if it's archived,
   and have it use noggin. **Its list appears on its card.**
9. In a new chat, record a web page before using noggin, then use noggin. **It's on the
   card.**
10. Look at the noggin file. **None of this is in it.**
11. Leave a panel visible for a minute with nothing changing. **The row isn't
    rewritten.**

### Final review checklist

- [x] The list is read, saved, and shown by the same code as the other chat details.
- [x] Nothing has its own timer or cache just for this.
- [x] No failed or misunderstood read can empty a saved list.
- [x] Reading the list never counts as using noggin.
- [x] Chats that have nothing to do with noggin save nothing.
- [x] Nothing in what's saved, or in `$shared-ui`, is particular to VS Code.
- [x] Boundary 9 says what's saved, in the same change as the code.
- [x] Every row of "When things go wrong" is covered by a test or was tried.
- [x] `node scripts/check-boundaries.mjs`, `node scripts/check-protections.mjs`, and
      `node scripts/verify-ship.mjs --ct` pass.
- [ ] Every step of "Trying it for real" was done, with results noted. (All but step 8.)
- [x] Nothing from "What I left out" crept in.

## What's been checked so far

On 28 and 29 December 2026, on David's Windows computer with VS Code Insiders 1.152.
Nothing in noggin's code was changed. Three throwaway sessions were made for this, and
deleted afterward.

**Reading the list**

- **The text is as described above.** A trial version of the reader got all 211 real
  entries right, from 69 sessions.
- **It gives only the asking chat's list.** With 40 entries in a session's main chat and
  1 in its nested chat, each saw only its own.
- **It's fast, even when long.** 18 thousandths of a second for 40 entries, all shown in
  full. The longest real list had 24.
- **A new entry is there at once.** It was in the list by the next call, before the turn
  ended.
- **VS Code now refuses** a commit without a link, and a file given as a plain Windows
  path. Older entries have both, so we handle both.
- **It doesn't ask for permission,** unless an organisation's policy requires approval.
  The user can turn the tool off. Saved lists then stay as they are.

**Old chats**

- **Showing a stopped chat usually doesn't start it.** The chat this was planned in is
  an example. It had no noggin panel, and it stayed stopped each of the six times it
  was shown, until it got a message.
- **The exception is a chat whose noggin panel was open earlier in the same run of VS
  Code.** Those started within half a second, all six times. VS Code's code keeps track
  of that only until it restarts.
- **VS Code refuses messages to an archived chat,** and reading a chat with
  `get_session_context` doesn't start it.

**Saving and opening**

- **Saving works in a trial version, beside today's.** An unchanged list wrote nothing.
  Today's version kept the list when it changed other details.
- **Of the 211 entries,** 103 open in the browser and 105 as files. 2 files are gone, and
  1 is a kind of address we can't open.

**Not checked**

- A chat whose folder has been deleted. VS Code's code says it refuses messages to such
  a chat, so its list would never appear.
- Whether a nested chat always finds out which chat it is. All five in the database
  had. It may not if VS Code asks for approval before running tools. Its list then isn't
  saved.
- Anything that needs the new code running: the end of a turn, two panels at once, and
  the card itself. "Trying it for real" covers those.

## What happened when we tried it

On 29 December 2026, with the new code installed in VS Code Insiders. A throwaway chat
and its nested chat did the recording. The card was looked at in a separate browser
that ran the real panel page with the real saved rows, not in VS Code's own panel.

| Step | Result |
|---|---|
| 1. Four entries on the card | **Works.** All four, newest first. This chat's own list was saved within about 2 seconds |
| 2. Clicking each | **Works,** up to handing the right address or file to the code that opens it. Nothing was really opened. A missing file and a kind of link we can't open each say so on the entry |
| 3. The same list everywhere | **Works** in the toolbar, item rows, Orient, Pulse, and a notification |
| 4. Removing one | **Works** |
| 5. Hidden panel | **Works.** Saved when the turn ended, with no panel open |
| 6. Nested chat | **Works.** Each chat's card has only its own |
| 7. Archived chat | **Works.** Its card, in Pulse, keeps the list |
| 8. A chat from before this was built | **Not tried.** It means sending a message to one of David's old chats |
| 9. Recorded before using noggin | **Works** |
| 10. Nothing in the noggin file | **Works** |
| 11. Nothing rewritten | **Works.** No writes in the last 54 seconds of watching |

**Fixed along the way:** in a short panel the list pushed the top of the card off the
screen.

**Not tried:** two panels open at once in VS Code, and step 8.

## Build order

1. **Read:** the call and the parsing, in `$vscode-bridge`.
2. **Save:** the list in `$chat-state`, then the refresh and the turn's end in
   `$plugin-backend`. Before building the card, check that the row has the list after a
   turn ends with the panel hidden. If it doesn't, stop and go back to David.
3. **Show and open:** `live-activity.ts`, the provider, the card, and `App.tsx`.
4. **Documentation, boundary 9, the real-life steps, and the final review.**
