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

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import '../engine/providers/http.mjs'; // side-effect: registers http:// and https:// (read-only)
import { verbs } from '../engine/noggin-api.mjs';
import { findSkill, resolveSkills } from '../engine/skills.mjs';
import { TOOLS, activityOf, openNogginByLocation, toolResultText, toolErrorText } from '../mcp/tools.mjs';
import { createIdentity } from '../identity/index.mjs';
import { openFileSettingsStore } from '../settings/src/file-store.ts';
import { reconcileStaleItemNotifications } from '../settings/src/notifications.ts';
import { releaseQuestions } from '../settings/src/questions.ts';
import { REQUEST_MARKER_PREFIX } from '../settings/src/requests.ts';
import { openStateDb } from '../settings/src/state-db.ts';
import { createAgentTodoFeed } from './agent-todos.mjs';
import { createAskUserTool, joinWithAskUser } from './ask-user.mjs';
import { createAutoOpen } from './auto-open.mjs';
import { startCanvasServer } from './canvas-server.mjs';
import { formatCanvasTitle } from './canvas-title.mjs';
import { createCanvasTools } from './canvas-tools.mjs';
import { cardReplyGuidance, createProgressReminder, waitingCardsReminder } from './card-messages.mjs';
import { createChatArchiver, takenByArchiving } from './chat-archiver.mjs';
import { pickCollaboratorIcon } from './collaborator-icon.mjs';
import { addCollaborator, collaboratorIdForHostChat, createCollaboratorSync } from './collaborator-sync.mjs';
import { copilot } from './copilot-bridge/index.mjs';
import { CANVAS, TOOL_DECLARATIONS, WORKSPACE_NOGGIN_FILE } from './declarations.mjs';
import { createNogginHooks } from './hooks.mjs';
import { createHostReadiness } from './host-readiness.mjs';
import { openPanelState } from './host-state.mjs';
import { createNotificationActions } from './notification-actions.mjs';
import { createRefusedReplies } from './refused-replies.mjs'; // vscode#351856
import { createNotificationReconciler } from './notification-reconciler.mjs';
import { createOwnChatFinder } from './own-chat.mjs';
import { createOwnAttachments, createOwnDetails, createOwnFolder } from './own-details.mjs';
import { createQuestionWaiter } from './question-waiter.mjs';
import {
  SKILL_COMMAND_DESCRIPTION,
  SKILL_COMMAND_NAME,
  createSkillCommandHandler,
} from './skill-command.mjs';
import { createStalenessMonitor } from './staleness.mjs';
import { captureTransaction, toolChanges } from './summary.mjs';
import { createRequestTracker } from './request-tracker.mjs';
import { launchWithRunningCard } from './running-card.mjs';
import { readFirstPrompt, readRequest, readTitle } from './session-log.mjs';
import { buildNewSessionTitle, createSkillRunner } from './skill-runner.mjs';
import { createVisibleRefresh } from './visible-refresh.mjs';
import { createVsCodeWait } from './vscode-wait.mjs';
import { cleanTitle, expandHostChats, extractHostChatId, extractHostSessionId } from './vscode-bridge/chats.mjs';
import { vscode } from './vscode-bridge/index.mjs';

const EXTENSION_FILE = fileURLToPath(import.meta.url);
const ASSETS_DIR = fileURLToPath(new URL('./canvas/', import.meta.url));
// The plugin's skill copy, which carries the protocol the hooks inject.
const SKILL_FILE = fileURLToPath(new URL('../../skills/noggin/SKILL.md', import.meta.url));
const MCP_SERVER_NAME = 'noggin';

// A save in the background can fail, and must never take the chat's noggin down with it.
process.on('unhandledRejection', (error) => {
  console.error(`noggin: something in the background failed: ${error?.stack ?? error}`);
});

const staleness = createStalenessMonitor({
  files: [
    EXTENSION_FILE,
    path.join(ASSETS_DIR, 'canvas.js'),
    path.join(ASSETS_DIR, 'canvas.css'),
  ],
});

let harnessConversationId;
let hostSessionId;
let hostChatId;
let hostChatHarness = 'copilot';
let isMainHostChat = false;
let isAgentHost = false;
let currentHostChatTitle;
let currentHostChatOpenLink;
let hostKnown = false;
/** Nothing here answers for VS Code, so this is a command-line chat. */
let isWithoutHost = false;
let hostRefresh;
let hostLookupError;
let lastBroadcastSessionJson = '';
let lastBroadcastCapabilitiesJson = '';

/** The first prompt since this started, for a chat too new to have one in its log. */
let firstObservedPrompt;
/** This chat's title in its own log, for when the Host doesn't give one. Null until it's been read. */
let loggedTitle = null;
const peerLastBusyAt = new Map();
let runningPollTimer;

const ownFolder = createOwnFolder();
const hostChatMeta = {
  projectPath: null,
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

function titleFromLog(conversationId) {
  if (loggedTitle === null) loggedTitle = cleanTitle(readTitle(conversationId));
  return loggedTitle;
}

function activeCollaboratorId(fallbackHarnessConversationId) {
  if (hostChatId) return `agent:${hostChatHarness || 'copilot'}/${hostChatId}`;
  const fallback = fallbackHarnessConversationId ?? harnessConversationId ?? 'unknown';
  return fallback && fallback !== 'unknown' ? `agent:copilot/${fallback}` : null;
}

/** The app that runs this chat, once that's known. */
function hostName() {
  if (isAgentHost) return 'vscode';
  return hostKnown || isWithoutHost ? 'copilot-cli' : undefined;
}

const ownAttachments = createOwnAttachments({
  read: () => vscode.readOwnAttachments(lookupLimit()),
  log: logWarning,
});

const ownDetails = createOwnDetails({
  getStore: () => stateDb().collaborators,
  getChat: () => {
    const { path: workspace, isWorktree: worktree, branch } = ownFolder.get();
    return {
      id: activeCollaboratorId(),
      host: hostName(),
      workspace,
      worktree,
      branch,
      // Without the Host Chat, `id` isn't the one its card goes by.
      attachments: hostChatId ? ownAttachments.get() : undefined,
    };
  },
});

function buildSessionSnapshot(fallbackHarnessConversationId) {
  const collaboratorId = activeCollaboratorId(fallbackHarnessConversationId);
  const folder = ownFolder.get();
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
      isMain: Boolean(chat.isMain),
      archiveTakes: takenByArchiving(hostChats, chat.hostChatId),
      branch: chat.branch ?? null,
      busy,
      lastActivityAt,
    };
  }).filter((s) => Boolean(s.collaboratorId));
  for (const id of archivedWithChat) sessions.push({ collaboratorId: id, isArchived: true });
  return {
    collaboratorId,
    title: currentHostChatTitle ?? null,
    workspacePath: folder.path ?? null,
    projectPath: folder.projectPath ?? null,
    projectName: folder.projectName ?? null,
    isWorktree: Boolean(folder.isWorktree),
    ...(isAgentHost && hostChatId ? { isMain: isMainHostChat } : {}),
    archiveTakes: takenByArchiving(hostChats, hostChatId),
    branch: folder.branch ?? null,
    busy: hostChatMeta.busy,
    lastActivityAt: hostChatMeta.lastActivityAt,
    ...(sessions.length > 0 ? { sessions } : {}),
    host: hostName(),
    saved: savedDetails(),
  };
}

