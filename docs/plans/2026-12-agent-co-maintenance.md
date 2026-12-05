---
title: Agent as noggin co-maintainer — instructions, attribution, hooks
status: proposed
date: 2026-12-04
---

# Agent as noggin co-maintainer — design doc

Today the human keeps the noggin up to date and the agent touches it
only when asked. This plan makes the agent a **co-maintainer**: it
writes the changes it knows about directly, the human sees what it
did, and both can shape *how* it maintains the noggin through
editable instructions.

## Why

Keeping the noggin current is a split job:

- **The human** knows things the agent doesn't: a new question came
  up, an item is done, something is on hold.
- **The agent** knows things the human doesn't track turn by turn:
  what it's working on, which plan it's executing, which issue it's
  investigating, what it found blocking what.

The noggin only gives a combined view of the work if both sides
write to it. Today nothing makes the agent do its share:

- [`engine/SKILL.md`](../../engine/SKILL.md) is reactive. Its verb
  table is keyed on what the *user* said ("pause this", "where was
  I?").
- Its rule 7, **"Don't background-sync"**, tells the agent not to
  update the noggin on its own.
- The skill loads only on demand, so most sessions never see it.
- Tool descriptions in [`mcp/tools.mjs`](../../mcp/tools.mjs) say
  *what* each verb does, never *when* to use it.
- Nothing runs at session start, per prompt, or at the end of a
  turn to remind the agent.

## Goals

1. **The agent writes directly.** No propose/approve step; it's too
   cumbersome.
2. **Clear defaults for what becomes an item**, so the noggin stays
   the human's map of the work and doesn't fill up with the agent's
   execution steps.
3. **Users and projects can customize** how the agent maintains the
   noggin ("keep a list of open questions", "separate UX
   improvements from platform work") without changing the skill.
4. **Every change is attributed**, so the human can see what the
   agent did.
5. **Experiment-friendly.** We don't yet know which reminders work.
   Each mechanism has an on/off switch so combinations can be tried
   in real use.

## Non-goals

- **Hosts without hooks** (the VS Code extension's chat tools,
  Claude Code, Codex). They get the instructions verb and the
  attribution, but no reminder mechanisms in this plan.
- **A full change history.** Only the most recent changer and time
  are kept per item.
- **An explicit session↔item link.** See
  [Which items the session is working on](#which-items-the-session-is-working-on).
- **Showing the tree in chat after changes.** Removed entirely; the
  tree is shown only when the user asks for it.

## Grounding in the cognitive foundations

From [`docs/cognitive-foundations/`](../cognitive-foundations/):

- **Supports this plan.** Distributed cognition (Hutchins): the
  noggin works like a shared chart that both crew members keep
  current. Cues beat monitoring, which is why the reminders are
  hooks, not "remember to check". Capturing state at the moment of
  suspension is what the handoff notes do.
- **Changes the framework.** P8 ("keep the human in the loop") and
  the design rationale's "don't background-sync" assume the human
  approves agent writes. This plan reframes P8 from *approval* to
  *observability*: the agent writes, and the human can always see
  what it wrote (the attribution, the chat summary line, and the
  tree icons). C4 (attribution) becomes a prerequisite and is partly
  resolved here. C7 (habituation) is the main risk; the item bar and
  the one-line summary are the mitigations.

The framework docs are updated in the same change that implements
the behavior they describe (see [Phases](#phases)), not ahead of
it. The P8 rewrite must state the trade-off honestly: the research
behind P8 says people retain what they produce better than what
they only read, so seeing the agent's changes is weaker than making
them yourself. We're choosing coverage over some of that benefit;
observability doesn't make the cost go away.

## Decisions

### 1. The agent writes directly

The agent creates, updates, and closes items without asking. The
safeguard is observability, not approval.

### 2. What becomes an item

These are **defaults**. Noggin or user instructions can override
them.

**Tests.** Something becomes an item if any one applies:

- It **outlives the session**: someone will still care tomorrow.
- It **needs a human**: a decision, an input, or a review.
- It **changes the shape of the work**: a new area, a new phase, a
  split.
- It **blocks or is blocked by** something.

**Example kinds:**

- a major increment of functionality
- a key design area
- an open question or decision
- an issue or risk discovered and deferred
- an investigation whose outcome matters
- an external dependency or wait
- a deferred follow-up

**Rules:**

- **Execution stays in the agent's session todos.** Tactical steps
  ("run the tests", "fix the import") live in the agent's own todo
  list, not the noggin. A todo is **promoted** to a noggin item when
  it starts to meet a test above (for example, it turns out to need
  a decision).
- **When unsure, add a note, not an item.** A note on the nearest
  item is cheap and doesn't change the shape of the tree.
- **Learn from corrections.** When the human deletes, merges, or
  reshapes what the agent added, the agent records the lesson in the
  noggin's instructions (for example, "don't track test fixes as
  items").
- **Titles are specific cues.** "Fix multiline note parsing", not
  "Parser work". Deferred items say when to pick them up again, as
  an if-then trigger: "when X lands, do Y" (C6).

### When the agent updates the noggin

These are defaults too. Without being asked, the agent:

1. **Looks at the tree before its first change in a session**, so
   what it adds lands in the right place. Otherwise it reads only
   when needed.
2. **Starting work** on something that deserves an item: finds the
   item (or creates it) and marks it `in_progress`.
3. **Discovering** something that deserves an item (an issue, a
   question, a follow-up): adds it under the most closely related
   item. Only a genuinely new area goes at the top level.
4. **Learning** something about an item (a decision made, an
   approach ruled out, a finding): adds a note to that item.
5. **Stuck** waiting on the human or on something external: adds
   that as an item and makes it a prerequisite of the stuck item,
   which then shows as waiting.
6. **Finishing:** marks the item done. Adds a closing note only when
   the outcome isn't obvious from the title.
7. **Stopping partway through:** leaves a handoff note (see
   [Handoff notes](#handoff-notes)).
8. **Corrected by the human:** records the lesson in the
   instructions.
9. **End of reply:** the one-line summary (see
   [Reporting in chat](#6-reporting-in-chat)).

### 3. Layered instructions

The guidance the agent follows comes in four layers:

| Layer | Where it lives | Who edits it |
|---|---|---|
| Skill | [`engine/SKILL.md`](../../engine/SKILL.md) | noggin maintainers |
| Core protocol | the protocol section of the SKILL.md the Copilot extension ships with, injected at session start | noggin maintainers |
| User instructions | global setting `agent.instructions` in `~/.noggin/settings.json` (markdown) | the user, across all their noggins |
| Noggin instructions | document-level `instructions` field in the noggin file (markdown) | anyone working on that noggin, human or agent |

**Precedence:** noggin > user > skill defaults. Almost everything in
the skill and core protocol is a default that the other layers can
override.

**One source for the protocol text.** The extension doesn't carry
its own copy of the protocol: it reads the protocol section from the
SKILL.md it ships with, so the two can't drift apart. Switches that
turn a rule off (such as `agent.changeSummary`) remove that rule from
the injected text.

**Hard rules** (not overridable):

- Read and write the noggin only through the verbs.
- Never delete an item that has content (notes or children) without
  confirming with the user.
- A noggin failure never blocks the real work: report it and carry
  on.

Each instructions layer is **one block of markdown**, changed by
*replace* or *append*. Noggin instructions are content, not
settings: they travel with the noggin file. That's consistent with
the rule that no settings go in noggin files.

`show` output does **not** carry the instructions. They reach the
agent through the hooks below and through a dedicated
`instructions` verb that any host can call.

**Who writes which layer.** The agent can write **both** layers,
the user's included:

- **Engine:** an `instructions` verb for the noggin layer only. It
  reads the document field, or replaces or appends to it. It takes
  no `by`, since the instructions carry no attribution (decision 8).
  The engine stays free of settings knowledge.
- **Agent tool** (`noggin_instructions` in
  [`mcp/tools.mjs`](../../mcp/tools.mjs)):
  - Reading returns both layers.
  - Replace and append take a `layer` argument: `noggin` goes
    through the engine verb, `user` through the settings file
    store. The MCP server gains a dependency on
    `@noggin/settings`.
  - That package ships only TypeScript source. The published MCP
    bundle is fine, because esbuild compiles it in. But CI runs the
    MCP smoke tests against the unbundled source on Node 20, which
    can't load `.ts` files. So CI moves to Node 22, as the release
    workflow already uses; Node 22.18 and later load TypeScript
    directly.
- **UI:** the Instructions view (decision 8) writes the user layer
  through the existing settings path, like the theme setting.
- **Lessons from corrections** go to the noggin layer by default.
  They go to the user layer only when the user says the lesson
  applies everywhere ("in all my projects, ...").

**Engine work for a document-level field.** Today the engine and
noggin-rpc only know about items in several places, so the
`instructions` field also needs:

- a document-level atomic op (`AtomicOp` is per item today),
- the file watcher's equality check (`documentsEqual` compares only
  items, so an outside edit to the instructions would go unnoticed),
- a change event (`ItemChange` covers only items),
- a read accessor on `Noggin`,
- the noggin-rpc snapshot (`snapshotOf` in
  [`server-adapter.ts`](../../rpc/src/server-adapter.ts) copies item
  fields one by one, so it would drop `instructions`, and also the
  new `lastChangedBy`/`lastChangedAt`),
- the noggin-rpc verb lists (in `server-adapter.ts` and
  [`remote-noggin.ts`](../../rpc/src/remote-noggin.ts)).

### 4. Attribution

Items get two new optional fields:

```ts
interface Item {
  // ...existing fields
  lastChangedBy?: string;  // who made the most recent change
  lastChangedAt?: string;  // ISO timestamp of the most recent change
}
```

- **Every mutating verb requires `by`** in its options, passed per
  call (not per `Noggin` instance: in the Copilot extension the
  canvas and the agent's tools share one engine instance). A missing
  `by` throws a `NogginError`.
- `by` is a verb option because that's what reaches the engine from
  every caller. The UIs talk to the engine over noggin-rpc, which
  passes only the verb options through, and the UI client replays
  the same verbs locally for instant feedback. **Each calling layer
  fills `by` in once**, not each call site: for example, the
  noggin-rpc client is created with `by: 'user'` and adds it to
  every verb call.
- `apply` takes no `by`. The verbs stamp the fields in the ops they
  compose.
- The engine sets `lastChangedBy` from `by`, and `lastChangedAt`
  from its own clock, on every item a verb changes. Creation counts
  as a change. Incidental bookkeeping on other items (such as a
  sibling's order pointer shifting during a move) doesn't.
- Specific cases:
  - `copy` stamps the copies with the copier, not the source's
    values.
  - Links aren't stamped; creating or removing one doesn't change
    the linked item.
  - `delete` stamps nothing.
  - A verb call that changes nothing (such as an `edit` setting a
    status the item already has) stamps nothing.
- `lastChangedAt` is always accurate. `lastChangedBy` is only as
  accurate as the caller's claim. That's fine: the goal is
  visibility, not proof.
- `by` is a free-form string. **Hosts fill it in**, so the human
  never has to type it:

| Caller | `by` |
|---|---|
| Canvas, VS Code tree and command palette, desktop app | `user` |
| CLI | `user` by default. Agents that shell out pass `--by agent:<host>` (SKILL.md tells them to). Scripts can set the `NOGGIN_BY` environment variable instead. |
| MCP server | `agent:<clientInfo.name>` from the MCP handshake |
| Copilot extension tools | `agent:copilot/<sessionId>` |
| VS Code language-model tools | `agent:vscode` |

- Schema v1 is unreleased, so the fields are added in place: no
  `SCHEMA_VERSION` bump and no migration.
- Only the most recent changer is kept. There's no `createdBy`, so
  "who created this" isn't answerable. Recency is what the UI shows.

### 5. Hooks and switches (Copilot SDK hosts)

The Copilot extension ([`copilot/extension.mjs`](../../copilot/extension.mjs))
registers session hooks through `joinSession({ hooks })`. Each
mechanism has a **global boolean setting**, read when the hook
fires, so it can be switched on and off without restarting. The
hooks only fire if the extension starts with the session (see
[decision 9](#9-one-tool-set-per-host)).

| Setting | Default | Hook | What it does |
|---|---|---|---|
| `agent.sessionStartContext` | on | `onSessionStart` | Injects the core protocol, the user and noggin instructions, and which noggin file is in use. |
| `agent.promptContext` | on | `onUserPromptSubmitted` | Injects the full context again (as at session start) when this extension process hasn't sent it yet, after a compaction, or when either instructions layer changed since it was last sent. Every turn, lists this session's open items (see below) with their status. |
| `agent.midTurnNudge` | on | `onPostToolUse` | Adds a one-line reminder to reflect a shape-changing step in the noggin. First trigger to try: a tool call that changes the agent's session todo list. |
| `agent.stopCheck` | off | `onAgentStop` | If the turn did work but changed nothing in the noggin, blocks once with a "reconcile the noggin" message. Never blocks a re-entry (`stopHookActive`). Costs an extra model turn. |
| `agent.nextPromptReminder` | off | `onUserPromptSubmitted` | If the previous turn did work but changed nothing in the noggin, adds a reminder to reconcile before starting the new request. |
| `agent.changeSummary` | on | (protocol text) | Keeps the chat summary-line rule (decision 6) in the injected protocol. Off removes that rule from the injected text, overriding the shipped SKILL.md. |
| `agent.subagentContext` | off | `onSubagentStart` | Gives helper agents (the ones the main agent launches for side tasks) the same context as the main agent, so they can update the noggin too. Unverified: whether a helper's tool calls carry the main session's ID, which attribution and "this session's items" rely on. |

The triggers and the "did work" test are first cuts, to be tuned in
use.

**Why the prompt hook re-sends the full context.** Session start
alone isn't enough. The extension can restart mid-session (it
reloads on `/clear`), so a fresh extension process hasn't sent
anything yet. And compaction (`session.compaction_complete`) can
summarize the injected context away.

All eight settings (`agent.instructions` plus the seven switches) are
`global` settings in
[`settings/src/definitions.ts`](../../settings/src/definitions.ts).

### Which items the session is working on

There's no explicit link between a session and its items. Instead:

- The agent marks the items it's actively working on `in_progress`.
- The prompt hook finds "this session's items" by matching
  `lastChangedBy` against the session ID, and re-injects them each
  turn. Only open items are listed; done items drop off.

**Known gap:** if the human changes one of those items,
`lastChangedBy` becomes `user` and the session loses track of it.
If that turns out to matter, the next step is recording sessions on
items explicitly.

### Handoff notes

- **The agent writes them; no hook does.** SKILL.md's rule 2
  ("capture state on the outgoing item before leaving it") extends
  to the agent's own suspension moments:
  - it switches to something else,
  - it's blocked waiting on the human,
  - the human says they're stopping.
- At those moments it leaves a resumption note (the template in
  SKILL.md) on the item it was working on.
- **Not at the end of every turn.** Almost every turn ends with
  work unfinished, so a note every turn would bury the item (C7).
- No `onSessionEnd` hook. It can't ask the model for anything (the
  agent has already finished), so it could only write a mechanical
  "session ended" note. It's also unverified when it fires in the
  VS Code agents window.
- **Known gap:** items a dead session left `in_progress` still look
  active. If that misleads, add a session-end hook that notes or
  pauses them, after confirming the hook fires.

### 6. Reporting in chat

- At the end of a reply in which the agent changed the noggin, it
  adds **one grouped summary line**:

  ```text
  noggin: ➕ 2.4 Fix multiline note parsing · ✅ 2.1 · ⏸️ 3 · 📝 1.2
  ```

  - New items show their title.
  - Closures, deletions, and moves name the item.
  - Notes and status changes are terse.
- No line when nothing changed.
- `agent.changeSummary` turns the line off.
- The tree is **never** shown after a change. It's shown only when
  the user asks for it. This replaces SKILL.md rules 3–6
  ("acknowledge the change in one line", "echo CLI output", "always
  print `show` output", "quote output verbatim"). The summary line
  takes over rule 3's job.

### 7. Showing changes in the UI

In the shared tree ([`ui/src/NogginTree.tsx`](../../ui/src/NogginTree.tsx)),
so every host (Copilot canvas, VS Code webview, desktop) gets it:

- Each row shows a **small icon for whoever changed the item most
  recently**:
  - fully visible from the change until 1 minute after it,
  - semi-transparent from 1 minute to 10 minutes after the change,
  - gone after 10 minutes.
- This applies to every changer, the user included.
- Icons by `by` value:
  - `user`: a person
  - `agent:*`: an agent
  - anything else: a generic icon
- The fade is computed from `lastChangedAt` and the current time. A
  timer re-renders the affected rows; the data doesn't change.

In the details pane ([`ui/src/NogginDetails.tsx`](../../ui/src/NogginDetails.tsx)):

- The same icon, plus the changer's name and the change time,
  **always shown** (no fade).
- The name is a friendly form of `by` (for example `copilot` for
  `agent:copilot/<sessionId>`), with the raw value in a tooltip. The
  same tooltip goes on the tree row's icon.

**Trade-off:** after more than 10 minutes away, the rows show
nothing about what changed. The chat summary line and the details
pane still have it. If this bites, the two durations can become
settings.

### 8. Viewing and editing the instructions

- An **Instructions view** in the details pane, part of `@noggin/ui`
  so any host can show it. It has two editors, one per layer:
  - **This noggin**: the document's `instructions` field.
  - **All my noggins**: the `agent.instructions` setting.
- Each editor is its own instance of
  [`NogginNoteEditor`](../../ui/src/NogginNoteEditor.tsx), the same
  CodeMirror markdown editor used for notes. It opens with the
  layer's current text and has a "Save" button that replaces the
  layer.
- It's opened by a **toolbar button next to the theme selector**,
  at the global UI level. Today the theme selector
  ([`ThemeMenu`](../../copilot/canvas/ThemeMenu.tsx)) exists only in
  the Copilot canvas, in the Noggin pane header's `tools` slot, so
  that's where the button goes first.
- **Known gap:** the VS Code webview and the desktop app have no
  theme selector, so they get no Instructions button yet. There,
  the agent can still edit both layers, and the CLI can edit the
  noggin layer.
- When the agent edits either instructions layer (for example,
  recording a lesson from a correction), the chat summary line says
  so with `📋 instructions` and names the layer, so those edits are
  never silent.
- The instructions carry **no attribution** for now (no
  last-changed-by or last-changed-at on either layer). The summary
  line is the only signal of agent edits.

### 9. One tool set per host

Today the Copilot app gives the agent two sets of noggin tools: the
extension's `noggin_*` tools and the MCP server's tools. It loads the
MCP server from the plugin's root
[`.mcp.json`](../../plugin/.mcp.json). Each host should end up with
exactly one set:

- **Hosts that run the plugin's Copilot extension** (the Copilot
  app; Copilot CLI with experimental features on) use the
  extension's tools. They share the canvas's engine and carry the
  session ID that attribution and hooks rely on.
- **Every other harness** (Claude Code, Codex, Copilot CLI without
  extensions) uses the MCP server.

File layout alone can't do this. The Copilot app and Copilot CLI read
the same manifest and the same MCP file, and Copilot CLI runs
extensions only when experimental features are on. So the extension
makes the choice at runtime:

- Every host sees the MCP server, from one root `.mcp.json`.
- When the extension starts, it switches the server off for its
  session with the SDK's `session.rpc.mcp.disable({ serverName:
  'noggin' })`. Plugin-provided servers have no owned installation
  ID, so none is passed.
- If the extension doesn't run, the MCP tools stay, so the agent
  always has a way to reach the noggin.

**The extension must start with the session.** Today the generated
[`extension.json`](../../plugin/extensions/noggin/extension.json)
has `initialization: module`, which starts the extension only on the
first `noggin_*` tool call or when the canvas opens. The SDK docs say
hooks and event listeners must not depend on that on-demand start.
So both this decision and the hooks in decision 5 need the extension
started when the session starts.

**The root `.mcp.json` is fixed to work in every host.** The current
file lists the server directly. Claude Code's docs and Codex's own
plugins put it under an `"mcpServers"` key. The server's path also
has to use a plugin-root form that every host expands.

**Unverified, checked in the phase 0 spike:**

- `mcp.disable` is marked experimental. It's untested whether an
  extension may switch off its own plugin's server.
- The MCP tools may reach the agent's first turn before the
  extension switches the server off.
- If extension tools don't reach subagents, switching MCP off leaves
  subagents with no noggin tools. This interacts with
  `agent.subagentContext`.
- Whether one `.mcp.json` works in every host. Copilot expands
  `${CLAUDE_PLUGIN_ROOT}`; it's unknown whether Codex does.

**Fallbacks:**

- If one shared file can't work in every host, each harness gets
  its own MCP config that Copilot never reads. Claude Code gets
  `.claude-plugin/plugin.json` with the server inline under
  `mcpServers`. Codex gets `codex.mcp.json`, named by
  [`.codex-plugin/plugin.json`](../../plugin/.codex-plugin/plugin.json).
  There's no root `.mcp.json` or `mcp.json`.
- If the switch-off doesn't work, use those same per-harness files.
  Copilot CLI users without experimental features then fall back to
  running `noggin.mjs`, as SKILL.md's rule 11 already says.

## Changes by area

| Area | Change |
|---|---|
| `engine/` | `by` required in the options of every mutating verb (not on `apply`). Stamp `lastChangedBy`/`lastChangedAt`, with the `copy`, link, `delete`, and no-op cases from decision 4. Document-level `instructions` field, with its atomic op, watcher equality check, change event, and read accessor. An `instructions` verb for the noggin layer (no `by`). Types in `noggin-api.d.mts`, JSON schema, golden tests. |
| `rpc/` | `snapshotOf` carries `instructions`, `lastChangedBy`, and `lastChangedAt`. The `instructions` verb added to the verb lists. `openRemoteNoggin` takes a `by` that the client adds to every verb call. |
| `settings/` | `agent.instructions` (string) and the seven boolean switches. |
| `copilot/` | Hooks and switches, `by` stamping on tool calls, the injected core protocol (read from the shipped SKILL.md). The canvas opens its noggin-rpc client with `by: 'user'`. Instructions button next to the theme selector in the canvas. Starts with the session instead of on demand, and switches the plugin's MCP server off for its session. |
| `scripts/` | `sync-skill.mjs` stops generating the on-demand start setting in `extension.json`. |
| `plugin/` | Root `.mcp.json` gains the `"mcpServers"` wrapper and a plugin-root path every host expands (or the per-harness fallback files). README's install section updated to match. |
| `mcp/` | `by` from MCP `clientInfo`. `noggin_instructions` tool over both layers (new dependency on `@noggin/settings`). When-to-use hints in tool descriptions. |
| `cli/` | `by` defaults to `user`. A `--by` flag for agents, and the `NOGGIN_BY` environment variable for scripts. Argv for the instructions verb. |
| `extension/` | `by: 'user'` on the command-palette commands ([`commands.ts`](../../extension/src/commands.ts)) and on the webview's noggin-rpc client ([`webview/App.tsx`](../../extension/src/webview/App.tsx)). `by: 'agent:vscode'` on the language-model tools ([`tools.ts`](../../extension/src/tools.ts)). |
| `ui/` | Fading author icon on tree rows. Attribution in the details pane, with a friendly name for `by` and the raw value in a tooltip. The Instructions view in the details pane. |
| `desktop/` | The renderer opens its noggin-rpc client with `by: 'user'`. |
| `engine/SKILL.md` | Rewritten as a co-maintainer protocol: when to update, the item bar, promotion from session todos, the summary line, the hard rules, and passing `--by agent:<host>` when using the CLI. Drops rules 3–7. |
| `.github/` | Every job in [`ci.yml`](../../.github/workflows/ci.yml) moves from Node 20 to Node 22, so tests that run the MCP server from source can load `@noggin/settings`. |
| `docs/site/` | API pages for the new public exports (drift audit). |
| `docs/cognitive-foundations/` | P8 reframed from approval to observability, with the trade-off stated. The "Don't background-sync" rationale replaced. C4 marked partly addressed (items are attributed, notes still aren't). C7 updated for the removal of the tree echo. |

## Phases

0. **Spike: hook support.** Register hooks from the Copilot
   extension that only record that they fired, and confirm the
   runtime calls them. The SDK types allow `hooks` in
   `joinSession`, but it's unverified that the runtime honors hooks
   registered by an extension. Phase 3 depends on this. If they
   aren't honored, fall back to plugin file hooks. Confirm that:
   - the extension sees `onSessionStart` (it must already be
     running),
   - `onPostToolUse` fires for MCP and built-in tools, not only the
     extension's own,
   - the compaction event (`session.compaction_complete`) reaches
     the extension,
   - the extension's hooks show up in the runtime's own hook
     records, which is how we'll see what fired,
   - a subagent's tool calls carry a session ID.

   Also check the [decision 9](#9-one-tool-set-per-host) unknowns:
   the extension can switch off its plugin's MCP server, whether
   the MCP tools reach the first turn before that, whether
   extension tools reach subagents, and whether one `.mcp.json`
   loads in Copilot, Claude Code, and Codex.
1. **Attribution.** `by` required, both fields stamped, every host
   passes `by`. Tests. Update C4 in the cognitive-foundations docs.
2. **Instructions.** Document field (with the engine and noggin-rpc
   work in decision 3), the verb, the user setting, and the
   MCP/Copilot tools. CI moves to Node 22.
3. **Hooks and tool set.** The extension starts with the session.
   The seven switches and the hooks. The MCP switch-off and the
   `plugin/` MCP config changes.
4. **Protocol text.** SKILL.md rewrite, the injected core protocol,
   and tool-description hints. Update P8, the "Don't
   background-sync" rationale, and C7.
5. **UI.** Author icons, details-pane attribution, and the
   Instructions view with its canvas button.

## Risks

- **Noise (C7).** The agent adds too much and the human stops
  reading the tree. Mitigations: the item bar, "note, not item"
  when unsure, learning from corrections, and the one-line summary.
- **Too little.** The agent still forgets. Mitigations: the hooks,
  with switches to try stronger ones (`stopCheck`).
- **Cost.** Extra context and extra turns. Instructions are
  re-injected only on change; `stopCheck` is off by default.
- **Cognitive debt (P8).** The human stops owning the map.
  Mitigation: the summary line and the icons keep agent changes
  visible. This only partly offsets the cost (see
  [Grounding](#grounding-in-the-cognitive-foundations)).
- **Attribution is a claim.** Any caller can pass any `by`.
  Acceptable for a personal tool; the goal is visibility.
- **Experimental SDK features.** `mcp.disable`, and extensions in
  Copilot CLI, are experimental and may change. The per-harness
  fallback in decision 9 doesn't depend on them.

## Open questions

1. Exact wording of the default protocol (SKILL.md and the
   injected core) and the tool-description hints. Best judged as a
   draft during phase 4.
2. Hosts without hooks (deferred).
