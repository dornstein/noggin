// Dynamic `/noggin-skill` slash command logic for the Copilot extension.
// Free of the Copilot SDK so it can be unit-tested directly; extension.mjs
// wires it into `joinSession({ interaction: { commands } })`.

import { progressRequest } from './card-messages.mjs';
import { findSkill, formatSkillReach, formatSkillScope } from '../engine/skills.mjs';

export const SKILL_COMMAND_NAME = 'noggin-skill';
export const SKILL_COMMAND_DESCRIPTION = 'Run a noggin skill (e.g. /noggin-skill status) or list available skills';

/**
 * Parse raw arguments passed after `/noggin-skill`.
 * - empty -> pick a skill (interactive picker when available, else list)
 * - `list` | `help` | `?` -> list available skills
 * - `<name> [extra args]` -> run the named skill with optional arguments
 *
 * @param {string} [rawArgs]
 * @returns {{ action: 'pick' } | { action: 'list' } | { action: 'run', skillName: string, args: string }}
 */
export function parseSkillCommandArgs(rawArgs) {
  const trimmed = typeof rawArgs === 'string' ? rawArgs.trim() : '';
  if (!trimmed) return { action: 'pick' };
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  const first = match ? match[1] : trimmed;
  const rest = match?.[2]?.trim() ?? '';
  const lower = first.toLowerCase();
  if ((lower === 'list' || lower === 'help' || lower === '?') && !rest) {
    return { action: 'list' };
  }
  return { action: 'run', skillName: first, args: rest };
}

/**
 * Format available skills for a session log / help message.
 * @param {readonly import('../engine/skills.mjs').ResolvedNogginSkill[]} skills
 * @returns {string}
 */
export function formatSkillListText(skills) {
  if (!Array.isArray(skills) || skills.length === 0) {
    return 'No noggin skills are available.';
  }
  const lines = [
    'Available noggin skills (invoke with `/noggin-skill <name> [args]`):',
    ...skills.map((s) => `• ${s.name} (${s.layer}, ${formatSkillReach(s)}) — ${s.description}`),
  ];
  return lines.join('\n');
}

/**
 * Build the read-only orienting prompt sent when the user clicks "Start new
 * session" on a noggin item (decoupled from skills).
 *
 * @param {object} opts
 * @param {string | null} [opts.nogginUri]
 * @param {string} opts.itemKey
 * @param {string | null} [opts.itemLabel]
 * @returns {string}
 */
export function buildNewItemSessionPrompt({ nogginUri, itemKey, itemLabel }) {
  const cleanKey = typeof itemKey === 'string' ? itemKey.trim() : '';
  const cleanLabel = typeof itemLabel === 'string' ? itemLabel.trim() : '';
  const targetDesc = cleanLabel
    ? `${cleanLabel}${cleanKey ? ` (\`${cleanKey}\`)` : ''}`
    : (cleanKey ? `\`${cleanKey}\`` : 'this item');
  const showArgs = cleanKey
    ? ` (pass \`key: "${cleanKey}"\`, \`withDescendants: true\`, and \`withNotes: true\`)`
    : '';
  const lines = [
    `Inspect noggin item ${targetDesc} using \`noggin_show\`${showArgs}, briefly summarize where it stands, and wait for my direction.`,
    'Do not edit files or change noggin state yet.',
  ];
  if (nogginUri) {
    lines.push(`Target noggin URI: ${nogginUri} (pass this exact URI as \`noggin\` on every \`noggin_*\` tool call).`);
  }
  return lines.join('\n');
}

/**
 * Build the `{ displayPrompt, prompt }` payload to send into the chat session
 * when executing a noggin skill (from `/noggin-skill` or canvas quick actions).
 *
 * @param {object} opts
 * @param {import('../engine/skills.mjs').ResolvedNogginSkill} opts.skill
 * @param {string | null} [opts.nogginUri]
 * @param {string | null} [opts.itemKey]
 * @param {string | null} [opts.itemLabel]
 * @param {string} [opts.args]
 * @param {'command' | 'canvas'} [opts.source]
 * @param {'nested' | 'chat'} [opts.mode]
 * @param {string} [opts.requestId]  Lets the chat that receives the prompt claim its running card.
 * @param {boolean} [opts.isNestedSession]
 *   True when the target chat for `mode: 'chat'` is itself already a nested Host Chat.
 * @returns {{ displayPrompt: string, prompt: string }}
 */
