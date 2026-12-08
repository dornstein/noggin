---
title: Agent as noggin co-maintainer — design doc (Markdown noggin example)
status: proposed
date: 2026-12-04
---

# Agent as noggin co-maintainer — design doc

> **Illustrative example.** This file is a real-world demonstration of
> [`2026-12-markdown-noggin-format.md`](2026-12-markdown-noggin-format.md):
> it takes the narrative prose of
> [`2026-12-agent-co-maintenance.md`](2026-12-agent-co-maintenance.md)
> and weaves live items, audit attributes, structured `history[]` entries, prerequisites, paused follow-ups, a
> linked item, and depth clamping from this workspace's noggin directly
> into `## Phases` and `## Open questions` — with no enclosing wrapper
> markers. Narrative sections (`## Why`, `## Goals`, `## Risks`) stay
> ordinary Markdown prose.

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
write to it.

## Goals

1. **The agent writes directly.** No propose/approve step; it's too
   cumbersome.
2. **Clear defaults for what becomes an item**, so the noggin stays
   the human's map of the work and doesn't fill up with the agent's
   execution steps.
3. **Users and projects can customize** how the agent maintains the
   noggin without changing the skill.
4. **Every change is attributed**, so the human can see what the
   agent did.
5. **Experiment-friendly.** Each reminder mechanism has an on/off
   switch so combinations can be tried in real use.

## Non-goals

- **Hosts without hooks** (Claude Code, Codex). They get the
  instructions verb and attribution, but no reminder hooks in this plan.
- **A full change history.** Only the most recent changer and time
  are kept per item.
- **Showing the tree in chat after changes.** The tree is shown only
  when the user asks for it.

## Key decisions (summary)

- **Direct writes + observability (P8):** Agents mutate via verbs
  without approval; the summary line, attribution, and tree icons keep
  changes visible.
- **Four instruction layers:** skill defaults < user instructions
  (`agent.instructions`) < per-noggin `instructions`, with hard rules
  non-overridable.
- **Attribution:** Every mutating verb requires `by`, filled once per
  calling layer (`user`, `agent:copilot/<session>`, `agent:<client>`).
- **One tool set per host:** Copilot extensions start eagerly and call
  `session.rpc.mcp.disable({ serverName: 'noggin' })` right after
  `joinSession`; Codex uses `codex.mcp.json` while Copilot + Claude Code
  use root `.mcp.json`.

## Phases

### ✓ Write and review the co-maintenance plan
<!-- noggin
key: i-20261205-000702-4100ad
createdAt: 2026-12-05T00:07:02Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T00:07:53Z
history:
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: created }
  - timestamp: 2026-12-05T00:07:53.433Z
    by: user
    kind: note
    text: |
      Decisions 1–9 plus the 15 review corrections and the Node 22 CI decision. Committed as 2fda92a.
  - { timestamp: 2026-12-05T00:07:53.460Z, by: user, kind: status, from: pending, to: done }
-->

Lock Decisions 1–9, fold in review corrections, and capture the Node 22
CI requirement before Phase 0 begins.

### ✓ Phase 0: Spike what the Copilot runtime supports
<!-- noggin
key: i-20261205-000702-4e47e2
createdAt: 2026-12-05T00:07:02Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T00:42:21Z
history:
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:09:16.470Z, by: user, kind: status, from: pending, to: in_progress }
  - timestamp: 2026-12-05T00:33:36.004Z
    by: user
    kind: note
    text: |
      Phase 0 done. Hooks, MCP switch-off and subagent tools all work.
      Two plan adjustments: mcp.disable must run right after joinSession
      (not inside onSessionStart), and Copilot + Codex need separate MCP
      config files (root .mcp.json + codex.mcp.json). Also found why the
      noggin MCP server fails in Copilot today: "cwd": "." in plugin/.mcp.json.
  - { timestamp: 2026-12-05T00:33:36.050Z, by: user, kind: status, from: in_progress, to: done }
  - timestamp: 2026-12-05T00:42:21.835Z
    by: user
    kind: note
    text: |
      Folded Phase 0 results into Decisions 5 and 9, Changes by area, Phases, and Risks.
-->

Confirm four runtime assumptions before writing production hook code:
extension hooks, mid-session MCP server switch-off, subagent tool
discovery and session attribution, and cross-harness MCP config layout.

