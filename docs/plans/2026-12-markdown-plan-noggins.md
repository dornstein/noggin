---
title: Plan as Noggin — Markdown-backed noggins and item descriptions
status: proposed
date: 2026-12-07
---

# Plan as Noggin — design doc

As noggin has matured (attribution, layered instructions, Flow/Pulse/Markdown
views, multi-noggin support), a clear product tension has emerged: a
noggin now captures a higher-fidelity picture of in-flight work than a
static Markdown plan, yet people and teams still author, review, and
version **plans as plain `.md` files**. Maintaining both a plan `.md`
(with `## Phases`, `## Open questions`, etc.) and a separate
`.noggin.yaml` forces either drift or duplicate bookkeeping.

This plan resolves that tension **without** asking anyone to abandon
Markdown plans for YAML. Instead, it adds a first-class mutable
`description` field to items across the engine and teaches the existing
`file://` provider to open, watch, and surgically patch **Markdown plan
files** decorated with a small, deterministic, human-friendly set of
noggin markers.

## Companion documents

- **Format specification (draft official docs):**
  [`2026-12-markdown-noggin-format.md`](2026-12-markdown-noggin-format.md) —
  explains the Markdown format for both human readers/editors and parser
  implementers, including the complete EBNF grammar and round-trip rules.
  Intended to graduate into `docs/site/pages/markdown-format.md` when
  this plan ships.
- **Woven real-world example:**
  [`2026-12-agent-co-maintenance.noggin-example.md`](2026-12-agent-co-maintenance.noggin-example.md) —
  [`2026-12-agent-co-maintenance.md`](2026-12-agent-co-maintenance.md)
  with real items, audit attributes, structured `history[]` entries,
  prerequisites, links, and paused follow-ups woven into `## Phases`
  and `## Open questions` according to the spec.

## Why

A typical engineering plan mixes two kinds of content with very
different lifecycles:

- **Curated design prose** (*Why, Goals, Non-goals, Architecture
  decisions, Risks, Appendices, and per-phase specs*) — rewritten in
  place, read top-to-bottom, reviewed as a Markdown diff in PRs.
- **Live execution state** (*Phases, steps, status `○ ◑ ⊖ ⦷ ✓`,
  prerequisites, links, discovered side-quests, timestamped progress and
  handoff notes, attribution, and multi-session activity*) — mutates
  constantly and benefits from noggin's Tree, Flow, Pulse, and Markdown
  views.

Forcing plans into `.noggin.yaml` isn't viable: people expect to author
and review plans as normal `.md` files in VS Code and GitHub. Conversely,
hand-maintaining execution state inside plain Markdown prose breaks down
as soon as work starts.

With multi-noggin support coming to hosts, a workspace can hold its
general working-memory `.noggin.yaml` *and* open individual `.md` plan
files as live noggins — one source of truth per plan, readable in GitHub
preview, directly editable in any text editor, and fully driveable by
noggin verbs and UIs.

## Goals

1. **Markdown plans remain first-class Markdown.** Opening a decorated
   plan in GitHub or VS Code Markdown preview looks like a clean,
   ordinary plan with status marks on its work headings. Raw `.md` edit
   mode stays legible and low-noise.
2. **Lossless round-tripping for the entire noggin data model.** Every
   field in `NogginDocument` (`title`, `instructions`, `collaborators`,
   `deleted`, `items` including `key`, `status`, `paused`, `description`,
   `history[]` across all structured `HistoryKind` entries, `after`,
   `linkTo`, `createdAt`, `createdBy`, `lastChangedBy`, `lastChangedAt`)
   survives load → mutate → save without silent data loss.
3. **Deterministic parsing and surgical writes.** Every decoration has
   one unambiguous, machine-parseable representation (no fragile slug
   guessing or prose-collision heuristics). Writes patch only the spans
   that changed, leaving unrelated prose byte-for-byte intact.
4. **Zero new URI scheme.** `file://` handles both YAML and Markdown
   noggins automatically via content sniffing, sharing locking,
   watching, polling, and atomic temp-file writes.
5. **First-class mutable prose (`description`) across all providers.**
   Curated item prose isn't a Markdown-only hack — it becomes an
   optional `description?: string` field on `Item` everywhere.

## Non-goals

- **Visible `<details>` history/notes in Markdown preview** in v1.
  Structured `history[]` (including prose `kind: note` entries) stays in
  hidden YAML comments directly under each heading so plan prose remains
  pure; visible note rendering can be revisited once real usage shows
  demand.
