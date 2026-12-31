import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collaboratorIdForHostChat } from '../collaborator-sync.mjs';
import { bridgesOver } from '../test-bridges.mjs';
import { cleanTitle, extractHostChatId, extractHostSessionId } from './chats.mjs';

const CHAT = 'agent-host-session://ahp-session/root-1?chat=nested-a';

/** The bridge, with `execute` standing in for VS Code's tools. */
const over = (execute, options) => bridgesOver({ rpc: { tools: { execute } } }, options).vscode;
const answering = (result) => over(vi.fn().mockResolvedValue(result));

describe('reading sessions and chats', () => {
  it('reads the owning Host Session ID and live title across manual renames', async () => {
    const execute = vi.fn().mockResolvedValue(JSON.stringify({
      session: 'ahp-session:/2bc1d30e-7594-4b92-9c6d-af9d55c2ab60',
      title: 'Noggin Plugin',
    }));
    const vscode = over(execute);
    expect(await vscode.readSession()).toEqual({
      id: '2bc1d30e-7594-4b92-9c6d-af9d55c2ab60',
      hostSessionId: '2bc1d30e-7594-4b92-9c6d-af9d55c2ab60',
      isAgentHost: true,
      title: 'Noggin Plugin',
    });
    execute.mockResolvedValue({
      resultType: 'success',
      textResultForLlm: JSON.stringify({
        session: 'ahp-session:/2bc1d30e-7594-4b92-9c6d-af9d55c2ab60',
        title: 'ice cream',
      }),
    });
    expect((await vscode.readSession()).title).toBe('ice cream');
    expect(execute).toHaveBeenLastCalledWith({
      name: 'get_current_session', arguments: {},
    });
  });

  it('extracts Host Session IDs and Host Chat IDs from session URIs and openLinks', () => {
    expect(extractHostSessionId('ahp-session:/2bc1d30e-7594-4b92-9c6d-af9d55c2ab60')).toBe('2bc1d30e-7594-4b92-9c6d-af9d55c2ab60');
    expect(extractHostSessionId('agent-host-session://ahp-session/2bc1d30e-7594-4b92-9c6d-af9d55c2ab60?chat=591ac777')).toBe('2bc1d30e-7594-4b92-9c6d-af9d55c2ab60');
    expect(extractHostSessionId('  ')).toBeUndefined();

    expect(extractHostChatId('agent-host-session://ahp-session/2bc1d30e-7594-4b92-9c6d-af9d55c2ab60')).toBe('2bc1d30e-7594-4b92-9c6d-af9d55c2ab60');
    expect(extractHostChatId('agent-host-session://ahp-session/2bc1d30e-7594-4b92-9c6d-af9d55c2ab60?chat=591ac777')).toBe('591ac777');
    expect(extractHostChatId('agent-host-session://ahp-session/2bc1d30e?foo=1&chat=nested-99#frag')).toBe('nested-99');
    expect(extractHostChatId(undefined, 'fallback-id')).toBe('fallback-id');
  });

  it('surfaces lookup failures and malformed metadata', async () => {
    await expect(answering({
      resultType: 'failure', textResultForLlm: 'Tool not available',
    }).readSession()).rejects.toThrow('Tool not available');
    await expect(answering('{}').readSession()).rejects.toThrow('no title');
    await expect(answering('not JSON').readSession()).rejects.toThrow();
  });

  it('keeps titles single-line and does not invent a title', () => {
    expect(cleanTitle('  ice\ncream  ')).toBe('ice cream');
    expect(cleanTitle('  ')).toBeUndefined();
  });

  it('extracts workspace, git branch, status, and worktree metadata when present', async () => {
    const mainSession = answering(JSON.stringify({
      session: 'ahp-session:/abc',
      title: 'Main work',
      status: 'inProgress',
      workingDirectory: 'C:\\repos\\noggin',
      project: 'noggin',
      projectUri: 'file:///c:/repos/noggin',
      modifiedAt: '2026-12-10T18:00:00.000Z',
      git: { branch: 'main' },
    }));
    expect(await mainSession.readSession()).toEqual({
      id: 'abc',
      hostSessionId: 'abc',
      isAgentHost: true,
      title: 'Main work',
      status: 'inProgress',
      workingDirectory: 'C:\\repos\\noggin',
      project: 'noggin',
      projectPath: expect.stringMatching(/noggin$/i),
      branch: 'main',
      modifiedAt: '2026-12-10T18:00:00.000Z',
    });

    const wtSession = answering(JSON.stringify({
      session: 'ahp-session:/def',
      title: 'Worktree task',
      workingDirectory: 'C:\\repos\\noggin-wt-1',
      project: 'noggin',
      projectUri: 'file:///c:/repos/noggin',
      git: { branch: 'fix/race' },
    }));
    expect(await wtSession.readSession()).toMatchObject({
      id: 'def',
      hostSessionId: 'def',
      title: 'Worktree task',
      isWorktree: true,
      branch: 'fix/race',
    });

    // file:/// URI workingDirectory matching projectUri is NOT flagged as a worktree.
    const uriSession = answering(JSON.stringify({
      session: 'ahp-session:/uri-1',
      title: 'Same repo',
      workingDirectory: 'file:///c%3A/repos/noggin',
      project: 'noggin',
      projectUri: 'file:///c%3A/repos/noggin',
      git: { branch: 'users/davidorn/canvas-ui' },
    }));
    const uriParsed = await uriSession.readSession();
    expect(uriParsed.isWorktree).toBeUndefined();
    expect(uriParsed.workingDirectory).toMatch(/repos[\\/]noggin$/i);
  });

  it('reads active chats everywhere, plus the archived ones of one workspace', async () => {
    const execute = vi.fn(async ({ arguments: args }) => {
      if (args?.includeArchived) {
        return JSON.stringify({
          sessions: [
            {
              session: 'ahp-session:/s1',
              title: 'Skills',
              status: 'inProgress',
              workingDirectory: 'file:///c%3A/repos/noggin',
              project: 'noggin',
              projectUri: 'file:///c%3A/repos/noggin',
              modifiedAt: '2026-12-10T20:40:00.000Z',
              git: { branch: 'main' },
            },
            {
              session: 'ahp-session:/s2',
              title: 'Worktree session',
              status: 'idle,archived',
              workingDirectory: 'file:///c%3A/repos/noggin-wt',
              project: 'noggin',
              projectUri: 'file:///c%3A/repos/noggin',
              modifiedAt: '2026-12-10T20:30:00.000Z',
              git: { branch: 'feat/wt' },
            },
          ],
        });
      }
      return JSON.stringify({
        sessions: [
          {
            session: 'ahp-session:/s1',
            title: 'Skills',
            status: 'inProgress',
            workingDirectory: 'file:///c%3A/repos/noggin',
            project: 'noggin',
            projectUri: 'file:///c%3A/repos/noggin',
            modifiedAt: '2026-12-10T20:40:00.000Z',
            git: { branch: 'main' },
          },
        ],
      });
    });
    const list = await over(execute).readChats({ workspace: 'C:\\repos\\noggin' });
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ hostChatId: 's1', status: 'inProgress', branch: 'main' });
    expect(list[0].isWorktree).toBeUndefined();
    expect(list[1]).toMatchObject({ hostChatId: 's2', isArchived: true, isWorktree: true, branch: 'feat/wt' });
    expect(execute).toHaveBeenCalledWith({ name: 'list_sessions', arguments: {} });
    expect(execute).toHaveBeenCalledWith({
      name: 'list_sessions',
      arguments: { workspace: 'C:\\repos\\noggin', includeArchived: true },
    });
  });

  it('flattens multi-chat Host Sessions into per-Host-Chat records with independent busy/title/harness', async () => {
    const execute = vi.fn(async () => JSON.stringify({
      sessions: [
        {
          session: 'ahp-session:/root-1',
          openLink: 'agent-host-session://ahp-session/root-1',
          title: 'skills-2',
          status: 'inProgress', // rolled up because nested-b is active
          workingDirectory: 'file:///c%3A/repos/noggin',
          project: 'noggin',
          projectUri: 'file:///c%3A/repos/noggin',
          modifiedAt: '2026-12-11T13:31:00.000Z',
          git: { branch: 'users/davidorn/canvas-ui' },
          chats: [
            { title: 'skills-2', openLink: 'agent-host-session://ahp-session/root-1', main: true, status: 'idle' },
            { title: 'Nested identity', openLink: 'agent-host-session://ahp-session/root-1?chat=nested-a', status: 'inProgress' },
            { title: '', openLink: 'agent-host-session://ahp-session/root-1?chat=nested-untitled', status: 'idle' },
            { title: 'Claude review', openLink: 'agent-host-session://ahp-session/root-1?chat=nested-claude', status: 'idle,archived', harness: 'claude' },
          ],
        },
        {
          session: 'ahp-session:/single-1',
          openLink: 'agent-host-session://ahp-session/single-1',
          title: 'onramp',
          status: 'idle',
          workingDirectory: 'file:///c%3A/repos/noggin',
          project: 'noggin',
          projectUri: 'file:///c%3A/repos/noggin',
          modifiedAt: '2026-12-10T17:21:00.000Z',
          git: { branch: 'main' },
        },
      ],
    }));

    const chats = await over(execute).readChats();
    expect(chats).toHaveLength(5);

    const main = chats.find((c) => c.hostChatId === 'root-1');
    expect(main).toMatchObject({
      hostChatId: 'root-1',
      hostSessionId: 'root-1',
      isMain: true,
      title: 'skills-2',
      busy: false, // NOT polluted by rolled-up root status
      isArchived: false,
      branch: 'users/davidorn/canvas-ui',
    });
    expect(main.modifiedAt).toBeUndefined(); // does not leak rolled-up session modifiedAt

    const nestedA = chats.find((c) => c.hostChatId === 'nested-a');
    expect(nestedA).toMatchObject({
      hostChatId: 'nested-a',
      hostSessionId: 'root-1',
      isMain: false,
      title: 'Nested identity',
      busy: true,
      isArchived: false,
      harness: 'copilot',
    });
    expect(collaboratorIdForHostChat(nestedA)).toBe('agent:copilot/nested-a');

    // Untitled nested chat must NOT inherit the root Host Session title.
    const untitled = chats.find((c) => c.hostChatId === 'nested-untitled');
    expect(untitled.title).toBeUndefined();

    const claudeChat = chats.find((c) => c.hostChatId === 'nested-claude');
    expect(claudeChat).toMatchObject({ isArchived: true, harness: 'claude' });
    expect(collaboratorIdForHostChat(claudeChat)).toBe('agent:claude/nested-claude');

    // Single-chat Host Session preserves its own modifiedAt.
    const single = chats.find((c) => c.hostChatId === 'single-1');
    expect(single).toMatchObject({ isMain: true, title: 'onramp', modifiedAt: '2026-12-10T17:21:00.000Z' });
  });

  it('reads offloaded oversized list_sessions temp files and propagates parent archived status to child chats', async () => {
    const tmpFile = path.join(os.tmpdir(), `noggin-chat-title-test-${Date.now()}.txt`);
    const payload = {
      sessions: [
        {
          session: 'ahp-session:/arch-root',
          openLink: 'agent-host-session://ahp-session/arch-root',
          title: 'skills-2',
          status: 'idle,archived',
          chats: [
            { title: 'skills-2', openLink: 'agent-host-session://ahp-session/arch-root', main: true, status: 'idle' },
            { title: 'Nested A', openLink: 'agent-host-session://ahp-session/arch-root?chat=arch-nested', status: 'idle,archived' },
          ],
        },
      ],
    };
    fs.writeFileSync(tmpFile, JSON.stringify(payload), 'utf8');
    try {
      const execute = vi.fn().mockImplementation(async ({ arguments: args }) => {
        if (args?.includeArchived) {
          return {
            resultType: 'success',
            textResultForLlm: `Output too large to read at once (32.5 KB). Saved to: ${tmpFile}\nPreview...`,
          };
        }
        return JSON.stringify({ sessions: [] });
      });
      const chats = await over(execute).readChats({ workspace: 'C:\\repos\\noggin' });
      expect(chats).toHaveLength(2);
      expect(chats.every((c) => c.isArchived)).toBe(true);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  });

  it("fails instead of saying there are no chats when VS Code can't list them", async () => {
    const execute = vi.fn().mockRejectedValue(new Error('busy'));
    await expect(over(execute).readChats()).rejects.toThrow('busy');
  });

  it('looks up one session, archived or not, and tells a deleted one from no answer', async () => {
    const execute = vi.fn().mockResolvedValue(JSON.stringify({
      sessions: [{
        session: 'ahp-session:/direct-1',
        openLink: 'agent-host-session://ahp-session/direct-1',
        title: 'Old archived session',
        status: 'idle,archived',
      }],
    }));
    const chats = await over(execute).lookUpSession('direct-1');
    expect(execute).toHaveBeenCalledWith({
      name: 'list_sessions',
      arguments: { session: 'ahp-session:/direct-1' },
    });
    expect(chats).toHaveLength(1);
    expect(chats[0]).toMatchObject({ hostChatId: 'direct-1', isArchived: true });
    expect(await answering('{"sessions":[]}').lookUpSession('gone')).toEqual([]);
    expect(await answering({ resultType: 'failure', error: 'busy' }).lookUpSession('direct-1')).toBeNull();
  });
});

