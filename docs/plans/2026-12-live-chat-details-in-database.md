---
title: Live chat details move out of the noggin
status: in_progress
date: 2026-12-28
---

# Live chat details move out of the noggin

## The problem

For every chat that has worked in a noggin, the noggin file records who it is
(name, color, icon) and also what it's doing on this computer: when it was last
active, which item it's looking at, and its folder and branch. That second kind
of information:

- **isn't useful to anyone else.** A folder on my computer means nothing on yours.
- **gets published.** The noggin in this repository is public. The copy on `main`
  has 73 local folder paths and branches in it.
- **makes the file change when nobody changed anything.** Just reading a noggin
  rewrites the file, at most every 3 seconds. In the last 31 committed versions,
  105 collaborator records changed, and 44 of those changes were only this.
- **is most of what a record holds.** Without it, this noggin's 91 records shrink
  from 33 KB to 13 KB.

We're about to add more of the same kind (each chat's pull requests and files),
so this should be settled first.

## The idea

**The noggin keeps who worked in it. The computer keeps what each chat is doing
right now.**

To decide where something belongs, ask: *would someone opening this noggin on
another computer next year need it?* If yes, it goes in the noggin. If no, it goes
in the computer's own database, `~/.noggin/state.db`, which already holds
notifications and which noggin each chat has open.

| | Noggin file | This computer's database |
|---|---|---|
| Name, color, icon | ✓ | |
| Archived | ✓ | |
| Who changed what, and when | ✓ (already in item history) | |
| Folder, worktree, branch | | ✓ |
| Which item an agent is reading | | ✓ |
| Last active | Worked out from who changed what | ✓, for activity that changed nothing |
| First seen | Removed | |

### Which app shows what

An app that shows a noggin (a *host*) is one of two kinds:

| | Noggin-only | Session-aware |
|---|---|---|
| **Knows about** | What's in the noggin | That, and its own sessions |
| **Shows** | Name, color, icon, archived, and who changed what | Also title, busy, folder, and branch, for its own sessions |
| **Today** | The desktop app | The VS Code canvas |

**A host shows session details only for its own sessions**: the ones it runs, or the
ones run by the app it lives in. Any other collaborator still appears, with what the
noggin says about it. If the desktop app runs sessions one day, it becomes
session-aware for those, and not for VS Code's.

What an agent is reading, and when it last used noggin, aren't session details.
Noggin learns them from the agent's own tool calls, whoever runs the session. So a
session-aware host shows them for every agent, such as a Claude Code chat.

### Words used here

| Word | Meaning |
|---|---|
| **Collaborator** | The noggin's record of a chat, agent, or person that worked in it |
| **Chat details** | What the database keeps about a chat: folder, worktree, branch, last active, and what it's reading |
| **Host** | The app a noggin is shown in, such as VS Code or the desktop app |
| **Own chat** | The one chat a copy of the extension belongs to |

## What's decided

David agreed to all of these on 28 December 2026.

| # | Decision | Why |
|---|---|---|
| 1 | Chat details live in the database, and are seen only on that computer | They mean nothing elsewhere |
| 2 | Archived stays in the noggin | See below. This differs from the first proposal |
| 3 | Each chat saves only its own details | Nobody has to guess whose information is newer |
| 4 | "First seen" is dropped | Only a line on the card uses it |
| 5 | A host shows session details only for its own sessions. The desktop app has none, so it stops showing folder, branch, and what an agent is reading | A clear rule, whatever apps come later. See "Which app shows what" |
| 6 | It ships all at once, followed by one restart of everything | Every chat needs a restart anyway. See "Shipping it" |

**Why archived stays.** I first proposed moving it. But it's tidying that helps
everyone: on another computer, about 90 finished chats would all come back into
the collaborator list. It also changes about once in a chat's life, so it isn't
noise. And leaving it alone means the archive buttons, colors, and archive syncing
don't change at all.

## What people will see

### On the computer where the chats run

- The same chips, cards, and activity marks as today, in the VS Code canvas.
- The card no longer has "First seen".
- Reading a noggin or switching branch no longer changes the file. The first time
  a chat uses a noggin, it's still added to the file.
- A chat's folder and branch are current in every noggin, not only the one it used
  last.
- **Reading:** we keep only the latest item each chat read. When it reads in another
  noggin, that reading leaves the first one, where its mark goes back to the last
  item it changed.
- **A few marks no longer move.** When a chat moves a link, deletes an item, or makes
  an edit that changes nothing, its mark stays where it was. Nothing on an item
  records those. "Last active" is still right.
- **Right after the update:** cards have no folder or branch. Each chat's come back
  with its next noggin tool call. Chats that no longer run don't get theirs back.

