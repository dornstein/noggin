---
title: Reliable saving
status: implemented
date: 2026-12-26
---

# Reliable saving

**Status:** built, in [#18](https://github.com/dornstein/noggin/pull/18).

The first part is the whole idea. The rest is the exact design: what's in the
database, how a file is saved, and what happens when things go wrong.

## The problem

Each chat runs its own noggin process, and they all share the same few files.
Today that goes wrong in three ways:

1. **A slow process can overwrite newer work.** Noggin treats a lock held for 30
   seconds as abandoned and takes it. The first process may only be slow. When it
   carries on, it saves an old copy over the newer one.
2. **"Empty" and "missing" are taken to mean "new".** An editor or git can leave
   `.noggin.yaml` empty or missing for a moment. If noggin saves in that moment,
   the whole noggin is replaced by the one new change.
3. **A failed save can crash noggin.** That's what happened in several chats on
   25 December: a disk stall made saves of the panel's state time out.

Only the third is known to have happened in real use. I produced the other two in
tests on today's code.

## The idea

- **What a noggin is doesn't change.** It's still a URI and a set of operations. Only
  the file provider knows that some noggins are files, so only the file provider
  changes how they're saved.
- **Files you'd open yourself stay files.** `.noggin.yaml` and your settings stay
  where they are, in the same format.
- **State only noggin reads moves to one small database.** It knows each noggin by its
  URI, and nothing else about it.
- **The operating system keeps the lock.** It releases the lock when the process
  ends, however it ends. Noggin never guesses that a lock is abandoned.
- **When noggin isn't sure what it's looking at, it doesn't save.** It says "NOT
  saved", and why.

| What | Today | Proposed |
|---|---|---|
| A noggin kept in a file | `.noggin.yaml` | The same file |
| Any other noggin | Wherever its provider keeps it | The same place |
| Settings, your instructions and skills | `~/.noggin/settings.json` | The same file |
| Cards | `~/.noggin/notifications.json` | `~/.noggin/state.db` |
| Which noggin each chat has open | `~/.noggin/canvas-state.json` | `~/.noggin/state.db` |
| Which VS Code chat each conversation is | `~/.noggin/own-chats.json` | `~/.noggin/state.db` |
| Chats waiting to be archived | `~/.noggin/archive-requests.json` | `~/.noggin/state.db` |

Nothing is carried over from the four old state files. After the update, unanswered
cards are gone and each chat's panel starts fresh, once.

## A noggin still isn't a file

Everything above the providers should work with a URI and a set of operations, and not
know how a noggin is stored. The design keeps to that rule:

| Part | What changes | Does it know about files? |
|---|---|---|
| Engine and its operations (`add`, `done`, and so on) | The description of `transact`, below | No |
| File provider | All of "Saving a file", below, and a noggin opened from a path gets a URI | Yes, and it's the only provider that does |
| Memory and localStorage providers | One step moves, to keep the promise below | No |
| HTTP provider | Nothing. It's read-only. | No |
| The database | It's new | No. It has URIs and item keys. |
| Panel and desktop app | They stop writing noggin files themselves, and show the provider's own message when a save fails | Only to find noggin files and let you pick one |
| CLI and MCP server | Nothing | Only to accept a path and pass it to the file provider |

Today's code already breaks the rule in a few places. This design fixes three of them:
the apps writing noggin files themselves, error messages that assume a file, and
noggins known by a path. It adds none. The others, such as the panel reading files
directly to list their titles, don't affect saving and are tracked separately.

**One contract changes.** Every change to a noggin, whatever its provider, goes
through `transact`. Its description becomes:

```ts
/**
 * Atomically load fresh state, run `plan(doc)`, apply its `ops`, and persist.
 * - `plan` may be run more than once, each time on fresh state, and only its last run
 *   is saved. It must be safe to repeat.
 * - If `plan`, its `ops`, or its `result` fails, nothing is saved.
 * - If saving itself fails, nothing was saved, unless the provider can't be sure. Then
 *   its message says so.
 */
transact(plan)
```

- **Safe to repeat.** The file provider needs this, because it runs the plan again if
  someone edits the file meanwhile. Every plan in today's code already is.
- **The result comes before saving.** Today the providers build the reply after saving,
  so if that failed, a saved change would be reported as failed.
- **Unless the provider can't be sure.** The file, memory, and localStorage providers
  always know. One that saved to a server might not: if the connection drops after it
  sends a change, the change may have gone through.

**One function is added, to the file provider.** Today the panel and the desktop app
write the file themselves for "New", "Recreate", and "Save a copy". They'll ask you
where, as now, and then call this, which sits beside `openFileNoggin`:

```ts
/**
 * Save a new noggin at `path`, and return its URI. An existing file is left alone,
 * unless `replace` is set. `from` copies any open noggin, whatever its provider.
 */
createFileNoggin(path: string, opts?: { title?: string; from?: Noggin; replace?: boolean }): Promise<string>
```

**A noggin is always known by its URI.** Today one opened from a path, such as
`~/.noggin.yaml`, is known by that path. The MCP server can then save a card under it,
and that one card stops cards for other noggins from being cleared. The file provider
will turn the path into a URI when it opens the noggin. `describe()` still shows what
you typed.

**Messages come from the provider.** When a save fails, only the provider knows why.
It uses the general error codes there are today (`io`, `lock-timeout`) and writes the
message. The panel shows that message as it is, and nothing above the provider tries to
work out more from it. Today the panel replaces some messages with its own, which
assume a file.

**SQLite stays out of the engine.** Only the file provider and the database code load
it, and both are separate imports that only Node programs use, as the file provider is
today. The engine and the other providers still run in a browser.

## Is a database too heavy?

It would have been a few years ago. SQLite is a library that reads and writes one
file. There's no server, and it's now built into Node, so there's nothing to
install.

Measured on this Windows machine, with 50 cards:

| | JSON file, as today | SQLite |
|---|---|---|
| Change one card | 17 ms | **4 ms** |
| Load the code and read every card in a new process | 8 ms | **5 ms** |
| Size on disk | 48 KB | 64 KB |

It's faster because it writes only the part that changed. Today's code writes a
whole new file and swaps it in, which Windows makes slow.

The real costs are different:

- Noggin needs Node 22.16 or later. It allows Node 20 today, which is out of support.
- The desktop app needs Electron 37 or later. It's on 32.
- You can't open the state in a text editor.
- Node still labels its SQLite support "release candidate" in version 24 and
  "active development" in version 22, which also prints a warning on first use.

Noggin needs SQLite for the lock in any case, because Node has no file lock of its
own. Using it for the state as well adds nothing more to depend on.

## The database

One file, `~/.noggin/state.db`, or in `$NOGGIN_HOME` if that's set. On Mac and Linux
it's created so that only you can read it. The code is one new file,
`settings/src/state-db.ts`.

### Tables

```sql
PRAGMA user_version = 1;    -- the version of this layout

-- One row per card.
CREATE TABLE cards (
  id   TEXT PRIMARY KEY,
  card TEXT NOT NULL        -- the card as JSON (NogginNotification)
) STRICT;

-- One row per chat: what it has open, and which VS Code chat it is.
CREATE TABLE chats (
  conversation TEXT PRIMARY KEY,  -- harnessConversationId
  noggin_uri   TEXT,        -- the URI of the noggin it has open. '': the user closed it.
                            -- NULL: it has never had one open.
  opened_at    INTEGER,     -- when noggin_uri last changed, in milliseconds
  host_chat    TEXT,        -- hostChatId      NULL until noggin finds out
  host_session TEXT,        -- hostSessionId   NULL until noggin finds out
  is_main      INTEGER      -- 1: the session's main chat, 0: nested.
                            -- NULL until noggin finds out
) STRICT;

-- One row per chat waiting to be archived.
CREATE TABLE archive_requests (
  id      TEXT PRIMARY KEY,
  request TEXT NOT NULL     -- the request as JSON (ArchiveRequest)
) STRICT;

-- One row, 'cards': goes up by one with every change to a card, so noggin can tell
-- which version of a card is newer. Cards already work this way ("seq").
CREATE TABLE counters (
  name  TEXT PRIMARY KEY,
  value INTEGER NOT NULL
) STRICT;
```

**Noggins appear only as URIs.** A card says which item it's about with the noggin's URI
and the item's key. A card or chat with anything else in place of the URI is refused. Nothing here holds a path, or anything from inside a noggin, so an
`https://` noggin works the same as a `file://` one.

**Why cards are JSON and not columns:** every change to the cards already loads all
of them, because the rules compare cards with each other. There are at most 200, a
limit noggin has today. Nothing would search by column.

### Making a change

Every change, to any table, goes through one function:

1. `BEGIN EXCLUSIVE`. If another process is in the middle of a change, try again
   every 5 to 15 ms, for up to 30 seconds, without blocking the rest of noggin.
   Who goes next follows the two rules for sharing in step 2 of saving a file.
2. Check that `state.db` is still the file that was opened, and that its layout
   version is still 1. If the file was deleted or replaced, open the new one and
   start again.
3. Read the rows and run the change. Compare each row before and after the change,
   and write only the ones that differ.
4. `COMMIT`. If anything fails, including the `COMMIT`, undo the change
   (`ROLLBACK`, if SQLite hasn't already) and report the original error.
5. Update what this process last read, and tell its own panel.

Once it has the database, steps 2 to 4 run in one go, with no waiting in between, not
even for noggin's own reads, which use the same connection. So the database is busy
for a few milliseconds. If noggin is killed at any point, SQLite undoes the whole change
the next time the file is used.

SQLite's default settings are the right ones: "saved" waits for the disk, and a busy
database reports so at once, so noggin does its own waiting and never freezes.

### What each kind of change does

| What happens | In one all-or-nothing change |
|---|---|
| An agent posts a card | Insert it or replace the chat's earlier one for that item, mark the chat's "running" card as having posted, raise the counter |
| An agent's work ends | Delete its "running" cards. For any that never posted, insert a card saying the work ended. Raise the counter. |
| You answer a card | Insert a "starting" card, raise the counter. The answered card goes once the chat has the answer. |
| A chat opens a noggin | Insert or update that chat's `noggin_uri` |
| You close the noggin in a chat | Set `noggin_uri` to `''`, so noggin knows not to open one for you |
| A chat opens the panel with no row, or with `noggin_uri` NULL | Copy `noggin_uri` from the main chat of the same VS Code session, if that has one open. If there are two, use the latest `opened_at`. Otherwise use the workspace's noggin. |
| Noggin finds out which VS Code chat this is | Fill in `host_chat`, `host_session`, and `is_main`. They're never written as a guess. |
| A noggin takes on an archive request | Read the request, check nobody has it, and write the claim |

The rules for cards and archive requests (`settings/src/notifications.ts`,
`settings/src/requests.ts`, `copilot/chat-archiver.mjs`) don't change. They already
take the current state and return the new one, so only the storage underneath is
replaced.

Today the main chat keeps a second copy of its panel state for nested chats to
start from. Saving that copy is what crashed on 25 December. Here there's no copy:
a nested chat reads the main chat's row.

Today's file also holds the last active workspace, only to know when to refresh the
panel's list of noggins. That isn't kept. The panel refreshes the list each time you
come back to it.

### Reading, and noticing changes from other chats

- **Reading** goes to the database each time. If it's busy, noggin uses what it last
  read. When a process starts it has nothing yet, so its first read waits its turn,
  as a change does.
- **Four times a second,** every process that's listening for changes asks SQLite
  whether another process has made any (`PRAGMA data_version`, about 0.1 ms). That
  includes a chat waiting for your answer, and every chat that can take an archive
  request, even with no panel open. Only if something changed does it read the rows
  again. It notes the version *before* reading the rows, and keeps it only if the read
  worked, so no change is missed. A new card shows up in other windows within about a
  quarter of a second.
- The same check looks at whether `state.db` has been deleted or replaced, and opens
  the new one.

### When the database can't be used

| Situation | What noggin does |
|---|---|
| Doesn't exist | Creates it. If several processes start at once, one creates the tables and the rest wait. |
| Damaged, or not this layout (`user_version` isn't 1) | Leaves it alone, with a message to close noggin everywhere and delete that file |
| Can't be opened or written (permissions, full disk) | The change fails, with the reason |
| Busy for 30 seconds | The change fails, with a message |

None of these crash noggin, and your noggins and settings keep working, because they
aren't in it. The panel still opens and switches noggins. If it can't read its row
within 2 seconds, it opens the workspace's noggin, doesn't save that as your choice,
and asks again the next time.

## Saving a file

This is how the file provider does `transact` and `createFileNoggin`. Nothing above it
sees the lock, the folder, or the steps.

The code is one new file, `engine/providers/safe-file.mjs`. It knows how to save a file
safely, and nothing about noggins. `settings.json` isn't a noggin, but it's saved with
the same code. That replaces the two separate copies of the lock in
`engine/providers/file.mjs` and `settings/src/file-lock.ts`.

### The lock folder

The first save creates a folder beside the file, and it stays there:

```text
.noggin.yaml
.noggin.yaml.saving/
  lock.db       the operating system's lock is on this file
  holder        which process has the lock, for error messages only
  last-save     the time, size, and id of the file noggin last saved
  next-<random> the new version, while it's being written
  .gitignore    contains "*", so git ignores the whole folder
```

- **Taking the lock** means opening `lock.db` with SQLite, running `BEGIN IMMEDIATE`,
  and starting a write (`PRAGMA user_version = 1`) that's never finished. Only one
  process at a time can. The write matters: without it, SQLite lets everyone in if
  the file happens to be read-only.
- **Releasing it** is `ROLLBACK`, however the save ends. If the process ends first,
  the operating system releases it.
- **Nothing else may open `lock.db` or `state.db`.** On Mac and Linux, opening and
  closing a locked file in the same process silently drops the lock.
- **Each file has its own lock,** so trouble with one noggin doesn't affect another.
- **It's safe to delete.** The next save creates whatever is missing.

### The steps

The whole save has 30 seconds from when the change was asked for, including any wait
behind this process's other saves. After that it's "NOT saved".

1. **Find the real file.** Follow links and use the name as it is on disk, so two
   ways of writing the path use the same lock. Note whether the lock folder exists.
2. **Take the lock,** trying every 5 to 15 ms, each time on whichever `lock.db` is there
   now. Then write `holder`. Two rules share the lock out fairly:
   - Within a process, everything that saves the file stands in one line for it. When
     that line has been saving for 100 ms without a break, it waits 5 to 15 ms itself
     before going on. Otherwise it would get in before other processes every time.
   - A process that has waited more than 200 ms then tries 8 times less often, for as
     long as that wait was. Otherwise who's next is pure luck, and with many
     processes on a slow disk someone can be unlucky for 30 seconds. It stops
     holding back once the lock was free at its first try 5 times in a row, as
     then nobody else is saving.
3. **Read the file,** following the rules below. If it's read-only, stop.
4. **Run the plan** on what was just read, not on a copy from earlier. Build the reply
   now too, so nothing is left to fail after the save. If nothing changed, stop.
5. **Write the new version** to `next-<random>`, with the same permissions as the
   file. Flush it to disk. Delete any others, left by killed processes.
6. **Read the file again,** by the same rules. If it isn't what step 3 read, someone
   edited it: go back to step 3, and run the plan again on the new contents. Then check
   that `lock.db` is still the file that was locked.
7. **Swap the new version in** with a rename, which replaces the file in one step. If
   that fails, usually because another program has the file open, go back to step 6.
   If step 6 then finds noggin's new version already there, the rename did work.
8. **Write `last-save`, release the lock, and report "saved".** `last-save` describes
   the new version as it was before the rename.

If someone deletes the lock folder at any point, the save goes back to step 2.

Once the rename has worked, the change is saved. If `last-save` can't be written,
noggin still reports "saved", because that file is only a shortcut for the next read.
A kill before the rename leaves the old file as it was. A kill after it leaves the new
file, complete.

**Example.** Two chats each add an item at the same moment. Chat A gets the lock,
reads 10 items, and saves 11. Chat B has been waiting. It gets the lock, reads A's
11 items, adds its own, and saves 12.

### Is it safe to read yet?

The first row that fits applies.

| What noggin finds | What it does |
|---|---|
| Empty | Waits up to 3 seconds. Then: "NOT saved. The file is empty. Delete it to start a new noggin." |
| Missing, and this noggin was open with something in it | Waits up to 3 seconds. Then: "NOT saved. The file is gone. Open it again to start a new noggin." |
| Missing, and the lock folder was there in step 1 | Waits up to 3 seconds, then starts a new noggin |
| Missing, and there was no lock folder | Starts a new noggin |
| It matches `last-save` | Reads it: noggin wrote it, so it's complete |
| Modified in the last 100 ms, or dated in the future | Someone may be partway through writing. Waits until it has stayed the same for 100 ms, then reads it. |
| Anything else | Reads it |

After reading, noggin checks that the file wasn't modified meanwhile, and starts again
if it was. If what it read can't be understood, or is from a newer noggin, it says "NOT
saved", with the reason, and doesn't touch the file.

For `settings.json`, a file that's still missing after 3 seconds always means a new
one, so deleting it resets your settings.

When noggin is only reading, the same rules apply, but it shows what it last read
along with the message. If it hasn't read anything yet, it shows just the message.

### When a save can't finish

| Situation | What you see |
|---|---|
| Another process is saving | Nothing: it waits its turn |
| That process is stuck | After 30 seconds: "NOT saved. Process 1234 (VS Code) has had the file locked since 10:42." |
| The file or folder can't be written to | "NOT saved", with the reason, right away |
| Another program keeps the file open (Windows) | After 30 seconds: "NOT saved", with the reason |
| Noggin is killed, or the computer loses power | The old version or the new one, never a mixture |

**Why 30 seconds:** programs that call noggin's tools commonly give up after 60. If
noggin waited that long too, an agent would see "timed out" instead of "NOT saved",
and might try again when the first save went through.

## What this doesn't solve

- **A hand edit in the last few milliseconds.** If your editor saves between steps 6
  and 7, noggin overwrites that edit. The gap is about 3 ms, and only while noggin is
  saving. No lock can close it, because editors don't use noggin's lock.
- **An editor that stops halfway through writing** for more than 100 ms. Noggin could
  read half a file as if it were all of it.
- **A process that's stuck but alive.** It blocks saves to that one file until you
  close it. If it's stuck in the database, it blocks cards in every chat. Taking the
  lock from it is what loses work today.
- **Sharing across systems.** Windows and WSL, a container and its host, two
  computers, or a home folder on a network drive can't be relied on to see each
  other's locks.
- **The day you update.** Restart every chat and app that uses noggin, including a
  separately installed CLI or MCP server. Until you do, old and new ones don't wait for
  each other. If both save the same file at the same moment, one change can be lost, but
  the file is never left half written. They don't see each other's cards either.

## What I left out, and why

| Left out | Why |
|---|---|
| History of earlier versions | It isn't needed to save reliably. Git already keeps versions of a committed noggin. |
| Carrying over old cards and panel state, or working alongside older noggins | There's nothing worth keeping, and restarting everything once is simpler |
| Keeping `file://` noggins in the database too | You couldn't read, compare, or merge a noggin in git |
| One file per item | Moving or closing several items changes several files, so a crash could leave half of it done |
| One file per card | The same: when work ends, one card goes and another appears |
| One JSON file for the state, saved the careful way above | It would work, and it's the fallback if you don't want a database. It's slower, and each change rewrites everything. |
| A background service that does all the saving | It has to be started, updated, and recovered when it crashes |
| SQLite's faster "WAL" mode | It adds two more files, and versions before 3.51.3 have a rare bug that can damage the database. Some versions of Node 22 include those. |
| Repairing a damaged database | It holds nothing you can't do without |

## How we'll know it works

These run on Windows, Mac, and Linux, and each has to pass before it ships.

| Test | Passes when |
|---|---|
| 16 processes make 50 changes each to one noggin, while others are killed at random | Every change reported as saved is there |
| The same, with cards | The same, and no change is half made |
| Writing `last-save` fails after the rename | The change is reported as saved |
| A chat with no panel open is waiting for an answer, and you answer in another window | It gets the answer |
| A process is killed at each of the 8 steps | The file is complete, and the next save works within 5 seconds without cleaning anything up |
| A process is frozen for 2 minutes while holding the lock, then continues | The others say "NOT saved", and no noggin's save is overwritten |
| The file is emptied, removed, or rewritten between steps 1 and 6, by an editor or git | Nothing is lost |
| A hand edit lands between steps 3 and 6, or while another program has the file open | Both the edit and noggin's change are there |
| The lock folder or the database is deleted while in use | Every later change is kept, without cleaning anything up |
| The database is missing, damaged, read-only, or busy | The panel opens, and items can be changed |
| An `https://` noggin is opened in the panel, and a `memory://` one in the desktop app, and both get cards | Both work, and no noggin file or lock folder is created |
| A noggin opened from a path, a relative path, and a URI gets a card each time | All three cards are under the same URI |
| The engine, the browser providers, and the shared settings and panel code are built for a browser | They load, with no file or SQLite code in them |
| Every operation's plan is run twice | Only the last run is saved and reported |
| Building the reply fails, on every provider | The change is reported as failed, and nothing was saved |
| Each protection is removed, one at a time | At least one test fails |

## What's been checked so far

- **The design as written here.** Two reviewers were asked to break it, one for files
  and one for the database. A third then checked the corrected version. The approach
  held each time. They found about 30 mistakes and gaps in the details, and those are
  corrected above. The last corrections haven't been reviewed again.
- **The riskiest part, the lock.** 12 processes saved for 20 seconds while 44 were
  killed at random. All 1,261 saves were there, and no two processes ever had the lock
  at once.
- **The database, in small experiments.** 16 processes making 50 changes each gave
  exactly 800. A process killed during a change left nothing half done.
- **Noggins aren't assumed to be files.** I read the engine, all four providers, every
  operation, and the code in each app that opens or saves a noggin. Then a reviewer
  looked for anything I'd missed. The approach held, but the write-up assumed files in
  several places, and one promise in `transact` couldn't be kept by a provider that
  saves to a server. Those are corrected above. The corrections haven't been reviewed
  again.
- **Not checked:** anything on Mac or Linux, or the whole design working together. The
  tests above are for that.

## Build order

1. Two small fixes to today's code: the file provider never saves over a file that has
   suddenly become empty or missing, and noggin never crashes when a background save
   fails.
2. Electron 37 or later in the desktop app. It has to come before the rest, because the
   file provider will need SQLite.
3. The new way of saving files, with its tests.
4. The database, with its tests.
