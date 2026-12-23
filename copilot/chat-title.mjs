import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function cleanTitle(value) {
  if (typeof value !== 'string') return undefined;
  return value.replace(/[\r\n]+/g, ' ').trim() || undefined;
}

function cleanString(value) {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function extractFsPath(value) {
  const raw = cleanString(value);
  if (!raw) return undefined;
  if (/^file:\/\//i.test(raw)) {
    try { return fileURLToPath(raw); } catch { return undefined; }
  }
  return raw;
}

function normalizePathKey(p) {
  return p.trim().replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase().replace(/^\/([a-z]:\/)/, '$1');
}

function parseStatusTokens(status) {
  if (typeof status !== 'string') return [];
  return status.split(',').map((s) => s.trim()).filter(Boolean);
}

export function isStatusBusy(status) {
  return parseStatusTokens(status).includes('inProgress');
}

/** The chat is waiting for the user to answer something in it, partway through its work. */
export function isStatusInputNeeded(status) {
  return parseStatusTokens(status).includes('inputNeeded');
}

export function isStatusArchived(status) {
  return parseStatusTokens(status).includes('archived');
}

export function normalizeHarness(value) {
  const raw = cleanString(value)?.toLowerCase();
  if (!raw) return undefined;
  if (raw === 'copilotcli' || raw === 'copilot-cli') return 'copilot';
  return raw;
}

/**
 * Extract the owning Host Session's stable identifier from host metadata
 * (e.g. `ahp-session:/2bc1d30e-...` or `agent-host-session://.../2bc1d30e-...?chat=...`).
 */
export function extractHostSessionId(value) {
  if (typeof value !== 'string') return undefined;
  const withoutQuery = value.split('?')[0].trim().replace(/\/+$/, '');
  if (!withoutQuery) return undefined;
  const slash = withoutQuery.lastIndexOf('/');
  const id = (slash >= 0 ? withoutQuery.slice(slash + 1) : withoutQuery).trim();
  return id || undefined;
}

/**
 * Extract a Host Chat's stable identifier from an `openLink` or session URI:
 * - Nested Host Chat (`...?chat=<hostChatId>`): returns `<hostChatId>`.
 * - Main Host Chat (no `?chat=` param): returns the owning `hostSessionId`.
 */
export function extractHostChatId(value, fallbackHostSessionId) {
  if (typeof value === 'string') {
    const qIdx = value.indexOf('?');
    if (qIdx >= 0) {
      const query = value.slice(qIdx + 1).split('#')[0];
      try {
        const chatParam = new URLSearchParams(query).get('chat')?.trim();
        if (chatParam) return chatParam;
      } catch { /* fall back to path segment */ }
    }
    const sessionId = extractHostSessionId(value);
    if (sessionId) return sessionId;
  }
  return cleanString(fallbackHostSessionId);
}

/** Canonical Collaborator ID for a Host Chat (`agent:<harness>/<hostChatId>`). */
export function collaboratorIdForHostChat(hostChat) {
  const id = cleanString(hostChat?.hostChatId);
  if (!id) return null;
  const harness = normalizeHarness(hostChat?.harness) ?? 'copilot';
  return `agent:${harness}/${id}`;
}

function parseHostChatEntry(rawChat, owner) {
  if (!rawChat || typeof rawChat !== 'object') return null;
  const openLink = cleanString(rawChat.openLink) ?? owner.openLink;
  const hostChatId = extractHostChatId(openLink, owner.hostSessionId);
  if (!hostChatId) return null;
  const isMain = rawChat.main === true || (!openLink?.includes('?chat=') && hostChatId === owner.hostSessionId);
  const title = cleanTitle(rawChat.title) ?? (isMain ? owner.title : undefined);
  const status = cleanString(rawChat.status);
  const harness = normalizeHarness(rawChat.harness) ?? owner.harness ?? 'copilot';
  return {
    hostChatId,
    hostSessionId: owner.hostSessionId,
    ...(openLink ? { openLink } : {}),
    isMain,
    ...(rawChat.current === true ? { isCurrent: true } : {}),
    ...(owner.isAgentHost ? { isAgentHost: true } : {}),
    ...(title ? { title } : {}),
    ...(status ? { status } : {}),
    busy: isStatusBusy(status),
    isArchived: isStatusArchived(status) || isStatusArchived(owner.status),
    harness,
    ...(owner.workingDirectory ? { workingDirectory: owner.workingDirectory } : {}),
    ...(owner.project ? { project: owner.project } : {}),
    ...(owner.projectPath ? { projectPath: owner.projectPath } : {}),
    ...(owner.isWorktree ? { isWorktree: true } : {}),
    ...(owner.branch ? { branch: owner.branch } : {}),
  };
}

function parseSessionMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') return null;
  const rawSessionRef = cleanString(metadata.session) ?? cleanString(metadata.openLink) ?? '';
  const isAgentHost = /^(?:ahp-session:|agent-host-session:)/i.test(rawSessionRef);
  const id = extractHostSessionId(metadata.session ?? metadata.openLink);
  const openLink = cleanString(metadata.openLink);
  const title = cleanTitle(metadata.title);
  const status = cleanString(metadata.status);
  const workingDirectory = extractFsPath(metadata.workingDirectory);
  const project = cleanString(metadata.project);
  const projectPath = extractFsPath(metadata.projectUri);
  const branch = cleanString(metadata.git?.branch);
  const modifiedAt = cleanString(metadata.modifiedAt);
  const harness = normalizeHarness(metadata.harness);
  const currentChat = cleanString(metadata.currentChat);
  const isWorktree = Boolean(
    workingDirectory && projectPath && normalizePathKey(workingDirectory) !== normalizePathKey(projectPath),
  );
  const base = {
    ...(id ? { id, hostSessionId: id } : {}),
    ...(isAgentHost ? { isAgentHost: true } : {}),
    ...(openLink ? { openLink } : {}),
    ...(title ? { title } : {}),
    ...(status ? { status } : {}),
    ...(harness ? { harness } : {}),
    ...(workingDirectory ? { workingDirectory } : {}),
    ...(project ? { project } : {}),
    ...(projectPath ? { projectPath } : {}),
    ...(isWorktree ? { isWorktree: true } : {}),
    ...(branch ? { branch } : {}),
    ...(modifiedAt ? { modifiedAt } : {}),
    ...(currentChat ? { currentChat } : {}),
  };
  if (Array.isArray(metadata.chats) && metadata.chats.length > 0 && id) {
    const chats = [];
    for (const rawChat of metadata.chats) {
      const parsed = parseHostChatEntry(rawChat, base);
      if (parsed) chats.push(parsed);
    }
    if (chats.length > 0) base.chats = chats;
  }
  return base;
}

