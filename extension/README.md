# Noggin

A working-memory tree for in-flight work — your second brain for the
stuff you can't fit in your head.

Add a child when you side-quest or want to remember something
without diving in. Mark it done when it's finished. The whole tree
is always in front of you.

**See it in action:** [live CLI demo](https://dornstein.github.io/noggin/) — every verb side-by-side, human vs JSON output.

```
1 ◑ ship v1 of noggin
  1.1 ✓ build a demo script
  1.2 ✓ create a documentation file
  1.3 ○ perform final testing
  1.4 ○ create a PR
  1.5 ○ complete the PR
```

## What you get

- **Sidebar tree** — every item with its full dotted path
  (e.g. `1.2.3`), a click-to-toggle
  done icon per row, and drag-and-drop reordering that supports
  dropping *on* a parent (becomes child) or *between* siblings (with
  a labeled insertion line so you can see exactly where the drop
  will land).
- **Details pane** — focused item with state-toggle icon, full
  dotted path, inline-editable title, notes (Markdown-rendered)
  with a quick-add affordance, and view-title icons for Add Child /
  Move Up / Move Down / Delete.
- **Status bar item** — left side, showing the open file's friendly
  label. Click to open the noggin view.
- **Commands** — full set under `Noggin: …` in the Command Palette
  (`Add…`, `Show Tree`, `Mark Done`, `Reopen`, `Add Note…`,
  `Retitle…`, `Delete…`, …).
- **Copilot Chat skill** — loaded automatically. The agent knows
  when to add / note / mark done / etc. without configuration. The
  agent can drive noggin in-process via the `#nogginAdd`,
  `#nogginShow` … language model tools, so it never has to spawn a
  CLI.

## Getting started

1. Install the extension from the Marketplace.
2. Open the **Noggin** activity-bar container in the sidebar.
3. Run `Noggin: New…` to create a noggin file, or
   `Noggin: Open Workspace Noggin` to use a `.noggin.yaml` at your
   workspace root.
4. Add an item: run `Noggin: Add…` from the Command Palette.

The noggin file is a small human-readable YAML file. Open it
anytime via `Noggin: Open YAML` to inspect or edit by hand.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `noggin.statusBar.enabled` | `true` | Show the open noggin in the status bar. |

The noggin file path is tracked per-workspace (in workspace state),
set via `Noggin: New…`, `Noggin: Open File…`, or
`Noggin: Open Workspace Noggin`.

## Learn more

- [Full user reference](https://github.com/dornstein/noggin/blob/main/cli/README.md) —
  mental model, path syntax, command reference, file schema.
- [What the agent sees](https://github.com/dornstein/noggin/blob/main/engine/SKILL.md) —
  the skill behavioural protocol.
- [Repo on GitHub](https://github.com/dornstein/noggin) —
  source, issues, contributions.

## License

MIT.
