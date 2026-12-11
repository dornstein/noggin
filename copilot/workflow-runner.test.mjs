import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { openMemoryNoggin } from '../engine/providers/memory.mjs';
import { BUILTIN_SKILLS } from '../engine/skills.mjs';
import { openWorkflowStore } from './workflow-store.mjs';
import {
  buildWorkflowDisplayName,
  createSkillWorkflowDefinition,
  createWorkflowSkillRunner,
  isWorkflowUnavailableError,
  stripOutlinePathPrefix,
  workflowCollaboratorId,
} from './workflow-runner.mjs';

const statusSkill = BUILTIN_SKILLS.find((s) => s.name === 'status');

describe('openWorkflowStore', () => {
  it('persists, updates, marks read, and removes workflow runs atomically', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-wf-store-'));
    const filePath = path.join(tmp, 'workflows.json');
    const store = openWorkflowStore({ filePath });
    try {
      expect(store.readAll()).toEqual([]);

      const inserted = await store.upsert({
        runId: 'wf-1',
        nogginUri: 'file:///C:/repo/.noggin.yaml',
        skillName: 'progress-report',
        status: 'running',
        sessionId: 'sess-1',
      });
      expect(inserted.collaboratorId).toBe('workflow:copilot/wf-1');

      const completed = await store.upsert({
        runId: 'wf-1',
        status: 'completed',
        output: '# Report\nAll good.',
        unread: true,
      });
      expect(completed.unread).toBe(true);
      expect(completed.output).toContain('# Report');

      // Re-open fresh handle from disk to verify persistence.
      const store2 = openWorkflowStore({ filePath });
      expect(store2.get('wf-1')?.output).toBe('# Report\nAll good.');

      const read = await store.markRead('wf-1');
      expect(read?.unread).toBe(false);
      expect(store2.get('wf-1')?.unread).toBe(false);

      expect(await store.remove('wf-1')).toBe(true);
      expect(store.readAll()).toEqual([]);
      store2.dispose();
    } finally {
      store.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('createWorkflowSkillRunner', () => {
  it('runs a skill as a Dynamic Workflow, registers collaborator, attributes subagent, and captures Markdown output', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-wf-runner-'));
    const store = openWorkflowStore({ filePath: path.join(tmp, 'workflows.json') });
    const noggin = await openMemoryNoggin();
    const itemKey = (await noggin.add({ by: 'user', title: 'Track workflow' })).targetKey;
    const nogginUri = 'memory://test';

    let settleWait;
    const waitPromise = new Promise((resolve) => { settleWait = resolve; });
    const fakeSession = {
      sessionId: 'sess-1',
      send: vi.fn(async () => {}),
      workflow: {
        start: vi.fn(async () => ({ runId: 'run-42', status: 'running' })),
        waitForRun: vi.fn(() => waitPromise),
        pause: vi.fn(async (id) => ({ runId: id, status: 'paused' })),
        resume: vi.fn(async (id) => ({ runId: id, status: 'completed', result: { markdown: 'Resumed done' } })),
        cancel: vi.fn(async (id) => ({ runId: id, status: 'cancelled' })),
        getRunDetail: vi.fn(async () => ({
          runId: 'run-42',
          status: 'running',
          phases: [{ title: 'Running skill', status: 'running' }],
          progress: [{ message: 'Summarizing 3 items' }],
        })),
      },
    };

    const defineWorkflow = vi.fn((def) => ({ meta: def.meta, _def: def }));
    const workflowHandle = createSkillWorkflowDefinition(defineWorkflow);
    const runner = createWorkflowSkillRunner({
      getSession: async () => fakeSession,
      workflowHandle,
      workflowStore: store,
      openNoggin: async () => noggin,
      getCurrentSessionId: () => 'sess-1',
    });

    try {
      const started = await runner.runSkill({
        skill: statusSkill,
        nogginUri,
        itemKey,
        itemLabel: '1 Track workflow',
        extraInstructions: 'Keep it brief',
        mode: 'workflow',
      });

      expect(started.mode).toBe('workflow');
      expect(started.run.runId).toBe('run-42');
      expect(started.run.status).toBe('running');
      expect(started.run.canControl).toBe(true);
      expect(fakeSession.send).not.toHaveBeenCalled();

      // Immediate collaborator registration on the noggin with item-scoped displayName & attention (icon derived by UI).
      const collab = noggin.collaborators.find((c) => c.id === workflowCollaboratorId('run-42'));
      expect(collab).toBeDefined();
      expect('icon' in collab).toBe(false);
      expect(collab.name).toBe('status: Track workflow');
      expect(collab.attention?.key).toBe(itemKey);

      // Subagent startup maps agentId -> workflow collaborator with disambiguated displayName.
      runner.handleSubagentStarted({
        agentId: 'sub-99',
        data: { workflowRunId: 'run-42', toolCallId: 'tc-99' },
      });
      expect(runner.resolveSubagentCollaborator('sub-99')).toEqual({
        runId: 'run-42',
        collaboratorId: 'workflow:copilot/run-42',
        skillName: 'status',
        displayName: 'status: Track workflow',
      });
      expect(runner.resolveSubagentCollaborator('tc-99')?.runId).toBe('run-42');

      // Run update refreshes live activity.
      await runner.handleRunUpdated({ data: { runId: 'run-42', revision: 2 } });
      expect(store.get('run-42')?.latestActivity).toBe('Summarizing 3 items');

      // Settling captures Markdown output, marks unread, and clears subagent map.
      settleWait({ runId: 'run-42', status: 'completed', result: { markdown: '## Summary\n- Shipped 33.4' } });
      await new Promise((r) => setTimeout(r, 20));
      const settled = store.get('run-42');
      expect(settled?.status).toBe('completed');
      expect(settled?.output).toBe('## Summary\n- Shipped 33.4');
      expect(settled?.unread).toBe(true);
      expect(runner.resolveSubagentCollaborator('sub-99')).toBeNull();

      // Send to chat posts captured output into attached chat.
      await runner.sendToChat('run-42');
      expect(fakeSession.send).toHaveBeenCalledTimes(1);
      expect(fakeSession.send.mock.calls[0][0].prompt).toContain('## Summary\n- Shipped 33.4');

      // Archive keeps run + output in store (clearing unread) and archives collaborator on the noggin.
      const archivedRun = await runner.archiveRun('run-42', true);
      expect(archivedRun?.archived).toBe(true);
      expect(store.get('run-42')?.archived).toBe(true);
      expect(store.get('run-42')?.unread).toBe(false);
      expect(store.get('run-42')?.output).toBe('## Summary\n- Shipped 33.4');
      expect(noggin.collaborators.find((c) => c.id === 'workflow:copilot/run-42')?.archived).toBe(true);

      // Restore clears archived on both store run and noggin collaborator.
      const restoredRun = await runner.archiveRun('run-42', false);
      expect(restoredRun?.archived).toBeUndefined();
      expect(store.get('run-42')?.archived).toBeUndefined();
      expect(noggin.collaborators.find((c) => c.id === 'workflow:copilot/run-42')?.archived).toBeUndefined();
    } finally {
      store.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('falls back transparently to session.send when Dynamic Workflows are unavailable', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-wf-fallback-'));
    const store = openWorkflowStore({ filePath: path.join(tmp, 'workflows.json') });
    const unavailErr = Object.assign(new Error('dynamic_workflows_unavailable'), {
      code: 'dynamic_workflows_unavailable',
    });
    expect(isWorkflowUnavailableError(unavailErr)).toBe(true);

    const fakeSession = {
      sessionId: 'sess-2',
      send: vi.fn(async () => {}),
      workflow: {
        start: vi.fn(async () => { throw unavailErr; }),
      },
    };

    const runner = createWorkflowSkillRunner({
      getSession: async () => fakeSession,
      workflowHandle: { meta: { name: 'noggin-skill-run' } },
      workflowStore: store,
      getCurrentSessionId: () => 'sess-2',
    });

    try {
      expect(runner.canRunWorkflows()).toBe(true);
      const res = await runner.runSkill({
        skill: statusSkill,
        nogginUri: 'file:///C:/repo/.noggin.yaml',
        mode: 'workflow',
      });
      expect(res.mode).toBe('chat');
      expect(res.fallback).toBe(true);
      expect(res.fallbackReason).toContain('attached chat');
      expect(runner.canRunWorkflows()).toBe(false);
      expect(fakeSession.send).toHaveBeenCalledTimes(1);
    } finally {
      store.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('supports chat mode directly and enforces session ownership for pause/cancel', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-wf-owner-'));
    const store = openWorkflowStore({ filePath: path.join(tmp, 'workflows.json') });
    await store.upsert({
      runId: 'other-run',
      nogginUri: 'file:///C:/repo/.noggin.yaml',
      skillName: 'status',
      status: 'running',
      sessionId: 'other-session',
    });

    const fakeSession = {
      sessionId: 'my-session',
      send: vi.fn(async () => {}),
      workflow: { pause: vi.fn(), cancel: vi.fn() },
    };

    const runner = createWorkflowSkillRunner({
      getSession: async () => fakeSession,
      workflowHandle: { meta: { name: 'noggin-skill-run' } },
      workflowStore: store,
      getCurrentSessionId: () => 'my-session',
    });

    try {
      const chatRes = await runner.runSkill({
        skill: statusSkill,
        nogginUri: 'file:///C:/repo/.noggin.yaml',
        extraInstructions: 'Executive tone',
        mode: 'chat',
      });
      expect(chatRes.mode).toBe('chat');
      expect(fakeSession.send.mock.calls[0][0].prompt).toContain('Executive tone');

      expect(runner.listRuns()[0].canControl).toBe(false);
      await expect(runner.pauseRun('other-run')).rejects.toThrow(/Only the session/);
      await expect(runner.cancelRun('other-run')).rejects.toThrow(/Only the session/);
    } finally {
      store.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('builds disambiguated display names for whole-noggin, item-scoped, and repeated runs', () => {
    expect(stripOutlinePathPrefix('33.4.1 Birthday Party')).toBe('Birthday Party');
    expect(stripOutlinePathPrefix('Birthday Party')).toBe('Birthday Party');

    // Whole-noggin + auto-numbering on collision.
    expect(buildWorkflowDisplayName({ skillName: 'progress-report', existingNames: [] }))
      .toBe('progress-report');
    expect(buildWorkflowDisplayName({ skillName: 'progress-report', existingNames: ['progress-report'] }))
      .toBe('progress-report #2');
    expect(buildWorkflowDisplayName({
      skillName: 'progress-report',
      existingNames: ['progress-report', 'progress-report #2'],
    })).toBe('progress-report #3');
    // Removing #1 while #2 remains still advances to #3 (never goes backward).
    expect(buildWorkflowDisplayName({
      skillName: 'progress-report',
      existingNames: ['progress-report #2'],
    })).toBe('progress-report #3');

    // Item-scoped includes target item title and disambiguates repeats independently per target.
    expect(buildWorkflowDisplayName({
      skillName: 'decompose',
      itemTitle: 'Birthday Party',
      existingNames: ['decompose: Other branch'],
    })).toBe('decompose: Birthday Party');
    expect(buildWorkflowDisplayName({
      skillName: 'decompose',
      itemTitle: 'Birthday Party',
      existingNames: ['decompose: Birthday Party'],
    })).toBe('decompose: Birthday Party #2');

    // Long item titles clip cleanly.
    const clipped = buildWorkflowDisplayName({
      skillName: 'decompose',
      itemTitle: 'A very long item title that exceeds forty characters comfortably',
    });
    expect(clipped.startsWith('decompose: ')).toBe(true);
    expect(clipped.endsWith('…')).toBe(true);
  });

  it('runs a skill in a new session via SDK session.rpc.management.create when enabled', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-wf-sdk-sess-'));
    const store = openWorkflowStore({ filePath: path.join(tmp, 'workflows.json') });
    const fakeSession = {
      sessionId: 'sess-root',
      send: vi.fn(async () => {}),
      rpc: {
        management: {
          configure: vi.fn(async () => ({ enabled: true, create: true, list: true, message: true, close: true })),
          create: vi.fn(async () => ({ sessionId: 'sess-child-1' })),
        },
        tools: { execute: vi.fn() },
      },
    };
    const runner = createWorkflowSkillRunner({
      getSession: async () => fakeSession,
      workflowHandle: null,
      workflowStore: store,
      getWorkspacePath: async () => 'C:\\repos\\noggin',
    });
    try {
      expect(await runner.probeNewSessionCapability()).toBe(true);
      expect(runner.canRunInNewSession()).toBe(true);

      const res = await runner.runSkill({
        skill: statusSkill,
        nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
        itemKey: 'i-1',
        itemLabel: '33 Birthday Party',
        mode: 'session',
      });
      expect(res).toEqual({
        skillName: 'status',
        mode: 'session',
        backend: 'sdk',
        sessionId: 'sess-child-1',
      });
      expect(fakeSession.rpc.management.create).toHaveBeenCalledWith({
        prompt: expect.stringContaining('status'),
        name: 'status: Birthday Party',
        cwd: 'C:\\repos\\noggin',
      });
      expect(fakeSession.rpc.tools.execute).not.toHaveBeenCalled();
    } finally {
      store.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('falls back from unavailable SDK management.create to VS Code create_session (nested) and then attached chat', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-wf-vsc-sess-'));
    const store = openWorkflowStore({ filePath: path.join(tmp, 'workflows.json') });
    const execute = vi.fn(async () => ({
      resultType: 'success',
      textResultForLlm: JSON.stringify({ openLink: 'agent-host-session://ahp-session/root?chat=nested-1' }),
    }));
    const fakeSession = {
      sessionId: 'sess-root',
      send: vi.fn(async () => {}),
      rpc: {
        management: {
          configure: vi.fn(async () => ({ enabled: true, create: true })),
          create: vi.fn(async () => { throw new Error('No host creation handler registered'); }),
        },
        tools: { execute },
      },
    };
    const runner = createWorkflowSkillRunner({
      getSession: async () => fakeSession,
      workflowHandle: null,
      workflowStore: store,
    });
    try {
      runner.setHostCreateSessionAvailable(true);
      await runner.probeNewSessionCapability();

      const res = await runner.runSkill({
        skill: statusSkill,
        nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
        mode: 'session',
      });
      expect(res).toEqual({
        skillName: 'status',
        mode: 'session',
        backend: 'vscode',
        sessionId: 'agent-host-session://ahp-session/root?chat=nested-1',
      });
      expect(execute).toHaveBeenCalledWith({
        name: 'create_session',
        arguments: {
          title: 'status',
          prompt: expect.stringContaining('status'),
          relationship: 'currentSession',
        },
      });
      // Non-unavailability errors (e.g. user cancelled approval) surface directly without falling back to chat.
      execute.mockResolvedValueOnce({ resultType: 'failure', error: 'User declined tool approval' });
      await expect(runner.runSkill({
        skill: statusSkill,
        nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
        mode: 'session',
      })).rejects.toThrow('User declined tool approval');
      expect(fakeSession.send).not.toHaveBeenCalled();

      // If VS Code create_session is also unavailable, falls back to attached chat with fallbackFrom: 'session'.
      execute.mockResolvedValueOnce({ resultType: 'failure', error: 'Unknown tool: create_session' });
      const fallbackRes = await runner.runSkill({
        skill: statusSkill,
        nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
        mode: 'session',
      });
      expect(fallbackRes.mode).toBe('chat');
      expect(fallbackRes.fallback).toBe(true);
      expect(fallbackRes.fallbackFrom).toBe('session');
      expect(runner.canRunInNewSession()).toBe(false);
      expect(fakeSession.send).toHaveBeenCalledTimes(1);
    } finally {
      store.dispose();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