- **Managed human-readable prerequisite prose** (e.g., auto-generated
  `> Waiting on: ...` blockquotes). Prerequisites stay in the node's
  YAML comment (`after: [...]`); authors or agents are free to mention
  dependencies in `description` prose when useful.
- **Bidirectional sync between separate `.md` and `.yaml` files.** The
  `.md` file *is* the backing store.

## Decisions

### 1. Add a mutable `description` field to `Item` (engine-wide)

Today an `Item` only has a one-line `title` and an append-only
`history: HistoryEntry[]` log (which holds structured audit events plus
prose `kind: 'note'` entries). That forces curated specifications ("what
this phase does, tables, acceptance criteria") either into a separate
document or into append-only notes that shouldn't be rewritten.

`Item` gains an optional `description?: string` (multi-line Markdown,
omitted when empty):

- **Engine:** `description` added to `Item`, `EditOptions`, `AddOptions`,
  `AtomicOp` (`set.patch.description`), `validateDocument`,
  `normalizeDocument`, `documentsEqual`, `diffDocuments`,
  `noggin.schema.json`, and YAML/JSON serializers. `HistoryKind` gains
  `'description'` (`{ timestamp, by?, kind: 'description' }`) so
  description edits are audited in `history[]` and stamp
  `lastChangedBy`/`lastChangedAt` without duplicating full multi-paragraph
  prose into `history[]`.
- **Text tree format (`show`):** `show` stays compact by default (no
  descriptions in tree rows, matching `withNotes` / `withHistory`); an
  explicit option can return descriptions when requested.
- **UI & Markdown view:** `NogginDetails` gains an editable Markdown
  Description card above Notes/History (using `NogginNoteEditor`); the
  read-only `NogginMarkdown` view and `formatNogginMarkdown` render
  `description` directly under each item heading before `kind: 'note'`
  entries (remaining visible even when the Notes toggle is off).

Schema v1 is still unreleased, so `description` is added in place with
no `SCHEMA_VERSION` bump.

### 2. Dispatch inside `file://` via content sniffing

[`openNoggin`](../../engine/noggin-api.mjs) dispatches by URI scheme,
and [`fileProvider`](../../engine/providers/file.mjs) already owns
cross-process `.lock` handling, `fs.watch`, mtime polling, atomic
temp-file writes, and Windows URI resolution.

Rather than inventing a second `md://` scheme or trusting file
extensions alone, `fileProvider` selects its format codec by **content
sniffing**:

- **Existing non-empty file:**
  1. Scan for a **column-0** `<!-- noggin:meta` … `-->` block outside
     fenced code blocks → **Markdown codec**. (Requiring column 0
     prevents a YAML noggin whose indented note text mentions
     `<!-- noggin:meta` from being misclassified, and works even when
     a Markdown noggin currently has zero items.)
  2. Otherwise attempt YAML noggin parse (`schemaVersion` / valid YAML
     document) → **YAML codec**.
  3. Otherwise fail cleanly with `NogginError('not-a-noggin')` so
     ordinary Markdown files like `README.md` are never mutated.
- **Brand-new or 0-byte file** (nothing to sniff yet): check explicit
  `opts.format` (`'yaml' | 'markdown'`), falling back to file extension
  (`.md` / `.markdown` scaffolds a starter `<!-- noggin:meta -->` block;
  anything else scaffolds YAML).

### 3. Unfenced document scanning anchored by `<!-- noggin:meta -->`

Rather than wrapping items in enclosing `<!-- noggin -->` / `<!-- /noggin -->`
markers, noggin scans the Markdown file directly (outside fenced code
blocks) and uses `<!-- noggin:meta ... -->` as its single document
anchor:

- **Items anywhere in the plan:** Any heading beginning with one of
  noggin's five state marks (`○`, `◑`, `⊖`, `⦷`, `✓`) or the link
  prefix (`↗ `) is a noggin entry. Items can live under `## Phases`,
  `## Open questions`, or any section of the plan without extra fence
  comments.
- **Ordinary prose stays untouched:** Every section without state-marked
  headings (frontmatter, `## Why`, `## Goals`, `## Decisions`,
  `## Risks`, appendices) is never rewritten.
- **Clean description boundaries:** All machine data for a node lives in
  one `<!-- noggin … -->` YAML comment immediately below its heading;
  everything after that comment is pure `description` prose, stopping at
  `<!-- noggin:meta -->`, the next noggin entry, or the next unmarked
  heading with `level <= item.level` (e.g., `## Risks` after a `###`
  item). Unmarked subheadings strictly deeper than the item
  (`level > item.level`, e.g., `#### Verification checklist` under a
  `###` item) remain part of its `description`.
- **Default insertion anchor:** A bare `add` (with no `before`/`after`/
  `into`) inserts right before `<!-- noggin:meta -->`, so placing
  `<!-- noggin:meta -->` at the bottom of `## Phases` (or EOF) defines
  where new top-level items land even if other sections also hold items.
- **Document `title`:** Reads `title` from `<!-- noggin:meta -->` if
  present, falling back to YAML frontmatter `title:` or the first `# `
  H1 heading.

### 4. Headings, hierarchy, and depth clamping at `######`

Tree depth maps to Markdown heading depth starting from `baseLevel`
(recorded in `<!-- noggin:meta -->`, e.g. `3` for `###` items under
`## Phases`, or inferred from the heading immediately preceding
`<!-- noggin:meta -->`). Unmarked headings shallower than or equal to
open ancestors pop the ancestor stack so items in later sections (like
`## Open questions`) don't nest under items from an earlier section.

Markdown only has six heading levels (`#`–`######`). When an item sits
deeper than `######`:

- Its heading clamps at `######`.
- Its `<!-- noggin … -->` YAML comment carries `parent: <parentKey>` to
  preserve exact parentage losslessly.
- Normal items whose heading level already determines their parent omit
  `parent`.

This keeps the Markdown valid in every renderer while never capping tree
depth in the engine, Tree UI, or `copy`.

### 5. Unified next-line YAML node block, Lazy `<a id>` anchors, and comment-only prerequisites

All structured data for a node — using the **exact canonical field
names** from [`noggin.schema.json`](../../engine/noggin.schema.json)
(`key`, `createdAt`, `createdBy`, `lastChangedBy`, `lastChangedAt`,
`after`, `paused`, `status`, `parent`, and `history`) — lives in **one
single `<!-- noggin … -->` YAML comment immediately beneath its
heading**, starting at column 0:

- **Minimal / empty history** (compact single-line flow YAML, e.g., Links
  or legacy items with `history: []`):
  ```markdown
  #### ↗ [Confirm hooks registered by the extension fire](#i-20261205-000724-c8afed)
  <!-- noggin { link: i-20261205-151500-77aa00, createdAt: 2026-12-05T15:15:00Z } -->
  ```
- **Standard item with `history[]`** (block YAML directly under the
  heading, with one-line flow mappings for compact audit events and `|`
  block scalars for multi-line `kind: note` entries):
  ```markdown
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
        Hooks, MCP switch-off and subagent tools all work.
    - { timestamp: 2026-12-05T00:33:36.050Z, by: agent:copilot/510c539e, kind: status, from: in_progress, to: done }
  -->
  ```

Putting all structured node data directly under the heading in one
canonical YAML comment eliminates custom `key=val` micro-parsing, lets
the Markdown serializer hand `history` straight to `normalizeItemHistory`
with zero field renaming, guarantees sloppy prose or subheadings below
can never interfere with finding history/notes, and keeps visible
Markdown preview 100% pure specification prose.

- **Lazy `<a id>` anchors (CommonMark-safe):** Because a multi-line
  `<!-- noggin … -->` block may contain blank lines inside multi-paragraph
  `kind: note` entries, it MUST begin at column 0 so CommonMark parses it
  as a Type-2 HTML comment block (wrapping it in
  `<a id="…"><!-- noggin … --></a>` causes CommonMark to break out of
  the comment on the first blank line). Instead, ONLY items targeted by
  at least one `Link` carry a trailing `<a id="<key>"></a>` at the end
  of their heading line:
  ```markdown
  ##### ✓ Define the agent text format as an EBNF grammar <a id="i-20261205-145257-00b122"></a>
  <!-- noggin
  key: i-20261205-145257-00b122
  createdAt: 2026-12-05T14:52:57Z
  createdBy: user
  lastChangedBy: user
  lastChangedAt: 2026-12-05T17:02:48Z
  history:
    ...
  -->
  ```
  Unlinked items (~95% of a plan) carry no HTML anchor tag at all.
- **Links:** Because neither `after` nor `linkTo` can ever point at a
  `Link` — and `assertLinkShape` forbids `history`, `createdBy`,
  `lastChangedBy`, and `lastChangedAt` on Links — a Link carries only
  `{ link, createdAt?, parent? }` and needs no `<a id>` anchor. The
  `#<targetKey>` link target on the heading is the single source of truth
  for `linkTo`; the `[...]` label is cosmetic and refreshed when the
  target changes.
- **Prerequisites (`after`):** Stored strictly as a YAML list in the
  node's `<!-- noggin … -->` comment (`after: [k1, k2]`) — never
  duplicated into managed blockquotes in prose.
- **Paused status:** When `paused: true`, the heading shows `⦷` and the
  node comment carries `paused: true` plus `status: in_progress` when
  the underlying status isn't `pending` (so resuming restores
  `in_progress` losslessly).