#### ✓ Confirm hooks registered by the extension fire
<!-- noggin
key: i-20261205-000724-c8afed
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/510c539e
lastChangedAt: 2026-12-05T00:33:35Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - timestamp: 2026-12-05T00:33:26.536Z
    by: agent:copilot/510c539e
    kind: note
    text: |
      Spike result (2026-12-05, VS Code Insiders): YES. Every required hook
      fires; plugin-file-hooks fallback is not needed. Note: onAgentStop
      also fires for subagents (check input.agentId).
  - { timestamp: 2026-12-05T00:33:35.850Z, by: agent:copilot/510c539e, kind: status, from: pending, to: done }
-->

Verify `onSessionStart`, `onUserPromptSubmitted`, `onPostToolUse`,
`onAgentStop`, and compaction events reach a project-scoped extension.
Fallback if unsupported: plugin-file hooks.

#### ✓ Confirm the extension can switch off its plugin's MCP server
<!-- noggin
key: i-20261205-000724-872a7a
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/510c539e
lastChangedAt: 2026-12-05T00:33:35Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - timestamp: 2026-12-05T00:33:26.585Z
    by: agent:copilot/510c539e
    kind: note
    text: |
      YES, with a timing rule: call mcp.disable immediately after joinSession
      (turn 1 has zero MCP tools). Calling inside onSessionStart is too late
      for turn 1 because the message is accepted before the hook finishes.
  - { timestamp: 2026-12-05T00:33:35.890Z, by: agent:copilot/510c539e, kind: status, from: pending, to: done }
-->

Test `session.rpc.mcp.disable({ serverName: 'noggin' })` and check
whether MCP tools leak into turn 1.

#### ✓ Confirm subagents get the extension's tools and a session ID
<!-- noggin
key: i-20261205-000724-586727
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/510c539e
lastChangedAt: 2026-12-05T00:16:12Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - timestamp: 2026-12-05T00:16:12.643Z
    by: agent:copilot/510c539e
    kind: note
    text: |
      YES. Subagents discover extension tools via tool search.
      invocation.sessionId = parent session ID; hooks receive child agentId
      and share the same toolCallId for correlation.
  - { timestamp: 2026-12-05T00:16:12.674Z, by: agent:copilot/510c539e, kind: status, from: pending, to: done }
-->

Confirm a `task` subagent discovers native extension tools and check
whether `invocation.sessionId` carries the parent or child ID.

#### ✓ Confirm one .mcp.json loads in Copilot, Claude Code, and Codex
<!-- noggin
key: i-20261205-000724-f22a35
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/510c539e
lastChangedAt: 2026-12-05T00:33:35Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - timestamp: 2026-12-05T00:33:26.670Z
    by: agent:copilot/510c539e
    kind: note
    text: |
      NO single file works everywhere. Use root .mcp.json for Copilot and
      Claude Code (${CLAUDE_PLUGIN_ROOT}, omit cwd) and codex.mcp.json for
      Codex (cwd: ".", relative ./skills/... path).
  - { timestamp: 2026-12-05T00:33:35.941Z, by: agent:copilot/510c539e, kind: status, from: pending, to: done }
-->

Test whether a single MCP manifest works across all three harnesses or
whether Codex needs its own file.

### ✓ Phase 1: Record who last changed each item
<!-- noggin
key: i-20261205-000702-57d3cd
createdAt: 2026-12-05T00:07:02Z
createdBy: user
lastChangedBy: agent:copilot/8027cd6d
lastChangedAt: 2026-12-05T01:33:19Z
history:
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:57:16.635Z, by: agent:copilot/8027cd6d, kind: status, from: pending, to: in_progress }
  - { timestamp: 2026-12-05T01:33:19.532Z, by: agent:copilot/8027cd6d, kind: status, from: in_progress, to: done }
-->

Require `by` on every mutating verb and stamp `lastChangedBy` and
`lastChangedAt` on each changed item.

| Caller | `by` value |
| --- | --- |
| Canvas, desktop app, playground | `user` |
| CLI | `--by` flag, `NOGGIN_BY`, else `user` |
| MCP server | `agent:<clientInfo.name>` |
| Copilot extension tools | `agent:copilot/<sessionId>` |

#### ✓ Engine: require `by` and stamp `lastChangedBy`/`lastChangedAt`
<!-- noggin
key: i-20261205-000724-32daae
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/8027cd6d
lastChangedAt: 2026-12-05T01:33:13Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - timestamp: 2026-12-05T01:33:10.900Z
    by: agent:copilot/8027cd6d
    kind: note
    text: |
      Done. Added AttributionOptions, schema updates, and engine/test/attribution.test.mjs (8 tests). All 31 engine test files pass.
  - { timestamp: 2026-12-05T01:33:13.985Z, by: agent:copilot/8027cd6d, kind: status, from: pending, to: done }
