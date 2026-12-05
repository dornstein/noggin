# Design rationale: noggin decisions mapped to principles

For each significant decision noggin has made, this document
records: **what** the decision is, **which principle(s)** it serves,
and the **research basis** for those principles. If a decision is
listed here, it has a justification. If a decision isn't listed
here, either retrofit a reason or reconsider it.

The principle references are to [principles.md](principles.md);
the research references go through to
[`research/`](research/).

## Core data model

### Items form a tree

| | |
|---|---|
| **Principles** | P4 (match goal hierarchies) |
| **Research** | Card, Moran & Newell 1983 (GOMS); Anderson 1983 onwards (ACT-R's goal stack); Newell 1990 (Unified Theories of Cognition) |
| **Why** | A tree is the structure humans already use to represent nested in-flight work. A flat list collapses parent/child relationships the user is mentally tracking; a graph adds expressive power that doesn't match the mental model and pays for itself in extraneous load. |
| **What we deliberately did NOT do** | A flat todo list (too lossy); a tag-based / graph model (mismatched and high-load); a project-management hierarchy with rigid types (epic / story / task) (over-specified for working memory). |

See [`research/goal-hierarchies.md`](research/goal-hierarchies.md).

### No single active item (removed)

| | |
|---|---|
| **Principles** | P2 (reactivation cues), P4 (goal hierarchies) |
| **Research** | Altmann & Trafton 2002 (memory for goals); Monsell 2003 (task switching). |
| **What it was** | Noggin used to have exactly one **active** item, with a "spine" from the top level down to it, and `push` / `goto` / `pop` verbs to move that cursor. Verbs with no path acted on the active item, and paths could be relative to it (`.`, `..`, `-`, `+`). |
| **Why it was removed** | A single cursor doesn't fit agentic work, where several things are in flight at once — an agent and its user (or several agents) each working different branches. One shared "where am I" was wrong for all but one of them, and every verb that silently acted on it could hit the wrong item. See [challenge C8](challenges.md). |
| **What replaces it** | Every verb that acts on an item takes an explicit path or key. "Where am I?" is answered by `show` (the whole tree), and an agent keeps the keys of the items it's working on in its own context. Each item's own status marks whether it's being worked on, so any number of items can be in progress at once, with no single cursor. See [Item states](#item-states-ready-in-progress-waiting-paused-done). |

### Item states: ready, in progress, waiting, paused, done

| | |
|---|---|
| **Principles** | P4 (goal hierarchies), P2 (reactivation cues), P5 (preserve history) |
| **Research** | Salvucci & Taatgen 2010 (several goals maintained in parallel); Altmann & Trafton 2002 (a suspended goal needs a cue to come back). |
| **Why** | An item's state says where its work stands. **In progress** replaces the single active item: it marks every item being worked on, however many there are. **Paused** marks work deliberately set aside; it's a flag separate from status, so the item keeps its place and status and resuming it needs no reconstruction. **Waiting** isn't stored: an item is waiting while one of its prerequisites is unfinished, so it can't go stale. **Done** is closure, recorded as a note (see [above](#closure-recorded-as-a-closed-note-not-a-closedat-field)). |
| **And specifically** | Every status or pause change appends a note (`started`, `paused`, `resumed`, …), so the log keeps the sequence (P5). |

### `add` for capture and side-quests

| | |
|---|---|
| **Principles** | P3 (capture cheaper than carrying), P4 (goal hierarchies) |
| **Research** | Goal-hierarchy semantics (ACT-R, GOMS); Einstein & McDaniel 1990, 2005 on the value of pre-positioned cues. |
| **Why** | "I'm pausing this to chase X" and "while I'm here, don't let me forget Y" are both captures of a new item under what you're doing: `add X --into <current item>`. With no single active item there is nothing to "descend into", so one verb covers both. |
| **Default behaviour** | With no placement, `add` puts the item at the end of the top level; placement flags (`--before`, `--after`, `--into`) say where it goes. |

### Notes are append-only, timestamped

| | |
|---|---|
| **Principles** | P5 (preserve history), P8 (keep human in the loop) |
| **Research** | Schön 1983 (reflective practitioner); Flavell 1979 (metacognition); Zeigarnik 1927 and Ovsiankina 1928 — though see [open questions](open-questions.md) on Zeigarnik's mixed replication. |
| **Why** | A note is the trace of what the user (or agent) was thinking at a point in time. Editing or deleting earlier notes would destroy the reflection-on-action artifact and break the ability to look back. The cost of an immutable log (a slightly longer item) is much smaller than the cost of an unreliable one. |

### Closure recorded as a `closed` note, not a `closedAt` field

| | |
|---|---|
| **Principles** | P5 (preserve history), P8 (keep human in the loop) |
| **Research** | Schön 1983; Flavell 1979; general event-sourcing argument. |
| **Why** | Closure is an event with a timestamp, an actor, and a place in the chronology — not a binary state-flip. Storing it as a note keeps it in the same log as everything else the user did on that item, so reflection-on-action sees a coherent sequence ("created → tried X → decided Y → closed") instead of a state-stamp floating outside the narrative. |
| **And specifically** | `edit --open` *does not* rewrite or delete the close note. The historical close stays in the log; reopening adds new events on top of it. This is the rule that converts notes from "current state log" into "audit trail." |
| **History** | See [`docs/plans/2026-06-api-extraction.md`](../plans/2026-06-api-extraction.md) — the `closedAt` field was deliberately removed in that refactor. The [project copilot-instructions](../../.github/copilot-instructions.md) calls this out: "Don't introduce a `closedAt` field or anything similar." |

### `done` items stay visible under their parent

| | |
|---|---|
| **Principles** | P5 (preserve history), P8 (cognitive debt) |
| **Research** | Schön 1983; PIM literature on finding-vs-recall (Bergman & Whittaker 2016). |
| **Why** | Done work is part of the context. Hiding it forces the user to recall what was finished; leaving it in view turns it into a passive reactivation cue ("oh right, I already did that") and supports metacognitive review ("how did this branch actually go?"). The cost is visual density, which is bounded as long as we don't accumulate forever — and `delete` exists for the cleanup case. |

### Opaque `key` as the stable item identity

| | |
|---|---|
| **Principles** | Operational hygiene (no direct principle), serves P2 indirectly |
| **Why** | Paths (`1.2.3`) are display coordinates that shift as items are added, moved, or closed; keys are stable. Storing a path long-term — in a tool, an agent message, or a future feature — would cause silent breakage. Using keys internally keeps the externalized model trustworthy over time (which is what P2 needs the model to be). |
| **What this enables** | Resumption notes can reference items reliably; the extension can hold a selection across user edits; the file watcher can survive reorders. A key is accepted anywhere a path is, so an agent can hold on to the items it's working on. |

## Path syntax and capture friction

### Paths are outline numbers

| | |
|---|---|
| **Principles** | P3 (capture cheaper than carrying) |
| **Research** | Cognitive-load theory (extraneous load — Chandler & Sweller 1991); Kirsh & Maglio 1994 on epistemic actions. |
| **Why** | A path is the outline number the user already sees next to the item (`1.2.21`), so there's no translation between what's on screen and what you type. Relative paths (`.`, `..`, `-`, `+`) were removed along with the active item they were relative to. |
| **Constraint** | Output (`show`, JSON, error messages) always uses outline numbers. Paths are for immediate actions; anything referred to later should use the key. |

### "Watch for switch phrases" in the SKILL

| | |
|---|---|
| **Principles** | P3 (capture cheaper than carrying), P2 (reactivation cues) |
| **Why** | The lowest-friction capture is the one the user doesn't have to initiate. By giving the agent a list of utterance patterns ("pause this", "where was I", "while we're here…") and a corresponding verb to invoke, the *agent* pays the capture cost while the user keeps their conversational momentum. |

### Resumption-note template (the structured "where I am / what I believe / ruled out / decisions in flight / resume by" shape)

| | |
|---|---|
| **Principles** | P2 (reactivation cues), P5 (preserve history) |
| **Research** | Altmann & Trafton 2002 (the cue at suspension is what reactivates at resumption); event-based prospective memory (Einstein & McDaniel 2005); Schön 1983 on reflection-in-action. |
| **Why** | A resumption note captured at the moment of context-switch is the most valuable kind of cue: the user's mental model is hot, so they can write down things that will be expensive to reconstruct (the rejected approaches, the in-flight question). The agent writes one when it leaves an item partway through (it switches to something else, it's blocked on the user, or the user says they're stopping), not at the end of every turn, which would bury the item (C7). The shape is a guide, not a schema: sections with nothing to say are left out (P3). |

## Behaviour at runtime

### Verbs are non-blocking; errors are surfaced and skipped

| | |
|---|---|
| **Principles** | P6 (memory aid, not a gate) |
| **Research** | Mark, Gudith & Klocke 2008 (cost of workplace interruption); attention-fragmentation literature. |
| **Why** | The instant the tool blocks the user's primary work to deal with the tool, it produces the very interruption it was supposed to mitigate. The SKILL puts this in CLI/MCP terms for agents (*"If the CLI errors, surface the error, fall back to plain conversation, and move on"*); the same rule binds the extension host, the LM tools, the desktop renderer, and any future client — a failed verb never gates the user's primary work. |

### Async verbs, internal serialization per Noggin

| | |
|---|---|
| **Principles** | P6 (memory aid, not a gate) |
| **Why** | Every engine verb returns a `Promise`. Concurrent calls against the same `Noggin` handle queue through an internal Promise chain so the document never races against itself; persistence (file I/O or whatever the provider does) happens off the user-visible interaction. The user experience across every host is that operations "just complete" while the conversation or UI continues. |

### "Report the agent's changes in one line; show the tree only when asked"

| | |
|---|---|
| **Principles** | P2 (reactivation cues), P8 (keep human in loop) |
| **Research** | Sparrow, Liu & Wegner 2011 (Google effect: people encode less of what they expect to access externally); Kosmyna et al. 2025 (cognitive debt with AI assistants); Risko & Gilbert 2016 (offloading); habituation to repeated identical cues (see [C7](challenges.md#c7-cue-habituation-isnt-accounted-for--confidence-medium)). |
| **Why** | If the agent's changes are hidden behind a collapsed tool-call section, the user doesn't *see* the externalized state — they just trust that something happened. They stop encoding the structure, and the agent becomes the only entity that knows what's on the noggin. But printing the tree every turn is the textbook condition for habituation: the cue stops being read. So a reply that changed the noggin ends with one grouped line (titles for new, closed, deleted, and moved items; paths for the rest), and there's no line when nothing changed, so the line keeps its meaning. The tree itself appears in chat only on request; in UI hosts the always-visible sidebar/desktop tree does that job. |

### The engine is the only mutating path

| | |
|---|---|
| **Principles** | P6 (a trustworthy externalized state), P7 (sovereignty over the data shape) |
| **Why** | Every client — CLI, MCP server, VS Code extension (in-process), VS Code webview (via RPC), desktop renderer (via RPC) — goes through `@noggin/engine` to mutate. The engine owns the invariants (path resolution, append-only notes, queueing concurrent mutations per noggin, provider-level locking). Multiple direct write paths would produce races and shape drift, breaking the trustworthiness the rest of the framework rests on. |
| **What the SKILL's "CLI is the only interface you should use" rule actually is** | Behavioural guidance to *an agent operating in a terminal host*: don't `cat` or grep the YAML directly, don't try to maintain your own shadow copy, use the verbs. Generalized to the framework: agents and UIs alike read and write through the engine; the engine guarantees the invariants. The CLI is one client among many — the LM tools, the MCP server, the in-process extension calls, the desktop renderer's `RemoteNoggin`, and the bare CLI are all equally valid clients of the same engine. |

## Storage and ownership

### Documented `NogginDocument` shape, pluggable providers

| | |
|---|---|
| **Principles** | P7 (reachability and sovereignty) |
| **Research** | Bergman & Whittaker 2016 (PIM failure mode of walled-garden silos); Clark & Chalmers 1998 (extended mind: the user's filesystem is part of their cognition). |
| **Why** | The engine defines a `NogginDocument` shape with a public JSON schema, and registers providers under URL schemes (`file://`, `memory://`, …) via `providers.register()`. Persistence is a plug-in concern; the document shape is the contract. This lets the durability/reachability invariant (P7) hold across very different backings — a YAML file the user can `cat`, an in-memory store for tests, a hypothetical future SQLite or HTTP provider — as long as each provider keeps the user's data introspectable and exportable. |

### Default provider: YAML on local disk, atomic write

| | |
|---|---|
| **Principles** | P7 (one valid realization of the invariant) |
| **Why** | For the shipping default, plain-text YAML in a known location is accessible by every tool the user already uses (editor, grep, git, backup). It survives the death of any one client (extension, CLI, MCP server, desktop app). Atomic write prevents corruption — without it, the trust required for P2 evaporates the first time the user loses a noggin to a crash. These are properties of the *file provider's* design, not the framework as a whole; a different provider would need its own analogous guarantees. |

### Memory provider (`memory://`) registered alongside the file provider

| | |
|---|---|
| **Principles** | P7 (the invariant must survive provider swaps) |
| **Why** | The engine ships `engine/providers/memory.mjs` as a real second provider, used by tests and by browser-based dev iteration of the renderer. Its presence is the live evidence that P7 is stated correctly — the principle would be wrong if it only held for the file provider. The memory provider keeps the user's data fully introspectable (the `NogginDocument` is in-process and observable), which is exactly what P7 requires. |

### Multiple noggins, location-required MCP

| | |
|---|---|
| **Principles** | P7 (reachability), P1 (don't push everything into one over-large structure) |
| **Why** | Different contexts (this project, that project, home) deserve different noggins. Forcing a single global one would either pollute every context with everything or push the user to a giant tree that exceeds the working-memory budget (P1) the tool exists to relieve. Location-required MCP keeps the choice explicit — the agent always knows which noggin it's writing to. |

### `SCHEMA_VERSION` and `RESPONSE_ENVELOPE_VERSION` versioned independently

| | |
|---|---|
| **Principles** | P7 (the data shape is a stable contract) |
| **Why** | The document shape and the wire envelope evolve at different rates. Independent versioning keeps the user's data forward-compatible even when the response envelope around it changes — i.e., a client upgrade can't strand stored data, and a stored-data migration can't strand clients. |

## Surfaces

### The engine has many equal clients; each host gets the most natural one

| | |
|---|---|
| **Principles** | P3 (low-cost capture wherever the user is), P6 (non-blocking) |
| **Why** | The engine is host-agnostic. Each host wraps it in the surface that's cheapest for the user in that context: the VS Code extension imports the engine in-process; VS Code's webview and the desktop renderer reach it via the noggin-rpc protocol; agents in VS Code use in-process LM tools; agents in Copilot CLI / Claude Code / Codex use the MCP server; and any terminal can use the bare CLI. None of these is privileged — they all drive the same engine and obey the same invariants. The fact that the *same* user can move between hosts and find the same noggin is what P3 demands. |

### Always-on visible cue surfaces (sidebar tree, status bar, desktop tree, `show` output)

| | |
|---|---|
| **Principles** | P2 (reactivation cues) |
| **Research** | Event-based prospective memory (Einstein & McDaniel 2005): a visible cue in the environment is the most reliable retrieval trigger. |
| **Why** | Each host turns the externalized tree into an *always-on environmental cue* in the form most natural to that host: the VS Code sidebar tree and status-bar item; the desktop tree; in chat, the `show` output when the user asks for it. Glancing at the surface reactivates the goal without the user having to remember to look. The principle is the persistent visible cue; the surface differs by host. |

### Flow view: the same tree, grouped by where the work stands

| | |
|---|---|
| **Principles** | P4 (goal hierarchies), P2 (reactivation cues), P1 (externalize the spine) |
| **Why** | The tree answers "how does this work break down?"; the flow view answers "what can I pick up, what's moving, what's stuck?" without the user scanning the whole outline for state glyphs. It's a second way of looking at the same tree, not a second structure: inside each group (Ready, In progress, Done, Paused, Waiting) the rows keep their outline, and an item's ancestors outside the group show dimmed, so every item keeps its place in the hierarchy (P4). Paused and waiting work is gathered where it's seen at a glance, which makes it a cue to come back to (P2). Waiting items are tagged with what they wait on, so the blocker doesn't have to be recalled (P1). |
| **And specifically** | A paused item holds its unfinished subtree in Paused, because pausing a parent pauses the work under it. Done items stay in Done even under a paused item. Links show in the group of the item they link to. Dropping a row on a group's header sets that state: an explicit choice, like clicking its state button. It's refused when the state alone wouldn't put the item in that group. Dropping under an item only moves it. |
| **What we deliberately did NOT do** | A Kanban board of flat cards (P4 names it as a mismatch: it drops the hierarchy); changing state as a side effect of moving an item under another item (only a drop on the group itself changes state); pulling an item's descendants into its group (they show in their own groups). |

### The CLI is one client, not the universal one

| | |
|---|---|
| **Principles** | P7 (no surface owns the data) |
| **Why** | The CLI ships because it's the smallest viable client and works in any terminal — useful in a remote shell, on a host with no extension, in a CI script. But it isn't the substrate the others build on; the *engine* is. Calling the CLI the universal surface would make the framework dependent on one client and would mis-describe the desktop and webview flows (which talk to the engine directly via the in-process API or noggin-rpc, never through the CLI). |

## Agent protocol

### "Side-quests are `add --into <current item>`; paths for now, keys for later"

| | |
|---|---|
| **Principles** | P3 (low cost of capture so users actually do it), P4 (verbs match the mental operation) |
| **Why** | When the agent has a default, the user gets capture-by-default. When the agent has no default, the user gets ambiguity and friction. A side-quest or a stray idea is an `add` under what you're doing. The agent uses a path for the immediate action and keeps the key of anything it will come back to, because paths shift as the tree changes. |

### "The agent keeps the noggin current without asking"

| | |
|---|---|
| **Principles** | P1 (externalize the spine), P8 (keep human in loop, through observability), P2 (cues) |
| **Why** | The agent knows much of the work in flight: what it's working on, what it found, what's blocked. Asking before each change would make the user either approve without reading or leave that knowledge out of the noggin. So the agent writes directly, following a bar for what deserves an item, and the user sees every change in the reply's summary line and in who last changed each item. The cost, that seeing a change teaches less than making it, is stated in [P8](principles.md#p8-keep-the-human-in-the-loop-against-cognitive-debt). |

### "Every agent change is a visible, attributed verb call"

| | |
|---|---|
| **Principles** | P6 (no surprise modifications), P7 (sovereignty over the data) |
| **Why** | This replaces the earlier "don't background-sync" rule, which forbade any write the user hadn't asked for. The agent now writes without being asked, but never invisibly: each change is a verb call in the conversation, recorded as the agent's (`lastChangedBy`) and reported in the reply's summary line. There's no background process that edits the noggin from transcripts or on a timer. The user's model of the noggin shifts from "I know what's in there because I put it there" to "I can see everything that changed and who changed it". This holds whatever the provider: a YAML file the user edits sometimes, an in-memory store, or any future backing. |

### "If the CLI errors, surface the error, fall back to plain conversation, and move on"

| | |
|---|---|
| **Principles** | P6 (memory aid, not a gate) |
| **Why** | Literal statement of P6 in the agent/CLI context. The same rule binds every other client (extension, desktop, MCP, RPC clients): a failed verb surfaces the error and never gates the user's primary work. |

---

## Decisions still without explicit principles (audit gaps)

These are decisions noggin has made that don't yet cleanly tie to
a principle. They may indicate a missing principle, a justified
operational concern, or a place to reconsider. See also
[challenges.md](challenges.md) for places where the literature
*contradicts* current decisions rather than just leaving them
unjustified.

- **Tree depth is unbounded**. Convenient operationally; arguably
  in tension with P1 (a 12-deep branch probably exceeds the
  working-memory budget for "where am I in the stack"). Worth a
  future experiment: is there a depth at which users start losing
  track of where they are in a branch?
- **No explicit "stale" detection for old open items**. A side-
  quest added three weeks ago is silently still in the tree.
  This is consistent with P6 (don't nag) but might miss an
  opportunity to gently surface long-paused items as P2-style
  reactivation cues. See [open-questions.md](open-questions.md).
- **The agent picks verbs; the user often doesn't see *why***.
  The SKILL is detailed but the user can't easily ask "why did
  you put that under this item?". For P8 (human in loop), a
  brief rationale could matter. Open question.