### On another computer

- Names, colors, icons, archived chats, and all history, as today.
- "Last active" is the last time that collaborator changed something.
- No folder, branch, or reading.

### In the desktop app

It's noggin-only, so it shows the same as another computer: no folder, branch, or
reading.

### From the command line

`noggin show --by <agent>` no longer makes that agent show as reading. Changes made
from the command line show as they do today.

## How it works

### What the database keeps

One row for each collaborator id, the same id the noggin uses:

```json
{
  "id": "agent:copilot/30707d0e-…",
  "host": "vscode",
  "workspace": "c:\\repos\\app.worktrees\\fix-login",
  "worktree": true,
  "branch": "fix-login",
  "seenAt": "2026-12-28T09:14:03.120Z",
  "reading": {
    "nogginUri": "file:///c:/repos/app/.noggin.yaml",
    "key": "i-20261228-005531-fcef52",
    "at": "2026-12-28T09:14:03.120Z"
  }
}
```

### Saving

- **Who:** the VS Code extension and the MCP server, each for its own agent. What
  the extension learns about *other* chats is still shown live and never saved.
- **When:**

  | What happens | What's saved |
  |---|---|
  | A noggin tool call | The time, the folder and branch, and the item read, if any |
  | The own chat's folder or branch changes | Only the folder and branch, and only if the chat already has a row |

- **Only a tool call counts as activity.** While a canvas is visible, the extension
  checks its chat every 5 seconds. If that counted, an idle chat would look active for
  as long as its canvas is open.
- **`host` says whose session it is**: `vscode`, or `copilot-cli` when the extension
  runs there. It's saved with the folder, once the extension knows it. Until then only
  the time and the item read are saved.
- **Folder, worktree, and branch belong together.** A new folder replaces all three.
  In the same folder, a missing branch means "not known", so the last known one stays,
  as today.
- **Which item is being read:** the one `noggin_show` was asked for. A link counts
  as the item it points to. Showing the whole tree isn't reading an item.
- **Never in the way:** a tool call doesn't wait for it, and can't fail because of
  it.

The MCP server knows no host, folder, or branch, so it saves only the time and the
item.
All Claude Code chats share one id (`agent:claude-code`), so the last to save wins,
as today.

### Showing

The extension already sends its canvas what VS Code says about chats. It adds the
saved rows, as a separate list, and sends again when any row changes. The canvas
then combines the sources:

| Shown | Comes from |
|---|---|
| Last active | The newest of: VS Code, the saved row, the collaborator's latest change in this noggin |
| Folder, worktree, branch | VS Code if it gives a folder, or else the saved row if it's from the same host. Never a mix of the two |
| Where an agent is | The item it last changed here, or the one it's reading if that's newer and in this noggin |
| Busy | VS Code only |

**"Latest change in this noggin"** looks at who last changed each item, at item
history, and at deleted items. History alone isn't enough: a copy isn't in it, and a
deleted item's is kept separately. A mark needs an item that still exists.

The saved rows must stay separate. The canvas takes any chat in VS Code's list as
one it can archive, and a saved row doesn't promise that.

A saved row never adds a collaborator. It only fills in details of those the noggin
already has.

## When things go wrong

| What happens | Result |
|---|---|
| The database is missing, damaged, or can't be used | The noggin works. Saved details are missing. It's reported once, as today |
| The database is busy | The save waits its turn in the background; what's shown is what was last read |
| Two chats save at once | They take turns, and each changes only what it knows |
| The database was made before this change | The new table is added at the first save. Until then there are no rows |
| An older noggin uses the same database | It ignores the new table |
| We don't know yet which chat this is | The row uses the same temporary id as the change does. Later, an unused row is left over, which does no harm |
| VS Code stops giving a branch | The last known one stays until the folder changes, as today |
| The item being read is deleted | The mark goes back to the last item the chat changed |
| A noggin file still has the old fields | It opens. They go away the next time it's saved |

## Shipping it

Today's noggin **refuses to open** a file whose collaborators have no "first seen"
and "last seen". So once a new version has saved a noggin, everything still running
the old one gets an error when opening it: other chats, the desktop app, and other
MCP servers. **Nothing is lost**, and updating fixes it. So we do it in one go:

1. Update the plugin, the desktop app, and any separately installed `noggin-cli` and
   `noggin-mcp`.
2. Right away, restart VS Code, the desktop app, and any other agents that use noggin.

That's enough because nobody else depends on noggin yet. The alternative is an extra
release first, which only makes the old version accept such files. It would avoid the
errors, but everything would have to be updated and restarted twice.

This doesn't clean up what's already published. The 73 folder paths and branches
stay in the repository's git history.

