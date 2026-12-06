---
title: Quickstart
slug: "quickstart/"
---

# Quickstart

Pick the environment you're going to use noggin in. Each page below
covers install *and* your first five minutes in one place. The same
noggin file (and the same items inside it) works across all of
them — they're different *experiences* over the same data, not
different products.

<div class="card-grid">
  <a class="card" href="agent/">
    <h3>Agent plugin &amp; canvas</h3>
    <p>Use noggin through GitHub Copilot (with the live Noggin canvas), Claude Code, or OpenAI Codex — the agent picks the verbs for you.</p>
  </a>
  <a class="card" href="desktop/">
    <h3>Desktop app</h3>
    <p>Standalone Windows app — the same drag-and-drop tree and details UI as the Copilot canvas, with a sidebar that can juggle multiple noggins.</p>
  </a>
  <a class="card" href="cli/">
    <h3>Bare CLI</h3>
    <p>Drive noggin from your terminal with <code>noggin add</code>, <code>noggin show</code>, etc.</p>
  </a>
  <a class="card" href="api/">
    <h3>JavaScript / Node</h3>
    <p>Embed noggin in your own tool. <code>fileNoggin()</code>, verb methods, events, serializers.</p>
  </a>
</div>

## What they all have in common

- Items form a **tree**. Each item has a title, a status (pending,
  in progress, or done; it can also be paused), a
  created-at timestamp, append-only notes, and a record of who
  changed it last and when.
- Items are addressed by **path** — an outline number like `1.2.3` —
  or by their stable **key**.
- The same on-disk file (YAML by default) backs every experience, so
  you can drive noggin from the Copilot canvas or desktop app in one
  window and the CLI in another and they'll stay in sync.

If you're not sure which to pick: the [agent plugin](agent/) is the
most ergonomic if you work in Copilot, Claude Code, or Codex (and
includes the live Copilot canvas), while the [desktop app](desktop/)
is the pick for a standalone window that can juggle several noggins
at once.
