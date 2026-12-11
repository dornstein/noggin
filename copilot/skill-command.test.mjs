import { resolveSkills } from '../engine/skills.mjs';
import {
  buildSkillRunPrompt,
  createSkillCommandHandler,
  parseSkillCommandArgs,
} from './skill-command.mjs';

describe('parseSkillCommandArgs', () => {
  it('routes empty input to pick, list/help/? to list, and skill names with optional args to run', () => {
    expect(parseSkillCommandArgs('')).toEqual({ action: 'pick' });
    expect(parseSkillCommandArgs('   ')).toEqual({ action: 'pick' });
    expect(parseSkillCommandArgs('list')).toEqual({ action: 'list' });
    expect(parseSkillCommandArgs('HELP')).toEqual({ action: 'list' });
    expect(parseSkillCommandArgs('?')).toEqual({ action: 'list' });
    expect(parseSkillCommandArgs('status')).toEqual({
      action: 'run', skillName: 'status', args: '',
    });
    expect(parseSkillCommandArgs('plan 33.2 focus on testing')).toEqual({
      action: 'run', skillName: 'plan', args: '33.2 focus on testing',
    });
  });
});

describe('buildSkillRunPrompt', () => {
  it('produces a clean displayPrompt and embeds target URI, args, and full recipe in prompt', () => {
    const skill = resolveSkills().find((s) => s.name === 'status');
    const result = buildSkillRunPrompt({
      skill,
      nogginUri: 'file:///c:/repo/.noggin.yaml',
      args: 'last 24h',
      source: 'command',
    });
    expect(result.displayPrompt).toBe('/noggin-skill status last 24h');
    expect(result.prompt).toContain('Target noggin URI: file:///c:/repo/.noggin.yaml');
    expect(result.prompt).toContain('User arguments: last 24h');
    expect(result.prompt).toContain('<noggin_skill name="status" layer="builtin" scope="both">');
    expect(result.prompt).toContain(skill.body);
  });

  it('includes item key and canvas displayPrompt when triggered on a specific item', () => {
    const skill = resolveSkills().find((s) => s.name === 'plan');
    const result = buildSkillRunPrompt({
      skill,
      nogginUri: 'file:///c:/repo/.noggin.yaml',
      itemKey: 'i-123',
      itemLabel: '33.2 Increment 1',
      source: 'canvas',
    });
    expect(result.displayPrompt).toBe('Run noggin skill `plan` on 33.2 Increment 1');
    expect(result.prompt).toContain('Target item key: `i-123` (33.2 Increment 1)');
  });
});

describe('createSkillCommandHandler', () => {
  function setup({ selectSkill, nogginUri = 'file:///c:/repo/.noggin.yaml' } = {}) {
    const sent = [];
    const logs = [];
    const handler = createSkillCommandHandler({
      getSkills: async () => resolveSkills(),
      getActiveNogginUri: async () => nogginUri,
      selectSkill,
      sendPrompt: (p) => { sent.push(p); },
      log: (msg, opts) => { logs.push({ msg, opts }); },
    });
    return { handler, sent, logs };
  }

  it('dispatches a known skill with arguments', async () => {
    const { handler, sent, logs } = setup();
    await handler({ args: 'status this week' });
    expect(logs).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(sent[0].displayPrompt).toBe('/noggin-skill status this week');
    expect(sent[0].prompt).toContain('User arguments: this week');
  });

  it('logs a warning with available skills when given an unknown skill name', async () => {
    const { handler, sent, logs } = setup();
    await handler({ args: 'nonexistent' });
    expect(sent).toEqual([]);
    expect(logs).toHaveLength(1);
    expect(logs[0].opts?.level).toBe('warning');
    expect(logs[0].msg).toContain("Unknown noggin skill 'nonexistent'");
    expect(logs[0].msg).toContain('status');
    expect(logs[0].msg).toContain('plan');
    expect(logs[0].msg).toContain('build');
    expect(logs[0].msg).toContain('validate');
    expect(logs[0].msg).toContain('close');
    expect(logs[0].msg).toContain('explain');
  });

  it('lists skills on `list` without prompting', async () => {
    const { handler, sent, logs } = setup({ selectSkill: async () => 'plan' });
    await handler({ args: 'list' });
    expect(sent).toEqual([]);
    expect(logs).toHaveLength(1);
    expect(logs[0].opts?.level).toBe('info');
    expect(logs[0].msg).toContain('status');
    expect(logs[0].msg).toContain('plan');
    expect(logs[0].msg).toContain('build');
    expect(logs[0].msg).toContain('validate');
    expect(logs[0].msg).toContain('close');
    expect(logs[0].msg).toContain('explain');
  });

  it('uses selectSkill on empty args, runs the picked skill, and stops quietly on cancel', async () => {
    const picked = setup({ selectSkill: async () => 'build' });
    await picked.handler({ args: '' });
    expect(picked.sent).toHaveLength(1);
    expect(picked.sent[0].displayPrompt).toBe('/noggin-skill build');

    const cancelled = setup({ selectSkill: async () => null });
    await cancelled.handler({ args: '' });
    expect(cancelled.sent).toEqual([]);
    expect(cancelled.logs).toEqual([]);

    const noUi = setup({ selectSkill: async () => undefined });
    await noUi.handler({ args: '' });
    expect(noUi.sent).toEqual([]);
    expect(noUi.logs).toHaveLength(1);
    expect(noUi.logs[0].msg).toContain('status');
  });
});