-->

Stamp inside verbs / `applyOps` so every provider gets identical
attribution behavior. Links, deletes, sibling-order shifts, and no-op
edits do not stamp.

#### ✓ Every caller fills in `by`
<!-- noggin
key: i-20261205-000724-50e5fc
after: [i-20261205-000724-32daae]
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/8027cd6d
lastChangedAt: 2026-12-05T01:33:16Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: prerequisites, added: [i-20261205-000724-32daae] }
  - timestamp: 2026-12-05T01:33:11.039Z
    by: agent:copilot/8027cd6d
    kind: note
    text: |
      Done across all hosts and docs samples. Engine, cli, mcp, rpc (77), ui (195), and desktop (47) tests pass; docs build clean.
  - { timestamp: 2026-12-05T01:33:16.770Z, by: agent:copilot/8027cd6d, kind: status, from: pending, to: done }
-->

Fill `by` once per calling layer across `noggin-rpc`, CLI, MCP, Copilot
extension, desktop app, and the docs playground Tree tab.

### ✓ Phase 2: Per-noggin and per-user instructions for the agent
<!-- noggin
key: i-20261205-000702-575354
createdAt: 2026-12-05T00:07:02Z
createdBy: user
lastChangedBy: agent:copilot/8027cd6d
lastChangedAt: 2026-12-05T01:55:15Z
history:
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: created }
  - { timestamp: 2026-12-05T01:40:17.242Z, by: agent:copilot/8027cd6d, kind: status, from: pending, to: in_progress }
  - { timestamp: 2026-12-05T01:55:15.708Z, by: agent:copilot/8027cd6d, kind: status, from: in_progress, to: done }
-->

Add the document-level `instructions` field and `setInstructions` verb,
the global `agent.instructions` setting, the `noggin_instructions` MCP/
extension tool, and move CI from Node 20 to Node 22 so unbundled tests
can import `@noggin/settings` directly.

#### ✓ Engine and noggin-rpc: document-level instructions field and verb
<!-- noggin
key: i-20261205-000724-ebbc9a
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/8027cd6d
lastChangedAt: 2026-12-05T01:55:13Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - timestamp: 2026-12-05T01:55:11.653Z
    by: agent:copilot/8027cd6d
    kind: note
    text: |
      Done. instructions.test.mjs 10/10, rpc 15/15, CLI 6/6; docs drift audit clean.
  - { timestamp: 2026-12-05T01:55:13.593Z, by: agent:copilot/8027cd6d, kind: status, from: pending, to: done }
-->

Document atomic op, watcher equality check, `DocumentChange` event,
`noggin.instructions` accessor, `rpc` snapshot support, and CLI
`noggin instructions [--replace|--append]`.

#### ✓ Move CI from Node 20 to Node 22
<!-- noggin
key: i-20261205-000724-1c1c85
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/8027cd6d
lastChangedAt: 2026-12-05T01:55:13Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T01:55:11.696Z, by: agent:copilot/8027cd6d, kind: note, text: "Done. All 8 node-version entries in ci.yml updated to 22." }
  - { timestamp: 2026-12-05T01:55:13.635Z, by: agent:copilot/8027cd6d, kind: status, from: pending, to: done }
-->

Update `ci.yml` jobs from Node 20 to Node 22 so MCP smoke tests can
import TypeScript `@noggin/settings` source directly.

#### ✓ User instructions setting and the `noggin_instructions` tool
<!-- noggin
key: i-20261205-000724-f68d86
after: [i-20261205-000724-ebbc9a, i-20261205-000724-1c1c85]
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/8027cd6d
lastChangedAt: 2026-12-05T01:55:15Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: prerequisites, added: [i-20261205-000724-ebbc9a, i-20261205-000724-1c1c85] }
  - { timestamp: 2026-12-05T01:55:11.744Z, by: agent:copilot/8027cd6d, kind: note, text: "Done. MCP smoke test 3/3; bundled server probed OK after sync-skill." }
  - { timestamp: 2026-12-05T01:55:15.673Z, by: agent:copilot/8027cd6d, kind: status, from: pending, to: done }
-->

Declare `agent.instructions` in `settings/src/definitions.ts` and expose
`noggin_instructions` across MCP and the Copilot extension.

