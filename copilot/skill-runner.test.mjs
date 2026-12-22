import { describe, expect, it, vi } from 'vitest';

import {
  buildItemSessionTitle,
  buildNewSessionTitle,
  createSkillRunner,
  isNewSessionUnavailableError,
  stripOutlinePathPrefix,
} from './skill-runner.mjs';

const SAMPLE_SKILL = {
  name: 'plan',
  description: 'Review existing context and build out the plan in the noggin.',
  scope: 'item',
  layer: 'builtin',
  body: '### Steps\n1. Read item.\n2. Build plan.',
};

describe('skill-runner helpers', () => {
  it('strips outline path prefixes and formats concise session titles', () => {
    expect(stripOutlinePathPrefix('33.4.1 Workflow execution')).toBe('Workflow execution');
    expect(buildNewSessionTitle({ skillName: 'status', itemTitle: '' })).toBe('status');
    expect(buildNewSessionTitle({ skillName: 'plan', itemTitle: 'Skills UX' })).toBe('plan: Skills UX');
    expect(buildNewSessionTitle({
      skillName: 'plan',
      itemTitle: 'A very long item title that exceeds the forty character display limit',
    })).toBe('plan: A very long item title that exceeds the…');
    expect(buildItemSessionTitle({ itemTitle: '' })).toBe('New noggin session');
    expect(buildItemSessionTitle({ itemTitle: 'Skills UX' })).toBe('Skills UX');
  });

  it('recognizes unavailable session-creation errors', () => {
    expect(isNewSessionUnavailableError({ code: -32601, message: 'Method not found' })).toBe(true);
    expect(isNewSessionUnavailableError(new Error('Unknown tool create_session'))).toBe(true);
    expect(isNewSessionUnavailableError(new Error('This session management tool is disabled'))).toBe(true);
    expect(isNewSessionUnavailableError(new Error('network timeout'))).toBe(false);
  });
});

describe('createSkillRunner', () => {
  it('runs in current session via session.send', async () => {
    const send = vi.fn(async () => {});
    const runner = createSkillRunner({
      getSession: async () => ({ send }),
    });

    const result = await runner.runSkill({
      skill: SAMPLE_SKILL,
      nogginUri: 'file:///C:/repo/.noggin.yaml',
      itemKey: 'i-1',
      itemLabel: '33.11 Skills UX',
      mode: 'chat',
    });

    expect(result).toEqual({ skillName: 'plan', mode: 'chat' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].prompt).toContain('33.11 Skills UX');
  });

  it('runs in a nested session via host create_session with relationship: currentSession', async () => {
    const execute = vi.fn(async () => ({
      resultType: 'success',
      textResultForLlm: JSON.stringify({ openLink: 'agent-host-session://s1?chat=c2' }),
    }));
    const send = vi.fn(async () => {});
    const runner = createSkillRunner({
      getSession: async () => ({ send, rpc: { tools: { execute } } }),
      openNoggin: async () => ({ findByKey: () => ({ title: 'Skills UX' }) }),
    });
    runner.setHostCreateSessionAvailable(true);

    expect(runner.canRunInNestedSession()).toBe(true);
    expect(runner.canStartNewSession()).toBe(true);

    const result = await runner.runSkill({
      skill: SAMPLE_SKILL,
      nogginUri: 'file:///C:/repo/.noggin.yaml',
      itemKey: 'i-1',
      itemLabel: '33.11 Skills UX',
      mode: 'nested',
    });

    expect(result).toEqual({
      skillName: 'plan',
      mode: 'nested',
      backend: 'vscode',
      sessionTitle: 'plan: Skills UX',
      sessionId: 'agent-host-session://s1?chat=c2',
      openLink: 'agent-host-session://s1?chat=c2',
    });
    expect(execute).toHaveBeenCalledWith({
      name: 'create_session',
      arguments: {
        title: 'plan: Skills UX',
        prompt: expect.stringContaining('<noggin_execution mode="nested">'),
        relationship: 'currentSession',
      },
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('starts a standalone new top-level session for an item via host create_session with relationship: independent and project workspace', async () => {
    const execute = vi.fn(async () => ({
      resultType: 'success',
      textResultForLlm: JSON.stringify({ session: 'ahp-session:/top-2', openLink: 'agent-host-session://top-2' }),
    }));
    const runner = createSkillRunner({
      getSession: async () => ({ send: vi.fn(), rpc: { tools: { execute } } }),
      getProjectPath: () => 'C:\\repos\\noggin',
      getWorkspacePath: async () => 'C:\\repos\\noggin-wt',
    });
    runner.setHostCreateSessionAvailable(true);

    const result = await runner.startItemSession({
      nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
      itemKey: 'i-1',
      itemLabel: '33.11 Skills UX',
    });

    expect(result).toEqual({
      backend: 'vscode',
      sessionTitle: 'Skills UX',
      sessionId: 'ahp-session:/top-2',
      openLink: 'agent-host-session://top-2',
    });
    expect(execute).toHaveBeenCalledWith({
      name: 'create_session',
      arguments: {
        title: 'Skills UX',
        prompt: expect.stringContaining('Do not edit files or change noggin state yet.'),
        relationship: 'independent',
        workspace: 'C:\\repos\\noggin',
      },
    });
  });

  it('uses SDK session.rpc.management.create for startItemSession when host create_session is absent', async () => {
    const configure = vi.fn(async () => ({ enabled: true, create: true }));
    const create = vi.fn(async () => ({ sessionId: 'sdk-sess-9' }));
    const runner = createSkillRunner({
      getSession: async () => ({
        send: vi.fn(),
        rpc: { management: { configure, create } },
      }),
      getWorkspacePath: async () => 'C:\\repos\\noggin',
    });

    expect(await runner.probeNewSessionCapability()).toBe(true);
    expect(runner.canRunInNestedSession()).toBe(false);
    expect(runner.canStartNewSession()).toBe(true);

    const result = await runner.startItemSession({
      nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
      itemKey: 'i-1',
      itemLabel: '33.11 Skills UX',
    });

    expect(result).toEqual({
      backend: 'sdk',
      sessionTitle: 'Skills UX',
      sessionId: 'sdk-sess-9',
    });
    expect(create).toHaveBeenCalledWith({
      name: 'Skills UX',
      prompt: expect.stringContaining('noggin_show'),
      cwd: 'C:\\repos\\noggin',
    });
  });

  it('falls back cleanly to current session when nested session creation is unavailable', async () => {
    const send = vi.fn(async () => {});
    const runner = createSkillRunner({
      getSession: async () => ({ send }),
    });

    const nestedFallback = await runner.runSkill({
      skill: SAMPLE_SKILL,
      nogginUri: 'file:///C:/repo/.noggin.yaml',
      mode: 'nested',
    });
    expect(nestedFallback).toMatchObject({
      skillName: 'plan',
      mode: 'chat',
      fallback: true,
      fallbackFrom: 'nested',
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].prompt).toContain('<noggin_execution mode="chat">');
  });
});
