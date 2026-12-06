import { cleanTitle, extractHostSessionId, readHostChatTitle, readHostSession } from './chat-title.mjs';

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
});
