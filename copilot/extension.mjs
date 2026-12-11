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

import { CanvasError, createCanvas, defineWorkflow, joinSession } from '@github/copilot-sdk/extension';

import '../engine/providers/http.mjs'; // side-effect: registers http:// and https:// (read-only)
import { findSkill, resolveSkills } from '../engine/skills.mjs';
import { TOOLS, openNogginByLocation, toolResultText, toolErrorText } from '../mcp/tools.mjs';
import { openFileSettingsStore } from '../settings/src/file-store.ts';
import { createAgentTodoFeed } from './agent-todos.mjs';
import { cleanTitle, readHostSession, readHostSessions } from './chat-title.mjs';
import { startCanvasServer } from './canvas-server.mjs';
import { CANVAS, TOOL_DECLARATIONS, WORKSPACE_NOGGIN_FILE } from './declarations.mjs';
import { createNogginHooks } from './hooks.mjs';
import { openCanvasHostStateStore } from './host-state.mjs';
import {
  SKILL_COMMAND_DESCRIPTION,
  SKILL_COMMAND_NAME,
  createSkillCommandHandler,
} from './skill-command.mjs';
import { createStalenessMonitor } from './staleness.mjs';
import { captureTransaction, toolChanges } from './summary.mjs';
import { createSkillWorkflowDefinition, createWorkflowSkillRunner } from './workflow-runner.mjs';
import { openWorkflowStore } from './workflow-store.mjs';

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
let lastBroadcastSessionJson = '';
let lastBroadcastCapabilitiesJson = '';

const hostSessionMeta = {
  workingDirectory: null,
  projectName: null,
  projectPath: null,
  isWorktree: false,
  branch: null,
  busy: false,
  hasHookActivity: false,
  lastActivityAt: null,
};
let hostSessions = [];

function newerIsoTimestamp(a, b) {
  if (!b) return a ?? null;
  if (!a) return b;
  const ams = Date.parse(a);
  const bms = Date.parse(b);
  if (!Number.isFinite(bms)) return a;
  if (!Number.isFinite(ams)) return b;
  return bms > ams ? b : a;
}

function buildSessionSnapshot(fallbackSessionId) {
  const sid = collaboratorSessionId(fallbackSessionId);
  const wsPath = lastWorkspacePath ?? hostSessionMeta.workingDirectory ?? null;
  const collaboratorId = sid && sid !== 'unknown' ? `agent:copilot/${sid}` : null;
  const sessions = hostSessions.map((info) => {
    const cid = `agent:copilot/${info.id}`;
    const isSelf = cid === collaboratorId;
    return {
      collaboratorId: cid,
      title: info.title ?? null,
      workspacePath: info.workingDirectory ?? null,
      projectPath: info.projectPath ?? null,
      projectName: info.project ?? null,
      isWorktree: Boolean(info.isWorktree),
      branch: info.branch ?? null,
      busy: isSelf && hostSessionMeta.hasHookActivity ? hostSessionMeta.busy : info.status === 'inProgress',
      lastActivityAt: isSelf
        ? newerIsoTimestamp(info.modifiedAt ?? null, hostSessionMeta.lastActivityAt)
        : (info.modifiedAt ?? null),
    };
  });
  return {
    collaboratorId,
    title: currentChatTitle ?? null,
    workspacePath: wsPath,
    projectPath: hostSessionMeta.projectPath,
    projectName: hostSessionMeta.projectName,
    isWorktree: hostSessionMeta.isWorktree,
    branch: hostSessionMeta.branch,
    busy: hostSessionMeta.busy,
    lastActivityAt: hostSessionMeta.lastActivityAt,
    ...(sessions.length > 0 ? { sessions } : {}),
  };
}

function broadcastSession(force = false) {
  const snapshot = buildSessionSnapshot();
  const serialized = JSON.stringify(snapshot);
  if (!force && serialized === lastBroadcastSessionJson) return;
  lastBroadcastSessionJson = serialized;
  for (const entry of instances.values()) {
    entry.ready.then(({ server }) => server.setSession(snapshot), () => {});
  }
}