### ✓ Phase 3: Session hooks and one tool set per host
<!-- noggin
key: i-20261205-000702-0a91b9
createdAt: 2026-12-05T00:07:02Z
createdBy: user
lastChangedBy: agent:copilot/a63bfeeb
lastChangedAt: 2026-12-05T23:32:10Z
history:
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: created }
  - { timestamp: 2026-12-05T02:27:36.546Z, by: agent:copilot/a63bfeeb, kind: status, from: pending, to: in_progress }
  - timestamp: 2026-12-05T04:37:35.654Z
    by: agent:copilot/a63bfeeb
    kind: note
    text: |
      Live check passed in session a63bfeeb: extension started eagerly,
      onSessionStart injected location + protocol, MCP noggin tools were
      absent, and native noggin_* tools worked against .noggin.yaml.
  - { timestamp: 2026-12-05T23:32:10.151Z, by: agent:copilot/a63bfeeb, kind: status, from: in_progress, to: done }
-->

Start the Copilot extension eagerly with the session, wire the seven
`agent.*` switches and session hooks in `copilot/hooks.mjs`, disable the
plugin MCP server right after `joinSession`, and split `.mcp.json` /
`codex.mcp.json`.

#### ✓ Start the Copilot extension with the session
<!-- noggin
key: i-20261205-000724-f27c93
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/a63bfeeb
lastChangedAt: 2026-12-05T02:38:36Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T02:38:36.748Z, by: agent:copilot/a63bfeeb, kind: status, from: pending, to: done }
-->

Stop generating `extension.json` (`initialization: module`) so hooks
register immediately at session startup.

#### ✓ Hooks and the seven `agent.*` switches
<!-- noggin
key: i-20261205-000724-1b1f55
after: [i-20261205-000724-c8afed, i-20261205-000724-32daae, i-20261205-000724-ebbc9a, i-20261205-000724-f27c93]
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/a63bfeeb
lastChangedAt: 2026-12-05T02:38:39Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: prerequisites, added: [i-20261205-000724-c8afed, i-20261205-000724-32daae, i-20261205-000724-ebbc9a, i-20261205-000724-f27c93] }
  - timestamp: 2026-12-05T02:38:29.607Z
    by: agent:copilot/a63bfeeb
    kind: note
    text: |
      Done. 6 vitest tests in copilot/hooks.test.mjs; protocol read from SKILL.md between noggin:protocol markers.
  - { timestamp: 2026-12-05T02:38:39.908Z, by: agent:copilot/a63bfeeb, kind: status, from: pending, to: done }
-->

Implement SDK-free `copilot/hooks.mjs` with `sessionStartContext`,
`promptContext`, `midTurnNudge`, `stopCheck`, `nextPromptReminder`,
`changeSummary`, and `subagentContext`.

#### ✓ Switch off the MCP server where the extension runs; fix plugin MCP config
<!-- noggin
key: i-20261205-000724-373ee6
after: [i-20261205-000724-872a7a, i-20261205-000724-f22a35, i-20261205-000724-f27c93]
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: agent:copilot/a63bfeeb
lastChangedAt: 2026-12-05T02:38:39Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: prerequisites, added: [i-20261205-000724-872a7a, i-20261205-000724-f22a35, i-20261205-000724-f27c93] }
  - { timestamp: 2026-12-05T02:38:39.871Z, by: agent:copilot/a63bfeeb, kind: status, from: pending, to: done }
-->

Call `session.rpc.mcp.disable({ serverName: 'noggin' })` immediately
after `joinSession`, remove `"cwd": "."` from root `.mcp.json`, and add
`codex.mcp.json`.

### ✓ Phase 4: Co-maintainer protocol text
<!-- noggin
key: i-20261205-000702-5cb0bd
createdAt: 2026-12-05T00:07:02Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T04:05:08Z
history:
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: created }
  - { timestamp: 2026-12-05T02:48:18.653Z, by: user, kind: status, from: pending, to: in_progress }
  - { timestamp: 2026-12-05T04:05:08.753Z, by: user, kind: status, from: in_progress, to: done }
-->

Rewrite `engine/SKILL.md` as the co-maintainer protocol (reused verbatim
by the extension), add when-to-use hints to `mcp/tools.mjs`, and update
cognitive-foundations docs (P8, C4, C7).

