# @noggin/ui

Shared React component library for noggin UIs. Consumed by the
[Copilot plugin canvas](../copilot/canvas/), the [desktop app](../desktop/),
and the [docs site playground](../docs/site/playground/).

## Why this exists

The same tree-of-items + details-pane + quick-add + note-editor surface
was being built independently in each host. They drifted (different
drag-drop behaviour, different markdown rendering, different keyboard
shortcuts). One canonical implementation here means a bug fix in one
place reaches every host on the next sync.

## Architecture

Components take **handler props**, never call host APIs directly.
Every verb is a prop:

```tsx
<NogginTree
  nodes={view.items}
  onToggleDone={(path, done) => done ? host.edit({path, done: false}) : host.done({path})}
  onMove={(fromPath, kind, anchorPath) => host.move({path: fromPath, placement: {kind, anchor: anchorPath}})}
  // …
/>
```

Hosts wire the handler props to their transport — Electron IPC, HTTP
SSE/POST, postMessage, or browser-local in-process calls. The components
themselves are pure React.

## What's here

| Component | Purpose |
|---|---|
| `<NogginTree>` | Natural, Flow, Pulse, and read-only Markdown views. Editable views use react-arborist for virtualization + drag-drop. |
| `<NogginDetails>` | Selected-item details: state pill, path chip, notes list (markdown rendered), inline note editor with live preview. |
| `<NogginContextMenu>` | Reusable popup context menu. |
| `<NogginNoteEditor>` | CodeMirror-based markdown editor with syntax highlighting + live preview pane. Used inside Details and standalone. |
| `<Icon>` | Codicon helper. |
| `tokens.css` | Design-token palette + spacing + typography variables. Host can override or pass its own. |

Pulse rows place the collaborator and timestamp below the item ID/title
when the row is 600px wide or narrower, leaving more room for the title.

### Markdown view

The fourth view renders the entire noggin as a read-only document in
natural tree order, including completed and paused items, all notes
(oldest first), prerequisites, and this noggin's instructions. Linked
placements jump to the item's canonical section instead of repeating its
notes and children. Existing search and hidden-state settings do not
filter this view and are preserved when switching back.

The document uses the shared theme tokens, state glyphs, note Markdown
renderer, and `item.titlePrefix` label preference. A wide reading outline becomes
an **On this page** menu in narrow hosts. Live changes preserve the
reading position. Hosts can supply `emptyState` to keep their existing
first-item UI in editable views while retaining the view selector; an
empty Markdown view never offers mutations.

## Consumption

The library is a private workspace package (not published to npm yet —
we'll move to public when a third party asks). Consumers add it via
relative path in their `package.json`:

```json
"dependencies": {
  "@noggin/ui": "file:../ui"
}
```

Then `import { NogginTree } from '@noggin/ui'` and `import '@noggin/ui/styles.css'`
in the bundle.

## Versioning

Same unified version as the rest of the repo (`engine/package.json`).
`scripts/bump-version.mjs` bumps `ui/package.json` alongside everyone
else; no separate cadence.