function broadcastCapabilities(force = false) {
  const caps = {
    canRunWorkflows: workflowRunner.canRunWorkflows(),
    canRunInNewSession: workflowRunner.canRunInNewSession(),
  };
  const serialized = JSON.stringify(caps);
  if (!force && serialized === lastBroadcastCapabilitiesJson) return;
  lastBroadcastCapabilitiesJson = serialized;
  for (const entry of instances.values()) {
    entry.ready.then(({ server }) => server.setCapabilities?.(caps), () => {});
  }
}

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
        const s = await joined;
        const info = await readHostSession(s);
        if (info.id) hostSessionId = info.id;
        if (info.isAgentHost) {
          workflowRunner.setHostCreateSessionAvailable(true);
          broadcastCapabilities();
        }
        if (info.workingDirectory) hostSessionMeta.workingDirectory = info.workingDirectory;
        if (info.project) hostSessionMeta.projectName = info.project;
        if (info.projectPath) hostSessionMeta.projectPath = info.projectPath;
        if (info.workingDirectory || info.projectPath) {
          hostSessionMeta.isWorktree = Boolean(info.isWorktree);
        }
        if (info.branch) hostSessionMeta.branch = info.branch;
        if (info.modifiedAt) {
          hostSessionMeta.lastActivityAt = newerIsoTimestamp(hostSessionMeta.lastActivityAt, info.modifiedAt);
        }
        if (!hostSessionMeta.hasHookActivity && typeof info.status === 'string') {
          hostSessionMeta.busy = info.status === 'inProgress';
        }
        const scopeWs = info.projectPath ?? info.workingDirectory ?? lastWorkspacePath ?? undefined;
        const allSessions = await readHostSessions(s, { workspace: scopeWs }).catch(() => null);
        if (Array.isArray(allSessions)) hostSessions = allSessions;
        await updateChatTitle(info.title, collaboratorSessionId(sessionId));
        titleLookupError = undefined;
      } catch (error) {
        const message = `noggin: couldn't refresh the chat title: ${error?.message ?? error}`;
        if (message !== titleLookupError) logWarning(message);
        titleLookupError = message;
        currentChatTitle ??= readTitleFromSessionEvents(sessionId);
      }
      broadcastSession();
      return { sessionId: collaboratorSessionId(sessionId), title: currentChatTitle };
    })().finally(() => { titleRefresh = undefined; });
  }
  return titleRefresh;
}

async function updateChatTitle(title, sessionId = collaboratorSessionId()) {
  const cleaned = cleanTitle(title);
  if (!cleaned) return;
  const changed = currentChatTitle !== cleaned;
  currentChatTitle = cleaned;
  if (changed) broadcastSession();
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
  const cwd = ws?.workspace?.cwd;
  const branch = typeof ws?.workspace?.branch === 'string' && ws.workspace.branch.trim()
    ? ws.workspace.branch.trim()
    : null;
  if (branch && !hostSessionMeta.branch) hostSessionMeta.branch = branch;
  return typeof cwd === 'string' && cwd.trim() ? cwd.trim() : null;
}

function workspaceNogginLocation(root) {
  return pathToFileURL(path.join(root, WORKSPACE_NOGGIN_FILE)).href;
}

