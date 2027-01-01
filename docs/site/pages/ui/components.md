---
title: Component reference
slug: "ui/components/"
---

# Component reference

`@noggin/ui` ships a small React surface. Everything below is
exported from the package's default entry point
(`import { … } from '@noggin/ui'`) unless a section says otherwise.

**Components**

- [`NogginTree`](#noggintree) — drag-and-drop tree view.
- [`NogginDetails`](#noggindetails) / [`NogginDetailsDialog`](#noggindetails) — item details pane and modal dialog.
- [`NogginSettings`](#nogginsettings) — machine-wide settings dialog.
- [`NogginList`](#nogginlist) — multi-noggin browser (sidebar of
  recents / open / bookmarked noggins).
- [`Icon`](#icon) — thin Codicon `<i>` wrapper.

**Verb dispatch**

- [`createNogginActions(noggin, opts?)`](#createnogginactionsnoggin-opts)
  — the `NogginActions` factory every component consumes.

**Controllers, stores, helpers**

- [`createNogginListStore`](#createnogginliststoreopts) — the
  `NogginList` controller.
- [`defaultNogginListPrefs`](#defaultnogginlistprefs) — starter
  preferences for `NogginList`.
- [`applyListPrefs`](#applylistprefsentries-prefs-providers-mru) /
  [`completionStatusOf`](#completionstatusofentry) — the pure
  projection helpers `NogginList` uses internally.
- [`createNogginProviderRegistry`](#createnogginproviderregistryseed)
  / [`defaultNogginProviders`](#defaultnogginproviders) — the
  provider-type catalog `NogginList` renders badges from.
- [`createMRUManager`](#createmrumanageropts) — URI → last-used
  timestamp registry (drives the "Recent ▸" submenu and time
  chips).
- [`NogginSettingsProvider` / `useSetting`](#settings) — where
  components read and save machine-wide settings.
- [`NogginIdentityProvider`](#who-the-person-works-as) — lets people
  choose which of their IDs they work under.
- [`buildTreeMenuEntries`](#buildtreemenuentries-actions-key-onrequestrename)
  — an item's actions as menu entries, for host-drawn menus.
- [`DropdownActionsMenu`](#dropdownactionsmenu) — the same popup
  chrome the built-in menus use, wrapped around any trigger.

**Tree helpers**

- [`projectTree`](#projecttreenoggin) — flat items → nested
  `NogginNode[]`.
- [`findByPath` / `siblingsOf` / `parentOf` / `prevSibling` / `nextSibling` /
  `firstSibling` / `lastSibling`](#tree-navigation-helpers) — pure
  path walkers over a `NogginNode[]`.
- [`detailsItemAt`](#detailsitematnoggin-nodes-path) — the
  details pane's item for a tree row.

**Misc**

- [`renderMarkdown`](#rendermarkdownsource) — sanitised markdown →
  HTML string, matching the note viewer.
- [`uiErrorMessage`](#uierrormessageerr) — engine error → short
  user-facing string.
- [`gestureForKey` / `shouldInterceptFromRename`](#keyboard-helpers)
  — the tree's keymap surfaced for host reuse.
- [`cn(...parts)`](#cnparts) — internal class-name composer.

**Types**

- [Public type exports](#public-type-exports) — the interface /
  type aliases every component prop table above references.

`RemoteNoggin` (the optimistic client-side adapter) lives in
[`@noggin/rpc`](../../noggin-rpc/), not here — see
[Working with a remote noggin](#working-with-a-remote-noggin).

Both top-level components accept a `classNames` prop — a per-slot
map of extra class names that are merged onto the built-in ones.
Use it for one-off host tweaks; for global re-skinning, use
[design tokens](../theming/) instead.

## `createNogginActions(noggin, opts?)`

The verb-dispatch surface every UI component consumes. Returns a
`NogginActions` — one method per logical user intent. Components
and hosts invoke the same method regardless of how the user
expressed the intent (click, menu pick, keyboard shortcut,
drag-drop).

Methods (every one takes a `NogginItemKey` instead of a path so
intermediate re-numbering doesn't strand pending intents):

| Group | Method | Returns |
| --- | --- | --- |
| Item-local | `rename(key, title)` | `{ key, title }` |
| | `toggleDone(key, currentlyDone)` | `{ key, nowDone }` |
| | `markDone(key, { force? })` | `{ key, nowDone }` |
| | `setStatus(key, 'pending' \| 'in_progress')` | `{ key, status }` |
| | `setPaused(key, paused)` | `{ key, paused }` |
| | `delete(key, hasChildren)` | `{ deletedKey, fallbackFocusKey }` |
| | `appendNote(key, markdown)` | `{ key }` |
| Prerequisites | `addPrerequisite(key, prerequisiteKey)` | `{ key, prerequisiteKey }` |
| | `removePrerequisite(key, prerequisiteKey)` | `{ key, prerequisiteKey }` |
| Adds | `addSiblingAfter(key)` | `{ newKey }` |
| | `addSiblingBefore(key)` | `{ newKey }` |
| | `addChild(key)` | `{ newKey }` |
| | `addFirstSibling(key)` | `{ newKey }` |
| | `addLastSibling(key)` | `{ newKey }` |
| Moves | `moveUp(key)` | `{ movedKey }` |
| | `moveDown(key)` | `{ movedKey }` |
| | `moveToFirst(key)` | `{ movedKey }` |
| | `moveToLast(key)` | `{ movedKey }` |
| | `demote(key)` | `{ movedKey }` |
| | `promote(key)` | `{ movedKey }` |
| Explicit | `move(key, { kind, anchor })` | `{ movedKey }` |

Every method is `async` and resolves to its result envelope. A null
`newKey` / `movedKey` / `fallbackFocusKey` means the action was a
no-op against current state (e.g. `moveUp` on the first sibling).

`markDone` closes an item without its descendants or prerequisites;
the engine refuses while any are open unless `force` is set.
`toggleDone` is the plain flip, and refuses the same way; reopening
sets the item back to pending. `setStatus` starts an item or marks it
not started, and `setPaused` pauses or resumes it, keeping its status.

```tsx
import { createNogginActions } from '@noggin/ui';

const actions = createNogginActions(noggin);
```

A slow or failed edit shows on the item, in place of its state symbol,
in every view: see [Waiting and failing](#waiting-and-failing). So an
action's promise resolves once the edit is saved, perhaps after the
user picks **Try again**. It never rejects, and never settles if the
user cancels the edit or dismisses its error, so don't wait on one to
clear a busy flag.

Hosts that need pre-flight confirmation (e.g. "confirm before
delete") decorate the returned object:

```ts
const base = createNogginActions(noggin);
const actions: NogginActions = {
  ...base,
  delete: async (key, hasKids) => {
    if (hasKids && !(await confirm('Delete subtree?'))) {
      return { deletedKey: key, fallbackFocusKey: null };
    }
    return base.delete(key, hasKids);
  },
};
```

`noggin` is any object that satisfies the engine's `Noggin`
interface — an in-process noggin from `@noggin/engine`, or a
`RemoteNoggin` from `@noggin/rpc`. The components don't care which.
The returned actions object exposes the bound noggin as a read-only
`noggin` field, which `buildTreeMenuEntries` and the components
read for current sibling state. It also carries
`copiedReference` (`get()` / `set(key)`), the item last picked with
**Copy reference**; the tree and details menus share it, so decorators
must keep it (spreading `base` does).

## Waiting and failing

Anything the user starts that can take time or fail shows its progress
and its error in one spot: the button they clicked, the button a menu
opened from, or the item. While it waits, a ring takes the icon's
place, and clicking it offers **Cancel**. If it fails, an error icon
does, and clicking it gives the reason, **Try again**, and **Dismiss**.

The components do this for their own work. Handlers you pass that do
slow work get `{ signal }` as their last argument, return a promise,
and throw to fail:

```tsx
<NogginDetails
  item={item}
  actions={actions}
  onOpenAttachment={(attachment, { signal }) => openInMyApp(attachment.target, { signal })}
/>
```

For your own buttons, name a spot, start the work on it, and draw it
with `WorkButton`, which takes the usual button props:

```tsx
import { WorkButton, startWork } from '@noggin/ui';

<WorkButton
  spot="export"
  icon={<ExportIcon />}
  onClick={() => void startWork(
    { spot: 'export', doing: 'Exporting' },
    (signal) => exportNoggin({ signal }),
  )}
>
  Export
</WorkButton>
```

`doing` starts the button's tooltip and the popup's title
("Exporting…", "Exporting failed"). If canceling can come too late to
stop another app, wrap your UI in `<MayFinishProvider who="…">` and the
popup says so.

For something your app keeps up to date by itself, call
`setBackgroundWait({ from, what, waitingMs, ageMs })` while it's waiting
on an answer, and `setBackgroundWait(null)` once it has one. The title
row shows turning arrows once that's slow, then a warning that says
what may be out of date.

## `NogginTree`

Drag-and-drop tree backed by a virtualized list with keyboard
navigation, drag reordering, and inline rename. The selected row, and
the row under the pointer, show their most likely next actions, then a
**…** button that opens every action for the item in a popover: its
state, item actions grouped by kind (Open, Edit, Add, Move, Copy, Paste,
Show in), and agent actions. Right-clicking any row opens the same
popover.

```tsx
import { NogginTree, createNogginActions, projectTree } from '@noggin/ui';

const actions = useMemo(() => createNogginActions(noggin), [noggin]);
const nodes = useMemo(() => projectTree(noggin), [noggin, tick]);

<NogginTree
  nodes={nodes}
  selectedId={selectedId}
  renamingId={renamingId}
  actions={actions}
  onSelect={setSelectedId}
  onRequestRename={(id, opts) => {
    setRenamingId(id);
    // opts.isNew is true when the tree is following up after an
    // add — wire a "cancel deletes the empty row" fallback if you
    // want one.
    setRenamingIsNew(opts?.isNew === true);
  }}
  onRenameEnd={() => setRenamingId(null)}
/>
```

The tree drives default post-action UI orchestration internally:

- `addX` actions follow up with `onRequestRename(newRowId, { isNew: true })`
  so the new row enters rename mode automatically.
- `moveX` actions follow up with `onSelect(movedRowId)` so selection
  follows the moved row.
- `delete` follows up with `onSelect(fallbackRowId)` against the
  next-sibling-then-previous-then-parent fallback.

Hosts that need different orchestration wrap the actions object
before handing it to the tree.

Each row's state icon is a text symbol showing one state, the first
that applies: ✓ done, ⦷ paused, ◑ in progress, ⊖ waiting (pending,
with a prerequisite that isn't done), or ○ ready, each in its state
color. A link shows its item's state. An in-progress item also shows the
first line of its latest note under its title, after a note icon, in the
Natural, Flow, and Orient views; no other item does. Resting the pointer
on that line shows the whole note, with its Markdown formatted and
scrolling when it's long, if there's more to it than the line shows. The same note icon
marks notes in Pulse, the details history, and collaborator cards. The same symbols mark states in
the text tree agents read and write. The same icon (`StateGlyph`, with
`stateOf`, `STATE_NAME`, and the `STATE_MARK` symbol map)
is used everywhere an item's state shows. A row with subitems, or a flow
group header with items, has no separate expand/collapse chevron
column: while the pointer is over the row, its chevron replaces the
state icon. Thin lines join each row's icon to its parent's (theme
token `--noggin-tree-guide`); in the flow view a group's items sit one
level in from its header and join its icon. Hovering a row also shows
an **@** button whose tooltip is the item key and which copies the key
to the clipboard, and a small
button per state to pick **Ready** (shown as
**Waiting** when a prerequisite isn't done), **In progress**,
**Paused**, or **Done**; the current one is ringed. The details
header shows the same buttons among its tools. Each collaborator's icon
(from `noggin.collaborators`, in its own color) appears in one place: on
the last item it read or changed, with an eye or a pencil to say which.
If that item is folded away, the icon sits on the closest heading above
it. It goes away once the collaborator has been inactive for 10 minutes;
a chat the host reports as busy (`CollaboratorPresenceProvider`) counts
as active. The rule is the same in the Natural, Flow, and Orient views.
An item hidden by a filter hides its icon too, and the user's own icon
moves only when they change something. The tree works out changes from the
noggin. What an agent is reading, when it was last active, its folder and
branch, and its attachments (the pull requests, files, and other things it
made or looked at) aren't in the noggin: a host that knows them passes them to
`CollaboratorPresenceProvider`, and without them they aren't shown. The
collaborator's card lists the attachments as links, a line for each type, which
open through the provider's `onOpenAttachment`; without it, only web addresses open. Pass
`activity` (see `useAgentActivity`) only to override the icons. The
actions popover's **Copy: Reference** remembers an item in
`actions.copiedReference` (not the system clipboard); every item's
popover then gains a **Paste** row with **Link below**, **Link
inside**, and **As prerequisite** (disabled for the item itself, an
existing prerequisite, or one that already waits on this item).

Marking done an item that still has open subitems or open
prerequisites (a Done state button or Space) opens a close dialog
instead of failing. It lists the open subitems and the
prerequisites, live, each list with a **Close all** button that
closes its rows one at a time and marks any row it can't close
(one waiting on something unlisted) with the reason. **Mark done
anyway** closes just the item (`markDone` with `force`); it reads
**Mark done** once nothing listed is open. `NogginDetails` does the
same.

A toolbar above the rows holds view options. The **Show** menu
picks what each row shows before its title: **None**, **Position**
(the row's 1-based place among its siblings, e.g. `2`), **Path**
(e.g. `1.2`; the default), or **Key** (the item's stable key). The
choice is the per-noggin [setting](#settings) `item.titlePrefix`, so it's
remembered across reloads when the host supplies a settings store,
and applies across views and chat summaries for that noggin. The **Hide states** menu lets you set each state to **Show**, **Item**
(hide matching items while keeping any hidden ancestor as a dimmed
context breadcrumb when it still has visible descendants), or **Branch**
(hide matching items and their entire subtree). Which states are hidden
is stored in `tree.hiddenStates` (e.g. `'paused'` for item-only or
`'paused:branch'` for item + descendants).

The **Search items** input filters by a case-insensitive partial title,
key, or outline path. Matching items keep their ancestors visible for
context, including when those ancestors were collapsed. Search combines
with the state filters and works in Natural, Flow, and Timeline; Flow
headers are context, not search matches. Clear the input or press Escape
to restore the view. Search stays local to the open tree and resets when
another noggin is opened. Drag-and-drop is disabled while searching.

The **Everything | This chat** switch narrows every view to the items
associated with one collaborator: those it added, wrote a note on, started,
or finished, plus those it has an active card on. Hidden ancestors stay as
dimmed context, and Pulse lists only that collaborator's changes. Its arrow
picks a different collaborator. The switch shows that collaborator's icon and
name, tinted with its color like its chip, and outlines whichever side is
chosen. Hovering over it opens the same card as hovering over the chip.
**This chat** appears when the host has a connected
collaborator: as a small label above its name in the switch, and with its
name below in the menu. Until that collaborator has a name, it's just
**This chat**. Without a connected collaborator, the switch reads
**Choose…** until one is picked. The switch
combines with the state filters and search, starts on **Everything** each
time the tree opens, and isn't saved.

State-colored titles are controlled by the global `tree.stateColoredTitles`
setting (on by default); the canvas toggles it with a button next to its
Theme menu. When on, each title takes its state
icon's color, which clears 3:1 contrast on light and dark rows. Done and
Flow-context titles remain fully opaque
so fading doesn't reduce their text contrast.

The **Orient**, **Natural**, **Flow**, and **Pulse** buttons select one
view; the choice is the per-noggin setting `tree.view` (`natural`, `flow`,
`timeline`, or `orient`). Pulse is the timeline view described below.
Timeline shows one entry per recently changed item, newest observed change
first, with its latest change or added note text below the title. It collects
changes while any view is selected, starting when the tree opens. The feed
is in memory only: closing or reloading the tree clears it. Linked placements
don't duplicate entries, removed items disappear, and state filters apply.
Agent changes retain a static identity icon beside the timestamp, using the
same color as the tree's activity animation; hover it for the agent identity.
That color stays assigned while the Timeline still references the agent.
Selecting an entry uses the same details pane as the other views. Timeline
doesn't support drag-to-reorder or structural reorder shortcuts.

**Export to Markdown…** in the global menu opens `NogginExportDialog`.
It exports the whole noggin in its normal tree order, regardless of the
current view, search, or filters. **Include notes** is off by default.
**Copy to Clipboard** and **Save as…** use the same Markdown. It includes
descriptions, prerequisites, attachment links, and the noggin's instructions.
A linked item points to its original section without repeating its children
or notes.

The natural view is the noggin's own outline. The flow view groups
rows by where the work stands, under collapsible headers in the
order Draft, Ready, In progress, Done, Paused, Waiting, Archived, each
with a count of its items. Done and Archived start collapsed. Every item
goes strictly in the group of its own state.

A link shows in the group of the item it links to. An item's
ancestors that aren't in the group show dimmed and smaller, to
keep its place in
the outline. Items in Waiting are tagged with the unfinished items
they wait on. Setting a state to **Item** hides its group; setting it to
**Branch** hides the group and prunes matching items' entire subtrees
across every group.

In the flow view, dropping a row on a group's header, or directly
under it, sets the item to that group's state; the item keeps its
place in the outline. The drop is refused when the new state
wouldn't put the item in that group: nothing can be dropped into
Waiting, and an item with unfinished prerequisites can't go to
Ready. Dropping a row under another item moves it there (Alt links
it instead) without changing its state. Group headers can't be
dragged.

### Props

| Prop | Type | Required | What it does |
| --- | --- | --- | --- |
| `nodes` | `NogginNode[]` | yes | The projected forest. Use `projectTree(noggin)` to derive from a live noggin. |
| `actions` | `NogginActions` | yes | Verb-dispatch surface. Build with `createNogginActions(noggin)`. |
| `onSelect` | `(id) => void` | yes | Host-owned selection state (canonical row id `NogginNode.id`). Fires on click and keyboard navigation; also fired by the tree's default post-action orchestration. |
| `onOpenDetails` | `(id) => void` | no | Fires from the hover/selected row details button or double-clicking a row with its canonical row id. Omit in split-pane hosts to hide the button. |
| `selectedId` | `string \| null` | no | Controlled selection by canonical row id (`NogginNode.id`). The host typically mirrors `onSelect` into this. |
| `renamingId` | `string \| null` | no | Controlled inline-rename mode by canonical row id. Non-null switches the matching row into an input. |
| `onRequestRename` | `(id, opts?) => void` | no | Tree asks for rename mode (F2, "Rename" menu pick, or its own post-add follow-up). The second arg is `{ isNew: true }` only for the post-add case; user-driven calls omit it. |
| `onRenameEnd` | `({ committed }) => void` | no | Rename ended (Enter/blur commit or Escape/empty cancel). Host clears `renamingId`. |
| `fileId` | `string \| null` | no | Stable id for the open noggin; tree state resets when it changes. |
| `rowHeight` | `number` | no | Default `22`. |
| `indent` | `number` | no | Indent per level. Default `14`. |
| `listWidth` / `listHeight` | `number` | no | Explicit size of the scrolling list of rows below the toolbar. Defaults to fitting the visible rows up to the available space under the toolbar. |
| `classNames` | `NogginTreeClassNames` | no | Per-slot class overrides. See below. |
| `renderContextMenu` | `(props) => ReactNode` | no | Swap the popup chrome (e.g. a platform-native menu). Tree still owns the entries. |

### Slots

| Slot | Element |
| --- | --- |
| `root` | Outer wrapper `<div>`. |
| `row` | Each tree row. |
| `rowSelected` | Extra class when row is selected. |
| `rowDone` | Extra class when row is done. |
| `title` | The title `<span>` inside the row. |
| `path` | The outline-number `<span>` (e.g. `1.2`). Not rendered while the toolbar's **Paths** toggle is off. |

```tsx
<NogginTree
  /* ... */
  classNames={{
    rowSelected: 'my-row--highlighted',
    rowDone:     'my-row--faded',
  }}
/>
```

### Gotchas

- Tree gestures (Alt+arrows to move, Enter to add sibling,
  Ctrl+Enter to add child, Tab/Shift+Tab to demote/promote, etc.)
  route to the matching `actions.X(key)` method automatically — the
  tree owns the keyboard map. The exported `gestureForKey(e)`
  helper is available if you need to recognise the same gestures
  elsewhere.
- The tree consumes each action's result envelope itself to drive
  `onRequestRename` (new rows) and `onSelect` (moved / fallback
  rows). Hosts that want to suppress this wrap the actions surface
  before passing it in.
- Inline rename uses a controlled input that intercepts most
  keystrokes. The exported `shouldInterceptFromRename(gesture)`
  helper indicates which keys auto-commit-then-dispatch during
  rename.
- Drag and drop is **internal-only** by default. Hosts that want
  to accept drops from outside the tree must wire up their own
  `react-dnd` providers.

### Animations

When items are added, removed, moved, finished, or worked on, the tree
shows it with the look chosen in the global `ui.animations` setting:
**Off**, **Simple**, **Neuron** (the default), **Living cell**, or
**Droplet**. `NogginSettings` includes the picker. A host with its own
settings screen can offer the choice through
`useSetting('ui.animations')`, which takes `off`, `simple`, `neuron`,
`cell`, or `droplet`.

- Neuron, Living cell, and Droplet are drawn with WebGL 2 on a canvas over
  the tree, only while something is moving. Where WebGL 2 isn't
  available, the tree uses Simple. A slow computer draws them more slowly;
  nothing but the setting turns them off.
- Nothing moves when the system asks for reduced motion, unless the
  global `ui.ignoreReducedMotion` setting is on.
- Without a `NogginSettingsProvider`, the tree uses Neuron.

## `NogginDetails`

Right-hand pane that shows the selected item's title, dotted path,
key, metadata, notes (markdown-rendered), and an inline note editor.
Beside the title are the same likely next actions and **…** button as
the tree's selected row; **…** opens the same actions popover.

For a link row, the path and key under the title are the link's own.

Under the key, a line shows who changed the item last and when: the
Copilot icon and the host name (`copilot` for
`agent:copilot/<session>`) for an agent, in the color the tree's
activity indicator gives that agent; a person icon for a person, with
their name, or `you` for any of your own IDs; a gear icon and the raw
value for anything else. The tooltip
holds the full `lastChangedBy` value. Items no one has changed since
stamping began show no line.

The notes and the **Add note** button sit in a rounded **Notes**
card. Notes show newest first; with two or more notes, an arrow
button beside the heading flips the order. The order isn't saved.

When the item has relations, a **Related** card in the same style
sits to the right of the Notes card (above it when the pane is
narrower than 520px). It
groups the relations under headings, showing only groups that have
entries:

- **Prerequisites** — items this one waits on.
- **Prerequisite for** — items waiting on this one.
- **Links to** — for a link row, the item it shows.
- **Linked from** — other links that show this item.

An item entry shows its state icon, title, and path. A link entry
shows a link icon, the title of the item the link sits under ("Top
level" at the root), and the link's path. Clicking an entry calls
`onSelect` with its path, so the host can select that row in the
tree. Entries in the two prerequisite groups have a × that removes
that prerequisite relation.

```tsx
import { NogginDetails } from '@noggin/ui';

<NogginDetails
  item={detailsItem}
  actions={actions}
  onCollapse={() => host.collapsePane()}
  collapseIcon="chevron-right"
/>
```

### Props

| Prop | Type | Required | What it does |
| --- | --- | --- | --- |
| `item` | `NogginDetailsItem \| null` | yes | The item to display. `null` shows the empty state. Build it with `detailsItemAt`. |
| `actions` | `NogginActions` | yes | Verb-dispatch surface. Same instance the tree consumes. |
| `onSelect` | `(path: string) => void` | no | Select a tree row by path. Used by the **Related** card's entries; when omitted, they are plain text. |
| `onCollapse` | `() => void` | no | Host should collapse or close the details surface. When omitted, the button is hidden. |
| `collapseIcon` | `string` | no | Codicon name for the collapse/close button. Default `'chevron-right'`. |
| `collapseLabel` | `string` | no | Accessible label and tooltip for the collapse/close button. Default `'Collapse details pane'`. |
| `renderContextMenu` | `(props) => ReactNode` | no | Swap the kebab-menu popup chrome. |
| `classNames` | `NogginDetailsClassNames` | no | Per-slot class overrides. |

### Slots

| Slot | Element |
| --- | --- |
| `root` | Outer pane wrapper. |
| `header` | Row with state icon, title, and overflow buttons. |
| `title` | The `<h2>` title element. |
| `path` | The dotted-path caption (rendered twice — both share this slot). |
| `notes` | The notes `<ul>`. |
| `noteItem` | Each note `<li>`. |
| `addNote` | The collapsed "Add note" button. |

### Gotchas

- Pass `item={null}` for the empty state. The pane handles "nothing
  selected" itself.
- The pane is keyboard-aware: most tree gestures (Enter, Ctrl+Enter,
  Alt+arrows, Space to toggle done, Delete) work when focus is
  inside the pane but not in a text input or button. `Tab` /
  `Shift+Tab` are deliberately **not** intercepted — they cycle
  through the pane's own buttons.
- `collapseIcon` defaults to `'chevron-right'`. Hosts with a
  bottom-docked pane pass `'chevron-down'` instead.
- The kebab menu's entries (and their disabled flags) come from
  `buildTreeMenuEntries({ actions, key: item.key, ... })`, which
  resolves against the bound noggin's current state. Hosts don't
  supply menu items.
- For hosts that want a modal overlay instead of a docked pane (like
  the Copilot canvas), render `NogginDetailsDialog` with `item`,
  `actions`, `onSelect`, and `onClose`. It opens whenever `item` is
  non-null and lets `Escape` cancel an active title rename or note
  editor before closing the dialog.

## `NogginInstructions`

Editor for the instructions agents follow when they keep noggins up
to date, in two layers: **This noggin** (the noggin's own
`instructions`) and **All my noggins** (the `agent.instructions`
setting, read and written through [`useSetting`](#settings)). Each
layer is a markdown editor that opens with the layer's
saved text; Save replaces the layer, and saving it empty clears it.
A change made elsewhere (by an agent, the CLI, or another window)
replaces the editor's text.

```tsx
<NogginInstructions noggin={noggin} onClose={() => setOpen(false)} />
```

| Prop | Type | Notes |
|---|---|---|
| `noggin` | `Noggin` | The noggin whose own layer this edits. |
| `onClose` | `() => void` | Optional. Shows a close button that calls it. |
| `className` | `string` | Optional. Extra class on the root. |

The copilot canvas opens it from the book button in the noggin
pane's header, in the details section's place.

## `NogginSettings`

Machine-wide settings in a Radix dialog, opened from a host-supplied
toolbar button. The Copilot canvas places its gear button next to
**Color titles by state**. Changes save immediately through the
surrounding `NogginSettingsProvider` and update existing toolbar
controls and other windows using the same store.

Display preferences and instructions for agents are always there. Other
settings only do something in some apps: the agent co-maintenance
switches, where skills run, and the agent todos panel. List the ones
your app uses in `appSettings`. The rest are left out, and searching
doesn't find them.

```tsx
<NogginSettings
  trigger={<button type="button">Settings</button>}
  appSettings={['skills.runIn', 'agent.changeSummary']}
/>
```

| Prop | Type | Notes |
|---|---|---|
| `trigger` | `ReactElement` | Toolbar button. Radix restores focus here on close. |
| `appSettings` | `readonly AppSettingId[]` | Optional. Which settings that only some apps use yours does. Default: none. |
| `agentSettingsDescription` | `string` | Optional. Shown under **Agent co-maintenance**, for anything specific to your app. |

Failed saves show **Not saved** beside the affected control. Escape,
the close button, or **Done** dismisses the dialog without changing
the saved choices.

## `NogginList`

Sidebar list of noggins the user has opened, bookmarked, or wants
to keep at hand. Renders one row per URI with a provider-type
badge, a completion gauge, per-row
copy-to-clipboard chips, and a per-row remove (×) button. The
header carries a `+` menu (with an optional "Recent ▸" submenu) and
a `⋮` kebab menu (show-toggles, sort, filter, close-active-entry,
plus any host-supplied extras).

`NogginList` is **fully controlled** through three collaborators
the host constructs and owns:

- a [`NogginListStore`](#createnogginliststoreopts) — the entries
  and selection controller;
- a [`NogginProviderTypeReader`](#createnogginproviderregistryseed)
  — the provider catalog (drives badges + the `+` menu);
- a `NogginListPrefs` value (with an `onPrefsChange` callback) —
  view preferences the host persists.

An optional [`MRUReader`](#createmrumanageropts) enables the
"Recent ▸" submenu, the per-row time chips, and the `'newest'` /
`'oldest'` sort modes.

```tsx
import {
  NogginList,
  createNogginListStore,
  createNogginProviderRegistry,
  defaultNogginProviders,
  defaultNogginListPrefs,
  createMRUManager,
} from '@noggin/ui';

const store = createNogginListStore({
  initialEntries: loadFromLocalStorage('noggin:list'),
  onStateChange: ({ entries }) => save('noggin:list', entries),
  onUriActivity: (uri) => mru.touch(uri),
});
const providers = createNogginProviderRegistry(defaultNogginProviders);
const mru = createMRUManager({
  initial: loadFromLocalStorage('noggin:mru') ?? {},
  onStateChange: ({ entries }) => save('noggin:mru', entries),
});
const [prefs, setPrefs] = useState(defaultNogginListPrefs);

<NogginList
  store={store}
  providers={providers}
  prefs={prefs}
  onPrefsChange={setPrefs}
  recent={mru}
  onActivate={(uri) => host.openNoggin(uri)}
  onCloseActiveEntry={() => host.closeActive()}
/>
```

Bridge a live noggin into the store so the row's cached counts
stay fresh:

```tsx
useEffect(() => {
  if (!noggin || !openedUri) return;
  store.add(openedUri);
  store.setSelectedIds([openedUri]);
  return store.observe(openedUri, noggin).dispose;
}, [noggin, openedUri, store]);
```

### Props

| Prop | Type | Required | What it does |
| --- | --- | --- | --- |
| `store` | `NogginListStore` | yes | Entries + selection controller. See `createNogginListStore`. |
| `providers` | `NogginProviderTypeReader` | yes | Catalog for badges + the `+` menu's picker list. |
| `prefs` | `NogginListPrefs` | yes | View preferences (sort, filters, column toggles). Controlled — the component never mutates. |
| `onPrefsChange` | `(next) => void` | yes | Fires with the next prefs when the kebab menu changes a toggle / radio. |
| `onActivate` | `(uri) => void` | yes | User clicked or Enter-activated a row. Host opens the noggin. |
| `onCloseActiveEntry` | `() => void` | no | When present *and* at least one row is selected, the kebab menu shows "Close active noggin". |
| `extraMenuEntries` | `readonly TreeContextMenuEntry[]` | no | Extra entries appended to the kebab menu's footer. Uses the same vocabulary as the tree menu. |
| `recent` | `MRUReader` | no | Enables the "Recent ▸" submenu, the per-row time chip, and `'newest'`/`'oldest'` sort. |
| `emptyState` | `ReactNode` | no | Override the default "no entries yet" copy. |
| `headerTitle` | `ReactNode` | no | Override the header title (default `'Noggins'`). |
| `classNames` | `NogginListClassNames` | no | Per-slot class-name overrides. |

### Slots

| Slot | Element |
| --- | --- |
| `root` | Outer `<aside>` wrapper. |
| `row` | Each row. |
| `rowSelected` | Extra class on rows in `store.selectedIds`. |
| `rowMissing` | Extra class on rows whose entry has `exists === false`. |
| `label` | The row's title element. |
| `badge` | Provider-type badge (right-aligned). |
| `gauge` | Completion-gauge wrapper. |
| `copyButton` | Each copy-to-clipboard chip. |
| `removeButton` | The per-row (×) button. |
| `emptyState` | The empty-state container. |

### Gotchas

- The component is **controlled** for prefs and selection. The
  store owns entries; the host owns prefs and hands them in.
- Drag-reorder is enabled when `prefs.sortMode === 'manual'`.
  Under `'newest'` / `'oldest'` the rows are sorted by the MRU and
  drag handles are disabled.
- `store.observe(uri, noggin)` and `onUriActivity` are two
  different channels: the observation bridge keeps counts
  fresh, while `onUriActivity` fires on every observed change
  so hosts can wire it to `mru.touch(uri)`. **Simply opening a
  noggin** does not fire `onUriActivity` — only subsequent change
  events do.
- Missing entries (`exists: false`) still render, greyed out, with
  the remove chip enabled so the user can clear them.

## `Icon`

Codicon `<i>` wrapper. Codicons are loaded once by `styles.css`;
this component just standardises the markup.

```tsx
import { Icon } from '@noggin/ui';

<Icon name="chevron-right" title="Collapse pane" />
```

| Prop | Type | Notes |
| --- | --- | --- |
| `name` | `string` | Codicon name (without the `codicon-` prefix). |
| `title` | `string` | Optional `title` attribute; when set, the icon is announced to screen readers (otherwise `aria-hidden`). |
| `className` | `string` | Merged onto `codicon codicon-<name>`. |
| `style` | `CSSProperties` | Passthrough. |

## Controllers & pure helpers

### `createNogginListStore(opts?)`

Build the [`NogginList`](#nogginlist) controller. Owns the raw
entries array, the selected-ids array, and an internal bridge
between live `Noggin` instances and cached row data.

```ts
import { createNogginListStore } from '@noggin/ui';

const store = createNogginListStore({
  initialEntries: [{ uri: 'file:///work/today.yaml' }],
  onStateChange: ({ entries }) => save('noggin:list', entries),
  onUriActivity: (uri) => mru.touch(uri),
});
```

Options:

| Option | Type | Purpose |
| --- | --- | --- |
| `initialEntries` | `readonly NogginListEntry[]` | Seed entries (e.g. persisted from localStorage). |
| `onStateChange` | `({ entries }) => void` | Fires after any change to `entries`. Not called for selection-only or observation-only shifts. Host persists here. |
| `onUriActivity` | `(uri, at) => void` | Fires whenever an observed noggin's `onDidChange` fires. Wire this to an MRU manager. Does **not** fire on the initial snapshot. |

Returned surface (`NogginListStore`):

| Member | Purpose |
| --- | --- |
| `entries` | Raw entries in stored order. |
| `selectedIds` | Currently-selected URIs (v1 UX is single-select). |
| `onDidChange(cb)` | Subscribe to any state shift. Returns `{ dispose }`. |
| `add(uri, init?)` | Insert or merge an entry. |
| `remove(uri)` | Remove; drops from selection if present. |
| `reorder(uri, beforeUri)` | Move `uri` before `beforeUri` (or to end when `beforeUri === null`). |
| `setSelectedIds(ids)` | Replace the selection. |
| `observe(uri, noggin)` | Bridge a live noggin into the entry (updates cached counts on every change). Returns `{ dispose }`. |

Persistence errors thrown by `onStateChange` are captured and
rethrown on the next mutation so hosts see them without losing the
in-memory change that triggered them.

### `defaultNogginListPrefs`

Starter `NogginListPrefs` value. Merge with loaded persisted
prefs (spread the default first so newly-added prefs pick up a
sensible fallback):

```ts
import { defaultNogginListPrefs } from '@noggin/ui';

const prefs = { ...defaultNogginListPrefs, ...(loadPrefs() ?? {}) };
```

Fields (see `NogginListPrefs` in the [types
reference](#public-type-exports)): `sortMode`, `typeFilter`,
`completionFilter`, `showType`, `wrapTitles`.

### `applyListPrefs(entries, prefs, providers, mru?)`

Pure projection: apply a `NogginListPrefs` to an array of
entries and return the filtered/sorted view. `NogginList` runs
this internally; exported so hosts and tests can reuse the same
logic outside React.

```ts
import { applyListPrefs } from '@noggin/ui';

const visible = applyListPrefs(store.entries, prefs, providers, mru);
```

Ordering:

1. Filter by `prefs.typeFilter` (URI scheme match; provider
   aliases honoured).
2. Filter by `prefs.completionFilter` (`'unknown'` counts as
   `'incomplete'`).
3. Sort by `prefs.sortMode`:
   - `'manual'` — preserve input order.
   - `'newest'` / `'oldest'` — sort by `mru.lastUsedAt(uri)`.
     Without an `mru`, falls back to manual order.

### `completionStatusOf(entry)`

Pure derivation of an entry's completion status from its cached
counts.

```ts
completionStatusOf({ itemsTotal: null }) // 'unknown'
completionStatusOf({ itemsTotal: 3, itemsDone: 3 }) // 'complete'
completionStatusOf({ itemsTotal: 3, itemsDone: 1 }) // 'incomplete'
completionStatusOf({ itemsTotal: 0 })   // 'incomplete' (empty ≠ done)
```

## Provider-type registry

The renderer-side catalog of noggin provider descriptors (label,
badge, icon, pickers, read-only flag). `NogginList` reads it for
row badges + the `+` menu. Also consumed by the desktop app's
Help → Installed Providers dialog.

The registry is a pure renderer-side concern — it holds no
engine references and is safe in any browser bundle.

### `createNogginProviderRegistry(seed?)`

Build a mutable registry. Pass the default catalog to seed, or
`undefined` for an empty registry.

```ts
import {
  createNogginProviderRegistry,
  defaultNogginProviders,
} from '@noggin/ui';

const providers = createNogginProviderRegistry(defaultNogginProviders);

// Register a picker with the file descriptor:
const fileType = providers.get('file');
// (in practice: extend the descriptor before registration, or
//  re-register with picker set — see NogginList docs)

const dispose = providers.register({
  scheme: 'redis',
  label: 'Redis',
  badgeTone: 'accent',
  icon: 'database',
});
// dispose.dispose() removes it later
```

Reader surface (`NogginProviderTypeReader`):

- `types` — snapshot in registration order.
- `get(scheme)` — resolve by scheme; honours aliases (e.g. `http`
  resolves to the `https` descriptor).
- `forUri(uri)` — extract the scheme (defaults to `'file'` for
  bare paths) and delegate to `get`.
- `onDidChange(cb)` — subscribe to catalog changes.

Mutable surface adds `register(type)` (throws on duplicate
scheme; returns `{ dispose }`).

### `defaultNogginProviders`

Metadata for the three providers bundled with `@noggin/engine`
(`file`, `https` + `http` alias, `memory`). Hosts wire pickers
on top by re-registering the descriptor after construction (or by
providing a pre-seeded catalog).

## `createMRUManager(opts?)`

Small, self-contained registry of URI → ISO-8601 UTC "last used"
timestamps with bounded retention and MRU-first enumeration.

```ts
import { createMRUManager } from '@noggin/ui';

const mru = createMRUManager({
  initial: JSON.parse(localStorage.getItem('noggin:mru') ?? '{}'),
  onStateChange: ({ entries }) =>
    localStorage.setItem('noggin:mru', JSON.stringify(entries)),
  maxEntries: 20,
});

mru.touch('file:///work/today.yaml');
mru.recent(5); // top 5 URIs, MRU-first
```

Options: `initial`, `onStateChange`, `maxEntries` (default `10`;
pass `Infinity` or `0` to disable eviction).

Reader surface (`MRUReader`): `lastUsedAt(uri)`, `entries()`,
`recent(limit?)`, `onDidChange(cb)`. Mutable surface adds
`touch(uri, at?)`, `forget(uri)`, `clear()`.

The MRU never subscribes to anything; hosts bridge activity into
it explicitly. The canonical wiring is from
`createNogginListStore({ onUriActivity })` (which fires on every
observed change of an open noggin) into `mru.touch(uri)`.

## `DemoBar`

A bar for playing short demos of how noggin works: pick one, **Run** it,
**Stop** it, or **Start over** to put back everything the demos changed.
The arrows go to the previous and next demo in the list.
The copy button copies the chosen demo's label and `id`, to mention it in
chat.

**Slow** runs demos, and every other animation on the page, at half speed.
It's off again once the bar is gone.

```tsx
import { DemoBar, DEMOS, type DemoApp } from '@noggin/ui';

{demosEnabled && <DemoBar demos={DEMOS} app={demoApp} />}
```

`DEMOS` are the ones noggin comes with. They play on a sample noggin, so
they never touch the user's. `app` is what they need from the host:

| `DemoApp` | |
|---|---|
| `noggin()` | The noggin on screen, or `null`. |
| `openNoggin(location, openOpts?)` | Opens a noggin without showing it. |
| `showForNow(noggin, { around?, onRunSkill?, onStartNewSession? })` | Shows it in place of the user's, without remembering that. Returns a function that goes back. `around` wraps it. The other two are what running a skill and starting a new chat do there; without them, neither is offered. |
| `settings` | The host's `SettingsStore`. |

Show the bar when the global `demos.enabled` setting is on.
`NogginSettings` includes the switch when `appSettings` has
`'demos.enabled'`.

### Writing a demo

The bar decides *when* a demo's code runs. What that code does is
entirely up to the demo:

```ts
const demo: Demo<MyApp, { key: string }> = {
  id: 'finish',
  label: 'Finish an item',
  description: 'The item is checked off.',
  group: 'What you do',
  async setup({ app, undo }) {
    const { addedKeys: [key] } = await app.noggin.add({ title: 'Try this' });
    undo(() => app.noggin.delete({ key }));
    return { key };
  },
  async play({ app, wait }, { key }) {
    await wait(500);
    await app.noggin.done({ key });
  },
};
```

- `setup` has one rule: when it's done, what the demo needs is true.
  Leave what's already true as it is, so demos can follow one another.
- Nothing is put back between demos. **Start over**, or taking the bar
  away, runs every `undo`, newest first.
- `wait` ends the demo when the user stops it. Pass `stopped` (an
  `AbortSignal`) to anything else that's slow.
- `cannotPlay(reason)` ends the demo and shows the user why.

## Settings

Components that remember a choice (such as the tree toolbar's
toggles) read and save it through `useSetting`. The host supplies
where settings live by wrapping its app in `NogginSettingsProvider`:

```tsx
import { NogginSettingsProvider } from '@noggin/ui';
import { createRemoteSettings } from '@noggin/rpc';

const settings = createRemoteSettings(client); // same RpcClient as the noggin
root.render(
  <NogginSettingsProvider store={settings}>
    <App />
  </NogginSettingsProvider>,
);
```

The `store` is any `SettingsStore` from
[`@noggin/settings`](https://github.com/dornstein/noggin/tree/main/settings):
`createRemoteSettings(client)` when a Node host serves noggin-rpc
(it passes `openFileSettingsStore()` to `createNogginRpcServer({ settings })`),
or `createBrowserSettingsStore()` from `@noggin/settings/browser`
for a page with no host. Every host on the machine shares one
settings file, so a change in one shows up in the others. Without a
provider (or with `store={null}`), each setting starts at its
default and isn't saved.

```tsx
const [prefix, setPrefix] = useSetting('item.titlePrefix', location);
// A global setting takes only the setting id:
// const [theme, setTheme] = useSetting('theme');
```

`useSetting(id, noggin?)` returns `[value, setValue, error]`, where
`error` is a save-failure message or `null`. Existing callers can
continue destructuring only the first two entries.
Per-noggin settings need the noggin's location; global ones must
not have one. A failed save is logged to the console and exposed in
`error`; a new save attempt clears it. The store's effective value
stays on screen (remote stores may retain an unsaved session-local
value).

## Who the person works as

A person can have several IDs: a git email or two, a GitHub login, a work
account. Wrap your app in `NogginIdentityProvider`, inside
`NogginSettingsProvider`, and people can choose which one to work under in
each noggin:

```tsx
<NogginIdentityProvider
  find={async (location, source, { signal }) =>
    (await client.request('identity.find', { noggin: location, source }, { signal })).people}
>
  <App />
</NogginIdentityProvider>
```

- The choice is in `GlobalSettingsPalette`, and on a button in each
  noggin's header where `NogginPaneStack` shows several.
- `NogginPaneStack` offers to put the person's name to changes saved before
  noggin could tell people apart.
- Without the provider, or with `find={null}`, neither shows.

The current ID isn't passed in: the components read it from the settings
`identity.mine` and `identity.current`, which
[the server](../../noggin-rpc/) fills in.

## Menus & popovers

### `buildTreeMenuEntries({ actions, key, onRequestRename? })`

Builds an item's actions as a flat list of menu entries, for hosts
that show their own menu, such as a platform-native popup.
`NogginTree` and `NogginDetails` don't use it; they show the actions
popover.

```ts
import { buildTreeMenuEntries } from '@noggin/ui';

const entries = buildTreeMenuEntries({
  actions,
  key: someItemKey,
  onRequestRename: (key) => host.openInlineRename(key),
});
// entries is a readonly array of TreeContextMenuEntry.
```

The builder reads `actions.noggin` for current sibling neighbours,
so disabled flags ("Move up" on the first
sibling, "Promote" on a root, etc.) match the live tree. Returns
an empty array when `key` doesn't resolve. The reference entries
(Copy reference, Paste link, Add … as prerequisite) appear only when
you also pass `onCopyAsLink: actions.copiedReference.set` and
`linkSourceKey: actions.copiedReference.get()`, as the components do.

### `DropdownActionsMenu`

Generic click-to-open dropdown wrapper using the same Radix
chrome the tree's kebab menu uses. Bring your own trigger (an
icon button in the sidebar, a header chip, etc.).

```tsx
import { DropdownActionsMenu } from '@noggin/ui';

<DropdownActionsMenu
  trigger={<button aria-label="More"><Icon name="kebab-vertical" /></button>}
  buildEntries={() => [
    { kind: 'item', key: 'export', label: 'Export…', onClick: doExport },
    { kind: 'separator', key: 's1' },
    { kind: 'item', key: 'settings', label: 'Settings', onClick: openSettings },
  ]}
/>
```

| Prop | Type | Notes |
| --- | --- | --- |
| `trigger` | `ReactNode` | A single focusable element (Radix `asChild`). |
| `buildEntries` | `() => readonly TreeContextMenuEntry[]` | Called on open — supports `item`, `checkbox`, `radio`, `header`, `separator`. |
| `align` | `'start' \| 'center' \| 'end'` | Radix alignment. Default `'end'` (right edge). |

## Tree helpers

Pure walkers over the `NogginNode[]` forest `NogginTree` renders.
Every helper is synchronous, O(depth) at worst, and does not
mutate its input.

### `projectTree(noggin)`

Projects a noggin's flat `items` accessor into the nested
`NogginNode` forest the tree renders.

```ts
import { projectTree } from '@noggin/ui';

const nodes = projectTree(noggin);   // NogginNode[]
```

Hosts typically subscribe to `noggin.onDidChange` and re-project
on every change. For very large noggins consider memoising or
applying incremental patches; the desktop renderer uses an
`applyChanges` helper to patch the projected forest instead of
rebuilding it.

### Tree navigation helpers

All take a `NogginNode[]` forest plus an outline-number path (`1.2.3`) and
return a `NogginNode` (or null).

| Helper | Purpose |
| --- | --- |
| `findByPath(nodes, path)` | Locate a node by its dotted path. |
| `siblingsOf(nodes, path)` | The sibling list containing `path` (including itself). |
| `parentOf(nodes, path)` | Parent node, or `null` for a root. |
| `prevSibling(nodes, path)` | Preceding sibling, or `null` at start. |
| `nextSibling(nodes, path)` | Following sibling, or `null` at end. |
| `firstSibling(nodes, path)` | First node in the containing sibling list. |
| `lastSibling(nodes, path)` | Last node in the containing sibling list. |

### `detailsItemAt(noggin, nodes, id)`

Builds the `NogginDetailsItem` for the tree row with canonical row id
`id` (`NogginNode.id`, which equals `key` for home rows), or `null`
if no row matches. The item keeps the row's own key and display path, so
the details pane matches the tree. A link row takes its item's
title, status, `paused`, and notes, and sets `linkTo` to the linked item's
key and path. `linkedFrom` lists the links that point at the item
(other than the selected row), each by key, path, and `parentTitle`
(the title of the item the link sits under; absent at the root).
`waiting` is true while the item is pending with an open prerequisite.
`prerequisites` lists those prerequisites in order, and
`prerequisiteFor` lists the items waiting on this one; both are
`NogginRelatedItem`s (key, path, title, status, `paused`, `waiting`) and are
absent when empty. `lastChangedBy` and `lastChangedAt` are the item's
(the linked item's, for a link) and absent when it has none.

## Misc

### `renderMarkdown(source)`

Sanitised markdown → HTML string. Matches the flavour the
`NogginDetails` note viewer renders. Returns a plain string
suitable for `dangerouslySetInnerHTML` (safe because the
converter escapes/strips inline HTML).

```ts
import { renderMarkdown } from '@noggin/ui';

const html = renderMarkdown('**hello** _world_');
```

### `uiErrorMessage(err)`

Convert a `NogginError` (or the `error` field of a JSON envelope
— anything with `code`, `message`, and optional `data`) into a
short user-facing string keyed off the stable error `code`. Uses
UI vocabulary ("tree", "menu", "drag") rather than the CLI's
`--flag` vocabulary. Falls back to `err.message` for unknown
codes.

```ts
import { uiErrorMessage } from '@noggin/ui';

try {
  await actions.moveUp(key);
} catch (err) {
  toast.show(uiErrorMessage(err));
}
```

The CLI has its own catalog at
[`cli/error-messages.mjs`](https://github.com/dornstein/noggin/blob/main/cli/error-messages.mjs);
the MCP server has one too. Same underlying `code`, different
audience.

### Keyboard helpers

Two helpers surface the tree's keymap for hosts that need to
recognise or intercept the same gestures elsewhere.

```ts
import { gestureForKey, shouldInterceptFromRename } from '@noggin/ui';

// In a global keydown listener:
const gesture = gestureForKey(e); // TreeGesture | null
if (gesture === 'moveUp') { … }

// While an inline-rename input is focused:
if (shouldInterceptFromRename(gesture)) {
  // commit rename, then dispatch the gesture
}
```

- `gestureForKey(e)` → the tree's `TreeGesture` union (or
  `null`) for a `KeyboardEvent`. Full mapping is in
  [`ui/src/types.ts`](https://github.com/dornstein/noggin/blob/main/ui/src/types.ts).
- `shouldInterceptFromRename(gesture)` → `true` for the gestures
  the tree auto-commits rename for before dispatching (Enter,
  Alt+arrows, etc.).

### `cn(...parts)`

The tiny class-name composer used internally. Accepts strings,
falsy values, and undefined; joins truthy strings with spaces.

```ts
import { cn } from '@noggin/ui';

cn('btn', isActive && 'btn--active', extraClass);
// → "btn btn--active foo" (when isActive && extraClass='foo')
```

Exported so consumers can use the same helper when composing
their own `classNames` slot values.

## Public type exports

Every publicly-consumed type is exported from `@noggin/ui`.
Grouped by area:

**Components**

- `NogginTreeProps`, `NogginTreeHandlers`, `NogginTreeClassNames`
- `NogginDetailsProps`, `NogginDetailsHandlers`,
  `NogginDetailsClassNames`
- `NogginListProps`, `NogginListClassNames`

**Data**

- `NogginNode` — a tree node the components consume.
- `NogginNoteData` — a note (`{ timestamp, text }`).
- `NogginDetailsItem` — the item shape the details pane expects.
- `NogginRelatedItem` — an item in the details pane's Related card.
- `NogginMoveIntent` — payload of a drag-drop move.

**Actions**

- `NogginActions`, `NogginItemKey`, `CreateNogginActionsOptions`
- `RenameResult`, `ToggleDoneResult`, `DeleteResult`, `AddResult`,
  `MoveResult`, `AppendNoteResult`, `LinkResult`,
  `PrerequisiteResult`

**Menus**

- `TreeContextMenuEntry` — one entry (item / checkbox / radio /
  header / separator).
- `TreeContextMenuRenderProps` — argument bag for a host's
  `renderContextMenu` override.
- `BuildTreeMenuEntriesOptions`

**NogginList controllers**

- `NogginListStore`, `NogginListEntry`, `NogginListPrefs`,
  `CreateNogginListStoreOptions`
- `NogginListCompletionStatus`
- `NogginProviderType`, `NogginProviderPicker`,
  `NogginProviderTypeReader`, `NogginProviderTypeRegistry`
- `MRUManager`, `MRUReader`, `CreateMRUManagerOptions`

**Demos**

- `Demo`, `Stage`, `DemoApp`, `ShowForNowOptions`, `DemoBarProps`

**Settings**

- `NogginSettingsProviderProps`
- `NogginIdentityProviderProps`, `FindPeople`, `AccountSource`, `OwnPerson`
- `SettingId`, `SettingValue`, `SettingsStore` — re-exported from
  `@noggin/settings`.

**Errors**

- `RenderableError` — the shape `uiErrorMessage` accepts.

## Working with a remote noggin

The optimistic adapter at [`@noggin/rpc`](../../noggin-rpc/).
Wraps a `noggin-rpc` transport (Electron IPC, postMessage,
fetch+SSE, …) and exposes the engine's `Noggin` interface.

```ts
import { RpcClient } from '@noggin/rpc';
import { openRemoteNoggin } from '@noggin/rpc';
import { createNogginActions } from '@noggin/ui';

const client = new RpcClient(myTransport);
const noggin = await openRemoteNoggin({
  client,
  location: 'file:///work/today.yaml',
});
const actions = createNogginActions(noggin);
// Every component works exactly as it does with an in-process noggin.
```

The components don't know whether they're talking to an
in-process engine or a remote one; both satisfy `Noggin` and both
work as the input to `createNogginActions`.

