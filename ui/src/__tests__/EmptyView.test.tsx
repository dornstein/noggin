import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import type { Noggin } from '@noggin/engine';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { CollaboratorPresenceProvider } from '../collaboratorPresence';
import { collaboratorFilter } from '../internal/collaboratorFilter';
import { emptyViewMessage, type EmptyViewContext } from '../internal/EmptyView';
import { NogginTree } from '../NogginTree';
import { NogginSettingsProvider } from '../settings';
import { projectTree } from '../treeOps';
import { mockActions } from './helpers/mockActions';

const ME = 'agent:copilot/me';
const OTHER = 'agent:copilot/other';
const opened: Noggin[] = [];

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});

afterEach(async () => {
  for (const noggin of opened.splice(0)) await noggin.dispose();
  vi.unstubAllGlobals();
});

async function openNoggin(): Promise<Noggin> {
  const noggin = await openMemoryNoggin();
  opened.push(noggin);
  return noggin;
}

async function addItem(noggin: Noggin, by: string, title: string, change: { archived?: true; status?: 'done' } = {}, into?: string) {
  const key = (await noggin.add({ by, title, ...(into ? { placement: { kind: 'into' as const, anchor: into } } : {}) })).targetKey!;
  if (change.status) await noggin.edit({ by, key, status: change.status });
  if (change.archived) await noggin.edit({ by: 'user', key, archived: true });
  return key;
}

function explain(noggin: Noggin, by: string | null, options: Partial<EmptyViewContext> = {}) {
  const { title, detail, hiddenBy } = emptyViewMessage({
    noggin,
    nodes: projectTree(noggin),
    collaborator: by ? collaboratorFilter(noggin, by, new Set()) : null,
    ...options,
  }, ME);
  return [title, detail, hiddenBy];
}

describe('why a view is empty', () => {
  it('says what became of what a person or chat worked on', async () => {
    const noggin = await openNoggin();
    await addItem(noggin, 'user', 'Yours', { archived: true });
    expect(explain(noggin, ME)).toEqual(["This chat hasn't worked on anything yet", undefined, []]);
    expect(explain(noggin, 'user')).toEqual(['Nothing left from you', 'The only item you worked on is archived.', []]);

    const parent = await addItem(noggin, ME, 'Parent');
    await addItem(noggin, ME, 'Child', { archived: true }, parent);
    await noggin.edit({ by: 'user', key: parent, archived: true });
    expect(explain(noggin, ME)).toEqual(['Nothing left from this chat', 'Both items it worked on are archived.', []]);

    await addItem(noggin, ME, 'Finished', { status: 'done' });
    expect(explain(noggin, ME)).toEqual(['Nothing to show from this chat', 'It worked on 3 items: 1 done, 2 archived.', []]);
    expect(explain(noggin, ME, { hiddenStates: ['draft', 'done', 'archived'] })[2]).toEqual(['archived', 'done']);
    expect(explain(noggin, null, { hiddenStates: ['done', 'archived'] })[0]).toBe('Every item is hidden');
  });

  it('tells a search with no match from one whose matches are out of sight', async () => {
    const noggin = await openNoggin();
    await addItem(noggin, ME, 'Old plan', { archived: true });
    expect(explain(noggin, null, { search: ' Zebra ' })).toEqual(['Nothing matches “Zebra”', undefined, []]);
    expect(explain(noggin, ME, { search: 'zebra' })[0]).toBe('Nothing from this chat matches “zebra”');
    expect(explain(noggin, null, { search: 'plan', hiddenStates: ['archived'] }))
      .toEqual(['Nothing to show for “plan”', 'The only match is archived.', ['archived']]);
    expect(explain(noggin, ME, { search: 'plan', lists: 'changes' })[0]).toBe('No recent changes from this chat match “plan”');
  });

});

describe('ways out of an empty view', () => {
  async function setup() {
    const noggin = await openNoggin();
    await addItem(noggin, ME, 'My old task', { archived: true });
    await noggin.edit({ by: OTHER, key: await addItem(noggin, OTHER, 'Their task'), status: 'in_progress' });
    const values = new Map<string, string>();
    const store = createBrowserSettingsStore({
      storage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); },
      } as Storage,
    });
    const location = noggin.location!;
    await store.set('tree.hiddenStates', ['draft', 'archived'], location);
    render(
      <NogginSettingsProvider store={store}>
        <CollaboratorPresenceProvider presence={null} connectedSession={{ collaboratorId: ME }}>
          <NogginTree
            fileId={location}
            nodes={projectTree(noggin)}
            actions={mockActions({ noggin })}
            onSelect={() => {}}
            listWidth={640}
            listHeight={400}
          />
        </CollaboratorPresenceProvider>
      </NogginSettingsProvider>,
    );
    const open = (view: 'orient' | 'natural' | 'flow' | 'timeline') => act(async () => {
      await store.set('tree.view', view, location);
    });
    return { store, location, open, user: userEvent.setup() };
  }
  const button = (name: string) => screen.queryByRole('button', { name });

  it('shows everything again from any view narrowed to this chat', async () => {
    const { open, user } = await setup();
    for (const view of ['orient', 'natural', 'flow'] as const) {
      await open(view);
      await user.click(button('This chat')!);
      expect(screen.getByRole('status'), view).toHaveTextContent('Nothing left from this chatThe only item it worked on is archived.');
      expect(document.querySelector('.noggin-flow-group-name'), view).toBeNull();
      // Orient never lists archived items, so it has no hidden states to lift.
      expect(Boolean(button('Show hidden items')), view).toBe(view !== 'orient');

      await user.click(button('Show everything')!);
      expect(screen.queryByRole('status'), view).toBeNull();
      expect(screen.getAllByText('Their task').length, view).toBeGreaterThan(0);
    }
  }, 15_000);

  it('unhides only the states in the way, and clears a search', async () => {
    const { store, location, open, user } = await setup();
    await open('natural');
    await user.click(button('This chat')!);
    await user.click(button('Show hidden items')!);
    expect(screen.getByText('My old task')).toBeInTheDocument();
    expect(store.get('tree.hiddenStates', location)).toEqual(['draft']);

    for (const view of ['natural', 'timeline'] as const) {
      await open(view);
      await user.type(screen.getByRole('searchbox', { name: 'Search items' }), 'zebra');
      expect(screen.getByRole('status'), view).toHaveTextContent('“zebra”');
      const clear = screen.getAllByRole('button', { name: 'Clear search' }).find((b) => b.classList.contains('noggin-dialog-btn'))!;
      await user.click(clear);
      expect(screen.getByRole('searchbox', { name: 'Search items' })).toHaveValue('');
      expect(screen.getAllByText('My old task').length, view).toBeGreaterThan(0);
    }
  }, 15_000);
});
