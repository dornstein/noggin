// An app's own requests and updates, through the server adapter.

import { describe, it, expect } from 'vitest';
import { createMemoryTransportPair } from '../src/transports/memory.ts';
import { createAppClient } from '../src/app-channel.ts';
import { RpcClient } from '../src/client.ts';
import { createNogginRpcServer } from '../src/server-adapter.ts';
import type { AppRequestHandlers } from '../src/app-channel.ts';
import { tick } from './helpers.ts';

type Requests = {
  'chat.open': (params: { chatId: string }) => { opened: string };
  'chat.wait': (params: undefined) => void;
};
type Updates = { stale: { reason: string } };

function connect(requests: AppRequestHandlers<Requests>) {
  const { a, b } = createMemoryTransportPair();
  const server = createNogginRpcServer<Requests, Updates>({ transport: a, requests });
  const client = new RpcClient(b);
  return {
    client, server,
    app: createAppClient<Requests, Updates>(client),
    dispose: async () => { client.dispose(); await server.dispose(); },
  };
}

describe('an app\'s own requests and updates', () => {
  it('answers a request, keeps a failure\'s code, and cancels', async () => {
    const { app, dispose } = connect({
      'chat.open': ({ chatId }) => {
        if (chatId === 'gone') throw Object.assign(new Error('That chat is gone.'), { code: 'chat-gone' });
        return { opened: chatId };
      },
      'chat.wait': (_params, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      }),
    });
    await expect(app.request('chat.open', { chatId: 'c1' })).resolves.toEqual({ opened: 'c1' });
    await expect(app.request('chat.open', { chatId: 'gone' })).rejects.toMatchObject({ code: 'chat-gone', message: 'That chat is gone.' });
    const abort = new AbortController();
    const waiting = app.request('chat.wait', undefined, { signal: abort.signal });
    await tick();
    abort.abort();
    await expect(waiting).rejects.toMatchObject({ code: 'rpc.canceled' });
    await dispose();
  });

  it('delivers updates by name, and drops them once disconnected', async () => {
    const { app, client, server, dispose } = connect({ 'chat.open': ({ chatId }) => ({ opened: chatId }), 'chat.wait': () => {} });
    const reasons: string[] = [];
    const sub = app.onUpdate('stale', ({ reason }) => reasons.push(reason));
    server.sendUpdate('stale', { reason: 'updated' });
    await tick();
    expect(reasons).toEqual(['updated']);
    sub.dispose();
    client.dispose();
    await tick();
    expect(() => server.sendUpdate('stale', { reason: 'late' })).not.toThrow();
    expect(reasons).toEqual(['updated']);
    await dispose();
  });
});
