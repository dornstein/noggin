# Noggin's architectural boundaries

> **In force since 2026-12-28.** This is a baseline: it describes what the code
> does today, including where the code falls short. David will revise it from
> here.

This is the standing record of noggin's parts, what each one is responsible for,
which others it may use, and what must not leak from one into another.

## Using and changing this document

- Check a design or change against it before building.
- **Only David can agree to add, change, remove, or make an exception to a part,
  a line of the map, or a boundary.** If work seems to need that, stop, say which
  one and why, and wait for his answer. Don't cross it and tidy up later.
- When he agrees, update this document in the same change as the code.
- Anyone may correct a link or a renamed file, or remove a known exception once
  it's fixed.

## The parts

Noggin is made of sixteen **parts**. That's the only word for them, and each
one's name is written `$name`, in code style. Use these names wherever a part is
meant: here, and in designs, plans, and code comments. Without the `$`, a word
has its everyday meaning: `$settings` is a part, and settings are the choices it
keeps.

There are two **apps**: the plugin, for VS Code and Copilot, and the desktop app.
Each has its own UI and its own backend. A name that starts with `$plugin-` or
`$desktop-` belongs to that app only, and so do the two bridges, which only the
plugin has. A name that starts with `$shared-` is code that both apps use, each
running its own copy.

| Part | Where | What it does |
|---|---|---|
| `$engine` | [`engine/`](../engine/), except its `providers/` folder | Defines what a noggin is, and what every operation on it means |
| `$noggin-storage` | [`engine/providers/`](../engine/providers/), except the two files in `$safe-file-access` | Loads and saves each kind of noggin (file, web address, page storage, memory), and notices outside changes. The code for one kind is a provider |
| `$safe-file-access` | [`safe-file.mjs`](../engine/providers/safe-file.mjs), [`sqlite.mjs`](../engine/providers/sqlite.mjs) | Saves files and opens databases, safely, when several chats and apps do it at once |
| `$settings` | [`settings/`](../settings/), except the five files in `$chat-state` | Keeps what the user chose, for everything or for one noggin |
| `$identity` | [`identity/`](../identity/) | Finds the IDs a person can work under on this computer, and picks the one to start with |
| `$chat-state` | [`collaborators.ts`](../settings/src/collaborators.ts), [`notifications.ts`](../settings/src/notifications.ts), [`questions.ts`](../settings/src/questions.ts), [`requests.ts`](../settings/src/requests.ts), [`state-db.ts`](../settings/src/state-db.ts) | Keeps what noggin has to remember about chats: cards, which noggin each chat has open, what each chat is doing, and chats waiting to be archived |
| `$shared-rpc` | [`rpc/`](../rpc/) | Carries requests and updates between an app's UI and that same app's backend. It never joins the two apps |
| `$shared-ui` | [`ui/`](../ui/) | Shows noggins and responds to the user, in any app |
| `$plugin-ui` | [`copilot/canvas/`](../copilot/canvas/) | The plugin's panel in VS Code. Puts `$shared-ui` in it, and adds what only the plugin shows |
| `$plugin-backend` | The rest of [`copilot/`](../copilot/) | The trusted code behind that panel. Does everything specific to the plugin that needs the computer, and decides what to ask of VS Code and Copilot |
| `$copilot-bridge` | [`copilot/copilot-bridge/`](../copilot/copilot-bridge/) | Makes every call to Copilot, and passes on every event from it: messages, questions, the panel, picking an icon. Knows how to cancel each kind |
| `$vscode-bridge` | [`copilot/vscode-bridge/`](../copilot/vscode-bridge/) | Makes every call to VS Code: listing, starting, renaming, archiving, and messaging chats, and opening a chat or a file. Knows how to cancel each kind |
| `$desktop-ui` | [`desktop/src/renderer/`](../desktop/src/renderer/) | The desktop app's window. Puts `$shared-ui` in it, and adds what only the desktop app shows |
| `$desktop-backend` | The rest of [`desktop/`](../desktop/) | The trusted code behind that window. Does everything specific to the desktop app that needs the computer, such as file dialogs |
| `$cli` | [`cli/`](../cli/) | Turns a command into an `$engine` operation, and words the result |
| `$agent-tools` | [`mcp/`](../mcp/), and [`SKILL.md`](../engine/SKILL.md) in the `engine/` folder | Turns an agent's tool call into an `$engine` operation, and words the result. Includes the guide that tells agents how to use the tools |

These aren't parts, so the map below leaves them out:

- [`plugin/`](../plugin/) packages the parts for installing. Its `skills/noggin/`
  and `extensions/noggin/` folders are generated from them.
- [`settings/src/index.ts`](../settings/src/index.ts) is the way in to both
  `$settings` and `$chat-state`, which share a folder.
