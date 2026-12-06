export function cleanTitle(value) {
  if (typeof value !== 'string') return undefined;
  return value.replace(/[\r\n]+/g, ' ').trim() || undefined;
}

/** Read the host's current title, including manual renames outside the runtime. */
export async function readHostChatTitle(session) {
  const result = await session.rpc.tools.execute({ name: 'get_current_session', arguments: {} });
  if (typeof result !== 'string' && result.resultType !== 'success') {
    throw new Error(result.error || result.textResultForLlm || 'Chat metadata lookup failed');
  }
  const metadata = JSON.parse(typeof result === 'string' ? result : result.textResultForLlm);
  if (!metadata || typeof metadata !== 'object' || typeof metadata.title !== 'string') {
    throw new Error('Chat metadata lookup returned no title');
  }
  return cleanTitle(metadata.title);
}
