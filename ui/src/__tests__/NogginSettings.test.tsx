import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { NogginSettings, PerNogginSettings } from '../NogginSettings';
import { NogginSettingsProvider } from '../settings';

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
    const ignoreMotion = screen.getByLabelText('Ignore Windows prefers-reduced-motion controls');
    expect(ignoreMotion).not.toBeChecked();
    expect(document.documentElement.dataset.nogginIgnoreReducedMotion).toBeUndefined();
    await user.click(ignoreMotion);
    expect(store.get('ui.ignoreReducedMotion')).toBe(true);
    expect(document.documentElement.dataset.nogginIgnoreReducedMotion).toBe('true');
    await user.selectOptions(screen.getByLabelText('Theme'), 'dark');
    expect(store.get('theme')).toBe('dark');

    // Per-noggin settings live in PerNogginSettings, not Global settings.
    expect(screen.queryByLabelText('Show before each title')).not.toBeInTheDocument();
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
    await user.selectOptions(screen.getByLabelText('Show before each title'), 'key');
    await user.selectOptions(screen.getByLabelText('Tree view'), 'flow');
    const states = screen.getByRole('group', { name: 'Visible item states' });
    await user.click(within(states).getByRole('checkbox', { name: 'Done' }));
    await user.click(screen.getByRole('checkbox', { name: 'Auto-fold matching details' }));

    expect(store.get('tree.show', locA)).toBe('key');
    expect(store.get('tree.view', locA)).toBe('flow');
    expect(store.get('tree.hiddenStates', locA)).toEqual(['archived', 'done']);
    expect(store.get('tree.autoFold', locA)).toBe(true);

    // A different noggin keeps its own defaults.
    expect(store.get('tree.show', locB)).toBe('path');
    expect(store.get('tree.view', locB)).toBe('natural');
    expect(store.get('tree.hiddenStates', locB)).toEqual(['archived']);
    expect(store.get('tree.autoFold', locB)).toBe(false);

    // Per-noggin title and instructions editors are embedded.
    const titleInput = screen.getByLabelText('Noggin title') as HTMLInputElement;
    await user.type(titleInput, 'Repo A{Enter}');
    expect(nogginA.title).toBe('Repo A');
    const instructions = screen.getByRole('group', { name: 'Instructions for agents' });
    expect(within(instructions).getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });
});
