import { cleanTitle, extractHostSessionId, readHostChatTitle, readHostSession, readHostSessions } from './chat-title.mjs';

function sessionWith(result) {
  return { rpc: { tools: { execute: vi.fn().mockResolvedValue(result) } } };
}

describe('readHostSession', () => {
  it('reads the owning session ID and live title across manual renames', async () => {
    const session = sessionWith(JSON.stringify({
      session: 'ahp-session:/2bc1d30e-7594-4b92-9c6d-af9d55c2ab60',
      title: 'Noggin Plugin',
    }));
    expect(await readHostSession(session)).toEqual({
      id: '2bc1d30e-7594-4b92-9c6d-af9d55c2ab60',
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

  it('extracts the owning session ID from session URIs or openLinks without chat params', () => {
    expect(extractHostSessionId('ahp-session:/2bc1d30e-7594-4b92-9c6d-af9d55c2ab60')).toBe('2bc1d30e-7594-4b92-9c6d-af9d55c2ab60');
    expect(extractHostSessionId('agent-host-session://ahp-session/2bc1d30e-7594-4b92-9c6d-af9d55c2ab60?chat=591ac777')).toBe('2bc1d30e-7594-4b92-9c6d-af9d55c2ab60');
    expect(extractHostSessionId('  ')).toBeUndefined();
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

  it('reads active host sessions plus workspace-scoped archived sessions via list_sessions', async () => {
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
});
