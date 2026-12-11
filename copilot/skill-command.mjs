// Dynamic `/noggin-skill` slash command logic for the Copilot extension.
// Free of the Copilot SDK so it can be unit-tested directly; extension.mjs
// wires it into `joinSession({ interaction: { commands } })`.

import { findSkill, formatSkillScope } from '../engine/skills.mjs';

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
    ...skills.map((s) => `• ${s.name} (${s.layer}, ${formatSkillScope(s.scope)}) — ${s.description}`),
  ];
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
 * @returns {{ displayPrompt: string, prompt: string }}
 */
export function buildSkillRunPrompt({ skill, nogginUri, itemKey, itemLabel, args = '', source = 'command' }) {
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
  lines.push(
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
 */
export function createSkillCommandHandler({ getSkills, getActiveNogginUri, selectSkill, sendPrompt, log }) {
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
    await sendPrompt(buildSkillRunPrompt({ skill, nogginUri, args: extraArgs, source: 'command' }));
  };
}
