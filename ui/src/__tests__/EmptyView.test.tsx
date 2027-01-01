import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import type { Noggin } from '@noggin/engine';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { collaboratorDisplayName } from '../activity';
import { CollaboratorPresenceProvider } from '../collaboratorPresence';
import { collaboratorFilter } from '../internal/collaboratorFilter';
import { EmptyView, emptyViewMessage, hasUnfinishedAssociatedWork, type EmptyViewContext } from '../internal/EmptyView';
import { NogginNotificationsProvider, type NogginNotification } from '../NogginNotificationsProvider';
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
  }, ME, (id, name) => name ?? collaboratorDisplayName(id));
  return [title, detail, hiddenBy];
}

describe('why a view is empty', () => {
  it('says what became of what a person or chat worked on', async () => {
    const noggin = await openNoggin();
    await addItem(noggin, 'user', 'Yours', { archived: true });
    expect(explain(noggin, ME)).toEqual(["This chat hasn't worked on anything yet", undefined, []]);
    expect(explain(noggin, 'user')).toEqual(['Nothing left from you', 'The only item you worked on is archived.', []]);

    const priya = 'person:email/priya@example.com';
    await addItem(noggin, priya, 'Hers', { archived: true });
    await addItem(noggin, priya, 'Also hers', { archived: true });
    expect(explain(noggin, priya)[1]).toBe('Both items they worked on are archived.');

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
  async function setup({
    hostArchive = false,
    hasCard = false,
    isMain = false,
    busy = false,
  }: {
    hostArchive?: boolean;
    hasCard?: boolean;
    isMain?: boolean;
    busy?: boolean;
  } = {}) {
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
    const notifications: NogginNotification[] = hasCard
      ? [{
          id: 'card-1',
          seq: 1,
          nogginUri: location,
          collaboratorId: ME,
          summary: 'Waiting for a decision',
          choices: [],
          allowReply: false,
          createdAt: '2026-12-31T16:00:00.000Z',
          updatedAt: '2026-12-31T16:00:00.000Z',
        }]
      : [];
    const onArchiveSession = vi.fn(async (_id: string) => {});
    await store.set('tree.hiddenStates', ['draft', 'archived'], location);
    render(
      <NogginSettingsProvider store={store}>
        <NogginNotificationsProvider notifications={notifications}>
          <CollaboratorPresenceProvider
            presence={busy ? new Map([[ME, { busy: true }]]) : null}
            connectedSession={{ collaboratorId: ME, isMain }}
            sessions={hostArchive ? new Map([[ME, { isMain }]]) : null}
            onArchiveSession={hostArchive ? (id) => onArchiveSession(id) : undefined}
          >
            <NogginTree
              fileId={location}
              nodes={projectTree(noggin)}
              actions={mockActions({ noggin })}
              onSelect={() => {}}
              listWidth={640}
              listHeight={400}
            />
          </CollaboratorPresenceProvider>
        </NogginNotificationsProvider>
      </NogginSettingsProvider>,
    );
    const open = (view: 'orient' | 'natural' | 'flow' | 'timeline') => act(async () => {
      await store.set('tree.view', view, location);
    });
    return { store, location, open, user: userEvent.setup(), onArchiveSession };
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

  it('offers the host archive action for terminal chat scope, but not for a local search', async () => {
    const { open, user, onArchiveSession } = await setup({ hostArchive: true });
    await open('orient');
    await user.click(button('This chat')!);

    const archive = screen.getByRole('button', { name: 'Archive chat' });
    expect(archive).toHaveClass('primary');
    await user.click(archive);
    await waitFor(() => expect(onArchiveSession).toHaveBeenCalledWith(ME));

    await open('natural');
    await user.type(screen.getByRole('searchbox', { name: 'Search items' }), 'zebra');
    expect(screen.queryByRole('button', { name: 'Archive chat' })).toBeNull();
  });

  it('does not offer host archive while the chat has an unresolved card', async () => {
    const { open, user } = await setup({ hostArchive: true, hasCard: true });
    await open('orient');
    await user.click(button('This chat')!);
    expect(screen.queryByRole('button', { name: 'Archive chat' })).toBeNull();
  });

  it('uses the session label and disables the action while the chat is busy', async () => {
    const { open, user } = await setup({ hostArchive: true, isMain: true, busy: true });
    await open('orient');
    await user.click(button('This chat')!);

    expect(screen.getByRole('button', { name: 'Archive session' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Archive session' }))
      .toHaveAttribute('title', 'It can be archived when it stops working');
  });
});

describe('archive eligibility', () => {
  it('finds open descendants but treats an archived ancestor as terminal', async () => {
    const noggin = await openNoggin();
    const root = await addItem(noggin, ME, 'Finished parent', { status: 'done' });
    await addItem(noggin, OTHER, 'Open child', {}, root);
    const filter = collaboratorFilter(noggin, ME, new Set());

    expect(hasUnfinishedAssociatedWork(projectTree(noggin), filter)).toBe(true);
    await noggin.edit({ by: 'user', key: root, archived: true, force: true });
    expect(hasUnfinishedAssociatedWork(projectTree(noggin), filter)).toBe(false);
  });

  it('explains why archive is available from an empty Pulse view', async () => {
    const noggin = await openNoggin();
    const filter = collaboratorFilter(noggin, ME, new Set());
    render(
      <NogginNotificationsProvider notifications={[]}>
        <CollaboratorPresenceProvider
          presence={null}
          connectedSession={{ collaboratorId: ME, isMain: false }}
          sessions={new Map([[ME, { isMain: false }]])}
          onArchiveSession={async () => {}}
        >
          <EmptyView noggin={noggin} nodes={[]} collaborator={filter} lists="changes" />
        </CollaboratorPresenceProvider>
      </NogginNotificationsProvider>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('No recent changes from this chatIt has no unfinished work.');
    expect(screen.getByRole('button', { name: 'Archive chat' })).toBeInTheDocument();
  });
});
