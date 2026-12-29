// Session hooks that keep the agent co-maintaining the workspace noggin
// (docs/plans/2026-12-agent-co-maintenance.md, decision 5). Each mechanism
// has a global boolean setting, read each time its hook fires. Free of the
// Copilot SDK so it can be tested directly; extension.mjs wires it up.

import { fileURLToPath } from 'node:url';

import { isLink, formatTree } from '../engine/noggin-api.mjs';
import { formatSkillCatalog, resolveSkills, skillCatalogSignature } from '../engine/skills.mjs';
import { CANVAS } from './declarations.mjs';
import { formatSummaryLine, mergeChanges } from './summary.mjs';

const PROTOCOL_START = /<!--\s*noggin:protocol\b[\s\S]*?-->/;
const PROTOCOL_END = /<!--\s*\/noggin:protocol\s*-->/;
const SWITCH_BLOCK = /<!--\s*switch:([\w.-]+)\s*-->([\s\S]*?)<!--\s*\/switch:\1\s*-->/g;

// Unambiguous file-mutation tools. Shell tools (powershell, bash) are excluded
// because read-only inspections use them too.
const WORK_TOOLS = new Set(['edit', 'create', 'apply_patch']);

export const MID_TURN_NUDGE = 'noggin: your todo list just changed. If the shape of the work changed (something started, finished, found, blocked, or dropped), update the noggin to match.';
export const WORK_NUDGE = 'noggin: this turn edited files without updating the noggin yet. Do it now, not at the end: unless this work already has an item in progress, check the tree (noggin_show) and start or add one. Before your final reply, note or close what you finished. Leave the noggin alone if nothing meets the item bar.';
export const FIRST_ITEM_REMINDER = "noggin: this chat's work isn't in the noggin yet. As soon as you know what the work is, and always before you change files, check the tree (noggin_show), then start its item or add one. Leave the noggin alone if nothing meets the item bar.";
export const STOP_REASON = 'Before you stop: this turn did work but changed nothing in the noggin. Reconcile it (start, add, note, or close the items this work touched), or say briefly why nothing needs to change.';
export const NEXT_PROMPT_REMINDER = 'noggin: your previous turn did work but changed nothing in the noggin. Reconcile it before starting this request.';

/**
 * The protocol section of SKILL.md: the text between the noggin:protocol
 * markers, without the switch blocks whose setting `isOn` says is off.
 */
export function protocolSection(skillMd, isOn) {
  const text = skillMd.replace(/\r\n/g, '\n');
  const start = PROTOCOL_START.exec(text);
  if (!start) return '';
  const rest = text.slice(start.index + start[0].length);
  const end = PROTOCOL_END.exec(rest);
  const section = end ? rest.slice(0, end.index) : rest;
  return section.replace(SWITCH_BLOCK, (_match, id, body) => (isOn(id) ? body : '')).replace(/\n{3,}/g, '\n\n').trim();
}

