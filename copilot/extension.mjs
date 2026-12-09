// noggin Copilot SDK extension: a canvas that shows the workspace's noggin
// live, plus native tools (the MCP tool table from ../mcp/tools.mjs) the
// agent uses to change it. The canvas page (built from ./canvas/) runs the
// shared @noggin/ui tree and details over noggin-rpc; its rpc server and
// the tools open the same location URL, so the engine's openNoggin dedupe
// gives them one watched engine instance and tool calls show up in the
// canvas immediately. Edits from elsewhere (CLI, desktop app, another
// session) arrive via the file provider's watcher.
//
// The canvas also shows the agent's own todo list (the runtime's session SQL
// todos, see ./agent-todos.mjs) in a separate, read-only panel.
//
// Session hooks (./hooks.mjs) keep the agent maintaining the workspace
// noggin: they inject the protocol and instructions, and nudge it when its
// work and the noggin drift apart. The extension starts with the session (no
// extension.json, so no lazy activation) and switches the plugin's noggin MCP
// server off for the session, since these tools replace it.
//
// Bundled by scripts/sync-skill.mjs into plugin/extensions/noggin/.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { CanvasError, createCanvas, joinSession } from '@github/copilot-sdk/extension';

import { TOOLS, openNogginByLocation, toolResultText, toolErrorText } from '../mcp/tools.mjs';
import { openFileSettingsStore } from '../settings/src/file-store.ts';
import { createAgentTodoFeed } from './agent-todos.mjs';
import { cleanTitle, readHostSession } from './chat-title.mjs';
import { startCanvasServer } from './canvas-server.mjs';
import { CANVAS, TOOL_DECLARATIONS, WORKSPACE_NOGGIN_FILE } from './declarations.mjs';
import { createNogginHooks } from './hooks.mjs';
import { createStalenessMonitor } from './staleness.mjs';
import { captureTransaction, toolChanges } from './summary.mjs';

const EXTENSION_FILE = fileURLToPath(import.meta.url);
const ASSETS_DIR = fileURLToPath(new URL('./canvas/', import.meta.url));
// The plugin's skill copy, which carries the protocol the hooks inject.
const SKILL_FILE = fileURLToPath(new URL('../../skills/noggin/SKILL.md', import.meta.url));
const MCP_SERVER_NAME = 'noggin';

const staleness = createStalenessMonitor({
  files: [
    EXTENSION_FILE,
    path.join(ASSETS_DIR, 'canvas.js'),
    path.join(ASSETS_DIR, 'canvas.css'),
  ],
});

let joined;
let currentSessionId;
let hostSessionId;
let currentChatTitle;
let titleRefresh;
let titleLookupError;

/**
 * Look up the latest chat title recorded in this session's local event log
 * (for sessions that were already titled before the extension loaded/reloaded).
 */
function readTitleFromSessionEvents(sessionId) {
  if (!sessionId) return undefined;
  const copilotHome = process.env.COPILOT_HOME || path.join(os.homedir(), '.copilot');
  const eventsPath = path.join(copilotHome, 'session-state', sessionId, 'events.jsonl');
  try {
    if (!fs.existsSync(eventsPath)) return undefined;
    const text = fs.readFileSync(eventsPath, 'utf8');
    let found;
    for (const line of text.split('\n')) {
      if (!line) continue;
      if (!line.includes('session.title_changed') && !line.includes('rename_chat')) continue;
      try {
        const ev = JSON.parse(line);
        if (ev.type === 'session.title_changed') {
          const t = cleanTitle(ev.data?.title);
          if (t) found = t;
        } else if (ev.type === 'tool.execution_start' && ev.data?.toolName === 'rename_chat') {
          const t = cleanTitle(ev.data?.arguments?.title);
          if (t) found = t;
        }
      } catch { /* skip malformed line */ }
    }
    return found;
  } catch {
    return undefined;
  }
}

function collaboratorSessionId(fallbackSessionId) {
  return hostSessionId ?? fallbackSessionId ?? currentSessionId ?? 'unknown';
}

async function resolveHostSession(sessionId) {
  if (!titleRefresh) {
    titleRefresh = (async () => {
      try {
        const info = await readHostSession(await joined);
        if (info.id) hostSessionId = info.id;
        await updateChatTitle(info.title, collaboratorSessionId(sessionId));
        titleLookupError = undefined;
      } catch (error) {
        const message = `noggin: couldn't refresh the chat title: ${error?.message ?? error}`;
        if (message !== titleLookupError) logWarning(message);
        titleLookupError = message;
        currentChatTitle ??= readTitleFromSessionEvents(sessionId);
      }
      return { sessionId: collaboratorSessionId(sessionId), title: currentChatTitle };
    })().finally(() => { titleRefresh = undefined; });
  }
  return titleRefresh;
}