### 6. Document metadata and HTML-comment escaping

Document-level metadata (`schemaVersion`, `baseLevel`, `instructions`,
`collaborators`, `deleted`) lives in one `<!-- noggin:meta ... -->`
comment block (which also serves as the content-sniffing marker and the
default insertion anchor for top-level adds).

Because HTML comments close at the first literal `-->`, the Markdown
codec applies one lossless bijection to every YAML comment payload
(`<!-- noggin … -->` and `<!-- noggin:meta … -->`):
`/--(\\*)>/g` → `--\$1>` on encode, inverse on decode. Any note or
instruction containing `-->` round-trips cleanly while leaving `---`,
`->`, and ordinary text untouched.

### 7. Span-tracked surgical range patching and forgiving human edits

The Markdown parser records just **three** per-item spans
(`headingSpan`, `nogginSpan`, `descriptionSpan`, comprising `fullSpan`)
plus `docMetaSpan` for `<!-- noggin:meta -->`.

Inside `transact(plan)`:

1. Reload the fresh `.md` file inside the file lock and parse it into
   `{ doc, spans, rawText }`.
2. Run `plan(doc)` and `applyOps` to obtain `nextDoc`.
3. Diff `doc` vs. `nextDoc` (`diffDocuments`) and generate minimal
   span replacements applied bottom-to-top onto `rawText`:
   - Status flip (`○ → ◑`), pause/resume, or rename: splices only
     `headingSpan` + `nogginSpan` (which holds `lastChanged*` and the
     appended `status` / `paused` / `renamed` history entry).
   - Note append or prerequisite edit: splices only `nogginSpan` (new
     `note` / `prerequisites` history entry + `after` + `lastChanged*`).
   - Description edit: splices only `descriptionSpan` + `nogginSpan`
     (`description` history entry + `lastChanged*`).
   - Item add / delete / move: splices the item's `fullSpan` (recording
     `moved` in `nogginSpan` on move, and recording `deleted` tombstones
     in `docMetaSpan` on delete).
   - Link add / delete: inserts/removes the link's `fullSpan`, updates
     the target item's `nogginSpan` (`linked` / `unlinked` history entry
     + `lastChanged*`), and updates the target item's `headingSpan` if
     its incoming link count crossed `0 ↔ 1` (lazy `<a id>` transition).
   - Unchanged items' prose, blank lines, and line endings (`\r\n` vs
     `\n`) are never reformatted.
