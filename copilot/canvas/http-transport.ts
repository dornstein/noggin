// Browser side of the canvas's noggin-rpc channel. The canvas page is
// ordinary web content served by canvas-server.mjs, so it can't use
// postMessage or Electron IPC; it talks to the server over plain HTTP:
//
//   server -> page   one server-sent-events stream (`rpc/events`); the
//                    first `hello` event names this page's connection
//   page -> server   POST `rpc/<connection>` with a JSON array of messages
//
// POSTs go out one at a time (queued messages are batched into the next
// one), so the server sees messages in send order, as `Transport` requires.
// The server keeps the page's open noggin per connection, so a dropped
// stream ends the transport rather than silently reconnecting.

import type { RpcDisposable, RpcMessage, Transport } from '@noggin/rpc';
import type { ConnectedSessionInfo, NogginNotification } from '@noggin/ui';

export interface HostStateEventPayload {
  panes: Array<{ uri: string; expanded: boolean; weight: number }>;
  focusedUri: string | null;
}

export interface ConnectedSessionEventPayload extends ConnectedSessionInfo {
  readonly busy?: boolean;
  readonly lastActivityAt?: string | null;
  readonly sessions?: readonly ConnectedSessionEventPayload[];
}

export interface CanvasCapabilitiesEventPayload {
  readonly canRunInNestedSession?: boolean;
  readonly canStartNewSession?: boolean;
}

export function createHttpTransport(opts?: {
  onStale?: () => void;
  onReloadError?: (message: string) => void;
  onOpenNoggin?: (uri: string) => void;
  onWorkspaceChanged?: (payload: { workspacePath: string | null; ensureUri?: string | null }) => void;
  onSession?: (session: ConnectedSessionEventPayload | null) => void;
  onHostState?: (payload: HostStateEventPayload) => void;
  onNotifications?: (notifications: NogginNotification[]) => void;
  onCapabilities?: (caps: CanvasCapabilitiesEventPayload) => void;
}): Transport {
  const messageHandlers = new Set<(message: RpcMessage) => void>();
  const disconnectHandlers = new Set<() => void>();
  const queue: RpcMessage[] = [];
  let connection: string | null = null;
  let sending = false;
  let closed = false;

  const events = new EventSource('rpc/events');
  events.addEventListener('hello', (e) => {
    connection = JSON.parse((e as MessageEvent<string>).data).connection;
    void flush();
  });
  events.addEventListener('stale', () => {
    if (!closed) opts?.onStale?.();
  });
  events.addEventListener('reload-error', (e) => {
    if (closed) return;
    try {
      const data = JSON.parse((e as MessageEvent<string>).data) as { error?: string };
      opts?.onReloadError?.(data.error || 'Could not reload extensions.');
    } catch {
      opts?.onReloadError?.('Could not reload extensions.');
    }
  });
  events.addEventListener('open-noggin', (e) => {
    if (closed) return;
    try {
      const data = JSON.parse((e as MessageEvent<string>).data) as { uri?: string };
      if (data.uri) opts?.onOpenNoggin?.(data.uri);
    } catch { /* ignore malformed frame */ }
  });
  events.addEventListener('workspace', (e) => {
    if (closed) return;
    try {
      const data = JSON.parse((e as MessageEvent<string>).data) as {
        workspacePath?: string | null;
        ensureUri?: string | null;
      };
      opts?.onWorkspaceChanged?.({
        workspacePath: data.workspacePath ?? null,
        ensureUri: data.ensureUri ?? null,
      });
    } catch { /* ignore malformed frame */ }
  });
  events.addEventListener('session', (e) => {
    if (closed) return;
    try {
      const data = JSON.parse((e as MessageEvent<string>).data) as ConnectedSessionEventPayload | null;
      opts?.onSession?.(data ?? null);
    } catch { /* ignore malformed frame */ }
  });
  events.addEventListener('host-state', (e) => {
    if (closed) return;
    try {
      const data = JSON.parse((e as MessageEvent<string>).data) as Partial<HostStateEventPayload>;
      if (Array.isArray(data.panes)) {
        opts?.onHostState?.({
          panes: data.panes,
          focusedUri: typeof data.focusedUri === 'string' ? data.focusedUri : null,
        });
      }
    } catch { /* ignore malformed frame */ }
  });
  events.addEventListener('notifications', (e) => {
    if (closed) return;
    try {
      const data = JSON.parse((e as MessageEvent<string>).data) as { notifications?: NogginNotification[] };
      if (Array.isArray(data.notifications)) {
        opts?.onNotifications?.(data.notifications);
      }
    } catch { /* ignore malformed frame */ }
  });
  events.addEventListener('capabilities', (e) => {
    if (closed) return;
    try {
      const data = JSON.parse((e as MessageEvent<string>).data) as CanvasCapabilitiesEventPayload;
      if (data && typeof data === 'object') {
        opts?.onCapabilities?.(data);
      }
    } catch { /* ignore malformed frame */ }
  });
  events.onmessage = (e) => {
    if (closed) return;
    const message = JSON.parse(e.data) as RpcMessage;
    for (const handler of [...messageHandlers]) handler(message);
  };
  events.onerror = () => close();

  async function flush(): Promise<void> {
    if (sending || closed || !connection || queue.length === 0) return;
    sending = true;
    const batch = queue.splice(0);
    try {
      const res = await fetch(`rpc/${connection}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(batch),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch {
      sending = false;
      close();
      return;
    }
    sending = false;
    void flush();
  }

  function close(): void {
    if (closed) return;
    closed = true;
    events.close();
    queue.length = 0;
    for (const handler of [...disconnectHandlers]) {
      try { handler(); } catch { /* swallow */ }
    }
    disconnectHandlers.clear();
    messageHandlers.clear();
  }

  return {
    send(message) {
      if (closed) throw new Error('canvas connection closed');
      queue.push(message);
      void flush();
    },
    onMessage(handler): RpcDisposable {
      messageHandlers.add(handler);
      return { dispose: () => { messageHandlers.delete(handler); } };
    },
    onDisconnect(handler): RpcDisposable {
      if (closed) {
        queueMicrotask(handler);
        return { dispose: () => {} };
      }
      disconnectHandlers.add(handler);
      return { dispose: () => { disconnectHandlers.delete(handler); } };
    },
    close,
  };
}
