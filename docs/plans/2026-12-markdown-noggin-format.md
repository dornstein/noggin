---
title: Markdown noggin format (draft)
slug: "markdown-format/"
---

# Markdown noggin format

> **Draft specification.** Companion to
> [`2026-12-markdown-plan-noggins.md`](2026-12-markdown-plan-noggins.md).
> Once implemented, this document is intended to become the official
> format guide under `docs/site/pages/markdown-format.md`.

A Markdown file can **be** a live noggin. You keep writing a normal
Markdown plan — frontmatter, narrative sections (`## Why`, `## Goals`,
`## Decisions`, `## Risks`), tables, code blocks, appendices — and
decorate your work headings with noggin's state marks plus a small set
of HTML comments (`<!-- noggin … -->`) and one `<!-- noggin:meta -->`
anchor block so noggin's `file://` provider, UI, CLI, and agent tools
can read and update the work items directly in place.

Everything noggin adds to the file is either:

- **Visible, natural Markdown** that makes the plan better to read
  (status marks on work headings, clean prose descriptions, clickable
  link headings), or
- **HTML comments** (`<!-- noggin … -->`) that vanish completely in
  GitHub and VS Code Markdown preview and stay dimmed in code editors.

See [`2026-12-agent-co-maintenance.noggin-example.md`](2026-12-agent-co-maintenance.noggin-example.md)
for a full real-world plan using this format.

---

## Part 1 — Reading and editing a Markdown noggin

### What you'll see in the file

A Markdown noggin needs **no enclosing wrapper tags** — state-marked
headings can live under `## Phases`, `## Open questions`, or any
section of the plan, anchored by one `<!-- noggin:meta -->` comment
block. All structured data for an item — its key, audit attributes
(`createdAt`, `createdBy`, `lastChangedBy`, `lastChangedAt`),
prerequisites (`after`), and full structured `history[]` log (including
prose `kind: note` entries) — sits in one YAML `<!-- noggin … -->`
comment directly under its heading, leaving everything below it as pure
Markdown prose:

```markdown
## Why
Normal prose — noggin never touches sections without state-marked headings.

## Phases

### ✓ Phase 0: Spike what the Copilot runtime supports
<!-- noggin
key: i-20261205-000702-4e47e2
createdAt: 2026-12-05T00:07:02Z
createdBy: user
lastChangedBy: agent:copilot/510c539e
lastChangedAt: 2026-12-05T00:42:21Z
history:
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:09:16.470Z, by: agent:copilot/510c539e, kind: status, from: pending, to: in_progress }
  - timestamp: 2026-12-05T00:33:36.004Z
    by: agent:copilot/510c539e
    kind: note
    text: |
      Hooks, MCP switch-off, and subagent tools all work.
  - { timestamp: 2026-12-05T00:33:36.050Z, by: agent:copilot/510c539e, kind: status, from: in_progress, to: done }
-->

Verify what the Copilot SDK extension runtime exposes before writing
production hook code.

#### ✓ Confirm hooks registered by the extension fire <a id="i-20261205-000724-c8afed"></a>
<!-- noggin
key: i-20261205-000724-c8afed
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/510c539e
lastChangedAt: 2026-12-05T01:40:12Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T01:40:12Z, by: agent:copilot/510c539e, kind: status, from: pending, to: done }
  - { timestamp: 2026-12-05T15:15:00Z, by: user, kind: linked, parentKey: i-20261205-000702-57d3cd }
-->

Confirmed: `onSessionStart`, `onUserPromptSubmitted`, and `onPostToolUse`
all fire in VS Code.

### ◑ Phase 1: Record who last changed each item
<!-- noggin
key: i-20261205-000702-57d3cd
createdAt: 2026-12-05T00:07:02Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-07T09:10:00Z
history:
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: created }
  - { timestamp: 2026-12-07T09:10:00Z, by: user, kind: status, from: pending, to: in_progress }
-->

Every mutating verb requires `by` and stamps `lastChangedBy`/`lastChangedAt`.

#### ⊖ Every caller fills in `by`
<!-- noggin
key: i-20261205-000724-50e5fc
after: [i-20261205-000724-32daae]
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T12:00:00Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T12:00:00Z, by: user, kind: prerequisites, added: [i-20261205-000724-32daae] }
-->

Wire CLI, MCP, RPC client, desktop app, and docs playground wrappers.

#### ↗ [Confirm hooks registered by the extension fire](#i-20261205-000724-c8afed)
<!-- noggin { link: i-20261205-151500-77aa00, createdAt: 2026-12-05T15:15:00Z } -->

<!-- noggin:meta
schemaVersion: 1
baseLevel: 3
collaborators:
  - id: user
    color: 0
    icon: account
    firstSeenAt: 2026-12-05T00:07:02Z
    lastSeenAt: 2026-12-07T09:10:00Z
-->

## Risks
More normal prose — untouched by noggin.

## Open questions

### ○ Decide reminders for hookless hosts
<!-- noggin { key: i-20261207-120000-aa99bb, createdAt: 2026-12-07T12:00:00Z, createdBy: user, lastChangedBy: user, lastChangedAt: 2026-12-07T12:00:00Z, history: [{ timestamp: 2026-12-07T12:00:00Z, by: user, kind: created }] } -->

Items can live in other sections of the same plan too.
```

