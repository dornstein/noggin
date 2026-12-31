import { describe, expect, it, vi } from 'vitest';

import { bridgesOver } from '../test-bridges.mjs';

const over = (session) => bridgesOver(session, { graceMs: 20 }).copilot;
const never = () => new Promise(() => {});

describe('canceling', () => {
  /** Tools that finish only when told to, listed a moment after they start as Copilot does. */
  function toolHost({ listAfterMs = 0, onCancel } = {}) {
    const listed = [];
    const handlePendingToolCall = vi.fn(async ({ requestId, error }) => { onCancel?.({ requestId, error, listed }); });
    return {
      handlePendingToolCall,
      session: {
        rpc: {
          tools: {
            execute: ({ toolCallId }) => new Promise((resolve, reject) => {
              setTimeout(() => listed.push({ requestId: 'r-1', toolCallId, resolve, reject }), listAfterMs);
            }),
            listPendingRequests: async () => ({ items: [{ requestId: 'someone-else', toolCallId: 'x' }, ...listed] }),
            handlePendingToolCall,
          },
        },
      },
    };
  }

  it('ends the right tool call, even one Copilot has only just been given', async () => {
    const host = toolHost({ listAfterMs: 30, onCancel: ({ error, listed }) => listed[0].reject(new Error(error)) });
    const abort = new AbortController();
    const call = bridgesOver(host.session).copilot.callTool('archive_chat', {}, { signal: abort.signal });
    abort.abort();
    await expect(call).rejects.toBe(abort.signal.reason);
    expect(host.handlePendingToolCall.mock.calls).toEqual([[{ requestId: 'r-1', error: 'Canceled' }]]);
  });

  it("gives the answer of a call that finished anyway, and doesn't wait for one that ignores it", async () => {
    const finishes = toolHost({ onCancel: ({ listed }) => listed[0].resolve('Archived.') });
    const ignores = toolHost();
    const abort = new AbortController();
    const finished = over(finishes.session).callTool('archive_chat', {}, { signal: abort.signal });
    const ignored = over(ignores.session).callTool('archive_chat', {}, { signal: abort.signal });
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    abort.abort();
    expect(await finished).toBe('Archived.');
    await expect(ignored).rejects.toBe(abort.signal.reason);
  });

  it('marks a call as not the agent\'s own, or the chat would never stop looking active', async () => {
    const execute = vi.fn(async () => ({ resultType: 'success', textResultForLlm: '[]' }));
    await over({ rpc: { tools: { execute } } }).callTool('list_sessions', {}, { signal: new AbortController().signal });
    expect(execute.mock.calls[0][0].toolCallId).toMatch(/^direct-./);
  });

  it("doesn't start what was canceled first", async () => {
    const execute = vi.fn();
    await expect(over({ rpc: { tools: { execute } } }).callTool('archive_chat', {}, { signal: AbortSignal.abort() })).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
  });

  it('takes a message to this chat back, unless the agent has answered it', async () => {
    for (const removed of [true, false]) {
      const abort = new AbortController();
      const withdrawMessage = vi.fn(async () => ({ removed }));
      const sent = over({
        send: async () => { abort.abort(); return 'm-1'; },
        rpc: { queue: { withdrawMessage } },
      }).send({ prompt: 'Run it' }, { signal: abort.signal });
      if (removed) await expect(sent).rejects.toMatchObject({ name: 'AbortError' });
      else await sent;
      expect(withdrawMessage).toHaveBeenCalledWith({ messageId: 'm-1', expectedPrompt: 'Run it' });
    }
  });

  it('stops the model by the id it was asked with', async () => {
    const executeSampling = vi.fn(never);
    const cancelSamplingExecution = vi.fn(async () => {});
    const abort = new AbortController();
    const answer = over({ rpc: { mcp: { executeSampling, cancelSamplingExecution } } })
      .askModel({ serverName: 'noggin', prompt: 'Which icon?', maxTokens: 5 }, { signal: abort.signal });
    await vi.waitFor(() => expect(executeSampling).toHaveBeenCalled());
    abort.abort();
    await expect(answer).rejects.toBe(abort.signal.reason);
    expect(cancelSamplingExecution).toHaveBeenCalledWith({ requestId: executeSampling.mock.calls[0][0].requestId });
  });
});

describe('what Copilot can do here', () => {
  it("tells sessions it can't start from ones that failed to", async () => {
    const failing = (error) => over({ rpc: { management: { create: async () => { throw error; } } } }).startSession({ prompt: 'Go', name: 'A' });
    await expect(failing(Object.assign(new Error('Method not found'), { code: -32601 }))).rejects.toMatchObject({ code: 'unavailable' });
    await expect(failing(new Error('This session management tool is disabled'))).rejects.toMatchObject({ code: 'unavailable' });
    expect((await failing(new Error('network timeout')).catch((error) => error)).code).toBeUndefined();
  });

  it("tells a tool the chat doesn't have from not knowing yet", async () => {
    const having = (getCurrentMetadata) => over({ rpc: { tools: { getCurrentMetadata } } }).hasTool('rename_chat');
    expect(await having(async () => ({ tools: [{ name: 'rename_chat' }] }))).toBe(true);
    expect(await having(async () => ({ tools: [{ name: 'view' }] }))).toBe(false);
    expect(await having(async () => ({ tools: null }))).toBeUndefined();
    expect(await having(undefined)).toBeUndefined();
  });

  it('counts a reload that ends the connection as done', async () => {
    const reloading = (error) => over({ rpc: { extensions: { reload: async () => { throw error; } } } }).reload();
    await reloading(new Error('Pending response rejected since connection got disposed'));
    await expect(reloading(new Error('no such extension'))).rejects.toThrow('no such extension');
  });
});
