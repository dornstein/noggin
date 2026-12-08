export function cleanTitle(value) {
  if (typeof value !== 'string') return undefined;
  return value.replace(/[\r\n]+/g, ' ').trim() || undefined;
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

/** Read the owning host session's stable ID and live title (including manual renames). */
export async function readHostSession(session) {
  const result = await session.rpc.tools.execute({ name: 'get_current_session', arguments: {} });
  if (typeof result !== 'string' && result.resultType !== 'success') {
    throw new Error(result.error || result.textResultForLlm || 'Chat metadata lookup failed');
  }
  const metadata = JSON.parse(typeof result === 'string' ? result : result.textResultForLlm);
  if (!metadata || typeof metadata !== 'object' || typeof metadata.title !== 'string') {
    throw new Error('Chat metadata lookup returned no title');
  }
  return {
    id: extractHostSessionId(metadata.session ?? metadata.openLink),
    title: cleanTitle(metadata.title),
  };
}

/** Read the host's current owning-session title, including manual renames outside the runtime. */
export async function readHostChatTitle(session) {
  return (await readHostSession(session)).title;
}