#### ✓ Rewrite SKILL.md as the co-maintainer protocol and inject it
<!-- noggin
key: i-20261205-000724-177a30
after: [i-20261205-000724-1b1f55]
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T04:05:08Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: prerequisites, added: [i-20261205-000724-1b1f55] }
  - { timestamp: 2026-12-05T04:05:08Z, by: user, kind: status, from: pending, to: done }
-->

Single source of truth between `<!-- noggin:protocol -->` markers with
`switch:<setting id>` blocks stripped when off.

#### ✓ Add when-to-use hints to tool descriptions
<!-- noggin
key: i-20261205-000724-70400b
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T02:54:20Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T02:54:20Z, by: user, kind: status, from: pending, to: done }
-->

Add concise behavioral triggers to `noggin_show`, `noggin_add`,
`noggin_done`, `noggin_edit`, `noggin_note`, `noggin_delete`, and
`noggin_instructions` in `mcp/tools.mjs`.

#### ✓ Update P8, C4, C7 and the background-sync rationale
<!-- noggin
key: i-20261205-000724-26de93
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T02:54:20Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T02:54:20Z, by: user, kind: status, from: pending, to: done }
-->

Reframe P8 from approval to observability, state the retention trade-off
honestly, and replace the dropped "don't background-sync" rule.

### ✓ Phase 5: Show agent changes and instructions in the UI
<!-- noggin
key: i-20261205-000702-bee743
createdAt: 2026-12-05T00:07:02Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T23:32:10Z
history:
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: created }
  - { timestamp: 2026-12-05T23:32:10Z, by: user, kind: status, from: pending, to: done }
-->

Surface who changed each item in `NogginDetails` and expose both
instruction layers in `@noggin/ui` and the Copilot canvas.

#### ✓ Attribution in the details pane and row activity icons
<!-- noggin
key: i-20261205-000724-649637
after: [i-20261205-000724-32daae]
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T04:11:12Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: prerequisites, added: [i-20261205-000724-32daae] }
  - { timestamp: 2026-12-05T04:11:12Z, by: user, kind: status, from: pending, to: done }
-->

Keep the existing per-agent pulsing Copilot indicator on tree rows and
render full icon + friendly name + relative time attribution in
`NogginDetails`.

#### ✓ Instructions editor and Settings dialog in the canvas
<!-- noggin
key: i-20261205-000724-6052a3
after: [i-20261205-000724-ebbc9a, i-20261205-000724-f68d86]
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T04:20:17Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: prerequisites, added: [i-20261205-000724-ebbc9a, i-20261205-000724-f68d86] }
  - { timestamp: 2026-12-05T04:20:17Z, by: user, kind: status, from: pending, to: done }
-->

Export `NogginInstructions` and `NogginSettings` in `@noggin/ui` so
users can edit both instruction layers and all seven `agent.*` switches
from the canvas toolbar.

### ◑ Phase 6: Real-use tuning and compact agent output
<!-- noggin
key: i-20261205-000702-095d38
after: [i-20261205-000724-1b1f55, i-20261205-000724-177a30]
createdAt: 2026-12-05T00:07:02Z
createdBy: user
lastChangedBy: agent:copilot/15aa0942-8ed5-47d3-8a61-7ffb16d9ffa0
lastChangedAt: 2026-12-07T10:22:00Z
history:
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: prerequisites, added: [i-20261205-000724-1b1f55, i-20261205-000724-177a30] }
  - timestamp: 2026-12-05T04:37:35.871Z
    by: agent:copilot/15aa0942-8ed5-47d3-8a61-7ffb16d9ffa0
    kind: note
    text: |
      Live check surfaced 47–53 KB noggin_show payloads because JSON output
      always embedded full notes. Triggered the text-tree format work below.
  - timestamp: 2026-12-05T23:38:56.348Z
    by: agent:copilot/15aa0942-8ed5-47d3-8a61-7ffb16d9ffa0
    kind: note
    text: |
      All seven switches now live in NogginSettings (gear button in toolbar).
      Example showing HTML comment escape bijection: literal arrow --\> survives
      round-tripping safely without closing this comment block.
  - { timestamp: 2026-12-05T14:30:00Z, by: user, kind: renamed, from: "Try switch combinations in real use and tune the triggers", to: "Phase 6: Real-use tuning and compact agent output" }
  - { timestamp: 2026-12-07T10:22:00Z, by: agent:copilot/15aa0942-8ed5-47d3-8a61-7ffb16d9ffa0, kind: status, from: pending, to: in_progress }
-->

Try switch combinations in everyday Copilot sessions, fix tool output
bloat discovered during live runs, and tune reminder wording.