export function buildSkillRunPrompt({
  skill,
  nogginUri,
  itemKey,
  itemLabel,
  args = '',
  source = 'command',
  mode = 'chat',
  isNestedSession,
  requestId,
}) {
  const effectiveMode = mode === 'nested' ? 'nested' : 'chat';
  const targetIsNested = effectiveMode === 'nested' || (effectiveMode === 'chat' && isNestedSession === true);
  const trimmedArgs = typeof args === 'string' ? args.trim() : '';
  const targetSuffix = itemLabel ? ` on ${itemLabel}` : (itemKey ? ` on ${itemKey}` : '');
  const displayPrompt = source === 'canvas'
    ? `Run noggin skill \`${skill.name}\`${targetSuffix}${trimmedArgs ? `: ${trimmedArgs}` : ''}`
    : `/${SKILL_COMMAND_NAME} ${skill.name}${trimmedArgs ? ` ${trimmedArgs}` : ''}`;

  const lines = [
    `Execute the noggin skill \`${skill.name}\` (${skill.layer}, scope: ${formatSkillScope(skill.scope)}).`,
  ];
  if (nogginUri) {
    lines.push(`Target noggin URI: ${nogginUri} (pass this exact URI as \`noggin\` on every \`noggin_*\` tool call).`);
  } else {
    lines.push('No active workspace noggin was detected. If the target noggin isn\'t clear from the request or conversation, ask the user which noggin to use.');
  }
  if (itemKey) {
    lines.push(`Target item key: \`${itemKey}\`${itemLabel ? ` (${itemLabel})` : ''}. Scope the skill to this item and its subtree.`);
  }
  if (trimmedArgs) {
    lines.push(`User arguments: ${trimmedArgs}`);
  }

  const scopeHint = itemKey
    ? `Pass \`itemKey: "${itemKey}"\` so the notification attaches directly under the target item.`
    : 'Omit `itemKey` so the notification attaches at the noggin level (or pass a specific `itemKey` if your finding targets one item).';
  const wrapUpActions = targetIsNested
    ? 'Valid wrap-up actions for this nested session: `close_and_archive` (mark item done + archive this nested session — use `primary: true` when leaving an open item for user verification), `archive_session` (archive this nested session when the item is already closed or the skill is read-only / noggin-level), `close_item`, and `reply`.'
    : 'Valid actions for this main session: `close_item` (mark an open item done — use `primary: true` when leaving an open item for user verification) and `reply`. `archive_session` and `close_and_archive` archive the whole session with its nested chats, so offer them only when this session was started just for this item.';

  lines.push(
    '',
    `<noggin_execution mode="${effectiveMode}"${requestId ? ` request="${requestId}"` : ''}>`,
    'Post a concise `noggin_notify` card whenever this skill finishes, reaches a verification/review checkpoint, or hits a decision fork that needs human input, then end your turn cleanly.',
    `- ${scopeHint}`,
    '- Put a crisp 1-line headline in `summary` and concise Markdown outcomes, findings, or questions in `body`.',
    '- Offer 1–6 concrete `choices` (mark at most one clear recommendation `primary: true`). For questions/decisions, use `reply` buttons, each with a `description` of what you\'ll do if its short label doesn\'t fully say it.',
    `- ${wrapUpActions}`,
    // Runs sent from the noggin already have a card; the first status of one typed in chat puts it up.
    `- ${progressRequest({ itemKey, ...(source === 'command' ? { skillName: skill.name } : {}) })}`,
    '</noggin_execution>',
    '',
    `<noggin_skill name="${skill.name}" layer="${skill.layer}" scope="${skill.scope}">`,
    skill.body,
    '</noggin_skill>',
  );
  return { displayPrompt, prompt: lines.join('\n') };
}

/**
 * Create the `/noggin-skill` command handler.
 *
 * @param {object} deps
 * @param {() => Promise<readonly import('../engine/skills.mjs').ResolvedNogginSkill[]>} deps.getSkills
 * @param {() => Promise<string | null>} deps.getActiveNogginUri
 * @param {(skills: readonly import('../engine/skills.mjs').ResolvedNogginSkill[]) => Promise<string | null>} [deps.selectSkill]
 *   Optional interactive picker (e.g. `session.ui.select`); returns a skill name,
 *   or null when cancelled / unavailable.
 * @param {(payload: { displayPrompt: string, prompt: string }) => void | Promise<void>} deps.sendPrompt
 * @param {(message: string, opts?: { level?: 'info' | 'warning' | 'error' }) => void | Promise<void>} deps.log
 * @param {() => boolean | Promise<boolean>} [deps.isCurrentSessionNested]
 */
export function createSkillCommandHandler({
  getSkills,
  getActiveNogginUri,
  selectSkill,
  sendPrompt,
  log,
  isCurrentSessionNested,
}) {
  return async (context) => {
    const skills = await getSkills();
    const parsed = parseSkillCommandArgs(context?.args);

    if (parsed.action === 'list') {
      await log(formatSkillListText(skills), { level: 'info' });
      return;
    }

    let skillName;
    let extraArgs = '';
    if (parsed.action === 'pick') {
      if (!skills.length) {
        await log(formatSkillListText(skills), { level: 'info' });
        return;
      }
      if (typeof selectSkill === 'function') {
        const picked = await selectSkill(skills);
        if (picked === null) return;
        if (picked !== undefined) {
          skillName = picked;
        }
      }
      if (!skillName) {
        await log(formatSkillListText(skills), { level: 'info' });
        return;
      }
    } else {
      skillName = parsed.skillName;
      extraArgs = parsed.args;
    }

    const skill = findSkill(skillName, skills);
    if (!skill) {
      await log(`Unknown noggin skill '${skillName}'.\n${formatSkillListText(skills)}`, { level: 'warning' });
      return;
    }

    const nogginUri = await getActiveNogginUri();
    const isNestedSession = typeof isCurrentSessionNested === 'function'
      ? Boolean(await Promise.resolve(isCurrentSessionNested()).catch(() => false))
      : false;
    await sendPrompt(buildSkillRunPrompt({
      skill,
      nogginUri,
      args: extraArgs,
      source: 'command',
      isNestedSession,
    }));
  };
}
