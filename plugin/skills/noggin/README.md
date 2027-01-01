<!-- AUTO-SYNCED FROM cli/README.md — DO NOT EDIT HERE. -->
<!-- Edit the source and run: node scripts/sync-skill.mjs -->

# noggin-cli

A working-memory tree for in-flight work — your second brain for
the stuff you can't fit in your head.

Items form a tree: any item can have child items, and several can
be in flight at once. A path is an outline number like `1.2.3`; an
item's key works anywhere a path does. Done items stay in the tree
under their parent so you can see what got finished. Lives in `~/.noggin.yaml` by
default; the YAML file is the source of truth.

This package is the **CLI**. The stdio MCP server for agent hosts
lives in a separate package, [`noggin-mcp`](https://www.npmjs.com/package/noggin-mcp).

---

## 📖 Full docs

This README is intentionally short. Everything else lives on the
**[noggin docs site](https://dornstein.github.io/noggin/)**:

- **[Quickstart](https://dornstein.github.io/noggin/quickstart/)** — agent plugin & Copilot canvas, desktop app, bare CLI, JavaScript API
- **[CLI reference](https://dornstein.github.io/noggin/cli/)** — every verb, every flag, generated from the binary
- **[Verb demo](https://dornstein.github.io/noggin/demo/)** — side-by-side human vs JSON output, real CLI runs
- **[MCP server](https://dornstein.github.io/noggin/mcp/)** — tools the agent sees over stdio
- **[Document schema](https://dornstein.github.io/noggin/schema/)** — the `NogginDocument` shape and invariants
- **[Response envelope](https://dornstein.github.io/noggin/envelope/)** — JSON wrapper around the CLI's `--json` output
- **[Text tree format](https://dornstein.github.io/noggin/text-format/)** — the tree the CLI prints and agent tools return
- **[Playground](https://dornstein.github.io/noggin/playground/)** — try noggin in your browser, no install

Agent-facing instructions live in the [SKILL.md](https://github.com/dornstein/noggin/blob/main/engine/SKILL.md)
shipped with every noggin distribution.

## Quick start

```bash
# Install the CLI globally
npm install -g noggin-cli

# Or run ad-hoc via npx
npx -y noggin-cli noggin add "ship v1"
npx -y noggin-cli noggin show
```

The package ships one bin, `noggin`. For the MCP server, install
[`noggin-mcp`](https://www.npmjs.com/package/noggin-mcp) separately.

## Who made the change

Each change records who made it. That's the ID you work under in noggin's apps.
If you haven't picked one there, noggin starts with your git email.

To record someone else, pass `--by`, or set `NOGGIN_BY` for a whole script:

```bash
noggin add "check the logs" --by agent:nightly-build
```

## License

[MIT](LICENSE).