// Every location becomes one canonical URI (`file://`, `https://`, ...), so
// the tools, the canvas, and the canvas page's rpc server all share one engine
// instance. Bare file paths are boundary shorthand resolved against `root` or `~`.
function resolveLocation(location, root) {
  const loc = typeof location === 'string' ? location.trim() : '';
  if (!loc) throw new Error('noggin URI is required');
  if (/^file:\/\//i.test(loc)) return pathToFileURL(fileURLToPath(loc)).href;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(loc)) return loc;
  if (loc === '~' || loc.startsWith('~/') || loc.startsWith('~\\')) {
    return pathToFileURL(path.join(os.homedir(), loc.slice(1))).href;
  }
  return pathToFileURL(path.resolve(root ?? process.cwd(), loc)).href;
}

function logWarning(message) {
  joined.then((s) => s.log(message, { level: 'warning' })).catch(() => {});
}

// The hooks only act in a workspace that already has a noggin file, so
// sessions don't start a noggin the user didn't ask for.
async function workspaceNoggin() {
  const root = await workspaceRoot();
  if (!root) return null;
  const location = workspaceNogginLocation(root);
  if (!fs.existsSync(fileURLToPath(location))) return null;
  return openNogginByLocation(location, { watch: true });
}

const nogginHooks = createNogginHooks({
  setting: (id, location) => settingsStore().get(id, location),
  workspaceNoggin,
  readSkill: () => fs.readFileSync(SKILL_FILE, 'utf8'),
  log: logWarning,
  onActivity: ({ busy, at }) => {
    hostSessionMeta.hasHookActivity = true;
    hostSessionMeta.busy = Boolean(busy);
    hostSessionMeta.lastActivityAt = newerIsoTimestamp(hostSessionMeta.lastActivityAt, at);
    if (!hostSessionId) {
      void resolveHostSession(currentSessionId);
    }
    broadcastSession();
  },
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
const isSkillMutation = (input) => input?.delete === true
  || input?.body !== undefined
  || input?.description !== undefined
  || input?.scope !== undefined
  || input?.renameFrom !== undefined;
const changesNoggin = (name, input) => !READ_ONLY_TOOLS.has(name)
  && (name !== 'noggin_instructions' || input.replace !== undefined || input.append !== undefined)
  && (name !== 'noggin_title' || input.set !== undefined)
  && (name !== 'noggin_skill' || isSkillMutation(input));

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

const skillWorkflow = typeof defineWorkflow === 'function'
  ? createSkillWorkflowDefinition(defineWorkflow)
  : null;

const workflowStore = openWorkflowStore({
  onError: (error) => logWarning(`noggin workflows: ${error?.message ?? error}`),
});

const workflowRunner = createWorkflowSkillRunner({
  getSession: () => joined,
  workflowHandle: skillWorkflow,
  workflowStore,
  openNoggin: openNogginByLocation,
  getCurrentSessionId: () => currentSessionId,
  getWorkspacePath: workspaceRoot,
  logWarning,
});

function summarizeWorkflowToolActivity(toolName, input) {
  switch (toolName) {
    case 'noggin_show': return input?.key ? `Reading ${input.key}` : 'Reading noggin';
    case 'noggin_add': return input?.title ? `Adding "${input.title}"` : 'Adding items';
    case 'noggin_edit': return 'Editing item';
    case 'noggin_done': return 'Completing item';
    case 'noggin_note': return 'Adding note';
    case 'noggin_move': return 'Reorganizing tree';
    case 'noggin_delete': return 'Removing item';
    case 'noggin_link': return 'Linking item';
    default: return `Calling ${toolName}`;
  }
}

const tools = TOOL_DECLARATIONS.map((declaration) => {
  const tool = TOOLS.find((t) => t.name === declaration.name);
  return {
    ...declaration,
    handler: (args, invocation) => inArrivalOrder(async () => {
      const input = { ...(args ?? {}) };
      const sessionId = invocation?.sessionId;
      if (sessionId) currentSessionId = sessionId;
      const wf = workflowRunner.resolveSubagentCollaborator(invocation?.agentId);
      let by;
      let byName;
      if (wf) {
        by = wf.collaboratorId;
        byName = wf.displayName ?? wf.skillName;
        void workflowRunner.noteSubagentToolCall(invocation?.agentId, summarizeWorkflowToolActivity(tool.name, input));
      } else {
        const host = await resolveHostSession(sessionId);
        by = `agent:copilot/${host.sessionId}`;
        byName = host.title;
      }
      const changing = changesNoggin(tool.name, input);
      try {
        const root = await workspaceRoot();
        const snap = buildSessionSnapshot(sessionId);
        const byMeta = {
          ...(snap.workspacePath ? { workspace: snap.workspacePath } : {}),
          ...(snap.workspacePath ? { worktree: Boolean(snap.isWorktree) } : {}),
          ...(snap.branch ? { branch: snap.branch } : {}),
        };
        let data;
        let before;
        let after;
        if (tool.skipNoggin) {
          for (const key of ['from', 'to']) {
            if (typeof input[key] === 'string' && input[key].trim()) input[key] = resolveLocation(input[key], root);
          }
          data = await tool.handler(input, undefined, by, settingsStore(), byName, undefined, byMeta);
        } else {
          input.noggin = resolveLocation(input.noggin, root);
          const noggin = await openNogginByLocation(input.noggin, { watch: true });
          const tx = changing && !wf ? captureTransaction(noggin.location) : null;
          data = await tool.handler(input, noggin, by, settingsStore(), byName, tx ? { onTransaction: tx.onTransaction } : undefined, byMeta);
          before = tx?.before;
          after = tx?.after;
        }
        const text = toolResultText(tool, data, input);
        if (!changing || wf) return text;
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

// instanceId -> { ready: Promise<{ server }> }
const instances = new Map();
let titleTimer;
let lastWorkspacePath;

// The machine-wide settings file (~/.noggin/settings.json), shared by every
// canvas page this process serves and by the tools.
let settings;
function settingsStore() {
  settings ??= openFileSettingsStore({
    onError: (error) => logWarning(`noggin settings: ${error.message}`),
  });
  return settings;
}

// Canvas Host state (~/.noggin/canvas-state.json): persists each owning
// root session's open panes, expanded state, and splitter weights. Keyed by
// `resolveHostSession().sessionId` so independent sessions are isolated while
// nested child chats (`?chat=...`) share their owning root session's stack.
let hostState;
async function resolveCanvasHostState() {
  const sid = currentSessionId ?? (await joined).sessionId;
  const host = await resolveHostSession(sid);
  const key = host.sessionId;
  if (!hostState || hostState.sessionKey !== key) {
    hostState?.dispose?.();
    hostState = openCanvasHostStateStore({
      sessionKey: key,
      onError: (error) => logWarning(`noggin canvas state: ${error?.message ?? error}`),
    });
  }
  return hostState;
}

function existingWorkspaceNogginUri(root) {
  if (!root) return null;
  const candidate = workspaceNogginLocation(root);
  return fs.existsSync(fileURLToPath(candidate)) ? candidate : null;
}

const workflowsAdapter = {
  canRunWorkflows: () => workflowRunner.canRunWorkflows(),
  canRunInNewSession: () => workflowRunner.canRunInNewSession(),
  listRuns: () => workflowRunner.listRuns(),
  onDidChange: (listener) => workflowStore.onDidChange(() => listener(workflowRunner.listRuns())),
  pause: (runId) => workflowRunner.pauseRun(runId),
  resume: (runId) => workflowRunner.resumeRun(runId),
  cancel: (runId) => workflowRunner.cancelRun(runId),
  archive: (runId) => workflowRunner.archiveRun(runId, true),
  restore: (runId) => workflowRunner.archiveRun(runId, false),
  markRead: (runId) => workflowRunner.markRead(runId),
  sendToChat: (runId) => workflowRunner.sendToChat(runId),
};

async function openInstance(workspacePath, store) {
  const server = await startCanvasServer({
    workspacePath,
    session: buildSessionSnapshot(),
    hostState: store,
    assetsDir: ASSETS_DIR,
    agentTodos,
    settings: settingsStore(),
    staleness,
    runSkill: runCanvasSkill,
    workflows: workflowsAdapter,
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
  return { server };
}

const canvas = createCanvas({
  ...CANVAS,
  open: async ({ instanceId, input }) => {
    const root = await workspaceRoot();
    lastWorkspacePath = root;
    const store = await resolveCanvasHostState();
    const autoCollapse = settingsStore().get('panes.autoCollapseOnOpen') === true;

    let targetUri = null;
    if (typeof input?.noggin === 'string' && input.noggin.trim()) {
      targetUri = resolveLocation(input.noggin, root);
      try {
        await openNogginByLocation(targetUri, { watch: true });
      } catch (error) {
        throw new CanvasError('noggin-open-failed', `Couldn't open the noggin at ${targetUri}: ${error?.message ?? error}`);
      }
      await store.ensureOpen(targetUri, { autoCollapse });
    } else if (!store.hasSession()) {
      const wsUri = existingWorkspaceNogginUri(root);
      if (wsUri) {
        await store.ensureOpen(wsUri, { autoCollapse });
        targetUri = wsUri;
      }
    }

    let entry = instances.get(instanceId);
    const alreadyOpen = Boolean(entry);
    if (!entry) {
      entry = { ready: openInstance(root, store) };
      instances.set(instanceId, entry);
      entry.ready.catch(() => { if (instances.get(instanceId) === entry) instances.delete(instanceId); });
    }
    const { server } = await entry.ready;
    if (alreadyOpen) {
      if (targetUri && typeof input?.noggin === 'string' && input.noggin.trim()) {
        server.openNoggin(targetUri);
      }
    }
    void resolveHostSession(currentSessionId);
    titleTimer ??= setInterval(() => { void resolveHostSession(currentSessionId); }, 5000);
    titleTimer.unref();
    return { url: server.url, title: 'Noggin' };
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

async function activeNogginUri() {
  try {
    const store = await resolveCanvasHostState();
    const stack = store.read();
    if (stack?.focusedUri) return stack.focusedUri;
  } catch { /* fall back to workspace noggin */ }
  return existingWorkspaceNogginUri(await workspaceRoot());
}

async function skillsForUri(uri) {
  let nogginSkills = [];
  if (uri) {
    try {
      const n = await openNogginByLocation(uri, { watch: true });
      if (Array.isArray(n?.skills)) nogginSkills = n.skills;
    } catch { /* fall back to user + built-ins if the noggin can't be opened */ }
  }
  let userSkills = [];
  try {
    const raw = settingsStore().get('agent.skills');
    if (Array.isArray(raw)) userSkills = raw;
  } catch { /* ignore settings read failure */ }
  return resolveSkills({ nogginSkills, userSkills });
}

async function activeSkills() {
  return skillsForUri(await activeNogginUri());
}

async function runCanvasSkill({ nogginUri, skillName, itemKey, itemLabel, mode = 'workflow', extraInstructions = '' }) {
  const targetUri = typeof nogginUri === 'string' && nogginUri.trim()
    ? resolveLocation(nogginUri, await workspaceRoot())
    : await activeNogginUri();
  const skills = await skillsForUri(targetUri);
  const skill = findSkill(skillName, skills);
  if (!skill) {
    const available = skills.map((s) => s.name).join(', ') || '(none)';
    const err = new Error(`Unknown noggin skill '${skillName}'; available skills: ${available}`);
    err.status = 400;
    throw err;
  }
  const result = await workflowRunner.runSkill({
    skill,
    nogginUri: targetUri,
    itemKey,
    itemLabel,
    extraInstructions,
    mode,
  });
  if (result?.fallback) broadcastCapabilities();
  return result;
}

const skillCommand = {
  name: SKILL_COMMAND_NAME,
  description: SKILL_COMMAND_DESCRIPTION,
  handler: createSkillCommandHandler({
    getSkills: activeSkills,
    getActiveNogginUri: activeNogginUri,
    selectSkill: async (skills) => {
      const s = await joined;
      if (!s.capabilities?.ui?.elicitation) return undefined;
      const options = skills.map((sk) => `${sk.name} — ${sk.description}`);
      const picked = await s.ui.select('Choose a noggin skill to run:', options);
      if (!picked) return null;
      const idx = options.indexOf(picked);
      return idx >= 0 ? skills[idx].name : picked.split(' — ')[0].trim();
    },
    sendPrompt: ({ displayPrompt, prompt }) => {
      // Defer past handlePendingCommand so the slash command completes before
      // the new user turn starts.
      setTimeout(() => {
        void joined
          .then((s) => s.send({ prompt, displayPrompt }))
          .catch((error) => {
            logWarning(`noggin: couldn't run skill: ${error?.message ?? error}`);
          });
      }, 0);
    },
    log: async (message, opts) => {
      const s = await joined;
      await s.log(message, opts);
    },
  }),
};

joined = joinSession({
  canvases: [canvas],
  tools,
  ...(skillWorkflow ? { workflows: [skillWorkflow] } : {}),
  hooks: nogginHooks.hooks,
  interaction: { commands: [skillCommand] },
});
const session = await joined;
currentSessionId = session.sessionId;
void resolveHostSession(currentSessionId);
void workflowRunner.probeNewSessionCapability().then(() => broadcastCapabilities());
session.on('subagent.started', (ev) => workflowRunner.handleSubagentStarted(ev));
session.on('workflow.run_updated', (ev) => { void workflowRunner.handleRunUpdated(ev); });
void workflowRunner.syncActiveRuns();
session.on('session.todos_changed', () => {
  void agentTodos.refresh();
  nogginHooks.noteTodosChanged();
});
session.on('session.compaction_complete', () => nogginHooks.noteCompaction());
session.on('session.title_changed', (ev) => {
  if (hostSessionId) void resolveHostSession(currentSessionId);
  else void updateChatTitle(ev?.data?.title);
});
session.on('session.context_changed', (ev) => {
  const nextRoot = typeof ev?.data?.cwd === 'string' && ev.data.cwd.trim() ? ev.data.cwd.trim() : null;
  const nextBranch = typeof ev?.data?.branch === 'string' && ev.data.branch.trim() ? ev.data.branch.trim() : null;
  if (nextBranch) hostSessionMeta.branch = nextBranch;
  if (nextRoot === lastWorkspacePath) {
    if (nextBranch) broadcastSession();
    return;
  }
  lastWorkspacePath = nextRoot;
  broadcastSession();
  void (async () => {
    const store = await resolveCanvasHostState();
    const autoCollapse = settingsStore().get('panes.autoCollapseOnOpen') === true;
    const ensureUri = existingWorkspaceNogginUri(nextRoot);
    await store.recordActiveWorkspace(nextRoot);
    if (ensureUri) {
      await store.ensureOpen(ensureUri, { autoCollapse });
    }
    for (const entry of instances.values()) {
      entry.ready.then(({ server }) => server.setWorkspace(nextRoot, { ensureUri }), () => {});
    }
    void resolveHostSession(currentSessionId);
  })().catch((error) => {
    logWarning(`noggin: couldn't update canvas workspace: ${error?.message ?? error}`);
  });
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