function displayLocation(location) {
  if (!/^file:\/\//i.test(location)) return location;
  try { return fileURLToPath(location); } catch { return location; }
}

/** The full context: which noggin, the protocol, both instructions layers, and available skills. */
export function fullContext({
  location,
  protocol,
  userInstructions,
  nogginInstructions,
  skills = [],
  isActiveCanvasNoggin = false,
}) {
  const user = userInstructions.trim();
  const noggin = nogginInstructions.trim();
  const intro = isActiveCanvasNoggin
    ? `The open noggin in this chat's canvas is ${location} (${displayLocation(location)}). Pass its URI as \`noggin\` on every \`noggin_*\` tool call.`
    : `This workspace's noggin is ${location} (${displayLocation(location)}). Pass its URI as \`noggin\` on every \`noggin_*\` tool call.`;
  const parts = ['# noggin', intro];
  parts.push(
    `To open or show the noggin panel, call \`open_canvas\` directly with \`canvasId: "${CANVAS.id}"\` and \`input: {}\` (or \`{ noggin: "<uri>" }\` to open a specific noggin; it has no actions) — don't call \`list_canvas_capabilities\` or load the \`noggin\` skill first. Use \`noggin_list\`, \`noggin_open\`, and \`noggin_close\` to check, open/switch, or close this chat's open noggin.`,
  );
  if (protocol) parts.push(protocol);
  if (user) parts.push(`## The user's instructions (for all their noggins)\n\n${user}`);
  if (noggin) parts.push(`## This noggin's instructions\n\n${noggin}`);
  if (user || noggin) parts.push("Where these conflict, this noggin's instructions win over the user's, and both win over the protocol's defaults.");
  const catalog = formatSkillCatalog(skills);
  if (catalog) parts.push(catalog);
  return parts.join('\n\n');
}

function touchedBy(entry, bySet) {
  return bySet.has(entry.lastChangedBy)
    || bySet.has(entry.createdBy)
    || (Array.isArray(entry.history) && entry.history.some((h) => bySet.has(h.by)));
}

const idSet = (by) => {
  const ids = new Set(typeof by === 'string' ? [by] : (by ?? []));
  ids.delete('');
  return ids;
};

/** This session's items: the open items `by` (one id or an iterable of ids) has worked on, as text-tree rows. */
export function sessionItemsText(noggin, by) {
  const bySet = idSet(by);
  if (bySet.size === 0) return '';
  const items = noggin.items.filter((e) => !isLink(e) && e.status !== 'done' && !e.archived && touchedBy(e, bySet));
  if (items.length === 0) return '';
  const rows = formatTree(items.map((item) => ({
    key: item.key,
    path: noggin.pathOf(item),
    title: item.title,
    status: item.status,
    paused: item.paused,
    archived: item.archived,
    waiting: (item.after ?? []).some((key) => noggin.findByKey(key)?.status !== 'done'),
  })));
  return `Open noggin items this chat has worked on:\n${rows.trimEnd()}`;
}

const newTurn = () => ({ didWork: false, workNudged: false, nogginChanged: false, reconcileRequested: false, changes: new Map() });

/**
 * The hooks, plus the notifications extension.mjs feeds them.
 *
 * @param {object} deps
 * @param {(id: string) => unknown} deps.setting  a setting's current value
 * @param {() => Promise<import('../engine/noggin-api.mjs').Noggin | null>} deps.workspaceNoggin
 *   the workspace noggin, or null when its file doesn't exist (the hooks
 *   then add nothing, so sessions don't start noggins unasked)
 * @param {() => string} deps.readSkill  the shipped SKILL.md's text
 * @param {(message: string) => void} deps.log
 * @param {(conversationId?: string) => boolean} [deps.hasEarlierPrompt]
 *   whether the chat's log already has a message. This prompt is logged moments
 *   after its hook starts, so it's asked before anything is awaited.
 * @param {(prompt: string) => string} [deps.waitingCards]
 *   what to tell the agent about its notifications the user hasn't dealt with, or ''
 * @param {() => string} [deps.progressReminder]
 *   what to tell the agent when its running card is overdue for an update, or ''
 */
export function createNogginHooks({
  setting,
  workspaceNoggin,
  activeCanvasState,
  readSkill,
  log,
  byIds,
  onActivity,
  onUserPrompt,
  hasEarlierPrompt,
  waitingCards,
  progressReminder,
}) {
  // The instructions in the last full context this process sent; null until
  // it sends one (a restarted extension process starts over).
  let sent = null;
  let compacted = false;
  let todosChanged = false;
  let hasPrompted = false;
  let hasTouchedItem = false;
  let turn = newTurn();

  const emitActivity = (busy) => {
    if (typeof onActivity !== 'function') return;
    try { onActivity({ busy, at: new Date().toISOString() }); } catch { /* never break hooks */ }
  };

  // An unknown id (say, a mistyped switch marker in SKILL.md) counts as off.
  const on = (id) => {
    try { return setting(id) === true; } catch { return false; }
  };
  const byOf = async (invocation) => (
    typeof byIds === 'function'
      ? await byIds(invocation)
      : [`agent:copilot/${invocation?.sessionId ?? 'unknown'}`]
  );
  const userInstructions = () => String(setting('agent.instructions') ?? '');
  const userSkills = () => {
    try {
      const raw = setting('agent.skills');
      return Array.isArray(raw) ? raw : [];
    } catch { return []; }
  };
  const skillsFor = (noggin) => resolveSkills({
    nogginSkills: Array.isArray(noggin?.skills) ? noggin.skills : [],
    userSkills: userSkills(),
  });

  const readCanvasState = async () => {
    if (typeof activeCanvasState !== 'function') return null;
    try { return (await activeCanvasState()) ?? null; } catch { return null; }
  };

  function contextFor(noggin, canvasState = null) {
    let protocol = '';
    try {
      protocol = protocolSection(readSkill(), on);
    } catch (error) {
      log(`noggin: couldn't read the protocol from SKILL.md: ${error?.message ?? error}`);
    }
    const isActiveCanvasNoggin = Boolean(canvasState?.activeUri && canvasState.activeUri === noggin.location);
    return fullContext({
      location: noggin.location,
      protocol,
      userInstructions: userInstructions(),
      nogginInstructions: noggin.instructions,
      skills: skillsFor(noggin),
      isActiveCanvasNoggin,
    });
  }

  function sendContext(noggin, canvasState = null) {
    sent = {
      location: noggin.location,
      user: userInstructions(),
      noggin: noggin.instructions,
      skills: skillCatalogSignature(skillsFor(noggin)),
    };
    compacted = false;
    return contextFor(noggin, canvasState);
  }

  const needsContext = (noggin) => sent === null || compacted
    || sent.location !== noggin.location
    || sent.user !== userInstructions()
    || sent.noggin !== noggin.instructions
    || sent.skills !== skillCatalogSignature(skillsFor(noggin));

  const needsReconcile = (t) => t.didWork && !t.nogginChanged && !t.reconcileRequested;

  // A hook failure must never get in the way of the session: log it and add nothing.
  const guarded = (name, fn) => async (input, invocation) => {
    try {
      return await fn(input ?? {}, invocation);
    } catch (error) {
      log(`noggin: ${name} hook failed: ${error?.message ?? error}`);
      return undefined;
    }
  };

  const hooks = {
    onSessionStart: guarded('onSessionStart', async () => {
      if (!on('agent.sessionStartContext')) return undefined;
      const noggin = await workspaceNoggin();
      if (!noggin) return undefined;
      const canvasState = await readCanvasState();
      return { additionalContext: sendContext(noggin, canvasState) };
    }),

    onUserPromptSubmitted: guarded('onUserPromptSubmitted', async (input, invocation) => {
      if (input.agentId) return undefined;
      const isFirstPrompt = !hasPrompted && hasEarlierPrompt?.(invocation?.sessionId) !== true;
      hasPrompted = true;
      if (typeof onUserPrompt === 'function' && typeof input.prompt === 'string' && input.prompt.trim()) {
        try { onUserPrompt(input.prompt, invocation); } catch { /* never break hooks */ }
      }
      emitActivity(true);
      const previous = turn;
      turn = newTurn();
      const parts = [];
      if (typeof waitingCards === 'function') parts.push(waitingCards(String(input.prompt ?? '')));
      const noggin = await workspaceNoggin();
      const remindToReconcile = Boolean(noggin) && on('agent.nextPromptReminder') && needsReconcile(previous);
      if (noggin && on('agent.promptContext')) {
        if (needsContext(noggin)) {
          const canvasState = await readCanvasState();
          parts.push(sendContext(noggin, canvasState));
        }
        const by = await byOf(invocation);
        parts.push(sessionItemsText(noggin, by));
        // Not with the first message: the agent can't know yet what the chat is about.
        if (!isFirstPrompt && !remindToReconcile && !noggin.readOnly) {
          hasTouchedItem ||= noggin.items.some((entry) => touchedBy(entry, idSet(by)));
          if (!hasTouchedItem) parts.push(FIRST_ITEM_REMINDER);
        }
      }
      if (remindToReconcile) parts.push(NEXT_PROMPT_REMINDER);
      const additionalContext = parts.filter(Boolean).join('\n\n');
      return additionalContext ? { additionalContext } : undefined;
    }),

    onPostToolUse: guarded('onPostToolUse', async (input) => {
      if (input.agentId) return undefined;
      // An extension's own calls, such as noggin's polling, aren't the agent working.
      if (input.toolCallId?.startsWith('direct-')) return undefined;
      emitActivity(true);
      const didWorkNow = WORK_TOOLS.has(input.toolName);
      if (didWorkNow) turn.didWork = true;

      const todoNudge = todosChanged;
      if (todoNudge) todosChanged = false;

      const parts = [];
      const workNudge = didWorkNow && !turn.nogginChanged && !turn.workNudged;
      // Before anything is awaited, so parallel tool calls get one reminder between them.
      const progress = typeof progressReminder === 'function' && on('agent.progressReminder') ? progressReminder() : '';
      if ((todoNudge || workNudge) && on('agent.midTurnNudge')) {
        if (workNudge) turn.workNudged = true;
        if (await workspaceNoggin()) {
          if (todoNudge) parts.push(MID_TURN_NUDGE);
          if (workNudge) parts.push(WORK_NUDGE);
        }
      }
      if (progress) parts.push(progress);
      return parts.length > 0 ? { additionalContext: parts.join('\n\n') } : undefined;
    }),

    // Subagent stops (they have an agentId) aren't the end of the turn.
    onAgentStop: guarded('onAgentStop', async (input) => {
      if (input.agentId) return undefined;
      if (input.stopHookActive || !on('agent.stopCheck') || !needsReconcile(turn) || !(await workspaceNoggin())) {
        emitActivity(false);
        return undefined;
      }
      turn.reconcileRequested = true;
      emitActivity(true);
      return { decision: 'block', reason: STOP_REASON };
    }),

    onSubagentStart: guarded('onSubagentStart', async (_input, invocation) => {
      if (!on('agent.subagentContext')) return undefined;
      const noggin = await workspaceNoggin();
      if (!noggin) return undefined;
      const canvasState = await readCanvasState();
      const additionalContext = [contextFor(noggin, canvasState), sessionItemsText(noggin, await byOf(invocation))].filter(Boolean).join('\n\n');
      return { additionalContext };
    }),
  };

  return {
    hooks,
    /** A compaction may have summarized the injected context away. */
    noteCompaction: () => { compacted = true; },
    /** The agent's session todo list changed. */
    noteTodosChanged: () => { todosChanged = true; },
    /** One of the extension's tools changed the noggin. */
    noteNogginChanged: () => { turn.nogginChanged = true; },
    /** This chat added or changed an item, or put up a card. */
    noteItemTouched: () => { hasTouchedItem = true; },
    /**
     * Add a tool call's changes (summary.mjs's toolChanges) to this turn's,
     * and return the turn's summary line so far: '' when the summary rule
     * is off or nothing changed.
     */
    recordChanges: (changes) => {
      mergeChanges(turn.changes, changes);
      return on('agent.changeSummary')
        ? formatSummaryLine(turn.changes.values(), {
            prefixFor: (location) => setting('item.titlePrefix', location),
          })
        : '';
    },
  };
}
