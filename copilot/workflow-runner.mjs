// Dynamic Workflow skill runner + subagent collaborator attribution.
// Free of direct Copilot SDK imports so it can be unit-tested cleanly;
// extension.mjs passes `defineWorkflow` and the joined session into it.

import { buildSkillRunPrompt } from './skill-command.mjs';
import { normalizeWorkflowUri } from './workflow-store.mjs';

export const SKILL_WORKFLOW_NAME = 'noggin-skill-run';

const TERMINAL_STATUSES = new Set(['completed', 'error', 'halted', 'cancelled']);
const MAX_TARGET_TITLE_CHARS = 40;

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Strip a leading outline path number (e.g. `33.4 Foo` -> `Foo`) from a display label. */
export function stripOutlinePathPrefix(label) {
  if (typeof label !== 'string') return '';
  return label.replace(/^\s*\d+(?:\.\d+)*\.?\s+/, '').replace(/\s+/g, ' ').trim();
}

/**
 * Compute a disambiguated workflow collaborator display name:
 * - Whole-noggin: `<skillName>`
 * - Item-scoped: `<skillName>: <itemTitle>` (path numbers stripped; long titles ellipsized)
 * - Auto-numbered `#2`, `#3`, ... on collision with existing collaborator/run names.
 */
export function buildWorkflowDisplayName({ skillName, itemTitle, existingNames = [] }) {
  const cleanSkill = typeof skillName === 'string' && skillName.trim() ? skillName.trim() : 'workflow';
  const rawTitle = typeof itemTitle === 'string' ? itemTitle.replace(/\s+/g, ' ').trim() : '';
  const clippedTitle = rawTitle.length > MAX_TARGET_TITLE_CHARS
    ? `${rawTitle.slice(0, MAX_TARGET_TITLE_CHARS - 1).trimEnd()}…`
    : rawTitle;
  const base = clippedTitle ? `${cleanSkill}: ${clippedTitle}` : cleanSkill;

  const numberedRe = new RegExp(`^${escapeRegex(base)} #(\\d+)$`);
  let maxN = 0;
  for (const name of existingNames) {
    if (typeof name !== 'string') continue;
    const trimmed = name.trim();
    if (!trimmed) continue;
    if (trimmed === base) {
      if (maxN < 1) maxN = 1;
      continue;
    }
    const match = numberedRe.exec(trimmed);
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxN) maxN = n;
    }
  }
  return maxN === 0 ? base : `${base} #${maxN + 1}`;
}

const UNAVAILABLE_PATTERNS = [
  /dynamic_workflows_unavailable/i,
  /workflow_storage_unavailable/i,
  /workflows? (?:are |is )?(?:not available|unavailable|disabled|not supported)/i,
  /method not found.*workflow/i,
];