Each decoration has one job:

| Decoration | What it means | Visible in preview? |
|---|---|---|
| `### ◑ Title` | A noggin **item**. The heading depth gives its place in the tree; the prefix glyph is its state (`○ ◑ ⊖ ⦷ ✓`). | Yes — clean heading with state mark |
| `<!-- noggin … -->` | All structured data for the node in canonical YAML (`key`, `createdAt`, `createdBy`, `lastChangedBy`, `lastChangedAt`, `after`, `paused`, `status`, `parent`, and `history`), always starting at column 0 directly beneath the heading — compact flow YAML for Links or single-entry items, block YAML when `history` grows or holds multi-line notes. | No |
| `<a id="i-…"></a>` on a heading | **Lazy anchor** — appended to a heading *only* when a Link points to that item, so clicking `#i-…` jumps straight to that heading even if it is renamed. | No (empty 0×0 anchor) |
| Prose after the comment | The item's mutable `description` (paragraphs, lists, tables, code blocks, and deeper unmarked subheadings). | Yes — normal Markdown |
| `#### ↗ [Title](#i-…)` | A **link** to another item in the noggin, followed by `<!-- noggin { link: …, createdAt: … } -->`. | Yes — clickable heading link |
| `<!-- noggin:meta … -->` | Marks the file as a Markdown noggin, sets the default insertion spot for new top-level items, and stores `schemaVersion`, `baseLevel`, `instructions`, `collaborators`, and `deleted`. | No |

### What you can safely edit by hand

Because a plan is a real Markdown file, humans can edit it directly in
any editor while noggin watches the file:

- **Edit narrative sections freely.** Sections without state-marked
  headings (`## Why`, `## Goals`, `## Risks`, frontmatter) are never
  modified by noggin. (Just avoid starting a casual non-noggin heading
  with one of the five state marks `○ ◑ ⊖ ⦷ ✓`.)
- **Edit item titles and descriptions freely.** Everything after an
  item's `<!-- noggin … -->` comment is pure `description` prose —
  rewrite paragraphs, tables, code blocks, or add strictly deeper
  unmarked subheadings (`#### Acceptance criteria` under a `###` item),
  and noggin picks up the change on reload.
- **Flip state marks by hand.** Changing `○` → `◑` → `✓` on a heading
  updates the item's status. (Setting `⦷` pauses it; removing `⦷`
  resumes it.)
- **Add a new item without inventing a key.** Type a bare state-marked
  heading like `#### ○ Add Windows lock tests` and prose beneath it.
  Noggin parses it immediately and writes a permanent `<!-- noggin … -->`
  comment on the next save.
- **Reorder or move an item by cut-and-paste.** Select the heading
  *together with* its next-line `<!-- noggin … -->` comment and
  description prose, and move them as a unit. Its stable `key`, audit
  attributes, prerequisites, `history`, and links stay intact.
- **Leave alone:** Don't duplicate a `key` across two items, don't
  strip `<a id="…"></a>` from a linked target heading, and avoid
  hand-editing `<!-- noggin:meta -->` unless you're fixing a merge
  conflict.

---

## Part 2 — Formal specification

### 1. Content sniffing and format dispatch

The `file://` provider opens both YAML and Markdown noggins without
requiring a separate URI scheme. Format selection is **content-first**:

1. **Existing non-empty file:**
   - Scan lines top-to-bottom while tracking Markdown fenced code blocks
     (three or more backticks ```` ``` ```` or tildes `~~~` at column
     0–3).
   - If a column-0 opening line matching `^<!--\s*noggin:meta\s*$` is
     followed later by a column-0 closing `-->` line (outside fenced
     code blocks) → **Markdown format**.
   - Otherwise, attempt to parse the file as a YAML noggin document
     (`fromYaml`). If valid → **YAML format**.
   - Otherwise → fail with `NogginError` code `'not-a-noggin'`. (An
     ordinary `.md` file without `<!-- noggin:meta` is never treated as
     a noggin and never modified.)
2. **Non-existent or 0-byte file:**
   - If the caller passed an explicit `opts.format` (`'markdown' | 'yaml'`),
     use it.
   - Otherwise, if the path ends in `.md` or `.markdown` (case-insensitive),
     initialize as **Markdown** (scaffolding a minimal
     `<!-- noggin:meta ... -->` block); otherwise initialize as **YAML**.

**Why column 0 matters:** A YAML noggin's notes may literally discuss
`<!-- noggin:meta`, but YAML note content is always indented beneath
`items:`. Requiring column-0 markers outside fenced code blocks guarantees
a YAML noggin is never mis-sniffed as Markdown.

### 2. State marks and status resolution

Item headings use the same five Unicode marks as the
[text tree format](text-format.md):

| Mark | Unicode | Visual state | Resolved `(status, paused)` on parse |
|---|---|---|---|
| `✓` | `U+2713` | done | `status: 'done'`, `paused: undefined` |
| `⦷` | `U+29B7` | paused | `paused: true`, `status: meta.status ?? 'pending'` |
| `◑` | `U+25D1` | in progress | `status: 'in_progress'`, `paused: undefined` |
| `⊖` | `U+2296` | waiting | `status: 'pending'`, `paused: undefined` |
| `○` | `U+25CB` | ready | `status: 'pending'`, `paused: undefined` |

Rules:

- **Precedence on write** matches the engine's `STATE_MARKS`: done (`✓`),
  paused (`⦷`), in progress (`◑`), waiting (`⊖`, when `status === 'pending'`
  and at least one `after` target is not `done`), ready (`○`).
- **Paused underlying status:** Because `⦷` alone cannot distinguish a
  paused `pending` item from a paused `in_progress` item, the writer
  emits `paused: true` and, when `status === 'in_progress'`, also emits
  `status: in_progress` in the item's `<!-- noggin … -->` YAML comment.
  On parse, the visible heading glyph always wins for `done` /
  `in_progress` / `pending` / `paused` when a human edits the glyph
  directly; `meta.status` breaks the tie only when the heading glyph is
  `⦷`.
- **Waiting (`⊖`) is derived:** On parse, `⊖` maps to `status: 'pending'`.
  Whether the item is actually waiting is computed from its `after`
  prerequisites, and the writer updates `○` ↔ `⊖` whenever prerequisite
  states change.

### 3. Grammar (EBNF)

```ebnf
Document       ::= (ProseBlock | Entry)* DocMetaBlock (ProseBlock | Entry)*
ProseBlock     ::= Any non-Entry Markdown lines (including frontmatter and unmarked headings; never modified)

Entry          ::= Item | Link

Item           ::= ItemHeading NodeDataBlock? Description?
ItemHeading    ::= Hashes SP StateMark SP Title (SP LazyAnchor)? NL
LazyAnchor     ::= "<a id=\"" Key "\"></a>"

Link           ::= LinkHeading NodeDataBlock?
LinkHeading    ::= Hashes SP "↗" SP "[" LinkLabel "](#" Key ")" NL

NodeDataBlock  ::= InlineNodeData | MultilineNodeData
InlineNodeData ::= "<!--" SP "noggin" SP EscapedYamlFlow SP "-->" NL
MultilineNodeData ::= "<!--" SP* "noggin" NL EscapedYamlBlock "-->" NL

Description    ::= DescLine+                    (* raw Markdown; stops before DocMetaBlock, next Entry heading, or an unmarked heading with level <= ItemHeading.level *)

DocMetaBlock   ::= "<!--" SP* "noggin:meta" NL EscapedYamlBlock "-->" NL

Hashes         ::= "#" | "##" | "###" | "####" | "#####" | "######"
StateMark      ::= "✓" | "⦷" | "◑" | "⊖" | "○"
Title          ::= [^#xA]*                      (* trimmed of trailing whitespace; excludes trailing LazyAnchor *)
LinkLabel      ::= [^\]#xA]*
Key            ::= [a-z] [a-z0-9]* ("-" [a-z0-9]+)*
EscapedYamlFlow  ::= Single-line YAML mapping (flow syntax `{ ... }`), comment-escaped (Section 6)
EscapedYamlBlock ::= Multi-line YAML mapping, comment-escaped (Section 6)
SP             ::= " "
NL             ::= "\r\n" | "\n"
```

### 4. Tree reconstruction and depth clamping

1. **`baseLevel`** is the Markdown heading level (`2`–`6`) of top-level
   noggin entries (`parentKey: null`).
   - Stored in `<!-- noggin:meta -->` as `baseLevel` once written.
   - If omitted, inferred as `min(6, lastUnmarkedHeadingLevelBeforeDocMeta + 1)`,
     or `2` if no heading precedes `<!-- noggin:meta -->`, or the level
     of the first entry in the file.
2. **Parent resolution:** While scanning the file in document order
   (tracking fenced code blocks so example headings inside code fences
   are ignored), maintain a stack of open ancestor items `(level, key)`:
   - When an **unmarked heading** appears with `level <= stack.top.level`,
     it ends the current item's `Description` and pops the stack while
     `stack.top.level >= level`. This ensures items placed in a later
     section (e.g. `## Open questions` after `## Phases`) do not nest
     under items from the earlier section.
   - When an **unmarked heading** appears with `level > currentItem.level`,
     it remains ordinary prose inside the current item's `Description`.
   - When an **`Entry`** appears:
     - If its `NodeDataBlock` contains `parent: <parentKey>`, use that
       `parentKey` directly (validating that `<parentKey>` refers to a
       real item, not a link, and is not a descendant of this entry).
     - Otherwise, let `level = Hashes.length`. Pop the stack while
       `stack.top.level >= level`. The new entry's `parentKey` is
       `stack.top.key` if the stack is non-empty, else `null`.
     - If the entry is an `Item` (not a `Link`), push `(level, entry.key)`
       onto the stack.
3. **Depth clamping on write:** An entry at tree depth `d` (0-based from
   top level) writes `min(6, baseLevel + d)` `#` characters. Whenever
   `baseLevel + d > 6`, the writer emits `parent: <parentKey>` in the
   entry's `NodeDataBlock` so deeper nesting round-trips losslessly.
   When `baseLevel + d <= 6`, `parent` is omitted.
4. **Default insertion spot for top-level adds:** An `add` with no
   `before`/`after`/`into` placement inserts immediately before
   `<!-- noggin:meta -->` (so placing `<!-- noggin:meta -->` at the
   bottom of `## Phases` or at EOF controls where new top-level items
   appear, for both empty and non-empty noggins).
5. **Document `title`:** Read from `<!-- noggin:meta -->`'s `title` if
   present; otherwise falls back to YAML frontmatter `title:` or the
   first `# ` H1 heading in the file.

### 5. Lazy anchors, links, and keys

- **Lazy `<a id>` invariant:**
  - Every `Item` ALWAYS declares `key: <key>` inside its column-0
    `NodeDataBlock` (`<!-- noggin … -->`). Starting the comment at
    column 0 ensures CommonMark treats it as a Type-2 HTML block so
    blank lines inside multi-paragraph notes never break out of the
    comment.
  - An `Item` whose key appears as `linkTo` on at least one `Link` in
    the document ALSO carries a trailing `LazyAnchor` (`<a id="<key>"></a>`)
    at the end of its `ItemHeading` (invisible in preview, zero extra
    `<p>` margin, scrolls directly to the heading).
  - An `Item` with no incoming `Link`s omits `LazyAnchor`.
  - On parse, `LazyAnchor` is stripped from `Title`; if both `LazyAnchor`
    and `key:` are present and disagree, parsing fails with
    `invalid-markdown-noggin`.
- **Link invariants:**
  - A `Link` never carries `LazyAnchor`, `description`, `history`, `after`,
    `createdBy`, `lastChangedBy`, or `lastChangedAt` (matching
    `assertLinkShape` in the engine).
  - Its `linkTo` comes solely from `](#<targetKey>)` on `LinkHeading`.
  - Its own `key` comes from `link: <linkKey>` in its `NodeDataBlock`.
  - The `[LinkLabel]` text is display-only; on write, the provider
    refreshes it to match the target item's current `title`.
- **Hand-authored bare entries:**
  - An `ItemHeading` or `LinkHeading` with no `NodeDataBlock` is valid
    input on load. The parser assigns a deterministic temporary key (and
    `history: []` for bare items) for read-only inspection and mints a
    permanent `i-…` key on the next mutating `transact` that writes that
    entry.
- **Duplicate keys:** If two entries declare the same `key`, parsing
  fails with `NogginError` code `'duplicate-key'` (including line
  numbers) rather than silently merging or dropping an item.

### 6. YAML schemas and HTML-comment escaping

#### Item `<!-- noggin … -->` YAML schema

Node YAML uses the **exact field names** of
[`noggin.schema.json`](../../engine/noggin.schema.json) (`Item` and
`HistoryEntry`), so `history` passes directly through the engine's
`normalizeItemHistory` (which also transparently lifts legacy `notes:`
if encountered):

| Key | Type | Notes |
|---|---|---|
| `key` | `Key` | Required on written items (`^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$`) |
| `createdAt` | RFC 3339 timestamp | Optional creation timestamp |
| `createdBy` | string | Optional creator attribution (`by` passed to `add`) |
| `lastChangedBy` | string | Optional most recent changer attribution |
| `lastChangedAt` | RFC 3339 timestamp | Optional most recent change timestamp |
| `after` | `Key[]` | Optional prerequisite item keys (omitted when empty) |
| `paused` | `true` | Present only while paused |
| `status` | `'in_progress'` | Present only when `paused: true` and underlying status is `'in_progress'` |
| `parent` | `Key` | Present only when heading depth clamped at `######` |
| `history` | `HistoryEntry[]` | Append-only structured audit and note log (defaults to `[]` if omitted on hand-authored items) |

Supported `HistoryEntry` objects inside `history` (each requires
`timestamp` and `kind`, with optional `by`):

| `kind` | Additional fields |
|---|---|
| `created` | *(none)* |
| `note` | `text: string` (Markdown prose) |
| `status` | `from?: ItemStatus`, `to: ItemStatus` |
| `paused` | `paused: boolean` |
| `renamed` | `from: string`, `to: string` |
| `moved` | `fromParentKey: Key \| null`, `toParentKey: Key \| null`, `fromPosition?: number`, `toPosition?: number` |
| `prerequisites` | `added?: Key[]`, `removed?: Key[]` |
| `linked` | `parentKey: Key \| null` |
| `unlinked` | `parentKey: Key \| null` |
| `deleted` | *(none)* |
| `restored` | *(none)* |
| `description` *(planned with Phase 1)* | *(none — records that `by` edited `description` at `timestamp`)* |

Writer formatting convention:
- When `history` is empty (or contains only a single short flow entry
  with no multi-line text), emit compact single-line flow YAML:
  `<!-- noggin { key: i-…, createdAt: …, createdBy: …, lastChangedBy: …, lastChangedAt: …, history: [{ timestamp: …, by: …, kind: created }] } -->`.
- Otherwise, emit readable multi-line block YAML, keeping short audit
  entries as one-line flow mappings and using `|` block scalars for
  multi-line `kind: note` entries:
  ```markdown
  <!-- noggin
  key: i-20261205-000702-4e47e2
  createdAt: 2026-12-05T00:07:02Z
  createdBy: user
  lastChangedBy: agent:copilot/510c539e
  lastChangedAt: 2026-12-05T00:42:21Z
  history:
    - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: created }
    - { timestamp: 2026-12-05T00:09:16.470Z, by: agent:copilot/510c539e, kind: status, from: pending, to: in_progress }
    - timestamp: 2026-12-05T00:33:36.004Z
      by: agent:copilot/510c539e
      kind: note
      text: |
        Multi-line Markdown note.

        Blank lines inside a note stay safely inside the column-0 comment.
    - { timestamp: 2026-12-05T00:33:36.050Z, by: agent:copilot/510c539e, kind: status, from: in_progress, to: done }
  -->
  ```
- On parse, any valid YAML mapping (flow or block) is accepted for any
  Item or Link, and `history` is normalized via `normalizeItemHistory`.

#### Link `<!-- noggin … -->` YAML schema

| Key | Type | Notes |
|---|---|---|
| `link` | `Key` | The link entry's own key |
| `createdAt` | RFC 3339 timestamp | Optional link creation timestamp |
| `parent` | `Key` | Present only when heading depth clamped at `######` |

#### Document `<!-- noggin:meta -->` YAML schema

Exactly one `DocMetaBlock` anchors the Markdown noggin (typically placed
at the end of the main work section, such as `## Phases`, or at the end
of the file). Its YAML body carries document-level fields:

```yaml
schemaVersion: 1
baseLevel: 3
instructions: |
  Keep follow-ups under the phase they belong to.
collaborators:
  - id: user
    color: 0
    icon: account
    firstSeenAt: 2026-12-05T00:07:02Z
    lastSeenAt: 2026-12-07T09:10:00Z
deleted: []
```

Empty optional fields (`title`, `instructions`, `collaborators`,
`deleted`) are omitted. Every entry in `deleted` is a full `Item`
tombstone (including its `history` with trailing `kind: deleted`).

#### HTML-comment-safe escaping bijection

Because HTML comments terminate at the first literal `-->`, raw YAML
inside `NodeDataBlock` and `DocMetaBlock` MUST NOT contain `-->`. The
codec applies a lossless bijection to every YAML comment payload (after
YAML stringify on write; before YAML parse on read):

- **Encode:** replace every match of `/--(\\*)>/g` with `--\$1>`
  - `-->` becomes `--\>`
  - `--\>` becomes `--\\>`
  - `--\\>` becomes `--\\\>`
- **Decode:** replace every match of `/--\\(\\*)>/g` with `--$1>`

Properties:
- Encoded output can never contain `-->`.
- Bijective and lossless over every possible Unicode string.
- Leaves `---` (horizontal rules / YAML delimiters), `->`, `→`, and all
  ordinary prose completely untouched.

### 7. Surgical range-patching invariants

To preserve human formatting and produce clean git diffs, the Markdown
serializer MUST patch existing files surgically rather than re-emitting
the whole document:

1. **Preserve every `ProseBlock` byte-for-byte**, including line endings
   (`\r\n` vs `\n`), frontmatter, non-noggin sections, and trailing
   whitespace.
2. **Track three per-entry spans on parse:** `headingSpan`, `nogginSpan`,
   `descriptionSpan` (comprising `fullSpan`), plus `docMetaSpan`.
3. **Splice only changed spans** (in descending offset order so earlier
   offsets stay valid):
   - Updating `status`, `paused`, or `title` rewrites `headingSpan` and
     `nogginSpan` (`lastChanged*` + appended `status`/`paused`/`renamed`
     history entry), leaving `descriptionSpan` untouched.
   - Appending a `note` or editing `after` prerequisites rewrites only
     `nogginSpan`.
   - Updating `description` rewrites only `descriptionSpan` and
     `nogginSpan` (`lastChanged*` + `description` history entry).
   - Adding or deleting a `Link` inserts/removes the link's `fullSpan`,
     updates the target item's `nogginSpan` (`linked`/`unlinked` history
     entry + `lastChanged*`), and updates the target item's `headingSpan`
     if its incoming link count crossed `0 ↔ 1` (lazy anchor transition).
   - Moving an entry lifts its exact `fullSpan` text (adjusting its
     heading `#` count, `parent`, `lastChanged*`, and appended `moved`
     history entry) and inserts it at the target position.
4. **Never write on parse failure.** If a hand-edited file fails to
   parse, `transact` throws a `NogginError` with the line number and
   leaves the file on disk untouched.

### 8. Error codes

| Code | When thrown |
|---|---|
| `not-a-noggin` | Existing non-empty file has neither a column-0 `<!-- noggin:meta` block nor a valid YAML noggin document |
| `invalid-markdown-noggin` | Malformed structure (e.g., unclosed or multiple `<!-- noggin:meta` blocks, invalid YAML in a `<!-- noggin … -->` or `<!-- noggin:meta -->` comment, mismatched `LazyAnchor` id vs `key`) |
| `invalid-history` | Malformed `HistoryEntry` inside `history` (unknown `kind`, missing required fields, or invalid RFC 3339 timestamp) |
| `duplicate-key` | Two entries in the file declare the same `key` |
| `invalid-parent` | A `parent` key references a missing item, a link, or creates a cycle |