let hearsDetails = false;
function savedDetails() {
  const { collaborators } = stateDb();
  if (!hearsDetails) {
    hearsDetails = true;
    collaborators.onDidChange(() => {
      if (instances.size > 0) broadcastSession();
    });
  }
  return collaborators.list();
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

let canRenameChats = false;
async function checkCanRenameChats() {
  canRenameChats = await vscode.canRenameChats() ?? canRenameChats;
  broadcastCapabilities();
}

function broadcastCapabilities(force = false) {
  const caps = {
    canRunInNestedSession: skillRunner.canRunInNestedSession(),
    canStartNewSession: skillRunner.canStartNewSession(),
    canRenameChats,
  };
  const serialized = JSON.stringify(caps);
  if (!force && serialized === lastBroadcastCapabilitiesJson) return;
  lastBroadcastCapabilitiesJson = serialized;
  for (const entry of instances.values()) {
    entry.ready.then(({ server }) => server.setCapabilities?.(caps), () => {});
  }
}

const vscodeWait = createVsCodeWait();
// A question VS Code lost would otherwise hold up every one after it.
const VSCODE_LOOKUP_LIMIT_MS = 30_000;
const lookupLimit = () => ({ signal: AbortSignal.timeout(VSCODE_LOOKUP_LIMIT_MS) });
const lookUpSession = (id) => vscode.lookUpSession(id, lookupLimit());

const collaboratorSync = createCollaboratorSync({
  lookUpSession,
  onArchived: (ids) => {
    for (const collaboratorId of ids) void notificationsStore().dismiss({ collaboratorId }).catch(() => {});
  },
});
let lastArchivedScanAt = 0;
/** Archived collaborators of the noggin being shown whose chats are archived too. */
let archivedWithChat = [];

async function syncCollaborators(titles) {
  try {
    const noggin = await activeOrWorkspaceNoggin();
    if (!noggin || noggin.readOnly) return;
    await collaboratorSync.identify(noggin);
    await collaboratorSync.copyTo(noggin, titles);
    collaboratorSync.forgetDeleted();
    archivedWithChat = (noggin.collaborators ?? [])
      .filter((c) => c.archived && collaboratorSync.chatOf(c.id)?.isArchived)
      .map((c) => c.id);
  } catch (error) {
    logWarning(`noggin: couldn't sync collaborator metadata: ${error?.message ?? error}`);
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
    if (visibleRefresh.isVisible()) void resolveHostChat(harnessConversationId);
  }, 2000);
  runningPollTimer.unref?.();
}

// What waits for the Host goes ahead without it after this long. Anything that
// arrives later is filled in then.
const SESSION_WAIT_MS = 5_000;
// A noggin records who changed it for good, so tools wait longer than hooks.
const TOOL_CHAT_WAIT_MS = 10_000;
const HOOK_CHAT_WAIT_MS = 2_000;

const hostReadiness = createHostReadiness({
  retry: () => { void runHostRefresh(harnessConversationId); },
});

let hostSessionRead;
/** Read the Host Session this chat is in. Doesn't wait to learn which of its chats this is. */
function readOwnHostSession() {
  hostSessionRead ??= (async () => {
    const hostSession = await vscode.readSession(lookupLimit());
    hostKnown = true;
    hostReadiness.answered();
    if (hostSession.hostSessionId) hostSessionId = hostSession.hostSessionId;
    if (hostSession.isAgentHost) {
      isAgentHost = true;
      skillRunner.setHostCreateSessionAvailable(true);
      broadcastCapabilities();
      if (!canRenameChats) void checkCanRenameChats();
    }
    if (hostSession.projectPath) hostChatMeta.projectPath = hostSession.projectPath;
    ownFolder.hostSays(hostSession);
    return hostSession;
  })().finally(() => { hostSessionRead = undefined; });
  return hostSessionRead;
}

let ownChatSave = null;
let ownChatSaveError;
/** Nested chats look here for the noggin their session's main chat has open. */
function saveOwnChat(convId) {
  ownChatSave ??= stateDb().chat(convId).setHostChat({ hostChatId, hostSessionId, isMain: isMainHostChat }).then(
    () => { ownChatSaveError = undefined; },
    (error) => {
      if (error.message !== ownChatSaveError) console.error(`noggin: couldn't save which chat this is: ${error.message}`);
      ownChatSaveError = error.message;
    },
  ).finally(() => { ownChatSave = null; });
}

/** Take in which Host Chat this is, however late that's learned. */
function applyOwnChat(chat, convId) {
  hostChatId = chat.hostChatId;
  isMainHostChat = Boolean(chat.isMain);
  hostChatHarness = chat.harness || 'copilot';
  if (chat.openLink) currentHostChatOpenLink = chat.openLink;
  if (convId && hostSessionId) saveOwnChat(convId);
  if (chat.modifiedAt) {
    hostChatMeta.lastActivityAt = newerIsoTimestamp(hostChatMeta.lastActivityAt, chat.modifiedAt);
  }
  if (!hostChatMeta.hasHookActivity) {
    hostChatMeta.busy = Boolean(chat.busy);
  }
  const title = chat.title ?? titleFromLog(convId);
  if (title) currentHostChatTitle = title;
  const collaboratorId = collaboratorIdForHostChat(chat);
  // Backfill any notifications posted before this was known.
  if (collaboratorId && typeof notificationsStore().patchIdentity === 'function') {
    void notificationsStore().patchIdentity({
      matchCollaboratorIds: [...new Set([...(convId ? [`agent:copilot/${convId}`] : []), collaboratorId])],
      collaboratorId,
      ...(title ? { collaboratorName: title } : {}),
      ...(currentHostChatOpenLink ? { sessionLink: currentHostChatOpenLink } : {}),
      isNestedSession: !isMainHostChat,
    }).catch(() => {});
  }
  return { collaboratorId, title };
}