/**
 * Expand a parsed Host Session into its constituent Host Chats.
 * - Multi-chat Host Sessions return each chat in `chats[]` with its own `busy`
 *   and `isArchived` flags (without inheriting the rolled-up session `modifiedAt`).
 * - Single-chat Host Sessions synthesize one main Host Chat carrying `modifiedAt`.
 */
export function expandHostChats(hostSession) {
  if (!hostSession || typeof hostSession !== 'object') return [];
  const hostSessionId = hostSession.hostSessionId ?? hostSession.id;
  if (!hostSessionId) return [];
  if (Array.isArray(hostSession.chats) && hostSession.chats.length > 0) {
    return hostSession.chats;
  }
  return [{
    hostChatId: hostSessionId,
    hostSessionId,
    ...(hostSession.openLink ? { openLink: hostSession.openLink } : {}),
    isMain: true,
    ...(hostSession.isAgentHost ? { isAgentHost: true } : {}),
    ...(hostSession.title ? { title: hostSession.title } : {}),
    ...(hostSession.status ? { status: hostSession.status } : {}),
    busy: isStatusBusy(hostSession.status),
    isArchived: isStatusArchived(hostSession.status),
    harness: hostSession.harness ?? 'copilot',
    ...(hostSession.workingDirectory ? { workingDirectory: hostSession.workingDirectory } : {}),
    ...(hostSession.project ? { project: hostSession.project } : {}),
    ...(hostSession.projectPath ? { projectPath: hostSession.projectPath } : {}),
    ...(hostSession.isWorktree ? { isWorktree: true } : {}),
    ...(hostSession.branch ? { branch: hostSession.branch } : {}),
    ...(hostSession.modifiedAt ? { modifiedAt: hostSession.modifiedAt } : {}),
  }];
}