## Code changes

**Engine** (`noggin-api.mjs`, `noggin-api.d.mts`, `noggin.schema.json`)

- Remove `firstSeenAt`, `lastSeenAt`, `workspace`, `worktree`, `branch`, and
  `attention` from collaborator records, with their checks and their part in
  `collaboratorsEqual` and `freezeDocument`. Also the `byWorkspace`, `byWorktree`,
  and `byBranch` options, the attention argument of `recordCollaboratorOp`, the
  `CollaboratorAttention` types, and the 3-second limit in `show`.
- `show` then writes only to add a collaborator, rename it, or un-archive it.
- `providers/localstorage.mjs` (the docs playground) cleans up a file when loading it,
  as the file provider already does. Otherwise old fields would stay there.
- The engine doesn't learn about the database.

**Database (`settings/src/state-db.ts`)**

- A `collaborators` store with `list()`, `save(id, changes)`, and `onDidChange()`.
  Anything left out of `changes` stays as it was. If nothing differs, nothing is
  written.
- The table is made with `CREATE TABLE IF NOT EXISTS` when saving, and a missing
  table reads as empty. **The layout version stays 1.** Raising it would make every
  older noggin report the database as damaged.

**Extension and MCP server**

- One small function in `mcp/tools.mjs` gives the item a tool call read, if any.
  Both use it.
- `extension.mjs`: save after a tool call, in the refresh, and when VS Code reports a
  new folder or branch (`session.context_changed`). That last one matters when the
  canvas is hidden. Folder and branch leave `byMeta`; the session link and nested flag
  stay.
- `extension.mjs` and `canvas/panel-requests.ts`: the message that carries VS Code's
  chats to the canvas also carries the saved rows, and is sent again when they change.
- The extension already knows whether it runs in VS Code (`isAgentHost`). That gives
  `host`.
- `noggin-mcp.mjs`: save after a tool call.
- `collaborator-sync.mjs` doesn't change.

**Views (`ui/`, `copilot/canvas/App.tsx`)**

- The live activity the views already get for each collaborator also carries
  reading, folder, worktree, and branch. `App.tsx` fills it in from both sources.
- Noggin addresses are compared with the existing `nogginSettingsKey`, since Windows
  can write the same one as `C:` or `c:`.
- One helper in `activity.ts` answers "when was this collaborator last active?".
  Every place that reads `lastSeenAt` uses it: `NogginCollaborators`, `TreeToolbar`,
  `NogginPulse`, `NotificationCard`, `orientView`, `CollaboratorHoverCard`, and the
  tooltip and activity marks in `activity.ts`.

**Existing tests** that cover the old fields move to the new sources and keep what
they check: `engine/test/collaborators.test.mjs`, and in `ui/src/__tests__/`,
`activity`, `NogginCollaborators`, and `NogginStack`.

**Documentation**

- `docs/site/generators/api.mjs` (removed types), `docs/site/pages/ui/components.md`,
  `CONTRIBUTING.md` ("How saving works"), `settings/README.md`, and the engine
  reference comments.

## What I left out, and why

- **Session details in the desktop app.** It has no sessions of its own. Running some,
  through the Copilot SDK, would be a project of its own.
- **Showing VS Code's sessions in the desktop app.** It's possible: VS Code has a
  command that lists them for other programs. But they aren't the desktop app's.
- **Copying today's details into the database.** They're only useful for chats that
  still run, and those save their own.
- **Saving what we learn about other chats.** VS Code gives it again each time.
- **A row for each chat in each noggin.** One latest reading for each chat is enough.
- **Limiting how often we save, and removing old rows.** Saves are quick and rows are
  small. Either rule could also lose something real.
- **Not adding a chat that only reads.** It'd be reasonable, but it changes who
  appears in the list. Separate question.
- **Pull requests and files.** That's the next plan,
  [`2026-12-chat-artifacts-on-collaborators.md`](2026-12-chat-artifacts-on-collaborators.md).
  They become one more field in the same row, saved and shown the same way.

## How we'll know it works

### Automatic tests

| Test | Passes when |
|---|---|
| Old files | A file with the old fields opens, and so does one without them. Also in the docs playground |
| Old fields go away | After any save they're gone, and the rest is intact |
| Reading doesn't write | A second `show` by the same collaborator leaves the file untouched |
| First use | The first `show` still adds the collaborator |
| Older database | Saving works on a database without the table, and its other tables are untouched |
| Two processes | Two processes saving at once lose nothing, in one row or in two |
| Partial save | What's left out stays; a new folder replaces all three; the same folder without a branch keeps it |
| Idle chat | With its canvas open and nothing happening, nothing is saved and it stops looking active |
| Hidden canvas | A new branch in the same folder is saved |
| Can't save | With an unusable or busy database, a tool call succeeds without waiting |
| Combining | Each row of the "Showing" table |
| No database | Last active and place are right after an edit, a copy, and a delete |
| Not archivable | A chat known only from a saved row gets no "Archive session" button |
| Right host | A folder and branch saved by another host aren't shown; its last active and reading are |
| Right noggin | A reading in another noggin isn't shown, and `C:` and `c:` are the same noggin |