#### Verification checklist

*(Notice this unmarked heading has no state mark, so noggin keeps it
as ordinary prose inside Phase 6's `description` rather than turning it
into a child item.)*

- Whole-tree `noggin_show` stays well under tool-offload thresholds.
- Summary line is computed deterministically by the extension.
- Agent switches are inspectable without hand-editing `settings.json`.

#### ✓ Cut `noggin_show` output from 53 KB to compact text tree
<!-- noggin
key: i-20261205-142652-5bbd21
createdAt: 2026-12-05T14:26:52Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T23:28:41Z
history:
  - { timestamp: 2026-12-05T14:26:52Z, by: user, kind: created }
  - timestamp: 2026-12-05T17:02:56.907Z
    by: user
    kind: note
    text: |
      Implemented across engine, MCP, CLI, Copilot tools, and UI StateGlyph.
      Repo noggin shrank from 67 KB JSON to 6.0 KB compact text (39 KB with notes).
  - { timestamp: 2026-12-05T23:28:41.370Z, by: user, kind: status, from: pending, to: done }
-->

Switch all agent tool surfaces (Copilot extension, MCP, CLI text output,
and hooks) from pretty-printed JSON envelopes to the Markdown nested-list
text format, honoring `withNotes` and unifying state marks `✓ ⦷ ◑ ⊖ ○`
across chat and UI.

##### ✓ Define the agent text format as an EBNF grammar <a id="i-20261205-145257-00b122"></a>
<!-- noggin
key: i-20261205-145257-00b122
createdAt: 2026-12-05T14:52:57Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T17:02:48Z
history:
  - { timestamp: 2026-12-05T14:52:57Z, by: user, kind: created }
  - timestamp: 2026-12-05T17:02:46.551Z
    by: user
    kind: note
    text: |
      Implemented in docs/site/pages/text-format.md and engine/test/text-format.test.mjs.

      Blank lines inside multi-paragraph notes stay safely inside the column-0 HTML comment.
  - { timestamp: 2026-12-05T17:02:48.942Z, by: user, kind: status, from: pending, to: done }
  - { timestamp: 2026-12-07T11:50:00Z, by: user, kind: linked, parentKey: i-20261205-233143-bc4b79 }
-->

Publish the formal EBNF grammar in `docs/site/pages/text-format.md` and
enforce kebab-case keys, one-line titles, and required RFC 3339 note
timestamps in the engine.

*(Because the link under Conditional follow-ups points here, this item
carries a lazy `<a id="…">` anchor — while every unlinked item above
stays a quiet comment.)*

###### ✓ Golden grammar conformance tests
<!-- noggin
key: i-20261205-160001-aa11bb
createdAt: 2026-12-05T16:00:01Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T17:02:40Z
history:
  - { timestamp: 2026-12-05T16:00:01Z, by: user, kind: created }
  - { timestamp: 2026-12-05T17:02:40Z, by: user, kind: status, from: pending, to: done }
-->

Verify formatter output against the published EBNF rules for paths,
links, prerequisites, and multiline notes.

###### ○ Add parser fuzzing for malformed note timestamps
<!-- noggin
key: i-20261207-113000-cc22dd
parent: i-20261205-160001-aa11bb
createdAt: 2026-12-07T11:30:00Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-07T11:30:00Z
history:
  - { timestamp: 2026-12-07T11:30:00Z, by: user, kind: created }
-->