async function updateChatTitle(title, sessionId = collaboratorSessionId()) {
  const cleaned = cleanTitle(title);
  if (!cleaned) return;
  currentChatTitle = cleaned;
  if (!sessionId || sessionId === 'unknown') return;
  try {
    const noggin = await workspaceNoggin();
    if (!noggin || noggin.readOnly) return;
    const id = `agent:copilot/${sessionId}`;
    await noggin.transact((doc) => {
      const collaborator = doc.collaborators?.find((c) => c.id === id);
      if (!collaborator || collaborator.name === cleaned) return { ops: [] };
      return { ops: [{ type: 'recordCollaborator', id, at: new Date().toISOString(), name: cleaned }] };
    });
  } catch (error) {
    logWarning(`noggin: couldn't update the collaborator name: ${error?.message ?? error}`);
  }
}

const agentTodos = createAgentTodoFeed(async () => {
  const plan = (await joined).rpc.plan;
  return typeof plan?.readSqlTodosWithDependencies === 'function' ? plan.readSqlTodosWithDependencies() : null;
});

async function workspaceRoot() {
  const session = await joined;
  const ws = await session.rpc.workspaces.getWorkspace().catch(() => undefined);
  return ws?.workspace?.cwd ?? process.cwd();
}

// Every file location becomes one canonical file:// URL, so the tools, the
// canvas, and the canvas page's rpc server all share one engine instance.
function resolveLocation(location, root) {
  const loc = typeof location === 'string' ? location.trim() : '';
  if (!loc) return pathToFileURL(path.join(root, WORKSPACE_NOGGIN_FILE)).href;
  if (/^file:\/\//i.test(loc)) return pathToFileURL(fileURLToPath(loc)).href;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(loc)) return loc;
  if (loc === '~' || loc.startsWith('~/') || loc.startsWith('~\\')) {
    return pathToFileURL(path.join(os.homedir(), loc.slice(1))).href;
  }
  return pathToFileURL(path.resolve(root, loc)).href;
}

function logWarning(message) {
  joined.then((s) => s.log(message, { level: 'warning' })).catch(() => {});
}

// The hooks only act in a workspace that already has a noggin file, so
// sessions don't start a noggin the user didn't ask for.
async function workspaceNoggin() {
  const location = resolveLocation(undefined, await workspaceRoot());
  if (!fs.existsSync(fileURLToPath(location))) return null;
  return openNogginByLocation(location, { watch: true });
}

const nogginHooks = createNogginHooks({
  setting: (id) => settingsStore().get(id),
  workspaceNoggin,
  readSkill: () => fs.readFileSync(SKILL_FILE, 'utf8'),
  log: logWarning,
  byIds: async (invocation) => {
    const sdkId = invocation?.sessionId;
    if (sdkId) currentSessionId = sdkId;
    const host = await resolveHostSession(sdkId);
    const ids = new Set();
    if (host?.sessionId) ids.add(`agent:copilot/${host.sessionId}`);
    if (sdkId) ids.add(`agent:copilot/${sdkId}`);
    return [...ids];
  },
});

// Tool calls that only read leave the turn's "changed the noggin" flag alone.
const READ_ONLY_TOOLS = new Set(['noggin_show', 'noggin_where', 'noggin_providers']);
const changesNoggin = (name, input) => !READ_ONLY_TOOLS.has(name)
  && (name !== 'noggin_instructions' || input.replace !== undefined || input.append !== undefined)
  && (name !== 'noggin_title' || input.set !== undefined);

function canvasTitle(location, nogginTitle) {
  if (nogginTitle) return `Noggin: ${nogginTitle}`;
  if (!/^file:\/\//i.test(location)) return `Noggin: ${location}`;
  return `Noggin: ${path.basename(path.dirname(fileURLToPath(location)))}`;
}

// Tool calls run one at a time, in the order they arrive. Each call awaits a
// workspace lookup (a round trip to the runtime) before its verb reaches the
// engine's queue, so calls issued together could otherwise overtake each
// other there and land out of order.
let lastCall = Promise.resolve();
function inArrivalOrder(run) {
  const result = lastCall.then(run);
  lastCall = result.catch(() => {});
  return result;
}

const tools = TOOL_DECLARATIONS.map((declaration) => {
  const tool = TOOLS.find((t) => t.name === declaration.name);
  return {
    ...declaration,
    handler: (args, invocation) => inArrivalOrder(async () => {
      const input = { ...(args ?? {}) };
      const sessionId = invocation?.sessionId;
      if (sessionId) currentSessionId = sessionId;
      const host = await resolveHostSession(sessionId);
      const by = `agent:copilot/${host.sessionId}`;
      const byName = host.title;
      const changing = changesNoggin(tool.name, input);
      try {
        const root = await workspaceRoot();
        let data;
        let before;
        let after;
        if (tool.skipNoggin) {
          for (const key of ['from', 'to']) {
            if (typeof input[key] === 'string' && input[key].trim()) input[key] = resolveLocation(input[key], root);
          }
          data = await tool.handler(input, undefined, by, settingsStore(), byName);
        } else {
          input.noggin = resolveLocation(input.noggin, root);
          const noggin = await openNogginByLocation(input.noggin, { watch: true });
          const tx = changing ? captureTransaction(noggin.location) : null;
          data = await tool.handler(input, noggin, by, settingsStore(), byName, tx ? { onTransaction: tx.onTransaction } : undefined);
          before = tx?.before;
          after = tx?.after;
        }
        const text = toolResultText(tool, data, input);
        if (!changing) return text;
        nogginHooks.noteNogginChanged();
        const line = nogginHooks.recordChanges(toolChanges(tool.name, { input, data, before, after }));
        return line ? `${text.trimEnd()}\n\nSummary line: ${line}` : text;
      } catch (error) {
        const text = toolErrorText(tool.name, error);
        return { textResultForLlm: text, resultType: 'failure', error: text };
      }
    }),
  };
});

// instanceId -> { location, ready: Promise<server> }
const instances = new Map();
let titleTimer;

// The machine-wide settings file (~/.noggin/settings.json), shared by every
// canvas page this process serves and by the tools.
let settings;
function settingsStore() {
  settings ??= openFileSettingsStore({
    onError: (error) => logWarning(`noggin settings: ${error.message}`),
  });
  return settings;
}

// Opening through the tools' cache first reports a bad location as a
// CanvasError, and keeps the shared engine instance alive between page
// reloads.
async function openInstance(location) {
  let noggin;
  try {
    noggin = await openNogginByLocation(location, { watch: true });
  } catch (error) {
    throw new CanvasError('noggin-open-failed', `Couldn't open the noggin at ${location}: ${error?.message ?? error}`);
  }
  const server = await startCanvasServer({
    location,
    assetsDir: ASSETS_DIR,
    agentTodos,
    settings: settingsStore(),
    staleness,
    reloadExtensions: async () => {
      const s = await joined;
      try {
        await s.rpc.extensions.reload();
      } catch (error) {
        // Reloading disposes this process's JSON-RPC connection before killing
        // it, which rejects the pending request with -32097 / "connection got
        // disposed". That means the reload succeeded.
        const msg = String(error?.message ?? error);
        if (error?.code === -32097 || /connection (?:got )?disposed|connection is closed/i.test(msg)) {
          return;
        }
        throw error;
      }
    },
  });
  return { server, noggin };
}

const canvas = createCanvas({
  ...CANVAS,
  open: async ({ instanceId, input }) => {
    const location = resolveLocation(input?.noggin, await workspaceRoot());
    let entry = instances.get(instanceId);
    if (!entry || entry.location !== location) {
      const previous = entry;
      entry = { location, ready: openInstance(location) };
      instances.set(instanceId, entry);
      entry.ready.catch(() => { if (instances.get(instanceId) === entry) instances.delete(instanceId); });
      previous?.ready.then(({ server }) => server.close(), () => {});
    }
    const { server, noggin } = await entry.ready;
    await resolveHostSession(currentSessionId);
    titleTimer ??= setInterval(() => { void resolveHostSession(currentSessionId); }, 5000);
    titleTimer.unref();
    return { url: server.url, title: canvasTitle(location, noggin.title) };
  },
  onClose: async ({ instanceId }) => {
    const entry = instances.get(instanceId);
    instances.delete(instanceId);
    if (instances.size === 0) {
      clearInterval(titleTimer);
      titleTimer = undefined;
    }
    entry?.ready.then(({ server }) => server.close(), () => {});
  },
});

joined = joinSession({ canvases: [canvas], tools, hooks: nogginHooks.hooks });
const session = await joined;
currentSessionId = session.sessionId;
session.on('session.todos_changed', () => {
  void agentTodos.refresh();
  nogginHooks.noteTodosChanged();
});
session.on('session.compaction_complete', () => nogginHooks.noteCompaction());
session.on('session.title_changed', (ev) => {
  if (hostSessionId) void resolveHostSession(currentSessionId);
  else void updateChatTitle(ev?.data?.title);
});

// This session has the tools above, so the plugin's MCP server would only
// duplicate them. Other hosts (Claude Code, Codex) keep using it.
try {
  await session.rpc.mcp.disable({ serverName: MCP_SERVER_NAME });
} catch (error) {
  logWarning(`noggin: couldn't switch off the ${MCP_SERVER_NAME} MCP server: ${error?.message ?? error}`);
}

// Re-attach any noggin canvases that were already open before an in-session
// extension reload so the host receives fresh URLs without requiring manual
// reopening. Safe when the runtime already reopened them (`instances.has`).
try {
  const { openCanvases } = await session.rpc.canvas.listOpen();
  for (const inst of openCanvases ?? []) {
    if (inst.canvasId !== CANVAS.id || instances.has(inst.instanceId)) continue;
    void session.rpc.canvas.open({
      canvasId: inst.canvasId,
      extensionId: inst.extensionId,
      instanceId: inst.instanceId,
      input: inst.input ?? {},
    }).catch((error) => {
      logWarning(`noggin: couldn't reopen canvas ${inst.instanceId}: ${error?.message ?? error}`);
    });
  }
} catch {
  // Older runtimes or hosts without canvas.listOpen simply ignore this.
}
