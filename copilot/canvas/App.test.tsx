import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { resetStoredSkillModes } from '@noggin/ui';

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
  resetStoredSkillModes();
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
        canRunSkills: true,
        canRunWorkflows: true,
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url === 'workflows') {
      return new Response(JSON.stringify({ runs: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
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
    expect(screen.queryByRole('region', { name: 'Connected session' })).toBeNull();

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
          mode: payload.mode ?? 'workflow',
          ...(payload.mode !== 'chat' ? {
            run: {
              runId: 'wf-7',
              collaboratorId: 'workflow:copilot/wf-7',
              nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
              skillName: 'status',
              status: 'running',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          } : {}),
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

    // Clicking the main skill body runs immediately in workflow mode (no run dialog).
    await user.click(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' }));
    await user.click(screen.getByRole('menuitem', { name: /^status/ }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([u]) => String(u) === 'skills/run');
      expect(call).toBeDefined();
      expect(JSON.parse(String(call![1]?.body))).toEqual({
        nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
        skillName: 'status',
        mode: 'workflow',
      });
    });

    // Opening the split chevron and picking "Run in chat" runs in chat AND remembers chat for that skill.
    await user.click(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' }));
    await user.click(screen.getByRole('menuitem', { name: 'More options for status' }));
    const runInChatItem = await screen.findByRole('menuitem', { name: /Run in chat/i });
    fireEvent.click(runInChatItem);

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
  });
});
