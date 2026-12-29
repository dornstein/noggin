// Connects to a canvas server the way its page does, for tests.

import { RpcClient, createAppClient } from '../rpc/src/index.ts';

/**
 * `updates` fills up with what the server sends unasked, as `[name, data]`.
 */
export async function connectPanel(serverUrl) {
  const page = new AbortController();
  const { body } = await fetch(`${serverUrl}rpc/events`, { signal: page.signal });
  const hello = Promise.withResolvers();
  const onMessage = new Set();
  const onDisconnect = new Set();
  const listenerSet = (set) => (handler) => {
    set.add(handler);
    return { dispose: () => set.delete(handler) };
  };

  void (async () => {
    let received = '';
    try {
      for await (const text of body.pipeThrough(new TextDecoderStream())) {
        const frames = (received + text).split('\n\n');
        received = frames.pop();
        for (const frame of frames) {
          const data = /^data: (.*)$/m.exec(frame)?.[1];
          if (!data) continue;
          if (frame.startsWith('event: hello')) hello.resolve(JSON.parse(data).connection);
          else for (const handler of onMessage) handler(JSON.parse(data));
        }
      }
    } catch { /* the page or the server closed it */ }
    for (const handler of onDisconnect) handler();
  })();

  const postUrl = `${serverUrl}rpc/${await hello.promise}`;
  let sent = Promise.resolve();
  const client = new RpcClient({
    send(message) {
      sent = sent.then(() => fetch(postUrl, { method: 'POST', body: JSON.stringify([message]) })).catch(() => {});
    },
    onMessage: listenerSet(onMessage),
    onDisconnect: listenerSet(onDisconnect),
    close: () => page.abort(),
  });
  const updates = [];
  client.onNotification((method, data) => updates.push([method.replace(/^app\./, ''), data]));
  return { request: createAppClient(client).request, updates, close: () => page.abort() };
}
