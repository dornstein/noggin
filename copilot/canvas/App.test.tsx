import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';

import { App } from './App';

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  closed = false;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  private listeners = new Map<string, Set<(e: Event) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, fn: (e: Event) => void) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }
  emit(type: string, data: unknown) {
    const set = this.listeners.get(type);
    if (!set) return;
    const ev = { data: JSON.stringify(data) } as MessageEvent<string>;
    for (const fn of set) fn(ev);
  }
  close() {
    this.closed = true;
  }
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === 'config') {
      return new Response(JSON.stringify({
        workspacePath: 'C:\\repos\\noggin',
        stack: {
          panes: [{ uri: 'file:///C:/repos/noggin/.noggin.yaml', expanded: true, weight: 1 }],
          focusedUri: 'file:///C:/repos/noggin/.noggin.yaml',
        },
        stale: false,
        canReload: true,
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url === 'workspace/noggins') {
      return new Response(JSON.stringify({
        workspacePath: 'C:\\repos\\noggin',
        noggins: [{ uri: 'file:///C:/repos/noggin/.noggin.yaml', title: 'Noggin Workings', itemsDone: 1, itemsTotal: 2 }],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Canvas App mount stability', () => {
  it('opens a single rpc/events stream without tearing down when settings arrive', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Noggin Workings')).toBeInTheDocument();
    });

    const rpcStreams = FakeEventSource.instances.filter((es) => es.url === 'rpc/events');
    expect(rpcStreams).toHaveLength(1);
    expect(rpcStreams[0].closed).toBe(false);
    expect(screen.queryByText(/Lost the connection/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'C:\\repos\\noggin' })).toBeInTheDocument();

    // External host-state push over SSE updates pane expanded state without remounting.
    act(() => {
      rpcStreams[0].emit('host-state', {
        panes: [{ uri: 'file:///C:/repos/noggin/.noggin.yaml', expanded: false, weight: 1 }],
        focusedUri: 'file:///C:/repos/noggin/.noggin.yaml',
      });
    });
    expect(screen.getByRole('button', { name: 'Expand Noggin Workings' })).toBeInTheDocument();

    // Returning focus calls POST session/activate so the server can switch workspace focus.
    const fetchMock = vi.mocked(fetch);
    const beforeCalls = fetchMock.mock.calls.filter(([u]) => String(u) === 'session/activate').length;
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => {
      const afterCalls = fetchMock.mock.calls.filter(([u]) => String(u) === 'session/activate').length;
      expect(afterCalls).toBeGreaterThan(beforeCalls);
    });
  });
});