describe('reading what this chat made or looked at', () => {
  const ID = '11111111-2222-3333-4444-555555555555';
  const read = (...lines) => answering(lines.join('\n')).readOwnAttachments();

  it('gives each kind in noggin\'s own form, newest first', async () => {
    expect(await read(
      `${ID} (pullRequest, artifact) Fix login — https://github.com/octo/app/pull/12`,
      `${ID} (issue, reference) Login loops — https://github.com/octo/app/issues/7`,
      `${ID} (commit, artifact) Add a test — 0123abcdef`,
      `${ID} (website, reference) Docs — https://example.com/a?b=c`,
      `${ID} (file, artifact) Spec — file:///c:/my docs/login.md`,
      `${ID} (file, artifact) Old spec — c:\\repos\\app\\login.md`,
      `${ID} (resource, artifact) Panel — vscode://x/y`,
      `${ID} (somethingNew, reference) New — https://example.com`,
    )).toEqual([
      { kind: 'other', target: 'https://example.com', label: 'New', role: 'reference' },
      { kind: 'other', target: 'vscode://x/y', label: 'Panel', role: 'output' },
      { kind: 'file', target: 'c:\\repos\\app\\login.md', label: 'Old spec', role: 'output' },
      { kind: 'file', target: 'file:///c:/my docs/login.md', label: 'Spec', role: 'output' },
      { kind: 'page', target: 'https://example.com/a?b=c', label: 'Docs', role: 'reference' },
      { kind: 'commit', target: '0123abcdef', label: 'Add a test', role: 'output' },
      { kind: 'issue', target: 'https://github.com/octo/app/issues/7', label: 'Login loops', role: 'reference' },
      { kind: 'pull_request', target: 'https://github.com/octo/app/pull/12', label: 'Fix login', role: 'output' },
    ]);
  });

  it('tells names from targets, and leaves out what has no target', async () => {
    expect(await read(
      `${ID} (website, artifact) Login — the plan — https://example.com/1`,
      `${ID} (commit, artifact) Fix login — again`,
      `${ID} (commit, artifact) Fix login`,
      `${ID} (website, artifact) First`,
      'second — https://example.com/2',
      `${ID} (website, artifact)  — https://example.com/3`,
    )).toEqual([
      { kind: 'page', target: 'https://example.com/3', role: 'output' },
      { kind: 'page', target: 'https://example.com/2', label: 'First second', role: 'output' },
      { kind: 'page', target: 'https://example.com/1', label: 'Login — the plan', role: 'output' },
    ]);
  });

  it('says there are none only when VS Code does, and never repeats an answer it can\'t read', async () => {
    expect(await read('No artifacts or references recorded for this chat.')).toEqual([]);
    for (const text of ['', '[]', 'The secret list is empty.']) {
      const error = await read(text).catch((e) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error.message).not.toContain('secret');
    }
    await expect(answering({ resultType: 'failure', textResultForLlm: 'Tool not available' }).readOwnAttachments()).rejects.toThrow();
  });
});

