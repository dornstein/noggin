---
title: Chat artifacts and references on collaborators
status: proposed
date: 2026-12-27
revised: 2026-12-29
---

# Chat artifacts and references on collaborators

> **Not started.** Building waits for David's yes to decisions 2 to 4 below, for
> [Live chat details move out of the noggin](2026-12-live-chat-details-in-database.md)
> to be finished, because both change the same files, and for his go-ahead.

## The problem

A chat in VS Code keeps a list of what it made and what it looked at: pull
requests, issues, commits, websites, files. VS Code shows that list only in the
chat itself. In a noggin you can see that a chat worked on an item, but not that
it opened a pull request, so you have to go and find the chat to get the link.

## The idea

**Each chat's card lists that chat's artifacts and references as links.**

VS Code can give us every chat's list at once, so noggin asks VS Code and shows
the answer. **It saves nothing.** The list is live, like a chat's title and
whether it's busy.

### Words used here

| Word | Meaning |
|---|---|
| **Artifact** | Something the chat made or changed, as recorded by VS Code |
| **Reference** | Something the chat only looked at, as recorded by VS Code |
| **Chat list** | One chat's artifacts and references together |
| **Card** | What appears when you point at a collaborator |

## What's decided

| # | Decision | Why | State |
|---|---|---|---|
| 1 | Show both artifacts and references, of every type | Showing less later is easy | Agreed |
| 2 | Ask VS Code for all chat lists at once, with its own command, knowing that it isn't officially supported | See "Why VS Code's command" and "None of this is officially supported" | **Proposed.** Before: each chat reads its own |
| 3 | Save nothing | VS Code already keeps the lists, and gives them out even for archived chats | **Proposed.** Before: save them in the database |
| 4 | Ask at most every 30 seconds, and only while the noggin panel is visible | Each time costs VS Code about 0.2 seconds of work | **Proposed.** Before: every 5 seconds, and when a chat finishes a turn |
| 5 | The card starts as a plain bulleted list of links | It shows that the information flows; looks come later | Agreed |
| 6 | What we hand to the card doesn't copy VS Code's form | Another app can fill it later | Agreed |
| 7 | An app shows these only for its own sessions | The rule in the plan above. The desktop app has none, so it shows none | Agreed |

The saved form (`kind`, `target`, `label`, `role`) no longer needs a decision.
Nothing is saved, so the form can change whenever the card needs more.

### Why VS Code's command

`code agent ps --json --all` lists all of VS Code's sessions and chats, with each
chat list as structured data. The other way is the `list_artifacts_and_references`
tool, which this plan used before.

| | VS Code's command (proposed) | The tool (before) |
|---|---|---|
| **Whose lists** | Every chat's, archived ones too | Only the chat that asks |
| **Chats that aren't running** | Current | Whatever they last saved |
| **Works right after the update** | For every chat | Only once each chat has run the new version |
| **Form** | Structured data | Text meant for an agent |
| **Saving** | None | A new field in the database, and a new line in boundary 9 |
| **Extra refresh when a turn ends** | None | Needed |
| **Time for each read** | About 0.2 seconds | About 0.02 seconds |
| **Documented by VS Code** | No, only in the command's own help | No |
| **Risk** | It has broken in a release before. We have to find the right program; checked only on Windows | The text can change at any time |

### None of this is officially supported

**VS Code has no supported way to get these lists today.** Checked on 29 December
2026:

