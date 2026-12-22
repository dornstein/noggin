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

import '../engine/providers/http.mjs'; // side-effect: registers http:// and https:// (read-only)
import { verbs } from '../engine/noggin-api.mjs';
import { findSkill, resolveSkills } from '../engine/skills.mjs';
import { TOOLS, openNogginByLocation, toolResultText, toolErrorText } from '../mcp/tools.mjs';
import { openFileSettingsStore } from '../settings/src/file-store.ts';
import { reconcileStaleItemNotifications } from '../settings/src/notifications.ts';
import { openFileNotificationStore } from '../settings/src/notifications-file-store.ts';
import { createAgentTodoFeed } from './agent-todos.mjs';
import {
  cleanTitle,
  collaboratorIdForHostChat,
  extractHostChatId,
  probeHostSessionById,
  readHostChats,
  readHostSession,
  readHostSessionById,
  resolveCurrentHostChat,
} from './chat-title.mjs';
import { startCanvasServer } from './canvas-server.mjs';
import { formatCanvasTitle } from './canvas-title.mjs';
import { createCanvasTools } from './canvas-tools.mjs';
import { CANVAS, TOOL_DECLARATIONS, WORKSPACE_NOGGIN_FILE } from './declarations.mjs';
import { createNogginHooks } from './hooks.mjs';
import { openCanvasHostStateStore } from './host-state.mjs';
import { createNotificationReconciler } from './notification-reconciler.mjs';
import {
  SKILL_COMMAND_DESCRIPTION,
  SKILL_COMMAND_NAME,
  createSkillCommandHandler,
} from './skill-command.mjs';
import { createStalenessMonitor } from './staleness.mjs';
import { captureTransaction, toolChanges } from './summary.mjs';
import { launchWithRunningCard } from './running-card.mjs';
import { createSkillRunner } from './skill-runner.mjs';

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
let harnessConversationId;
let hostSessionId;
let hostChatId;
let hostChatHarness = 'copilot';
let isMainHostChat = false;
let isAgentHost = false;
let currentHostChatTitle;
let currentHostChatOpenLink;
let hostRefresh;
let hostLookupError;
let lastBroadcastSessionJson = '';
let lastBroadcastCapabilitiesJson = '';

const observedUserPrompts = [];
const peerLastBusyAt = new Map();
const autoArchivedCollaborators = new Set();
const runningSkillSawBusy = new Set();
let runningPollTimer;

const hostChatMeta = {
  workingDirectory: null,
  projectName: null,
  projectPath: null,
  isWorktree: false,
  branch: null,
  busy: false,
  hasHookActivity: false,
  lastActivityAt: null,
};
let hostChats = [];

function newerIsoTimestamp(a, b) {
  if (!b) return a ?? null;
  if (!a) return b;
  const ams = Date.parse(a);
  const bms = Date.parse(b);
  if (!Number.isFinite(bms)) return a;
  if (!Number.isFinite(ams)) return b;
  return bms > ams ? b : a;
}

function recordObservedUserPrompt(prompt) {
  if (typeof prompt !== 'string' || !prompt.trim()) return;
  if (observedUserPrompts[observedUserPrompts.length - 1] === prompt) return;
  observedUserPrompts.push(prompt);
  if (observedUserPrompts.length > 20) observedUserPrompts.shift();
}

function activeCollaboratorId(fallbackHarnessConversationId) {
  if (hostChatId) return `agent:${hostChatHarness || 'copilot'}/${hostChatId}`;
  const fallback = fallbackHarnessConversationId ?? harnessConversationId ?? 'unknown';
  return fallback && fallback !== 'unknown' ? `agent:copilot/${fallback}` : null;
}

function buildSessionSnapshot(fallbackHarnessConversationId) {
  const collaboratorId = activeCollaboratorId(fallbackHarnessConversationId);
  const wsPath = lastWorkspacePath ?? hostChatMeta.workingDirectory ?? null;
  const sessions = hostChats.filter((chat) => !chat.isArchived).map((chat) => {
    const cid = collaboratorIdForHostChat(chat);
    const isSelf = Boolean(cid && cid === collaboratorId);
    const busy = isSelf && hostChatMeta.hasHookActivity ? hostChatMeta.busy : Boolean(chat.busy);
    const peerSeen = peerLastBusyAt.get(chat.hostChatId) ?? null;
    const lastActivityAt = isSelf
      ? newerIsoTimestamp(chat.modifiedAt ?? null, hostChatMeta.lastActivityAt)
      : newerIsoTimestamp(chat.modifiedAt ?? null, peerSeen);
    return {
      collaboratorId: cid,
      title: chat.title ?? null,
      workspacePath: chat.workingDirectory ?? null,
      projectPath: chat.projectPath ?? null,
      projectName: chat.project ?? null,
      isWorktree: Boolean(chat.isWorktree),
      branch: chat.branch ?? null,
      busy,
      lastActivityAt,
    };
  }).filter((s) => Boolean(s.collaboratorId));
  return {
    collaboratorId,
    title: currentHostChatTitle ?? null,
    workspacePath: wsPath,
    projectPath: hostChatMeta.projectPath,
    projectName: hostChatMeta.projectName,
    isWorktree: hostChatMeta.isWorktree,
    branch: hostChatMeta.branch,
    busy: hostChatMeta.busy,
    lastActivityAt: hostChatMeta.lastActivityAt,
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
    canRunInNestedSession: skillRunner.canRunInNestedSession(),
    canStartNewSession: skillRunner.canStartNewSession(),
  };
  const serialized = JSON.stringify(caps);
  if (!force && serialized === lastBroadcastCapabilitiesJson) return;
  lastBroadcastCapabilitiesJson = serialized;
  for (const entry of instances.values()) {
    entry.ready.then(({ server }) => server.setCapabilities?.(caps), () => {});
  }
}

/**
 * Read title and recent user/assistant transcript excerpts from this Harness
 * Conversation's local event log (`~/.copilot/session-state/<id>/events.jsonl`).
 */
function readConversationEvents(conversationId) {
  const empty = { title: undefined, userPrompts: [], lastAssistant: undefined };
  if (!conversationId) return empty;
  const copilotHome = process.env.COPILOT_HOME || path.join(os.homedir(), '.copilot');
  const eventsPath = path.join(copilotHome, 'session-state', conversationId, 'events.jsonl');
  try {
    if (!fs.existsSync(eventsPath)) return empty;
    const text = fs.readFileSync(eventsPath, 'utf8');
    let title;
    const userPrompts = [];
    let lastAssistant;
    for (const line of text.split('\n')) {
      if (!line) continue;
      if (
        !line.includes('session.title_changed')
        && !line.includes('rename_chat')
        && !line.includes('"user.message"')
        && !line.includes('"assistant.message"')
      ) continue;
      try {
        const ev = JSON.parse(line);
        if (ev.type === 'session.title_changed') {
          const t = cleanTitle(ev.data?.title);
          if (t) title = t;
        } else if (ev.type === 'tool.execution_start' && ev.data?.toolName === 'rename_chat') {
          const t = cleanTitle(ev.data?.arguments?.title);
          if (t) title = t;
        } else if (ev.type === 'user.message' && typeof ev.data?.content === 'string' && ev.data.content.trim()) {
          userPrompts.push(ev.data.content);
        } else if (ev.type === 'assistant.message' && typeof ev.data?.content === 'string' && ev.data.content.trim()) {
          lastAssistant = ev.data.content;
        }
      } catch { /* skip malformed line */ }
    }
    return { title, userPrompts, lastAssistant };
  } catch {
    return empty;
  }
}

