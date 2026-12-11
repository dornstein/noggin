import { beforeEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { NogginSection, resetMemorySectionStates } from '../NogginSection';
import { NogginSettings, PerNogginSettings } from '../NogginSettings';
import { NogginSettingsProvider } from '../settings';

beforeEach(() => {
  resetMemorySectionStates();
});

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => { data.delete(key); },
    setItem: (key, value) => { data.set(key, value); },
  };
}

function setup() {
  const storage = memoryStorage();
  const store = createBrowserSettingsStore({ storage });
  const ui = render(
    <NogginSettingsProvider store={store}>
      <NogginSettings trigger={<button type="button">Global settings</button>} />
    </NogginSettingsProvider>,
  );
  return { store, storage, ...ui };
}

describe('<NogginSettings>', () => {
  it('exposes all seven agent switches, persists edits, and follows changes made elsewhere', async () => {
    const { store, storage } = setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Global settings' }));
    const agent = screen.getByRole('group', { name: 'Agent co-maintenance' });
    expect(within(agent).getAllByRole('checkbox')).toHaveLength(7);
    expect(within(agent).getByLabelText('Context at session start')).toBeChecked();
    expect(within(agent).getByLabelText('Require an update before finishing')).not.toBeChecked();
    expect(within(agent).getByLabelText('Remind on the next prompt')).not.toBeChecked();
    expect(within(agent).getByLabelText('Context for helper agents')).not.toBeChecked();
    expect(within(agent).getByLabelText('Require an update before finishing').getAttribute('aria-describedby')).toBeTruthy();
    expect(agent).toHaveTextContent('Costs an extra model turn.');

    await user.click(within(agent).getByLabelText('Require an update before finishing'));
    expect(createBrowserSettingsStore({ storage }).get('agent.stopCheck')).toBe(true);
    await act(async () => { await store.set('agent.promptContext', false); });
    expect(within(agent).getByLabelText('Context on each prompt')).not.toBeChecked();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Global settings' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Global settings' }));
    expect(screen.getByLabelText('Require an update before finishing')).toBeChecked();
  });

  it('saves global display choices, agent todos filters, and global instructions', async () => {
    const { store } = setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Global settings' }));
    await user.click(screen.getByLabelText('Color titles by state'));
    expect(store.get('tree.stateColoredTitles')).toBe(false);
    const autoCollapse = screen.getByLabelText('Collapse other panes when opening a noggin');
    expect(autoCollapse).toBeChecked();
    await user.click(autoCollapse);
    expect(store.get('panes.autoCollapseOnOpen')).toBe(false);
    const ignoreMotion = screen.getByLabelText('Ignore Windows prefers-reduced-motion controls');
    expect(ignoreMotion).not.toBeChecked();
    expect(document.documentElement.dataset.nogginIgnoreReducedMotion).toBeUndefined();
    await user.click(ignoreMotion);
    expect(store.get('ui.ignoreReducedMotion')).toBe(true);
    expect(document.documentElement.dataset.nogginIgnoreReducedMotion).toBe('true');
    await user.selectOptions(screen.getByLabelText('Theme'), 'dark');
    expect(store.get('theme')).toBe('dark');

    // Per-noggin settings live in PerNogginSettings, not Global settings.
    expect(screen.queryByLabelText('Title prefix')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tree view')).not.toBeInTheDocument();

    expect(screen.queryByRole('group', { name: 'Visible todo states' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Expand the agent todos panel')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Show the agent todos panel'));
    expect(store.get('agentTodos.enabled')).toBe(false);

    const instructions = screen.getByRole('group', { name: 'Instructions for agents' });
    expect(within(instructions).getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('shows failed saves without claiming success, and clears the error on a successful retry', async () => {
    const { store } = setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Global settings' }));
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const save = vi.spyOn(store, 'set').mockRejectedValueOnce(new Error('Disk is read-only'));
    try {
      await user.click(screen.getByLabelText('Context for helper agents'));
      expect(await screen.findByRole('alert')).toHaveTextContent('Not saved: Disk is read-only');
      expect(screen.getByLabelText('Context for helper agents')).not.toBeChecked();
      expect(log).toHaveBeenCalled();
      await user.click(screen.getByLabelText('Context for helper agents'));
      await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
      expect(store.get('agent.subagentContext')).toBe(true);
    } finally {
      save.mockRestore();
      log.mockRestore();
    }
  });
});

describe('<PerNogginSettings>', () => {
  it('saves per-noggin tree settings independently per noggin and embeds this noggin instructions', async () => {
    const nogginA = await openMemoryNoggin();
    const locA = 'file:///repo-a/.noggin.yaml';
    const locB = 'file:///repo-b/.noggin.yaml';
    const store = createBrowserSettingsStore({ storage: memoryStorage() });
    render(
      <NogginSettingsProvider store={store}>
        <PerNogginSettings
          noggin={nogginA}
          location={locA}
          trigger={<button type="button">Noggin settings</button>}
        />
      </NogginSettingsProvider>,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Noggin settings' }));
    await user.selectOptions(screen.getByLabelText('Title prefix'), 'key');

    // Toolbar-managed controls are omitted from Noggin settings.
    expect(screen.queryByLabelText('Tree view')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Visible item states' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Auto-fold matching details' })).not.toBeInTheDocument();

    expect(store.get('item.titlePrefix', locA)).toBe('key');

    // A different noggin keeps its own defaults.
    expect(store.get('item.titlePrefix', locB)).toBe('path');

    // Per-noggin title and instructions editors are embedded.
    const titleInput = screen.getByLabelText('Noggin title') as HTMLInputElement;
    await user.type(titleInput, 'Repo A{Enter}');
    expect(nogginA.title).toBe('Repo A');
    const instructions = screen.getByRole('group', { name: 'Instructions for agents' });
    expect(within(instructions).getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('groups archived collaborators into People, Agents, and Workflows and restores them', async () => {
    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        collaborators: [
          {
            id: 'agent:copilot/active-1',
            name: 'Active chat',
            color: 0,
            firstSeenAt: '2026-12-10T10:00:00.000Z',
            lastSeenAt: '2026-12-10T10:05:00.000Z',
          },
          {
            id: 'agent:copilot/old-1',
            name: 'YAML parser spike',
            color: 2,
            firstSeenAt: '2026-11-16T10:00:00.000Z',
            lastSeenAt: '2026-11-18T10:00:00.000Z',
            archived: true,
          },
          {
            id: 'user',
            color: 1,
            firstSeenAt: '2026-11-10T10:00:00.000Z',
            lastSeenAt: '2026-11-12T10:00:00.000Z',
            archived: true,
          },
        ],
        items: [],
      },
    });
    const archivedRun = {
      runId: 'wf-arch',
      collaboratorId: 'workflow:copilot/wf-arch',
      nogginUri: 'file:///repo-a/.noggin.yaml',
      skillName: 'progress-report',
      displayName: 'progress-report: Sprint',
      status: 'completed' as const,
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-01T10:05:00.000Z',
      archived: true,
    };
    const onRestore = vi.fn();
    const store = createBrowserSettingsStore({ storage: memoryStorage() });
    render(
      <NogginSettingsProvider store={store}>
        <PerNogginSettings
          noggin={noggin}
          location="file:///repo-a/.noggin.yaml"
          workflowRuns={[archivedRun]}
          workflowActions={{ onRestore }}
          trigger={<button type="button">Noggin settings</button>}
        />
      </NogginSettingsProvider>,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Noggin settings' }));

    const list = screen.getByRole('list', { name: 'Archived collaborators' });
    expect(
      Array.from(list.querySelectorAll('.noggin-settings-archived-group-header')).map((el) => el.textContent),
    ).toEqual(['People', 'Agents', 'Workflows']);
    expect(
      within(list).getAllByRole('listitem').map((el) => el.querySelector('.noggin-settings-archived-name')?.textContent),
    ).toEqual(['you', 'YAML parser spike', 'progress-report: Sprint']);
    expect(within(list).queryByText('Active chat')).toBeNull();

    await user.click(within(list).getByRole('button', { name: 'Restore YAML parser spike' }));
    expect(noggin.collaborators.find((c) => c.id === 'agent:copilot/old-1')?.archived).toBeUndefined();
    expect(within(list).queryByText('YAML parser spike')).toBeNull();
    expect(
      Array.from(list.querySelectorAll('.noggin-settings-archived-group-header')).map((el) => el.textContent),
    ).toEqual(['People', 'Workflows']);

    await user.click(within(list).getByRole('button', { name: 'Restore progress-report: Sprint' }));
    expect(onRestore).toHaveBeenCalledWith(archivedRun);
  });

  it('persists collapsed settings sections in memory across dialog close/reopen and places chevron right of tools', async () => {
    const user = userEvent.setup();
    const { store } = setup();
    await user.click(screen.getByRole('button', { name: 'Global settings' }));

    const toggle = screen.getByRole('button', { name: 'Collapse Display' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Theme')).toBeInTheDocument();

    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'Expand Display' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Theme')).not.toBeInTheDocument();

    // Closing and reopening preserves the collapsed state in memory without writing to settings storage.
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Global settings' }));
    expect(screen.getByRole('button', { name: 'Expand Display' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText('Theme')).not.toBeInTheDocument();
    expect(store.get('theme')).toBe('system');
    await user.keyboard('{Escape}');
  });

  it('supports controlled NogginSection open/onOpenChange and places chevron right of tools', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const { container } = render(
      <NogginSection
        title="Custom"
        collapsible
        open={false}
        onOpenChange={onOpenChange}
        tools={<button type="button">Action</button>}
      >
        <div>Body content</div>
      </NogginSection>,
    );
    expect(screen.queryByText('Body content')).not.toBeInTheDocument();
    const headerRight = container.querySelector('.noggin-section-card-header-right')!;
    const buttons = within(headerRight as HTMLElement).getAllByRole('button');
    expect(buttons[0]).toHaveTextContent('Action');
    expect(buttons[1]).toHaveAttribute('aria-label', 'Expand Custom');
    await user.click(buttons[1]);
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it('links to the noggin file in PerNogginSettings only when location is a file:// URI', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin();
    const store = createBrowserSettingsStore({ storage: memoryStorage() });
    const onOpenLocation = vi.fn();

    const { rerender } = render(
      <NogginSettingsProvider store={store}>
        <PerNogginSettings
          noggin={noggin}
          location="file:///C:/repos/noggin/.noggin.yaml"
          onOpenLocation={onOpenLocation}
          trigger={<button type="button">Noggin settings</button>}
        />
      </NogginSettingsProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Noggin settings' }));
    const fileBtn = screen.getByRole('button', { name: /C:\\repos\\noggin\\\.noggin\.yaml/i });
    await user.click(fileBtn);
    expect(onOpenLocation).toHaveBeenCalledWith('file:///C:/repos/noggin/.noggin.yaml');

    rerender(
      <NogginSettingsProvider store={store}>
        <PerNogginSettings
          noggin={noggin}
          location="https://example.com/public.yaml"
          onOpenLocation={onOpenLocation}
          trigger={<button type="button">Noggin settings</button>}
        />
      </NogginSettingsProvider>,
    );
    expect(screen.queryByRole('button', { name: /example\.com/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Applies only to https:\/\/example\.com\/public\.yaml\./)).toBeInTheDocument();
  });
});