describe('doing things in VS Code', () => {
  it("says which refusals are about the chat's own rules, and which mean VS Code can't", async () => {
    const refusing = (error) => over(async () => { throw new Error(error); });
    await expect(refusing('Invalid archive_chat input: refusing to archive the chat this tool runs in.').archiveChat(CHAT))
      .rejects.toMatchObject({ code: 'own-chat' });
    await expect(refusing('Unknown tool create_session').startChat({ title: 'A', prompt: 'B' })).rejects.toMatchObject({ code: 'unavailable' });
    await expect(refusing("Tool 'rename_chat' does not exist.").renameChat(CHAT, 'A')).rejects.toMatchObject({ code: 'unavailable' });
    const timeout = await refusing('network timeout').startChat({ title: 'A', prompt: 'B' }).catch((error) => error);
    expect(timeout.message).toBe('network timeout');
    expect(timeout.code).toBeUndefined();
  });

  it('wakes a chat to rename it only when VS Code has unloaded it, and says what VS Code called it', async () => {
    const renaming = (...refusals) => vi.fn(async ({ name }) => {
      if (name !== 'rename_chat') return '{}';
      const refusal = refusals.shift();
      if (refusal) throw new Error(refusal);
      return 'Renamed chat to "Fix "quick" rename".';
    });
    const called = (execute) => execute.mock.calls.map(([{ name }]) => name);

    const awake = renaming();
    expect(await over(awake).renameChat(CHAT, 'Fix "quick"  rename')).toBe('Fix "quick" rename');
    expect(called(awake)).toEqual(['rename_chat']);

    for (const refusal of [
      'Invalid rename_chat input: chat must target a known chat.',
      'Cannot persist list-visible state for unknown session ahp-session:/abc',
    ]) {
      const unloaded = renaming(refusal);
      expect(await over(unloaded).renameChat(CHAT, 'Fix')).toBe('Fix "quick" rename');
      expect(called(unloaded)).toEqual(['rename_chat', 'get_session_context', 'rename_chat']);
    }

    const refused = renaming('Invalid rename_chat input: title must not be empty.');
    await expect(over(refused).renameChat(CHAT, ' ')).rejects.toThrow('must not be empty');
    expect(called(refused)).toEqual(['rename_chat']);
  });

  it('takes a canceled message back, unless the other chat has started on it', async () => {
    for (const [action, isTakenBack] of [['cancelled', true], ['notCancelled', false]]) {
      const abort = new AbortController();
      const execute = vi.fn(async ({ arguments: args }) => {
        if (args.operation === 'cancel') return JSON.stringify({ action });
        abort.abort();
        return JSON.stringify({ action: 'queued', messageId: 'm-1', revision: 3 });
      });
      const sent = over(execute).sendMessage(CHAT, 'Yes', { signal: abort.signal });
      if (isTakenBack) await expect(sent).rejects.toMatchObject({ name: 'AbortError' });
      else await sent;
      expect(execute).toHaveBeenLastCalledWith({
        name: 'send_message',
        arguments: { session: CHAT, operation: 'cancel', messageId: 'm-1', expectedRevision: 3 },
      });
    }
  });

  it('opens things in this window, and stops waiting when canceled', async () => {
    const run = vi.fn(async () => {});
    const vscode = over(vi.fn(), { graceMs: 5, importHost: async () => ({ getHost: () => ({ commands: { execute: run } }) }) });
    await vscode.open(CHAT);
    expect(run).toHaveBeenCalledWith('_workbench.open', CHAT);
    await vscode.focusMessageBox();
    expect(run).toHaveBeenLastCalledWith('workbench.action.chat.focusInput');
    run.mockReturnValue(new Promise(() => {}));
    await expect(vscode.open(CHAT, { signal: AbortSignal.timeout(5) })).rejects.toMatchObject({ name: 'TimeoutError' });

    const elsewhere = over(vi.fn(), { importHost: async () => { throw new Error('no such module'); } });
    await expect(elsewhere.open(CHAT)).rejects.toMatchObject({ code: 'unavailable' });
  });
});
