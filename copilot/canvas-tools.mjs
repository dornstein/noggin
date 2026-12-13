// Copilot-extension-only native tools for inspecting and changing this chat's
// Noggin canvas state (`noggin_list`, `noggin_open`, `noggin_close`).
//
// Free of the Copilot SDK so it can be unit-tested directly; extension.mjs
// wires it to the live host-state store, canvas servers, and session RPC.

import { fileURLToPath } from 'node:url';

import {
  discoverWorkspaceNoggins as defaultDiscoverWorkspaceNoggins,
  inspectNogginYamlFile as defaultInspectNogginFile,
  normalizeUri,
} from './host-state.mjs';

const MAX_RECENTS = 25;

function touchRecentUri(recents, uri, max = MAX_RECENTS) {
  const clean = String(uri ?? '').trim();
  if (!clean) return Array.isArray(recents) ? [...recents] : [];
  const key = normalizeUri(clean);
  const filtered = (Array.isArray(recents) ? recents : [])
    .filter((entry) => typeof entry === 'string' && entry.trim() && normalizeUri(entry) !== key);
  return [clean, ...filtered].slice(0, Math.max(1, max));
}

function failureResult(message) {
  return {
    textResultForLlm: message,
    resultType: 'failure',
    error: message,
  };
}

function formatOpenPanes(stack, metadataByNormUri = null) {
  const focusedNorm = stack.focusedUri ? normalizeUri(stack.focusedUri) : null;
  return stack.panes.map((pane) => {
    const norm = normalizeUri(pane.uri);
    const meta = metadataByNormUri?.get(norm);
    return {
      uri: pane.uri,
      ...(meta?.title ? { title: meta.title } : {}),
      expanded: Boolean(pane.expanded),
      focused: Boolean(focusedNorm && focusedNorm === norm),
      ...(typeof meta?.itemsDone === 'number' ? { itemsDone: meta.itemsDone } : {}),
      ...(typeof meta?.itemsTotal === 'number' ? { itemsTotal: meta.itemsTotal } : {}),
    };
  });
}

export const CANVAS_TOOL_DECLARATIONS = [
  {
    name: 'noggin_list',
    description:
      "List this chat's open noggins in the Noggin canvas (order, expanded/collapsed state, focus, and whether the canvas panel is open), plus noggins discovered in the workspace and recent noggin URIs.",
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'noggin_open',
    description:
      "Open a noggin in this chat's Noggin canvas pane stack — or focus, expand/collapse, or reposition it if already open. Automatically opens the Noggin canvas panel if it is currently closed.",
    parameters: {
      type: 'object',
      properties: {
        noggin: {
          type: 'string',
          description:
            'URI or path of the noggin to open (e.g. `file:///...`, `https://...`, `~/...`, or a path relative to the workspace root).',
        },
        expanded: {
          type: 'boolean',
          description:
            'Whether the pane should be expanded (default true). Pass false to collapse or open collapsed.',
        },
        collapseOthers: {
          type: 'boolean',
          description:
            'Whether to collapse other open panes. Defaults to the `panes.autoCollapseOnOpen` setting when expanding, or false when `expanded` is false.',
        },
        position: {
          type: 'string',
          description:
            'Optional target position in the pane stack: `top`, `bottom`, or a 0-based numeric index (e.g. `"1"`). Omit to keep the current position if already open or insert at the top if newly opened.',
        },
      },
      required: ['noggin'],
      additionalProperties: false,
    },
  },
  {
    name: 'noggin_close',
    description:
      "Close one or more noggins in this chat's Noggin canvas pane stack (or pass `all: true` to close every open pane). Updates any open canvas live without deleting files on disk.",
    parameters: {
      type: 'object',
      properties: {
        noggin: {
          type: 'string',
          description: 'URI or path of a single noggin to close.',
        },
        noggins: {
          type: 'array',
          items: { type: 'string' },
          description: 'URIs or paths of multiple noggins to close.',
        },
        all: {
          type: 'boolean',
          description: 'Set true to close every open noggin pane in this chat.',
        },
      },
      additionalProperties: false,
    },
  },
];