/** True when a workflow start error indicates Dynamic Workflows aren't available in this host/plan. */
export function isWorkflowUnavailableError(error) {
  if (!error) return false;
  const code = typeof error.code === 'string' ? error.code : '';
  if (code === 'dynamic_workflows_unavailable' || code === 'workflow_storage_unavailable') return true;
  const msg = String(error?.message ?? error);
  return UNAVAILABLE_PATTERNS.some((re) => re.test(msg));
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

/** Build a concise title for a new skill session (`<skill>` or `<skill>: <itemTitle>`). */
export function buildNewSessionTitle({ skillName, itemTitle }) {
  const cleanSkill = typeof skillName === 'string' && skillName.trim() ? skillName.trim() : 'noggin-skill';
  const rawTitle = typeof itemTitle === 'string' ? itemTitle.replace(/\s+/g, ' ').trim() : '';
  const clippedTitle = rawTitle.length > MAX_TARGET_TITLE_CHARS
    ? `${rawTitle.slice(0, MAX_TARGET_TITLE_CHARS - 1).trimEnd()}…`
    : rawTitle;
  return clippedTitle ? `${cleanSkill}: ${clippedTitle}` : cleanSkill;
}

/** Collaborator ID recorded in `doc.collaborators` for a workflow run. */
export function workflowCollaboratorId(runId) {
  return `workflow:copilot/${runId}`;
}

/**
 * Create the `defineWorkflow(...)` handle registered with `joinSession({ workflows })`.
 * Runs a single workflow subagent with the skill prompt and returns its Markdown output.
 */
export function createSkillWorkflowDefinition(defineWorkflow) {
  return defineWorkflow({
    meta: {
      name: SKILL_WORKFLOW_NAME,
      description: 'Execute a noggin skill out-of-band without adding turns to the attached chat.',
      phases: [
        { title: 'Running skill', detail: 'Executing noggin skill instructions' },
      ],
      argsSchema: {
        type: 'object',
        required: ['skillName', 'prompt'],
        properties: {
          skillName: { type: 'string' },
          prompt: { type: 'string' },
          nogginUri: { type: 'string' },
          itemKey: { type: 'string' },
          itemLabel: { type: 'string' },
        },
      },
    },
    async run(ctx) {
      const args = (ctx.args && typeof ctx.args === 'object') ? ctx.args : {};
      const skillName = typeof args.skillName === 'string' && args.skillName.trim()
        ? args.skillName.trim()
        : 'noggin-skill';
      const prompt = typeof args.prompt === 'string' ? args.prompt : '';
      ctx.phase('Running skill');
      ctx.log(`Running ${skillName}`);
      const response = await ctx.agent(prompt, { label: skillName });
      const markdown = typeof response === 'string'
        ? response
        : (response == null ? '' : JSON.stringify(response, null, 2));
      return { markdown };
    },
  });
}

/** Extract a human-readable Markdown string from a settled `WorkflowRunResult`. */
export function extractWorkflowOutput(result) {
  if (!result) return '';
  const payload = result.result;
  if (typeof payload === 'string') return payload;
  if (payload && typeof payload === 'object') {
    if (typeof payload.markdown === 'string') return payload.markdown;
    if (typeof payload.output === 'string') return payload.output;
    return JSON.stringify(payload, null, 2);
  }
  return '';
}

/** Extract an error summary from a settled `WorkflowRunResult`. */
export function extractWorkflowError(result) {
  if (!result) return undefined;
  if (typeof result.error === 'string' && result.error.trim()) return result.error.trim();
  if (result.failure && typeof result.failure.message === 'string' && result.failure.message.trim()) {
    return result.failure.message.trim();
  }
  return undefined;
}

/** Build the chat prompt used by "Send to chat" on a completed workflow run. */
export function buildSendOutputToChatPrompt(run) {
  const targetSuffix = run.itemLabel ? ` on ${run.itemLabel}` : (run.itemKey ? ` on ${run.itemKey}` : '');
  const displayPrompt = `Share output from noggin workflow \`${run.skillName}\`${targetSuffix}`;
  const header = `Here is the output from the \`${run.skillName}\` noggin workflow${targetSuffix} (noggin: ${run.nogginUri}):`;
  const body = run.output?.trim() ? run.output.trim() : '(No output was produced.)';
  const prompt = `${header}\n\n${body}\n\nAcknowledge briefly and ask how the user would like to proceed, unless they add a follow-up instruction.`;
  return { displayPrompt, prompt };
}

/**
 * Create the extension's workflow skill runner.
 *
 * Responsibilities:
 * - Start skills via `session.workflow.start` (falling back to `session.send`
 *   when Dynamic Workflows are unavailable).
 * - Register `workflow:copilot/<runId>` as a collaborator on the target noggin
 *   immediately on start so it shows up in the collaborator strip and row
 *   attention right away.
 * - Map `subagent.started` (`workflowRunId`) -> `agentId` so every `noggin_*`
 *   tool call made by the workflow stamps `by: workflow:copilot/<runId>` and
 *   skips main-chat hook pollution.
 * - Persist live status, phases, activity, and captured Markdown output in
 *   `workflowStore` (`~/.noggin/workflows.json`).
 * - Expose pause / resume / cancel / discard / mark-read / send-to-chat controls.
 */
export function createWorkflowSkillRunner({
  getSession,
  workflowHandle,
  workflowStore,
  openNoggin,
  getCurrentSessionId,
  getWorkspacePath,
  logWarning = () => {},
}) {
  let workflowsAvailable = true;
  let sdkManagementCreateAvailable = null;
  let hostCreateSessionAvailable = false;
  // agentId (or toolCallId) -> { runId, collaboratorId, skillName }
  const agentToRun = new Map();
  // runId -> { skillName, collaboratorId, nogginUri, startedAtMs }
  const activeRuns = new Map();
  // runId -> Promise<void> (dedupes background waitForRun loops)
  const watchers = new Map();

  function isSessionOwner(run) {
    const sid = getCurrentSessionId?.();
    return Boolean(sid && run?.sessionId && run.sessionId === sid);
  }

  function decorateRun(run) {
    if (!run) return null;
    return {
      ...run,
      canControl: isSessionOwner(run),
    };
  }

  function listRuns() {
    return workflowStore.readAll().map(decorateRun);
  }

  function canRunWorkflows() {
    return workflowsAvailable;
  }

  function setHostCreateSessionAvailable(available) {
    hostCreateSessionAvailable = Boolean(available);
  }

  function canRunInNewSession() {
    return sdkManagementCreateAvailable === true || hostCreateSessionAvailable === true;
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
    return canRunInNewSession();
  }

  function resolveSubagentCollaborator(agentId) {
    if (!agentId) return null;
    return agentToRun.get(agentId) ?? null;
  }

  function handleSubagentStarted(ev) {
    const runId = typeof ev?.data?.workflowRunId === 'string' ? ev.data.workflowRunId.trim() : '';
    if (!runId) return;
    const meta = activeRuns.get(runId) ?? workflowStore.get(runId);
    const skillName = meta?.skillName ?? ev?.data?.agentDisplayName ?? 'workflow';
    const info = {
      runId,
      collaboratorId: workflowCollaboratorId(runId),
      skillName,
      displayName: meta?.displayName ?? skillName,
    };
    if (typeof ev?.agentId === 'string' && ev.agentId) {
      agentToRun.set(ev.agentId, info);
    }
    if (typeof ev?.data?.toolCallId === 'string' && ev.data.toolCallId) {
      agentToRun.set(ev.data.toolCallId, info);
    }
  }

  async function handleRunUpdated(ev) {
    const runId = typeof ev?.data?.runId === 'string' ? ev.data.runId.trim() : '';
    if (!runId) return;
    const existing = workflowStore.get(runId);
    if (!existing) return;
    try {
      const s = await getSession();
      if (typeof s?.workflow?.getRunDetail !== 'function') return;
      const detail = await s.workflow.getRunDetail(runId);
      if (!detail) return;
      const activePhase = Array.isArray(detail.phases)
        ? [...detail.phases].reverse().find((p) => p?.status === 'running' || p?.title)?.title
        : undefined;
      const latestProgress = Array.isArray(detail.progress) && detail.progress.length > 0
        ? detail.progress[detail.progress.length - 1]?.message
        : undefined;
      await workflowStore.upsert({
        runId,
        status: detail.status ?? existing.status,
        ...(activePhase ? { phase: activePhase } : {}),
        ...(latestProgress ? { latestActivity: latestProgress } : {}),
      });
    } catch {
      // Transient detail reads are best-effort; waitForRun remains authoritative.
    }
  }

  async function noteSubagentToolCall(agentId, activityText) {
    const info = resolveSubagentCollaborator(agentId);
    if (!info || !activityText) return;
    try {
      const existing = workflowStore.get(info.runId);
      if (!existing || TERMINAL_STATUSES.has(existing.status)) return;
      await workflowStore.upsert({
        runId: info.runId,
        latestActivity: activityText,
      });
    } catch { /* best-effort */ }
  }

  async function recordWorkflowCollaborator(nogginUri, { runId, displayName, itemKey, kind = 'read' }) {
    if (!nogginUri || !openNoggin) return;
    try {
      const noggin = await openNoggin(nogginUri, { watch: true });
      if (!noggin || noggin.readOnly) return;
      const at = new Date().toISOString();
      const id = workflowCollaboratorId(runId);
      const validItemKey = itemKey && noggin.findByKey?.(itemKey) ? itemKey : undefined;
      await noggin.transact(() => ({
        ops: [{
          type: 'recordCollaborator',
          id,
          at,
          name: displayName,
          ...(validItemKey ? { attention: { key: validItemKey, kind, at } } : {}),
        }],
      }));
    } catch (error) {
      logWarning(`noggin: couldn't record workflow collaborator: ${error?.message ?? error}`);
    }
  }

  function cleanupAgentsForRun(runId) {
    for (const [agentId, info] of agentToRun) {
      if (info.runId === runId) agentToRun.delete(agentId);
    }
  }

  async function applySettledEnvelope(runId, envelope) {
    const existing = workflowStore.get(runId);
    if (!existing) return null;
    const status = envelope?.status ?? 'error';
    const now = new Date().toISOString();
    const active = activeRuns.get(runId);
    const createdMs = Date.parse(existing.createdAt);
    const durationMs = active?.startedAtMs
      ? Math.max(0, Date.now() - active.startedAtMs)
      : (Number.isFinite(createdMs) ? Math.max(0, Date.now() - createdMs) : undefined);

    const patch = {
      runId,
      status,
      updatedAt: now,
    };
    if (status === 'completed') {
      const output = extractWorkflowOutput(envelope);
      patch.output = output;
      patch.completedAt = now;
      patch.unread = true;
      patch.latestActivity = 'Completed';
      if (durationMs !== undefined) patch.durationMs = durationMs;
    } else if (status === 'error' || status === 'halted') {
      patch.error = extractWorkflowError(envelope) ?? `Workflow ${status}`;
      patch.completedAt = now;
      patch.latestActivity = status === 'halted' ? 'Halted' : 'Failed';
      if (durationMs !== undefined) patch.durationMs = durationMs;
    } else if (status === 'cancelled') {
      patch.completedAt = now;
      patch.latestActivity = 'Cancelled';
      if (durationMs !== undefined) patch.durationMs = durationMs;
    } else if (status === 'paused') {
      patch.latestActivity = 'Paused';
    }

    if (TERMINAL_STATUSES.has(status)) {
      activeRuns.delete(runId);
      cleanupAgentsForRun(runId);
    }

    const updated = await workflowStore.upsert(patch);
    // Refresh lastSeenAt on the noggin collaborator when settling so aging starts from completion.
    if (status === 'completed' || status === 'error' || status === 'halted') {
      void recordWorkflowCollaborator(existing.nogginUri, {
        runId,
        displayName: existing.displayName ?? existing.skillName,
      });
    }
    return decorateRun(updated);
  }

  function watchRunToSettlement(runId) {
    if (watchers.has(runId)) return watchers.get(runId);
    const promise = (async () => {
      try {
        const s = await getSession();
        if (typeof s?.workflow?.waitForRun !== 'function') return;
        const envelope = await s.workflow.waitForRun(runId);
        await applySettledEnvelope(runId, envelope);
      } catch (error) {
        const existing = workflowStore.get(runId);
        if (existing && !TERMINAL_STATUSES.has(existing.status)) {
          await applySettledEnvelope(runId, {
            runId,
            status: 'error',
            error: String(error?.message ?? error),
          });
        }
      } finally {
        watchers.delete(runId);
      }
    })();
    watchers.set(runId, promise);
    return promise;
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

  async function runSkill({
    skill,
    nogginUri,
    itemKey,
    itemLabel,
    extraInstructions = '',
    mode = 'workflow',
  }) {
    const { displayPrompt, prompt } = buildSkillRunPrompt({
      skill,
      nogginUri,
      itemKey,
      itemLabel,
      args: extraInstructions,
      source: 'canvas',
    });
    const s = await getSession();

    const runInChat = async ({ fallback = false, fallbackFrom, fallbackReason } = {}) => {
      await s.send({ prompt, displayPrompt });
      return {
        skillName: skill.name,
        mode: 'chat',
        ...(fallback ? { fallback: true, ...(fallbackFrom ? { fallbackFrom } : {}), fallbackReason } : {}),
      };
    };

    if (mode === 'chat') {
      return runInChat();
    }

    if (mode === 'session') {
      if (sdkManagementCreateAvailable === null) {
        await probeNewSessionCapability();
      }
      const resolvedTitle = itemKey ? await resolveTargetItemTitle(nogginUri, itemKey, itemLabel) : '';
      const sessionTitle = buildNewSessionTitle({ skillName: skill.name, itemTitle: resolvedTitle });

      if (sdkManagementCreateAvailable === true && typeof s?.rpc?.management?.create === 'function') {
        try {
          const cwd = typeof getWorkspacePath === 'function' ? await getWorkspacePath().catch(() => null) : null;
          const created = await s.rpc.management.create({
            prompt,
            name: sessionTitle,
            ...(typeof cwd === 'string' && cwd.trim() ? { cwd: cwd.trim() } : {}),
          });
          return {
            skillName: skill.name,
            mode: 'session',
            backend: 'sdk',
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

      if (hostCreateSessionAvailable && typeof s?.rpc?.tools?.execute === 'function') {
        try {
          const result = await s.rpc.tools.execute({
            name: 'create_session',
            arguments: {
              title: sessionTitle,
              prompt,
              relationship: 'currentSession',
            },
          });
          if (typeof result !== 'string' && result?.resultType && result.resultType !== 'success') {
            const msg = String(result.error || result.textResultForLlm || 'Could not create a new session.');
            const err = new Error(msg);
            if (isNewSessionUnavailableError(err)) {
              hostCreateSessionAvailable = false;
              logWarning(`noggin: host create_session unavailable: ${msg}`);
            } else {
              throw err;
            }
          } else {
            const raw = typeof result === 'string' ? result : result?.textResultForLlm;
            let sessionId;
            if (typeof raw === 'string' && raw.trim().startsWith('{')) {
              try {
                const parsed = JSON.parse(raw);
                sessionId = parsed?.sessionId ?? parsed?.session ?? parsed?.openLink;
              } catch { /* ignore non-JSON tool result */ }
            }
            return {
              skillName: skill.name,
              mode: 'session',
              backend: 'vscode',
              ...(typeof sessionId === 'string' && sessionId ? { sessionId } : {}),
            };
          }
        } catch (error) {
          if (isNewSessionUnavailableError(error)) {
            hostCreateSessionAvailable = false;
            logWarning(`noggin: host create_session unavailable: ${error?.message ?? error}`);
          } else {
            throw error;
          }
        }
      }

      return runInChat({
        fallback: true,
        fallbackFrom: 'session',
        fallbackReason: 'New-session execution is unavailable in this host; running in attached chat instead.',
      });
    }

    if (!workflowsAvailable || !workflowHandle || typeof s?.workflow?.start !== 'function') {
      workflowsAvailable = false;
      return runInChat({
        fallback: true,
        fallbackFrom: 'workflow',
        fallbackReason: 'Workflow execution is unavailable in this session; running in attached chat instead.',
      });
    }

    let admitted;
    try {
      admitted = await s.workflow.start(workflowHandle, {
        args: {
          skillName: skill.name,
          prompt,
          ...(nogginUri ? { nogginUri } : {}),
          ...(itemKey ? { itemKey } : {}),
          ...(itemLabel ? { itemLabel } : {}),
        },
        notifyOnComplete: false,
        logPhaseNames: false,
      });
    } catch (error) {
      if (isWorkflowUnavailableError(error)) {
        workflowsAvailable = false;
        logWarning(`noggin: Dynamic Workflows unavailable, falling back to attached chat: ${error?.message ?? error}`);
        return runInChat({
          fallback: true,
          fallbackFrom: 'workflow',
          fallbackReason: 'Workflow execution is unavailable in this session; running in attached chat instead.',
        });
      }
      throw error;
    }

    const runId = admitted.runId;
    const collaboratorId = workflowCollaboratorId(runId);
    const now = new Date().toISOString();
    const sessionId = getCurrentSessionId?.() ?? s.sessionId;

    // Derive a disambiguated collaborator display name (`<skill>` or `<skill>: <itemTitle>`,
    // auto-numbered `#2`, `#3`, ... on collision with existing collaborators/runs on this noggin).
    const existingNames = [];
    let resolvedItemTitle = stripOutlinePathPrefix(itemLabel);
    if (nogginUri) {
      const targetKey = normalizeWorkflowUri(nogginUri);
      for (const existingRun of workflowStore.readAll()) {
        if (normalizeWorkflowUri(existingRun.nogginUri) === targetKey) {
          existingNames.push(existingRun.displayName ?? existingRun.skillName);
        }
      }
      if (openNoggin) {
        try {
          const noggin = await openNoggin(nogginUri, { watch: true });
          if (noggin) {
            if (Array.isArray(noggin.collaborators)) {
              for (const c of noggin.collaborators) {
                if (c?.name) existingNames.push(c.name);
              }
            }
            if (itemKey) {
              const found = noggin.findByKey?.(itemKey);
              if (found && 'title' in found && typeof found.title === 'string' && found.title.trim()) {
                resolvedItemTitle = found.title.trim();
              }
            }
          }
        } catch { /* best-effort lookup */ }
      }
    }
    const displayName = buildWorkflowDisplayName({
      skillName: skill.name,
      itemTitle: itemKey ? resolvedItemTitle : '',
      existingNames,
    });

    activeRuns.set(runId, {
      skillName: skill.name,
      displayName,
      collaboratorId,
      nogginUri: nogginUri ?? '',
      startedAtMs: Date.now(),
    });

    const record = await workflowStore.upsert({
      runId,
      collaboratorId,
      nogginUri: nogginUri ?? '',
      skillName: skill.name,
      displayName,
      ...(itemKey ? { itemKey } : {}),
      ...(itemLabel ? { itemLabel } : {}),
      ...(extraInstructions?.trim() ? { extraInstructions: extraInstructions.trim() } : {}),
      ...(sessionId ? { sessionId } : {}),
      status: admitted.status === 'pending' ? 'running' : (admitted.status ?? 'running'),
      phase: 'Running skill',
      latestActivity: 'Starting…',
      createdAt: now,
      updatedAt: now,
      unread: false,
    });

    // Register collaborator immediately on the target noggin so it appears right away.
    await recordWorkflowCollaborator(nogginUri, {
      runId,
      displayName,
      itemKey,
      kind: 'read',
    });

    if (TERMINAL_STATUSES.has(admitted.status)) {
      const settled = await applySettledEnvelope(runId, admitted);
      return { skillName: skill.name, mode: 'workflow', run: settled ?? decorateRun(record) };
    }

    void watchRunToSettlement(runId);
    return { skillName: skill.name, mode: 'workflow', run: decorateRun(record) };
  }

  async function pauseRun(runId) {
    const existing = workflowStore.get(runId);
    if (!existing) throw Object.assign(new Error(`Unknown workflow run '${runId}'`), { status: 404 });
    if (!isSessionOwner(existing)) {
      throw Object.assign(new Error('Only the session that started this workflow can pause it.'), { status: 403 });
    }
    const s = await getSession();
    const envelope = await s.workflow.pause(runId);
    return applySettledEnvelope(runId, envelope);
  }

  async function resumeRun(runId) {
    const existing = workflowStore.get(runId);
    if (!existing) throw Object.assign(new Error(`Unknown workflow run '${runId}'`), { status: 404 });
    if (!isSessionOwner(existing)) {
      throw Object.assign(new Error('Only the session that started this workflow can resume it.'), { status: 403 });
    }
    const s = await getSession();
    const updated = await workflowStore.upsert({
      runId,
      status: 'running',
      latestActivity: 'Resuming…',
    });
    activeRuns.set(runId, {
      skillName: existing.skillName,
      displayName: existing.displayName ?? existing.skillName,
      collaboratorId: existing.collaboratorId,
      nogginUri: existing.nogginUri,
      startedAtMs: Date.now(),
    });
    // `session.workflow.resume` awaits completion of the resumed attempt; run it in
    // the background so the canvas control responds immediately and updates via SSE.
    void Promise.resolve()
      .then(() => s.workflow.resume(runId, { notifyOnComplete: false, logPhaseNames: false }))
      .then((envelope) => applySettledEnvelope(runId, envelope))
      .catch((error) => applySettledEnvelope(runId, {
        runId,
        status: 'error',
        error: String(error?.message ?? error),
      }));
    return decorateRun(updated);
  }

  async function cancelRun(runId) {
    const existing = workflowStore.get(runId);
    if (!existing) throw Object.assign(new Error(`Unknown workflow run '${runId}'`), { status: 404 });
    if (!isSessionOwner(existing)) {
      throw Object.assign(new Error('Only the session that started this workflow can cancel it.'), { status: 403 });
    }
    const s = await getSession();
    const envelope = await s.workflow.cancel(runId);
    return applySettledEnvelope(runId, envelope);
  }

  async function archiveRun(runId, archived = true) {
    const existing = workflowStore.get(runId);
    let extraPatch;
    if (archived) {
      if (existing && !TERMINAL_STATUSES.has(existing.status)) {
        if (isSessionOwner(existing)) {
          try {
            const s = await getSession();
            await s.workflow?.cancel?.(runId);
          } catch { /* best-effort cancel before archive */ }
        }
        extraPatch = { status: 'cancelled' };
      }
      activeRuns.delete(runId);
      cleanupAgentsForRun(runId);
    }
    const updated = await workflowStore.setArchived(runId, archived, extraPatch);
    if (existing?.nogginUri && openNoggin) {
      try {
        const noggin = await openNoggin(existing.nogginUri, { watch: true });
        if (noggin && !noggin.readOnly) {
          await noggin.archiveCollaborator({ id: existing.collaboratorId, archived });
        }
      } catch (error) {
        logWarning(`noggin: couldn't ${archived ? 'archive' : 'restore'} workflow collaborator: ${error?.message ?? error}`);
      }
    }
    return updated ? decorateRun(updated) : null;
  }

  async function markRead(runId) {
    const updated = await workflowStore.markRead(runId);
    return decorateRun(updated);
  }

  async function sendToChat(runId) {
    const existing = workflowStore.get(runId);
    if (!existing) throw Object.assign(new Error(`Unknown workflow run '${runId}'`), { status: 404 });
    const s = await getSession();
    const { displayPrompt, prompt } = buildSendOutputToChatPrompt(existing);
    await s.send({ prompt, displayPrompt });
    return { ok: true, runId };
  }

  /** Reconcile any active runs belonging to this session after an extension reload. */
  async function syncActiveRuns() {
    const sid = getCurrentSessionId?.();
    if (!sid) return;
    let s;
    try { s = await getSession(); } catch { return; }
    if (typeof s?.workflow?.getRun !== 'function') return;
    for (const run of workflowStore.readAll()) {
      if (run.sessionId !== sid || TERMINAL_STATUSES.has(run.status)) continue;
      try {
        const envelope = await s.workflow.getRun(run.runId);
        if (TERMINAL_STATUSES.has(envelope.status) || envelope.status === 'paused') {
          await applySettledEnvelope(run.runId, envelope);
        } else {
          activeRuns.set(run.runId, {
            skillName: run.skillName,
            displayName: run.displayName ?? run.skillName,
            collaboratorId: run.collaboratorId,
            nogginUri: run.nogginUri,
            startedAtMs: Date.parse(run.createdAt) || Date.now(),
          });
          void watchRunToSettlement(run.runId);
        }
      } catch { /* run may belong to a pruned session */ }
    }
  }

  return {
    canRunWorkflows,
    canRunInNewSession,
    setHostCreateSessionAvailable,
    probeNewSessionCapability,
    listRuns,
    runSkill,
    pauseRun,
    resumeRun,
    cancelRun,
    archiveRun,
    markRead,
    sendToChat,
    handleSubagentStarted,
    handleRunUpdated,
    resolveSubagentCollaborator,
    noteSubagentToolCall,
    syncActiveRuns,
  };
}
