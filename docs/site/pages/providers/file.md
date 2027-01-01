---
title: File provider
slug: "providers/file/"
---

# File provider

The file provider backs a noggin with a single YAML document on
disk, atomically writes on every mutation, and watches the file
for outside changes so live noggins stay in sync when another
process (the CLI, a peer editor) updates the same file.

## At a glance

| | |
| --- | --- |
| **Scheme** | `file://` |
| **Module** | `@noggin/engine/providers/file` |
| **Loaded by** | CLI, MCP, desktop, extension (on import) |
| **Persistent** | Yes — single YAML file on disk |
| **Read-only** | No |
| **Cross-process** | Lock-coordinated atomic writes + filesystem watcher |
| **Read accessors** | Synchronous against the last-known document |

## When to use

This is the workhorse. Use it when you want a real noggin you can
commit, share via a shared drive, edit in a text editor, or open
from multiple processes simultaneously (CLI + extension + agent).

## Quick start

```ts
import { openNoggin } from '@noggin/engine';
import '@noggin/engine/providers/file';

const noggin = await openNoggin('file:///work/today.yaml');
await noggin.add({ title: 'ship v1', by: 'person:email/priya@example.com' });
await noggin.dispose();
```

Got a raw filesystem path (from a file-open dialog, a CLI flag, a
drop event)? Use the direct factory — it accepts absolute,
relative, and `~`-prefixed paths and skips the URI construction:

```ts
import { openFileNoggin } from '@noggin/engine/providers/file';

const noggin = await openFileNoggin('~/.noggin.yaml');
```

The file is created on first write if it doesn't exist. A missing
file yields an empty noggin (no items); an empty one is an error,
because it's more likely a save someone else is still making.

To make a new noggin file at once, or save a copy of any noggin as a
file, use `createFileNoggin`. It returns the new noggin's URI:

```ts
import { createFileNoggin } from '@noggin/engine/providers/file';

const uri = await createFileNoggin('~/work.noggin.yaml', { title: 'Work' });
await createFileNoggin('./backup.yaml', { from: noggin, replace: true });
```

Without `replace`, a file that already exists is left alone.

## URL syntax

| Form | Meaning |
| --- | --- |
| `file:///absolute/path.yaml` | Standard `file://` URL |
| `file://./relative/path.yaml` | Relative path embedded after `file://` (resolved against `process.cwd()`) |
| `file://~/.noggin.yaml` | `~` expansion is performed at open time |

Raw filesystem paths (`/abs/path.yaml`, `./relative.yaml`,
`~/x.yaml`) do **not** work with `openNoggin` — every URI requires
an explicit scheme. Use `openFileNoggin(path)` or convert the path
to a `file://` URI at your host's boundary.

## Persistence and behaviour

- **Atomic writes.** Every change is written to a new file, flushed
  to disk, then swapped in for the old one. Readers never see a
  half-written file, and a process killed at any point leaves either
  the old version or the new one.
- **Cross-process locking.** Processes changing the same file take
  turns, using a lock the operating system releases when its holder
  exits or crashes. A lock can't be left behind, so nothing guesses
  whether one is stale, and nothing takes one from a process that's
  only slow.
- **Changes made by other programs.** A git checkout or an editor
  doesn't know about the lock. If the file changes while a verb is
  saving, the verb is applied again to the new contents. A file that's
  suddenly empty or missing isn't saved over: the provider waits up to
  3 seconds for its contents to come back, then fails.
- **The `.saving` folder.** `work.yaml.saving/`, beside `work.yaml`,
  holds the lock. It ignores itself in git. Nothing in it needs keeping,
  and it's created again if it's deleted.
- **Watching for changes.** `onDidChange` fires not only for in-process
  mutations but also when another process (the CLI, an editor) writes
  to the same file. The provider re-reads, diffs against the last
  known document, and fires a `ChangeEvent` describing exactly what
  changed — same shape as an in-process mutation. On macOS and Linux,
  `watch: true` uses `fs.watch`. On Windows it polls every 250 ms
  instead, because a long-lived `fs.watch` there can keep a CPU core
  busy.
- **Polling safety net.** `fs.watch` is best-effort: it silently
  drops events on some network filesystems and inside some
  containers, and on macOS can take a few hundred milliseconds to
  notice a rename-based atomic write. So the provider also runs a
  short `fs.statSync` poll (default 2000 ms) alongside the watcher.
  On the fast path it's a single `mtimeMs` compare and returns
  immediately; only when the mtime moves does it schedule a full
  re-read + diff. Set `pollIntervalMs: 0` to disable; on Windows,
  `watch: true` then falls back to `fs.watch`.
- **Schema versioning.** The on-disk document carries a
  `schemaVersion` field. The provider rejects unknown versions with
  `NogginError({ code: 'schema-version-mismatch' })` rather than
  silently truncating future fields.

## Options

`openFileNoggin(path, opts?)` (and the equivalent
`openNoggin('file://...', opts?)`) accept:

| Option | Default | Purpose |
| --- | --- | --- |
| `watch` | `false` | React quickly to external writes: with `fs.watch`, or on Windows by polling more often. Set to `true` for hosts that show the noggin live. |
| `pollIntervalMs` | `2000` (`250` on Windows with `watch: true`) | Interval (ms) for the stat poll. Set to `0` to disable. |
| `lockTimeout` | `30000` | Max ms a change can take, from when it's asked for. A change that runs out of time fails and isn't saved. |

## Error codes you might see

| Code | When |
| --- | --- |
| `no-location` | `openNoggin('file://')` with no path |
| `schema-version-mismatch` | The YAML on disk declares a `schemaVersion` the engine doesn't know |
| `invalid-document` | The YAML parses but fails structural validation (e.g. dangling `parentKey`) |
| `lock-timeout` | Another process held the lock past `lockTimeout`. The message names the process. The change wasn't saved. |
| `no-file` | The file was deleted while the noggin was open. Open it again to start a new noggin. |
| `io` | The file or its folder can't be read or written, stayed empty, or never stopped changing |

## Related

- [`memory://`](../memory/) for a non-persistent equivalent
- [Noggin schema](../../schema/) — the on-disk format
- [CLI reference → `where`](../../cli/) — show which file a CLI
  invocation resolves to