function readTitleFromSessionEvents(conversationId) {
  return readConversationEvents(conversationId).title;
}

function mergedLocalUserPrompts(eventsUserPrompts) {
  const out = [...eventsUserPrompts];
  for (const prompt of observedUserPrompts) {
    if (out[out.length - 1] !== prompt) out.push(prompt);
  }
  return out;
}

const checkedMissingCollaboratorIds = new Set();
let previousActiveChatIds = new Set();
let lastArchivedScanAt = 0;

async function syncCollaboratorMetadata(session, titleByCollaboratorId, archivedCollaboratorIds, activeCollaboratorIds) {
  try {
    const noggin = await activeOrWorkspaceNoggin();
    if (!noggin || noggin.readOnly) return;

    // For any unarchived `agent:copilot/<uuid>` collaborator not seen in the
    // workspace/active session scan (e.g. an archived session from another
    // workspace or worktree), probe it once via direct `session:` lookup.
    if (session && activeCollaboratorIds && archivedCollaboratorIds) {
      const existingCollabs = Array.isArray(noggin.collaborators) ? noggin.collaborators : [];
      const missingUuids = [];
      for (const c of existingCollabs) {
        if (c.archived) continue;
        if (activeCollaboratorIds.has(c.id) || archivedCollaboratorIds.has(c.id)) continue;
        const m = /^agent:copilot\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(c.id);
        if (!m) continue;
        const uuid = m[1];
        const probeKey = `${noggin.location}\0${c.id}`;
        if (checkedMissingCollaboratorIds.has(probeKey)) continue;
        checkedMissingCollaboratorIds.add(probeKey);
        missingUuids.push(uuid);
        if (missingUuids.length >= 12) break;
      }
      if (missingUuids.length > 0) {
        const results = await Promise.all(missingUuids.map((uuid) => readHostSessionById(session, uuid)));
        for (const chats of results) {
          for (const chat of chats) {
            if (!chat.isArchived) continue;
            const cid = collaboratorIdForHostChat(chat);
            if (cid) archivedCollaboratorIds.add(cid);
          }
        }
      }
    }

    const hasTitles = Boolean(titleByCollaboratorId && titleByCollaboratorId.size > 0);
    const hasArchived = Boolean(archivedCollaboratorIds && archivedCollaboratorIds.size > 0);
    if (!hasTitles && !hasArchived) return;

    const newlyArchivedIds = [];
    await noggin.transact((doc) => {
      if (!Array.isArray(doc.collaborators) || doc.collaborators.length === 0) return { ops: [] };
      const now = new Date().toISOString();
      const ops = [];
      for (const collaborator of doc.collaborators) {
        const nextTitle = titleByCollaboratorId?.get(collaborator.id);
        if (nextTitle && collaborator.name !== nextTitle) {
          ops.push({ type: 'recordCollaborator', id: collaborator.id, at: now, name: nextTitle });
        }
        const archiveKey = `${noggin.location}\0${collaborator.id}`;
        if (
          archivedCollaboratorIds?.has(collaborator.id)
          && !collaborator.archived
          && !autoArchivedCollaborators.has(archiveKey)
        ) {
          autoArchivedCollaborators.add(archiveKey);
          newlyArchivedIds.push(collaborator.id);
          ops.push({ type: 'archiveCollaborator', id: collaborator.id, archived: true });
        }
      }
      return { ops };
    });
    if (newlyArchivedIds.length > 0) {
      const store = notificationsStore();
      for (const cid of newlyArchivedIds) {
        void store.dismiss({ collaboratorId: cid }).catch(() => {});
      }
    }
  } catch (error) {
    logWarning(`noggin: couldn't sync collaborator metadata: ${error?.message ?? error}`);
  }
}

async function reconcileRunningNotifications(allChats) {
  const store = notificationsStore();
  const running = store.list().filter((n) => n.kind === 'running');
  if (running.length === 0) {
    runningSkillSawBusy.clear();
    if (runningPollTimer) {
      clearInterval(runningPollTimer);
      runningPollTimer = undefined;
    }
    return;
  }
  const selfId = activeCollaboratorId();
  const nowMs = Date.now();
  const byCollabId = new Map();
  const byOpenLink = new Map();
  for (const chat of allChats ?? []) {
    const cid = collaboratorIdForHostChat(chat);
    if (cid) byCollabId.set(cid, chat);
    if (chat.openLink) byOpenLink.set(chat.openLink, chat);
  }
  for (const n of running) {
    if (selfId && n.collaboratorId === selfId) continue;
    const chat = byCollabId.get(n.collaboratorId) ?? (n.sessionLink ? byOpenLink.get(n.sessionLink) : undefined);
    const createdMs = Date.parse(n.createdAt);
    const ageMs = Number.isFinite(createdMs) ? Math.max(0, nowMs - createdMs) : 0;
    if (chat?.isArchived) {
      runningSkillSawBusy.delete(n.id);
      await store.dismiss({ id: n.id, expectedSeq: n.seq, kind: 'running' }).catch(() => {});
    } else if (chat?.busy) {
      runningSkillSawBusy.add(n.id);
    } else if (chat && !chat.busy) {
      if (runningSkillSawBusy.has(n.id) || ageMs >= 15_000) {
        runningSkillSawBusy.delete(n.id);
        await store.dismiss({ id: n.id, expectedSeq: n.seq, kind: 'running' }).catch(() => {});
      }
    } else if (!chat && ageMs >= 60_000) {
      runningSkillSawBusy.delete(n.id);
      await store.dismiss({ id: n.id, expectedSeq: n.seq, kind: 'running' }).catch(() => {});
    }
  }
}

async function clearOwnRunningNotifications({ minAgeMs = 0 } = {}) {
  const selfId = activeCollaboratorId();
  if (!selfId) return;
  const store = notificationsStore();
  const nowMs = Date.now();
  const mine = store.list({ collaboratorId: selfId }).filter((n) => n.kind === 'running');
  for (const n of mine) {
    const createdMs = Date.parse(n.createdAt);
    const ageMs = Number.isFinite(createdMs) ? Math.max(0, nowMs - createdMs) : minAgeMs;
    if (ageMs >= minAgeMs) {
      await store.dismiss({ id: n.id, expectedSeq: n.seq, kind: 'running' }).catch(() => {});
    }
  }
}