- The docs site ([`docs/site/`](../docs/site/)) has a playground that uses
  `$shared-ui`.
- Tests may use whatever they need.

## The map: which parts may use which

```
$engine            ->  nothing
$safe-file-access  ->  @files
$noggin-storage    ->  $engine, $safe-file-access, @files, @web, @page-storage
$settings          ->  $safe-file-access, @files, @page-storage
$identity          ->  @accounts, @files
$chat-state        ->  $settings, $safe-file-access, @files

$shared-rpc        ->  $engine, $noggin-storage, $settings
$shared-ui         ->  $engine, $settings, $chat-state

$plugin-ui         ->  $shared-ui, $shared-rpc, $engine
$plugin-backend    ->  $plugin-ui, $shared-rpc, $engine, $noggin-storage, $settings,
                       $identity, $chat-state, $agent-tools, $copilot-bridge,
                       $vscode-bridge, @files, @web
$copilot-bridge    ->  @copilot
$vscode-bridge     ->  $copilot-bridge, @vscode, @files

$desktop-ui        ->  $shared-ui, $shared-rpc, $engine, @page-storage
$desktop-backend   ->  $desktop-ui, $shared-rpc, $engine, $noggin-storage, $settings,
                       $identity, @files, @electron

$cli               ->  $engine, $noggin-storage, $settings, $identity, @files
$agent-tools       ->  $engine, $noggin-storage, $settings, $chat-state, @files
```

- **`$a -> $b`** means `$a` may use `$b`: refer to its code, including its type
  definitions, or send it requests.
- **`@name`** is something outside noggin. `@page-storage` is what a web page gets
  to save things in, whether it's in a browser or in the desktop app's window.
  `@accounts` is the git, GitHub, and Entra accounts already set up on the computer.
- **Anything not on a part's line is off limits.** To reach it, a part has to go
  through one that is on its line.
- **Being handed something isn't using it.** An app hands `$shared-ui` an open
  noggin, and `$shared-ui` doesn't know where it came from.
- **The map says who a part may use, not what for.** That's in the boundaries.
  For example, `$shared-ui` may use `$engine`, but not to open a noggin. And each
  app's backend may use its UI only for the list of what that UI can ask for: the
  UI owns the list, and the backend answers it.

[`check-boundaries.mjs`](../scripts/check-boundaries.mjs) checks every import
against this map.

## Boundaries

The map and these are the only rules. If it isn't in one of them, it isn't a
boundary.

**Drawn in** names the files, and the interfaces in them, where a boundary is
defined. Before changing one, reread its boundary, because the change could move
it. The boundary still applies everywhere else; these are the places to look
first.

List only what defines the boundary, not the code behind it, and at most eight
per boundary.

### 1. Only `$engine` reads or changes a noggin

Every other part asks `$engine`. `$settings` and `$chat-state` never open a
noggin: they know each one only by its address, and are told anything else they
need.

- **Drawn in:** `Noggin` and `openNoggin` in
  [`noggin-api.d.mts`](../engine/noggin-api.d.mts)
- **Why:** `$engine` is what keeps the history, authorship, and simultaneous
  edits right.
- **Crossing it looks like:** any part except `$engine` and `$noggin-storage`
  reading, parsing, or writing a noggin's contents.

### 2. What an operation means is decided once, in `$engine`

`$noggin-storage` loads and saves. `$cli`, `$agent-tools`, `$shared-ui`, and the
apps translate.

- **Drawn in:** `Verbs` in [`noggin-api.d.mts`](../engine/noggin-api.d.mts);
  `verbs` in [`noggin-api.mjs`](../engine/noggin-api.mjs)
- **Why:** closing an item must do the same thing wherever it's done from.
- **Crossing it looks like:** a rule about items added to an app, `$shared-ui`, or
  `$noggin-storage`, or the same rule written in two places.

### 3. Only `$noggin-storage` opens, reads, or saves a noggin as a file

Within it, only the file provider does. To everything else, including `$engine`,
a noggin is an address plus operations.

- **Drawn in:** `NogginProvider` and `NogginStore` in
  [`noggin-api.d.mts`](../engine/noggin-api.d.mts);
  [`file.mjs`](../engine/providers/file.mjs)
- **Why:** noggins at web addresses, and kinds we haven't built yet, have to
  work everywhere a file does.
- **Crossing it looks like:** opening the file behind a noggin's address, or
  offering to show its source without the provider having said where that is.
- **Fine for the apps, `$cli`, and `$agent-tools`:** accepting a file path from
  the user, showing file dialogs, making a readable name from a file's address,
  and looking for `.noggin.yaml` to find a workspace's own noggin.

### 4. `$shared-ui` knows nothing about the app using it

It's handed everything it needs: the noggin, the actions it can use, and any
wording or choices specific to the app. When it needs something done, it asks the
app. If it isn't handed an action, it leaves that action out or shows it as
unavailable, without assuming why.