*(Illustrative depth-5 item clamped at `######` with `parent=i-20261205-160001-aa11bb`
so arbitrary nesting round-trips cleanly past Markdown's 6-heading limit.)*

##### ✓ Build the summary line in the Copilot extension from tool calls
<!-- noggin
key: i-20261205-220721-22f8bf
createdAt: 2026-12-05T22:07:21Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T23:28:34Z
history:
  - { timestamp: 2026-12-05T22:07:21Z, by: user, kind: created }
  - { timestamp: 2026-12-05T23:28:34Z, by: user, kind: status, from: pending, to: done }
-->

Accumulate turn mutations in `copilot/summary.mjs` and return the exact
formatted `Summary line:` from mutating tools so the model copies it
verbatim.

#### ✓ Expose settings from the top toolbar
<!-- noggin
key: i-20261205-233151-0c3eb1
createdAt: 2026-12-05T23:31:51Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T23:39:03Z
history:
  - { timestamp: 2026-12-05T23:31:51Z, by: user, kind: created }
  - { timestamp: 2026-12-05T23:39:03Z, by: user, kind: status, from: pending, to: done }
-->

Mount `NogginSettings` behind the canvas gear button for global display
and agent switches, and `PerNogginSettings` in the pane header.

#### ○ Refine mid-turn nudge for cold-start sessions
<!-- noggin { key: i-20261207-114500-ee33ff, createdAt: 2026-12-07T11:45:00Z, createdBy: user, lastChangedBy: user, lastChangedAt: 2026-12-07T11:45:00Z, history: [{ timestamp: 2026-12-07T11:45:00Z, by: user, kind: created }] } -->

Update `MID_TURN_NUDGE` in `copilot/hooks.mjs` to explicitly guide
cold-start sessions to check `noggin_show` and add a new item when work
meets the item bar.

#### ⊖ Evaluate `nextPromptReminder` after nudge wording lands
<!-- noggin
key: i-20261207-114600-ff44aa
after: [i-20261207-114500-ee33ff]
createdAt: 2026-12-07T11:46:00Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-07T11:46:00Z
history:
  - { timestamp: 2026-12-07T11:46:00Z, by: user, kind: created }
  - { timestamp: 2026-12-07T11:46:00Z, by: user, kind: prerequisites, added: [i-20261207-114500-ee33ff] }
-->

Try `agent.nextPromptReminder` across several multi-turn sessions once
the improved nudge wording is in place, avoiding the chat-collapse UX
bug observed with `stopCheck`.

### ⦷ Conditional co-maintenance follow-ups
<!-- noggin
key: i-20261205-233143-bc4b79
status: in_progress
paused: true
createdAt: 2026-12-05T23:31:43Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T23:32:10Z
history:
  - { timestamp: 2026-12-05T23:31:43Z, by: user, kind: created }
  - { timestamp: 2026-12-05T23:31:51.526Z, by: user, kind: paused, paused: true }
  - timestamp: 2026-12-05T23:32:10.363Z
    by: user
    kind: note
    text: |
      Conditional follow-ups separated from completed phase delivery so finished phases close cleanly.
-->

Parked follow-ups with explicit if-then triggers. Resume a child only
when real-world sessions hit its condition.

#### ⦷ If sessions lose track of items the human changed, record sessions on items
<!-- noggin
key: i-20261205-000724-e395cd
paused: true
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T00:07:53Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T23:31:50Z, by: user, kind: moved, fromParentKey: i-20261205-000702-0a91b9, toParentKey: i-20261205-233143-bc4b79, fromPosition: 4, toPosition: 1 }
  - { timestamp: 2026-12-05T00:07:53Z, by: user, kind: paused, paused: true }
-->

Currently `promptContext` finds a session's open items via `lastChangedBy`;
a human edit overwrites that claim.

#### ⦷ If a dead session's in-progress items mislead, add a session-end hook
<!-- noggin
key: i-20261205-000724-46e08f
paused: true
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T00:07:53Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:07:53Z, by: user, kind: paused, paused: true }
-->

Confirm when `onSessionEnd` fires in VS Code before adding automatic
pausing or handoff notes.

#### ⦷ When desktop gets a theme selector, add the Instructions button there
<!-- noggin
key: i-20261205-000724-b6dfac
paused: true
createdAt: 2026-12-05T00:07:24Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T00:07:53Z
history:
  - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:07:53Z, by: user, kind: paused, paused: true }
-->

Expose `NogginInstructions` in the desktop toolbar alongside theme
switching.

#### ⦷ When the hooks prove out, decide reminders for hosts without hooks
<!-- noggin
key: i-20261205-000702-865cd4
paused: true
after: [i-20261205-000702-095d38]
createdAt: 2026-12-05T00:07:02Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-05T00:07:53Z
history:
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: created }
  - { timestamp: 2026-12-05T00:07:02Z, by: user, kind: prerequisites, added: [i-20261205-000702-095d38] }
  - { timestamp: 2026-12-05T00:07:53Z, by: user, kind: paused, paused: true }
-->

Decide whether Claude Code / Codex need any lightweight reminder
mechanism once the Copilot hook defaults settle.