- **The command** is in `code agent --help`, and its bugs get fixed, but VS Code's
  documentation and release notes don't mention it. In stable 1.141.0 it couldn't
  list any sessions
  ([microsoft/vscode#340674](https://github.com/microsoft/vscode/issues/340674),
  fixed for 1.142).
- **The lists** are in a field that VS Code added for itself
  (`agentHost/sessionArtifacts`). It isn't in the published protocol, so nothing
  promises that it will stay.
- **The documented way in** is to connect to VS Code with that protocol, using the
  address and connection token from `code agent endpoints`. It gives the same
  undocumented field. It would also mean noggin holding a token for VS Code's agent
  host, which showing a list of links doesn't justify.
- **An official form is proposed, not agreed:**
  [microsoft/agent-host-protocol#507](https://github.com/microsoft/agent-host-protocol/issues/507),
  with a draft change from October 2026.

If the command or the field changes, the lists stop updating or disappear from the
cards until noggin is fixed. Nothing else is affected, and nothing is lost, because
noggin saves none of it. Only `$vscode-bridge` knows where the lists come from, so
moving to an official form later changes only that part.

If David prefers the tool, this plan needs the saving, turn-end, and text-reading
parts back. They're in this file's history.

## What people will see

### On the card

- Between the card's header and its activity there's a bulleted list. Each bullet
  is the entry's name, as a link. Pointing at it shows the full address.
- It holds artifacts and references together, in VS Code's order. The first
  version doesn't mark which is which.
- It's the same everywhere the card appears: the toolbar, the "more" menu, item
  rows, Orient, Pulse, and notifications.
- With nothing to list, there's no list, heading, or placeholder.
- A long list scrolls inside the card. The longest today has 24 entries.
- Archived chats show theirs too. Most of today's lists belong to archived chats.

### Clicking an entry

| Entry | What happens |
|---|---|
| Web address | Opens in the browser |
| File | Opens the way an item's attached file does |
| Commit with no web address | Plain text: its name and short hash |
| Any other kind of address | The entry says it can't open this kind of link |

Waiting and errors show on the entry you clicked, as for an item's attachments.

### How current it is

- **Panel visible:** a new pull request appears within about 30 seconds, whichever
  chat made it.
- **Panel hidden:** nothing is asked. When the panel comes back, it asks at once if
  the last answer is over 30 seconds old.
- **On another computer, and in the desktop app:** no list.

### What doesn't change

- A chat that never worked in the noggin doesn't appear, whatever it recorded.
- Nothing new is saved, in the noggin or on the computer.
- Chats outside VS Code (the command line, Codex, or Claude Code on their own) show
  no list.

## How it works

1. **Ask.** `$vscode-bridge` runs VS Code's command and returns, for each chat id, a
   list of `{ label, target? }`. `target` is a web address or a file.
2. **Match.** `$plugin-backend` keeps the lists of the collaborators in the noggin
   being shown, and drops the rest. The other chats' lists never reach the panel.
3. **Send.** They go to the panel with the live chat information it already gets.
4. **Show.** `$plugin-ui` hands them to `$shared-ui`, whose card shows them.

### Finding the right program

It has to be the one that belongs to the running VS Code. Another version's finds
nothing: with only Insiders running, stable's reported no sessions.

VS Code runs our extension with its own program, so on Windows the command is in the
`bin` folder beside it: the one file named `code-tunnel*.exe`
(`code-tunnel-insiders.exe` for Insiders). If there isn't exactly one, no lists are
shown.

### Which chat an entry belongs to

Each entry names its chat by address:

- If that's the session's `defaultChat`, the chat id is the last part of the
  session's `resource`.
- Otherwise, it's the last part of the entry's own `chat`.

That id is the last part of the collaborator's id (`agent:copilot/<chat id>`).

## When things go wrong

| What happens | Result |
|---|---|
| The program isn't found | No lists. Logged once |
| The command fails, or takes over 10 seconds | The last lists stay. Logged once, and tried again 30 seconds later |
| The answer isn't in the form we expect | The same |
| One entry isn't in the form we expect | That entry is left out |
| VS Code says a chat has none | Its list goes from the card |
| An entry has no name | Its address or file name is shown |
| The chat isn't a collaborator in this noggin | Not shown. This never adds a collaborator |
| We don't know yet which VS Code chat a collaborator is | No list until we do |

- The rest of the refresh never waits for this, so titles and "busy" stay as quick
  as today.
- **Never log the command's output.** It can hold private session details and
  connection tokens.

## Code changes

### `$vscode-bridge` (`copilot/vscode-bridge/`)

- `bridge.mjs`: `readChatLists(options)`, which can be canceled like its other calls.
  It's handed the means to run a program by `index.mjs`, as it's handed `callTool`.
- `chats.mjs`: turning the answer into lists, beside the other parsing.
- Running it:
  - Allow a large answer. It's 0.7 MB today, and Node stops at 1 MB unless told
    otherwise.
  - Hide its window (`windowsHide`), or a console may flash up on Windows.

### `$plugin-backend` (`copilot/extension.mjs`)

- `runHostRefresh` starts the read if a panel is visible and the last one began over
  30 seconds ago, like its once-a-minute look for archived chats. It doesn't wait
  for it. When the lists arrive, it calls `broadcastSession()`.
- `buildSessionSnapshot` adds one field: the lists, by collaborator id. They aren't
  put on `sessions`, which leaves out some chats that have cards, such as ones
  from other folders.

### `$plugin-ui` (`copilot/canvas/`)

- `panel-requests.ts`: the new field on `PanelSession`.
- `App.tsx`: hand the lists, and a way to open an entry, to
  `CollaboratorPresenceProvider`. Opening uses the existing `attachment.open`
  request.

### `$shared-ui` (`ui/`)

- `collaboratorPresence.tsx`: two optional props, the lists and the opener. All six
  places that show the card are inside this provider, so none of them changes.
- `CollaboratorHoverCard.tsx`: the list, before `noggin-collab-card-body`. It reuses
  what item attachments use: `useOpenAttachment`, `attachmentSpot`,
  `formatAttachmentDisplay`, and `WorkIndicator`.
- Without an opener, only `http` and `https` entries are links.
- Nothing here names VS Code.

### Documentation

- `docs/site/pages/ui/components.md`, where it describes the card and the provider.

### Boundaries

I checked this against [the boundaries](../architecture-boundaries.md) and found
none that need to change:

| Boundary | How this keeps to it |
|---|---|
| 4 and 11 | `$shared-ui` is handed the lists and the opener. `$vscode-bridge` knows nothing about noggins |
| 5 | The panel gets the lists, and opens entries, through its backend |
| 8 | It asks for VS Code's list of sessions and reads no chat, so it wakes none |
| 9 | Nothing new is saved |
| 12 | Opening an entry goes through `startWork` |

## What I left out, and why

- **Icons, grouping, PR numbers and status, telling artifacts from references.**
  Better designed once real lists are on screen.
- **A refresh button, or asking sooner after a turn ends.** See first whether 30
  seconds feels slow.
- **Adding or removing entries from the card.** VS Code owns the list.
- **Linking entries to the item they were for.** VS Code records them per chat, so
  we'd be guessing.
- **Lists from Codex and Claude Code outside VS Code.** Nothing here gets in their
  way.

## How we'll know it works

### Automatic tests

| Test | Passes when |
|---|---|
| Reading the answer | Main and nested chats get their own entries; every type works; a commit without a web address becomes text with its hash |
| A bad answer | A failure or an unexpected form keeps the last lists and is logged once, without the output; one bad entry doesn't lose the others |
| Timing | Nothing runs while the panel is hidden, or twice within 30 seconds; a slow command doesn't hold up the refresh |
| Matching | Only this noggin's collaborators are sent, archived ones included |
| Card | Shows links; no list when empty; a failed opening shows on that entry; without an opener, files are plain text |

### Trying it for real

In VS Code, with two chats, A and B, that have both worked in the same noggin:

1. In A, record a pull request, a web page, and a local file as artifacts, and an
   issue as a reference. **All four are on A's card within about 30 seconds**, in
   A's panel and in B's.
2. Click each. **Web links open in the browser; the file opens in the editor.**
3. Open A's card from an item row, Orient, Pulse, and a notification. **The same
   list in each.**
4. Remove one in A. **It goes from both panels.**
5. Record one in a nested chat of A. **It's on the nested chat's card, not A's.**
6. Archive A. **Its list is still on its card.**
7. Look at the card of a chat archived before this was built. **Its list is
   there.**
8. Look at the noggin file. **None of this is in it.**
9. Watch for a minute with the panel visible. **No window flashes up.**

### Final review checklist

- [ ] Nothing is saved, and there's no new timer.
- [ ] The command's output is never logged.
- [ ] No failed or misunderstood read empties the cards.
- [ ] Only this noggin's collaborators' lists reach the panel.
- [ ] Nothing in `$shared-ui` names VS Code.
- [ ] Every row of "When things go wrong" is covered by a test or was tried.
- [ ] `node scripts/check-boundaries.mjs` and `node scripts/verify-ship.mjs --ct` pass.
- [ ] Every step of "Trying it for real" was done, with results noted.
- [ ] Nothing from "What I left out" crept in.

## What's been checked so far

On 28 December 2026, on David's Windows computer, with VS Code Insiders 1.152:

- **What it returns.** 277 sessions with 495 chats. 68 sessions had 204 entries: 106
  files, 74 pull requests, 20 websites, 2 issues, 1 commit, and 1 other. 65 of the
  68 were archived. Every entry had an address.
- **The ids match noggin's own.** All 21 chats I compared: 16 main and 5 nested.
- **What it costs.** About 0.2 seconds each time, plus about 0.2 seconds of
  processor time in VS Code. Every 30 seconds, that's about 1% of one processor core
  for each visible panel.
- **It wakes no chat.** In VS Code's source, the command only asks for the list of
  sessions. I read the parts it uses, not everything behind them.
- **With no VS Code running,** it exits with an error and gives no list.
- **Where the program is.** All 11 extension processes running then used Insiders'
  own program, and the command is in the `bin` folder beside it.
- **File addresses.** Some are plain Windows paths (`C:\...`). Our opener's code
  already handles those.

**Not checked:**

- Running the command from inside our extension. That's the first build step.
- macOS, Linux, and remote or WSL windows. If the program isn't found there, cards
  look as they do today.
- VS Code started with its own data folder (`--user-data-dir`). The command may need
  to be told the folder.

## Build order

1. **Prove the risky part.** From inside the extension, find the program, run it, and
   get the lists. If that fails, stop and go back to David.
2. **Read and match:** `$vscode-bridge`, then `$plugin-backend`.
3. **Show and open:** the provider, the card, and `App.tsx`.
4. **Documentation, the real-life steps, and the final review.**