- **Drawn in:**
  - what `$shared-ui` offers an app: [`index.ts`](../ui/src/index.ts)
  - what it can ask to be done: `NogginActions` in
    [`actions.ts`](../ui/src/actions.ts)
  - what an app supplies about chats:
    [`collaboratorPresence.tsx`](../ui/src/collaboratorPresence.tsx)
  - about cards:
    [`NogginNotificationsProvider.tsx`](../ui/src/NogginNotificationsProvider.tsx)
  - about skills:
    [`NogginSkillsProvider.tsx`](../ui/src/NogginSkillsProvider.tsx)
  - about waiting: `MayFinishProvider` in
    [`WorkIndicator.tsx`](../ui/src/WorkIndicator.tsx), and `setBackgroundWait` in
    [`work.ts`](../ui/src/work.ts)
- **Why:** `$shared-ui` runs in VS Code, the desktop app, and the docs site. A new
  app should be able to use it without changing it.
- **Crossing it looks like:** code in `$shared-ui` that
  - checks or guesses which app it's in
  - names an app, or tells the user to do something in one
  - uses `@vscode`, `@copilot`, or `@electron`
  - works around one app's bug
  - behaves differently because a noggin is open in another process
- **Fine:** labeling each kind of noggin (file, web address, and so on).
- **Fine:** showing what's in the noggin, including which agent a collaborator
  is, with that agent's name and icon. That's about who did the work, not about
  the app showing it.

### 5. In an app, `$shared-ui`, `$plugin-ui`, and `$desktop-ui` have no direct access to the computer

Each app's backend, `$plugin-backend` or `$desktop-backend`, opens its noggins.
The app's UI asks its backend for everything through `$shared-rpc`: noggins, and
anything else it needs. Updates from the backend come back the same way. Every
request can be canceled, and every failure comes back in the same form.

- **Drawn in:**
  - what any app's UI can ask for: [`protocol.ts`](../rpc/src/protocol.ts)
  - what only the panel can ask for:
    [`panel-requests.ts`](../copilot/canvas/panel-requests.ts), answered in
    [`canvas-server.mjs`](../copilot/canvas-server.mjs)
  - what only the desktop app's window can ask for:
    [`desktop-requests.ts`](../desktop/src/renderer/src/desktop-requests.ts),
    answered in [`main/index.ts`](../desktop/src/main/index.ts), which also has the
    window's own settings
  - all that's handed to that window:
    [`preload/index.ts`](../desktop/src/preload/index.ts)
- **Why:** screens show text and links from anywhere, so they shouldn't be able
  to reach the user's files. And with one way to ask, canceling and failing work
  the same for everything.
- **Crossing it looks like:**
  - `$shared-ui`, `$plugin-ui`, or `$desktop-ui` opening a file, or using
    `$engine` to open a noggin
  - a second way for an app's UI and its backend to talk
  - a backend using its UI for anything but the list of what that UI can ask for
- **Fine:** getting the path of a file dropped on the desktop app's window.
  Electron only offers that in the window's own process.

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

### 7. Shared data is saved only through `$safe-file-access`, in two ways

Noggin files and settings go through its file saver. Everything else that chats
and apps share on this computer goes in one database, which `$chat-state` looks
after and opens with `$safe-file-access`.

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
   it. The one thing noggin may wake a chat for is to rename it, when the user
   does that in noggin.

- **Drawn in:** [`collaborator-sync.mjs`](../copilot/collaborator-sync.mjs);
  [`chat-archiver.mjs`](../copilot/chat-archiver.mjs);
  [`own-chat.mjs`](../copilot/own-chat.mjs); every call about a chat, in
  [`vscode-bridge/bridge.mjs`](../copilot/vscode-bridge/bridge.mjs)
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
| Who changed what, and when | Which VS Code chat is which, and chats waiting to be archived |
| | When each collaborator last used noggin, its folder and branch, the item it's reading, and its artifacts and references |

In the second column, `$settings` keeps the settings and `$chat-state` keeps the
rest. Whether a chat is busy right now is shown but not saved.

- **Drawn in:** what a noggin keeps, in
  [`noggin.schema.json`](../engine/noggin.schema.json); the tables in
  [`state-db.ts`](../settings/src/state-db.ts); `SETTINGS` in
  [`definitions.ts`](../settings/src/definitions.ts)
- **Why:** a noggin has to make sense on another computer, and what's on this
  computer has to work for every kind of noggin.
- **Crossing it looks like:** saving something new about a chat, or moving
  something from one column to the other, without David agreeing.

### 10. Sign-in stays in the apps

`$engine` doesn't know about it, and `$noggin-storage` never signs anyone in.
Sign-in secrets never go in a noggin, in a log, or to `$shared-ui`, `$plugin-ui`,
or `$desktop-ui`.

