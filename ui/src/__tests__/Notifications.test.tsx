import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';

import { CollaboratorPresenceProvider } from '../collaboratorPresence';
import { NotificationCard } from '../internal/NotificationCard';
import { NogginNotificationsProvider, toStatusCards, type NogginNotification } from '../NogginNotificationsProvider';
import { NogginSettingsProvider } from '../settings';
import { NogginTree } from '../NogginTree';
import { projectTree } from '../treeOps';
import { mockActions } from './helpers/mockActions';
import { withBy } from './withBy';

function memorySettingsStore() {
  const values = new Map<string, string>();
  const storage: Storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
    clear: () => { values.clear(); },
    key: (i) => Array.from(values.keys())[i] ?? null,
    get length() { return values.size; },
  };
  return createBrowserSettingsStore({ storage });
}

describe('Collaborator-linked notifications (B+C UI)', () => {
  it('renders item-linked card in Natural view, noggin-level card at bottom, and collaborator bell badge with popover', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin({ label: 'notif-ui-test' });
    const location = noggin.location;
    const store = memorySettingsStore();
    await store.set('tree.view', 'natural', location);

    const itemKey = (await noggin.add({
      by: 'agent:copilot/nested-49',
      byName: 'go: Drag-and-drop',
      title: 'Support drag-and-drop',
    })).targetKey!;

    const itemNotification: NogginNotification = {
      id: 'ntf-item-1',
      seq: 1,
      nogginUri: location,
      itemKey,
      collaboratorId: 'agent:copilot/nested-49',
      collaboratorName: 'go: Drag-and-drop',
      sessionLink: 'agent-host-session://s1?chat=nested-49',
      isNestedSession: true,
      summary: 'Drag-and-drop done & 18 tests pass. Ready to wrap up?',
      body: 'Verified **Orient**, **Natural**, and **Flow**.',
      choices: [
        { id: 'c-1', label: 'Done & Archive', action: 'close_and_archive', primary: true },
        { id: 'c-2', label: 'Keep open', description: 'Leave it for a manual check', action: 'reply', reply: 'Keep item open for manual check.' },
      ],
      allowReply: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const nogginNotification: NogginNotification = {
      id: 'ntf-noggin-2',
      seq: 2,
      nogginUri: location,
      collaboratorId: 'agent:copilot/nested-next',
      collaboratorName: 'next',
      sessionLink: 'agent-host-session://s1?chat=nested-next',
      isNestedSession: true,
      summary: 'Top candidate: Support drag-and-drop',
      choices: [
        { id: 'c-1', label: 'Start it', action: 'reply' },
      ],
      allowReply: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const onAction = vi.fn(async (_request: unknown) => {});

    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider
            notifications={[itemNotification, nogginNotification]}
            onAction={(request) => onAction(request)}
            canReply
            canArchiveSession
          >
            <NogginTree
              fileId={location}
              nodes={projectTree(noggin)}
              actions={mockActions({ noggin })}
              onSelect={() => {}}
              listWidth={760}
              listHeight={520}
            />
          </NogginNotificationsProvider>
        </NogginSettingsProvider>,
      );

      // Item-linked B+C card renders collapsed under its item with a 1-click primary button.
      const itemCard = document.querySelector<HTMLElement>('[data-notification-id="ntf-item-1"]')!;
      expect(itemCard).not.toBeNull();
      expect(itemCard).toHaveAttribute('data-expanded', 'false');

      // 1-click primary action works directly on the collapsed bar.
      await user.click(within(itemCard).getByRole('button', { name: 'Done & Archive' }));
      expect(onAction).toHaveBeenLastCalledWith({
        notification: expect.objectContaining(itemNotification),
        action: 'close_and_archive',
      });

      // The other choices are in the split button's menu, and picking one doesn't expand the card.
      await user.click(within(itemCard).getByRole('button', { name: 'Other choices' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Keep open' }));
      expect(onAction).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'reply', replyText: 'Keep item open for manual check.' }));
      expect(itemCard).toHaveAttribute('data-expanded', 'false');

      // Clicking the bar expands the card to show Markdown body, secondary choice, and reply box.
      await user.click(within(itemCard).getByRole('button', { name: /go: Drag-and-drop: Drag-and-drop done/ }));
      expect(itemCard).toHaveAttribute('data-expanded', 'true');
      expect(within(itemCard).getByText('Orient')).toBeInTheDocument();

      // Tooltips: the caller's description, or a built-in action's default.
      expect(within(itemCard).getByRole('button', { name: 'Keep open' })).toHaveAttribute('title', 'Leave it for a manual check');
      // This chat is nested, so nothing can be nested under it.
      expect(within(itemCard).getByRole('button', { name: 'Done & Archive' })).toHaveAttribute('title', 'Mark this item done, then archive the chat that sent this');

      await user.click(within(itemCard).getByRole('button', { name: 'Keep open' }));
      expect(onAction).toHaveBeenLastCalledWith({
        notification: expect.objectContaining(itemNotification),
        action: 'reply',
        replyText: 'Keep item open for manual check.',
      });

      // Freeform reply submits on Enter, and takes line breaks.
      const replyInput = within(itemCard).getByRole('textbox', { name: 'Reply to go: Drag-and-drop' });
      await user.type(replyInput, 'Check Orient drop too{Shift>}{Enter}{/Shift}And Flow{Enter}');
      expect(onAction).toHaveBeenLastCalledWith({
        notification: expect.objectContaining(itemNotification),
        action: 'reply',
        replyText: 'Check Orient drop too\nAnd Flow',
      });

      // A noggin-level card goes at the top of the bottom bar in place of its chat's chip
      // (`next`). The name in its rail is plain text; clicking the rail expands the card.
      const elevatedRegion = screen.getByRole('region', { name: 'Noggin notifications' });
      const nogginCard = elevatedRegion.querySelector<HTMLElement>('[data-notification-id="ntf-noggin-2"]')!;
      expect(nogginCard).not.toBeNull();
      expect(document.querySelectorAll('[data-collaborator-tab-id="agent:copilot/nested-next"]')).toHaveLength(1);
      expect(within(nogginCard).queryByRole('button', { name: 'next' })).toBeNull();
      expect(nogginCard).toHaveAttribute('data-expanded', 'false');
      await user.click(within(nogginCard).getByRole('img', { name: 'next' }));
      expect(nogginCard).toHaveAttribute('data-expanded', 'true');
      expect(screen.getByText('Top candidate: Support drag-and-drop')).toBeInTheDocument();
      expect(document.querySelector('.noggin-collab-bell-btn')).toBeNull();
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  it('renders kind: running notifications with a spinner and what the chat is doing, then its name, elapsed time and dismiss', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin({ label: 'notif-running-test' });
    const location = noggin.location;
    const store = memorySettingsStore();
    await store.set('tree.view', 'natural', location);

    const itemKey = (await noggin.add({
      by: 'user',
      title: 'Polish skill runner',
    })).targetKey!;

    const startedAt = new Date(Date.now() - 12_000).toISOString();
    const runningNotif: NogginNotification = {
      id: 'ntf-run-1',
      seq: 1,
      kind: 'running',
      nogginUri: location,
      itemKey,
      collaboratorId: 'agent:copilot/nested-run',
      collaboratorName: 'go: Polish skill runner',
      skillName: 'go',
      summary: '',
      allowReply: false,
      createdAt: startedAt,
      updatedAt: startedAt,
    };
    const onAction = vi.fn(async (_request: unknown) => {});

    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider notifications={[runningNotif]} onAction={(request) => onAction(request)}>
            <NogginTree
              fileId={location}
              nodes={projectTree(noggin)}
              actions={mockActions({ noggin })}
              onSelect={() => {}}
              listWidth={760}
              listHeight={320}
            />
          </NogginNotificationsProvider>
        </NogginSettingsProvider>,
      );

      const card = document.querySelector<HTMLElement>('[data-notification-id="ntf-run-1"]')!;
      expect(card).not.toBeNull();
      expect(card).toHaveAttribute('data-notification-kind', 'running');
      expect(card.querySelector('.noggin-notif-running-spinner')).not.toBeNull();
      const status = within(card).getByRole('status');
      expect(status).toHaveTextContent(/^Working$/);
      expect(card.querySelector('.noggin-owner-rail')).toHaveTextContent(/^\d+s$/);
      expect(within(card).getByRole('img', { name: 'go: Polish skill runner' })).toBeVisible();

      await user.click(within(card).getByRole('button', { name: 'Hide running indicator for go: Polish skill runner' }));
      expect(onAction).toHaveBeenCalledWith({ notification: expect.objectContaining(runningNotif), action: 'dismiss' });
    } finally {
      await noggin.dispose();
    }
  });

  it('marks the first visible collapsed ancestor in Natural with a superscript count badge instead of surfacing at the bottom, and expands on click', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin({ label: 'notif-collapse-test' });
    const location = noggin.location;
    const store = memorySettingsStore();
    await store.set('tree.view', 'natural', location);

    const parentKey = (await noggin.add({ by: 'user', title: 'Notifications epic' })).targetKey!;
    const childKey = (await noggin.add({
      by: 'agent:copilot/nested-child',
      byName: 'go: Surface hidden',
      title: 'Surface hidden cards',
      placement: { kind: 'into', anchor: parentKey },
    })).targetKey!;
    const grandchildKey = (await noggin.add({
      by: 'agent:copilot/nested-grandchild',
      byName: 'go: Deep item',
      title: 'Deep subtask',
      placement: { kind: 'into', anchor: childKey },
    })).targetKey!;

    const notif1: NogginNotification = {
      id: 'ntf-child-1',
      seq: 1,
      nogginUri: location,
      itemKey: childKey,
      collaboratorId: 'agent:copilot/nested-child',
      collaboratorName: 'go: Surface hidden',
      summary: 'Hidden branch ready for review',
      choices: [{ id: 'c-1', label: 'Done & Archive', action: 'close_and_archive', primary: true }],
      allowReply: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const notif2: NogginNotification = {
      id: 'ntf-grandchild-1',
      seq: 2,
      nogginUri: location,
      itemKey: grandchildKey,
      collaboratorId: 'agent:copilot/nested-grandchild',
      collaboratorName: 'go: Deep item',
      summary: 'Grandchild notification',
      allowReply: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider notifications={[notif1, notif2]} onAction={vi.fn()}>
            <NogginTree
              fileId={location}
              nodes={projectTree(noggin)}
              actions={mockActions({ noggin })}
              onSelect={() => {}}
              listWidth={760}
              listHeight={420}
            />
          </NogginNotificationsProvider>
        </NogginSettingsProvider>,
      );

      // Expanded by default: rendered inline under the rows, no badge, no bottom tray.
      expect(document.querySelector('[data-notification-id="ntf-child-1"]')).not.toBeNull();
      expect(document.querySelector('[data-notification-id="ntf-grandchild-1"]')).not.toBeNull();
      expect(screen.queryByTestId('noggin-collapsed-notif-badge')).toBeNull();
      expect(screen.queryByRole('region', { name: 'Noggin notifications' })).toBeNull();

      // Collapse the top parent branch -> rolls up both descendant notifications into a "2" badge
      // on the first visible ancestor and does NOT surface them in the bottom tray.
      const parentRow = screen.getByText('Notifications epic').closest('.noggin-row') as HTMLElement;
      await user.click(within(parentRow).getByRole('button', { name: 'Collapse' }));

      expect(screen.queryByRole('region', { name: 'Noggin notifications' })).toBeNull();
      const badge = within(parentRow).getByRole('button', { name: '2 hidden notifications' });
      expect(badge).toHaveTextContent('2');

      // Clicking the badge expands the parent branch and returns both notifications inline.
      await user.click(badge);
      expect(screen.queryByTestId('noggin-collapsed-notif-badge')).toBeNull();
      expect(screen.queryByRole('region', { name: 'Noggin notifications' })).toBeNull();
      const inlineCard = document.querySelector<HTMLElement>('[data-notification-id="ntf-child-1"]')!;
      expect(inlineCard).not.toBeNull();
      expect(inlineCard.closest('.noggin-row-notifications')).not.toBeNull();
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  it('marks collapsed Flow groups (Done) with a superscript count badge and expands the group on click', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin({ label: 'notif-flow-test' });
    const location = noggin.location;
    const store = memorySettingsStore();
    await store.set('tree.view', 'flow', location);

    const doneKey = (await noggin.add({
      by: 'agent:copilot/nested-done',
      byName: 'go: Shipped task',
      title: 'Shipped task',
      status: 'done',
    })).targetKey!;

    const notif: NogginNotification = {
      id: 'ntf-flow-done',
      seq: 1,
      nogginUri: location,
      itemKey: doneKey,
      collaboratorId: 'agent:copilot/nested-done',
      collaboratorName: 'go: Shipped task',
      summary: 'Closed and verified',
      allowReply: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider notifications={[notif]} onAction={vi.fn()}>
            <NogginTree
              fileId={location}
              nodes={projectTree(noggin)}
              actions={mockActions({ noggin })}
              onSelect={() => {}}
              listWidth={760}
              listHeight={420}
            />
          </NogginNotificationsProvider>
        </NogginSettingsProvider>,
      );

      // Flow opens with the Done group collapsed -> badge on the Done header, nothing at the bottom.
      expect(screen.queryByRole('region', { name: 'Noggin notifications' })).toBeNull();
      const doneHeader = screen.getByText('Done').closest('.noggin-flow-group') as HTMLElement;
      const badge = within(doneHeader).getByRole('button', { name: '1 hidden notification' });
      expect(badge).toHaveTextContent('1');

      // Clicking the badge expands the Done group and reveals the inline card.
      await user.click(badge);
      expect(screen.queryByTestId('noggin-collapsed-notif-badge')).toBeNull();
      expect(document.querySelector('[data-notification-id="ntf-flow-done"]')?.closest('.noggin-row-notifications')).not.toBeNull();
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  it("shows an item's cards once in Pulse, under its newest row, and in the bottom bar when it isn't listed", async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin({ label: 'notif-pulse-test' });
    const location = noggin.location;
    const store = memorySettingsStore();
    await store.set('tree.view', 'timeline', location);

    const itemKey = (await noggin.add({
      by: 'agent:copilot/nested-md',
      byName: 'go: Doc work',
      title: 'Doc work',
    })).targetKey!;
    await noggin.add({ by: 'user', title: 'Unrelated' });
    await noggin.note({ by: 'agent:copilot/nested-md', key: itemKey, text: 'Wrote the first draft' });
    const deletedKey = (await noggin.add({ by: 'user', title: 'Dropped idea' })).targetKey!;
    await noggin.delete({ by: 'user', key: deletedKey });

    const nowIso = new Date().toISOString();
    const notif: NogginNotification = {
      id: 'ntf-pulse-1',
      seq: 1,
      nogginUri: location,
      itemKey,
      collaboratorId: 'agent:copilot/nested-md',
      collaboratorName: 'go: Doc work',
      skillName: 'validate',
      summary: 'Ready for review',
      allowReply: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const runningNotif: NogginNotification = {
      ...notif,
      id: 'ntf-pulse-run',
      seq: 2,
      kind: 'running',
      collaboratorId: 'agent:copilot/nested-run2',
      collaboratorName: 'validate',
      summary: 'Running validate…',
      allowReply: false,
    };
    const deletedNotif: NogginNotification = {
      ...notif,
      id: 'ntf-pulse-deleted',
      seq: 3,
      itemKey: deletedKey,
      collaboratorId: 'agent:copilot/nested-deleted',
      summary: 'About a deleted item',
    };
    const cards = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-notification-id="${id}"]`)];
    const bottomBar = () => screen.getByRole('region', { name: 'Noggin notifications' });

    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider notifications={[notif, runningNotif, deletedNotif]} onAction={vi.fn()}>
            <NogginTree
              fileId={location}
              nodes={projectTree(noggin)}
              actions={mockActions({ noggin })}
              onSelect={() => {}}
              listWidth={760}
              listHeight={420}
            />
          </NogginNotificationsProvider>
        </NogginSettingsProvider>,
      );

      const rows = document.querySelectorAll(`[data-pulse-item="${itemKey}"]`);
      expect(rows).toHaveLength(2);
      for (const id of ['ntf-pulse-1', 'ntf-pulse-run']) {
        expect(cards(id)).toHaveLength(1);
        expect(cards(id)[0]!.closest('.noggin-pulse-list-item')).toBe(rows[0]!.closest('.noggin-pulse-list-item'));
      }
      expect(cards('ntf-pulse-deleted')).toHaveLength(1);
      expect(bottomBar()).toContainElement(cards('ntf-pulse-deleted')[0]!);

      // Search leaves the item out: its cards move to the bottom bar, where an open one names it.
      await user.type(screen.getByRole('searchbox', { name: 'Search items' }), 'Unrelated');
      await waitFor(() => expect(bottomBar()).toContainElement(cards('ntf-pulse-1')[0]!));
      expect(cards('ntf-pulse-1')).toHaveLength(1);
      expect(bottomBar()).toContainElement(cards('ntf-pulse-run')[0]!);
      expect(within(bottomBar()).queryByRole('button', { name: '1 Doc work' })).toBeNull();
      const runCard = cards('ntf-pulse-run')[0]!;
      await user.click(within(runCard).getByTitle('Expand'));
      expect(within(runCard).getByRole('button', { name: '1 Doc work' })).toBeInTheDocument();
      await user.click(within(runCard).getByTitle('Collapse'));
      const card = cards('ntf-pulse-1')[0]!;
      await user.click(within(card).getByTitle('Expand'));
      expect(Array.from(card.querySelectorAll('.noggin-notif-top-rail')).map((el) => el.textContent)).toEqual([expect.stringMatching(/validate$/), '1 Doc work']);

      // Clicking the item switches to Natural, with both cards under it.
      await user.click(within(card).getByRole('button', { name: '1 Doc work' }));
      for (const id of ['ntf-pulse-1', 'ntf-pulse-run']) {
        expect(cards(id)[0]?.closest('.noggin-row-notifications')).not.toBeNull();
      }
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  it('surfaces stranded (deleted item) and state-filtered notifications and unhides state on jump', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin({ label: 'notif-stranded-test' });
    const location = noggin.location;
    const store = memorySettingsStore();
    await store.set('tree.view', 'natural', location);
    await store.set('tree.hiddenStates', ['done'], location);

    const hiddenDoneKey = (await noggin.add({
      by: 'agent:copilot/nested-hidden',
      byName: 'go: Hidden done',
      title: 'Hidden done task',
      status: 'done',
    })).targetKey!;
    // Keep one visible ready item so the tree isn't empty.
    await noggin.add({ by: 'user', title: 'Visible item' });

    const nowIso = new Date().toISOString();
    const hiddenNotif: NogginNotification = {
      id: 'ntf-hidden-done',
      seq: 1,
      nogginUri: location,
      itemKey: hiddenDoneKey,
      collaboratorId: 'agent:copilot/nested-hidden',
      collaboratorName: 'go: Hidden done',
      summary: 'Finished while Done was hidden',
      allowReply: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const deletedNotif: NogginNotification = {
      id: 'ntf-deleted-item',
      seq: 2,
      nogginUri: location,
      itemKey: 'i-does-not-exist',
      collaboratorId: 'agent:copilot/nested-gone',
      collaboratorName: 'go: Deleted task',
      summary: 'Orphaned notification',
      allowReply: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider notifications={[hiddenNotif, deletedNotif]} onAction={vi.fn()}>
            <NogginTree
              fileId={location}
              nodes={projectTree(noggin)}
              actions={mockActions({ noggin })}
              onSelect={() => {}}
              listWidth={760}
              listHeight={420}
            />
          </NogginNotificationsProvider>
        </NogginSettingsProvider>,
      );

      const elevated = screen.getByRole('region', { name: 'Noggin notifications' });
      // Stranded (deleted item) says "Deleted item" once open, which isn't a button.
      const deletedCard = elevated.querySelector<HTMLElement>('[data-notification-id="ntf-deleted-item"]')!;
      expect(deletedCard).not.toBeNull();
      expect(within(deletedCard).queryByText('Deleted item')).toBeNull();
      await user.click(within(deletedCard).getByTitle('Expand'));
      expect(within(deletedCard).getByText('Deleted item').tagName).toBe('SPAN');

      // State-filtered item names its item once open; clicking it unhides `done` and anchors inline.
      const hiddenCard = elevated.querySelector<HTMLElement>('[data-notification-id="ntf-hidden-done"]')!;
      await user.click(within(hiddenCard).getByTitle('Expand'));
      await user.click(within(hiddenCard).getByRole('button', { name: '1 Hidden done task' }));

      expect(document.querySelector('[data-notification-id="ntf-hidden-done"]')?.closest('.noggin-row-notifications')).not.toBeNull();
      // Only the stranded deleted-item notification remains in the elevated rail.
      const stillElevated = screen.getByRole('region', { name: 'Noggin notifications' });
      expect(stillElevated.querySelector('[data-notification-id="ntf-hidden-done"]')).toBeNull();
      expect(stillElevated.querySelector('[data-notification-id="ntf-deleted-item"]')).not.toBeNull();
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  // Root (ready) > Parent (in progress) > Child (in progress) > Step (done)
  it.each([
    { view: 'orient', target: 'Root', hidden: [], where: 'a dimmed parent that would share its row', row: '.noggin-orient-gutter-row.is-scaffold' },
    { view: 'orient', target: 'Parent', hidden: [], where: "a nested stream's heading", row: '.noggin-orient-stream-heading' },
    { view: 'orient', target: 'Lone', hidden: [], where: "a stream's heading", row: '.noggin-orient-stream-heading' },
    { view: 'flow', target: 'Root', hidden: ['ready'], where: 'a dimmed parent whose group is hidden', row: '.noggin-row-notif-host:has(.flow-context)' },
    { view: 'flow', target: 'Root', hidden: [], where: 'its own row, not where it is also a dimmed parent', row: '.noggin-row-notif-host:not(:has(.flow-context))' },
    { view: 'natural', target: 'Root', hidden: ['ready'], where: 'a dimmed parent whose state is hidden', row: '.noggin-row-notif-host:has(.flow-context)' },
  ] as const)('shows the card for $target in $view once, on $where', async ({ view, target, hidden, row }) => {
    const noggin = await openMemoryNoggin();
    const location = noggin.location;
    const store = memorySettingsStore();
    await store.set('tree.view', view, location);
    await store.set('tree.hiddenStates', [...hidden], location);
    const add = async (title: string, status: 'pending' | 'in_progress' | 'done', parent?: string) => (
      await noggin.add({ by: 'user', title, status, ...(parent ? { placement: { kind: 'into', anchor: parent } } : {}) })
    ).targetKey!;
    const keys: Record<string, string> = {};
    if (target === 'Lone') {
      keys.Lone = await add('Lone', 'in_progress');
      await add('Only child', 'in_progress', keys.Lone);
    } else {
      keys.Root = await add('Root', 'pending');
      keys.Parent = await add('Parent', 'in_progress', keys.Root);
      await add('Step', 'done', await add('Child', 'in_progress', keys.Parent));
    }
    const at = new Date().toISOString();
    const card: NogginNotification = {
      id: 'ntf-context', seq: 1, nogginUri: location, itemKey: keys[target], collaboratorId: 'agent:copilot/c',
      summary: 'About it', allowReply: true, createdAt: at, updatedAt: at,
    };
    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider notifications={[card]} onAction={vi.fn()}>
            <NogginTree
              fileId={location}
              nodes={projectTree(noggin)}
              actions={mockActions({ noggin })}
              onSelect={() => {}}
              listWidth={760}
              listHeight={420}
            />
          </NogginNotificationsProvider>
        </NogginSettingsProvider>,
      );
      const shown = document.querySelectorAll('[data-notification-id="ntf-context"]');
      expect(shown).toHaveLength(1);
      const host = shown[0]!.closest(row);
      expect(host).not.toBeNull();
      expect(host!.textContent).toContain(target);
    } finally {
      await noggin.dispose();
    }
  });

  it('lists an item with a card as a stream in Orient whatever its state, with the card under it even when folded', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin({ label: 'notif-orient-test' });
    const location = noggin.location;
    const store = memorySettingsStore();
    await store.set('tree.view', 'orient', location);

    const pausedKey = (await noggin.add({ by: 'user', title: 'Paused work', status: 'in_progress' })).targetKey!;
    const nestedKey = (await noggin.add({
      by: 'user',
      title: 'Nested step',
      status: 'pending',
      placement: { kind: 'into', anchor: pausedKey },
    })).targetKey!;
    await noggin.add({
      by: 'user', title: 'Other step', status: 'in_progress', placement: { kind: 'into', anchor: nestedKey },
    });
    await noggin.edit({ by: 'user', key: pausedKey, paused: true });
    const activeKey = (await noggin.add({
      by: 'agent:copilot/nested-active',
      byName: 'go: Active work',
      title: 'Active work',
      status: 'in_progress',
    })).targetKey!;
    const stepKey = (await noggin.add({
      by: 'user', title: 'Active step', status: 'in_progress', placement: { kind: 'into', anchor: activeKey },
    })).targetKey!;
    const draftKey = (await noggin.add({
      by: 'agent:copilot/nested-draft',
      byName: 'plan: Draft idea',
      title: 'Draft idea',
      status: 'draft',
    })).targetKey!;

    const nowIso = new Date().toISOString();
    const activeNotif: NogginNotification = {
      id: 'ntf-orient-active',
      seq: 1,
      nogginUri: location,
      itemKey: activeKey,
      collaboratorId: 'agent:copilot/nested-active',
      collaboratorName: 'go: Active work',
      summary: 'Active stream notification',
      allowReply: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const draftNotif: NogginNotification = {
      id: 'ntf-orient-draft',
      seq: 2,
      nogginUri: location,
      itemKey: draftKey,
      collaboratorId: 'agent:copilot/nested-draft',
      collaboratorName: 'plan: Draft idea',
      summary: 'Draft notification',
      allowReply: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const pausedNotif = (id: string, itemKey: string): NogginNotification => ({
      ...draftNotif,
      id,
      itemKey,
      collaboratorId: `agent:copilot/${id}`,
      // Posted last, so its stream is listed first.
      createdAt: new Date(Date.parse(nowIso) + 60_000).toISOString(),
    });
    const stepNotif: NogginNotification = {
      ...draftNotif, id: 'ntf-step', itemKey: stepKey, collaboratorId: 'agent:copilot/ntf-step',
    };

    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider
            notifications={[
              activeNotif, draftNotif, stepNotif,
              pausedNotif('ntf-paused', pausedKey), pausedNotif('ntf-nested', nestedKey),
            ]}
            onAction={vi.fn()}
          >
            <NogginTree
              fileId={location}
              nodes={projectTree(noggin)}
              actions={mockActions({ noggin })}
              onSelect={() => {}}
              listWidth={760}
              listHeight={420}
            />
          </NogginNotificationsProvider>
        </NogginSettingsProvider>,
      );

      const streamOf = (id: string) => {
        const cards = document.querySelectorAll<HTMLElement>(`[data-notification-id="${id}"]`);
        expect(cards).toHaveLength(1);
        return cards[0]!.closest('.noggin-orient-accordion-item')?.querySelector('[role="option"]')?.getAttribute('aria-label');
      };
      const expectAllInStreams = () => {
        expect(screen.queryByRole('region', { name: 'Noggin notifications' })).toBeNull();
        expect(streamOf('ntf-orient-active')).toBe('Active work');
        expect(streamOf('ntf-step')).toBe('Active work');
        expect(streamOf('ntf-orient-draft')).toBe('Draft idea');
        expect(streamOf('ntf-nested')).toBe('Nested step');
        expect(streamOf('ntf-paused')).toBe('Nested step');
      };
      expectAllInStreams();

      // Folded, the stream keeps its cards. One about another item names it, and going there opens the stream.
      const stream = screen.getByRole('option', { name: 'Active work' });
      expect(stream).toHaveAttribute('aria-expanded', 'false');
      const card = document.querySelector<HTMLElement>('[data-notification-id="ntf-step"]')!;
      await user.click(within(card).getByTitle('Expand'));
      await user.click(within(card).getByRole('button', { name: '2.1 Active step' }));
      expect(stream).toHaveAttribute('aria-expanded', 'true');
      expectAllInStreams();
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  it('shows a failed action on its button and archives the chat being viewed, but not one that isn\'t known yet', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin({ label: 'notif-gating-test' });
    const location = noggin.location;
    const store = memorySettingsStore();
    await store.set('tree.view', 'natural', location);

    const itemKey = (await noggin.add({ by: 'user', title: 'Target item' })).targetKey!;
    const nowIso = new Date().toISOString();

    const selfNotif: NogginNotification = {
      id: 'ntf-self',
      seq: 1,
      nogginUri: location,
      itemKey,
      collaboratorId: 'agent:copilot/active-nested',
      sessionLink: 'agent-host-session://s1?chat=active-nested',
      isNestedSession: true,
      summary: 'Active nested chat',
      choices: [{ id: 'c-1', label: 'Done & Archive', action: 'close_and_archive', primary: true }],
      allowReply: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const unresolvedNotif: NogginNotification = {
      id: 'ntf-turn0',
      seq: 2,
      nogginUri: location,
      itemKey,
      collaboratorId: 'agent:copilot/turn0-conv',
      summary: 'Unresolved Turn-0 chat',
      choices: [{ id: 'c-1', label: 'Archive', action: 'archive_session', primary: true }],
      allowReply: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const failingNotif: NogginNotification = {
      id: 'ntf-fail',
      seq: 3,
      nogginUri: location,
      itemKey,
      collaboratorId: 'agent:copilot/peer-nested',
      sessionLink: 'agent-host-session://s1?chat=peer-nested',
      isNestedSession: true,
      summary: 'Failing collapsed action',
      choices: [{ id: 'c-1', label: 'Archive', action: 'archive_session', primary: true }],
      allowReply: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const onAction = vi.fn(async ({ notification }: { notification: NogginNotification }) => {
      if (notification.id === 'ntf-fail') throw new Error('Archive RPC failed');
    });

    try {
      render(
        <NogginSettingsProvider store={store}>
          <CollaboratorPresenceProvider
            presence={null}
            connectedSession={{ collaboratorId: 'agent:copilot/active-nested' }}
          >
            <NogginNotificationsProvider
              notifications={[selfNotif, unresolvedNotif, failingNotif]}
              onAction={(request) => onAction(request)}
              canReply
              canArchiveSession
            >
              <NogginTree
                fileId={location}
                nodes={projectTree(noggin)}
                actions={mockActions({ noggin })}
                onSelect={() => {}}
                listWidth={760}
                listHeight={520}
              />
            </NogginNotificationsProvider>
          </CollaboratorPresenceProvider>
        </NogginSettingsProvider>,
      );

      const selfCard = document.querySelector<HTMLElement>('[data-notification-id="ntf-self"]')!;
      await user.click(within(selfCard).getByRole('button', { name: 'Done & Archive' }));
      expect(onAction).toHaveBeenLastCalledWith({ notification: expect.objectContaining({ id: 'ntf-self' }), action: 'close_and_archive' });

      const turn0Card = document.querySelector<HTMLElement>('[data-notification-id="ntf-turn0"]')!;
      expect(within(turn0Card).getByRole('button', { name: 'Archive' })).toBeDisabled();

      // The failure stays on the button, which says why and can try again.
      const failCard = document.querySelector<HTMLElement>('[data-notification-id="ntf-fail"]')!;
      await user.click(within(failCard).getByRole('button', { name: 'Archive' }));
      const failedButton = within(failCard).getByTitle('Archiving chat failed');
      expect(failedButton).toHaveTextContent('Archive');
      await user.click(failedButton);
      expect(screen.getByText('Archive RPC failed', { selector: '.noggin-work-detail' })).toBeInTheDocument();
      onAction.mockClear();
      await user.click(screen.getByRole('button', { name: 'Try again' }));
      expect(onAction).toHaveBeenCalledTimes(1);
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  it('asks before a main chat\'s card archives its whole session, unless that takes nothing else with it', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin({ label: 'notif-main-archive-test' });
    const itemKey = (await noggin.add({ by: 'user', title: 'Target item' })).targetKey!;
    const nowIso = new Date().toISOString();
    const onAction = vi.fn(async (_request: unknown) => {});
    const view = (archiveTakes?: { nestedChats: number; worktree: boolean }) => (
        <NogginSettingsProvider store={memorySettingsStore()}>
          <CollaboratorPresenceProvider presence={null} sessions={new Map([['agent:copilot/s1', { isMain: true, archiveTakes }]])}>
            <NogginNotificationsProvider
              notifications={[{
                id: 'ntf-main',
                seq: 1,
                nogginUri: noggin.location,
                itemKey,
                collaboratorId: 'agent:copilot/s1',
                sessionLink: 'agent-host-session://s1',
                isNestedSession: false,
                summary: 'Main chat',
                choices: [{ id: 'c-1', label: 'Archive', action: 'archive_session', primary: true }],
                allowReply: true,
                createdAt: nowIso,
                updatedAt: nowIso,
              }]}
              onAction={(request) => onAction(request)}
            >
              <NogginTree
                fileId={noggin.location}
                nodes={projectTree(noggin)}
                actions={mockActions({ noggin })}
                onSelect={() => {}}
                listWidth={760}
                listHeight={520}
              />
            </NogginNotificationsProvider>
          </CollaboratorPresenceProvider>
        </NogginSettingsProvider>
    );
    try {
      const { rerender } = render(view());
      expect(screen.getByRole('button', { name: 'Archive' })).toHaveAttribute('title', 'Archive the chat that sent this, and any chats nested under it');
      await user.click(screen.getByRole('button', { name: 'Archive' }));
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
      expect(onAction).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Archive' }));
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Archive session' }));
      await waitFor(() => expect(onAction).toHaveBeenCalledTimes(1));

      rerender(view({ nestedChats: 0, worktree: false }));
      expect(screen.getByRole('button', { name: 'Archive' })).toHaveAttribute('title', 'Archive the chat that sent this');
      await user.click(screen.getByRole('button', { name: 'Archive' }));
      await waitFor(() => expect(onAction).toHaveBeenCalledTimes(2));
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  it('opens CloseItemDialog when closing an item with open subitems from a notification and archives only after confirming', async () => {
    const user = userEvent.setup();
    const noggin = withBy(await openMemoryNoggin({ label: 'notif-close-dialog-test' }), 'user');
    const location = noggin.location;
    const store = memorySettingsStore();
    await store.set('tree.view', 'natural', location);

    const parentKey = (await noggin.add({ by: 'user', title: 'Parent feature' })).targetKey!;
    await noggin.add({
      by: 'user',
      title: 'Still open child',
      placement: { kind: 'into', anchor: parentKey },
    });

    const nowIso = new Date().toISOString();
    const notif: NogginNotification = {
      id: 'ntf-open-kids',
      seq: 1,
      nogginUri: location,
      itemKey: parentKey,
      collaboratorId: 'agent:copilot/nested-build',
      sessionLink: 'agent-host-session://s1?chat=nested-build',
      isNestedSession: true,
      summary: 'Build complete — ready to wrap up?',
      choices: [{ id: 'c-1', label: 'Done & Archive', action: 'close_and_archive', primary: true }],
      allowReply: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const onAction = vi.fn(async (_request: unknown) => {});

    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider
            notifications={[notif]}
            onAction={(request) => onAction(request)}
            canReply
            canArchiveSession
          >
            <NogginTree
              fileId={location}
              nodes={projectTree(noggin)}
              actions={mockActions({ noggin })}
              onSelect={() => {}}
              listWidth={760}
              listHeight={420}
            />
          </NogginNotificationsProvider>
        </NogginSettingsProvider>,
      );

      const card = document.querySelector<HTMLElement>('[data-notification-id="ntf-open-kids"]')!;
      await user.click(within(card).getByRole('button', { name: 'Done & Archive' }));

      // Opens CloseItemDialog instead of force-closing directly via onAction.
      expect(onAction).not.toHaveBeenCalled();
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('Still open child')).toBeInTheDocument();

      // Canceling leaves the item open and does not archive.
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(noggin.findByKey(parentKey)).toMatchObject({ status: 'pending' });
      expect(onAction).not.toHaveBeenCalled();

      // Confirming close in CloseItemDialog closes the item and triggers archive_session.
      await user.click(within(card).getByRole('button', { name: 'Done & Archive' }));
      const dialog2 = screen.getByRole('dialog');
      await user.click(within(dialog2).getByRole('button', { name: /Close anyway|Mark done/i }));

      expect(noggin.findByKey(parentKey)).toMatchObject({ status: 'done' });
      expect(onAction).toHaveBeenCalledWith({
        notification: expect.objectContaining(notif),
        action: 'archive_session',
        allowRecentlyDismissed: true,
      });
    } finally {
      await noggin.dispose();
    }
  }, 15_000);
});

describe('NotificationCard', () => {
  const chat = {
    nogginUri: 'file:///n.yaml', itemKey: 'i-1', collaboratorId: 'agent:copilot/c1', collaboratorName: 'Long chat title', skillName: 'plan',
  };
  const at = (s: number) => {
    const iso = new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();
    return { createdAt: iso, updatedAt: iso };
  };
  const running = (over: Partial<NogginNotification> = {}): NogginNotification => ({
    ...chat, id: 'run-1', seq: 1, kind: 'running', summary: '', allowReply: false, run: { origin: 'item' }, ...at(1), ...over,
  });
  const question = (over: Partial<NogginNotification> = {}): NogginNotification => ({
    ...chat, id: 'q-1', seq: 2, summary: 'Split it into two?', allowReply: true, choices: [{ id: 'c-1', label: 'Split it', action: 'reply' }], ...at(2), ...over,
  });
  const onAction = vi.fn(async (_request: unknown) => {});
  const view = (notifications: NogginNotification[]) => (
    <NogginNotificationsProvider notifications={notifications} onAction={(request) => onAction(request)} canReply>
      {toStatusCards(notifications).map((card) => <NotificationCard key={card.cardKey} notification={card} />)}
    </NogginNotificationsProvider>
  );
  const spinner = () => document.querySelector('.noggin-notif-running-spinner');
  const card = () => document.querySelector<HTMLElement>('.noggin-notif-card')!;

  it('says what the chat is doing, then which chat', () => {
    const now = new Date().toISOString();
    const live = (over: Partial<NogginNotification>) => running({ createdAt: now, updatedAt: now, ...over });
    const { rerender } = render(view([live({ startedForSkill: true, run: { origin: 'item', phase: 'starting' } })]));
    expect(card()).toHaveTextContent(/^Starting\s*\d+s$/);
    expect(screen.getByRole('status', { name: /^Long chat title: Starting/ })).toBeInTheDocument();
    rerender(view([live({ startedForSkill: true, summary: 'Comparing two approaches' })]));
    expect(card()).toHaveTextContent(/^Comparing two approaches\s*\d+s$/);
    rerender(view([live({ skillName: undefined })]));
    expect(card()).toHaveTextContent(/^Working\s*\d+s$/);
    rerender(view([running({ run: { origin: 'item', hidden: true } })]));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('opens an underway card only when it has more to show, and still announces progress', async () => {
    const user = userEvent.setup();
    const { rerender } = render(view([running({ skillName: undefined })]));
    expect(screen.queryByTitle('Expand')).toBeNull();
    await user.click(screen.getByText('Working'));
    expect(card()).toHaveAttribute('data-expanded', 'false');

    rerender(view([running()]));
    const chevron = screen.getByRole('button', { name: 'Details from Long chat title', expanded: false });
    chevron.focus();
    await user.keyboard('{Enter}');
    expect(card()).toHaveTextContent(/^plan\s*Working/);
    expect(chevron).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('status', { name: /^Long chat title: Working/ })).toBeInTheDocument();
    await user.click(screen.getByText('Working'));
    expect(card()).toHaveAttribute('data-expanded', 'false');
  });

  it('names the skill at the top only while expanded, with the chat icon still last', async () => {
    const user = userEvent.setup();
    render(view([question()]));
    const bar = screen.getByRole('button', { name: /^Long chat title:/ });
    expect(card()).toHaveTextContent(/^Split it into two\?\s*Split it/);
    await user.click(bar);
    expect(card()).toHaveTextContent(/^plan\s*Split it into two\?/);
    // The skill is only text: clicking it does nothing.
    await user.click(screen.getByText('plan'));
    expect(card()).toHaveAttribute('data-expanded', 'true');
    expect(bar).toHaveTextContent(/^Split it into two\?$/);
    expect(card().querySelector('.noggin-notif-detail')).not.toHaveTextContent('Split it into two?');
    const owner = within(card()).getByRole('img', { name: 'Long chat title' });
    expect(card().lastElementChild).toContainElement(owner);
    expect(owner.textContent).toBe('');
    // On an item, the rail opens and closes the card like the rest of it.
    await user.click(owner);
    expect(card()).toHaveAttribute('data-expanded', 'false');
  });

  it("shows the chat title on hover and lets it be renamed without expanding the card", async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin();
    const by = chat.collaboratorId;
    const onRenameChat = vi.fn(async () => {});
    render(
      <CollaboratorPresenceProvider presence={null} sessions={new Map([[by, { isMain: false }]])} onRenameChat={onRenameChat}>
        <NogginNotificationsProvider notifications={[question()]} onAction={async () => {}}>
          <NotificationCard noggin={noggin} notification={toStatusCards([question()])[0]!} />
        </NogginNotificationsProvider>
      </CollaboratorPresenceProvider>,
    );
    expect(screen.queryByText('Long chat title')).not.toBeInTheDocument();
    await user.hover(screen.getByRole('img', { name: 'Long chat title' }));
    await user.dblClick(await screen.findByText('Long chat title'));
    expect(card()).toHaveAttribute('data-expanded', 'false');
    await user.keyboard('Short{Enter}');
    expect(onRenameChat).toHaveBeenCalledWith(by, 'Short', noggin, expect.anything());
    await user.click(document.querySelector('.noggin-owner-rail')!);
    expect(card()).toHaveAttribute('data-expanded', 'true');
  });

  it("stays neutral until its chat's color is settled, so it doesn't change color twice", () => {
    const ownerColor = () => document.querySelector<HTMLElement>('.noggin-notif-card')!.style.getPropertyValue('--noggin-owner-color');
    const { rerender } = render(view([running({ run: { origin: 'item', phase: 'starting' } })]));
    expect(ownerColor()).toBe('var(--noggin-canvas-fg-muted)');
    const exists = { sessionLink: 'agent-host-session://x?chat=c1' };
    rerender(view([running({ ...exists, run: { origin: 'item', phase: 'starting' } })]));
    expect(ownerColor()).toMatch(/^var\(--noggin-agent-\d-fg\)$/);
    // A chat started for a skill is saved on the noggin in a moment, which settles its color.
    rerender(view([running({ ...exists, startedForSkill: true })]));
    expect(ownerColor()).toBe('var(--noggin-canvas-fg-muted)');
  });

  it('lets the keyboard press a button on the card without expanding it', async () => {
    const user = userEvent.setup();
    render(view([question()]));
    screen.getByRole('button', { name: 'Split it' }).focus();
    await user.keyboard('{Enter}');
    expect(onAction).toHaveBeenLastCalledWith({ notification: expect.objectContaining({ id: 'q-1' }), action: 'reply', replyText: 'Split it' });
    expect(document.querySelector('.noggin-notif-card')).toHaveAttribute('data-expanded', 'false');
  });

  // TEMPORARY (vscode#351856): see copilot/refused-replies.mjs.
  it("offers to open the chat instead when VS Code would refuse an answer, and keeps what's typed", async () => {
    const user = userEvent.setup();
    const onOpenChat = vi.fn(async (_request: unknown) => {});
    const choices: NogginNotification['choices'] = [{ id: 'c-1', label: 'Split it', action: 'reply', primary: true }, { id: 'c-2', label: 'Done', action: 'close_item' }];
    const refusable = (replyRefused: boolean) => (
      <NogginNotificationsProvider notifications={[]} onAction={(request) => onAction(request)} canReply onOpenChat={(card) => onOpenChat(card)}>
        <NotificationCard notification={toStatusCards([question({ choices, ...(replyRefused ? { replyRefused } : {}) })])[0]!} />
      </NogginNotificationsProvider>
    );
    const { rerender } = render(refusable(true));
    expect(screen.getByTitle("Can't answer from here: VS Code bug")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Split it' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open chat' }));
    expect(onOpenChat).toHaveBeenCalledWith(expect.objectContaining({ id: 'q-1' }));
    expect(card()).toHaveAttribute('data-expanded', 'false');

    await user.click(screen.getByText('Split it into two?'));
    expect(screen.getByRole('note')).toHaveTextContent("Can't answer from here: VS Code bug");
    expect(screen.getByRole('button', { name: 'Split it' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled();
    expect(screen.queryByRole('textbox')).toBeNull();

    // It can also turn out while the user is typing.
    rerender(refusable(false));
    expect(screen.queryByRole('note')).toBeNull();
    await user.type(screen.getByRole('textbox'), 'Into three');
    rerender(refusable(true));
    expect(screen.getByRole('textbox')).toHaveValue('Into three');
    expect(screen.getByRole('button', { name: 'Send reply to Long chat title' })).toBeDisabled();
  });

  it('keeps an unanswered question exactly as it was while its chat works, except for a line below saying what it\'s doing', () => {
    const { rerender } = render(view([question()]));
    const bar = () => screen.getByRole('button', { name: 'Long chat title: Split it into two?' });
    const text = bar().textContent;
    expect(spinner()).toBeNull();
    rerender(view([question(), running()]));
    expect(document.querySelectorAll('.noggin-notif-card')).toHaveLength(1);
    expect(bar().textContent).toBe(text);
    expect(spinner()).not.toBeNull();
    expect(within(bar()).getByRole('button', { name: 'Split it' })).toBeEnabled();
    expect(within(card()).getByRole('status')).toHaveTextContent(/^Working$/);
    rerender(view([question(), running({ summary: 'Comparing two approaches' })]));
    expect(within(card()).getByRole('status')).toHaveTextContent(/^Comparing two approaches$/);
    rerender(view([question(), running({ run: { origin: 'item', phase: 'blocked' } })]));
    expect(within(card()).getByRole('status')).toHaveTextContent(/^Waiting in chat$/);
    expect(spinner()).toBeNull();
  });

  it("gives a status its age once it's old", () => {
    const ago = (min: number) => new Date(Date.now() - min * 60_000 - 1000).toISOString();
    const working = (min: number) => running({ summary: 'Running the tests', run: { origin: 'item', statusAt: ago(min) } });
    const { rerender } = render(view([working(2)]));
    expect(screen.getByRole('status')).toHaveTextContent(/^Running the tests$/);
    rerender(view([working(4)]));
    expect(screen.getByRole('status')).toHaveTextContent(/^Running the tests\s*4m ago$/);
    rerender(view([question(), working(4)]));
    expect(screen.getByRole('status')).toHaveTextContent(/^Running the tests\s*4m ago$/);
  });

  it('says when later work ended without a result, and leaves the question to answer', async () => {
    const user = userEvent.setup();
    const ended = {
      id: 'run-1', startedAt: at(3).createdAt, run: { origin: 'item' as const }, endedAt: new Date().toISOString(),
      summary: 'Finished without posting a result', body: 'Running the tests',
    };
    const { rerender } = render(view([question({ ended })]));
    expect(screen.getByRole('status')).toHaveTextContent(/^Finished without posting a result\s*just now$/);
    expect(card()).not.toHaveTextContent('Running the tests');
    await user.click(screen.getByRole('button', { name: 'Long chat title: Split it into two?' }));
    expect(card()).toHaveTextContent('Running the tests');
    // Noggin's own notice already says it.
    rerender(view([question({ automatic: true, summary: ended.summary, body: ended.body, ended })]));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it("shows new work in place of noggin's own notice, even while the user is typing a reply to it", async () => {
    const user = userEvent.setup();
    const notice = question({ automatic: true, summary: 'Seems to have stopped without posting a result', choices: undefined });
    const { rerender } = render(view([notice]));
    await user.click(screen.getByText(notice.summary));
    await user.type(screen.getByRole('textbox'), 'Go on');
    rerender(view([running({ summary: 'Running the tests' })]));
    expect(card()).toHaveTextContent('Running the tests');
    expect(card()).not.toHaveTextContent(notice.summary);
    expect(spinner()).not.toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('Go on');
  });

  it("asks for attention when the chat is waiting for an answer in it", () => {
    render(view([running({ run: { origin: 'item', phase: 'blocked' } })]));
    expect(screen.getByRole('status')).toHaveTextContent(/^Waiting in chat$/);
    expect(spinner()).toBeNull();
  });

  it("doesn't swap the question while the user is typing a reply to it", async () => {
    const user = userEvent.setup();
    const { rerender } = render(view([question()]));
    await user.click(screen.getByRole('button', { name: 'Long chat title: Split it into two?' }));
    await user.type(screen.getByRole('textbox'), 'No');
    const next = question({ seq: 3, summary: 'Which format for exports?', ...at(3) });
    rerender(view([next]));
    expect(screen.getByRole('button', { name: 'Long chat title: Split it into two?' })).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue('No');

    await user.type(screen.getByRole('textbox'), '{Enter}');
    expect(onAction).toHaveBeenLastCalledWith({
      notification: expect.objectContaining({ summary: 'Split it into two?', seq: 2 }), action: 'reply', replyText: 'No',
    });
    expect(await screen.findByRole('button', { name: 'Long chat title: Which format for exports?' })).toBeInTheDocument();
  });

  it('shows the request a chat is on, says how many more it has, and keeps chats in a fixed order', () => {
    const reply = running({ id: 'run-2', seq: 5, summary: 'You: Split it', run: { origin: 'item', phase: 'starting' }, ...at(5) });
    const other = running({ id: 'run-0', collaboratorId: 'agent:copilot/a0', skillName: 'build', ...at(9) });
    expect(toStatusCards([running({ seq: 8 }), reply, other]).map((c) => [c.id, c.queued])).toEqual([['run-0', undefined], ['run-1', 1]]);
    expect(toStatusCards([other, question(), reply]).map((c) => [c.id, c.running?.id])).toEqual([['run-0', undefined], ['q-1', 'run-2']]);
    const { rerender } = render(view([running(), reply]));
    expect(screen.getByRole('status')).toHaveTextContent(/^Working\s*1 more queued$/);
    rerender(view([running(), question(), reply]));
    expect(screen.getByRole('status')).toHaveTextContent(/^Working\s*1 more queued$/);
  });

  it('shows one simple question as buttons, with the default highlighted, and takes the user\'s own words too', async () => {
    const user = userEvent.setup();
    const ask = (over: Partial<NogginNotification>) => question({ summary: 'Which color?', choices: undefined, wait: 'conv-1', ...over });
    const { rerender } = render(view([ask({
      fields: [{ name: 'color', type: 'select', options: [{ value: 'r', label: 'Red' }, { value: 'b', label: 'Blue' }], default: 'b' }],
    })]));
    const sent = (values: unknown) => expect(onAction).toHaveBeenLastCalledWith({ notification: expect.objectContaining({ id: 'q-1' }), action: 'reply', answer: { values } });
    // The default is on the collapsed card.
    await user.click(screen.getByRole('button', { name: 'Blue' }));
    sent({ color: 'b' });
    await user.click(screen.getByRole('button', { name: 'Long chat title: Which color?' }));
    await user.click(screen.getByRole('button', { name: 'Red' }));
    sent({ color: 'r' });
    await user.type(screen.getByRole('textbox'), 'Green{Enter}');
    sent({ color: 'Green' });

    rerender(view([ask({ fields: [{ name: 'ok', type: 'boolean' }] })]));
    await user.click(screen.getByRole('button', { name: 'No' }));
    sent({ ok: false });
  });

  it('shows anything more as a form with its defaults filled in, and sends it once', async () => {
    const user = userEvent.setup();
    onAction.mockClear();
    render(view([question({
      summary: 'Setup',
      choices: [{ id: 'c-1', label: 'Done', action: 'close_item' }],
      wait: 'conv-1',
      fields: [
        { name: 'color', type: 'select', label: 'Color', options: [{ value: 'red' }, { value: 'blue' }], default: 'red' },
        { name: 'sizes', type: 'multiselect', label: 'Sizes', options: [{ value: 'S' }, { value: 'M' }, { value: 'L' }], default: ['L'] },
        { name: 'ok', type: 'boolean', label: 'Go ahead?', default: true },
        { name: 'name', type: 'text', label: 'Name' },
        { name: 'count', type: 'number', label: 'Count', default: 2 },
        { name: 'skipped', type: 'text', label: 'Skipped' },
      ],
    })]));
    expect(screen.getByText('6 questions')).toBeInTheDocument();
    const bar = screen.getByRole('button', { name: 'Long chat title: Setup' });
    await user.click(bar);
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'S' }));
    await user.type(screen.getByRole('textbox', { name: 'Your own answer: Sizes' }), 'XXL');
    await user.type(screen.getByRole('textbox', { name: 'Your own answer: Color' }), 'green');
    expect(screen.getByRole('radio', { name: 'red' })).not.toBeChecked();
    // Enter alone doesn't send a form with more to fill in.
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Ann{Enter}B');
    expect(onAction).not.toHaveBeenCalled();
    // What's filled in survives collapsing the card.
    await user.click(bar);
    await user.click(bar);
    await user.type(screen.getByRole('textbox', { name: 'Reply to Long chat title' }), 'Thanks{Enter}Bye');
    expect(onAction).not.toHaveBeenCalled();
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(onAction).toHaveBeenCalledExactlyOnceWith({
      notification: expect.objectContaining({ id: 'q-1' }),
      action: 'reply',
      answer: { values: { color: 'green', sizes: ['S', 'L', 'XXL'], ok: true, name: 'Ann\nB', count: 2 }, text: 'Thanks\nBye' },
    });
  });

  it('gives each question a call is waiting on its own card, without a spinner', () => {
    const first = question({ id: 'q-1', wait: 'conv-1' });
    const second = question({ id: 'q-2', wait: 'conv-1' });
    const cards = toStatusCards([running(), first, second]);
    expect(cards.map((c) => [c.id, c.running])).toEqual([['q-1', undefined], ['q-2', undefined]]);
    // Answering one leaves the other's card as it is, with whatever is filled in.
    expect(toStatusCards([running(), first])[0]!.cardKey).toBe(cards[0]!.cardKey);
  });
});
