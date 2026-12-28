# Noggin's architectural boundaries

> **In force since 2026-12-28.** This is a baseline: it describes what the code
> does today, including where the code falls short. David will revise it from
> here.

This is the standing record of noggin's major parts, what each one is
responsible for, and what must not leak from one into another.

## Using and changing this document

- Check a design or change against it before building.
- **Only David can agree to add, change, remove, or make an exception to a
  boundary.** If work seems to need that, stop, say which boundary and why, and
  wait for his answer. Don't cross it and tidy up later.
- When he agrees, update this document in the same change as the code.
- Anyone may correct a link or a renamed file, or remove a known exception once
  it's fixed.

## The parts

This is a map of the names used below. It sets no rules; those are all in
[Boundaries](#boundaries).

| Part | What it does |
|---|---|
| **Engine** ([`engine/`](../engine/)) | Defines what a noggin is, and what every operation on it means |
| **Providers** ([`engine/providers/`](../engine/providers/)) | Load and save one kind of noggin each (file, web address, browser storage, memory), and notice outside changes |
| **Settings and computer state** ([`settings/`](../settings/)) | Keeps the user's settings, and what this computer remembers, such as cards and which noggin each chat has open |
| **Connection** ([`rpc/`](../rpc/)) | Lets a screen use a noggin that's open in another process |
| **Shared screens** ([`ui/`](../ui/)) | Show noggins and respond to the user |
| **Apps** ([`copilot/`](../copilot/) for VS Code and Copilot, [`desktop/`](../desktop/)) | Provide everything specific to one app: windows, dialogs, chats |
| **Command line and agent tools** ([`cli/`](../cli/), [`mcp/`](../mcp/)) | Turn a command or tool call into an engine operation, and word the result. Includes the tools agents get ([`tools.mjs`](../mcp/tools.mjs)) and the guide that tells agents how to use them ([`SKILL.md`](../engine/SKILL.md), which is in the engine's folder but isn't part of the engine) |

[`plugin/`](../plugin/) packages these parts for installing. Its `skills/noggin/`
and `extensions/noggin/` folders are generated from the others.

## Boundaries

These are the only rules. If it isn't here, it isn't a boundary.

**Drawn in** names the files, and the interfaces in them, where a boundary is
defined. Before changing one, reread its boundary, because the change could move
it. The boundary still applies everywhere else; these are the places to look
first.

List only what defines the boundary, not the code behind it, and at most eight
per boundary.

### 1. Only the engine reads or changes a noggin

Everything else asks the engine. Settings and computer state never open a
noggin: they know each one only by its address, and are told anything else they
need.

- **Drawn in:** `Noggin` and `openNoggin` in
  [`noggin-api.d.mts`](../engine/noggin-api.d.mts)
- **Why:** the engine is what keeps the history, authorship, and simultaneous
  edits right.
- **Crossing it looks like:** code outside the engine and its providers reading,
  parsing, or writing a noggin's contents.

### 2. What an operation means is decided once, in the engine

Providers load and save. The command line, agent tools, apps, and screens
translate.

- **Drawn in:** `Verbs` in [`noggin-api.d.mts`](../engine/noggin-api.d.mts);
  `verbs` in [`noggin-api.mjs`](../engine/noggin-api.mjs)
- **Why:** closing an item must do the same thing wherever it's done from.
- **Crossing it looks like:** a rule about items added to an app, a screen, or a
  provider, or the same rule written in two places.

### 3. Only the file provider opens, reads, or saves a noggin as a file

To everything else, including the rest of the engine, a noggin is an address
plus operations.

- **Drawn in:** `NogginProvider` and `NogginStore` in
  [`noggin-api.d.mts`](../engine/noggin-api.d.mts);
  [`file.mjs`](../engine/providers/file.mjs)
- **Why:** noggins at web addresses, and kinds we haven't built yet, have to
  work everywhere a file does.
- **Crossing it looks like:** opening the file behind a noggin's address, or
  offering to show its source without the provider having said where that is.
- **Fine for apps and command-line tools:** accepting a file path from the user,
  showing file dialogs, making a readable name from a file's address, and
  looking for `.noggin.yaml` to find a workspace's own noggin.

### 4. Shared screens know nothing about the app using them

A shared screen or component is handed everything it needs: the noggin, the
actions it can use, and any wording or choices specific to the app. When it
needs something done, it asks the app. If it isn't handed an action, it leaves
that action out or shows it as unavailable, without assuming why.

- **Drawn in:**
  - what the screens offer an app: [`index.ts`](../ui/src/index.ts)
  - what they can ask to be done: `NogginActions` in
    [`actions.ts`](../ui/src/actions.ts)
  - what an app supplies about chats:
    [`collaboratorPresence.tsx`](../ui/src/collaboratorPresence.tsx)
  - about cards:
    [`NogginNotificationsProvider.tsx`](../ui/src/NogginNotificationsProvider.tsx)
  - about skills:
    [`NogginSkillsProvider.tsx`](../ui/src/NogginSkillsProvider.tsx)
- **Why:** the same screens run in VS Code, the desktop app, and the docs site.
  A new app should be able to use them without changing them.
- **Crossing it looks like:** a shared screen that
  - checks or guesses which app it's in
  - names an app, or tells the user to do something in one
  - calls VS Code or Electron directly
  - works around one app's bug
  - behaves differently because a noggin is open in another process
- **Fine:** labeling each kind of noggin (file, web address, and so on).
- **Fine:** showing what's in the noggin, including which agent a collaborator
  is, with that agent's name and icon. That's about who did the work, not about
  the app showing it.

### 5. In VS Code and the desktop app, screens have no direct access to the computer

The engine runs in the app's trusted process. The screen reaches noggins through
the connection, and asks the app for anything else.

- **Drawn in:** what a screen can ask for, in
  [`protocol.ts`](../rpc/src/protocol.ts) and
  [`host-services.ts`](../rpc/src/host-services.ts); the VS Code panel's
  [`canvas-server.mjs`](../copilot/canvas-server.mjs); the desktop app's
  [`preload/index.ts`](../desktop/src/preload/index.ts), and its window settings
  in [`main/index.ts`](../desktop/src/main/index.ts)
- **Why:** screens show text and links from anywhere, so they shouldn't be able
  to reach the user's files.
- **Crossing it looks like:** a screen opening a noggin or a file itself.

### 6. Settings never go in a noggin

A setting applies to everything or to one noggin, never both. Either way it's
kept on the computer.

- **Drawn in:** `SETTINGS` in
  [`definitions.ts`](../settings/src/definitions.ts);
  [`noggin.schema.json`](../engine/noggin.schema.json)
- **Why:** a noggin can be shared, and one person's preferences aren't part of
  the work.
- **Crossing it looks like:** a preference saved in the noggin.
- **Not settings:** a noggin's instructions and skills, and each collaborator's
  name, color, and icon. They're part of the noggin and travel with it.

### 7. Shared data is saved in only two ways

Noggin files and settings go through one file saver. Everything else that chats
and apps share on this computer goes in one database.

- **Drawn in:** the file saver,
  [`safe-file.mjs`](../engine/providers/safe-file.mjs); the database,
  [`state-db.ts`](../settings/src/state-db.ts);
  [`sqlite.mjs`](../engine/providers/sqlite.mjs), the only way either one opens
  a database
- **Why:** several chats and apps save at once, and any of them can be killed
  partway. Each safeguard is there because leaving it out loses someone's work.
- **Crossing it looks like:** a new shared file, or opening the database any
  other way.
- **More:** [How saving works](../CONTRIBUTING.md#how-saving-works)

### 8. Chats belong to the app they run in

What the app says about a chat is the truth. Anything noggin saves about one is a
copy. That means:

1. A chat becomes a collaborator by working in the noggin, not by existing.
2. A collaborator is archived exactly when its chat is.
3. Only a user's click may archive a chat, never an agent.
4. Never ask VS Code to read another chat just to find something out. That wakes
   it.

- **Drawn in:** [`collaborator-sync.mjs`](../copilot/collaborator-sync.mjs);
  [`chat-archiver.mjs`](../copilot/chat-archiver.mjs);
  [`own-chat.mjs`](../copilot/own-chat.mjs)
- **Why:** otherwise noggin and the app disagree, and noggin disturbs chats that
  have nothing to do with it.
- **Crossing it looks like:** guessing a chat's state, or adding one to a noggin
  because it's in the app's list.

### 9. What a noggin keeps, and what the computer keeps

| Kept in the noggin | Kept on the computer |
|---|---|
| Its title, instructions, and skills | Settings |
| Items, with their notes and history, and deleted items | Cards |
| Each collaborator's name, color, icon, and whether it's archived | Which noggin each chat has open |
| When each collaborator was first and last seen, its folder and branch, and the item it last looked at | Which VS Code chat is which, and chats waiting to be archived |

Whether a chat is busy right now is shown but not saved.

- **Drawn in:** what a noggin keeps, in
  [`noggin.schema.json`](../engine/noggin.schema.json); the tables in
  [`state-db.ts`](../settings/src/state-db.ts); `SETTINGS` in
  [`definitions.ts`](../settings/src/definitions.ts)
- **Why:** a noggin has to make sense on another computer, and what's on this
  computer has to work for every kind of noggin.
- **Crossing it looks like:** saving something new about a chat, or moving
  something from one column to the other, without David agreeing.

### 10. Sign-in stays in the apps

The engine doesn't know about it, and providers never sign anyone in. Sign-in
secrets never go in a noggin, to a screen, or in a log.

- **Drawn in:** nothing yet
- **Why:** each app has its own safe way to sign in and keep secrets.
- **Crossing it looks like:** a sign-in step in the engine or a provider, or a
  secret passed to a screen.
- **Today:** nothing signs in yet. Noggins at web addresses are read without it.

### 11. The engine, settings, and the connection know nothing about the apps using them

The engine doesn't know which app is running it or how a noggin is shown. The
connection doesn't know what the apps at each end do. Settings and computer
state don't know which apps read or save them.

There's one list of settings for every app, including settings that only some
apps use. Each app says which of those it uses, so its settings screen shows only
the ones that work there, and supplies any wording that's about itself.

- **Drawn in:** [`noggin-api.d.mts`](../engine/noggin-api.d.mts);
  [`definitions.ts`](../settings/src/definitions.ts);
  [`protocol.ts`](../rpc/src/protocol.ts);
  [`transport.ts`](../rpc/src/transport.ts)
- **Why:** every app, the command line, and the agent tools share these parts,
  and a new app should be able to use them without changing them.
- **Crossing it looks like:** the engine offering something only some apps can
  do, the connection treating one app differently, or a setting that names an
  app.
- **Fine:** the connection's adapters for Electron and for web pages. They carry
  messages, and know nothing else about the app.

## Known exceptions

Where today's code doesn't keep to the boundaries. Don't copy these.

| Where | What it does | Boundary |
|---|---|---|
| [`RefusedReplyNotice.tsx`](../ui/src/internal/RefusedReplyNotice.tsx), used by [`NotificationCard.tsx`](../ui/src/internal/NotificationCard.tsx), and a field in [`notifications.ts`](../settings/src/notifications.ts) | Works around a [VS Code bug](https://github.com/microsoft/vscode/issues/351856) and names it. Temporary, until it's fixed | 4, 11 |