const ownChatFinder = createOwnChatFinder({
  copilot,
  vscode,
  remembered: () => (harnessConversationId ? stateDb().chat(harnessConversationId).read()?.hostChatId : null),
  onFound: async (chat) => {
    applyOwnChat(chat, harnessConversationId);
    await requestTracker.identified();
    broadcastSession();
    void Promise.resolve(hostRefresh).then(() => runHostRefresh(harnessConversationId));
  },
  onError: (error) => console.error(`noggin: couldn't look up which chat this is: ${error?.message ?? error}`),
});

function describeOwnChat(convId) {
  return {
    hostSessionId,
    hostChatId,
    isMainHostChat,
    collaboratorId: activeCollaboratorId(convId) ?? 'agent:copilot/unknown',
    title: currentHostChatTitle,
  };
}

async function runHostRefresh(fallbackHarnessConversationId) {
  if (!hostRefresh) {
    hostRefresh = (async () => {
      const convId = fallbackHarnessConversationId ?? harnessConversationId;
      vscodeWait.asked();
      try {
        const hostSession = await readOwnHostSession();
        if (isAgentHost) void ownAttachments.refresh().then(() => ownDetails.mayHaveChanged());
        if (!hostChatId && convId) await stateDb().chat(convId).whenRead(STATE_WAIT_MS).catch(() => {});
        const titleUpdates = new Map();
        const ownChat = ownChatFinder.known(hostSession, hostChatId);
        if (ownChat) {
          const { collaboratorId, title } = applyOwnChat(ownChat, convId);
          if (collaboratorId && title) titleUpdates.set(collaboratorId, title);
        } else {
          currentHostChatTitle ??= titleFromLog(convId);
          ownChatFinder.search(expandHostChats(hostSession));
        }

        const scopeWs = hostSession.projectPath ?? hostSession.workingDirectory ?? lastWorkspacePath ?? undefined;
        const nowMs = Date.now();
        const shouldScanArchived = nowMs - lastArchivedScanAt >= 60_000;
        const polledAt = Date.now();
        let allChats = await vscode.readChats({ workspace: scopeWs, includeArchived: shouldScanArchived }, lookupLimit())
          .catch((error) => { vscodeWait.failed(error); return null; });
        if (Array.isArray(allChats) && shouldScanArchived) {
          lastArchivedScanAt = nowMs;
        }
        if (Array.isArray(allChats)) {
          allChats = await collaboratorSync.look(allChats);
          vscodeWait.answered();
          const nowIso = new Date().toISOString();
          hostChats = allChats;
          for (const chat of allChats) {
            const cid = collaboratorIdForHostChat(chat);
            if (chat.isArchived) {
              peerLastBusyAt.delete(chat.hostChatId);
              continue;
            }
            if (chat.busy) peerLastBusyAt.set(chat.hostChatId, nowIso);
            if (cid && chat.title) titleUpdates.set(cid, chat.title);
          }
          await notificationReconciler.reconcileWithHostChats(allChats, { polledAt });
        }
        await syncCollaborators(titleUpdates);
        hostLookupError = undefined;
      } catch (error) {
        vscodeWait.failed(error);
        if (hostReadiness.failed()) {
          isWithoutHost = error?.code === 'unavailable';
          const message = `noggin: couldn't refresh Host Chat metadata: ${error?.message ?? error}`;
          if (message !== hostLookupError) logWarning(message);
          hostLookupError = message;
        }
        currentHostChatTitle ??= titleFromLog(convId);
      }
      await requestTracker.identified();
      broadcastSession();
      ownDetails.mayHaveChanged();
      return describeOwnChat(convId);
    })().finally(() => { hostRefresh = undefined; });
  }
  return hostRefresh;
}

/** @param {{ waitMs?: number }} [opts]  How long to wait if this chat is still being looked up. */
async function resolveHostChat(fallbackHarnessConversationId, { waitMs = 0 } = {}) {
  const result = await runHostRefresh(fallbackHarnessConversationId);
  if (result.hostChatId || waitMs === 0) return result;
  await ownChatFinder.wait(waitMs);
  return describeOwnChat(fallbackHarnessConversationId);
}

async function updateChatTitle(title, collaboratorId = activeCollaboratorId()) {
  const cleaned = cleanTitle(title);
  if (!cleaned) return;
  const changed = currentHostChatTitle !== cleaned;
  currentHostChatTitle = cleaned;
  if (changed) broadcastSession();
  if (!collaboratorId) return;
  await syncCollaborators(new Map([[collaboratorId, cleaned]]));
}

const agentTodos = createAgentTodoFeed(copilot.readTodos);