- **Drawn in:** nothing yet
- **Why:** each app has its own safe way to sign in and keep secrets.
- **Crossing it looks like:** a sign-in step in `$engine` or `$noggin-storage`, or
  a secret passed to `$shared-ui`, `$plugin-ui`, or `$desktop-ui`.
- **Today:** nothing signs in yet. Noggins at web addresses are read without it.

### 11. `$engine`, `$settings`, `$identity`, `$chat-state`, `$shared-rpc`, `$copilot-bridge`, and `$vscode-bridge` know nothing about the apps using them

`$engine` doesn't know which app is running it or how a noggin is shown.
`$shared-rpc` doesn't know which UI is asking or which backend is answering, and
carries an app's own requests without knowing what they're for. `$settings` and
`$chat-state` don't know which apps read or save what they keep. `$identity`
doesn't know which app is asking. `$copilot-bridge` and `$vscode-bridge` know
nothing about noggins, and never hand Copilot's session to another part.

There's one list of settings for every app, including settings that only some
apps use. Each app says which of those it uses, so its settings screen shows only
the ones that work there, and supplies any wording that's about itself.

- **Drawn in:** [`noggin-api.d.mts`](../engine/noggin-api.d.mts);
  [`definitions.ts`](../settings/src/definitions.ts);
  [`index.d.mts`](../identity/index.d.mts);
  [`protocol.ts`](../rpc/src/protocol.ts);
  [`transport.ts`](../rpc/src/transport.ts);
  [`app-channel.ts`](../rpc/src/app-channel.ts), which carries an app's own requests;
  [`copilot-bridge/index.mjs`](../copilot/copilot-bridge/index.mjs);
  [`vscode-bridge/index.mjs`](../copilot/vscode-bridge/index.mjs)
- **Why:** the apps, `$cli`, and `$agent-tools` share these parts, and a new app
  should be able to use them without changing them.
- **Crossing it looks like:** `$engine` offering something only some apps can do,
  `$shared-rpc` treating one app differently, one app's request in `$shared-rpc`'s
  own list, or a setting that names an app.
- **Fine:** the adapters in `$shared-rpc` for Electron and for web pages. They're
  handed what they need, carry messages, and know nothing else about the app.

### 12. Waiting and failing are handled in one place

Anything the user starts in an app's UI that can take time or fail goes through
one piece of code in `$shared-ui`, which shows the spinner, the cancel, and the
error in one spot. Slow or failing background work shows in one other spot. A
cancel goes all the way to whatever is doing the work, and is never reported as a
failure.

- **Drawn in:** `startWork` and `setBackgroundWait` in
  [`work.ts`](../ui/src/work.ts); `WorkIndicator`, `WorkButton`, and
  `BackgroundIndicator` in [`WorkIndicator.tsx`](../ui/src/WorkIndicator.tsx)
- **Why:** waiting, canceling, and errors have to look and work the same
  everywhere, and a fix has to reach all of them.
- **Crossing it looks like:**
  - a UI drawing its own spinner, or keeping its own record of what's busy
  - an error shown anywhere but the spot that was waiting
  - not using a documented way to cancel
- **Fine:** showing that an agent is working; saying what's wrong with something
  being typed; saying a noggin can't be opened, or that the panel is out of date;
  a warning in the chat when no noggin panel is open.

### 13. Only `$identity` finds out who the person is

Everything else asks it, or uses what the person chose.

- **Drawn in:** [`index.d.mts`](../identity/index.d.mts); `identity.current` and
  `identity.find` in [`protocol.ts`](../rpc/src/protocol.ts); `identity.mine` and
  `identity.current` in [`definitions.ts`](../settings/src/definitions.ts)
- **Why:** the apps and `$cli` have to agree on who you are, or one person's work
  looks like two people's.
- **Crossing it looks like:** an app or `$cli` looking up accounts itself, or saving
  a person's change as `user`.
- **Fine:** naming someone else with `--by` or `NOGGIN_BY`.

## Known exceptions

Where today's code doesn't keep to the map or the boundaries. Don't copy these.

| Where | What it does | What it crosses |
|---|---|---|
| [`RefusedReplyNotice.tsx`](../ui/src/internal/RefusedReplyNotice.tsx), used by [`NotificationCard.tsx`](../ui/src/internal/NotificationCard.tsx), and a field in [`notifications.ts`](../settings/src/notifications.ts) | Works around a [VS Code bug](https://github.com/microsoft/vscode/issues/351856) and names it. Temporary, until it's fixed | Boundaries 4 and 11 |
| [`server-adapter.ts`](../rpc/src/server-adapter.ts) | Clears an item's old cards when the item is closed, archived, or deleted. That's a job for `$plugin-backend` | The map: `$shared-rpc` may not use `$chat-state` |