function parseToolJson(result) {
  if (typeof result !== 'string' && result?.resultType && result.resultType !== 'success') {
    throw new Error(result.error || result.textResultForLlm || 'Host tool call failed');
  }
  const text = typeof result === 'string' ? result : result?.textResultForLlm;
  if (typeof text !== 'string') throw new Error('Host tool returned non-text response');
  return JSON.parse(text);
}

/** Read the owning Host Session's stable ID, live title, nested Host Chats, and workspace/git metadata. */
export async function readHostSession(session) {
  const result = await session.rpc.tools.execute({ name: 'get_current_session', arguments: {} });
  if (typeof result !== 'string' && result.resultType !== 'success') {
    throw new Error(result.error || result.textResultForLlm || 'Chat metadata lookup failed');
  }
  const metadata = JSON.parse(typeof result === 'string' ? result : result.textResultForLlm);
  if (!metadata || typeof metadata !== 'object' || typeof metadata.title !== 'string') {
    throw new Error('Chat metadata lookup returned no title');
  }
  return parseSessionMetadata(metadata);
}

function readOffloadedToolText(text) {
  if (typeof text !== 'string') return undefined;
  const match = text.match(/Saved to:\s*(.+?)(?:\r?\n|$)/i);
  const rawPath = match?.[1]?.trim();
  if (!rawPath) return undefined;
  try {
    const resolved = path.resolve(rawPath);
    const tmpRoot = path.resolve(os.tmpdir());
    const rel = path.relative(tmpRoot, resolved);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return undefined;
    if (!fs.existsSync(resolved)) return undefined;
    return fs.readFileSync(resolved, 'utf8');
  } catch {
    return undefined;
  }
}

function parseSessionsResult(result) {
  if (typeof result !== 'string' && result.resultType !== 'success') return [];
  const rawText = typeof result === 'string' ? result : result.textResultForLlm;
  if (typeof rawText !== 'string') return [];
  let text = rawText.trim();
  if (!text.startsWith('{') && !text.startsWith('[')) {
    const offloaded = readOffloadedToolText(rawText);
    if (!offloaded) return [];
    text = offloaded.trim();
    if (!text.startsWith('{') && !text.startsWith('[')) return [];
  }
  const parsed = JSON.parse(text);
  const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.sessions) ? parsed.sessions : [];
  const out = [];
  for (const item of rawList) {
    const info = parseSessionMetadata(item);
    if (info?.id) out.push(info);
  }
  return out;
}

/**
 * Read live Host Sessions via `list_sessions`.
 * Queries active (non-archived) sessions across all workspaces plus (unless
 * `opts.includeArchived === false`) archived sessions scoped to `opts.workspace`.
 */
export async function readHostSessions(session, opts = {}) {
  const workspace = cleanString(opts.workspace);
  const includeArchived = opts.includeArchived !== false;
  const calls = [
    session.rpc.tools.execute({ name: 'list_sessions', arguments: {} })
      .then(parseSessionsResult)
      .catch(() => []),
  ];
  if (workspace && includeArchived) {
    calls.push(
      session.rpc.tools.execute({
        name: 'list_sessions',
        arguments: { workspace, includeArchived: true },
      })
        .then(parseSessionsResult)
        .catch(() => []),
    );
  }
  const batches = await Promise.all(calls);
  // Put the workspace `includeArchived: true` batch first (when present) and
  // merge `chats[]` across batches by `hostChatId` so archived nested chats
  // inside an active Host Session are never dropped by the active-only batch.
  const ordered = batches.length > 1 ? [...batches.slice(1), batches[0]] : batches;
  const byId = new Map();
  for (const batch of ordered) {
    for (const info of batch) {
      const existing = byId.get(info.id);
      if (!existing) {
        byId.set(info.id, info);
      } else if (Array.isArray(info.chats) && info.chats.length > 0) {
        const mergedChats = Array.isArray(existing.chats) ? [...existing.chats] : [];
        const seenChatIds = new Set(mergedChats.map((c) => c.hostChatId));
        for (const c of info.chats) {
          if (!seenChatIds.has(c.hostChatId)) {
            seenChatIds.add(c.hostChatId);
            mergedChats.push(c);
          }
        }
        byId.set(info.id, { ...existing, chats: mergedChats });
      }
    }
  }
  return [...byId.values()];
}

