# Plans

This folder holds **design proposals** — point-in-time snapshots of
what we *intended* to build before we built it.

Plans are intentionally **not maintained**. Once a plan is implemented
(or abandoned), it captures the thinking from that moment. The actual
current behaviour lives in code and in the regular docs under
[`../`](../) and the per-package READMEs. If a plan and the code
disagree, the code is correct.

For the **why behind product decisions** — the cognitive-science
basis for noggin's shape — see [`../cognitive-foundations/`](../cognitive-foundations/),
which (unlike this folder) is meant to evolve over time.

## Convention

Each plan is a markdown file with YAML frontmatter:

```yaml
---
title: Short human title
status: proposed | implemented | abandoned | superseded
date: YYYY-MM-DD            # when the plan was written
implemented:                # commits/PRs that landed it (when status: implemented)
  - <sha> - <short message>
superseded_by: <filename>   # when status: superseded
---
```

File naming: `YYYY-MM-<slug>.md`. The date prefix sorts them
chronologically; the slug should be a short topic.

## Index

| Plan | Status | Topic |
|---|---|---|
| [`2026-06-api-extraction.md`](2026-06-api-extraction.md) | implemented | Extracting `cli/noggin-api.mjs` out of `cli/cli.mjs`; making the extension import the API in-process instead of shelling out |
| [`2026-06-public-api-and-backends.md`](2026-06-public-api-and-backends.md) | implemented | Formalizing the public API; pluggable providers; async verbs |
| [`2026-06-noggin-rpc.md`](2026-06-noggin-rpc.md) | proposed | Unified `noggin-rpc` protocol; host-side providers; optimistic UI |
| [`2026-07-runtime-auth-and-authenticated-providers.md`](2026-07-runtime-auth-and-authenticated-providers.md) | proposed | Auth broker + credential store + sign-in strategies so providers can talk to services (Graph, GitHub, Notion, Jira, …) without each rolling its own auth |
| [`2026-12-agent-co-maintenance.md`](2026-12-agent-co-maintenance.md) | proposed | Agent as noggin co-maintainer: layered instructions, change attribution, hook switches, fading author icons |
| [`2026-12-markdown-plan-noggins.md`](2026-12-markdown-plan-noggins.md) | proposed | Plan as Noggin: mutable item `description`, content-sniffed Markdown codec inside `file://`, companion format spec ([`2026-12-markdown-noggin-format.md`](2026-12-markdown-noggin-format.md)), and woven example ([`2026-12-agent-co-maintenance.noggin-example.md`](2026-12-agent-co-maintenance.noggin-example.md)) |
| [`2026-12-reliable-saving.md`](2026-12-reliable-saving.md) | proposed | Reliable saving: a safer way to save `.noggin.yaml` and settings; a small database for cards and panel state |
| [`2026-12-live-chat-details-in-database.md`](2026-12-live-chat-details-in-database.md) | proposed | Live chat details (folder, branch, last active, what an agent is reading) move from the noggin file to the computer's database |
| [`2026-12-chat-artifacts-on-collaborators.md`](2026-12-chat-artifacts-on-collaborators.md) | proposed | Chat artifacts and references on collaborator cards, saved with the other chat details; builds on the plan above |

## Adding a plan

1. Draft the design document with the frontmatter above (status:
   proposed).
2. Discuss / iterate. Land the file on `main` once the design is
   stable enough to start building from.
3. As you implement, leave the plan unchanged. The code is the
   source of truth for *what's true*; the plan is the source of
   truth for *why we did it that way*.
4. When the work lands, update frontmatter to `status: implemented`
   and add the commit SHAs under `implemented:`.
5. Add a row to the index above.

If the plan never ships, mark it `status: abandoned` with a one-line
note in the body about why. Don't delete it — the "we considered this
and rejected it for X" record is the point.
