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
| `<NogginTree>` | Orient, Natural, Flow, and Pulse views. Natural and Flow use react-arborist for virtualization and drag-and-drop. |
| `<NogginExportDialog>` | Copy or save the whole noggin as Markdown, with optional notes. |
| `<NogginDetails>` | Selected-item details: state pill, path chip, notes list (markdown rendered), inline note editor with live preview. |
| `<NogginContextMenu>` | Reusable popup context menu. |
| `<NogginNoteEditor>` | CodeMirror-based markdown editor with syntax highlighting + live preview pane. Used inside Details and standalone. |
| `<Icon>` | Codicon helper. |
| `tokens.css` | Design-token palette + spacing + typography variables. Host can override or pass its own. |

Pulse rows place the collaborator and timestamp below the item ID/title
when the row is 600px wide or narrower, leaving more room for the title.

### Markdown export

In the global menu, choose **Export to Markdown…**. The export always uses
the whole noggin; it ignores your current view, search, and filters. Select
**Include notes** if you want notes in the export, then choose **Copy to
Clipboard** or **Save as…**.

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
