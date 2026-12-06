import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { NogginSettings } from '../NogginSettings';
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

function setup(onOpenInstructions = vi.fn()) {
  const storage = memoryStorage();
  const store = createBrowserSettingsStore({ storage });
  const ui = render(
    <NogginSettingsProvider store={store}>
      <NogginSettings
        trigger={<button type="button">Settings</button>}
        onOpenInstructions={onOpenInstructions}
      />
    </NogginSettingsProvider>,
  );
  return { store, storage, ...ui };
}

describe('<NogginSettings>', () => {
  it('exposes all seven agent switches, persists edits, and follows changes made elsewhere', async () => {
    const { store, storage } = setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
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
    expect(screen.getByRole('button', { name: 'Settings' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByLabelText('Require an update before finishing')).toBeChecked();
  });

  it('saves display choices and state filters in the shared settings store', async () => {
    const onOpenInstructions = vi.fn();
    const { store } = setup(onOpenInstructions);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
    await user.click(screen.getByLabelText('Color titles by state'));
    expect(store.get('tree.stateColoredTitles')).toBe(false);
    await user.selectOptions(screen.getByLabelText('Theme'), 'dark');
    await user.selectOptions(screen.getByLabelText('Show before each title'), 'key');
    await user.selectOptions(screen.getByLabelText('Tree view'), 'flow');
    expect(store.get('theme')).toBe('dark');
    expect(store.get('tree.show')).toBe('key');
    expect(store.get('tree.view')).toBe('flow');

    const states = screen.getByRole('group', { name: 'Visible item states' });
    await user.click(within(states).getByRole('checkbox', { name: 'Done' }));
    expect(store.get('tree.hiddenStates')).toEqual(['done']);
    await user.click(within(states).getByRole('checkbox', { name: 'Done' }));
    expect(store.get('tree.hiddenStates')).toEqual([]);
    const todos = screen.getByRole('group', { name: 'Visible todo states' });
    await user.click(within(todos).getByRole('checkbox', { name: 'Unknown status' }));
    expect(store.get('agentTodos.hiddenStatuses')).toEqual(['unknown']);
    await user.click(screen.getByLabelText('Expand the agent todos panel'));
    expect(store.get('agentTodos.open')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Instructions for agents' }));
    expect(onOpenInstructions).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows failed saves without claiming success, and clears the error on a successful retry', async () => {
    const { store } = setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Settings' }));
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
