// Skill execution runner for canvas-triggered noggin skills, plus standalone
// "Start new session" creation for items:
//   - Skills run in:
//       * `nested`: a nested Host Chat inside the current Host Session (`create_session` with `relationship: 'currentSession'`)
//       * `chat`: the current session (`session.send`)
//   - `startItemSession`: starts a new independent top-level Host Session for an
//     item (`create_session` with `relationship: 'independent'`, or SDK `session.rpc.management.create`)
//     with a read-only orienting prompt (completely decoupled from skills).
//
// Free of direct Copilot SDK imports so it can be unit-tested cleanly.

import { buildNewItemSessionPrompt, buildSkillRunPrompt } from './skill-command.mjs';

/** VS Code's `create_session` rejects longer titles. */
const MAX_HOST_TITLE_CHARS = 200;

/** Strip a leading outline path number (e.g. `33.4 Foo` -> `Foo`) from a display label. */
export function stripOutlinePathPrefix(label) {
  if (typeof label !== 'string') return '';
  return label.replace(/^\s*\d+(?:\.\d+)*\.?\s+/, '').replace(/\s+/g, ' ').trim();
}

const NEW_SESSION_UNAVAILABLE_PATTERNS = [
  /method not found.*management/i,
  /session management.*(?:disabled|unavailable|not enabled|not supported)/i,
  /creation handler|no.*create handler|sessionCreationHandler/i,
  /unknown tool.*create_session|tool.*create_session.*not found|create_session.*(?:not available|unavailable|not supported)/i,
  /session\.management\.create.*(?:not available|unavailable|disabled|not supported)/i,
];

/** True when a new-session creation error indicates the host/runtime does not support creating sessions. */
export function isNewSessionUnavailableError(error) {
  if (!error) return false;
  if (error.code === -32601) return true;
  const msg = String(error?.message ?? error);
  return NEW_SESSION_UNAVAILABLE_PATTERNS.some((re) => re.test(msg));
}

/** The title of a skill session: `✦ <skill>` or `✦ <skill>: <itemTitle>`, with the item's whole title. */
export function buildNewSessionTitle({ skillName, itemTitle }) {
  const cleanSkill = typeof skillName === 'string' && skillName.trim() ? skillName.trim() : 'noggin-skill';
  const rawTitle = typeof itemTitle === 'string' ? itemTitle.replace(/\s+/g, ' ').trim() : '';
  return rawTitle ? `✦ ${cleanSkill}: ${rawTitle}` : `✦ ${cleanSkill}`;
}

/** The title of a standalone top-level session started from a noggin item: the item's whole title. */
export function buildItemSessionTitle({ itemTitle }) {
  const rawTitle = typeof itemTitle === 'string' ? itemTitle.replace(/\s+/g, ' ').trim() : '';
  return rawTitle || 'New noggin session';
}

function parseCreatedSessionInfo(result) {
  const raw = typeof result === 'string' ? result : result?.textResultForLlm;
  if (typeof raw !== 'string') return {};
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const openLink = typeof parsed?.openLink === 'string' && parsed.openLink.trim() ? parsed.openLink.trim() : undefined;
      const session = typeof parsed?.session === 'string' && parsed.session.trim() ? parsed.session.trim() : undefined;
      const sessionId = typeof parsed?.sessionId === 'string' && parsed.sessionId.trim() ? parsed.sessionId.trim() : undefined;
      const id = sessionId ?? session ?? openLink;
      return {
        ...(id ? { sessionId: id } : {}),
        ...(openLink ? { openLink } : {}),
      };
    } catch { /* fall through to link regex */ }
  }
  const linkMatch = /agent-host-session:\/\/[^\s)"'\]>]+/i.exec(trimmed);
  if (linkMatch) {
    return { sessionId: linkMatch[0], openLink: linkMatch[0] };
  }
  return {};
}

/**
 * Create the extension's canvas skill runner.
 */
