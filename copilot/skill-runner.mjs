// Skill execution runner for canvas-triggered noggin skills, plus standalone
// "Start new session" creation for items:
//   - Skills run in:
//       * `nested`: a nested Host Chat inside the current Host Session
//       * `chat`: the current session
//   - `startItemSession`: starts a new independent top-level Host Session for an
//     item, through VS Code or else Copilot, with a read-only orienting prompt
//     (completely decoupled from skills).
//
// Free of the Copilot SDK so it can be unit-tested directly.

import { unavailable } from './copilot-bridge/bridge.mjs';
import { buildNewItemSessionPrompt, buildSkillRunPrompt } from './skill-command.mjs';

/** Strip a leading outline path number (e.g. `33.4 Foo` -> `Foo`) from a display label. */
export function stripOutlinePathPrefix(label) {
  if (typeof label !== 'string') return '';
  return label.replace(/^\s*\d+(?:\.\d+)*\.?\s+/, '').replace(/\s+/g, ' ').trim();
}

/** The title of a skill session: `[<skill>]` or `[<skill>] <itemTitle>`, with the item's whole title. */
export function buildNewSessionTitle({ skillName, itemTitle }) {
  const cleanSkill = typeof skillName === 'string' && skillName.trim() ? skillName.trim() : 'noggin-skill';
  const rawTitle = typeof itemTitle === 'string' ? itemTitle.replace(/\s+/g, ' ').trim() : '';
  return rawTitle ? `[${cleanSkill}] ${rawTitle}` : `[${cleanSkill}]`;
}

/** The title of a standalone top-level session started from a noggin item: the item's whole title. */
export function buildItemSessionTitle({ itemTitle }) {
  const rawTitle = typeof itemTitle === 'string' ? itemTitle.replace(/\s+/g, ' ').trim() : '';
  return rawTitle || 'New noggin session';
}

/**
 * Create the extension's canvas skill runner.
 *
 * @param {object} deps
 * @param {Pick<ReturnType<typeof import('./copilot-bridge/bridge.mjs').createCopilotBridge>, 'send' | 'canStartSessions' | 'startSession'>} deps.copilot
 * @param {Pick<ReturnType<typeof import('./vscode-bridge/bridge.mjs').createVsCodeBridge>, 'startChat'>} deps.vscode
 */
