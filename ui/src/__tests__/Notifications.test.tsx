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
  it('renders item-linked elbow card in Natural view, noggin-level card at bottom, and collaborator bell badge with popover', async () => {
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
        { id: 'c-1', label: 'Close & archive', action: 'close_and_archive', primary: true },
        { id: 'c-2', label: 'Keep open', action: 'reply', reply: 'Keep item open for manual check.' },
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

    const onAction = vi.fn(async () => {});

    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider
            notifications={[itemNotification, nogginNotification]}
            onAction={onAction}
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

      // Item-linked B+C card renders collapsed under its item with tree elbow + 1-click primary button.
      const itemCard = document.querySelector<HTMLElement>('[data-notification-id="ntf-item-1"]')!;
      expect(itemCard).not.toBeNull();
      expect(itemCard.closest('.noggin-notif-elbow-wrap')).not.toBeNull();
      expect(itemCard).toHaveAttribute('data-expanded', 'false');

      // 1-click primary action works directly on the collapsed bar.
      await user.click(within(itemCard).getByRole('button', { name: 'Close & archive' }));
      expect(onAction).toHaveBeenLastCalledWith({
        notification: expect.objectContaining(itemNotification),
        action: 'close_and_archive',
      });

      // Clicking the bar expands the card to show Markdown body, secondary choice, and reply box.
      await user.click(within(itemCard).getByRole('button', { name: /go: Drag-and-drop: Drag-and-drop done/ }));
      expect(itemCard).toHaveAttribute('data-expanded', 'true');
      expect(within(itemCard).getByText('Orient')).toBeInTheDocument();

      await user.click(within(itemCard).getByRole('button', { name: 'Keep open' }));
      expect(onAction).toHaveBeenLastCalledWith({
        notification: expect.objectContaining(itemNotification),
        action: 'reply',
        replyText: 'Keep item open for manual check.',
      });

      // Freeform reply submits on Enter.
      const replyInput = within(itemCard).getByRole('textbox', { name: 'Reply to go: Drag-and-drop' });
      await user.type(replyInput, 'Check Orient drop too{Enter}');
      expect(onAction).toHaveBeenLastCalledWith({
        notification: expect.objectContaining(itemNotification),
        action: 'reply',
        replyText: 'Check Orient drop too',
      });

      // Noggin-level notification elevates its collaborator (`next`) to its own line at the top
      // of the collaborator rail with an elbow-connected notification card right underneath (no bell).
      const elevatedRegion = screen.getByRole('region', { name: 'Noggin notifications' });
      expect(within(elevatedRegion).getByRole('button', { name: 'next' })).toBeInTheDocument();
      const nogginCard = elevatedRegion.querySelector<HTMLElement>('[data-notification-id="ntf-noggin-2"]')!;
      expect(nogginCard).not.toBeNull();
      expect(nogginCard.closest('.noggin-notif-elbow-wrap')).not.toBeNull();
      expect(within(nogginCard).getByText('Top candidate: Support drag-and-drop')).toBeInTheDocument();
      expect(document.querySelector('.noggin-collab-bell-btn')).toBeNull();
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  it('renders kind: running notifications as a borderless inline whisper with spinner, chat, skill name, elapsed time, and hover dismiss', async () => {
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
    const onAction = vi.fn(async () => {});

    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider notifications={[runningNotif]} onAction={onAction}>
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
      expect(status).toHaveTextContent(/^go: Polish skill runner\s*go\s*running\s*·\s*\d+s/);
      expect(card.querySelector('.noggin-notif-chevron')).toBeNull();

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
      choices: [{ id: 'c-1', label: 'Close & archive', action: 'close_and_archive', primary: true }],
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

  it('surfaces item-linked notifications (including running whispers) in Pulse and Markdown and jumps to Natural on pill click', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin({ label: 'notif-pulse-md-test' });
    const location = noggin.location;
    const store = memorySettingsStore();
    await store.set('tree.view', 'timeline', location);

    const itemKey = (await noggin.add({
      by: 'agent:copilot/nested-md',
      byName: 'go: Doc work',
      title: 'Doc work',
    })).targetKey!;

    const nowIso = new Date().toISOString();
    const notif: NogginNotification = {
      id: 'ntf-pulse-1',
      seq: 1,
      nogginUri: location,
      itemKey,
      collaboratorId: 'agent:copilot/nested-md',
      collaboratorName: 'go: Doc work',
      summary: 'Ready for review',
      allowReply: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const runningNotif: NogginNotification = {
      id: 'ntf-pulse-run',
      seq: 2,
      kind: 'running',
      nogginUri: location,
      itemKey,
      collaboratorId: 'agent:copilot/nested-run2',
      collaboratorName: 'validate',
      skillName: 'validate',
      summary: 'Running validate…',
      allowReply: false,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      const { rerender } = render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider notifications={[notif, runningNotif]} onAction={vi.fn()}>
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

      // Pulse: both notifications surface in the bottom rail with jumpable item pills.
      const pulseElevated = screen.getByRole('region', { name: 'Noggin notifications' });
      expect(pulseElevated.querySelector('[data-notification-id="ntf-pulse-1"]')).not.toBeNull();
      expect(pulseElevated.querySelector('[data-notification-id="ntf-pulse-run"]')).not.toBeNull();
      expect(within(pulseElevated).getAllByRole('button', { name: '1 Doc work' })).toHaveLength(2);

      // Markdown: notifications stay surfaced in the bottom rail while keeping the document clean.
      await store.set('tree.view', 'markdown', location);
      rerender(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider notifications={[notif, runningNotif]} onAction={vi.fn()}>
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
      const mdElevated = screen.getByRole('region', { name: 'Noggin notifications' });
      expect(mdElevated.querySelector('[data-notification-id="ntf-pulse-1"]')).not.toBeNull();
      expect(document.querySelector('.noggin-markdown-document [data-notification-id]')).toBeNull();

      // Clicking the pill from Markdown switches to Natural and anchors both notifications inline.
      await user.click(within(mdElevated).getAllByRole('button', { name: '1 Doc work' })[0]!);
      expect(screen.queryByRole('region', { name: 'Noggin notifications' })).toBeNull();
      expect(document.querySelector('[data-notification-id="ntf-pulse-1"]')?.closest('.noggin-row-notifications')).not.toBeNull();
      expect(document.querySelector('[data-notification-id="ntf-pulse-run"]')?.closest('.noggin-row-notifications')).not.toBeNull();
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
      // Stranded (deleted item) renders with a muted non-button "Deleted item" pill.
      const deletedCard = elevated.querySelector<HTMLElement>('[data-notification-id="ntf-deleted-item"]')!;
      expect(deletedCard).not.toBeNull();
      expect(within(deletedCard).getByText('Deleted item').tagName).toBe('SPAN');

      // State-filtered item surfaces with a clickable pill; clicking it unhides `done` and anchors inline.
      const pill = within(elevated).getByRole('button', { name: '1 Hidden done task' });
      await user.click(pill);

      expect(document.querySelector('[data-notification-id="ntf-hidden-done"]')?.closest('.noggin-row-notifications')).not.toBeNull();
      // Only the stranded deleted-item notification remains in the elevated rail.
      const stillElevated = screen.getByRole('region', { name: 'Noggin notifications' });
      expect(stillElevated.querySelector('[data-notification-id="ntf-hidden-done"]')).toBeNull();
      expect(stillElevated.querySelector('[data-notification-id="ntf-deleted-item"]')).not.toBeNull();
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  it('surfaces hidden item-linked notifications in Orient (e.g. draft items not shown in Orient stages)', async () => {
    const noggin = await openMemoryNoggin({ label: 'notif-orient-test' });
    const location = noggin.location;
    const store = memorySettingsStore();
    await store.set('tree.view', 'orient', location);

    const activeKey = (await noggin.add({
      by: 'agent:copilot/nested-active',
      byName: 'go: Active work',
      title: 'Active work',
      status: 'in_progress',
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
      summary: 'Draft notification hidden from Orient',
      allowReply: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider notifications={[activeNotif, draftNotif]} onAction={vi.fn()}>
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

      // Active item renders inline in Orient and does not duplicate in the bottom rail.
      expect(document.querySelector('[data-notification-id="ntf-orient-active"]')?.closest('.noggin-orient-notifications')).not.toBeNull();
      const elevated = screen.getByRole('region', { name: 'Noggin notifications' });
      expect(elevated.querySelector('[data-notification-id="ntf-orient-active"]')).toBeNull();
      // Draft item (omitted by Orient) surfaces in the bottom rail with its item pill.
      expect(elevated.querySelector('[data-notification-id="ntf-orient-draft"]')).not.toBeNull();
      expect(within(elevated).getByRole('button', { name: '2 Draft idea' })).toBeInTheDocument();
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  it('auto-expands collapsed cards on action error and archives the chat being viewed, but not one that isn\'t known yet', async () => {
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
      choices: [{ id: 'c-1', label: 'Close & archive', action: 'close_and_archive', primary: true }],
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
              onAction={onAction}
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
      await user.click(within(selfCard).getByRole('button', { name: 'Close & archive' }));
      expect(onAction).toHaveBeenLastCalledWith({ notification: expect.objectContaining({ id: 'ntf-self' }), action: 'close_and_archive' });

      const turn0Card = document.querySelector<HTMLElement>('[data-notification-id="ntf-turn0"]')!;
      expect(within(turn0Card).getByRole('button', { name: 'Archive' })).toBeDisabled();

      // Clicking a failing collapsed button auto-expands the card and surfaces the error alert.
      const failCard = document.querySelector<HTMLElement>('[data-notification-id="ntf-fail"]')!;
      expect(failCard).toHaveAttribute('data-expanded', 'false');
      await user.click(within(failCard).getByRole('button', { name: 'Archive' }));
      expect(failCard).toHaveAttribute('data-expanded', 'true');
      expect(within(failCard).getByRole('alert')).toHaveTextContent('Archive RPC failed');
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  it('asks before a main chat\'s card archives its whole session', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin({ label: 'notif-main-archive-test' });
    const itemKey = (await noggin.add({ by: 'user', title: 'Target item' })).targetKey!;
    const nowIso = new Date().toISOString();
    const onAction = vi.fn(async () => {});
    try {
      render(
        <NogginSettingsProvider store={memorySettingsStore()}>
          <CollaboratorPresenceProvider presence={null}>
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
              onAction={onAction}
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
        </NogginSettingsProvider>,
      );
      await user.click(screen.getByRole('button', { name: 'Archive' }));
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
      expect(onAction).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Archive' }));
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Archive session' }));
      await waitFor(() => expect(onAction).toHaveBeenCalledTimes(1));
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
      choices: [{ id: 'c-1', label: 'Close & archive', action: 'close_and_archive', primary: true }],
      allowReply: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const onAction = vi.fn(async () => {});

    try {
      render(
        <NogginSettingsProvider store={store}>
          <NogginNotificationsProvider
            notifications={[notif]}
            onAction={onAction}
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
      await user.click(within(card).getByRole('button', { name: 'Close & archive' }));

      // Opens CloseItemDialog instead of force-closing directly via onAction.
      expect(onAction).not.toHaveBeenCalled();
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByText('Still open child')).toBeInTheDocument();

      // Canceling leaves the item open and does not archive.
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(noggin.findByKey(parentKey)).toMatchObject({ status: 'pending' });
      expect(onAction).not.toHaveBeenCalled();

      // Confirming close in CloseItemDialog closes the item and triggers archive_session.
      await user.click(within(card).getByRole('button', { name: 'Close & archive' }));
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
  const onAction = vi.fn(async () => {});
  const view = (notifications: NogginNotification[]) => (
    <NogginNotificationsProvider notifications={notifications} onAction={onAction} canReply>
      {toStatusCards(notifications).map((card) => <NotificationCard key={card.cardKey} notification={card} placement="item" />)}
    </NogginNotificationsProvider>
  );
  const spinner = () => document.querySelector('.noggin-notif-running-spinner');

  it("shows the chat, its skill, and what it's doing: starting, a message, or just running", () => {
    const { rerender } = render(view([running({ run: { origin: 'item', phase: 'starting' } })]));
    expect(screen.getByRole('status')).toHaveTextContent(/^Long chat title\s*plan\s*starting/);
    rerender(view([running({ summary: 'Comparing two approaches' })]));
    expect(screen.getByRole('status')).toHaveTextContent(/^Long chat title\s*plan\s*Comparing two approaches/);
    rerender(view([running({ skillName: undefined })]));
    expect(screen.getByRole('status')).toHaveTextContent(/^Long chat title\s*running/);
    rerender(view([running({ run: { origin: 'item', hidden: true } })]));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it("shows the chat's usual chip on a waiting card, without the skill, unless it's already above the card", () => {
    const chip = () => document.querySelector('.noggin-collaborator-chip');
    const { rerender } = render(view([question()]));
    expect(chip()).toHaveTextContent(/^Long chat title$/);
    expect(screen.getByRole('button', { name: /^Long chat title:/ })).not.toHaveTextContent('plan');
    rerender(<NotificationCard notification={toStatusCards([question()])[0]!} placement="item" hideActor />);
    expect(chip()).toBeNull();
    expect(screen.getByText('Split it into two?')).toBeInTheDocument();
  });

  it('lets the keyboard press a button on the card without expanding it', async () => {
    const user = userEvent.setup();
    render(view([question()]));
    screen.getByRole('button', { name: 'Split it' }).focus();
    await user.keyboard('{Enter}');
    expect(onAction).toHaveBeenLastCalledWith({ notification: expect.objectContaining({ id: 'q-1' }), action: 'reply', replyText: 'Split it' });
    expect(document.querySelector('.noggin-notif-card')).toHaveAttribute('data-expanded', 'false');
  });

  it('keeps an unanswered question exactly as it was while its chat works, except for a spinner', () => {
    const { rerender } = render(view([question()]));
    const bar = () => screen.getByRole('button', { name: 'Long chat title: Split it into two?' });
    const text = bar().textContent;
    expect(spinner()).toBeNull();
    rerender(view([question(), running()]));
    expect(document.querySelectorAll('.noggin-notif-card')).toHaveLength(1);
    expect(bar().textContent).toBe(text);
    expect(spinner()).not.toBeNull();
    expect(within(bar()).getByRole('button', { name: 'Split it' })).toBeEnabled();
  });

  it("asks for attention when the chat is waiting for an answer in it", () => {
    render(view([running({ run: { origin: 'item', phase: 'blocked' } })]));
    expect(screen.getByRole('status')).toHaveTextContent('Long chat titlewaiting in chat');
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

  it('shows the newest request when a chat has several, and keeps chats in a fixed order', () => {
    const reply = running({ id: 'run-2', seq: 5, summary: 'You: Split it', run: { origin: 'item', phase: 'starting' }, ...at(5) });
    const other = running({ id: 'run-0', collaboratorId: 'agent:copilot/a0', skillName: 'build', ...at(9) });
    expect(toStatusCards([running({ seq: 8 }), reply, other]).map((c) => c.id)).toEqual(['run-0', 'run-2']);
    expect(toStatusCards([other, question(), reply]).map((c) => [c.id, c.running?.id])).toEqual([['run-0', undefined], ['q-1', 'run-2']]);
  });
});