/**
 * Probe a single Host Session (active or archived) by its `hostSessionId`
 * via `list_sessions({ session })`.
 * Returns `null` if the RPC call itself failed or returned a non-success
 * result (so callers can distinguish transient errors from a genuinely deleted
 * session, which returns `[]`).
 */
export async function probeHostSessionById(session, hostSessionId) {
  const id = cleanString(hostSessionId);
  if (!id || typeof session?.rpc?.tools?.execute !== 'function') return null;
  try {
    const res = await session.rpc.tools.execute({
      name: 'list_sessions',
      arguments: { session: `ahp-session:/${id}` },
    });
    if (typeof res !== 'string' && res?.resultType && res.resultType !== 'success') {
      return null;
    }
    const sessions = parseSessionsResult(res);
    const out = [];
    for (const hs of sessions) {
      for (const chat of expandHostChats(hs)) out.push(chat);
    }
    return out;
  } catch {
    return null;
  }
}

/**
 * Look up a single Host Session (active or archived) by its `hostSessionId`
 * via `list_sessions({ session })` and return all expanded Host Chats.
 * Direct lookups return ~1-2 KB and never trigger oversized-output offloading.
 */
export async function readHostSessionById(session, hostSessionId) {
  return (await probeHostSessionById(session, hostSessionId)) ?? [];
}

/**
 * Read live per-Host-Chat metadata across all Host Sessions returned by
 * `list_sessions`, flattening each multi-chat Host Session's `chats[]` into
 * individual Host Chat records keyed by `hostChatId`.
 */
export async function readHostChats(session, opts = {}) {
  const hostSessions = await readHostSessions(session, opts);
  const byChatId = new Map();
  for (const hs of hostSessions) {
    for (const chat of expandHostChats(hs)) {
      if (!byChatId.has(chat.hostChatId)) {
        byChatId.set(chat.hostChatId, chat);
      }
    }
  }
  return [...byChatId.values()];
}

function normalizeExcerptText(text) {
  if (typeof text !== 'string') return '';
  return text.replace(/\r\n/g, '\n').trim();
}

/**
 * Match a local Harness Conversation message against a truncated excerpt from
 * VS Code's `get_session_context` (`oyt` trims and clips with a trailing `…`).
 */
export function matchesTranscriptExcerpt(localText, excerpt, maxLen = 160) {
  const local = normalizeExcerptText(localText);
  const remote = normalizeExcerptText(excerpt);
  if (!local || !remote) return false;
  if (local === remote) return true;
  if (remote.endsWith('\u2026')) {
    const prefix = remote.slice(0, -1);
    if (prefix.length > 0 && local.startsWith(prefix)) return true;
  }
  if (local.length > maxLen) {
    const clipped = `${local.slice(0, Math.max(0, maxLen - 1))}\u2026`;
    if (clipped === remote) return true;
  }
  return false;
}

