# Noggin's words

> **In force since 2026-12-29.** It starts with only the words David has settled.
> More are added as they're decided.

This is the standing record of what noggin calls things: the word users see, the
word we use in code and design, and why they differ when they do.

## Using and changing this document

- Check it before naming anything, and before writing or changing any words a
  user will see.
- **Only David can agree to add, change, or remove a word.** If you need one that
  isn't here, or two that are here seem to clash, ask him. Don't make one up.
- When he agrees, update this document in the same change as the text or code.

**Users see** the UI, messages, error text, the READMEs and user pages of the
docs site, and what agents say to them in chat. Agents repeat what they read, so
the text noggin gives them (`SKILL.md`, skill prompts, reminders, and tool
descriptions) says "chat" and "session" the same way. Pages for developers (the
API reference, UI components, contributor pages) use the code words.

## Rules

1. **One word for each thing, everywhere.** Don't vary it for style.
2. **Use the same word on screen and in code,** unless the table gives a reason
   not to.
3. **Use the specific word when you know it.** For one particular person or chat,
   use its name, or say "person" or "chat". The person reading is "you".
4. **In a mixed list, drop the noun:** "3 inactive", not "3 inactive people and
   chats". Or group the list under "People" and "Chats".
5. **When a sentence needs both, say both:** "Choose a person or chat". This
   should be rare.

## The words

| Thing | Users see | In code and design | Why they differ |
|---|---|---|---|
| A human working in a noggin | **person**, **people** | `person:<kind>/<ID>` | That ID is saved in noggin files |
| One conversation with an agent | **chat** | Host Chat, or Harness Conversation where there's no Host Chat | The code has to tell the two apart |
| A whole VS Code session: a main chat and any chats nested under it | **session** | Host Session | Same word, made precise |
| AI in general, as in "Instructions for agents" | **agent** | agent | Same |
| A piece of work that's under way: an item with something active in it, plus everything under it. It stays through the day after its active work is done | **stream**; not "work stream" | stream | Same |
| An item that can't start until other items are done | **Waiting**, and "waiting on" those items; not "blocked" | `waiting`: worked out from `after`, never saved | Same |
| The movement that shows what just changed, such as a chat moving to another item | **Animations**, chosen from **Off**, **Simple**, **Neuron**, **Living cell**, and **Droplet** | `ui.animations`: `off`, `simple`, `neuron`, `cell`, `droplet`. The last three are effects | "Cell" alone says too little on screen |
| What an animation shows: something is gone, is new, has gone somewhere else, is now something else, has a new place in the list, or had something happen to it | *never shown* | The animation types, in that order: **leave**, **arrive**, **travel**, **replace**, **slide**, **react** | Users see the movement, and needn't know its type |
| A short example that plays by itself in the real noggin panel, to show how one thing works | **demo**; not "tour", "example", or "simulation" | `Demo` | Same |
| Playing the chosen demo | **Run** | `run`: the demo's `setup`, then its `play` | Setup is part of it, and users needn't know |
| Ending a demo partway | **Stop** | `stop` | Same |
| Running demos and animations at half speed | **Slow** | pace | The code covers both speeds |
| Putting back everything the demos changed | **Start over** | `startOver`: runs each `undo` | "Undo" would sound like one step |
| Any person or chat | *never shown* | Collaborator | The code needs one word for both |
| The app it all runs in | *never shown*; say "app", or name it | Host | Too technical |
| The AI runtime, such as Copilot or Claude | *never shown*; name it | Harness | Too technical |

- **Never use "session" for a single chat.** A session can hold several.
- **"Agent" has one exception in code.** An ID like `agent:copilot/…` means one
  particular chat. Those IDs are saved in noggin files, so they stay.
- **Never call a travel a "move".** Moving an item is something users do, and it
  plays a slide. Each animation type is defined in
  [animation-types.md](site/pages/contributors/animation-types.md).
- Noggin's own parts, such as `$shared-ui`, are named in
  [architecture-boundaries.md](architecture-boundaries.md).

## The code words in full

Never use a bare `sessionId` where a Host Session, Host Chat, and Harness
Conversation could be confused.

| Term | Code identifier | What it is | Owned by | Examples |
|---|---|---|---|---|
| **Host** | — | User-facing app/shell that owns workspaces, UI surfaces (such as canvases), and — for multi-session Hosts like VS Code Agent Host — session/chat orchestration. Every run has a Host. | — | VS Code (Agent Host), Copilot CLI, Claude Code CLI, Codex CLI, Noggin Desktop |
| **Harness** | `harness` | AI agent runtime executing the LLM + tool loop (matches VS Code's `harness` axis). Runs inside a multi-session Host or self-hosted in its own CLI Host. | — | `copilot`, `claude`, `codex` |
| **Host Session** | `hostSessionId` | Top-level container in a multi-session Host (e.g. VS Code's sidebar row). Owns workspace/worktree, git branch, PR/diff, and a flat list of 1+ Host Chats (which may use different Harnesses). Absent in single-conversation CLI Hosts. | Multi-session Host | `4535638d-...` (`ahp-session:/...`) |
| **Host Chat** | `hostChatId` | One user-facing conversation inside a Host Session: the single `main` chat or a sibling nested chat (nesting is strictly 1 level — no sub-nesting). Owns the Host's live title (including manual UI renames), live status (`inProgress`/`idle`/`archived`), and `openLink`. Absent in CLI Hosts. | Multi-session Host | Main: `4535638d-...`<br>Nested: `30707d0e-...` (`?chat=...`) |
| **Harness Conversation** | `harnessConversationId` | The Harness's own flat conversation — knows nothing about Host Sessions or Host Chats. (Copilot SDK calls it `sessionId`; Claude Code calls it `session_id`; Codex calls it `thread_id`.) Maps 1:1 behind a Host Chat in VS Code, or stands alone in a CLI Host. | Harness | `dfb4e64f-...` |
| **Collaborator** | `collaboratorId` (`by`) | Noggin's actor identity stamped in `.noggin.yaml` and shown as a chip/avatar with presence. Format: `person:<kind>/<ID>`, where the kind is `email`, `github`, `entra`, or `local` (`user` in noggins from before people could be told apart), or `agent:<harness>/<id>` (`hostChatId` in a multi-session Host so `list_sessions` presence joins across Harnesses; `harnessConversationId` in a CLI Host; bare `agent:<harness>` when a transport like basic MCP exposes no ID). | Noggin | `agent:copilot/30707d0e-...`, `agent:claude-code`, `person:email/priya@example.com` |

## Not there yet

Don't copy these. Remove each one when it's fixed.

- Some code names say "session" for a single chat, such as `isNestedSession`. So
  does the `archive_session` action in `noggin_notify`, which archives just the
  chat when it's a nested one.
