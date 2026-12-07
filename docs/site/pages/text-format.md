---
title: Text tree format
slug: "text-format/"
---

# Text tree format

Agents read a noggin as a compact text tree, not JSON. The MCP
server, the Copilot extension's tools, and the CLI's human output all
write it, using the engine's [text format functions](../api/text-format/).

```text
- 1 ◑ Ship text results [i-20261205-142652-5bbd21]
  - prerequisites:
    - 2 ✓ Lock the grammar [i-20261205-145257-00b122]
  - notes:
    - 2026-12-05T14:26:52.000Z
      Measured noggin_show at 53 KB.
      Most of it was notes.
  - 1.1 ○ Write the formatter [i-20261205-150102-0a1b2c]
  - 1.2 ⊖ Docs page [i-20261205-150311-9f8e7d]
    - prerequisites:
      - 1.1 ○ Write the formatter [i-20261205-150102-0a1b2c]
  - 1.3 ✓ Lock the grammar [i-20261205-151500-77aa00 → i-20261205-145257-00b122]
- 2 ✓ Lock the grammar [i-20261205-145257-00b122]
```

Each row is an item: its path, its state mark, its title, and its key
in brackets. Children are indented two spaces under their parent. An
empty noggin is an empty result.

## State marks

| Mark | State | Meaning |
|---|---|---|
| `○` | ready | not started, nothing in the way |
| `⊖` | waiting | not started, and a prerequisite isn't done |
| `◑` | in progress | started |
| `⦷` | paused | set aside; not done |
| `✓` | done | finished |

The first that applies wins: done, paused, in progress, waiting, ready.
The same marks, in the same colors, show the state in the noggin UI.

## Links

A link row shows the linked item's state and title, and its brackets
hold two keys: the link's own key, an arrow, and the linked item's
key (`[i-…151500-77aa00 → i-…145257-00b122]`). A link never has
prerequisites, notes, or children; they belong to the linked item,
where it lives.

## Grammar

```ebnf
Tree        ::= Entry(0)*
Entry(d)    ::= Item(d) | Link(d)
Item(d)     ::= Row(d) Prereqs(d+1)? Notes(d+1)? Entry(d+1)*
Row(d)      ::= I(d) "- " (Path SP)? StateMark SP Title SP "[" Key "]" NL
Link(d)     ::= I(d) "- " (Path SP)? StateMark SP Title SP "[" Key SP "→" SP Key "]" NL
Prereqs(d)  ::= I(d) "- prerequisites:" NL Row(d+1)+
Notes(d)    ::= I(d) "- notes:" NL Note(d+1)+
Note(d)     ::= I(d) "- " Timestamp (SP "(" Actor ")")? NL NoteLine(d+1)*
History(d)  ::= I(d) "- history:" NL HistLine(d+1)+
HistLine(d) ::= I(d) "- " Timestamp (SP "(" Actor ")")? SP Summary NL NoteLine(d+1)*
NoteLine(d) ::= (I(d) Line)? NL
StateMark   ::= "✓" | "⦷" | "◑" | "⊖" | "○"
Title       ::= [^#xA]*
Key         ::= [a-z0-9]+ ("-" [a-z0-9]+)*
Path        ::= Number ("." Number)*
Number      ::= [1-9] [0-9]*
Timestamp   ::= an RFC 3339 date-time
Line        ::= [^#xA]+
```

- `I(d)` is `2·d` spaces; `SP` is one space; `NL` is a line feed.
- A title runs from after the state mark to the last `" ["` on the
  row, so a title may itself contain brackets. Titles are always one
  line (the engine refuses a title with a line break), and may be
  empty.
- Paths are optional on any row. The engine's formatter always writes
  them; other writers may leave them out.
- Note lines sit two levels deeper than the `- notes:` bullet, so a
  note line that starts with `- ` can't be mistaken for a child item,
  whose row sits one level deeper than its parent and starts with a
  path or a state mark. An empty line inside a note is written as an
  empty line.
- Every note has a timestamp; the engine refuses a note without one.
- Keys are lowercase kebab-case; the engine refuses any other key.

## What each tool returns

| Tool | Result |
|---|---|
| `show` | the tree (or the requested part of it); prose notes with `withNotes`, full structured history with `withHistory` |
| `add`, `edit`, `done`, `note`, `move`, `link` | the changed item as a one-entry tree, without children |
| `delete` | one sentence, e.g. `Deleted 1.2 "Fix parser" and its 3 descendants.` |
| `where` | the noggin's location |
| errors | one line, e.g. `Error (open-descendants): item has open descendants; path="1.2", openCount=3` |

The CLI's `--json` output still uses the
[response envelope](../envelope/).