4. Write atomically via temp file + rename (reusing `file.mjs`).

When a human edits the `.md` directly in VS Code or another editor:

- **Bare headings** (`### ○ New step` with no metadata comment):
  accepted on read with a deterministic ephemeral key (or persisted with
  a real generated key on the next noggin write).
- **Direct heading / status / description edits:** picked up on reload
  by `fs.watch` / polling; if a human flips `○` → `✓` in text, the
  provider reflects `status: 'done'` cleanly.
- **Cut-and-paste moves:** moving a heading together with its next-line
  comment preserves `key`, `after`, audit attributes, and `history`.
- **Broken or duplicate keys:** duplicate keys fail validation loudly
  (`duplicate-key`) rather than silently merging items.

## Changes by area

| Area | Change |
|---|---|
| `engine/` | Add `description?: string` to `Item`, `EditOptions`, `AddOptions`, `AtomicOp`, `validateDocument`, `normalizeDocument`, `documentsEqual`, `diffDocuments`, `noggin.schema.json`, `noggin-api.d.mts`, YAML/JSON serializers. Add `engine/serializers/markdown.mjs` (`.d.mts`) implementing content sniffing, EBNF parser, span tracker, and surgical patcher. Update `engine/providers/file.mjs` to dispatch YAML vs. Markdown via content sniffing while sharing locking, watching, polling, and atomic writes. Golden round-trip + fuzz/surgical-diff test suites. |
| `rpc/` | Carry `item.description` in `snapshotOf`, `semanticallyEqualIgnoringTimestamps`, and verb options (`edit`, `add`). |
| `cli/` | Add `--description` to `add`/`edit` and display description when requested in `show`. |
| `mcp/` | Expose `description` on `noggin_add` and `noggin_edit` in `mcp/tools.mjs`. |
| `ui/` | Show/edit `description` in `NogginDetails` (above Notes); render `description` in `NogginMarkdown` and `formatNogginMarkdown` directly under item headings (always visible even when Notes are toggled off). |
| `desktop/` | Allow opening and dropping `.md` files in the file picker and drag-drop handler (not just `.yaml`/`.yml`). |
| `copilot/` | Allow opening `.md` plan noggins in canvas / tool calls once multi-noggin support lands; `sync-skill.mjs` bundles the new Markdown serializer automatically. |
| `docs/site/` | Graduate [`2026-12-markdown-noggin-format.md`](2026-12-markdown-noggin-format.md) to `docs/site/pages/markdown-format.md`, add API reference pages for `description` / Markdown serializer exports, and update `docs/site/pages/ui/components.md`. |

