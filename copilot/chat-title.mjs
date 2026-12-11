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

/**
 * Extract the owning session's stable identifier from host metadata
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

function parseSessionMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object') return null;
  const rawSessionRef = cleanString(metadata.session) ?? cleanString(metadata.openLink) ?? '';
  const isAgentHost = /^(?:ahp-session:|agent-host-session:)/i.test(rawSessionRef);
  const id = extractHostSessionId(metadata.session ?? metadata.openLink);
  const title = cleanTitle(metadata.title);
  const status = cleanString(metadata.status);
  const workingDirectory = extractFsPath(metadata.workingDirectory);
  const project = cleanString(metadata.project);
  const projectPath = extractFsPath(metadata.projectUri);
  const branch = cleanString(metadata.git?.branch);
  const modifiedAt = cleanString(metadata.modifiedAt);
  const isWorktree = Boolean(
    workingDirectory && projectPath && normalizePathKey(workingDirectory) !== normalizePathKey(projectPath),
  );
  return {
    ...(id ? { id } : {}),
    ...(isAgentHost ? { isAgentHost: true } : {}),
    ...(title ? { title } : {}),
    ...(status ? { status } : {}),
    ...(workingDirectory ? { workingDirectory } : {}),
    ...(project ? { project } : {}),
    ...(projectPath ? { projectPath } : {}),
    ...(isWorktree ? { isWorktree: true } : {}),
    ...(branch ? { branch } : {}),
    ...(modifiedAt ? { modifiedAt } : {}),
  };
}

/** Read the owning host session's stable ID, live title, and workspace/git orientation metadata. */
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

function parseSessionsResult(result) {
  if (typeof result !== 'string' && result.resultType !== 'success') return [];
  const text = typeof result === 'string' ? result : result.textResultForLlm;
  if (typeof text !== 'string' || !text.trim().startsWith('{') && !text.trim().startsWith('[')) return [];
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
 * Read live status, timestamps, and workspace/git metadata for host sessions.
 * Queries active (non-archived) sessions across all workspaces plus archived
 * sessions scoped to `opts.workspace` so responses stay small and never trigger
 * oversized-output offloading.
 */
export async function readHostSessions(session, opts = {}) {
  const workspace = cleanString(opts.workspace);
  const calls = [
    session.rpc.tools.execute({ name: 'list_sessions', arguments: {} })
      .then(parseSessionsResult)
      .catch(() => []),
  ];
  if (workspace) {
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
  const byId = new Map();
  for (const batch of batches) {
    for (const info of batch) {
      if (!byId.has(info.id)) byId.set(info.id, info);
    }
  }
  return [...byId.values()];
}

/** Read the host's current owning-session title, including manual renames outside the runtime. */
export async function readHostChatTitle(session) {
  return (await readHostSession(session)).title;
}
