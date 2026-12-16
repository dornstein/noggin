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

function formatOpenNoggins(stack, metadataByNormUri = null) {
  const activeNorm = stack.focusedUri ? normalizeUri(stack.focusedUri) : null;
  return stack.panes.map((pane) => {
    const norm = normalizeUri(pane.uri);
    const meta = metadataByNormUri?.get(norm);
    return {
      uri: pane.uri,
      ...(meta?.title ? { title: meta.title } : {}),
      active: Boolean(activeNorm && activeNorm === norm),
      ...(typeof meta?.itemsDone === 'number' ? { itemsDone: meta.itemsDone } : {}),
      ...(typeof meta?.itemsTotal === 'number' ? { itemsTotal: meta.itemsTotal } : {}),
    };
  });
}

export const CANVAS_TOOL_DECLARATIONS = [
  {
    name: 'noggin_list',
    description:
      "List this chat's currently open noggin in the Noggin canvas (plus whether the canvas panel is open, noggins discovered in the workspace, and recent noggin URIs).",
    parameters: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'noggin_open',
    description:
      "Open a noggin in this chat's Noggin canvas (replacing any currently open noggin in this chat). Automatically opens or reveals the Noggin canvas panel.",
    parameters: {
      type: 'object',
      properties: {
        noggin: {
          type: 'string',
          description:
            'URI or path of the noggin to open (e.g. `file:///...`, `https://...`, `~/...`, or a path relative to the workspace root).',
        },
      },
      required: ['noggin'],
      additionalProperties: false,
    },
  },
  {
    name: 'noggin_close',
    description:
      "Close this chat's currently open noggin in the Noggin canvas, leaving the canvas open on the empty launcher without deleting any files on disk.",
    parameters: {
      type: 'object',
      properties: {
        noggin: {
          type: 'string',
          description: 'Optional URI or path of the noggin to close (closes only if it matches the currently open noggin). Omit to close whatever noggin is currently open.',
        },
        noggins: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of URIs or paths to close if currently open.',
        },
        all: {
          type: 'boolean',
          description: 'Set true to close the currently open noggin (same as omitting arguments).',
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
  onNogginChanged,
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

      const openNoggins = formatOpenNoggins(stack, metadataByNormUri);
      const activeEntry = openNoggins.find((entry) => entry.active) ?? null;
      const activeNoggin = activeEntry
        ? {
            uri: activeEntry.uri,
            ...(activeEntry.title ? { title: activeEntry.title } : {}),
            ...(typeof activeEntry.itemsDone === 'number' ? { itemsDone: activeEntry.itemsDone } : {}),
            ...(typeof activeEntry.itemsTotal === 'number' ? { itemsTotal: activeEntry.itemsTotal } : {}),
          }
        : null;

      return JSON.stringify({
        canvasOpen,
        workspacePath: workspacePath ?? null,
        activeUri: stack.focusedUri,
        activeNoggin,
        openNoggins,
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
      const settings = getSettings?.();
      const stack = await store.ensureOpen(uri);

      if (settings && typeof settings.set === 'function') {
        const prev = settings.get('recents');
        const next = touchRecentUri(prev, uri);
        await Promise.resolve(settings.set('recents', next)).catch(() => {});
      }

      broadcastHostState?.(stack);

      const openOutcome = ensureCanvasOpen
        ? await ensureCanvasOpen({ reveal: true, uri })
        : { opened: false };
      const canvasOpen = Boolean(openOutcome?.opened);
      await onNogginChanged?.(stack.focusedUri ?? null);

      return JSON.stringify({
        uri,
        ...(noggin?.title ? { title: noggin.title } : {}),
        canvasOpen,
        ...(openOutcome?.error ? { canvasOpenError: openOutcome.error } : {}),
        activeUri: stack.focusedUri,
        openNoggins: formatOpenNoggins(stack),
      }, null, 2);
    },

    async noggin_close(args) {
      const rawInputs = [];
      if (typeof args?.noggin === 'string' && args.noggin.trim()) {
        rawInputs.push(args.noggin.trim());
      }
      if (Array.isArray(args?.noggins)) {
        for (const item of args.noggins) {
          if (typeof item === 'string' && item.trim()) rawInputs.push(item.trim());
        }
      }
      const all = args?.all === true || rawInputs.length === 0;

      const root = await getWorkspaceRoot();
      const resolvedUris = rawInputs.map((entry) => resolveLocation(entry, root));

      const store = await getHostState();
      const { panes, focusedUri, closed } = await store.close(resolvedUris, { all });
      if (closed.length > 0) {
        broadcastHostState?.({ panes, focusedUri });
        await onNogginChanged?.(focusedUri ?? null);
      }

      return JSON.stringify({
        closed,
        activeUri: focusedUri,
        openNoggins: formatOpenNoggins({ panes, focusedUri }),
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