async function workspaceRoot() {
  const { cwd, branch } = await copilot.readWorkspace();
  ownFolder.chatStartedIn(cwd, branch);
  return cwd;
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
  void copilot.log(message, { level: 'warning' }).catch(() => {});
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

/** For the database, which other processes keep busy for a few milliseconds at a time. */
const STATE_WAIT_MS = 2_000;

let ownPanel;
/** What this chat's panel shows, whether or not it's open. */
async function panelState() {
  const conversation = harnessConversationId ?? await copilot.conversationId();
  const chat = stateDb().chat(conversation);
  await chat.whenRead(STATE_WAIT_MS).catch(() => {});
  if (ownPanel?.conversation !== conversation) {
    const onError = (error) => logWarning(`noggin: couldn't save which noggin this chat has open: ${error.message}`);
    ownPanel = { conversation, state: openPanelState({ chat, onError }) };
  }
  return ownPanel.state;
}

/** Give this chat its first noggin, as its panel does when it opens. Changes nothing if it's had one. */
async function openFirstNoggin(panel, root) {
  if (panel.hasOpened()) return panel.read();
  if (!hostSessionId) {
    let timer;
    await Promise.race([
      readOwnHostSession().catch(() => {}),
      new Promise((resolve) => { timer = setTimeout(resolve, SESSION_WAIT_MS); }),
    ]);
    clearTimeout(timer);
  }
  return panel.openFirst({ hostSessionId, workspaceUri: existingWorkspaceNogginUri(root) });
}

// Prefer this chat's currently active canvas noggin when one is open;
// otherwise fall back to the workspace's existing `.noggin.yaml` (so sessions
// without an open canvas still co-maintain the workspace noggin without
// creating one unasked).
async function activeOrWorkspaceNoggin() {
  try {
    const stack = (await panelState()).read();
    if (stack.focusedUri) {
      return await openNogginByLocation(stack.focusedUri, { watch: true });
    }
  } catch { /* fall back to workspace noggin */ }
  return workspaceNoggin();
}

async function readActiveCanvasState() {
  try {
    const stack = (await panelState()).read();
    if (stack.panes.length === 0) return null;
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
  hasEarlierPrompt: (conversationId) => readRequest(conversationId).prompt !== undefined,
  onUserPrompt: (prompt, invocation) => {
    if (invocation?.sessionId) harnessConversationId = invocation.sessionId;
    if (typeof prompt === 'string' && prompt.trim()) firstObservedPrompt ??= prompt;
    if (!hostChatId) void resolveHostChat(invocation?.sessionId);
  },
  onActivity: ({ busy, at }) => {
    hostChatMeta.hasHookActivity = true;
    hostChatMeta.busy = Boolean(busy);
    hostChatMeta.lastActivityAt = newerIsoTimestamp(hostChatMeta.lastActivityAt, at);
    if (!hostChatId) {
      void resolveHostChat(harnessConversationId);
    }
    // What the turn made has just been recorded, and VS Code can stop the chat 10 seconds from now.
    if (!busy) void Promise.resolve(hostRefresh).then(() => runHostRefresh(harnessConversationId));
    broadcastSession();
  },
  waitingCards: (prompt) => {
    const collaboratorId = activeCollaboratorId();
    if (!collaboratorId) return '';
    const cards = notificationsStore().list({ collaboratorId });
    return waitingCardsReminder(prompt, cards) || cardReplyGuidance(prompt, cards);
  },
  progressReminder: createProgressReminder({ getStore: notificationsStore, getChat: () => ownChat(), getOtherIds: () => requestTracker.otherCardIds() }),
  byIds: async (invocation) => {
    const convId = invocation?.sessionId;
    if (convId) harnessConversationId = convId;
    const host = await resolveHostChat(convId, { waitMs: HOOK_CHAT_WAIT_MS });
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

const ITEM_TOOLS = new Set(['noggin_add', 'noggin_edit', 'noggin_done', 'noggin_note', 'noggin_move', 'noggin_link']);
/** Whether a call leaves something of this chat's to see: an item it added or changed, or a card. */
const touchesItem = (name, input) => ITEM_TOOLS.has(name)
  || (name === 'noggin_notify' && (input.running === true || input.dismiss !== true));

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
  copilot,
  vscode,
  openNoggin: openNogginByLocation,
  getWorkspacePath: workspaceRoot,
  getProjectPath: () => hostChatMeta.projectPath,
  isCurrentSessionNested: () => Boolean(isAgentHost && hostChatId && !isMainHostChat),
  logWarning,
});

// Until the Host has said whether this is one of its chats, and which.
const isIdentityProvisional = () => !hostKnown || (isAgentHost && !hostChatId);

/** This chat, as known right now. */
function ownChat() {
  const collaboratorId = activeCollaboratorId();
  return collaboratorId ? {
    collaboratorId,
    provisional: isIdentityProvisional(),
    conversationId: harnessConversationId,
    ...(currentHostChatTitle ? { collaboratorName: currentHostChatTitle } : {}),
    ...(currentHostChatOpenLink ? { sessionLink: currentHostChatOpenLink } : {}),
    ...(isAgentHost && hostChatId ? { isNestedSession: !isMainHostChat } : {}),
  } : null;
}

const requestTracker = createRequestTracker({
  getStore: notificationsStore,
  getChat: ownChat,
  logWarning,
});

const declareOwnRunning = async (input) => {
  const card = await requestTracker.declare(input);
  ensureRunningPoll();
  return card;
};

const isCollaborator = (noggin, id) => Boolean(noggin.collaborators?.some((c) => c.id === id));

/** Runs in the background once a chat has become a collaborator; on failure the chat keeps the default icon. */
async function giveChatIcon(noggin, by, title, readFirstMessage = () => undefined) {
  try {
    await pickCollaboratorIcon({
      noggin,
      by,
      title,
      firstMessage: readFirstMessage(),
      askModel: copilot.askModel,
      serverName: MCP_SERVER_NAME,
    });
  } catch (error) {
    // logWarning would show up in the chat.
    console.error(`noggin: couldn't pick a collaborator icon: ${error?.message ?? error}`);
  }
}

/**
 * Save a chat that was just started from a noggin, which can take a minute or
 * more to use it. Its color and icon are then settled, and the user can change
 * them. On failure it's saved when it first uses the noggin, like any chat.
 */
async function saveStartedChat(nogginUri, { collaboratorId, collaboratorName }) {
  try {
    const noggin = await openNogginByLocation(nogginUri, { watch: true });
    if (await addCollaborator(noggin, { id: collaboratorId, name: collaboratorName })) {
      await giveChatIcon(noggin, collaboratorId, collaboratorName);
    }
  } catch (error) {
    console.error(`noggin: couldn't save a new chat as a collaborator: ${error?.message ?? error}`);
  }
}

/** Whose call a question is waiting for (`wait` on its notification). */
const WAIT_AS = process.env.SESSION_ID || `pid-${process.pid}`;

const questionWaiter = createQuestionWaiter({
  getStore: notificationsStore,
  getPendingItems: copilot.readPendingMessages,
});

const ITEM_LIFECYCLE_TOOLS = new Set(['noggin_done', 'noggin_edit', 'noggin_delete']);

const tools = TOOL_DECLARATIONS.map((declaration) => {
  const tool = TOOLS.find((t) => t.name === declaration.name);
  return {
    ...declaration,
    handler: async (args, invocation) => {
      const { result, waitForAnswer } = await run(args, invocation);
      // Not in arrival order: every other noggin call would have to wait for the user too.
      return waitForAnswer ? waitForAnswer() : result;
    },
  };

  function run(args, invocation) {
    let waitForAnswer;
    return inArrivalOrder(async () => {
      const input = { ...(args ?? {}) };
      const convId = invocation?.sessionId;
      if (convId) harnessConversationId = convId;
      const host = await resolveHostChat(convId, { waitMs: TOOL_CHAT_WAIT_MS });
      const by = host.collaboratorId;
      const byName = host.title;
      const changing = changesNoggin(tool.name, input);
      try {
        const root = await workspaceRoot();
        const byMeta = {
          ...(currentHostChatOpenLink ? { sessionLink: currentHostChatOpenLink } : {}),
          ...(isAgentHost && hostChatId ? { isNestedSession: !isMainHostChat } : {}),
        };
        let data;
        let noggin;
        let before;
        let after;
        const notifStore = notificationsStore();
        if (tool.skipNoggin) {
          for (const key of ['from', 'to']) {
            if (typeof input[key] === 'string' && input[key].trim()) input[key] = resolveLocation(input[key], root);
          }
          data = await tool.handler(input, undefined, by, settingsStore(), byName, { notifications: notifStore, declareRunning: declareOwnRunning, onPosted: requestTracker.posted }, byMeta);
        } else {
          input.noggin = resolveLocation(input.noggin, root);
          noggin = await openNogginByLocation(input.noggin, { watch: true });
          const trackLifecycle = ITEM_LIFECYCLE_TOOLS.has(tool.name);
          const beforeStates = trackLifecycle
            ? new Map(noggin.items.filter((it) => !it.linkTo).map((it) => [it.key, { status: it.status, archived: Boolean(it.archived) }]))
            : null;
          const tx = changing ? captureTransaction(noggin.location) : null;
          // Until the Host says which chat this is, `by` is a stand-in id.
          const canJoin = (!isAgentHost || Boolean(hostChatId)) && !isCollaborator(noggin, by);
          const wait = tool.name === 'noggin_notify' && input.wait === true ? await questionWaiter.prepare(invocation) : null;
          data = await tool.handler(
            input,
            noggin,
            by,
            settingsStore(),
            byName,
            { ...(tx ? { onTransaction: tx.onTransaction } : {}), ...(wait ? { waitAs: WAIT_AS } : {}), notifications: notifStore, declareRunning: declareOwnRunning, onPosted: requestTracker.posted },
            byMeta,
          );
          if (data?.waiting) waitForAnswer = () => wait(data.notification.id);
          before = tx?.before;
          after = tx?.after;
          // Using a noggin brings its collaborator back, even if the chat was archived while still working.
          if (!noggin.readOnly) await collaboratorSync.copyTo(noggin);
          if (canJoin && isCollaborator(noggin, by)) {
            void giveChatIcon(noggin, by, byName, () => readFirstPrompt(convId) ?? firstObservedPrompt);
          }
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
        ownDetails.used(activityOf(tool, input, noggin));
        const text = toolResultText(tool, data, input);
        if (noggin && touchesItem(tool.name, input)) {
          nogginHooks.noteItemTouched();
          void autoOpen.itemTouched(noggin.location);
        }
        if (!changing) return text;
        nogginHooks.noteNogginChanged();
        const line = nogginHooks.recordChanges(toolChanges(tool.name, { input, data, before, after }));
        return line ? `${text.trimEnd()}\n\nSummary line: ${line}` : text;
      } catch (error) {
        const text = toolErrorText(tool.name, error);
        return { textResultForLlm: text, resultType: 'failure', error: text };
      }
    }).then((result) => ({ result, waitForAnswer }));
  }
});

// instanceId -> { ready: Promise<{ server }>, extensionId?: string, lastTitle?: string }
const instances = new Map();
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
    for (const [instanceId, entry] of [...instances.entries()]) {
      if (entry.lastTitle === nextTitle) continue;
      entry.lastTitle = nextTitle;
      try {
        await copilot.openPanel({ canvasId: CANVAS.id, instanceId, extensionId: entry.extensionId, input: panelInput(entry.startOnThisChat) });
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
  const open = await copilot.listPanels(CANVAS.id);
  for (const id of new Set([...instances.keys(), ...open.map((panel) => panel.instanceId)])) {
    if (id !== keepInstanceId) await copilot.closePanel(id);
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

// Who the person at this computer is, for changes they make in the canvas.
let identity;
function identityOf() {
  identity ??= createIdentity({
    choices: settingsStore(),
    onError: (error) => logWarning(`noggin identity: ${error.message}`),
  });
  return identity;
}

// What every chat and app on this machine shares (~/.noggin/state.db): cards,
// what each chat has open and is doing, and chats waiting to be archived.
let machineState;
function stateDb() {
  machineState ??= openStateDb({ onError: (error) => logWarning(`noggin: ${error.message}`) });
  return machineState;
}

let hearsCards = false;
function notificationsStore() {
  const { cards } = stateDb();
  if (!hearsCards) {
    hearsCards = true;
    notificationActions.remember(cards.list());
    cards.onDidChange(notificationActions.remember);
  }
  return cards;
}

/** Ids of the cards whose message this process is still sending. */
const sending = new Set();

const notificationReconciler = createNotificationReconciler({
  getStore: notificationsStore,
  lookUpSession,
  isSending: (id) => sending.has(id),
  readRequest: (conversationId, isMatch) => readRequest(conversationId, isMatch),
});

const findChatLink = (collaboratorId) => collaboratorSync.chatOf(collaboratorId)?.openLink ?? null;

const chatArchiver = createChatArchiver({
  id: process.env.SESSION_ID,
  getStore: () => stateDb().archiveRequests,
  vscode,
  onArchived: async ({ chat, collaboratorId, nogginUri }) => {
    const chatId = extractHostChatId(chat);
    if (chatId) peerLastBusyAt.delete(chatId);
    void resolveHostChat(harnessConversationId);
    if (!collaboratorId) return;
    await notificationsStore().dismiss({ collaboratorId });
    const noggin = nogginUri ? await openNogginByLocation(nogginUri, { watch: true }) : null;
    if (!noggin || noggin.readOnly) return;
    await verbs.archiveCollaborator(noggin, { id: collaboratorId, archived: true });
  },
  // Other chats' business, so it doesn't belong in this one.
  log: (message) => console.error(`noggin: ${message}`),
});

/** Archive a chat, or the whole session if it's a main chat. */
async function archiveChat(target, options) {
  // Archiving doesn't stop work, but it can remove the session's worktree.
  const isSession = !/[?&]chat=/.test(target.chat);
  if (isSession && hostChats.some((c) => c.busy && !c.isMain && !c.isArchived
    && c.hostSessionId === extractHostSessionId(target.chat))) {
    return { archived: false, reason: 'Another chat in that session is still working. Try again when it stops.' };
  }
  return chatArchiver.archive(target, options);
}

/** The chat behind a collaborator, which may be this one. */
function requireChatLink(collaboratorId) {
  const own = collaboratorId === activeCollaboratorId() ? currentHostChatOpenLink : null;
  const link = own ?? findChatLink(collaboratorId);
  if (!link) throw new Error("Couldn't find that chat in VS Code.");
  return link;
}

/** Archive the chat behind a collaborator, for its button in the canvas. */
async function archiveCollaboratorChat({ collaboratorId, nogginUri }, options) {
  const chat = requireChatLink(collaboratorId);
  const outcome = await archiveChat({ chat, collaboratorId, nogginUri }, options);
  if (!outcome.archived && !outcome.pending) throw new Error(outcome.reason);
  return outcome;
}

/** Rename the chat behind a collaborator, which then goes by the name VS Code gave the chat. */
async function renameCollaboratorChat({ collaboratorId, name }, options) {
  const title = await vscode.renameChat(requireChatLink(collaboratorId), name, options);
  await hostRefresh; // One already underway may bring back the old name.
  hostChats = hostChats.map((chat) => (collaboratorIdForHostChat(chat) === collaboratorId ? { ...chat, title } : chat));
  if (collaboratorId === activeCollaboratorId()) currentHostChatTitle = title;
  broadcastSession();
  await Promise.all([
    syncCollaborators(new Map([[collaboratorId, title]])),
    notificationsStore().patchIdentity({ matchCollaboratorIds: [collaboratorId], collaboratorName: title }).catch(() => {}),
  ]);
}

/** Show a collaborator's chat in VS Code, which is the only place an archived one can be unarchived. */
async function openCollaboratorChat({ collaboratorId }, options) {
  const link = findChatLink(collaboratorId)
    ?? notificationsStore().list().find((n) => n.collaboratorId === collaboratorId && n.sessionLink)?.sessionLink; // vscode#351856
  if (!link) throw new Error("Couldn't find that chat in VS Code.");
  try {
    await vscode.open(link, options);
  } catch (error) {
    throw error?.code === 'unavailable' ? new Error("noggin can't open chats here. Open it from VS Code's Sessions list.") : error;
  }
}

/** Open a file in this chat's VS Code window. */
const openInEditor = (filePath, options) => vscode.open(pathToFileURL(filePath).href, options);

/** Using a chat again takes back a request to archive it, or the session it's in. */
function cancelOwnArchiving() {
  const own = activeCollaboratorId();
  return chatArchiver.cancel((request) => request.requestedBy === process.env.SESSION_ID
    || (own && request.collaboratorId === own)
    || (hostSessionId && !/[?&]chat=/.test(request.chat) && extractHostSessionId(request.chat) === hostSessionId));
}

// TEMPORARY (vscode#351856): see refused-replies.mjs.
const refusedReplies = createRefusedReplies({ getHostSessionId: () => hostSessionId, findChatLink });

const notificationActions = createNotificationActions({
  getStore: notificationsStore,
  copilot,
  vscode,
  getSelf: () => ({ collaboratorId: activeCollaboratorId(), sessionLink: currentHostChatOpenLink }),
  openNoggin: (uri) => openNogginByLocation(uri, { watch: true }),
  getPerson: (location) => identityOf().current(location),
  archiveChat,
  findChatLink,
  isReplyRefused: refusedReplies.isRefused, // vscode#351856
  sending,
  onRunning: ensureRunningPoll,
});

const notificationsAdapter = refusedReplies.markCards({ // vscode#351856
  list: () => notificationsStore().list(),
  dismiss: (input) => notificationsStore().dismiss(input),
  onDidChange: (listener) => notificationsStore().onDidChange(listener),
  act: notificationActions.act,
});

function existingWorkspaceNogginUri(root) {
  if (!root) return null;
  const candidate = workspaceNogginLocation(root);
  return fs.existsSync(fileURLToPath(candidate)) ? candidate : null;
}

const skillCapabilities = {
  canRunInNestedSession: () => skillRunner.canRunInNestedSession(),
  canStartNewSession: () => skillRunner.canStartNewSession(),
  canRenameChats: () => canRenameChats,
};

const visibleRefresh = createVisibleRefresh({
  refresh: () => {
    void resolveHostChat(harnessConversationId);
    notificationsAdapter.recheck(); // vscode#351856
  },
  intervalMs: 5_000,
});

/** While the panel is opening because of `autoOpen`, so nobody asked for it. */
let isOpeningItself = false;

/** The panel took the keyboard without being asked for, so give it back to the chat. */
async function returnKeyboard(options) {
  try {
    await vscode.focusMessageBox(options);
  } catch (error) {
    console.error(`noggin: couldn't give the keyboard back to the chat: ${error?.message ?? error}`);
    throw error;
  }
}

async function openInstance(instanceId, workspacePath, panel, startOnThisChat) {
  const server = await startCanvasServer({
    workspacePath,
    startOnThisChat,
    returnKeyboard: isOpeningItself ? returnKeyboard : null,
    session: buildSessionSnapshot(),
    hostState: panel,
    onHostStateChanged: (state) => {
      void syncCanvasTitle(state?.focusedUri ?? null);
    },
    onVisibilityChanged: (visible) => visibleRefresh.setVisible(instanceId, visible),
    assetsDir: ASSETS_DIR,
    agentTodos,
    settings: settingsStore(),
    identity: identityOf(),
    staleness,
    runSkill: runCanvasSkill,
    startNewSession: startCanvasItemSession,
    archiveChat: archiveCollaboratorChat,
    openChat: openCollaboratorChat,
    renameChat: renameCollaboratorChat,
    openInEditor,
    skillCapabilities,
    notifications: notificationsAdapter,
    vscodeWait,
    reloadExtensions: copilot.reload,
  });
  return { server };
}

const panelDeclaration = {
  ...CANVAS,
  open: async ({ instanceId, extensionId, input }) => {
    const startOnThisChat = input?.thisChat === true;
    const root = await workspaceRoot();
    lastWorkspacePath = root;
    const panel = await panelState();
    const prevUri = panel.read().focusedUri;

    let targetUri = null;
    if (typeof input?.noggin === 'string' && input.noggin.trim()) {
      targetUri = resolveLocation(input.noggin, root);
      try {
        await openNogginByLocation(targetUri, { watch: true });
      } catch (error) {
        throw copilot.panelError('noggin-open-failed', `Couldn't open the noggin at ${targetUri}: ${error?.message ?? error}`);
      }
      await panel.ensureOpen(targetUri);
    } else {
      targetUri = (await openFirstNoggin(panel, root)).focusedUri;
    }

    const activeUri = panel.read().focusedUri;
    const title = await resolveTitleForUri(activeUri, root);

    let entry = instances.get(instanceId);
    const alreadyOpen = Boolean(entry);
    if (!entry) {
      entry = { ready: openInstance(instanceId, root, panel, startOnThisChat), extensionId, lastTitle: title, startOnThisChat };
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
    return { url: server.url, title };
  },
  onClose: async ({ instanceId }) => {
    const entry = instances.get(instanceId);
    instances.delete(instanceId);
    if (instances.size === 0) {
      disposeTitleWatcher();
    }
    entry?.ready.then(({ server }) => server.close(), () => {});
  },
};

async function activeNogginUri() {
  try {
    const { focusedUri } = (await panelState()).read();
    if (focusedUri) return focusedUri;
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

async function startCanvasItemSession({ nogginUri, itemKey, itemLabel }, options) {
  const targetUri = typeof nogginUri === 'string' && nogginUri.trim()
    ? resolveLocation(nogginUri, await workspaceRoot())
    : await activeNogginUri();
  return skillRunner.startItemSession({ nogginUri: targetUri, itemKey, itemLabel }, options);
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
      startedForSkill: false,
    };
  }
  const chatId = extractHostChatId(result?.openLink ?? result?.sessionId);
  return {
    ...(chatId ? { collaboratorId: `agent:copilot/${chatId}` } : {}),
    collaboratorName: result?.sessionTitle || skillName,
    sessionLink: result?.openLink,
    isNestedSession: result?.mode === 'nested',
    startedForSkill: result?.mode === 'nested',
  };
}

async function runCanvasSkill({ nogginUri, skillName, itemKey, itemLabel, itemTitle, mode, extraInstructions = '' }, options) {
  const given = typeof nogginUri === 'string' ? nogginUri.trim() : '';
  // The canvas sends full URIs. Looking up the workspace root is a round trip
  // to the runtime, so skip it rather than delay the running card.
  const targetUri = given
    ? resolveLocation(given, /^[a-z][a-z0-9+.-]*:\/\//i.test(given) ? null : await workspaceRoot())
    : await activeNogginUri();

  const requestId = `${REQUEST_MARKER_PREFIX}${randomUUID()}`;
  const launch = async ({ setRequest } = {}) => {
    const skills = await skillsForUri(targetUri);
    const skill = findSkill(skillName, skills);
    if (!skill) {
      const available = skills.map((s) => s.name).join(', ') || '(none)';
      throw new Error(`Unknown noggin skill '${skillName}'; available skills: ${available}`);
    }
    return skillRunner.runSkill({
      skill,
      nogginUri: targetUri,
      itemKey,
      itemLabel,
      extraInstructions,
      mode,
      requestId,
      onSend: setRequest,
    }, options);
  };

  const startsChat = mode ? mode === 'nested' : skillRunner.canRunInNestedSession();
  const result = targetUri
    ? await launchWithRunningCard({
      getStore: notificationsStore,
      nogginUri: targetUri,
      itemKey,
      skillName,
      chat: startsChat
        ? { collaboratorName: buildNewSessionTitle({ skillName, itemTitle }), startedForSkill: true }
        : { collaboratorName: currentHostChatTitle ?? undefined },
      request: requestId,
      launch,
      identify: async (launched) => {
        const chat = await skillRunIdentity(launched, skillName);
        // Not awaited, so a slow noggin can't hold up the card.
        if (chat.startedForSkill && chat.collaboratorId) void saveStartedChat(targetUri, chat);
        return chat;
      },
      sending,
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
      const options = skills.map((sk) => `${sk.name} — ${sk.description}`);
      const picked = await copilot.pickOne('Choose a noggin skill to run:', options);
      if (!picked) return picked;
      const idx = options.indexOf(picked);
      return idx >= 0 ? skills[idx].name : picked.split(' — ')[0].trim();
    },
    sendPrompt: ({ displayPrompt, prompt }) => {
      // Defer past handlePendingCommand so the slash command completes before
      // the new user turn starts.
      setTimeout(() => {
        void copilot.send({ prompt, displayPrompt }).catch((error) => {
          logWarning(`noggin: couldn't run skill: ${error?.message ?? error}`);
        });
      }, 0);
    },
    log: copilot.log,
  }),
};

const DEFAULT_CANVAS_INSTANCE_ID = 'noggin-workspace';

/**
 * What to open the panel with. Copilot saves it with the chat, and opens the
 * panel with it again after a restart, so every later open has to repeat it.
 */
function panelInput(startOnThisChat) {
  return startOnThisChat ? { thisChat: true } : {};
}

function broadcastHostState(stack) {
  for (const entry of instances.values()) {
    entry.ready.then(({ server }) => server.setHostState?.(stack), () => {});
  }
}

async function isCanvasOpen() {
  return instances.size > 0 || (await copilot.listPanels(CANVAS.id)).length > 0;
}

const PANEL_LOAD_MS = 3_000;

/**
 * Whether the user still has the panel, if only behind another tab or in a chat
 * they've switched away from. VS Code doesn't tell Copilot when the user closes
 * a panel's tab, so `isCanvasOpen` stays true. The panel's page does go.
 */
async function isPanelLoaded() {
  const [entry] = instances.values();
  if (!entry) return false;
  return entry.ready.then(({ server }) => server.hasPage(PANEL_LOAD_MS), () => false);
}

const autoOpen = createAutoOpen({
  isEnabled: () => settingsStore().get('noggin.openInNewChats') === true,
  hasOpened: async () => (await panelState()).hasOpened(),
  isOpen: isCanvasOpen,
  open: async (nogginUri) => {
    await (await panelState()).ensureOpen(nogginUri);
    isOpeningItself = true;
    try {
      await copilot.openPanel({ canvasId: CANVAS.id, instanceId: DEFAULT_CANVAS_INSTANCE_ID, input: panelInput(true) });
    } finally {
      isOpeningItself = false;
    }
  },
  // Not in the chat: some apps have no panels, and nobody asked for this one.
  onError: (error) => console.error(`noggin: couldn't open the panel by itself: ${error?.message ?? error}`),
});

async function ensureCanvasOpen({ reveal = false, uri = null } = {}) {
  try {
    if (instances.size > 0) {
      const [instanceId, entry] = instances.entries().next().value;
      const { server } = await entry.ready;
      const visible = server.isClientVisible?.() === true;
      if (reveal && !visible) {
        await copilot.closePanel(instanceId);
        await copilot.openPanel({ canvasId: CANVAS.id, instanceId, extensionId: entry.extensionId, input: panelInput(entry.startOnThisChat) });
      } else {
        await syncCanvasTitle(uri);
      }
      return { opened: true };
    }
    const [existing] = await copilot.listPanels(CANVAS.id);
    if (existing && reveal) await copilot.closePanel(existing.instanceId);
    await copilot.openPanel({
      canvasId: CANVAS.id,
      instanceId: existing?.instanceId ?? DEFAULT_CANVAS_INSTANCE_ID,
      extensionId: existing?.extensionId,
      input: panelInput(existing?.input?.thisChat === true),
    });
    return { opened: true };
  } catch (error) {
    const message = error?.message ?? String(error);
    logWarning(`noggin: couldn't auto-open canvas: ${message}`);
    return { opened: false, error: message };
  }
}

const canvasTools = createCanvasTools({
  getHostState: panelState,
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

const askUserTool = createAskUserTool({
  isEnabled: () => settingsStore().get('agent.replaceAskUser') === true,
  isAutopilot: copilot.isAutopilot,
  // Asking opens the panel, so a chat that has never had it open gets its first noggin now.
  getOpenNoggin: async () => (await openFirstNoggin(await panelState(), await workspaceRoot())).focusedUri,
  getWorkingItem: () => {
    const collaboratorId = activeCollaboratorId();
    if (!collaboratorId) return null;
    const cards = notificationsStore().list({ collaboratorId }).filter((n) => n.kind === 'running' && n.run?.phase !== 'starting');
    return cards.sort((a, b) => a.seq - b.seq).at(-1) ?? null;
  },
  isNestedChat: () => Boolean(isAgentHost && hostChatId && !isMainHostChat),
  isCanvasOpen: isPanelLoaded,
  openCanvas: async (uri) => (await ensureCanvasOpen({ reveal: true, uri })).opened,
  notify: tools.find((t) => t.name === 'noggin_notify').handler,
  openForm: copilot.openForm,
});

const join = (extraTools) => copilot.join({
  panel: panelDeclaration,
  tools: [...tools, ...canvasTools, ...extraTools],
  hooks: nogginHooks.hooks,
  commands: [skillCommand],
});
// Before joining, so it can't release a question this process has asked.
void releaseQuestions(notificationsStore(), WAIT_AS).catch((error) => logWarning(`noggin: couldn't release earlier questions: ${error?.message ?? error}`));
// Extensions can't change their tools after joining, so turning the setting on
// takes effect the next time this starts. Turning it off works right away.
await (settingsStore().get('agent.replaceAskUser') === true
  ? joinWithAskUser(join, askUserTool, (message) => console.error(message))
  : join([]));
harnessConversationId = await copilot.conversationId();
void resolveHostChat(harnessConversationId);
void skillRunner.probeNewSessionCapability().then(() => broadcastCapabilities());
copilot.on('session.tools_updated', () => { void checkCanRenameChats(); });
copilot.on('session.todos_changed', () => {
  void agentTodos.refresh();
  nogginHooks.noteTodosChanged();
});
copilot.on((event) => { void requestTracker.handle(event); });
copilot.on('pending_messages.modified', questionWaiter.messagesChanged);
copilot.on('user.message', () => {
  void cancelOwnArchiving().catch((error) => console.error(`noggin: couldn't take back an archive request: ${error?.message ?? error}`));
});
chatArchiver.start();
void requestTracker.resume(readRequest(harnessConversationId));
copilot.on('session.compaction_complete', () => nogginHooks.noteCompaction());
copilot.on('session.title_changed', (ev) => {
  loggedTitle = cleanTitle(ev?.data?.title) ?? loggedTitle;
  const op = (isAgentHost || hostSessionId)
    ? resolveHostChat(harnessConversationId)
    : updateChatTitle(ev?.data?.title);
  void op.catch((error) => {
    logWarning(`noggin: couldn't handle session.title_changed: ${error?.message ?? error}`);
  });
});
copilot.on('session.context_changed', (ev) => {
  const nextRoot = typeof ev?.data?.cwd === 'string' && ev.data.cwd.trim() ? ev.data.cwd.trim() : null;
  const nextBranch = typeof ev?.data?.branch === 'string' && ev.data.branch.trim() ? ev.data.branch.trim() : null;
  ownFolder.chatIsIn(nextRoot, nextBranch);
  if (nextRoot === lastWorkspacePath) {
    if (nextBranch) {
      broadcastSession();
      ownDetails.mayHaveChanged();
    }
    return;
  }
  lastWorkspacePath = nextRoot;
  broadcastSession();
  void (async () => {
    const ensureUri = existingWorkspaceNogginUri(nextRoot);
    if (ensureUri) {
      await (await panelState()).ensureOpen(ensureUri);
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
  await copilot.switchOffMcpServer(MCP_SERVER_NAME);
} catch (error) {
  logWarning(`noggin: couldn't switch off the ${MCP_SERVER_NAME} MCP server: ${error?.message ?? error}`);
}

// Re-attach the chat's single noggin canvas if one was already open before an
// in-session extension reload so the host receives a fresh URL and live title
// without requiring manual reopening. Close any stray duplicates.
const [openPanel, ...extraPanels] = await copilot.listPanels(CANVAS.id);
for (const { instanceId } of extraPanels) void copilot.closePanel(instanceId);
if (openPanel && !instances.has(openPanel.instanceId)) {
  void copilot.openPanel(openPanel).catch((error) => {
    logWarning(`noggin: couldn't reopen canvas ${openPanel.instanceId}: ${error?.message ?? error}`);
  });
}
