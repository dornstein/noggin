import { resolveSkills } from '../engine/skills.mjs';
import {
  buildNewItemSessionPrompt,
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
      mode: 'nested',
    });
    expect(result.displayPrompt).toBe('Run noggin skill `plan` on 33.2 Increment 1');
    expect(result.prompt).toContain('Target item key: `i-123` (33.2 Increment 1)');
    expect(result.prompt).toContain('<noggin_execution mode="nested">');
    expect(result.prompt).toContain('Pass `itemKey: "i-123"`');
    expect(result.prompt).toContain('`close_and_archive`');
  });

  it('asks for regular progress, and has a run typed in chat put its card up first', () => {
    const skill = resolveSkills().find((s) => s.name === 'plan');
    const run = (opts) => buildSkillRunPrompt({ skill, nogginUri: 'file:///c:/repo/.noggin.yaml', ...opts }).prompt;
    const onItem = run({ itemKey: 'i-123', source: 'canvas', requestId: 'nr-1' });
    expect(onItem).toContain('Alongside your very first tool call');
    expect(onItem).toContain('about every two minutes');
    expect(onItem).toContain('`itemKey: "i-123"`, `running: true`');
    expect(onItem).not.toContain('`skill: "plan"`');
    const typed = run({ source: 'command' });
    expect(typed).toContain('about every two minutes');
    expect(typed).toContain('`skill: "plan"`');
  });

  it('always emits noggin_notify execution guidance across all modes and warns that archiving a main session takes its nested chats with it', () => {
    const skill = resolveSkills().find((s) => s.name === 'status');
    const chatPrompt = buildSkillRunPrompt({
      skill,
      nogginUri: 'file:///c:/repo/.noggin.yaml',
      source: 'canvas',
      mode: 'chat',
    }).prompt;
    expect(chatPrompt).toContain('<noggin_execution mode="chat">');
    expect(chatPrompt).toContain('noggin_notify');
    expect(chatPrompt).toContain('archive the whole session with its nested chats');

    // Running in `chat` mode inside an already-nested Host Chat uses nested wrap-up guidance.
    const nestedChatPrompt = buildSkillRunPrompt({
      skill,
      nogginUri: 'file:///c:/repo/.noggin.yaml',
      source: 'canvas',
      mode: 'chat',
      isNestedSession: true,
    }).prompt;
    expect(nestedChatPrompt).toContain('<noggin_execution mode="chat">');
    expect(nestedChatPrompt).toContain('Valid wrap-up actions for this nested session');
    expect(nestedChatPrompt).not.toContain('archive the whole session');
  });

  it('builds a read-only orienting prompt for standalone Start new session', () => {
    const prompt = buildNewItemSessionPrompt({
      nogginUri: 'file:///c:/repo/.noggin.yaml',
      itemKey: 'i-52',
      itemLabel: '52.11 Finalize cleanup',
    });
    expect(prompt).toContain('52.11 Finalize cleanup (`i-52`)');
    expect(prompt).toContain('noggin_show');
    expect(prompt).toContain('Do not edit files or change noggin state yet.');
    expect(prompt).toContain('Target noggin URI: file:///c:/repo/.noggin.yaml');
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
