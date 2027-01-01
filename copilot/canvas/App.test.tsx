import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { App } from './App';
import type { PanelConfig, PanelUpdates } from './panel-requests';

const NOGGIN = 'file:///C:/repos/noggin/.noggin.yaml';
const OTHER = 'file:///C:/repos/noggin/other.noggin.yaml';
const paneOf = (uri: string) => ({ panes: [{ uri, expanded: true, weight: 1 }], focusedUri: uri });

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  closed = false;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, fn: (e: MessageEvent<string>) => void) {
    if (type !== 'hello') return;
    queueMicrotask(() => fn({ data: JSON.stringify({ connection: 'c1' }) } as MessageEvent<string>));
  }
  close() {
    this.closed = true;
  }
}

/** The panel's backend: answers by method name, and records what it's asked. */
let answers: Record<string, (params: any) => unknown>;
let asked: Array<{ method: string; params: any }>;
const askedFor = (method: string) => asked.filter((request) => request.method === method).map(({ params }) => params);

function receive(message: unknown) {
  FakeEventSource.instances.at(-1)!.onmessage?.({ data: JSON.stringify(message) } as MessageEvent<string>);
}

function sendUpdate<Name extends keyof PanelUpdates>(name: Name, params: PanelUpdates[Name]) {
  act(() => receive({ type: 'notification', method: `app.${name}`, params }));
}

function openedNoggin(location: string, items: unknown[] = []) {
  return {
    sessionId: `sess-${location}`,
    location,
    describe: location,
    readOnly: false,
    sourceUri: NOGGIN,
    snapshot: { schemaVersion: 1, title: location === OTHER ? 'Other Plan' : 'Noggin Workings', items },
  };
}

const CONFIG: PanelConfig = {
  location: null,
  workspacePath: 'C:\\repos\\noggin',
  session: null,
  stack: paneOf(NOGGIN),
  notifications: [],
  vscodeWait: null,
  stale: false,
  canReload: true,
  canRunSkills: true,
  canRunInNestedSession: true,
  canStartNewSession: true,
  canRenameChats: true,
  startOnThisChat: false,
  returnKeyboardMs: 0,
};

beforeEach(() => {
  FakeEventSource.instances = [];
  asked = [];
  answers = {
    'noggin.open': ({ location }) => openedNoggin(location),
    'settings.values': () => ({ values: {} }),
    'app.config': () => CONFIG,
    'app.stack.read': () => paneOf(NOGGIN),
    'app.workspace.noggins': () => ({
      workspacePath: CONFIG.workspacePath,
      noggins: [
        { uri: NOGGIN, title: 'Noggin Workings', itemsDone: 1, itemsTotal: 2 },
        { uri: OTHER, title: 'Other Plan', itemsDone: 0, itemsTotal: 1 },
      ],
    }),
  };
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe('rpc/c1');
    for (const { id, type, method, params } of JSON.parse(String(init.body))) {
      if (type !== 'request') continue;
      asked.push({ method, params });
      void Promise.resolve(params)
        .then(answers[method] ?? (() => ({})))
        .then(
          (result) => receive({ type: 'response', id, result }),
          (error) => receive({ type: 'error', id, error: { code: error.code ?? 'rpc.handler-error', message: error.message } }),
        );
    }
    return new Response(null, { status: 204 });
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Canvas App starting on this chat', () => {
  it.each([[true, 'This chat: Mine'], [false, 'Everything']])('when startOnThisChat is %s, starts on "%s"', async (startOnThisChat, pressed) => {
    answers['app.config'] = () => ({ ...CONFIG, startOnThisChat, session: { collaboratorId: 'agent:copilot/me', title: 'Mine' } });
    render(<App />);
    const scope = within(await screen.findByRole('group', { name: 'Whose items to show' }));
    await waitFor(() => expect(scope.getByRole('button', { name: pressed })).toHaveAttribute('aria-pressed', 'true'));
    fireEvent.click(scope.getByRole('button', { name: 'Everything' }));
    expect(scope.getByRole('button', { name: 'Everything' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('does not offer to archive the current chat when its live entry says it is archived', async () => {
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    const me = 'agent:copilot/me';
    const timestamp = '2026-12-31T20:00:00.000Z';
    answers['app.config'] = () => ({
      ...CONFIG,
      startOnThisChat: true,
      session: {
        collaboratorId: me,
        title: 'Mine',
        isMain: false,
        sessions: [{ collaboratorId: me, isArchived: true }],
      },
    });
    answers['noggin.open'] = ({ location }) => openedNoggin(location, [{
      key: 'i-archived',
      parentKey: null,
      title: 'Archived work',
      status: 'done',
      archived: true,
      createdAt: timestamp,
      createdBy: me,
      history: [{ kind: 'created', timestamp, by: me }],
    }]);
    answers['settings.values'] = () => ({ values: { 'tree.view': 'orient' } });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Nothing left from this chat')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Archive chat' })).toBeNull();
    });
  });
});

