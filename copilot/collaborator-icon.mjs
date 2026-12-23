// Gives a chat that has just joined a noggin an icon that fits what it's about.
//
// The model is asked through MCP sampling, which sends only the prompt below
// (not the conversation) and leaves nothing in the chat or its history.
//
// Free of the Copilot SDK so it can be unit-tested directly.

import { randomUUID } from 'node:crypto';
import { COLLABORATOR_ICONS } from '../engine/noggin-api.mjs';

const MAX_MESSAGE_CHARS = 300;
const SYSTEM_PROMPT = 'You choose an icon for a work session. Reply with 3 icon names from the list, best first, comma-separated, nothing else.';

function iconsInUse(collaborators, exceptId) {
  return new Set((collaborators ?? [])
    .filter((c) => c.id !== exceptId && !c.archived && c.icon)
    .map((c) => c.icon));
}

function describeChat({ title, firstMessage }) {
  const message = firstMessage?.replace(/\s+/g, ' ').trim().slice(0, MAX_MESSAGE_CHARS);
  return [
    ...(title ? [`Session: ${title}`] : []),
    ...(message ? [`First message: ${message}`] : []),
  ].join('\n');
}

async function rankIcons(session, { serverName, topic, icons }) {
  const { action, result, error } = await session.rpc.mcp.executeSampling({
    requestId: `noggin-icon-${randomUUID()}`,
    serverName,
    mcpRequestId: 1,
    request: {
      systemPrompt: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: { type: 'text', text: `${topic}\nIcons: ${icons.join(', ')}` } }],
      maxTokens: 40,
    },
  });
  if (action !== 'success') throw new Error(error ?? `sampling ${action}`);
  const words = String(result?.content?.text ?? '').toLowerCase().match(/[a-z]+/g) ?? [];
  return words.filter((word) => icons.includes(word));
}

/**
 * Ask the model for an icon and save it on `by`, unless it has one by then.
 *
 * @param {object} options
 * @param {import('../engine/noggin-api.mjs').Noggin} options.noggin
 * @param {string} options.by  The chat's collaborator id, already recorded on `noggin`.
 * @param {string} [options.title]
 * @param {string} [options.firstMessage]
 * @param {object} options.session  The joined Copilot session.
 * @param {string} options.serverName  Who the runtime attributes the model call to.
 * @returns {Promise<string | null>} The saved icon, or null when the chat keeps its default.
 */
export async function pickCollaboratorIcon({ noggin, by, title, firstMessage, session, serverName }) {
  const topic = describeChat({ title, firstMessage });
  if (!topic) return null;
  const inUse = iconsInUse(noggin.collaborators, by);
  const free = COLLABORATOR_ICONS.filter((icon) => !inUse.has(icon));
  const ranked = await rankIcons(session, {
    serverName,
    topic,
    icons: free.length > 0 ? free : COLLABORATOR_ICONS,
  });
  if (ranked.length === 0) return null;

  let picked = null;
  await noggin.transact((doc) => {
    picked = null;
    const self = doc.collaborators?.find((c) => c.id === by);
    if (!self || self.icon) return { ops: [] };
    // Another chat may have taken the first choice while the model was answering.
    const nowInUse = iconsInUse(doc.collaborators, by);
    picked = ranked.find((icon) => !nowInUse.has(icon)) ?? ranked[0];
    return { ops: [{ type: 'setCollaboratorAppearance', id: by, icon: picked }] };
  });
  return picked;
}
