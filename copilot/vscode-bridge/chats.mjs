// Reads what VS Code says about its sessions, the chats in them, and a chat's
// artifacts and references.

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

/** Read `get_current_session`'s answer: the session, its live title, its chats, and where it works. */
export function parseSession(text) {
  const metadata = JSON.parse(text);
  if (!metadata || typeof metadata !== 'object' || typeof metadata.title !== 'string') {
    throw new Error('Chat metadata lookup returned no title');
  }
  return parseSessionMetadata(metadata);
}

/** VS Code saves a long answer to a file, and says where. */
function readOffloadedToolText(text) {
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

/** Read `list_sessions`'s answer. */
export function parseSessions(rawText) {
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

const NO_ATTACHMENTS = 'No artifacts or references recorded for this chat.';
const ATTACHMENT = /^\S+ \((\w+), (artifact|reference)\) (.*)$/;
const ATTACHMENT_TARGET = /^(?:[a-z][a-z\d+.-]+:\/\/.+|[a-z][a-z\d+.-]+:\S+|[a-z]:[\\/].+|(?:~|\.{1,2})?[\\/].+|[\da-f]{7,64})$/i;
const ATTACHMENT_KINDS = { pullRequest: 'pull_request', issue: 'issue', commit: 'commit', website: 'page', file: 'file' };

/**
 * Read `list_artifacts_and_references`'s answer, newest first. It's text meant
 * for an agent: one entry per line, oldest first, as
 * `<id> (<type>, artifact|reference) <label> — <target>`.
 *
 * @returns {{ kind: string, target: string, label?: string, role: 'output' | 'reference' }[]}
 *   Without the entries that have no target. Throws if it isn't such a list.
 */
export function parseAttachments(rawText) {
  let text = rawText.trim();
  if (text === NO_ATTACHMENTS) return [];
  if (!ATTACHMENT.test(text.split(/\r?\n/, 1)[0])) text = readOffloadedToolText(rawText)?.trim() ?? '';

  const entries = [];
  for (const line of text.split(/\r?\n/)) {
    const [, type, role, rest] = line.match(ATTACHMENT) ?? [];
    if (type) entries.push({ type, role, rest });
    // A label can have line breaks in it.
    else if (entries.length > 0) entries.at(-1).rest += ` ${line}`;
    else throw new Error("VS Code's list of artifacts and references isn't in the form noggin knows");
  }

  return entries.reverse().flatMap(({ type, role, rest }) => {
    // Labels often have a dash of their own, so only the last one can start the target.
    const dash = rest.lastIndexOf(' — ');
    const target = dash < 0 ? '' : rest.slice(dash + 3).trim();
    if (!ATTACHMENT_TARGET.test(target)) return [];
    const label = cleanTitle(rest.slice(0, dash));
    return [{
      kind: Object.hasOwn(ATTACHMENT_KINDS, type) ? ATTACHMENT_KINDS[type] : 'other',
      target,
      ...(label ? { label } : {}),
      role: role === 'artifact' ? 'output' : 'reference',
    }];
  });
}

/** Make sessions listed more than once into one, with every chat either listing had. */
export function mergeSessions(sessions) {
  const byId = new Map();
  for (const session of sessions) {
    const existing = byId.get(session.id);
    if (!existing) {
      byId.set(session.id, session);
    } else if (session.chats?.length > 0) {
      const chats = existing.chats ?? [];
      const seen = new Set(chats.map((c) => c.hostChatId));
      byId.set(session.id, { ...existing, chats: [...chats, ...session.chats.filter((c) => !seen.has(c.hostChatId))] });
    }
  }
  return [...byId.values()];
}