export function createSkillRunner({
  copilot,
  vscode,
  openNoggin,
  getWorkspacePath,
  getProjectPath,
  isCurrentSessionNested,
  logWarning = () => {},
}) {
  let sdkManagementCreateAvailable = null;
  let hostCreateSessionAvailable = false;

  function setHostCreateSessionAvailable(available) {
    hostCreateSessionAvailable = Boolean(available);
  }

  function canRunInNestedSession() {
    return hostCreateSessionAvailable === true;
  }

  function canStartNewSession() {
    return hostCreateSessionAvailable === true || sdkManagementCreateAvailable === true;
  }

  async function probeNewSessionCapability() {
    sdkManagementCreateAvailable = await copilot.canStartSessions();
    return canStartNewSession();
  }

  async function resolveTargetItemTitle(nogginUri, itemKey, itemLabel) {
    let resolvedItemTitle = stripOutlinePathPrefix(itemLabel);
    if (nogginUri && itemKey && openNoggin) {
      try {
        const noggin = await openNoggin(nogginUri, { watch: true });
        const found = noggin?.findByKey?.(itemKey);
        if (found && 'title' in found && typeof found.title === 'string' && found.title.trim()) {
          resolvedItemTitle = found.title.trim();
        }
      } catch { /* best-effort lookup */ }
    }
    return resolvedItemTitle;
  }

  async function resolveWorkspaceForNewSession() {
    if (typeof getProjectPath === 'function') {
      const project = await Promise.resolve(getProjectPath()).catch(() => null);
      if (typeof project === 'string' && project.trim()) return project.trim();
    }
    if (typeof getWorkspacePath === 'function') {
      const ws = await Promise.resolve(getWorkspacePath()).catch(() => null);
      if (typeof ws === 'string' && ws.trim()) return ws.trim();
    }
    return null;
  }

  async function runSkill({
    skill,
    nogginUri,
    itemKey,
    itemLabel,
    extraInstructions = '',
    mode,
    requestId,
    onSend = async () => {},
  }, { signal } = {}) {
    const effectiveMode = mode === 'nested' || mode === 'chat'
      ? mode
      : (canRunInNestedSession() ? 'nested' : 'chat');

    const promptForMode = (targetMode, isNestedSession) => buildSkillRunPrompt({
      skill,
      nogginUri,
      itemKey,
      itemLabel,
      args: extraInstructions,
      source: 'canvas',
      mode: targetMode,
      requestId,
      ...(typeof isNestedSession === 'boolean' ? { isNestedSession } : {}),
    });

    const runInCurrentSession = async ({ fallback = false, fallbackFrom, fallbackReason } = {}) => {
      const nested = typeof isCurrentSessionNested === 'function'
        ? Boolean(await Promise.resolve(isCurrentSessionNested()).catch(() => false))
        : false;
      const { displayPrompt, prompt } = promptForMode('chat', nested);
      // The chat records the display text, not the prompt.
      await onSend(displayPrompt);
      await copilot.send({ prompt, displayPrompt }, { signal });
      return {
        skillName: skill.name,
        mode: 'chat',
        ...(fallback ? { fallback: true, ...(fallbackFrom ? { fallbackFrom } : {}), fallbackReason } : {}),
      };
    };

    if (effectiveMode === 'chat') {
      return runInCurrentSession();
    }

    const resolvedTitle = itemKey ? await resolveTargetItemTitle(nogginUri, itemKey, itemLabel) : '';
    const sessionTitle = buildNewSessionTitle({ skillName: skill.name, itemTitle: resolvedTitle });

    if (hostCreateSessionAvailable) {
      try {
        const { prompt } = promptForMode('nested');
        const created = await vscode.startChat({ title: sessionTitle, prompt, nested: true }, { signal });
        return { skillName: skill.name, mode: 'nested', backend: 'vscode', sessionTitle, ...created };
      } catch (error) {
        if (error?.code !== 'unavailable') throw error;
        hostCreateSessionAvailable = false;
        logWarning(`noggin: VS Code can't start chats: ${error.message}`);
      }
    }

    return runInCurrentSession({
      fallback: true,
      fallbackFrom: 'nested',
      fallbackReason: 'Nested session execution is unavailable in this host; running in current session instead.',
    });
  }

  async function startItemSession({
    nogginUri,
    itemKey,
    itemLabel,
  }, { signal } = {}) {
    const resolvedTitle = await resolveTargetItemTitle(nogginUri, itemKey, itemLabel);
    const sessionTitle = buildItemSessionTitle({ itemTitle: resolvedTitle });
    const prompt = buildNewItemSessionPrompt({
      nogginUri,
      itemKey,
      itemLabel: itemLabel || resolvedTitle || undefined,
    });

    if (hostCreateSessionAvailable) {
      try {
        const workspace = await resolveWorkspaceForNewSession();
        const created = await vscode.startChat({ title: sessionTitle, prompt, workspace }, { signal });
        return { backend: 'vscode', sessionTitle, ...created };
      } catch (error) {
        if (error?.code !== 'unavailable') throw error;
        hostCreateSessionAvailable = false;
        logWarning(`noggin: VS Code can't start sessions: ${error.message}`);
      }
    }

    if (sdkManagementCreateAvailable === null) await probeNewSessionCapability();

    if (sdkManagementCreateAvailable) {
      try {
        const cwd = await resolveWorkspaceForNewSession();
        const created = await copilot.startSession({ prompt, name: sessionTitle, cwd }, { signal });
        return { backend: 'sdk', sessionTitle, ...created };
      } catch (error) {
        if (error?.code !== 'unavailable') throw error;
        sdkManagementCreateAvailable = false;
        logWarning(`noggin: Copilot can't start sessions: ${error.message}`);
      }
    }

    throw unavailable('Starting a new session is unavailable in this host.');
  }

  return {
    canRunInNestedSession,
    canStartNewSession,
    setHostCreateSessionAvailable,
    probeNewSessionCapability,
    runSkill,
    startItemSession,
  };
}