async function fetchHostChatContext(session, openLink, transcriptLimit) {
  if (!openLink || typeof session?.rpc?.tools?.execute !== 'function') return null;
  try {
    const raw = await session.rpc.tools.execute({
      name: 'get_session_context',
      arguments: { session: openLink, detail: 'summary', transcriptLimit },
    });
    const parsed = parseToolJson(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function scoreTranscriptMatch(turns, localUserPrompts, localLastAssistant) {
  if (!Array.isArray(turns) || turns.length === 0 || localUserPrompts.length === 0) return -1;
  const lastRemote = turns[turns.length - 1];
  const lastLocal = localUserPrompts[localUserPrompts.length - 1];
  const prevLocal = localUserPrompts.length >= 2 ? localUserPrompts[localUserPrompts.length - 2] : undefined;

  let offset = -1;
  if (matchesTranscriptExcerpt(lastLocal, lastRemote?.user)) offset = 0;
  else if (prevLocal && matchesTranscriptExcerpt(prevLocal, lastRemote?.user)) offset = 1;
  if (offset < 0) return -1;

  // Count how many consecutive trailing turns align between remote and local prompts.
  let matchedTurns = 0;
  for (let i = 0; i < turns.length; i++) {
    const rTurn = turns[turns.length - 1 - i];
    const lIdx = localUserPrompts.length - 1 - offset - i;
    if (lIdx < 0) break;
    if (matchesTranscriptExcerpt(localUserPrompts[lIdx], rTurn?.user)) {
      matchedTurns += 1;
    } else {
      break;
    }
  }

  let score = matchedTurns * 100;
  if (offset === 0) score += 20;
  if (localLastAssistant && matchesTranscriptExcerpt(localLastAssistant, lastRemote?.assistant, 140)) {
    score += 30;
  }
  if (typeof lastRemote?.turn === 'number') {
    const diff = Math.abs(lastRemote.turn - (localUserPrompts.length - offset));
    score += Math.max(0, 10 - diff);
  }
  return score;
}

const DISTINCTIVE_PROMPT_CHARS = 40;

/**
 * Resolve which exact Host Chat inside `get_current_session` corresponds to
 * this Harness Conversation:
 * 1. Single-chat Host Session -> main chat immediately (0 extra calls).
 * 2. Native Host flag (`chat.isCurrent` or `hostSession.currentChat`) -> immediate.
 * 3. Previously resolved `cachedHostChatId` still present in `chats[]` -> immediate.
 * 4. One-time read-only `get_session_context` transcript correlation against this
 *    Harness Conversation's user prompts, prioritizing non-archived & busy chats.
 */
export async function resolveCurrentHostChat(session, opts = {}) {
  const hostSession = opts.hostSession ?? await readHostSession(session);
  const chats = expandHostChats(hostSession);
  if (chats.length === 0) {
    return { hostSession, hostChat: null, resolved: false, method: 'none' };
  }
  if (chats.length === 1) {
    return { hostSession, hostChat: chats[0], resolved: true, method: 'single' };
  }

  // Priority 1: native host marker if VS Code exposes one.
  const nativeFlag = chats.find((c) => c.isCurrent);
  if (nativeFlag) {
    return { hostSession, hostChat: nativeFlag, resolved: true, method: 'native' };
  }
  if (hostSession.currentChat) {
    const targetId = extractHostChatId(hostSession.currentChat, hostSession.hostSessionId);
    const nativeMatch = chats.find((c) => c.hostChatId === targetId || c.openLink === hostSession.currentChat);
    if (nativeMatch) {
      return { hostSession, hostChat: nativeMatch, resolved: true, method: 'native' };
    }
  }

  // Priority 2: previously resolved hostChatId still present in this Host Session.
  if (opts.cachedHostChatId) {
    const cached = chats.find((c) => c.hostChatId === opts.cachedHostChatId);
    if (cached) {
      return { hostSession, hostChat: cached, resolved: true, method: 'cached' };
    }
  }

  // Priority 3: deterministic one-time transcript correlation via get_session_context.
  const localPrompts = Array.isArray(opts.localUserPrompts)
    ? opts.localUserPrompts.map((p) => (typeof p === 'string' ? p : '')).filter((p) => p.trim().length > 0)
    : [];
  const localLastAssistant = typeof opts.localLastAssistant === 'string' ? opts.localLastAssistant : undefined;

  const activeBusy = chats.filter((c) => !c.isArchived && c.busy && c.openLink);
  const activeIdle = chats.filter((c) => !c.isArchived && !c.busy && c.openLink);
  const archived = chats.filter((c) => c.isArchived && c.openLink);

  // Turn-0 case: before any prompt is submitted, match only if a unique non-archived chat is empty.
  if (localPrompts.length === 0) {
    const nonArchived = [...activeBusy, ...activeIdle];
    const emptyMatches = [];
    for (const chat of nonArchived) {
      const ctx = await fetchHostChatContext(session, chat.openLink, 1);
      if (ctx && Array.isArray(ctx.transcript) && ctx.transcript.length === 0) {
        emptyMatches.push(chat);
      }
    }
    if (emptyMatches.length === 1) {
      return { hostSession, hostChat: emptyMatches[0], resolved: true, method: 'empty-transcript' };
    }
    return { hostSession, hostChat: null, resolved: false, method: 'unresolved' };
  }

  const lastPrompt = localPrompts[localPrompts.length - 1];
  const prevPrompt = localPrompts.length >= 2 ? localPrompts[localPrompts.length - 2] : undefined;
  const isDistinctive = normalizeExcerptText(lastPrompt).length >= DISTINCTIVE_PROMPT_CHARS;

  const probeGroup = async (group) => {
    const hits = [];
    for (const chat of group) {
      const ctx = await fetchHostChatContext(session, chat.openLink, 1);
      const turns = ctx?.transcript;
      if (!Array.isArray(turns) || turns.length === 0) continue;
      const lastTurn = turns[turns.length - 1];
      const exactLast = matchesTranscriptExcerpt(lastPrompt, lastTurn?.user);
      const exactPrev = !exactLast && prevPrompt ? matchesTranscriptExcerpt(prevPrompt, lastTurn?.user) : false;
      if (exactLast || exactPrev) {
        hits.push({ chat, exactLast, lastTurn });
      }
    }
    return hits;
  };

  const resolveTie = async (hits) => {
    if (hits.length === 0) return null;
    if (hits.length === 1) return { chat: hits[0].chat, method: 'transcript' };
    const scored = [];
    for (const hit of hits) {
      const ctx = await fetchHostChatContext(session, hit.chat.openLink, 5);
      const score = scoreTranscriptMatch(ctx?.transcript, localPrompts, localLastAssistant);
      scored.push({ chat: hit.chat, score });
    }
    scored.sort((a, b) => b.score - a.score);
    if (scored[0].score > 0 && (scored.length === 1 || scored[0].score > scored[1].score)) {
      return { chat: scored[0].chat, method: 'transcript-tiebreak' };
    }
    return null;
  };

  // Check active busy chats first; for distinctive prompts a single exact hit is decisive.
  const busyHits = await probeGroup(activeBusy);
  if (isDistinctive && busyHits.length === 1 && busyHits[0].exactLast) {
    return { hostSession, hostChat: busyHits[0].chat, resolved: true, method: 'transcript' };
  }
  if (busyHits.length > 1) {
    const resolved = await resolveTie(busyHits);
    if (resolved) return { hostSession, hostChat: resolved.chat, resolved: true, method: resolved.method };
  }

  // Probe active idle chats (combine with any non-decisive busy hits).
  const idleHits = await probeGroup(activeIdle);
  const nonArchivedHits = [...busyHits, ...idleHits];
  if (nonArchivedHits.length > 0) {
    const resolved = await resolveTie(nonArchivedHits);
    if (resolved) return { hostSession, hostChat: resolved.chat, resolved: true, method: resolved.method };
  }

  // Last resort: check archived chats (e.g. an archived nested chat being inspected).
  const archivedHits = await probeGroup(archived);
  if (archivedHits.length > 0) {
    const resolved = await resolveTie(archivedHits);
    if (resolved) return { hostSession, hostChat: resolved.chat, resolved: true, method: resolved.method };
  }

  return { hostSession, hostChat: null, resolved: false, method: 'unresolved' };
}

/** Read the host's current Host Session title, including manual renames outside the runtime. */
export async function readHostChatTitle(session) {
  return (await readHostSession(session)).title;
}
