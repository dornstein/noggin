import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  cleanTitle,
  collaboratorIdForHostChat,
  extractHostChatId,
  extractHostSessionId,
  matchesTranscriptExcerpt,
  readHostChats,
  readHostChatTitle,
  readHostSession,
  probeHostSessionById,
  readHostSessions,
  resolveCurrentHostChat,
} from './chat-title.mjs';

function sessionWith(result) {
  return { rpc: { tools: { execute: vi.fn().mockResolvedValue(result) } } };
}

describe('readHostSession', () => {
  it('reads the owning Host Session ID and live title across manual renames', async () => {
    const session = sessionWith(JSON.stringify({
      session: 'ahp-session:/2bc1d30e-7594-4b92-9c6d-af9d55c2ab60',
      title: 'Noggin Plugin',
    }));
    expect(await readHostSession(session)).toEqual({
      id: '2bc1d30e-7594-4b92-9c6d-af9d55c2ab60',
      hostSessionId: '2bc1d30e-7594-4b92-9c6d-af9d55c2ab60',
      isAgentHost: true,
      title: 'Noggin Plugin',
    });
    session.rpc.tools.execute.mockResolvedValue({
      resultType: 'success',
      textResultForLlm: JSON.stringify({
        session: 'ahp-session:/2bc1d30e-7594-4b92-9c6d-af9d55c2ab60',
        title: 'ice cream',
      }),
    });
    expect(await readHostChatTitle(session)).toBe('ice cream');
    expect(session.rpc.tools.execute).toHaveBeenLastCalledWith({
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
    await expect(readHostChatTitle(sessionWith({
      resultType: 'failure', textResultForLlm: 'Tool not available',
    }))).rejects.toThrow('Tool not available');
    await expect(readHostChatTitle(sessionWith('{}'))).rejects.toThrow('no title');
    await expect(readHostChatTitle(sessionWith('not JSON'))).rejects.toThrow();
  });

  it('keeps titles single-line and does not invent a title', () => {
    expect(cleanTitle('  ice\ncream  ')).toBe('ice cream');
    expect(cleanTitle('  ')).toBeUndefined();
  });

  it('extracts workspace, git branch, status, and worktree metadata when present', async () => {
    const mainSession = sessionWith(JSON.stringify({
      session: 'ahp-session:/abc',
      title: 'Main work',
      status: 'inProgress',
      workingDirectory: 'C:\\repos\\noggin',
      project: 'noggin',
      projectUri: 'file:///c:/repos/noggin',
      modifiedAt: '2026-12-10T18:00:00.000Z',
      git: { branch: 'main' },
    }));
    expect(await readHostSession(mainSession)).toEqual({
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

    const wtSession = sessionWith(JSON.stringify({
      session: 'ahp-session:/def',
      title: 'Worktree task',
      workingDirectory: 'C:\\repos\\noggin-wt-1',
      project: 'noggin',
      projectUri: 'file:///c:/repos/noggin',
      git: { branch: 'fix/race' },
    }));
    expect(await readHostSession(wtSession)).toMatchObject({
      id: 'def',
      hostSessionId: 'def',
      title: 'Worktree task',
      isWorktree: true,
      branch: 'fix/race',
    });

    // file:/// URI workingDirectory matching projectUri is NOT flagged as a worktree.
    const uriSession = sessionWith(JSON.stringify({
      session: 'ahp-session:/uri-1',
      title: 'Same repo',
      workingDirectory: 'file:///c%3A/repos/noggin',
      project: 'noggin',
      projectUri: 'file:///c%3A/repos/noggin',
      git: { branch: 'users/davidorn/canvas-ui' },
    }));
    const uriParsed = await readHostSession(uriSession);
    expect(uriParsed.isWorktree).toBeUndefined();
    expect(uriParsed.workingDirectory).toMatch(/repos[\\/]noggin$/i);
  });

  it('reads active Host Sessions plus workspace-scoped archived sessions via list_sessions', async () => {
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
    const session = { rpc: { tools: { execute } } };
    const list = await readHostSessions(session, { workspace: 'C:\\repos\\noggin' });
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({ id: 's1', status: 'inProgress', branch: 'main' });
    expect(list[0].isWorktree).toBeUndefined();
    expect(list[1]).toMatchObject({ id: 's2', status: 'idle,archived', isWorktree: true, branch: 'feat/wt' });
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

    const chats = await readHostChats({ rpc: { tools: { execute } } });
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
      const chats = await readHostChats({ rpc: { tools: { execute } } }, { workspace: 'C:\\repos\\noggin' });
      expect(chats).toHaveLength(2);
      expect(chats.every((c) => c.isArchived)).toBe(true);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  });

  it('supports direct probeHostSessionById lookups for single archived sessions', async () => {
    const execute = vi.fn().mockResolvedValue(JSON.stringify({
      sessions: [{
        session: 'ahp-session:/direct-1',
        openLink: 'agent-host-session://ahp-session/direct-1',
        title: 'Old archived session',
        status: 'idle,archived',
      }],
    }));
    const chats = await probeHostSessionById({ rpc: { tools: { execute } } }, 'direct-1');
    expect(execute).toHaveBeenCalledWith({
      name: 'list_sessions',
      arguments: { session: 'ahp-session:/direct-1' },
    });
    expect(chats).toHaveLength(1);
    expect(chats[0]).toMatchObject({ hostChatId: 'direct-1', isArchived: true });
  });
});

describe('resolveCurrentHostChat', () => {
  it('matches truncated and CRLF-normalized excerpts accurately', () => {
    const full = 'narrow presentation \r\n\r\n#attachment:Pasted Image \r\n\r\nBy the time things get this narrow we have hidden chrome.';
    expect(matchesTranscriptExcerpt(full, 'narrow presentation \n\n#attachment:Pasted Image \n\nBy the time things…')).toBe(true);
    expect(matchesTranscriptExcerpt('short prompt', 'short prompt')).toBe(true);
    expect(matchesTranscriptExcerpt('different prompt', 'short prompt')).toBe(false);
  });

  it('resolves single-chat sessions immediately without calling get_session_context', async () => {
    const execute = vi.fn(async ({ name }) => {
      if (name === 'get_current_session') {
        return JSON.stringify({
          session: 'ahp-session:/solo-1',
          openLink: 'agent-host-session://ahp-session/solo-1',
          title: 'Solo work',
          status: 'inProgress',
        });
      }
      throw new Error(`unexpected tool ${name}`);
    });
    const res = await resolveCurrentHostChat({ rpc: { tools: { execute } } });
    expect(res.resolved).toBe(true);
    expect(res.method).toBe('single');
    expect(res.hostChat).toMatchObject({ hostChatId: 'solo-1', isMain: true, title: 'Solo work' });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('honors a native current flag or top-level currentChat before any transcript probing', async () => {
    const execute = vi.fn(async ({ name }) => {
      if (name === 'get_current_session') {
        return JSON.stringify({
          session: 'ahp-session:/root-1',
          openLink: 'agent-host-session://ahp-session/root-1',
          title: 'Root',
          chats: [
            { title: 'Root', openLink: 'agent-host-session://ahp-session/root-1', main: true, status: 'idle' },
            { title: 'Renamed nested', openLink: 'agent-host-session://ahp-session/root-1?chat=n-2', status: 'idle', current: true },
          ],
        });
      }
      throw new Error(`unexpected tool ${name}`);
    });
    const res = await resolveCurrentHostChat({ rpc: { tools: { execute } } });
    expect(res.resolved).toBe(true);
    expect(res.method).toBe('native');
    expect(res.hostChat).toMatchObject({ hostChatId: 'n-2', title: 'Renamed nested', isMain: false });
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it('disambiguates two simultaneously inProgress nested chats via get_session_context and caches by hostChatId', async () => {
    const myPrompt = 'Right now we have a bunch of places where we use the root session instead of the actually selected session.';
    const siblingPrompt = 'narrow presentation with three tabs and vertical rail brainstorm for narrow canvas width.';
    let currentTitle = 'Nested session identity options';

    const execute = vi.fn(async ({ name, arguments: args }) => {
      if (name === 'get_current_session') {
        return JSON.stringify({
          session: 'ahp-session:/root-1',
          openLink: 'agent-host-session://ahp-session/root-1',
          title: 'skills-2',
          status: 'inProgress',
          chats: [
            { title: 'skills-2', openLink: 'agent-host-session://ahp-session/root-1', main: true, status: 'idle' },
            { title: currentTitle, openLink: 'agent-host-session://ahp-session/root-1?chat=chat-mine', status: 'inProgress' },
            { title: 'Narrow layout chrome', openLink: 'agent-host-session://ahp-session/root-1?chat=chat-sib', status: 'inProgress' },
            { title: 'Old archived', openLink: 'agent-host-session://ahp-session/root-1?chat=chat-arch', status: 'idle,archived' },
          ],
        });
      }
      if (name === 'get_session_context') {
        if (args.session.includes('chat=chat-mine')) {
          return JSON.stringify({
            transcript: [{ turn: 1, state: 'inProgress', user: `${myPrompt.slice(0, 60)}…` }],
          });
        }
        if (args.session.includes('chat=chat-sib')) {
          return JSON.stringify({
            transcript: [{ turn: 1, state: 'inProgress', user: `${siblingPrompt.slice(0, 60)}…` }],
          });
        }
        return JSON.stringify({ transcript: [{ turn: 58, state: 'complete', user: 'old root prompt' }] });
      }
      throw new Error(`unexpected tool ${name}`);
    });

    const session = { rpc: { tools: { execute } } };
    const first = await resolveCurrentHostChat(session, { localUserPrompts: [myPrompt] });
    expect(first.resolved).toBe(true);
    expect(first.method).toBe('transcript');
    expect(first.hostChat).toMatchObject({ hostChatId: 'chat-mine', title: 'Nested session identity options', isMain: false });
    // Archived chat was never probed because active busy chats resolved decisively.
    expect(execute).not.toHaveBeenCalledWith({
      name: 'get_session_context',
      arguments: expect.objectContaining({ session: expect.stringContaining('chat-arch') }),
    });

    // Manual rename in VS Code UI is picked up on subsequent cached lookups with 0 get_session_context calls.
    execute.mockClear();
    currentTitle = 'Manual UI rename';
    const second = await resolveCurrentHostChat(session, {
      cachedHostChatId: first.hostChat.hostChatId,
      localUserPrompts: [myPrompt],
    });
    expect(second.resolved).toBe(true);
    expect(second.method).toBe('cached');
    expect(second.hostChat).toMatchObject({ hostChatId: 'chat-mine', title: 'Manual UI rename' });
    expect(execute).toHaveBeenCalledTimes(1); // get_current_session only
  });

  it('breaks ties on short identical last prompts ("yes") using transcriptLimit: 5', async () => {
    const execute = vi.fn(async ({ name, arguments: args }) => {
      if (name === 'get_current_session') {
        return JSON.stringify({
          session: 'ahp-session:/root-1',
          openLink: 'agent-host-session://ahp-session/root-1',
          title: 'Root',
          chats: [
            { title: 'Chat A', openLink: 'agent-host-session://ahp-session/root-1?chat=a', status: 'inProgress' },
            { title: 'Chat B', openLink: 'agent-host-session://ahp-session/root-1?chat=b', status: 'inProgress' },
          ],
        });
      }
      if (name === 'get_session_context') {
        if (args.transcriptLimit === 1) {
          return JSON.stringify({ transcript: [{ turn: 2, state: 'inProgress', user: 'yes' }] });
        }
        if (args.session.includes('chat=a')) {
          return JSON.stringify({
            transcript: [
              { turn: 1, state: 'complete', user: 'work on markdown parser' },
              { turn: 2, state: 'inProgress', user: 'yes' },
            ],
          });
        }
        return JSON.stringify({
          transcript: [
            { turn: 1, state: 'complete', user: 'work on host chat identity' },
            { turn: 2, state: 'inProgress', user: 'yes' },
          ],
        });
      }
      throw new Error(`unexpected tool ${name}`);
    });

    const res = await resolveCurrentHostChat(
      { rpc: { tools: { execute } } },
      { localUserPrompts: ['work on host chat identity', 'yes'] },
    );
    expect(res.resolved).toBe(true);
    expect(res.method).toBe('transcript-tiebreak');
    expect(res.hostChat.hostChatId).toBe('b');
  });

  it('handles Turn-0 empty chats safely (resolves unique empty chat, stays unresolved when ambiguous)', async () => {
    const mkSession = (emptyB) => ({
      rpc: {
        tools: {
          execute: vi.fn(async ({ name, arguments: args }) => {
            if (name === 'get_current_session') {
              return JSON.stringify({
                session: 'ahp-session:/root-1',
                openLink: 'agent-host-session://ahp-session/root-1',
                title: 'Root',
                chats: [
                  { title: 'Root', openLink: 'agent-host-session://ahp-session/root-1', main: true, status: 'idle' },
                  { title: '', openLink: 'agent-host-session://ahp-session/root-1?chat=empty-a', status: 'idle' },
                  { title: '', openLink: 'agent-host-session://ahp-session/root-1?chat=empty-b', status: 'idle' },
                ],
              });
            }
            if (args.session.includes('chat=empty-a')) return JSON.stringify({ transcript: [] });
            if (args.session.includes('chat=empty-b')) {
              return JSON.stringify({ transcript: emptyB ? [] : [{ turn: 1, state: 'complete', user: 'hello' }] });
            }
            return JSON.stringify({ transcript: [{ turn: 3, state: 'complete', user: 'root msg' }] });
          }),
        },
      },
    });

    const unique = await resolveCurrentHostChat(mkSession(false), { localUserPrompts: [] });
    expect(unique.resolved).toBe(true);
    expect(unique.method).toBe('empty-transcript');
    expect(unique.hostChat.hostChatId).toBe('empty-a');

    const ambiguous = await resolveCurrentHostChat(mkSession(true), { localUserPrompts: [] });
    expect(ambiguous.resolved).toBe(false);
    expect(ambiguous.hostChat).toBeNull();
  });
});
