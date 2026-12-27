import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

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
    if (url === 'rpc/events') {
      queueMicrotask(() => {
        if (!this.closed) this.emit('hello', { connection: 'c1' });
      });
    }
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
  emitMessage(data: unknown) {
    if (this.closed) return;
    this.onmessage?.({ data: JSON.stringify(data) } as MessageEvent<string>);
  }
  close() {
    this.closed = true;
  }
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === 'rpc/c1') {
      const batch = JSON.parse(String(init?.body ?? '[]')) as Array<{ id?: string; method?: string; params?: { location?: string } }>;
      const stream = FakeEventSource.instances.find((es) => es.url === 'rpc/events');
      queueMicrotask(() => {
        for (const msg of batch) {
          if (!msg.id) continue;
          if (msg.method === 'noggin.open') {
            const loc = msg.params?.location ?? 'file:///C:/repos/noggin/.noggin.yaml';
            const title = loc.includes('other.noggin.yaml') ? 'Other Plan' : 'Noggin Workings';
            stream?.emitMessage({
              type: 'response',
              id: msg.id,
              result: {
                sessionId: `sess-${loc}`,
                location: loc,
                describe: loc,
                readOnly: false,
                sourceUri: 'file:///C:/repos/noggin/.noggin.yaml',
                snapshot: { schemaVersion: 1, title, items: [] },
              },
            });
          } else if (msg.method === 'settings.values') {
            stream?.emitMessage({
              type: 'response',
              id: msg.id,
              result: { values: {} },
            });
          } else {
            stream?.emitMessage({ type: 'response', id: msg.id, result: {} });
          }
        }
      });
      return new Response(null, { status: 204 });
    }
    if (url === 'config') {
      return new Response(JSON.stringify({
        workspacePath: 'C:\\repos\\noggin',
        stack: {
          panes: [{ uri: 'file:///C:/repos/noggin/.noggin.yaml', expanded: true, weight: 1 }],
          focusedUri: 'file:///C:/repos/noggin/.noggin.yaml',
        },
        stale: false,
        canReload: true,
        canRunSkills: true,
        canRunInNestedSession: true,
        canStartNewSession: true,
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url === 'workspace/noggins') {
      return new Response(JSON.stringify({
        workspacePath: 'C:\\repos\\noggin',
        noggins: [
          { uri: 'file:///C:/repos/noggin/.noggin.yaml', title: 'Noggin Workings', itemsDone: 1, itemsTotal: 2 },
          { uri: 'file:///C:/repos/noggin/other.noggin.yaml', title: 'Other Plan', itemsDone: 0, itemsTotal: 1 },
        ],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Canvas App feedback', () => {
  it('opens the feedback form with only the app details filled in', async () => {
    vi.stubGlobal('navigator', Object.create(navigator, {
      userAgent: { value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Code-Insiders/1.152.0-insider Chrome/156.0 Electron/45.8.2' },
    }));
    render(<App />);
    // The button is replaced once the noggin loads, so wait for that.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Noggin properties' })).toHaveAttribute('title', 'Properties — Noggin Workings');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));

    const opened = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url) === 'attachments/open');
    await waitFor(() => expect(opened()).toHaveLength(1));
    const target = new URL(JSON.parse(String(opened()[0]![1]?.body)).target);
    expect(`${target.origin}${target.pathname}`).toBe('https://github.com/dornstein/noggin/issues/new');
    expect([...target.searchParams]).toEqual([
      ['template', 'feedback.yml'],
      ['app', expect.stringMatching(/^noggin \d+\.\d+\.\d+, Copilot canvas, VS Code 1\.152\.0-insider, Windows$/)],
    ]);
  });
});

describe('Canvas App view source', () => {
  it('opens the source the provider gave, from the properties popover', async () => {
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Noggin properties' })).toHaveAttribute('title', 'Properties — Noggin Workings');
    });
    expect(screen.queryByRole('button', { name: 'View source' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Noggin properties' }));
    await user.click(screen.getByRole('button', { name: 'View source' }));

    const opened = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url) === 'attachments/open');
    await waitFor(() => expect(opened()).toHaveLength(1));
    expect(JSON.parse(String(opened()[0]![1]?.body)).target).toBe('file:///C:/repos/noggin/.noggin.yaml');
  });
});

describe('Canvas App mount stability', () => {
  it('opens a single rpc/events stream without tearing down when settings arrive', async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Noggin properties' })).toHaveAttribute('title', 'Properties — Noggin Workings');
    });

    const rpcStreams = FakeEventSource.instances.filter((es) => es.url === 'rpc/events');
    expect(rpcStreams).toHaveLength(1);
    expect(rpcStreams[0].closed).toBe(false);
    expect(screen.queryByText(/Lost the connection/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Connected session' })).toBeNull();
    expect(screen.queryByRole('toolbar', { name: 'Noggin stack actions' })).toBeNull();

    // Live session SSE push updates context without rendering a duplicate top session rail.
    act(() => {
      rpcStreams[0].emit('session', {
        collaboratorId: 'agent:copilot/sess-1',
        title: 'Rail design',
        workspacePath: 'C:\\repos\\noggin',
        branch: 'users/davidorn/canvas-ui',
        busy: true,
        lastActivityAt: new Date().toISOString(),
      });
    });
    expect(screen.queryByRole('region', { name: 'Connected session' })).toBeNull();

    // External host-state push over SSE switches the open noggin without remounting.
    act(() => {
      rpcStreams[0].emit('host-state', {
        panes: [
          { uri: 'file:///C:/repos/noggin/other.noggin.yaml', expanded: true, weight: 1 },
        ],
        focusedUri: 'file:///C:/repos/noggin/other.noggin.yaml',
      });
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Noggin properties' })).toHaveAttribute('title', 'Properties — Other Plan');
    });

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

    // Opening a noggin from the UI persists via PUT host-state so focus activation never wipes it back to empty.
    const putsBefore = fetchMock.mock.calls.filter(([u, init]) => String(u) === 'host-state' && init?.method === 'PUT').length;
    act(() => {
      rpcStreams[0].emit('open-noggin', { uri: 'file:///C:/repos/noggin/.noggin.yaml' });
    });
    await waitFor(() => {
      const puts = fetchMock.mock.calls.filter(([u, init]) => String(u) === 'host-state' && init?.method === 'PUT');
      expect(puts.length).toBeGreaterThan(putsBefore);
      const lastBody = JSON.parse(String(puts[puts.length - 1]![1]?.body ?? '{}'));
      expect(lastBody.focusedUri).toBe('file:///C:/repos/noggin/.noggin.yaml');
      expect(lastBody.panes).toHaveLength(1);
    });
  });

  it('runs a skill directly on click via split skill rows, remembers mode per skill, opens About dialog, and surfaces errors', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.mocked(fetch);
    let failNextSkill = false;
    const baseImpl = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === 'skills/run') {
        if (failNextSkill) {
          return new Response(JSON.stringify({ ok: false, error: 'chat busy' }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          });
        }
        const payload = JSON.parse(String(init?.body ?? '{}')) as { mode?: string };
        return new Response(JSON.stringify({
          ok: true,
          skill: 'status',
          mode: payload.mode ?? 'nested',
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return baseImpl(input, init);
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' })).toBeInTheDocument();
    });

    // Clicking the main skill body runs immediately in nested session mode (default when available).
    await user.click(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' }));
    await user.click(screen.getByRole('menuitem', { name: /^status/ }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([u]) => String(u) === 'skills/run');
      expect(call).toBeDefined();
      expect(JSON.parse(String(call![1]?.body))).toEqual({
        nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
        skillName: 'status',
        mode: 'nested',
      });
    });

    // Opening the split chevron and picking "Run in current session" runs in current session AND remembers it for that skill.
    await user.click(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' }));
    await user.click(screen.getByRole('menuitem', { name: 'More options for status' }));
    const runInCurrentItem = await screen.findByRole('menuitem', { name: /Run in current session/i });
    fireEvent.click(runInCurrentItem);

    await waitFor(() => {
      const skillCalls = fetchMock.mock.calls.filter(([u]) => String(u) === 'skills/run');
      expect(skillCalls).toHaveLength(2);
      expect(JSON.parse(String(skillCalls[1]![1]?.body))).toEqual({
        nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
        skillName: 'status',
        mode: 'chat',
      });
    });

    // About skill… opens the read-only AboutSkillDialog without changing saved mode.
    await user.click(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' }));
    await user.click(screen.getByRole('menuitem', { name: 'More options for status' }));
    const aboutItem = await screen.findByRole('menuitem', { name: /About skill/i });
    fireEvent.click(aboutItem);
    const aboutDialog = await screen.findByRole('dialog');
    expect(within(aboutDialog).getByText('status')).toBeInTheDocument();
    await user.click(within(aboutDialog).getByRole('button', { name: 'Close' }));

    // Next main-body click runs in the remembered mode ('chat'), and server errors surface in the banner.
    failNextSkill = true;
    await user.click(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' }));
    await user.click(screen.getByRole('menuitem', { name: /^status/ }));
    await waitFor(() => {
      expect(screen.getByText('chat busy')).toBeInTheDocument();
    });
  }, 15_000);

  it('attaches application/vnd.code.symbols when dragging items from Orient view and Details dialog', async () => {
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    const baseImpl = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === 'rpc/c1') {
        const batch = JSON.parse(String(init?.body ?? '[]')) as Array<{ id?: string; method?: string; params?: { location?: string } }>;
        const stream = FakeEventSource.instances.find((es) => es.url === 'rpc/events');
        queueMicrotask(() => {
          for (const msg of batch) {
            if (!msg.id) continue;
            if (msg.method === 'noggin.open') {
              const loc = msg.params?.location ?? 'file:///C:/repos/noggin/.noggin.yaml';
              stream?.emitMessage({
                type: 'response',
                id: msg.id,
                result: {
                  sessionId: `sess-${loc}`,
                  location: loc,
                  describe: loc,
                  readOnly: false,
                  snapshot: {
                    schemaVersion: 1,
                    title: 'Noggin Workings',
                    items: [
                      {
                        key: 'i-drag-1',
                        parentKey: null,
                        title: 'Drag me to chat',
                        status: 'in_progress',
                        createdAt: '2026-12-16T10:00:00.000Z',
                        history: [],
                      },
                    ],
                  },
                },
              });
            } else if (msg.method === 'settings.values') {
              stream?.emitMessage({
                type: 'response',
                id: msg.id,
                result: { values: { 'tree.view': 'orient' } },
              });
            } else {
              stream?.emitMessage({ type: 'response', id: msg.id, result: {} });
            }
          }
        });
        return new Response(null, { status: 204 });
      }
      return baseImpl(input, init);
    });

    const { container } = render(<App />);
    const orientRow = await waitFor(() => {
      const el = container.querySelector('.noggin-slice-row') as HTMLElement | null;
      expect(el).not.toBeNull();
      return el!;
    });

    const setData = vi.fn();
    fireEvent.dragStart(orientRow, { dataTransfer: { setData } });
    expect(setData).toHaveBeenCalledWith(
      'application/vnd.code.symbols',
      expect.stringContaining('Drag me to chat [i-drag-1]'),
    );
    fireEvent.dragEnd(document);

    // Solo-stream header also attaches the drag-to-chat symbol payload.
    const soloHeader = container.querySelector('.noggin-orient-solo-header') as HTMLElement;
    expect(soloHeader).toHaveAttribute('draggable', 'true');
    setData.mockClear();
    fireEvent.dragStart(soloHeader, { dataTransfer: { setData } });
    expect(setData).toHaveBeenCalledWith(
      'application/vnd.code.symbols',
      expect.stringContaining('Drag me to chat [i-drag-1]'),
    );
    fireEvent.dragEnd(document);

    // Open details dialog and drag from its header as well.
    fireEvent.doubleClick(orientRow);
    const dialog = await screen.findByRole('dialog');
    const header = dialog.querySelector('.noggin-details-title-row') as HTMLElement;
    expect(header).toHaveAttribute('draggable', 'true');
    setData.mockClear();
    fireEvent.dragStart(header, { dataTransfer: { setData } });
    expect(setData).toHaveBeenCalledWith(
      'application/vnd.code.symbols',
      expect.stringContaining('Drag me to chat [i-drag-1]'),
    );
    fireEvent.dragEnd(document);
  });
});

describe('Canvas App visibility', () => {
  it('says it can be seen only while its window is showing and it has room and is in view', async () => {
    const observers: Record<string, (entries: unknown[]) => void> = {};
    const observer = (name: string) => class {
      constructor(callback: (entries: unknown[]) => void) { observers[name] ??= callback; }
      observe() {}
      unobserve() {}
      disconnect() {}
    };
    vi.stubGlobal('IntersectionObserver', observer('inView'));
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    try {
      render(<App />);
      const last = () => {
        const calls = vi.mocked(fetch).mock.calls.filter(([url]) => String(url) === 'visibility');
        return JSON.parse(String(calls.at(-1)![1]?.body)).visible;
      };
      expect(last()).toBe(true);
      act(() => observers.inView!([{ isIntersecting: false }]));
      expect(last()).toBe(false);
      act(() => observers.inView!([{ isIntersecting: true }]));
      expect(last()).toBe(true);
      state.mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
      expect(last()).toBe(false);
      act(() => observers.inView!([{ isIntersecting: false }]));
      state.mockReturnValue('visible');
      fireEvent(document, new Event('visibilitychange'));
      expect(last()).toBe(false);
      fireEvent.focus(window);
      expect(last()).toBe(true);
    } finally {
      state.mockRestore();
    }
  });
});
