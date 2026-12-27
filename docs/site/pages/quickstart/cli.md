---
title: Quickstart — CLI
slug: "quickstart/cli/"
---

# Quickstart: CLI

Drive noggin from your terminal — no editor, no agent, just `noggin`
verbs against a YAML file.

## 1. Install

```bash
npm install -g noggin-cli
noggin help

# or, ad-hoc, no install:
npx -y noggin-cli noggin help
```

Runs on Node 22.16+. Driving noggin from an agent instead of a terminal?
Install [`noggin-mcp`](../../mcp/) instead — same engine, wired for
MCP hosts rather than a shell.

## 2. Add your top item

```bash
$ noggin add "ship the redesign"
- 1 ○ ship the redesign [i-20260616-184501-3c9a1e]
```

A single item at path `1`, not started (`○`), with its key in
brackets. Paths are outline numbers: `1` is the
first top-level item, `1.2` is its second child, and so on.

## 3. Capture todos as children

`--into` puts the new item under another one.

```bash
$ noggin add "write the spec" --into 1
$ noggin add "wire up tests" --into 1
$ noggin add "update the README" --into 1
$ noggin show
- 1 ○ ship the redesign [i-20260616-184501-3c9a1e]
  - 1.1 ○ write the spec [i-20260616-184512-7b2f40]
  - 1.2 ○ wire up tests [i-20260616-184644-f04bf5]
  - 1.3 ○ update the README [i-20260616-184650-a81d0c]
```

## 4. Side-quest: add, note, done

A bug derails you. Add it under what you're working on, record what
you find, and close it when you're through.

```bash
$ noggin add "investigate the cache miss" --into 1
$ noggin note 1.4 "looks like the TTL wrap from the timezone bug"
$ noggin done 1.4
$ noggin show
- 1 ○ ship the redesign [i-20260616-184501-3c9a1e]
  - 1.1 ○ write the spec [i-20260616-184512-7b2f40]
  - 1.2 ○ wire up tests [i-20260616-184644-f04bf5]
  - 1.3 ○ update the README [i-20260616-184650-a81d0c]
  - 1.4 ✓ investigate the cache miss [i-20260616-185203-5e6f17]
```

The side-quest item stays in the tree, marked `✓`, with a note
recording what you found (`show --with-notes` lists notes). `show`
with no path prints the whole tree; `show 1` focuses on one item.

## 5. Paths and keys

Paths shift when siblings are added, moved, or deleted. Every item
also has a stable **key** (in brackets at the end of its row), and a
key works anywhere a path does — use it for anything you'll come back
to later:

```bash
$ noggin note i-20260616-184644-f04bf5 "still waiting on review"
```

See the [CLI reference](../../cli/) for the full path syntax.

## 6. Mark things done

```bash
$ noggin done 1.1
- 1.1 ✓ write the spec [i-20260616-184512-7b2f40]
```

`done` closes the item, appends a `closed` note, and prints the
item's row. `edit 1.1 --open` reopens it (and appends `reopened`).

To mark what you're working on, `edit 1.2 --status in-progress`
(`◑` in `show`); several items can be in progress at once. To set
something aside until it's ready, `edit 1.3 --pause` (`⦷`), and
`edit 1.3 --resume` to bring it back.

## 7. Take resumption notes

Before context-switching, leave breadcrumbs:

```bash
$ noggin note 1.2 "left off rewriting the migration on line 142; \
next step: validate the rollback path"
```

Notes are append-only, timestamped, and free-form.

## What you've learned

- `add` to capture, `--into` to put it under another item.
- `show` to see where you are.
- `note` to record state before switching.
- `done` to finish.
- Paths for right now, keys for later.

## Next

- [CLI reference](../../cli/) — every verb, every flag.
- [Verb demo](../../demo/) — see each verb's text output next to its `--json` envelope.
- [Agent quickstart](../agent/) — drive these same verbs by chatting
  with Copilot, Claude Code, etc.