function ensureRunningPoll() {
  if (runningPollTimer) return;
  runningPollTimer = setInterval(() => {
    const hasRunning = notificationsStore().list().some((n) => n.kind === 'running');
    if (!hasRunning) {
      clearInterval(runningPollTimer);
      runningPollTimer = undefined;
      return;
    }
    void resolveHostChat(harnessConversationId);
  }, 2000);
  runningPollTimer.unref?.();
}

async function runHostRefresh(fallbackHarnessConversationId) {
  if (!hostRefresh) {
    hostRefresh = (async () => {
      const convId = fallbackHarnessConversationId ?? harnessConversationId;
      try {
        const s = await joined;
        const hostSession = await readHostSession(s);
        if (hostSession.hostSessionId) hostSessionId = hostSession.hostSessionId;
        if (hostSession.isAgentHost) {
          isAgentHost = true;
          skillRunner.setHostCreateSessionAvailable(true);
          broadcastCapabilities();
        }
        if (hostSession.workingDirectory) hostChatMeta.workingDirectory = hostSession.workingDirectory;
        if (hostSession.project) hostChatMeta.projectName = hostSession.project;
        if (hostSession.projectPath) hostChatMeta.projectPath = hostSession.projectPath;
        if (hostSession.workingDirectory || hostSession.projectPath) {
          hostChatMeta.isWorktree = Boolean(hostSession.isWorktree);
        }
        if (hostSession.branch) hostChatMeta.branch = hostSession.branch;

        // Only read local events.jsonl when we still need to correlate hostChatId.
        let localUserPrompts = observedUserPrompts;
        let localLastAssistant;
        let eventsTitle;
        if (!hostChatId) {
          const ev = readConversationEvents(convId);
          localUserPrompts = mergedLocalUserPrompts(ev.userPrompts);
          localLastAssistant = ev.lastAssistant;
          eventsTitle = ev.title;
        }

        const resolved = await resolveCurrentHostChat(s, {
          hostSession,
          cachedHostChatId: hostChatId,
          localUserPrompts,
          localLastAssistant,
        });

        const titleUpdates = new Map();
        if (resolved.resolved && resolved.hostChat) {
          const chat = resolved.hostChat;
          hostChatId = chat.hostChatId;
          isMainHostChat = Boolean(chat.isMain);
          hostChatHarness = chat.harness || 'copilot';
          if (chat.openLink) currentHostChatOpenLink = chat.openLink;
          hostState?.setHostSessionContext({ hostSessionKey: hostSessionId, isMainHostChat });
          if (isMainHostChat) void hostState?.syncRootSeed();
          if (chat.modifiedAt) {
            hostChatMeta.lastActivityAt = newerIsoTimestamp(hostChatMeta.lastActivityAt, chat.modifiedAt);
          }
          if (!hostChatMeta.hasHookActivity) {
            hostChatMeta.busy = Boolean(chat.busy);
          }
          const nextTitle = chat.title ?? eventsTitle ?? readTitleFromSessionEvents(convId);
          const resolvedCollabId = collaboratorIdForHostChat(chat);
          if (nextTitle) {
            currentHostChatTitle = nextTitle;
            if (resolvedCollabId) titleUpdates.set(resolvedCollabId, nextTitle);
          }
          // Backfill any Turn-0 notifications posted before hostChatId resolved.
          const matchIds = [...new Set([
            ...(convId ? [`agent:copilot/${convId}`] : []),
            ...(resolvedCollabId ? [resolvedCollabId] : []),
          ])];
          if (matchIds.length > 0 && resolvedCollabId && typeof notificationsStore().patchIdentity === 'function') {
            void notificationsStore().patchIdentity({
              matchCollaboratorIds: matchIds,
              collaboratorId: resolvedCollabId,
              ...(nextTitle ? { collaboratorName: nextTitle } : {}),
              ...(currentHostChatOpenLink ? { sessionLink: currentHostChatOpenLink } : {}),
              isNestedSession: !isMainHostChat,
            }).catch(() => {});
          }
        } else {
          // Still unresolved (e.g. brand-new 0-turn nested chat): keep hostSessionId
          // wired for root-seed pane copying without misattributing to the root chat.
          hostState?.setHostSessionContext({ hostSessionKey: hostSessionId, isMainHostChat: false });
          currentHostChatTitle ??= eventsTitle ?? readTitleFromSessionEvents(convId);
        }

        const scopeWs = hostSession.projectPath ?? hostSession.workingDirectory ?? lastWorkspacePath ?? undefined;
        const nowMs = Date.now();
        const shouldScanArchived = nowMs - lastArchivedScanAt >= 60_000;
        let allChats = await readHostChats(s, { workspace: scopeWs, includeArchived: shouldScanArchived }).catch(() => null);
        if (Array.isArray(allChats) && shouldScanArchived) {
          lastArchivedScanAt = nowMs;
        }
        // If a previously-active chat just vanished from the active-only scan
        // (e.g. the user just archived a top-level session in VS Code), do an
        // immediate archived scan so its collaborator archives within seconds.
        if (Array.isArray(allChats) && !shouldScanArchived && previousActiveChatIds.size > 0) {
          const currentActiveIds = new Set(allChats.filter((c) => !c.isArchived).map((c) => c.hostChatId));
          const vanished = [...previousActiveChatIds].some((id) => !currentActiveIds.has(id));
          if (vanished) {
            const withArchived = await readHostChats(s, { workspace: scopeWs, includeArchived: true }).catch(() => null);
            if (Array.isArray(withArchived)) {
              allChats = withArchived;
              lastArchivedScanAt = nowMs;
            }
          }
        }
        const archivedCollaboratorIds = new Set();
        const activeCollaboratorIds = new Set();
        if (Array.isArray(allChats)) {
          const nowIso = new Date().toISOString();
          hostChats = allChats;
          const nextActiveChatIds = new Set();
          for (const chat of allChats) {
            const cid = collaboratorIdForHostChat(chat);
            if (chat.isArchived) {
              peerLastBusyAt.delete(chat.hostChatId);
              if (cid) archivedCollaboratorIds.add(cid);
              continue;
            }
            nextActiveChatIds.add(chat.hostChatId);
            if (cid) activeCollaboratorIds.add(cid);
            if (chat.busy) peerLastBusyAt.set(chat.hostChatId, nowIso);
            if (cid && chat.title) titleUpdates.set(cid, chat.title);
          }
          previousActiveChatIds = nextActiveChatIds;
          await reconcileRunningNotifications(allChats);
          await notificationReconciler.reconcileWithHostChats(allChats, {
            selfCollaboratorId: activeCollaboratorId(),
          });
        }
        await syncCollaboratorMetadata(s, titleUpdates, archivedCollaboratorIds, activeCollaboratorIds);
        hostLookupError = undefined;
      } catch (error) {
        const message = `noggin: couldn't refresh Host Chat metadata: ${error?.message ?? error}`;
        if (message !== hostLookupError) logWarning(message);
        hostLookupError = message;
        currentHostChatTitle ??= readTitleFromSessionEvents(convId);
      }
      broadcastSession();
      const collaboratorId = activeCollaboratorId(convId) ?? 'agent:copilot/unknown';
      return {
        hostSessionId,
        hostChatId,
        isMainHostChat,
        collaboratorId,
        title: currentHostChatTitle,
      };
    })().finally(() => { hostRefresh = undefined; });
  }
  return hostRefresh;
}

