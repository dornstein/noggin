import { cleanTitle, readHostChatTitle } from './chat-title.mjs';

function sessionWith(result) {
  return { rpc: { tools: { execute: vi.fn().mockResolvedValue(result) } } };
}

describe('readHostChatTitle', () => {
  it('reads the live host title again after a manual rename', async () => {
    const session = sessionWith(JSON.stringify({ title: 'Open Noggin' }));
    expect(await readHostChatTitle(session)).toBe('Open Noggin');
    session.rpc.tools.execute.mockResolvedValue({
      resultType: 'success',
      textResultForLlm: JSON.stringify({ title: 'ice cream' }),
    });
    expect(await readHostChatTitle(session)).toBe('ice cream');
    expect(session.rpc.tools.execute).toHaveBeenLastCalledWith({
      name: 'get_current_session', arguments: {},
    });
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