export function createSkillRunner({
  getSession,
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
    try {
      const s = await getSession();
      if (
        typeof s?.rpc?.management?.configure === 'function'
        && typeof s?.rpc?.management?.create === 'function'
      ) {
        const policy = await s.rpc.management.configure({});
        sdkManagementCreateAvailable = Boolean(policy?.enabled && policy?.create);
      } else {
        sdkManagementCreateAvailable = false;
      }
    } catch {
      sdkManagementCreateAvailable = false;
    }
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

  async function executeHostCreateSession(s, { title, prompt, relationship, workspace }) {
    const args = {
      title: title.length > MAX_HOST_TITLE_CHARS ? `${title.slice(0, MAX_HOST_TITLE_CHARS - 1).trimEnd()}…` : title,
      prompt,
      relationship,
      // Without `worktree: false`, VS Code can put the session in a new git worktree.
      ...(workspace ? { workspace, worktree: false } : {}),
    };
    const result = await s.rpc.tools.execute({
      name: 'create_session',
      arguments: args,
    });
    if (typeof result !== 'string' && result?.resultType && result.resultType !== 'success') {
      const msg = String(result.error || result.textResultForLlm || 'Could not create a new session.');
      throw new Error(msg);
    }
    return parseCreatedSessionInfo(result);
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
  }) {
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
    const s = await getSession();

    const runInCurrentSession = async ({ fallback = false, fallbackFrom, fallbackReason } = {}) => {
      const nested = typeof isCurrentSessionNested === 'function'
        ? Boolean(await Promise.resolve(isCurrentSessionNested()).catch(() => false))
        : false;
      const { displayPrompt, prompt } = promptForMode('chat', nested);
      // The chat records the display text, not the prompt.
      await onSend(displayPrompt);
      await s.send({ prompt, displayPrompt });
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

    if (hostCreateSessionAvailable && typeof s?.rpc?.tools?.execute === 'function') {
      try {
        const { prompt } = promptForMode('nested');
        const created = await executeHostCreateSession(s, {
          title: sessionTitle,
          prompt,
          relationship: 'currentSession',
        });
        return {
          skillName: skill.name,
          mode: 'nested',
          backend: 'vscode',
          sessionTitle,
          ...(created.sessionId ? { sessionId: created.sessionId } : {}),
          ...(created.openLink ? { openLink: created.openLink } : {}),
        };
      } catch (error) {
        if (isNewSessionUnavailableError(error)) {
          hostCreateSessionAvailable = false;
          logWarning(`noggin: host create_session unavailable: ${error?.message ?? error}`);
        } else {
          throw error;
        }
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
  }) {
    const s = await getSession();
    const resolvedTitle = await resolveTargetItemTitle(nogginUri, itemKey, itemLabel);
    const sessionTitle = buildItemSessionTitle({ itemTitle: resolvedTitle });
    const prompt = buildNewItemSessionPrompt({
      nogginUri,
      itemKey,
      itemLabel: itemLabel || resolvedTitle || undefined,
    });

    if (hostCreateSessionAvailable && typeof s?.rpc?.tools?.execute === 'function') {
      try {
        const workspace = await resolveWorkspaceForNewSession();
        const created = await executeHostCreateSession(s, {
          title: sessionTitle,
          prompt,
          relationship: 'independent',
          ...(workspace ? { workspace } : {}),
        });
        return {
          backend: 'vscode',
          sessionTitle,
          ...(created.sessionId ? { sessionId: created.sessionId } : {}),
          ...(created.openLink ? { openLink: created.openLink } : {}),
        };
      } catch (error) {
        if (isNewSessionUnavailableError(error)) {
          hostCreateSessionAvailable = false;
          logWarning(`noggin: host create_session unavailable: ${error?.message ?? error}`);
        } else {
          throw error;
        }
      }
    }

    if (sdkManagementCreateAvailable === null) {
      await probeNewSessionCapability();
    }

    if (sdkManagementCreateAvailable === true && typeof s?.rpc?.management?.create === 'function') {
      try {
        const cwd = await resolveWorkspaceForNewSession();
        const created = await s.rpc.management.create({
          prompt,
          name: sessionTitle,
          ...(cwd ? { cwd } : {}),
        });
        return {
          backend: 'sdk',
          sessionTitle,
          ...(created?.sessionId ? { sessionId: created.sessionId } : {}),
        };
      } catch (error) {
        if (isNewSessionUnavailableError(error)) {
          sdkManagementCreateAvailable = false;
          logWarning(`noggin: session.rpc.management.create unavailable: ${error?.message ?? error}`);
        } else {
          throw error;
        }
      }
    }

    const err = new Error('Starting a new session is unavailable in this host.');
    err.status = 501;
    throw err;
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