## Phases

- **Standalone prerequisite — First-class `description` field** *(factored
  out independently from Markdown-backed noggins)*. Add `description` to
  `engine/`, `rpc/`, `cli/`, `mcp/`, and `ui/` (`NogginDetails` +
  `NogginMarkdown` + `formatNogginMarkdown`, rendering descriptions with
  `breaks: false` so hard-wrapped Markdown isn't mangled). Works
  immediately on `.noggin.yaml` and memory noggins with no dependency on
  the Markdown codec.
- **Phase 0 — Markdown parser & surgical patcher spike.** Implement
  `engine/serializers/markdown.mjs` standalone with golden tests
  covering every rule in the format spec (including the woven
  co-maintenance example, `-->` escaping, depth > H6 clamping, lazy
  `<a id>` transitions, bare human headings, CRLF preservation, and
  minimal diff assertions). Validate readability and feel in VS Code
  and GitHub preview before touching the rest of the stack.
- **Phase 2 — `file://` content sniffing & Markdown codec wiring**
  *(depends on Phase 0 and the standalone `item.description` engine work)*.
  Wire `markdown.mjs` into `engine/providers/file.mjs` with content
  sniffing, `not-a-noggin` guardrail, new-file scaffolding, and live
  `fs.watch`/poll reload tests for simulated human edits alongside
  concurrent verb calls.
- **Phase 3 — Host support & official docs** *(depends on Phase 2 and
  the standalone `item.description` UI/CLI/MCP work)*. Enable `.md` in
  desktop file dialogs and drag-drop, verify canvas/MCP/CLI end-to-end
  against a real `.md` plan file, and graduate the format specification
  to `docs/site/pages/markdown-format.md`.

## Risks

- **Dual-writer races outside the lock.** Noggin verbs serialize through
  `<file>.lock`, whereas VS Code's editor and raw text-edit tools write
  directly without taking `.lock`. Mitigation: `file.mjs` already reloads
  inside `transact` before planning, and atomic temp-file rename avoids
  torn writes; agents working on a Markdown noggin should use noggin
  verbs for state-marked items and text tools for ordinary narrative
  sections.
- **Collaborator timestamp churn in git diffs.** Every agent read or
  write updates `collaborators[].lastSeenAt` in `<!-- noggin:meta -->`,
  which could create noisy diffs on committed plan `.md` files.
  Mitigation to consider in Phase 2: omit read-only `lastSeenAt` bumps
  (or throttle collaborator timestamp writes) for Markdown-backed files,
  or evaluate in real git usage.
- **Human edits breaking comment syntax.** A hand-edit that corrupts an
  HTML comment or duplicates a key will trip the parser. Mitigation:
  produce clear line-numbered `NogginError` diagnostics naming the
  offending line and key, and never overwrite a file that failed to
  parse.
- **Unannounced hidden history/notes invisibility.** Readers who only
  view the `.md` on GitHub won't see `history:` inside
  `<!-- noggin … -->`. Mitigation: if real use shows teams want prose
  notes visible in GitHub preview, we can add an opt-in visible-notes
  mode (e.g. marked `<details>`) later as a backwards-compatible
  extension of the format.

## Open questions

1. **Read-only collaborator churn in git:** Should Markdown-backed
   noggins skip persisting `collaborators[].lastSeenAt` on read-only
   `show` calls so simply reading a committed plan `.md` never dirties
   `git status`?
2. **`setTitle` on a Markdown plan:** When the plan has YAML frontmatter
   `title:` or a `# ` H1 heading, should `setTitle` update that
   frontmatter/H1, or write `title` strictly into `<!-- noggin:meta -->`
   so noggin never modifies non-item prose?
3. **Initializing an existing plain `.md` plan:** Should we provide a
   small helper verb/command (e.g., `noggin init-markdown <file>`) that
   inserts a starter `<!-- noggin:meta -->` block under a chosen heading?