export function createCanvasTools({
  getHostState,
  getHostSessionId,
  getWorkspaceRoot,
  resolveLocation,
  openNoggin,
  getSettings,
  isCanvasOpen,
  ensureCanvasOpen,
  broadcastHostState,
  discoverWorkspaceNoggins = defaultDiscoverWorkspaceNoggins,
  inspectNogginFile = defaultInspectNogginFile,
  inArrivalOrder = (fn) => fn(),
  onInvocation,
}) {
  const handlers = {
    async noggin_list() {
      const store = await getHostState();
      const stack = store.read();
      const workspacePath = await getWorkspaceRoot();
      const canvasOpen = Boolean(await isCanvasOpen());
      const workspaceNoggins = workspacePath ? discoverWorkspaceNoggins(workspacePath) : [];

      const metadataByNormUri = new Map();
      for (const entry of workspaceNoggins) {
        if (entry?.uri) metadataByNormUri.set(normalizeUri(entry.uri), entry);
      }
      for (const pane of stack.panes) {
        const norm = normalizeUri(pane.uri);
        if (metadataByNormUri.has(norm)) continue;
        if (/^file:\/\//i.test(pane.uri)) {
          try {
            const info = inspectNogginFile(fileURLToPath(pane.uri));
            if (info) metadataByNormUri.set(norm, info);
          } catch {
            // Ignore unreadable or non-local file URIs.
          }
        }
      }

      const settings = getSettings?.();
      const rawRecents = settings?.get('recents');
      const recents = Array.isArray(rawRecents)
        ? rawRecents.filter((entry) => typeof entry === 'string' && entry.trim())
        : [];

      return JSON.stringify({
        canvasOpen,
        workspacePath: workspacePath ?? null,
        focusedUri: stack.focusedUri,
        openPanes: formatOpenPanes(stack, metadataByNormUri),
        workspaceNoggins,
        recents,
      }, null, 2);
    },

    async noggin_open(args) {
      const rawNoggin = typeof args?.noggin === 'string' ? args.noggin.trim() : '';
      if (!rawNoggin) return failureResult('noggin_open: `noggin` URI or path is required.');

      const root = await getWorkspaceRoot();
      const uri = resolveLocation(rawNoggin, root);
      const noggin = await openNoggin(uri, { watch: true });

      const store = await getHostState();
      if (!store.hasSession()) {
        await store.seedFromRootIfEmpty(getHostSessionId?.());
      }

      const settings = getSettings?.();
      const autoCollapse = settings?.get('panes.autoCollapseOnOpen') === true;
      const expanded = args?.expanded !== false;
      const collapseOthers = typeof args?.collapseOthers === 'boolean' ? args.collapseOthers : undefined;

      const stack = await store.ensureOpen(uri, {
        expanded,
        autoCollapse,
        collapseOthers,
        position: args?.position,
      });

      if (settings && typeof settings.set === 'function') {
        const prev = settings.get('recents');
        const next = touchRecentUri(prev, uri);
        await Promise.resolve(settings.set('recents', next)).catch(() => {});
      }

      broadcastHostState?.(stack);

      const openOutcome = ensureCanvasOpen ? await ensureCanvasOpen() : { opened: false };
      const canvasOpen = Boolean(openOutcome?.opened);

      return JSON.stringify({
        uri,
        ...(noggin?.title ? { title: noggin.title } : {}),
        canvasOpen,
        ...(openOutcome?.error ? { canvasOpenError: openOutcome.error } : {}),
        focusedUri: stack.focusedUri,
        openPanes: formatOpenPanes(stack),
      }, null, 2);
    },

    async noggin_close(args) {
      const all = args?.all === true;
      const rawInputs = [];
      if (typeof args?.noggin === 'string' && args.noggin.trim()) {
        rawInputs.push(args.noggin.trim());
      }
      if (Array.isArray(args?.noggins)) {
        for (const item of args.noggins) {
          if (typeof item === 'string' && item.trim()) rawInputs.push(item.trim());
        }
      }
      if (!all && rawInputs.length === 0) {
        return failureResult('noggin_close: provide `noggin`, `noggins`, or `all: true`.');
      }

      const root = await getWorkspaceRoot();
      const resolvedUris = rawInputs.map((entry) => resolveLocation(entry, root));

      const store = await getHostState();
      const { panes, focusedUri, closed } = await store.close(resolvedUris, { all });
      if (closed.length > 0) {
        broadcastHostState?.({ panes, focusedUri });
      }

      return JSON.stringify({
        closed,
        focusedUri,
        openPanes: formatOpenPanes({ panes, focusedUri }),
      }, null, 2);
    },
  };

  return CANVAS_TOOL_DECLARATIONS.map((declaration) => ({
    ...declaration,
    handler: (args, invocation) => inArrivalOrder(async () => {
      try {
        onInvocation?.(invocation);
        return await handlers[declaration.name](args ?? {});
      } catch (error) {
        return failureResult(`${declaration.name}: ${error?.message ?? String(error)}`);
      }
    }),
  }));
}
