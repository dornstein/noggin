---
title: Quickstart — Desktop
slug: "quickstart/desktop/"
---

# Quickstart: Desktop

The standalone Windows app. No editor, no terminal — just the noggin
stackable panes and docked details pane in their own window, built
from the same `@noggin/ui` components the Copilot plugin canvas uses.

## 1. Install

1. Grab the latest installer from
   [GitHub Releases](https://github.com/dornstein/noggin/releases/latest)
   — the `noggin-<version>-win-x64.exe` asset.
2. Run it. It's an NSIS installer: pick per-user or per-machine, and
   optionally change the install directory. Desktop and Start Menu
   shortcuts are created for you.
3. Launch **noggin** from the Start Menu.

The app checks GitHub Releases on launch and installs newer versions
silently in the background — you generally never have to repeat this.

> **Windows only for now.** The app is cross-platform-capable Electron,
> but only the Windows installer is wired into the release pipeline
> today. It also isn't code-signed yet, so Windows SmartScreen will
> flag it as an "unknown publisher" on first run — that doesn't affect
> auto-updates, which verify each download's checksum independently.

## 2. Open or create a noggin

Click **Browse** in the top bar (or press <kbd>Ctrl</kbd>+<kbd>K</kbd>,
<kbd>Ctrl</kbd>+<kbd>O</kbd>, or <kbd>Ctrl</kbd>+<kbd>N</kbd>) to open
a local `.noggin.yaml`, paste a read-only HTTPS URL, or create a new
noggin. You can also drag a `.noggin.yaml` file onto the window.

Every noggin you open appears as a **stackable collapsible pane** — you
can keep several open at once, collapse or expand individual panes, and
drag the splitters between expanded panes to resize them. "Open Recent"
in the hamburger menu (and the Browse modal) share your recent noggins
with the Copilot plugin canvas.

## 3. Add your first item

Click the **+** in the tree, type a title, hit Enter. The item
appears in the tree with its outline number (`1`).

## 4. Add children, drag to reorder

- Click an item, then **+** again (or right-click → **Add child**) —
  the new item becomes a child.
- Drag an item between two siblings to reorder, or onto another item
  to re-home it.
- Keyboard fans: <kbd>Enter</kbd> adds a sibling, <kbd>Ctrl</kbd>+<kbd>Enter</kbd>
  adds a child, <kbd>Tab</kbd> / <kbd>Shift</kbd>+<kbd>Tab</kbd>
  demote/promote — all without touching the mouse.

## 5. Notes

Click an item to open the details pane (to the side or below the
tree, your choice). Type into **Add note** and submit; earlier notes
are append-only — a log, not a wiki.

## 6. Mark things done

Select an item and press <kbd>Space</kbd>, or use **Mark done** from
the right-click menu. The item stays in the tree, marked done, so you
can see what got finished.

## 7. Pair it with an agent

The desktop app has no chat built in, but it doesn't need one: point
Copilot, Claude Code, Codex, or the CLI at the *same* `.noggin.yaml`
file (via the agent plugin or `noggin-mcp`) and the desktop window
updates live — it watches the file. Handy as a permanently-open "what
am I doing" view while an agent drives the changes.

## What you've learned

- Open multiple noggins at once in stackable collapsible panes — each
  pane can be expanded, collapsed, resized, or closed independently.
- The stackable panes, Browse modal, tree, and details pane behave just
  like the Copilot plugin canvas, because they're the same components.
- It's as much a viewer as an editor: leave it open and watch changes
  land from an agent or the CLI in real time.

## Next

- [Agent quickstart](../agent/) — pair the desktop app with an agent
  and the Copilot plugin canvas.
- [CLI reference](../../cli/) — every verb, every flag.
- [Verb demo](../../demo/) — the JSON shape of every verb response.