async function resolveHostChat(fallbackHarnessConversationId, { retryIfUnresolved = false } = {}) {
  const result = await runHostRefresh(fallbackHarnessConversationId);
  if (retryIfUnresolved && isAgentHost && !result.hostChatId) {
    return runHostRefresh(fallbackHarnessConversationId);
  }
  return result;
}

async function updateChatTitle(title, collaboratorId = activeCollaboratorId()) {
  const cleaned = cleanTitle(title);
  if (!cleaned) return;
  const changed = currentHostChatTitle !== cleaned;
  currentHostChatTitle = cleaned;
  if (changed) broadcastSession();
  if (!collaboratorId) return;
  await syncCollaboratorMetadata(null, new Map([[collaboratorId, cleaned]]));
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
  if (branch && !hostChatMeta.branch) hostChatMeta.branch = branch;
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

function readCurrentCanvasStack() {
  if (hostState) return hostState.read();
  if (!harnessConversationId) return null;
  const tmp = openCanvasHostStateStore({
    sessionKey: harnessConversationId,
    onError: (error) => logWarning(`noggin canvas state: ${error?.message ?? error}`),
  });
  try {
    return tmp.read();
  } finally {
    tmp.dispose();
  }
}

// Prefer this chat's currently active canvas noggin when one is open;
// otherwise fall back to the workspace's existing `.noggin.yaml` (so sessions
// without an open canvas still co-maintain the workspace noggin without
// creating one unasked).
async function activeOrWorkspaceNoggin() {
  try {
    const stack = readCurrentCanvasStack();
    if (stack?.focusedUri) {
      return await openNogginByLocation(stack.focusedUri, { watch: true });
    }
  } catch { /* fall back to workspace noggin */ }
  return workspaceNoggin();
}

async function readActiveCanvasState() {
  try {
    const stack = readCurrentCanvasStack();
    if (!stack || stack.panes.length === 0) return null;
    return {
      activeUri: stack.focusedUri ?? null,
      openUris: stack.panes.map((p) => p.uri),
    };
  } catch {
    return null;
  }
}

const nogginHooks = createNogginHooks({
  setting: (id, location) => settingsStore().get(id, location),
  workspaceNoggin: activeOrWorkspaceNoggin,
  activeCanvasState: readActiveCanvasState,
  readSkill: () => fs.readFileSync(SKILL_FILE, 'utf8'),
  log: logWarning,
  onUserPrompt: (prompt, invocation) => {
    if (invocation?.sessionId) harnessConversationId = invocation.sessionId;
    recordObservedUserPrompt(prompt);
    const cid = activeCollaboratorId(invocation?.sessionId);
    if (cid) {
      void notificationReconciler.clearHandledBySelf(cid).catch(() => {});
    }
    if (!hostChatId) {
      void resolveHostChat(invocation?.sessionId).then((host) => {
        if (host?.collaboratorId && host.collaboratorId !== cid) {
          return notificationReconciler.clearHandledBySelf(host.collaboratorId);
        }
      }).catch(() => {});
    }
  },
  onActivity: ({ busy, at }) => {
    hostChatMeta.hasHookActivity = true;
    hostChatMeta.busy = Boolean(busy);
    hostChatMeta.lastActivityAt = newerIsoTimestamp(hostChatMeta.lastActivityAt, at);
    if (!busy) {
      void clearOwnRunningNotifications({ minAgeMs: 1200 });
    }
    if (!hostChatId) {
      void resolveHostChat(harnessConversationId);
    }
    broadcastSession();
  },
  byIds: async (invocation) => {
    const convId = invocation?.sessionId;
    if (convId) harnessConversationId = convId;
    const host = await resolveHostChat(convId, { retryIfUnresolved: true });
    if (host?.hostChatId && host?.collaboratorId) {
      // In multi-session Hosts (VS Code), scope strictly to this Host Chat so
      // sibling nested chats do not inherit each other's open noggin items.
      return [host.collaboratorId];
    }
    const ids = new Set();
    if (host?.collaboratorId) ids.add(host.collaboratorId);
    if (convId) ids.add(`agent:copilot/${convId}`);
    return [...ids];
  },
});

// Tool calls that only read (or write local notification state, not the noggin file)
// leave the turn's "changed the noggin" flag alone.
const READ_ONLY_TOOLS = new Set(['noggin_show', 'noggin_where', 'noggin_providers', 'noggin_notify']);
const isSkillMutation = (input) => input?.delete === true
  || input?.body !== undefined
  || input?.description !== undefined
  || input?.scope !== undefined
  || input?.appliesTo !== undefined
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

const skillRunner = createSkillRunner({
  getSession: () => joined,
  openNoggin: openNogginByLocation,
  getWorkspacePath: workspaceRoot,
  getProjectPath: () => hostChatMeta.projectPath,
  isCurrentSessionNested: () => Boolean(isAgentHost && hostChatId && !isMainHostChat),
  logWarning,
});

const ITEM_LIFECYCLE_TOOLS = new Set(['noggin_done', 'noggin_edit', 'noggin_delete']);

const tools = TOOL_DECLARATIONS.map((declaration) => {
  const tool = TOOLS.find((t) => t.name === declaration.name);
  return {
    ...declaration,
    handler: (args, invocation) => inArrivalOrder(async () => {
      const input = { ...(args ?? {}) };
      const convId = invocation?.sessionId;
      if (convId) harnessConversationId = convId;
      const host = await resolveHostChat(convId, { retryIfUnresolved: true });
      const by = host.collaboratorId;
      const byName = host.title;
      const changing = changesNoggin(tool.name, input);
      try {
        const root = await workspaceRoot();
        const snap = buildSessionSnapshot(convId);
        const byMeta = {
          ...(snap.workspacePath ? { workspace: snap.workspacePath } : {}),
          ...(snap.workspacePath ? { worktree: Boolean(snap.isWorktree) } : {}),
          ...(snap.branch ? { branch: snap.branch } : {}),
          ...(currentHostChatOpenLink ? { sessionLink: currentHostChatOpenLink } : {}),
          ...(isAgentHost && hostChatId ? { isNestedSession: !isMainHostChat } : {}),
        };
        let data;
        let before;
        let after;
        const notifStore = notificationsStore();
        if (tool.skipNoggin) {
          for (const key of ['from', 'to']) {
            if (typeof input[key] === 'string' && input[key].trim()) input[key] = resolveLocation(input[key], root);
          }
          data = await tool.handler(input, undefined, by, settingsStore(), byName, { notifications: notifStore }, byMeta);
        } else {
          input.noggin = resolveLocation(input.noggin, root);
          const noggin = await openNogginByLocation(input.noggin, { watch: true });
          const trackLifecycle = ITEM_LIFECYCLE_TOOLS.has(tool.name);
          const beforeStates = trackLifecycle
            ? new Map(noggin.items.filter((it) => !it.linkTo).map((it) => [it.key, { status: it.status, archived: Boolean(it.archived) }]))
            : null;
          const tx = changing ? captureTransaction(noggin.location) : null;
          data = await tool.handler(
            input,
            noggin,
            by,
            settingsStore(),
            byName,
            { ...(tx ? { onTransaction: tx.onTransaction } : {}), notifications: notifStore },
            byMeta,
          );
          before = tx?.before;
          after = tx?.after;
          if (beforeStates) {
            const justClosedKeys = new Set();
            const justArchivedKeys = new Set();
            for (const it of noggin.items) {
              if (it.linkTo) continue;
              const prev = beforeStates.get(it.key);
              if (!prev) continue;
              if (prev.status !== 'done' && it.status === 'done') justClosedKeys.add(it.key);
              if (!prev.archived && it.archived === true) justArchivedKeys.add(it.key);
            }
            await reconcileStaleItemNotifications(notifStore, noggin.location, noggin.items, {
              ...(justClosedKeys.size > 0 ? { justClosedKeys } : {}),
              ...(justArchivedKeys.size > 0 ? { justArchivedKeys } : {}),
            }).catch(() => {});
          }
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

// instanceId -> { ready: Promise<{ server }>, extensionId?: string, lastTitle?: string }
const instances = new Map();
let titleTimer;
let lastWorkspacePath;

// Watch the chat's single open noggin so live renames (from UI, CLI, agent, or
// disk) immediately refresh the VS Code canvas tab title without reloading.
let watchedTitleUri = null;
let watchedTitleSub = null;
let watchedTitleNoggin = null;
let titleSyncTail = Promise.resolve();

function disposeTitleWatcher() {
  watchedTitleSub?.dispose?.();
  watchedTitleSub = null;
  watchedTitleUri = null;
  watchedTitleNoggin = null;
}

async function resolveTitleForUri(uri, root = lastWorkspacePath) {
  const rawUri = typeof uri === 'string' && uri.trim() ? uri.trim() : null;
  if (!rawUri) {
    disposeTitleWatcher();
    return formatCanvasTitle({ uri: null, workspacePath: root });
  }
  let cleanUri = rawUri;
  try {
    cleanUri = resolveLocation(rawUri, root);
  } catch { /* keep rawUri if non-file/unresolvable */ }
  if (watchedTitleUri !== cleanUri || !watchedTitleNoggin) {
    disposeTitleWatcher();
    watchedTitleUri = cleanUri;
    try {
      const noggin = await openNogginByLocation(cleanUri, { watch: true });
      if (watchedTitleUri !== cleanUri) {
        return formatCanvasTitle({ uri: cleanUri, title: noggin?.title, workspacePath: root });
      }
      watchedTitleNoggin = noggin;
      watchedTitleSub = noggin.onDidChange(() => {
        void syncCanvasTitle(cleanUri);
      });
    } catch {
      return formatCanvasTitle({ uri: cleanUri, workspacePath: root });
    }
  }
  return formatCanvasTitle({
    uri: cleanUri,
    title: watchedTitleNoggin?.title ?? null,
    workspacePath: root,
  });
}

function syncCanvasTitle(uri) {
  const task = titleSyncTail.then(async () => {
    const nextTitle = await resolveTitleForUri(uri, lastWorkspacePath);
    if (instances.size === 0) return nextTitle;
    const s = await joined;
    for (const [instanceId, entry] of [...instances.entries()]) {
      if (entry.lastTitle === nextTitle) continue;
      entry.lastTitle = nextTitle;
      try {
        await s.rpc.canvas.open({
          canvasId: CANVAS.id,
          ...(entry.extensionId ? { extensionId: entry.extensionId } : {}),
          instanceId,
          input: {},
        });
      } catch (error) {
        logWarning(`noggin: couldn't update canvas title for ${instanceId}: ${error?.message ?? error}`);
      }
    }
    return nextTitle;
  });
  titleSyncTail = task.catch(() => {});
  return task;
}

async function closeOtherCanvasInstances(keepInstanceId) {
  const toClose = new Set();
  for (const existingId of instances.keys()) {
    if (existingId !== keepInstanceId) toClose.add(existingId);
  }
  try {
    const s = await joined;
    const { openCanvases } = await s.rpc.canvas.listOpen();
    for (const inst of openCanvases ?? []) {
      if (inst.canvasId === CANVAS.id && inst.instanceId !== keepInstanceId) {
        toClose.add(inst.instanceId);
      }
    }
    for (const otherId of toClose) {
      await s.rpc.canvas.close({ instanceId: otherId }).catch(() => {});
    }
  } catch {
    // Ignore when listOpen/close isn't supported by an older runtime.
  }
}

// The machine-wide settings file (~/.noggin/settings.json), shared by every
// canvas page this process serves and by the tools.
let settings;
function settingsStore() {
  settings ??= openFileSettingsStore({
    onError: (error) => logWarning(`noggin settings: ${error.message}`),
  });
  return settings;
}

// Machine-wide collaborator-linked notifications store (~/.noggin/notifications.json),
// shared across every session and host process with cross-process locking.
let notificationStore;
const recentNotifications = new Map();
const MAX_RECENT_NOTIFICATIONS = 32;

function rememberNotification(n) {
  if (!n?.id) return;
  recentNotifications.delete(n.id);
  recentNotifications.set(n.id, n);
  while (recentNotifications.size > MAX_RECENT_NOTIFICATIONS) {
    const oldest = recentNotifications.keys().next().value;
    recentNotifications.delete(oldest);
  }
}

function notificationsStore() {
  if (!notificationStore) {
    notificationStore = openFileNotificationStore({
      onError: (error) => logWarning(`noggin notifications: ${error.message}`),
    });
    for (const n of notificationStore.list()) rememberNotification(n);
    notificationStore.onDidChange((items) => {
      for (const n of items) rememberNotification(n);
    });
  }
  return notificationStore;
}

const notificationReconciler = createNotificationReconciler({
  getStore: notificationsStore,
  probeHostSessionById: async (hsId) => probeHostSessionById(await joined, hsId),
});

function resolveNotificationSessionLink(notification) {
  if (notification?.sessionLink) return notification.sessionLink;
  if (!notification?.collaboratorId) return null;
  const match = hostChats.find((c) => collaboratorIdForHostChat(c) === notification.collaboratorId);
  return match?.openLink ?? null;
}

function isNestedChatLink(link) {
  return typeof link === 'string' && /[?&]chat=[^&#]+/i.test(link);
}

function assertToolSuccess(result, fallbackMessage) {
  if (typeof result !== 'string' && result?.resultType && result.resultType !== 'success') {
    throw new Error(String(result.error || result.textResultForLlm || fallbackMessage));
  }
}

async function handleNotificationAction({ id, seq, action, replyText, allowRecentlyDismissed = false }) {
  const store = notificationsStore();
  let notification = store.get(id);
  if (notification) {
    rememberNotification(notification);
  } else if (allowRecentlyDismissed && action === 'archive_session') {
    notification = recentNotifications.get(id) ?? null;
  }
  if (!notification) {
    const err = new Error(`Unknown notification '${id}'`);
    err.status = 404;
    throw err;
  }

  const expectedSeq = typeof seq === 'number' && Number.isInteger(seq) && seq >= 0 ? seq : notification.seq;

  if (action === 'dismiss') {
    await store.dismiss({ id, expectedSeq });
    return { ok: true, id, action, dismissed: true };
  }

  const s = await joined;
  const selfCollabId = activeCollaboratorId();
  const targetLink = resolveNotificationSessionLink(notification);
  const isSelfSession = Boolean(
    (selfCollabId && notification.collaboratorId === selfCollabId)
    || (targetLink && currentHostChatOpenLink && targetLink === currentHostChatOpenLink),
  );

  if (action === 'reply') {
    const text = typeof replyText === 'string' ? replyText.trim() : '';
    if (!text) {
      const err = new Error('replyText is required for reply action');
      err.status = 400;
      throw err;
    }
    if (isSelfSession) {
      await s.send({ prompt: text, displayPrompt: text });
    } else if (targetLink && typeof s?.rpc?.tools?.execute === 'function') {
      const res = await s.rpc.tools.execute({
        name: 'send_message',
        arguments: {
          session: targetLink,
          message: text,
          delivery: 'queue',
        },
      });
      assertToolSuccess(res, 'Could not deliver reply to the originating session.');
    } else {
      const err = new Error('Could not reach the originating session to deliver this reply.');
      err.status = 409;
      throw err;
    }
    await store.dismiss({ id, expectedSeq });
    return { ok: true, id, action, dismissed: true };
  }

  const closeTargetItem = async () => {
    if (!notification.itemKey) return false;
    const noggin = await openNogginByLocation(notification.nogginUri, { watch: true });
    if (!noggin || noggin.readOnly) {
      const err = new Error('This noggin is read-only and cannot be modified.');
      err.status = 400;
      throw err;
    }
    try {
      await verbs.done(noggin, { key: notification.itemKey, by: 'user' });
    } catch (error) {
      if (error?.code === 'open-descendants' || error?.code === 'open-prerequisites') {
        const err = new Error(error.message || 'Item has open subitems or prerequisites.');
        err.status = 409;
        err.code = error.code;
        throw err;
      }
      throw error;
    }
    return true;
  };

  const archiveNestedTarget = async () => {
    if (!targetLink || !isNestedChatLink(targetLink) || notification.isNestedSession !== true) {
      return { archived: false, reason: 'Only nested sessions can be archived from a notification.' };
    }
    if (isSelfSession) {
      return { archived: false, reason: 'Switch to another chat to archive the currently active nested session.' };
    }
    if (typeof s?.rpc?.tools?.execute !== 'function') {
      return { archived: false, reason: 'Archiving sessions is not supported in this host.' };
    }
    try {
      const res = await s.rpc.tools.execute({
        name: 'archive_chat',
        arguments: { chat: targetLink },
      });
      assertToolSuccess(res, 'Could not archive the nested session.');
    } catch (error) {
      return { archived: false, reason: String(error?.message ?? error) || 'Could not archive the nested session.' };
    }
    // Immediately mark the archived session's collaborator as archived on the
    // noggin and clear its live busy cache so it disappears from the active rail.
    const archivedChatId = extractHostChatId(targetLink);
    if (archivedChatId) peerLastBusyAt.delete(archivedChatId);
    if (notification.collaboratorId && notification.nogginUri) {
      try {
        const noggin = await openNogginByLocation(notification.nogginUri, { watch: true });
        if (noggin && !noggin.readOnly) {
          autoArchivedCollaborators.add(`${noggin.location}\0${notification.collaboratorId}`);
          await verbs.archiveCollaborator(noggin, { id: notification.collaboratorId, archived: true });
        }
      } catch (error) {
        logWarning(`noggin: couldn't archive collaborator for archived session: ${error?.message ?? error}`);
      }
      await store.dismiss({ collaboratorId: notification.collaboratorId }).catch(() => {});
    }
    void resolveHostChat(harnessConversationId);
    return { archived: true };
  };

  const postArchiveRetryCard = async (reason) => store.post({
    nogginUri: notification.nogginUri,
    ...(notification.itemKey ? { itemKey: notification.itemKey } : {}),
    collaboratorId: notification.collaboratorId,
    ...(notification.collaboratorName ? { collaboratorName: notification.collaboratorName } : {}),
    ...(targetLink ? { sessionLink: targetLink } : {}),
    ...(typeof notification.isNestedSession === 'boolean' ? { isNestedSession: notification.isNestedSession } : {}),
    summary: 'Item closed — archive session',
    body: reason,
    choices: [{ id: 'retry-archive', label: 'Archive session', action: 'archive_session', primary: true }],
    allowReply: false,
  });

  if (action === 'close_item') {
    if (!notification.itemKey) {
      const err = new Error('This notification is not linked to a noggin item.');
      err.status = 400;
      throw err;
    }
    await closeTargetItem();
    await store.dismiss({ id, expectedSeq });
    return { ok: true, id, action, dismissed: true };
  }

  if (action === 'archive_session') {
    const outcome = await archiveNestedTarget();
    if (!outcome.archived) {
      const reason = outcome.reason || 'Could not archive the originating session.';
      if (allowRecentlyDismissed) {
        const retryNotification = await postArchiveRetryCard(reason);
        return {
          ok: true,
          id: retryNotification.id,
          action,
          dismissed: false,
          notification: retryNotification,
          warning: `Item closed. ${reason}`,
        };
      }
      const err = new Error(reason);
      err.status = 409;
      throw err;
    }
    await store.dismiss({ id, expectedSeq });
    return { ok: true, id, action, dismissed: true };
  }

  if (action === 'close_and_archive') {
    await closeTargetItem();
    const outcome = await archiveNestedTarget();
    if (outcome.archived) {
      await store.dismiss({ id, expectedSeq });
      return { ok: true, id, action, dismissed: true };
    }
    const reason = outcome.reason || 'Could not archive the originating session.';
    const retryNotification = await postArchiveRetryCard(reason);
    return {
      ok: true,
      id: retryNotification.id,
      action,
      dismissed: false,
      notification: retryNotification,
      warning: `Item closed. ${reason}`,
    };
  }

  const err = new Error(`Unknown notification action '${action}'`);
  err.status = 400;
  throw err;
}

const notificationsAdapter = {
  list: () => notificationsStore().list(),
  dismiss: (input) => notificationsStore().dismiss(input),
  onDidChange: (listener) => notificationsStore().onDidChange(listener),
  act: (payload) => handleNotificationAction(payload),
};

// Canvas Host state (~/.noggin/canvas-state.json): persists each Host Chat's
// independent open panes, expanded state, and splitter weights keyed by
// `harnessConversationId` (known synchronously at Turn 0). Whenever the Host
// Session's `main` Host Chat saves its stack, it mirrors a root seed under
// `hostSessionId` so new nested Host Chats copy the root chat's open panes on
// first open and stay independent thereafter.
let hostState;
async function resolveCanvasHostState() {
  const convId = harnessConversationId ?? (await joined).sessionId;
  await resolveHostChat(convId);
  const key = convId || hostChatId || hostSessionId || 'default';
  if (!hostState || hostState.sessionKey !== key) {
    hostState?.dispose?.();
    hostState = openCanvasHostStateStore({
      sessionKey: key,
      hostSessionKey: hostSessionId,
      isMainHostChat,
      onError: (error) => logWarning(`noggin canvas state: ${error?.message ?? error}`),
    });
  } else {
    hostState.setHostSessionContext({ hostSessionKey: hostSessionId, isMainHostChat });
  }
  return hostState;
}

function existingWorkspaceNogginUri(root) {
  if (!root) return null;
  const candidate = workspaceNogginLocation(root);
  return fs.existsSync(fileURLToPath(candidate)) ? candidate : null;
}

const skillCapabilities = {
  canRunInNestedSession: () => skillRunner.canRunInNestedSession(),
  canStartNewSession: () => skillRunner.canStartNewSession(),
};

async function openInstance(workspacePath, store) {
  const server = await startCanvasServer({
    workspacePath,
    session: buildSessionSnapshot(),
    hostState: store,
    onHostStateChanged: (state) => {
      void syncCanvasTitle(state?.focusedUri ?? null);
    },
    assetsDir: ASSETS_DIR,
    agentTodos,
    settings: settingsStore(),
    staleness,
    runSkill: runCanvasSkill,
    startNewSession: startCanvasItemSession,
    skillCapabilities,
    notifications: notificationsAdapter,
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
  open: async ({ instanceId, extensionId, input }) => {
    const root = await workspaceRoot();
    lastWorkspacePath = root;
    const store = await resolveCanvasHostState();
    const prevUri = store.read().focusedUri ?? null;

    let targetUri = null;
    if (!store.hasSession()) {
      await store.seedFromRootIfEmpty(hostSessionId);
    }
    if (typeof input?.noggin === 'string' && input.noggin.trim()) {
      targetUri = resolveLocation(input.noggin, root);
      try {
        await openNogginByLocation(targetUri, { watch: true });
      } catch (error) {
        throw new CanvasError('noggin-open-failed', `Couldn't open the noggin at ${targetUri}: ${error?.message ?? error}`);
      }
      await store.ensureOpen(targetUri);
    } else if (!store.hasSession()) {
      const wsUri = existingWorkspaceNogginUri(root);
      if (wsUri) {
        await store.ensureOpen(wsUri);
        targetUri = wsUri;
      }
    }

    const activeUri = store.read().focusedUri ?? null;
    const title = await resolveTitleForUri(activeUri, root);

    let entry = instances.get(instanceId);
    const alreadyOpen = Boolean(entry);
    if (!entry) {
      entry = { ready: openInstance(root, store), extensionId, lastTitle: title };
      instances.set(instanceId, entry);
      entry.ready.catch(() => { if (instances.get(instanceId) === entry) instances.delete(instanceId); });
    } else {
      if (extensionId) entry.extensionId = extensionId;
      entry.lastTitle = title;
    }
    const { server } = await entry.ready;
    if (alreadyOpen && targetUri && targetUri !== prevUri) {
      server.openNoggin(targetUri);
    }
    // Strictly enforce at most one open Noggin canvas per chat.
    void closeOtherCanvasInstances(instanceId);
    void resolveHostChat(harnessConversationId);
    titleTimer ??= setInterval(() => { void resolveHostChat(harnessConversationId); }, 5000);
    titleTimer.unref();
    return { url: server.url, title };
  },
  onClose: async ({ instanceId }) => {
    const entry = instances.get(instanceId);
    instances.delete(instanceId);
    if (instances.size === 0) {
      clearInterval(titleTimer);
      titleTimer = undefined;
      disposeTitleWatcher();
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

async function startCanvasItemSession({ nogginUri, itemKey, itemLabel }) {
  const targetUri = typeof nogginUri === 'string' && nogginUri.trim()
    ? resolveLocation(nogginUri, await workspaceRoot())
    : await activeNogginUri();
  const result = await skillRunner.startItemSession({
    nogginUri: targetUri,
    itemKey,
    itemLabel,
  });
  return result;
}

/** The chat a skill launch ended up in, for its running card. */
async function skillRunIdentity(result, skillName) {
  if (result?.mode === 'chat') {
    const host = hostChatId
      ? { collaboratorId: activeCollaboratorId(), title: currentHostChatTitle }
      : await resolveHostChat(harnessConversationId);
    return {
      collaboratorId: host.collaboratorId,
      collaboratorName: host.title ?? skillName,
      sessionLink: currentHostChatOpenLink,
      isNestedSession: Boolean(isAgentHost && hostChatId && !isMainHostChat),
    };
  }
  const chatId = extractHostChatId(result?.openLink ?? result?.sessionId);
  return {
    ...(chatId ? { collaboratorId: `agent:copilot/${chatId}` } : {}),
    collaboratorName: result?.sessionTitle || skillName,
    sessionLink: result?.openLink,
    isNestedSession: result?.mode === 'nested',
  };
}

async function runCanvasSkill({ nogginUri, skillName, itemKey, itemLabel, mode, extraInstructions = '' }) {
  const given = typeof nogginUri === 'string' ? nogginUri.trim() : '';
  // The canvas sends full URIs. Looking up the workspace root is a round trip
  // to the runtime, so skip it rather than delay the running card.
  const targetUri = given
    ? resolveLocation(given, /^[a-z][a-z0-9+.-]*:\/\//i.test(given) ? null : await workspaceRoot())
    : await activeNogginUri();

  const launch = async () => {
    const skills = await skillsForUri(targetUri);
    const skill = findSkill(skillName, skills);
    if (!skill) {
      const available = skills.map((s) => s.name).join(', ') || '(none)';
      const err = new Error(`Unknown noggin skill '${skillName}'; available skills: ${available}`);
      err.status = 400;
      throw err;
    }
    return skillRunner.runSkill({
      skill,
      nogginUri: targetUri,
      itemKey,
      itemLabel,
      extraInstructions,
      mode,
    });
  };

  // The card is replaced in place when the skill calls `noggin_notify`, or
  // cleared when the session finishes or stops.
  const result = targetUri
    ? await launchWithRunningCard({
      getStore: notificationsStore,
      nogginUri: targetUri,
      itemKey,
      skillName,
      launch,
      identify: (launched) => skillRunIdentity(launched, skillName),
      onShown: ensureRunningPoll,
      logWarning,
    })
    : await launch();
  if (result?.fallback) broadcastCapabilities();
  return result;
}

const skillCommand = {
  name: SKILL_COMMAND_NAME,
  description: SKILL_COMMAND_DESCRIPTION,
  handler: createSkillCommandHandler({
    getSkills: activeSkills,
    getActiveNogginUri: activeNogginUri,
    isCurrentSessionNested: () => Boolean(isAgentHost && hostChatId && !isMainHostChat),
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

const DEFAULT_CANVAS_INSTANCE_ID = 'noggin-workspace';

function broadcastHostState(stack) {
  for (const entry of instances.values()) {
    entry.ready.then(({ server }) => server.setHostState?.(stack), () => {});
  }
}

async function isCanvasOpen() {
  if (instances.size > 0) return true;
  try {
    const s = await joined;
    const { openCanvases } = await s.rpc.canvas.listOpen();
    return Boolean(openCanvases?.some((inst) => inst.canvasId === CANVAS.id));
  } catch {
    return false;
  }
}

async function ensureCanvasOpen({ reveal = false, uri = null } = {}) {
  try {
    const s = await joined;
    if (instances.size > 0) {
      const [instanceId, entry] = instances.entries().next().value;
      const { server } = await entry.ready;
      const visible = server.isClientVisible?.() === true;
      if (reveal && !visible) {
        await s.rpc.canvas.close({ instanceId }).catch(() => {});
        await s.rpc.canvas.open({
          canvasId: CANVAS.id,
          ...(entry.extensionId ? { extensionId: entry.extensionId } : {}),
          instanceId,
          input: {},
        });
      } else {
        await syncCanvasTitle(uri);
      }
      return { opened: true };
    }
    let existing = null;
    try {
      const { openCanvases } = await s.rpc.canvas.listOpen();
      existing = openCanvases?.find((inst) => inst.canvasId === CANVAS.id) ?? null;
    } catch { /* older runtimes may lack listOpen */ }
    if (existing && reveal) {
      await s.rpc.canvas.close({ instanceId: existing.instanceId }).catch(() => {});
    }
    await s.rpc.canvas.open({
      canvasId: CANVAS.id,
      ...(existing?.extensionId ? { extensionId: existing.extensionId } : {}),
      instanceId: existing?.instanceId ?? DEFAULT_CANVAS_INSTANCE_ID,
      input: {},
    });
    return { opened: true };
  } catch (error) {
    const message = error?.message ?? String(error);
    logWarning(`noggin: couldn't auto-open canvas: ${message}`);
    return { opened: false, error: message };
  }
}

const canvasTools = createCanvasTools({
  getHostState: resolveCanvasHostState,
  getHostSessionId: () => hostSessionId,
  getWorkspaceRoot: workspaceRoot,
  resolveLocation,
  openNoggin: openNogginByLocation,
  getSettings: settingsStore,
  isCanvasOpen,
  ensureCanvasOpen,
  broadcastHostState,
  onNogginChanged: (uri) => syncCanvasTitle(uri),
  inArrivalOrder,
  onInvocation: (invocation) => {
    if (invocation?.sessionId) harnessConversationId = invocation.sessionId;
  },
});

joined = joinSession({
  canvases: [canvas],
  tools: [...tools, ...canvasTools],
  hooks: nogginHooks.hooks,
  interaction: { commands: [skillCommand] },
});
const session = await joined;
harnessConversationId = session.sessionId;
void resolveHostChat(harnessConversationId);
void skillRunner.probeNewSessionCapability().then(() => broadcastCapabilities());
session.on('session.todos_changed', () => {
  void agentTodos.refresh();
  nogginHooks.noteTodosChanged();
});
session.on('session.idle', () => {
  void clearOwnRunningNotifications({ minAgeMs: 1200 });
});
session.on('session.error', () => {
  void clearOwnRunningNotifications();
});
session.on('session.compaction_complete', () => nogginHooks.noteCompaction());
session.on('session.title_changed', (ev) => {
  const op = (isAgentHost || hostSessionId)
    ? resolveHostChat(harnessConversationId)
    : updateChatTitle(ev?.data?.title);
  void op.catch((error) => {
    logWarning(`noggin: couldn't handle session.title_changed: ${error?.message ?? error}`);
  });
});
session.on('session.context_changed', (ev) => {
  const nextRoot = typeof ev?.data?.cwd === 'string' && ev.data.cwd.trim() ? ev.data.cwd.trim() : null;
  const nextBranch = typeof ev?.data?.branch === 'string' && ev.data.branch.trim() ? ev.data.branch.trim() : null;
  if (nextBranch) hostChatMeta.branch = nextBranch;
  if (nextRoot === lastWorkspacePath) {
    if (nextBranch) broadcastSession();
    return;
  }
  lastWorkspacePath = nextRoot;
  broadcastSession();
  void (async () => {
    const store = await resolveCanvasHostState();
    const ensureUri = existingWorkspaceNogginUri(nextRoot);
    await store.recordActiveWorkspace(nextRoot);
    if (ensureUri) {
      await store.ensureOpen(ensureUri);
      void syncCanvasTitle(ensureUri);
    }
    for (const entry of instances.values()) {
      entry.ready.then(({ server }) => server.setWorkspace(nextRoot, { ensureUri }), () => {});
    }
    void resolveHostChat(harnessConversationId);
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

// Re-attach the chat's single noggin canvas if one was already open before an
// in-session extension reload so the host receives a fresh URL and live title
// without requiring manual reopening. Close any stray duplicates.
try {
  const { openCanvases } = await session.rpc.canvas.listOpen();
  const nogginCanvases = (openCanvases ?? []).filter((inst) => inst.canvasId === CANVAS.id);
  const [primary, ...extras] = nogginCanvases;
  for (const extra of extras) {
    void session.rpc.canvas.close({ instanceId: extra.instanceId }).catch(() => {});
  }
  if (primary && !instances.has(primary.instanceId)) {
    void session.rpc.canvas.open({
      canvasId: primary.canvasId,
      extensionId: primary.extensionId,
      instanceId: primary.instanceId,
      input: primary.input ?? {},
    }).catch((error) => {
      logWarning(`noggin: couldn't reopen canvas ${primary.instanceId}: ${error?.message ?? error}`);
    });
  }
} catch {
  // Older runtimes or hosts without canvas.listOpen simply ignore this.
}
