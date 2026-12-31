import { beforeEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { NogginSection, resetMemorySectionStates } from '../NogginSection';
import { NogginSettings, NogginInstructionsDialog, type AppSettingId } from '../NogginSettings';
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

const ALL_APP_SETTINGS: readonly AppSettingId[] = [
  'skills.runIn', 'agentTodos.enabled', 'demos.enabled', 'noggin.openInNewChats',
  'agent.sessionStartContext', 'agent.promptContext', 'agent.midTurnNudge', 'agent.progressReminder', 'agent.stopCheck',
  'agent.nextPromptReminder', 'agent.changeSummary', 'agent.subagentContext', 'agent.replaceAskUser',
];

function setup(appSettings: readonly AppSettingId[] | undefined = ALL_APP_SETTINGS) {
  const storage = memoryStorage();
  const store = createBrowserSettingsStore({ storage });
  const ui = render(
    <NogginSettingsProvider store={store}>
      <NogginSettings
        trigger={<button type="button">Global settings</button>}
        appSettings={appSettings}
        agentSettingsDescription="About this app's agents."
      />
    </NogginSettingsProvider>,
  );
  return { store, storage, ...ui };
}

describe('<NogginSettings>', () => {
  it('exposes all nine agent switches, persists edits, and follows changes made elsewhere', async () => {
    const { store, storage } = setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Global settings' }));
    const agent = screen.getByRole('group', { name: 'Agent co-maintenance' });
    expect(within(agent).getAllByRole('checkbox')).toHaveLength(9);
    expect(within(agent).getByLabelText('Agents ask questions in the noggin')).toBeChecked();
    expect(within(agent).getByLabelText('Context at the start of a chat')).toBeChecked();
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

  it('leaves out settings the app doesn\'t use, also when searching', async () => {
    setup(['agent.changeSummary']);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Global settings' }));
    const agent = screen.getByRole('group', { name: 'Agent co-maintenance' });
    expect(within(agent).getAllByRole('checkbox')).toHaveLength(1);
    expect(agent).toHaveTextContent('About this app\'s agents.');
    expect(screen.queryByRole('group', { name: 'Skills' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Agent todos' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Open the noggin in new chats')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Theme')).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox', { name: 'Search settings' }), 'todos');
    expect(screen.getByRole('status')).toHaveTextContent('No settings matching');
  });

  it('saves global display choices, agent todos filters, and global instructions', async () => {
    const { store } = setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Global settings' }));
    await user.click(screen.getByLabelText('Color titles by state'));
    expect(store.get('tree.stateColoredTitles')).toBe(false);
    const wordWrap = screen.getByLabelText('Word wrap');
    expect(wordWrap).not.toBeChecked();
    await user.click(wordWrap);
    expect(store.get('tree.wordWrap')).toBe(true);
    const autoCollapse = screen.getByLabelText('Collapse other panes when opening a noggin');
    expect(autoCollapse).toBeChecked();
    await user.click(autoCollapse);
    expect(store.get('panes.autoCollapseOnOpen')).toBe(false);
    const openInNewChats = screen.getByLabelText('Open the noggin in new chats');
    expect(openInNewChats).toBeChecked();
    await user.click(openInNewChats);
    expect(store.get('noggin.openInNewChats')).toBe(false);
    const ignoreMotion = screen.getByLabelText('Ignore Windows prefers-reduced-motion controls');
    expect(ignoreMotion).not.toBeChecked();
    expect(document.documentElement.dataset.nogginIgnoreReducedMotion).toBeUndefined();
    await user.click(ignoreMotion);
    expect(store.get('ui.ignoreReducedMotion')).toBe(true);
    expect(document.documentElement.dataset.nogginIgnoreReducedMotion).toBe('true');
    await user.selectOptions(screen.getByLabelText('Theme'), 'dark');
    expect(store.get('theme')).toBe('dark');
    const animations = screen.getByLabelText('Animations');
    expect(within(animations).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['Off', 'Simple', 'Neuron', 'Living cell', 'Droplet']);
    expect(document.documentElement.dataset.nogginAnimations).toBeUndefined();
    await user.selectOptions(animations, 'off');
    expect(store.get('ui.animations')).toBe('off');
    expect(document.documentElement.dataset.nogginAnimations).toBe('off');
    await user.selectOptions(animations, 'cell');
    expect(document.documentElement.dataset.nogginAnimations).toBeUndefined();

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

  it('shows a failed save on its own setting, and tries it again', async () => {
    const { store } = setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Global settings' }));
    const save = vi.spyOn(store, 'set').mockRejectedValueOnce(new Error('Disk is read-only'));
    try {
      await user.click(screen.getByLabelText('Context for helper agents'));
      const row = screen.getByLabelText('Context for helper agents').closest('label')!;
      await user.click(await within(row).findByRole('button', { name: 'Saving settings failed' }));
      expect(screen.getByLabelText('Context for helper agents')).not.toBeChecked();
      const details = screen.getByRole('dialog', { name: 'Saving settings failed' });
      expect(details).toHaveTextContent('Disk is read-only');
      await user.click(within(details).getByRole('button', { name: 'Try again' }));
      await waitFor(() => expect(screen.getByLabelText('Context for helper agents')).toBeChecked());
      expect(screen.queryByRole('button', { name: 'Saving settings failed' })).not.toBeInTheDocument();
      expect(store.get('agent.subagentContext')).toBe(true);
    } finally {
      save.mockRestore();
    }
  });

  it('filters global settings via the top search field, expands collapsed matches, and handles Escape/clear', async () => {
    setup();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Global settings' }));

    const search = screen.getByRole('searchbox', { name: 'Search settings' });
    expect(search).toHaveFocus();

    // Collapse Display first, then verify searching finds and expands matching items inside it.
    await user.click(screen.getByRole('button', { name: 'Collapse Display' }));
    expect(screen.queryByLabelText('Theme')).not.toBeInTheDocument();

    await user.type(search, 'dark');
    expect(screen.getByLabelText('Theme')).toBeInTheDocument();
    expect(screen.queryByLabelText('Color titles by state')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Agent co-maintenance' })).not.toBeInTheDocument();

    // Clear button restores full list and previously collapsed state.
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
    expect(screen.queryByLabelText('Theme')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expand Display' })).toHaveAttribute('aria-expanded', 'false');

    // Matches descriptions and multi-word queries across agent settings.
    await user.type(search, 'extra model turn');
    const agent = screen.getByRole('group', { name: 'Agent co-maintenance' });
    expect(within(agent).getAllByRole('checkbox')).toHaveLength(1);
    expect(within(agent).getByLabelText('Require an update before finishing')).toBeInTheDocument();

    // Empty state when nothing matches.
    await user.clear(search);
    await user.type(search, 'zzzz-no-match');
    expect(screen.getByRole('status')).toHaveTextContent('No settings matching “zzzz-no-match”.');

    // First Escape clears the search without closing the dialog; second Escape closes it.
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(search).toHaveValue('');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('<NogginInstructionsDialog>', () => {
  it('edits and saves this noggin agent instructions and links to its source, if it has one', async () => {
    const user = userEvent.setup();
    const noggin = Object.assign(await openMemoryNoggin(), { sourceUri: 'file:///C:/repos/noggin/.noggin.yaml' });
    const store = createBrowserSettingsStore({ storage: memoryStorage() });
    const onViewSource = vi.fn();

    const { rerender } = render(
      <NogginSettingsProvider store={store}>
        <NogginInstructionsDialog
          noggin={noggin}
          onViewSource={onViewSource}
          trigger={<button type="button">Instructions</button>}
        />
      </NogginSettingsProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Instructions' }));
    expect(screen.getByRole('heading', { name: /Instructions for agents/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();

    const fileBtn = screen.getByRole('button', { name: /C:\\repos\\noggin\\\.noggin\.yaml/i });
    await user.click(fileBtn);
    expect(onViewSource).toHaveBeenCalledWith('file:///C:/repos/noggin/.noggin.yaml', { signal: expect.any(AbortSignal) });

    const withoutSource = await openMemoryNoggin();

    rerender(
      <NogginSettingsProvider store={store}>
        <NogginInstructionsDialog
          noggin={withoutSource}
          onViewSource={onViewSource}
          trigger={<button type="button">Instructions</button>}
        />
      </NogginSettingsProvider>,
    );
    expect(screen.queryByRole('button', { name: /noggin\.yaml/i })).not.toBeInTheDocument();
  });

  it('persists collapsed global settings sections in memory across dialog close/reopen and places chevron right of tools', async () => {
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
});
