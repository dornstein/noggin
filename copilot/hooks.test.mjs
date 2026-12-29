import { verbs, isLink } from '../engine/noggin-api.mjs';
import { openMemoryNoggin } from '../engine/providers/memory.mjs';
import { TOOL_DECLARATIONS } from './declarations.mjs';
import { FIRST_ITEM_REMINDER, MID_TURN_NUDGE, NEXT_PROMPT_REMINDER, STOP_REASON, WORK_NUDGE, createNogginHooks, protocolSection } from './hooks.mjs';

const SKILL = [
  '# noggin', 'intro, not injected',
  '<!-- noggin:protocol — injected from here -->',
  '## Behavioral protocol', 'Rule one.',
  '<!-- switch:agent.changeSummary -->', 'End with a summary.', '<!-- /switch:agent.changeSummary -->',
  'Rule two.',
  '<!-- /noggin:protocol -->', 'after, not injected',
].join('\r\n');

const SESSION = { sessionId: 's1' };
const BY = 'agent:copilot/s1';

function setup({ noggin, settings = {}, waitingCards, progressReminder, hasEarlierPrompt } = {}) {
  const values = {
    'agent.instructions': '', 'agent.sessionStartContext': true, 'agent.promptContext': true,
    'agent.midTurnNudge': true, 'agent.stopCheck': true, 'agent.nextPromptReminder': false,
    'agent.changeSummary': true, 'agent.subagentContext': false, 'agent.progressReminder': true, ...settings,
  };
  const h = createNogginHooks({
    setting: (id) => values[id],
    workspaceNoggin: async () => noggin ?? null,
    readSkill: () => SKILL,
    log: () => {},
    waitingCards,
    progressReminder,
    hasEarlierPrompt,
  });
  return { ...h, values };
}

const prompt = (h) => h.hooks.onUserPromptSubmitted({ prompt: 'hi' }, SESSION);

describe('protocolSection', () => {
  it('takes the text between the markers and drops switch blocks that are off', () => {
    expect(protocolSection(SKILL, () => true)).toBe('## Behavioral protocol\nRule one.\n\nEnd with a summary.\n\nRule two.');
    expect(protocolSection(SKILL, () => false)).toBe('## Behavioral protocol\nRule one.\n\nRule two.');
  });
});