describe('Canvas App opened by itself', () => {
  it.each([[5_000, 1], [0, 0]])('with returnKeyboardMs %i, asks %i time(s) for the keyboard to go back', async (returnKeyboardMs, times) => {
    answers['app.config'] = () => ({ ...CONFIG, returnKeyboardMs });
    render(<App />);
    await screen.findByRole('button', { name: 'Send feedback' });
    await waitFor(() => expect(askedFor('noggin.open')).toHaveLength(1));
    fireEvent.focus(window);
    await new Promise((resolve) => { setTimeout(resolve, 100); });
    expect(askedFor('app.keyboard.return')).toHaveLength(times);
  });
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

    await waitFor(() => expect(askedFor('app.attachment.open')).toHaveLength(1));
    const target = new URL(askedFor('app.attachment.open')[0].target);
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

    await waitFor(() => expect(askedFor('app.attachment.open')).toEqual([{ target: NOGGIN }]));
  });
});

describe('Canvas Markdown export', () => {
  it('exports the whole noggin from the global menu, with notes only when selected', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    const timestamp = '2026-12-29T12:00:00.000Z';
    answers['noggin.open'] = ({ location }) => openedNoggin(location, [
      { key: 'visible', title: 'Current work', status: 'pending', parentKey: null, createdAt: timestamp, history: [] },
      {
        key: 'archive', title: 'Archived work', status: 'done', archived: true, parentKey: null, createdAt: timestamp,
        history: [{ kind: 'note', text: 'An optional note', timestamp, by: 'user' }],
      },
    ]);
    answers['settings.values'] = ({ noggin }) => ({ values: noggin ? { 'tree.view': 'markdown' } : {} });
    let save = false;
    answers['app.markdown.save'] = () => save;
    render(<App />);

    const openExport = await screen.findByRole('button', { name: 'Export to Markdown…' });
    expect(within(screen.getByRole('radiogroup', { name: 'Views' })).getByRole('radio', { name: 'Natural' }))
      .toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('radio', { name: 'Markdown' })).toBeNull();
    expect(screen.queryByText('Archived work')).toBeNull();

    await user.click(openExport);
    const dialog = within(screen.getByRole('dialog', { name: 'Export to Markdown' }));
    expect(dialog.queryByText(/Whole noggin/)).toBeNull();
    const notes = dialog.getByRole('checkbox', { name: 'Include notes' });
    expect(notes).not.toBeChecked();
    const copy = dialog.getByRole('button', { name: 'Copy to Clipboard' });
    await user.click(copy);
    await dialog.findByText('Copied to clipboard');
    const text = await navigator.clipboard.readText();
    expect(text).toContain('Current work');
    expect(text).toContain('Archived work');
    expect(text).not.toContain('An optional note');

    await user.click(notes);
    await user.click(copy);
    const withNotes = await navigator.clipboard.readText();
    expect(withNotes).toContain('An optional note');
    const saveAs = dialog.getByRole('button', { name: 'Save as…' });
    await user.click(saveAs);
    await waitFor(() => expect(saveAs).toBeEnabled());
    expect(askedFor('app.markdown.save')).toEqual([{ text: withNotes, sourceUri: NOGGIN }]);
    expect(notes).toBeChecked();

    save = true;
    await user.click(saveAs);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Export to Markdown' })).toBeNull());
    await user.click(openExport);
    expect(screen.getByRole('checkbox', { name: 'Include notes' })).not.toBeChecked();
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

    // Live session updates change the context without rendering a duplicate top session rail.
    sendUpdate('session', {
      collaboratorId: 'agent:copilot/sess-1',
      title: 'Rail design',
      workspacePath: 'C:\\repos\\noggin',
      branch: 'users/davidorn/canvas-ui',
      busy: true,
      lastActivityAt: new Date().toISOString(),
    });
    expect(screen.queryByRole('region', { name: 'Connected session' })).toBeNull();

    // Opening another noggin elsewhere switches to it without remounting.
    answers['app.stack.read'] = () => paneOf(OTHER);
    sendUpdate('stack', paneOf(OTHER));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Noggin properties' })).toHaveAttribute('title', 'Properties — Other Plan');
    });

    // Returning focus looks again at what's open and what's in the workspace.
    const looks = () => [askedFor('app.stack.read').length, askedFor('app.workspace.noggins').length];
    const before = looks();
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => {
      expect(looks()[0]).toBeGreaterThan(before[0]!);
      expect(looks()[1]).toBeGreaterThan(before[1]!);
    });

    // A noggin the user opens is saved, so looking again on focus never closes it.
    expect(askedFor('app.stack.save')).toEqual([]);
    sendUpdate('openNoggin', { uri: NOGGIN });
    await waitFor(() => expect(askedFor('app.stack.save')).toEqual([paneOf(NOGGIN)]));
  });

  it("says when VS Code isn't answering, and stops once it does", async () => {
    answers['app.config'] = () => ({ ...CONFIG, vscodeWait: { waitingMs: 60_000, ageMs: 240_000 } });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: "VS Code isn't answering" }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Chat names and status4m old');

    sendUpdate('vscodeWait', null);
    expect(screen.queryByRole('button', { name: "VS Code isn't answering" })).toBeNull();
  });

  it('runs a skill directly on click via split skill rows, opens About dialog, and shows a failure on the skills button', async () => {
    const user = userEvent.setup();
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' })).toBeInTheDocument();
    });

    // Clicking the main skill body runs immediately in nested session mode (default when available).
    await user.click(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' }));
    await user.click(screen.getByRole('menuitem', { name: /^status/ }));

    await waitFor(() => {
      expect(askedFor('app.skill.run')).toEqual([{ nogginUri: NOGGIN, skillName: 'status', mode: 'nested' }]);
    });

    // Opening the split chevron and picking "Run in current chat" runs it there just this once.
    await user.click(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' }));
    await user.click(screen.getByRole('menuitem', { name: 'More options for status' }));
    const runInCurrentItem = await screen.findByRole('menuitem', { name: /Run in current chat/i });
    fireEvent.click(runInCurrentItem);

    await waitFor(() => {
      expect(askedFor('app.skill.run')[1]).toEqual({ nogginUri: NOGGIN, skillName: 'status', mode: 'chat' });
    });

    // About skill… opens the read-only AboutSkillDialog without changing saved mode.
    await user.click(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' }));
    await user.click(screen.getByRole('menuitem', { name: 'More options for status' }));
    const aboutItem = await screen.findByRole('menuitem', { name: /About skill/i });
    fireEvent.click(aboutItem);
    const aboutDialog = await screen.findByRole('dialog');
    expect(within(aboutDialog).getByText('status')).toBeInTheDocument();
    await user.click(within(aboutDialog).getByRole('button', { name: 'Close' }));

    // A failure shows on the button the menu opened from, and Try again runs the same thing again.
    answers['app.skill.run'] = () => { throw new Error('chat busy'); };
    await user.click(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' }));
    await user.click(screen.getByRole('menuitem', { name: /^status/ }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' })).toHaveAttribute('title', expect.stringMatching(/failed$/));
    });
    await user.click(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' }));
    const popup = await screen.findByRole('dialog', { name: /failed$/ });
    expect(within(popup).getByText('chat busy')).toBeInTheDocument();

    answers['app.skill.run'] = () => ({});
    await user.click(within(popup).getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Run skill (Noggin Workings)' })).toHaveAttribute('title', expect.not.stringMatching(/failed$/));
    });
    expect(askedFor('app.skill.run').at(-1)).toEqual({ nogginUri: NOGGIN, skillName: 'status', mode: 'nested' });
  }, 15_000);

  it('attaches application/vnd.code.symbols when dragging items from Orient view and Details dialog', async () => {
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    answers['noggin.open'] = ({ location }) => openedNoggin(location, [{
      key: 'i-drag-1',
      parentKey: null,
      title: 'Drag me to chat',
      status: 'in_progress',
      createdAt: '2026-12-16T10:00:00.000Z',
      history: [],
    }]);
    answers['settings.values'] = () => ({ values: { 'tree.view': 'orient' } });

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

    // The stream's heading is that same row, so there's only one place to drag from.
    expect(orientRow).toHaveAttribute('draggable', 'true');
    expect(orientRow.closest('.noggin-orient-solo-header')).not.toBeNull();
    expect(container.querySelectorAll('.noggin-slice-row')).toHaveLength(1);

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

describe('Canvas App demos', () => {
  it('shows a sample to play on without changing what this chat has open, and goes back on Start over', async () => {
    const user = userEvent.setup();
    answers['settings.values'] = () => ({ values: { 'demos.enabled': true } });
    answers['noggin.open'] = ({ location }) => {
      const opened = openedNoggin(location);
      return location.startsWith('memory:') ? { ...opened, snapshot: { ...opened.snapshot, title: 'A sample' } } : opened;
    };
    const showing = async (title: string) => waitFor(() => {
      expect(screen.getByRole('button', { name: 'Noggin properties' })).toHaveAttribute('title', `Properties — ${title}`);
    });
    render(<App />);
    await showing('Noggin Workings');
    await user.click(await screen.findByRole('button', { name: 'Run' }));
    await showing('A sample');
    act(() => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(askedFor('app.stack.read').length).toBeGreaterThan(0));
    await showing('A sample');

    await user.click(await screen.findByRole('button', { name: 'Stop' }));
    await user.click(await screen.findByRole('button', { name: 'Start over' }));
    await showing('Noggin Workings');
    expect(askedFor('app.stack.save')).toEqual([]);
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
      const reports = (visible: boolean) => waitFor(() => expect(askedFor('app.visibility').at(-1)).toEqual({ visible }));
      await reports(true);
      act(() => observers.inView!([{ isIntersecting: false }]));
      await reports(false);
      act(() => observers.inView!([{ isIntersecting: true }]));
      await reports(true);
      state.mockReturnValue('hidden');
      fireEvent(document, new Event('visibilitychange'));
      await reports(false);
      act(() => observers.inView!([{ isIntersecting: false }]));
      state.mockReturnValue('visible');
      const before = askedFor('app.visibility').length;
      fireEvent(document, new Event('visibilitychange'));
      await waitFor(() => expect(askedFor('app.visibility').length).toBeGreaterThan(before));
      await reports(false);
      fireEvent.focus(window);
      await reports(true);
    } finally {
      state.mockRestore();
    }
  });
});