#### ⦷ After trying `agent.stopCheck` in real work, revisit mid-turn compaction recovery
<!-- noggin
key: i-20261207-144545-4e4541
paused: true
createdAt: 2026-12-07T14:45:45Z
createdBy: user
lastChangedBy: user
lastChangedAt: 2026-12-07T15:07:33Z
history:
  - { timestamp: 2026-12-07T14:45:45Z, by: user, kind: created }
  - timestamp: 2026-12-07T14:45:57.103Z
    by: user
    kind: note
    text: |
      Investigation findings (2026-12-07):
      1. MID_TURN_NUDGE lacked cold-start guidance for adding new items.
      2. Mid-turn compaction only re-injected on onUserPromptSubmitted, not onPostToolUse.
  - timestamp: 2026-12-07T15:07:33.650Z
    by: user
    kind: note
    text: |
      Real-world stopCheck observation: blocking onAgentStop collapses the
      assistant's actual reply in the VS Code chat UI, and WORK_TOOLS counts
      read-only PowerShell probes as work.
  - { timestamp: 2026-12-07T15:07:33Z, by: user, kind: paused, paused: true }
-->

Address post-compaction mid-turn tool loops and the `stopCheck` chat
collapse / `WORK_TOOLS` false positives observed on 2026-12-07.

#### ↗ [Define the agent text format as an EBNF grammar](#i-20261205-145257-00b122)
<!-- noggin { link: i-20261207-115000-112233 } -->

<!-- noggin:meta
schemaVersion: 1
baseLevel: 3
instructions: |
  Keep follow-ups under the phase they belong to.
  Don't track individual test runs as items.
collaborators:
  - id: user
    color: 0
    icon: account
    firstSeenAt: 2026-12-05T00:07:02Z
    lastSeenAt: 2026-12-07T11:50:00Z
  - id: agent:copilot/510c539e
    name: Phase 0 runtime spike
    color: 1
    icon: copilot
    firstSeenAt: 2026-12-05T00:09:16Z
    lastSeenAt: 2026-12-05T00:33:36Z
  - id: agent:copilot/8027cd6d
    name: Phases 1-2 attribution and instructions
    color: 2
    icon: copilot
    firstSeenAt: 2026-12-05T00:57:16Z
    lastSeenAt: 2026-12-05T01:55:15Z
  - id: agent:copilot/15aa0942-8ed5-47d3-8a61-7ffb16d9ffa0
    name: Markdown view mockups
    color: 3
    icon: copilot
    firstSeenAt: 2026-12-07T07:56:50Z
    lastSeenAt: 2026-12-07T11:50:00Z
deleted:
  - key: i-20261205-000724-dead01
    parentKey: i-20261205-000702-4e47e2
    title: Spike plugin-file hooks fallback
    status: pending
    createdAt: 2026-12-05T00:07:24Z
    createdBy: user
    lastChangedBy: user
    lastChangedAt: 2026-12-05T00:34:00Z
    history:
      - { timestamp: 2026-12-05T00:07:24Z, by: user, kind: created }
      - { timestamp: 2026-12-05T00:34:00Z, by: user, kind: deleted }
-->

## Risks

- **Noise (C7).** The agent adds too much and the human stops reading
  the tree. Mitigations: the item bar, "note, not item" when unsure,
  learning from corrections, and the one-line summary.
- **Too little.** The agent still forgets. Mitigations: the hooks, with
  switches to try stronger ones.
- **Cost.** Extra context and extra turns. Instructions are re-injected
  only on change; `stopCheck` is off by default.
- **Cognitive debt (P8).** The human stops owning the map. Mitigation:
  the summary line and attribution icons keep agent changes visible.
- **Experimental SDK features.** `mcp.disable` and extensions in Copilot
  CLI are experimental and may change.

## Open questions

### ○ Decide whether `nextPromptReminder` replaces `stopCheck`
<!-- noggin { key: i-20261207-123000-oq11aa, createdAt: 2026-12-07T12:30:00Z, createdBy: user, lastChangedBy: user, lastChangedAt: 2026-12-07T12:30:00Z, history: [{ timestamp: 2026-12-07T12:30:00Z, by: user, kind: created }] } -->

Given the VS Code chat-collapse UX observed when `onAgentStop` blocks,
decide whether `agent.nextPromptReminder` should become the recommended
opt-in nudge instead of `agent.stopCheck`.

### ○ Choose lightweight reminders for hookless hosts
<!-- noggin { key: i-20261207-123100-oq22bb, createdAt: 2026-12-07T12:31:00Z, createdBy: user, lastChangedBy: user, lastChangedAt: 2026-12-07T12:31:00Z, history: [{ timestamp: 2026-12-07T12:31:00Z, by: user, kind: created }] } -->

Decide which lightweight reminder mechanism (if any) makes sense for
Claude Code and Codex once Copilot hook defaults settle.