describe('createNogginHooks', () => {
  it('sends the full context on the first prompt, then again only after a compaction or an instructions change', async () => {
    const n = await openMemoryNoggin();
    const h = setup({ noggin: n });
    const first = (await prompt(h)).additionalContext;
    expect(first).toContain('Rule one.');
    expect(first).toContain('canvasId: "noggin-workspace"');
    expect(first).toContain('open_canvas');
    expect(first).not.toContain('intro, not injected');

    expect((await prompt(h))?.additionalContext ?? '').not.toContain('Rule one.');
    h.noteCompaction();
    expect((await prompt(h)).additionalContext).toContain('Rule one.');
    await n.setInstructions({ text: 'Keep a list of open questions.' });
    const changed = (await prompt(h)).additionalContext;
    expect(changed).toContain("## This noggin's instructions\n\nKeep a list of open questions.");
    await n.dispose();
  });

  it('passes on what is waiting in the noggin, even without a workspace noggin', async () => {
    const waitingCards = (text) => `waiting for: ${text}`;
    expect(await prompt(setup({ waitingCards }))).toEqual({ additionalContext: 'waiting for: hi' });
    expect(await prompt(setup({ waitingCards: () => '' }))).toBeUndefined();
  });

  it("lists the open items this chat has worked on (even after another author touches them), not done ones or other authors'", async () => {
    const n = await openMemoryNoggin();
    const mineKey = (await verbs.add(n, { by: BY, title: 'mine' })).targetKey;
    const finKey = (await verbs.add(n, { by: BY, title: 'finished' })).targetKey;
    await verbs.add(n, { by: 'user', title: 'theirs' });
    await verbs.done(n, { by: BY, key: finKey });
    await verbs.edit(n, { by: BY, key: mineKey, status: 'in_progress' });
    // Another collaborator leaves a note on `mine`, overwriting lastChangedBy.
    await verbs.note(n, { by: 'agent:copilot/s2', key: mineKey, text: 'peer note' });
    const text = (await prompt(setup({ noggin: n }))).additionalContext;
    const mine = n.items.find((i) => !isLink(i) && i.title === 'mine');
    expect(text).toContain(`- 1 ◑ mine [${mine.key}]`);
    expect(text).not.toContain('finished');
    expect(text).not.toContain('theirs');
    await n.dispose();
  });

  it('from the second message on, reminds a chat that has never worked on an item', async () => {
    const n = await openMemoryNoggin();
    const remindersIn = async (h) => ((await prompt(h))?.additionalContext ?? '').split(FIRST_ITEM_REMINDER).length - 1;

    const h = setup({ noggin: n });
    expect([await remindersIn(h), await remindersIn(h), await remindersIn(h)]).toEqual([0, 1, 1]);
    h.noteItemTouched();
    expect(await remindersIn(h)).toBe(0);

    // This process is new, but the chat isn't.
    expect(await remindersIn(setup({ noggin: n, hasEarlierPrompt: (id) => id === 's1' }))).toBe(1);

    // One reminder at a time.
    const both = setup({ noggin: n, settings: { 'agent.nextPromptReminder': true } });
    await prompt(both);
    await both.hooks.onPostToolUse({ toolName: 'edit' }, SESSION);
    const { additionalContext } = await prompt(both);
    expect(additionalContext).toContain(NEXT_PROMPT_REMINDER);
    expect(additionalContext).not.toContain(FIRST_ITEM_REMINDER);

    // An item it finished still counts.
    const { targetKey } = await verbs.add(n, { by: BY, title: 'finished' });
    await verbs.done(n, { by: BY, key: targetKey });
    expect(await remindersIn(setup({ noggin: n, hasEarlierPrompt: () => true }))).toBe(0);
    await n.dispose();
  });

  it('invokes onUserPrompt before byIds so Turn-1 Host Chat resolution sees the live prompt and scopes items per Host Chat', async () => {
    const n = await openMemoryNoggin();
    await verbs.add(n, { by: 'agent:copilot/root-chat', title: 'root chat item' });
    await verbs.add(n, { by: 'agent:copilot/nested-chat-1', title: 'nested chat item' });

    const observed = [];
    const h = createNogginHooks({
      setting: (id) => ({ 'agent.instructions': '', 'agent.promptContext': true }[id]),
      workspaceNoggin: async () => n,
      readSkill: () => SKILL,
      log: () => {},
      onUserPrompt: (text) => observed.push(text),
      byIds: async () => (observed[0] === 'turn 1 nested prompt' ? ['agent:copilot/nested-chat-1'] : ['agent:copilot/root-chat']),
    });

    const out = (await h.hooks.onUserPromptSubmitted({ prompt: 'turn 1 nested prompt' }, { sessionId: 'conv-1' })).additionalContext;
    expect(observed).toEqual(['turn 1 nested prompt']);
    expect(out).toContain('nested chat item');
    expect(out).not.toContain('root chat item');
    await n.dispose();
  });

  it('sends the agent back once when a turn did work without changing the noggin', async () => {
    const n = await openMemoryNoggin();
    const h = setup({ noggin: n });
    await prompt(h);
    await h.hooks.onPostToolUse({ toolName: 'edit' }, SESSION);
    expect(await h.hooks.onAgentStop({ agentId: 'sub' }, SESSION)).toBeUndefined();
    expect(await h.hooks.onAgentStop({}, SESSION)).toEqual({ decision: 'block', reason: STOP_REASON });
    expect(await h.hooks.onAgentStop({}, SESSION)).toBeUndefined();

    await prompt(h);
    await h.hooks.onPostToolUse({ toolName: 'edit' }, SESSION);
    h.noteNogginChanged();
    expect(await h.hooks.onAgentStop({}, SESSION)).toBeUndefined();
    await n.dispose();
  });

  it('builds the summary line from the turn\'s recorded changes, starting over at each prompt', async () => {
    const h = setup();
    const added = { id: 'a', location: 'file:///a.yaml', key: 'a', path: '2.3', position: '3', title: 'Ship it', kind: 'added' };
    expect(h.recordChanges([added])).toBe('\\+ `Ship it`');
    h.values['item.titlePrefix'] = 'path';
    expect(h.recordChanges([])).toBe('\\+ `2.3 Ship it`');
    await prompt(h);
    h.values['item.titlePrefix'] = 'none';
    expect(h.recordChanges([{ ...added, id: 'b', title: 'Next' }])).toBe('\\+ `Next`');
    h.values['agent.changeSummary'] = false;
    expect(h.recordChanges([added])).toBe('');
  });

  it('nudges once after the todo list changes', async () => {
    const n = await openMemoryNoggin();
    const h = setup({ noggin: n });
    h.noteTodosChanged();
    expect(await h.hooks.onPostToolUse({ toolName: 'sql' }, SESSION)).toEqual({ additionalContext: MID_TURN_NUDGE });
    expect(await h.hooks.onPostToolUse({ toolName: 'sql' }, SESSION)).toBeUndefined();
    await n.dispose();
  });

  it('nudges once per turn after file edits while the noggin has not changed, and resets on the next prompt', async () => {
    const n = await openMemoryNoggin();
    const h = setup({ noggin: n });
    await prompt(h);
    expect(await h.hooks.onPostToolUse({ toolName: 'edit' }, SESSION)).toEqual({ additionalContext: WORK_NUDGE });
    expect(await h.hooks.onPostToolUse({ toolName: 'create' }, SESSION)).toBeUndefined();
    expect(await h.hooks.onPostToolUse({ toolName: 'apply_patch' }, SESSION)).toBeUndefined();

    // Next turn resets the once-per-turn nudge.
    await prompt(h);
    expect(await h.hooks.onPostToolUse({ toolName: 'create' }, SESSION)).toEqual({ additionalContext: WORK_NUDGE });

    // Already updating the noggin earlier in the turn suppresses the work nudge.
    await prompt(h);
    h.noteNogginChanged();
    expect(await h.hooks.onPostToolUse({ toolName: 'apply_patch' }, SESSION)).toBeUndefined();

    // Turning agent.midTurnNudge off suppresses the work nudge without preventing stopCheck.
    await prompt(h);
    h.values['agent.midTurnNudge'] = false;
    expect(await h.hooks.onPostToolUse({ toolName: 'edit' }, SESSION)).toBeUndefined();
    expect(await h.hooks.onAgentStop({}, SESSION)).toEqual({ decision: 'block', reason: STOP_REASON });
    await n.dispose();
  });

  it('does not double-nudge on parallel file edits in the same turn', async () => {
    const n = await openMemoryNoggin();
    const h = setup({ noggin: n });
    await prompt(h);
    const results = await Promise.all([
      h.hooks.onPostToolUse({ toolName: 'edit' }, SESSION),
      h.hooks.onPostToolUse({ toolName: 'create' }, SESSION),
    ]);
    expect(results.filter(Boolean)).toEqual([{ additionalContext: WORK_NUDGE }]);
    await n.dispose();
  });

  it('does not treat shell tools as file-editing work', async () => {
    const n = await openMemoryNoggin();
    const h = setup({ noggin: n, settings: { 'agent.nextPromptReminder': true } });
    await prompt(h);
    for (const toolName of ['powershell', 'write_powershell', 'bash', 'write_bash']) {
      expect(await h.hooks.onPostToolUse({ toolName }, SESSION)).toBeUndefined();
    }
    expect(await h.hooks.onAgentStop({}, SESSION)).toBeUndefined();
    const next = await prompt(h);
    expect(next?.additionalContext ?? '').not.toContain(NEXT_PROMPT_REMINDER);
    await n.dispose();
  });

  it('passes on a due progress reminder whatever the other nudges do, unless turned off or the call is a subagent\'s', async () => {
    let asked = 0;
    const progressReminder = () => { asked += 1; return 'progress is due'; };
    const h = setup({ settings: { 'agent.midTurnNudge': false }, progressReminder });
    await prompt(h);
    const call = (input) => h.hooks.onPostToolUse({ toolName: 'view', ...input }, SESSION);
    expect(await call()).toEqual({ additionalContext: 'progress is due' });
    expect(await call({ agentId: 'sub-1' })).toBeUndefined();
    h.values['agent.progressReminder'] = false;
    expect(await call()).toBeUndefined();
    expect(asked).toBe(1);
  });

  it('ignores subagent tool calls in onPostToolUse', async () => {
    const n = await openMemoryNoggin();
    const h = setup({ noggin: n });
    await prompt(h);
    expect(await h.hooks.onPostToolUse({ toolName: 'edit', agentId: 'sub' }, SESSION)).toBeUndefined();
    expect(await h.hooks.onAgentStop({}, SESSION)).toBeUndefined();
    // Main agent's once-per-turn nudge is still available.
    expect(await h.hooks.onPostToolUse({ toolName: 'edit' }, SESSION)).toEqual({ additionalContext: WORK_NUDGE });
    await n.dispose();
  });

  it('adds nothing in a workspace without a noggin file', async () => {
    const events = [];
    const h = createNogginHooks({
      setting: () => true,
      workspaceNoggin: async () => null,
      readSkill: () => SKILL,
      log: () => {},
      onActivity: (ev) => events.push(ev),
    });
    expect(await h.hooks.onSessionStart({}, SESSION)).toBeUndefined();
    expect(await prompt(h)).toBeUndefined();
    expect(await h.hooks.onPostToolUse({ toolName: 'edit' }, SESSION)).toBeUndefined();
    expect(await h.hooks.onAgentStop({}, SESSION)).toBeUndefined();
    // The extension's own polling goes on after the agent stops.
    await h.hooks.onPostToolUse({ toolName: 'list_sessions', toolCallId: 'direct-list_sessions' }, SESSION);
    expect(events.map((e) => e.busy)).toEqual([true, true, false]);
    expect(events.every((e) => typeof e.at === 'string' && e.at.length > 0)).toBe(true);
  });

  it('injects the compact noggin skills catalog in fullContext', async () => {
    const n = await openMemoryNoggin();
    const h = setup({ noggin: n });
    const first = (await prompt(h)).additionalContext;
    expect(first).toContain('## Noggin skills');
    expect(first).toContain('`status` (builtin, scope: noggin & item)');
    expect(first).toContain('`plan` (builtin, scope: item; applies to: ');
    expect(first).toContain('`build` (builtin, scope: item; applies to: ');
    expect(first).toContain('`validate` (builtin, scope: item; applies to: ');
    expect(first).toContain('`close` (builtin, scope: item; applies to: ');
    expect(first).toContain('`explain` (builtin, scope: item)');
    expect(first).not.toContain('`decompose`');
    expect(first).toContain('`noggin_skill`');
    await n.dispose();
  });

  it('auto-refreshes the injected skills catalog when doc.skills or agent.skills change', async () => {
    const n = await openMemoryNoggin();
    const settings = {
      'agent.sessionStartContext': true,
      'agent.promptContext': true,
      'agent.midTurnNudge': true,
      'agent.stopCheck': false,
      'agent.nextPromptReminder': false,
      'agent.changeSummary': true,
      'agent.subagentContext': false,
      'agent.instructions': '',
      'agent.skills': [],
    };
    const h = createNogginHooks({
      setting: (id) => settings[id],
      workspaceNoggin: async () => n,
      readSkill: () => SKILL,
      log: () => {},
    });

    h.noteItemTouched();
    const first = (await prompt(h)).additionalContext;
    expect(first).toContain('## Noggin skills');
    expect(await prompt(h)).toBeUndefined();

    // Add a user skill -> catalog refreshes with user layer.
    settings['agent.skills'] = [{ name: 'weekly-exec', description: 'Weekly digest', scope: 'both', body: 'Summarize.' }];
    const second = (await prompt(h)).additionalContext;
    expect(second).toContain('`weekly-exec` (user, scope: noggin & item) — Weekly digest');

    // Add a noggin skill with the same name -> catalog refreshes with noggin precedence.
    await n.setSkill({ name: 'weekly-exec', description: 'Repo digest', scope: 'noggin', body: 'Repo summary.' });
    const third = (await prompt(h)).additionalContext;
    expect(third).toContain('`weekly-exec` (noggin, scope: noggin) — Repo digest');
    expect(third).not.toContain('(user, scope: noggin & item)');

    await n.dispose();
  });

  it('refreshes injected context when the open canvas noggin switches', async () => {
    const first = await openMemoryNoggin();
    const second = await openMemoryNoggin();
    Object.defineProperty(first, 'location', { value: 'memory://first', configurable: true });
    Object.defineProperty(second, 'location', { value: 'memory://second', configurable: true });
    let active = first;
    const h = createNogginHooks({
      setting: (id) => ({ 'agent.instructions': '', 'agent.promptContext': true }[id]),
      workspaceNoggin: async () => active,
      activeCanvasState: async () => ({
        activeUri: active.location,
        openUris: [active.location],
      }),
      readSkill: () => SKILL,
      log: () => {},
    });

    h.noteItemTouched();
    const turn1 = (await prompt(h)).additionalContext;
    expect(turn1).toContain("The open noggin in this chat's canvas is memory://first");

    // Same open noggin -> does not resend full context.
    expect(await prompt(h)).toBeUndefined();

    // Switch open noggin in the canvas -> resends context with the new URI.
    active = second;
    const turn3 = (await prompt(h)).additionalContext;
    expect(turn3).toContain("The open noggin in this chat's canvas is memory://second");

    await first.dispose();
    await second.dispose();
  });

  it('requires an explicit noggin URI on every noggin-scoped tool declaration', () => {
    for (const decl of TOOL_DECLARATIONS) {
      if ('noggin' in (decl.parameters?.properties ?? {})) {
        expect(decl.parameters.required).toContain('noggin');
      }
    }
  });
});