### Trying it for real

In VS Code, with two chats, A and B, that have the same noggin open:

1. Commit the noggin. Have A read three items. **A's mark moves in both canvases, and
   `git status` shows no change.**
2. Switch A's branch. **Both cards show it, with no change to the file.**
3. Have A change an item. **The mark and last active follow.**
4. Close VS Code and open it again. **B's canvas still shows A's branch and last
   active.**
5. Have A read an item in another noggin. **In the first, its mark goes back to the
   last item it changed there.**
6. Leave A alone with its canvas open. **It stops looking active.**
7. Archive A. **It's archived in both, and its card still has its branch.**
8. Open the noggin in the desktop app. **Names, colors, archived, and history are
   right. Nothing is broken or oddly blank.**
9. Close VS Code, rename `state.db`, and open VS Code again. **The noggin works. A's
   details return after its next tool call.**
10. Look at the file. **No folder, branch, or time in any collaborator.**

**Results, 28 and 29 December 2026.** Every step passes:

| Step | Result |
| --- | --- |
| 1 | Passed. The mark moved within seconds. |
| 2 | Passed, with a delay. Both cards showed the branch only when A's turn ended, because that's when VS Code reports it. |
| 3 | Passed. |
| 4 | Passed. After the restart, another chat's canvas showed the right branch and last active. |
| 5 | Passed. |
| 6 | Failed at first: a chat never stopped looking active in its own canvas, because noggin's own checks with VS Code counted as the chat working. Version 0.24.0 has this too. Fixed, with a test; it now goes from active to idle in about 30 seconds. |
| 7 | Passed. |
| 8 | Passed. |
| 9 | Passed. Noggin made a new database. Names, history, and last active were right without the old one, and a chat's folder and branch came back with its next tool call. |
| 10 | Passed. |

Step 9 also showed that `scripts/smoke-test-mcp.mjs` saved a row in the real database. It now
uses a temporary `NOGGIN_HOME`.

### Final review checklist

- [x] The noggin's collaborator records hold only id, name, color, icon, and archived.
- [x] Nothing but `state-db.ts` touches the new table.
- [x] Only a chat's own extension or MCP server writes its row.
- [x] No tool call waits for or fails because of a save.
- [x] No view still uses the old fields, and all use the one last-active helper.
- [x] No host shows session details for a session that isn't its own.
- [x] A saved row never adds a collaborator or an archive button.
- [x] `node scripts/check-protections.mjs` and `node scripts/verify-ship.mjs --ct` pass.
- [x] Every step of "Trying it for real" was done, with results noted.
- [x] Nothing from "What I left out" crept in.

## What's been checked so far

- **Every place that writes or reads the old fields**, in the source of the engine,
  extension, MCP server, command line, desktop app, and views.
- **The noggin already knows who changed what**, except for the three cases under "A few
  marks no longer move".
- **Saving is cheap.** On this computer, with 100 rows: 5 ms to save (15 at worst in
  95% of tries) and under 1 ms to read. With 1,000 rows: 9 (31) and 3 ms. Measured on
  a table of the same form.
- **Other processes notice a change** within about a quarter of a second; that's how
  notifications work today.

## What the reviews changed

Two independent reviews of the first draft, one for mistakes and one for needless
complexity, checked it against the source.

- **Removed as needless:** the extra first release, saving at most every 3 seconds, and
  removing rows after 90 days.
- **Fixed:** an idle chat with an open canvas would have looked active forever. A new
  branch wasn't saved while the canvas was hidden. "Last active" missed copies and
  deletions. The same noggin could count as two because of `C:` and `c:`. The docs
  playground kept the old fields.
- **Corrected claims:** we can't tell "no branch" from "branch not known", and a few
  marks no longer move.
- **Held up:** archived staying in the noggin, saved rows staying a separate list, and
  the database's layout version staying 1.

## Build order

1. **Database:** the table and store, with tests.
2. **Save** from the extension and MCP server. Nothing shows it yet.
3. **Show** from the new sources, while the noggin still has the old fields, so any
   difference is easy to see.
4. **Remove** the old fields from the engine.
5. **Documentation, the real-life steps, and the final review.**
