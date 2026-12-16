import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { verbs } from '@noggin/engine';

import { NogginCollaborators, partitionCollaborators } from '../NogginCollaborators';
import { CollaboratorPresenceProvider } from '../collaboratorPresence';
import { NogginTree } from '../NogginTree';
import { CollaboratorHoverCard, COLLABORATOR_HOVER_OPEN_DELAY_MS } from '../internal/CollaboratorHoverCard';
import { isPointAimingAtRect } from '../internal/hoverSafeTriangle';
import {
  chooseToolbarTierAndLayout,
  solveCollaboratorLayout,
  waterFillLabelCap,
} from '../internal/collaboratorLayout';
import { createNogginActions } from '../actions';
import { projectTree } from '../treeOps';
import { ActivityTracker, agentChanges, projectItemActivity, retainAgentIdentity } from '../activity';
import type { NogginWorkflowRun } from '../types';

describe('<NogginCollaborators>', () => {
  it('renders nothing when empty and lists collaborators in noggin order with persisted icon and color', async () => {
    const noggin = await openMemoryNoggin();
    const { container } = render(<NogginCollaborators noggin={noggin} />);
    expect(container.firstChild).toBeNull();

    await act(async () => {
      await verbs.show(noggin, { by: 'agent:copilot/c275c563-4135', byName: 'Mark noggin item done' });
      await verbs.add(noggin, { by: 'user', title: 'First item' });
    });

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Mark noggin item done');
    expect(items[0].textContent).not.toMatch(/just now|ago|active|recent|idle|inactive/i);
    expect(items[0].getAttribute('data-presence')).toBe('active');
    expect(items[1]).toHaveTextContent('you');
    expect(items[1].textContent).not.toMatch(/just now|ago|active|recent|idle|inactive/i);
    expect(items[1].getAttribute('data-presence')).toBe('active');

    // First collaborator got slot 0 (--noggin-agent-1-fg) and copilot icon with presence badge.
    const firstIcon = items[0].querySelector('.noggin-avatar-icon') as HTMLElement;
    expect(firstIcon.style.color).toBe('var(--noggin-agent-1-fg)');
    expect(firstIcon.querySelector('.codicon-copilot')).not.toBeNull();
    expect(items[0].querySelector('.noggin-presence-badge')?.getAttribute('data-presence')).toBe('active');

    // Second collaborator (user) renders in a neutral color and account icon.
    const secondIcon = items[1].querySelector('.noggin-avatar-icon') as HTMLElement;
    expect(secondIcon.style.color).toBe('var(--noggin-canvas-fg-muted)');
    expect(secondIcon.querySelector('.codicon-account')).not.toBeNull();
  });

  it('uses persisted collaborator color and icon in ActivityTracker and keeps tree activity agents-only', async () => {
    const noggin = await openMemoryNoggin();
    // User defaults to neutral (`null`), first agent gets slot 0, second agent gets slot 1.
    const itemKey = (await verbs.add(noggin, { by: 'user', title: 'User item' })).targetKey!;
    await verbs.show(noggin, { by: 'agent:copilot/first' });
    await verbs.show(noggin, { by: 'agent:claude-code' });

    const seen: Array<ReadonlyMap<string, { by: string; color: number | null; icon: string }>> = [];
    const tracker = new ActivityTracker({ noggin, onChange: (m) => seen.push(m) });
    const sub = noggin.onDidChange((changes) => {
      const found = agentChanges(noggin, changes);
      if (found.length > 0) tracker.touch(found);
    });

    // User edits should not trigger tree-row activity.
    await verbs.edit(noggin, { by: 'user', key: itemKey, title: 'User edit' });
    expect(seen).toHaveLength(0);

    // Agent edit uses its persisted slot (1) and icon ('robot').
    await verbs.note(noggin, { by: 'agent:claude-code', key: itemKey, text: 'looked at it' });
    expect(seen).toHaveLength(1);
    const row = seen[0].get(noggin.items[0].key)!;
    expect(row.color).toBe(1);
    expect(row.icon).toBe('robot');

    // retainAgentIdentity agrees with the persisted collaborator.
    const held = retainAgentIdentity(noggin, 'agent:claude-code')!;
    expect(held.identity).toEqual({ by: 'agent:claude-code', color: 1, icon: 'robot' });
    held.dispose();

    sub.dispose();
    tracker.dispose();
  });

  it('archives a collaborator from its hover popover card (not the chip itself), preserves its record, and hides archive when read-only or already archived', async () => {
    const noggin = await openMemoryNoggin();
    await verbs.show(noggin, { by: 'agent:copilot/dead-1234', byName: 'Old chat' });
    await verbs.add(noggin, { by: 'user', title: 'Keep me' });

    const { container: barContainer } = render(<NogginCollaborators noggin={noggin} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    // Archive button is not mounted on the chip itself.
    expect(barContainer.querySelector('.noggin-collaborator-remove')).toBeNull();

    // Open the collaborator hover popover and click its archive button.
    render(
      <CollaboratorHoverCard
        noggin={noggin}
        by="agent:copilot/dead-1234"
        name="Old chat"
        icon="copilot"
        color={0}
        presence="active"
        scope={{ kind: 'all' }}
        openDelay={0}
        closeDelay={0}
      >
        <button type="button">Dead agent trigger</button>
      </CollaboratorHoverCard>,
    );
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Dead agent trigger' }));
    const archiveBtn = await screen.findByRole('button', { name: 'Archive Old chat' });
    await act(async () => {
      fireEvent.click(archiveBtn);
    });

    // Record stays persisted with archived: true, disappears from active chips,
    // and surfaces an Archived overflow menu so it can be restored.
    expect(noggin.collaborators.find((c) => c.id === 'agent:copilot/dead-1234')?.archived).toBe(true);
    expect(screen.queryByText('Old chat')).toBeNull();
    expect(screen.getByText('you')).toBeInTheDocument();
    const archivedTrigger = screen.getByRole('button', { name: '1 archived' });
    expect(archivedTrigger).toBeInTheDocument();

    // Hovering an already-archived collaborator (e.g. from Pulse history) shows "Archived" and omits Archive button.
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Dead agent trigger' }));
    const card = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('.noggin-collab-card');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(within(card).getByText('Archived')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive Old chat' })).toBeNull();

    // Opening the collaborators popup menu exposes Archived as the last item under Agents and restores the agent.
    const user = userEvent.setup();
    await user.click(archivedTrigger);
    expect(screen.getByText('Agents')).toBeInTheDocument();
    const archivedSubTrigger = screen.getByRole('menuitem', { name: /Archived/ });
    archivedSubTrigger.focus();
    await user.keyboard('{ArrowRight}');
    const restoreItem = await screen.findByRole('menuitem', { name: 'Restore Old chat' });
    await user.click(restoreItem);
    await waitFor(() => {
      expect(noggin.collaborators.find((c) => c.id === 'agent:copilot/dead-1234')?.archived).toBeUndefined();
    });
    expect(screen.getByText('Old chat')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '1 archived' })).toBeNull();

    // Read-only noggins omit the popover archive button too.
    const baseRo = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        collaborators: [
          {
            id: 'agent:copilot/dead-1234',
            color: 0,
            firstSeenAt: '2026-12-06T00:00:00.000Z',
            lastSeenAt: '2026-12-06T00:00:00.000Z',
          },
        ],
        items: [],
      },
    });
    const ro = Object.create(baseRo, { readOnly: { value: true } });
    render(
      <CollaboratorHoverCard
        noggin={ro}
        by="agent:copilot/dead-1234"
        name="copilot · dead-123"
        icon="copilot"
        color={0}
        presence="active"
        scope={{ kind: 'all' }}
        openDelay={0}
        closeDelay={0}
      >
        <button type="button">Read-only trigger</button>
      </CollaboratorHoverCard>,
    );
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Read-only trigger' }));
    await screen.findByText('No activity');
    expect(screen.queryByRole('button', { name: 'Archive copilot · dead-123' })).toBeNull();
  });

  it('filters Natural, Flow, Pulse, and Markdown views when clicking collaborator chips up top', async () => {
    const noggin = await openMemoryNoggin();
    const parentKey = (await verbs.add(noggin, { by: 'user', title: 'User root' })).targetKey!;
    const aliceKey = (await verbs.add(noggin, {
      by: 'agent:copilot/alice',
      byName: 'Alice',
      title: 'Alice child',
      placement: { kind: 'into', anchor: parentKey },
    })).targetKey!;
    const bobKey = (await verbs.add(noggin, {
      by: 'agent:copilot/bob',
      byName: 'Bob',
      title: 'Bob work',
    })).targetKey!;
    await verbs.note(noggin, { by: 'user', key: parentKey, text: 'Root context note' });
    await verbs.note(noggin, { by: 'agent:copilot/alice', key: aliceKey, text: 'Alice note' });
    await verbs.note(noggin, { by: 'user', key: aliceKey, text: 'User reply on Alice item' });
    await verbs.edit(noggin, { by: 'agent:copilot/bob', key: bobKey, status: 'in_progress' });

    const { container } = render(
      <NogginTree
        fileId="memory://collab-filter"
        nodes={projectTree(noggin)}
        actions={createNogginActions(noggin)}
        onSelect={() => {}}
        listWidth={800}
        listHeight={400}
      />,
    );

    const aliceBtn = screen.getByRole('button', { name: 'Alice' });
    const bobBtn = screen.getByRole('button', { name: 'Bob' });
    expect(aliceBtn).toHaveAttribute('aria-pressed', 'false');
    expect(bobBtn).toHaveAttribute('aria-pressed', 'false');

    // Natural view: selecting Alice keeps Alice's item and its ancestor ("User root"), hiding Bob.
    fireEvent.click(aliceBtn);
    expect(aliceBtn).toHaveAttribute('aria-pressed', 'true');
    expect(aliceBtn).toHaveAttribute('data-filter-state', 'selected');
    expect(bobBtn).toHaveAttribute('data-filter-state', 'dimmed');
    expect(screen.getByText('User root')).toBeInTheDocument();
    expect(screen.getByText('Alice child')).toBeInTheDocument();
    expect(screen.queryByText('Bob work')).toBeNull();

    // Multi-select OR: adding Bob brings Bob work back.
    fireEvent.click(bobBtn);
    expect(bobBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Bob work')).toBeInTheDocument();

    const user = userEvent.setup();

    // Deselect Bob so only Alice is selected, then verify Flow view.
    fireEvent.click(bobBtn);
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Flow' }));
    expect(screen.getByText('Alice child')).toBeInTheDocument();
    expect(screen.queryByText('Bob work')).toBeNull();
    // Ready group count reflects only Alice's 1 matching item (User root is context only).
    const readyGroup = Array.from(container.querySelectorAll('.noggin-flow-group'))
      .find((el) => el.querySelector('.noggin-flow-group-name')?.textContent === 'Ready');
    const readyCount = readyGroup?.querySelector('.noggin-flow-group-count');
    expect(readyCount).toHaveTextContent('1');

    // Pulse view: only events by Alice (not User's reply on Alice's item, not Bob's events).
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Pulse' }));
    expect(screen.getByText('Alice note')).toBeInTheDocument();
    expect(screen.queryByText('User reply on Alice item')).toBeNull();
    expect(screen.queryByText('Bob work')).toBeNull();

    // Markdown view: matching item shows all its notes (including User's reply),
    // while context-only ancestor ("User root") renders heading-only without its note.
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Markdown' }));
    const article = screen.getByRole('article', { name: 'Noggin document' });
    expect(article).toHaveTextContent('User root');
    expect(article).not.toHaveTextContent('Root context note');
    expect(article).toHaveTextContent('Alice child');
    expect(article).toHaveTextContent('Alice note');
    expect(article).toHaveTextContent('User reply on Alice item');
    expect(article).not.toHaveTextContent('Bob work');

    // Deselecting Alice restores all items.
    fireEvent.click(screen.getByRole('button', { name: 'Alice' }));
    expect(screen.getByRole('article', { name: 'Noggin document' })).toHaveTextContent('Bob work');
    expect(screen.getByRole('article', { name: 'Noggin document' })).toHaveTextContent('Root context note');
  });

  it('renders tree-row activity once per collaborator with write/read icons and active row wash on both reads and writes', async () => {
    const noggin = await openMemoryNoggin();
    const first = await verbs.add(noggin, {
      by: 'agent:copilot/c275c563-4135',
      byName: 'Noggin Plugin',
      title: 'Explore how noggin relates to plan documents',
    });
    const second = await verbs.add(noggin, {
      by: 'agent:copilot/c275c563-4135',
      byName: 'Noggin Plugin',
      title: 'Second item touched by same agent',
    });
    const { activity: writeActivity } = projectItemActivity(noggin);
    const { container, rerender } = render(
      <NogginTree
        nodes={projectTree(noggin)}
        actions={createNogginActions(noggin)}
        activity={writeActivity}
        onSelect={() => {}}
        onOpenDetails={() => {}}
        listWidth={500}
        listHeight={200}
      />,
    );

    // Collaborator appears only once in the tree — on its latest target (`second`).
    const chipsAfterWrite = container.querySelectorAll('.noggin-row-activity');
    expect(chipsAfterWrite).toHaveLength(1);
    const writeChip = chipsAfterWrite[0] as HTMLElement;
    const writeRow = writeChip.closest('.noggin-row') as HTMLElement;
    const title = writeRow.querySelector('.title') as HTMLElement;
    expect(title).toHaveTextContent('Second item touched by same agent');
    expect(title.nextElementSibling).toBe(writeChip.parentElement);
    expect(writeChip.classList.contains('noggin-collaborator-chip')).toBe(true);
    expect(writeChip.classList.contains('noggin-collaborator-chip--compact')).toBe(true);
    expect(writeChip.getAttribute('data-presence')).toBe('active');
    expect(writeChip.getAttribute('data-action')).toBe('write');
    expect(writeChip.querySelector('.noggin-collaborator-name')).toHaveTextContent('Noggin Plugin');
    expect(writeChip.querySelector('.noggin-avatar-icon .codicon-copilot')).not.toBeNull();
    expect(writeChip.querySelector('.noggin-collaborator-action-icon[data-action-icon="write"] .noggin-action-pen-body')).not.toBeNull();
    expect(writeChip.querySelector('.noggin-presence-badge')?.getAttribute('data-presence')).toBe('active');
    expect(writeRow.getAttribute('data-activity')).toBe('active');

    // Targeted read moves the single chip to `first` with an `eye` icon and active row wash.
    await verbs.show(noggin, { by: 'agent:copilot/c275c563-4135', key: first.targetKey! });
    const { activity: readActivity } = projectItemActivity(noggin);
    rerender(
      <NogginTree
        nodes={projectTree(noggin)}
        actions={createNogginActions(noggin)}
        activity={readActivity}
        onSelect={() => {}}
        onOpenDetails={() => {}}
        listWidth={500}
        listHeight={200}
      />,
    );

    const chipsAfterRead = container.querySelectorAll('.noggin-row-activity');
    expect(chipsAfterRead).toHaveLength(1);
    const readChip = chipsAfterRead[0] as HTMLElement;
    const readRow = readChip.closest('.noggin-row') as HTMLElement;
    expect(readRow.querySelector('.title')).toHaveTextContent('Explore how noggin relates to plan documents');
    expect(readChip.getAttribute('data-action')).toBe('read');
    expect(readChip.querySelector('.noggin-collaborator-action-icon[data-action-icon="read"] .noggin-action-eye-group')).not.toBeNull();
    expect(readRow.getAttribute('data-activity')).toBe('active');
    expect(second.targetKey).toBeTruthy();
  });

  it('places collaborators in the middle tree toolbar tab and supports icons-only mode', async () => {
    const emptyNoggin = await openMemoryNoggin();
    const { container: emptyContainer } = render(
      <NogginTree
        nodes={[]}
        actions={createNogginActions(emptyNoggin)}
        onSelect={() => {}}
        listWidth={700}
        listHeight={200}
      />,
    );
    expect(emptyContainer.querySelector('.noggin-tree-toolbar-middle')).toBeNull();

    const noggin = await openMemoryNoggin();
    await verbs.add(noggin, {
      by: 'agent:copilot/c275c563-4135',
      byName: 'Noggin Plugin',
      title: 'Item',
    });
    const { container } = render(
      <NogginTree
        nodes={projectTree(noggin)}
        actions={createNogginActions(noggin)}
        onSelect={() => {}}
        listWidth={700}
        listHeight={200}
      />,
    );
    const tabs = [...container.querySelectorAll('.noggin-tree-toolbar > .noggin-tree-toolbar-tab')];
    expect(tabs).toHaveLength(2);
    expect(tabs[0].classList.contains('noggin-tree-toolbar-middle')).toBe(true);
    expect(tabs[1].classList.contains('noggin-tree-toolbar-right')).toBe(true);
    expect(tabs[0].querySelector('.noggin-collaborators--tab')).not.toBeNull();
    expect(tabs[0].querySelector('.noggin-collaborator-chip--compact')).not.toBeNull();
    expect(tabs[0]).toHaveTextContent('Noggin Plugin');

    const { container: iconsContainer } = render(
      <NogginCollaborators noggin={noggin} variant="tab" iconsOnly />,
    );
    const item = iconsContainer.querySelector('.noggin-collaborator-row') as HTMLElement;
    expect(item.classList.contains('noggin-collaborator-chip--icon-only')).toBe(true);
    expect(item.getAttribute('data-badge-anchor')).toBe('avatar');
    expect(item.getAttribute('aria-label')).toBe('Noggin Plugin');
    expect(item.querySelector('.noggin-collaborator-name')).toBeNull();
    expect(item.querySelector('.noggin-avatar-icon .codicon-copilot')).not.toBeNull();
    expect(item.querySelector('.noggin-presence-badge')?.getAttribute('data-presence')).toBe('active');
  });

  it('shows scoped collaborator activity in top-tab vs item-row hover cards', async () => {
    let tick = 0;
    const noggin = await openMemoryNoggin({ now: () => new Date(++tick * 5_000) });
    const aKey = (await verbs.add(noggin, { by: 'agent:copilot/s1', byName: 'Noggin Plugin', title: 'Item A' })).targetKey!;
    const bKey = (await verbs.add(noggin, { by: 'agent:copilot/s1', byName: 'Noggin Plugin', title: 'Item B' })).targetKey!;
    await verbs.note(noggin, { by: 'agent:copilot/s1', key: aKey, text: 'Agent note on A' });
    await verbs.note(noggin, { by: 'user', key: aKey, text: 'User note on A' });
    await verbs.show(noggin, { by: 'agent:copilot/reader', byName: 'Read Only' });

    const onSelect = vi.fn();
    render(
      <CollaboratorHoverCard
        noggin={noggin}
        by="agent:copilot/s1"
        name="Noggin Plugin"
        icon="copilot"
        color={0}
        presence="active"
        scope={{ kind: 'all' }}
        openDelay={0}
        closeDelay={0}
        onSelectItem={onSelect}
      >
        <button type="button">Top trigger</button>
      </CollaboratorHoverCard>,
    );

    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Top trigger' }));
    const list = await screen.findByRole('list', { name: 'Collaborator activity' });
    expect(document.querySelector('.noggin-collab-card-name')).toHaveTextContent('Noggin Plugin');
    expect(document.querySelector('.noggin-collab-card-id')).toHaveTextContent('agent:copilot/s1');
    expect(list).toHaveTextContent('Item A');
    expect(list).toHaveTextContent('Item B');
    expect(list).toHaveTextContent('Agent note on A');
    expect(list).not.toHaveTextContent('User note on A');

    fireEvent.click(list.querySelector('.noggin-collab-card-event-btn') as HTMLElement);
    expect(onSelect).toHaveBeenCalledWith(aKey);

    const onOpenDetails = vi.fn();
    render(
      <CollaboratorHoverCard
        noggin={noggin}
        by="agent:copilot/s1"
        name="Noggin Plugin"
        icon="copilot"
        color={0}
        presence="active"
        scope={{ kind: 'item', itemKey: aKey }}
        openDelay={0}
        closeDelay={0}
        onOpenItemDetails={onOpenDetails}
      >
        <button type="button">Item trigger</button>
      </CollaboratorHoverCard>,
    );

    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Item trigger' }));
    const itemList = await screen.findByRole('list', { name: 'Collaborator activity' });
    expect(itemList).toHaveTextContent('Agent note on A');
    expect(itemList).toHaveTextContent('Added');
    expect(itemList).not.toHaveTextContent('Item B');
    expect(itemList.querySelector('.noggin-activity-item-title')).toBeNull();
    fireEvent.click(itemList.querySelector('.noggin-collab-card-event-btn') as HTMLElement);
    expect(onOpenDetails).toHaveBeenCalledWith(aKey);

    // Read-only collaborator shows quiet "No activity" empty state.
    render(
      <CollaboratorHoverCard
        noggin={noggin}
        by="agent:copilot/reader"
        name="Read Only"
        icon="copilot"
        color={1}
        presence="active"
        scope={{ kind: 'all' }}
        openDelay={0}
        closeDelay={0}
      >
        <button type="button">Reader trigger</button>
      </CollaboratorHoverCard>,
    );
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Reader trigger' }));
    expect(await screen.findByText('No activity')).toBeInTheDocument();

    // After reading a specific item, the reader's hover card surfaces that read and item title.
    await verbs.show(noggin, { by: 'agent:copilot/reader', byName: 'Read Only', key: bKey });
    render(
      <CollaboratorHoverCard
        noggin={noggin}
        by="agent:copilot/reader"
        name="Read Only"
        icon="copilot"
        color={1}
        presence="active"
        scope={{ kind: 'all' }}
        openDelay={0}
        closeDelay={0}
      >
        <button type="button">Reader item trigger</button>
      </CollaboratorHoverCard>,
    );
    fireEvent.pointerEnter(screen.getByRole('button', { name: 'Reader item trigger' }));
    const readerList = await screen.findByRole('list', { name: 'Collaborator activity' });
    expect(readerList).toHaveTextContent('Read');
    expect(readerList).toHaveTextContent('Item B');
  });

  it('animates the attention chip across rows via the flight overlay and hides the destination chip until landing', async () => {
    const noggin = await openMemoryNoggin();
    const first = await verbs.add(noggin, { by: 'agent:copilot/s1', byName: 'Pilot', title: 'Row 1' });
    const second = await verbs.add(noggin, { by: 'agent:copilot/s1', byName: 'Pilot', title: 'Row 2' });

    const origAnimate = HTMLElement.prototype.animate;
    const origRect = HTMLElement.prototype.getBoundingClientRect;
    let lastAnim: { onfinish: (() => void) | null; oncancel: (() => void) | null; cancel: ReturnType<typeof vi.fn> } | null = null;
    const animateSpy = vi.fn().mockImplementation(() => {
      lastAnim = { onfinish: null, oncancel: null, cancel: vi.fn() };
      return lastAnim as unknown as Animation;
    });
    HTMLElement.prototype.animate = animateSpy;
    HTMLElement.prototype.getBoundingClientRect = function mockRect(this: HTMLElement) {
      if (this.classList.contains('noggin-attention-flight-layer')) {
        return { left: 0, top: 0, right: 500, bottom: 200, width: 500, height: 200, x: 0, y: 0, toJSON() {} } as DOMRect;
      }
      const row = this.getAttribute('data-attention-row');
      if (row === second.targetKey) {
        return { left: 120, top: 44, right: 200, bottom: 61, width: 80, height: 17, x: 120, y: 44, toJSON() {} } as DOMRect;
      }
      if (row === first.targetKey) {
        return { left: 100, top: 10, right: 180, bottom: 27, width: 80, height: 17, x: 100, y: 10, toJSON() {} } as DOMRect;
      }
      return origRect.call(this);
    };

    try {
      const { container, rerender } = render(
        <NogginTree
          nodes={projectTree(noggin)}
          actions={createNogginActions(noggin)}
          activity={projectItemActivity(noggin).activity}
          onSelect={() => {}}
          listWidth={500}
          listHeight={200}
        />,
      );
      expect(animateSpy).not.toHaveBeenCalled();

      // Move agent attention from Row 2 up to Row 1 via a targeted read.
      await verbs.show(noggin, { by: 'agent:copilot/s1', key: first.targetKey! });
      rerender(
        <NogginTree
          nodes={projectTree(noggin)}
          actions={createNogginActions(noggin)}
          activity={projectItemActivity(noggin).activity}
          onSelect={() => {}}
          listWidth={500}
          listHeight={200}
        />,
      );

      expect(animateSpy).toHaveBeenCalledTimes(1);
      const [keyframes] = animateSpy.mock.calls[0] as [Keyframe[]];
      expect(keyframes).toEqual([
        { transform: 'translate3d(120px, 44px, 0)' },
        { transform: 'translate3d(100px, 10px, 0)' },
      ]);
      const destChip = container.querySelector('[data-attention-by="agent:copilot/s1"]') as HTMLElement;
      expect(destChip.getAttribute('data-flying')).toBe('true');
      expect(container.querySelectorAll('.noggin-attention-flight-chip')).toHaveLength(1);

      // Completing the animation removes the flying clone and reveals the destination chip.
      act(() => { lastAnim?.onfinish?.(); });
      expect(destChip.getAttribute('data-flying')).toBeNull();
      expect(container.querySelectorAll('.noggin-attention-flight-chip')).toHaveLength(0);
    } finally {
      HTMLElement.prototype.animate = origAnimate;
      HTMLElement.prototype.getBoundingClientRect = origRect;
    }
  });

  it('flies a collaborator down from the top Collaborators tab on entry and back up to park on exit', async () => {
    const noggin = await openMemoryNoggin();
    const item = await verbs.add(noggin, { by: 'user', title: 'Party item' });
    // Agent starts recorded on the top tab via whole-tree show (not yet in the tree).
    await verbs.show(noggin, { by: 'agent:copilot/park-1', byName: 'Parker' });

    const origAnimate = HTMLElement.prototype.animate;
    const origRect = HTMLElement.prototype.getBoundingClientRect;
    const anims: Array<{ onfinish: (() => void) | null; oncancel: (() => void) | null; cancel: ReturnType<typeof vi.fn> }> = [];
    const animateSpy = vi.fn().mockImplementation(() => {
      const a = { onfinish: null, oncancel: null, cancel: vi.fn() };
      anims.push(a);
      return a as unknown as Animation;
    });
    HTMLElement.prototype.animate = animateSpy;
    HTMLElement.prototype.getBoundingClientRect = function mockRect(this: HTMLElement) {
      if (this.classList.contains('noggin-attention-flight-layer--root')) {
        return { left: 0, top: 0, right: 600, bottom: 240, width: 600, height: 240, x: 0, y: 0, toJSON() {} } as DOMRect;
      }
      if (this.classList.contains('noggin-attention-flight-layer')) {
        return { left: 0, top: 32, right: 600, bottom: 240, width: 600, height: 208, x: 0, y: 32, toJSON() {} } as DOMRect;
      }
      if (this.getAttribute('data-collaborator-tab-id') === 'agent:copilot/park-1') {
        return { left: 260, top: 6, right: 340, bottom: 23, width: 80, height: 17, x: 260, y: 6, toJSON() {} } as DOMRect;
      }
      if (this.getAttribute('data-attention-by') === 'agent:copilot/park-1') {
        return { left: 110, top: 64, right: 190, bottom: 81, width: 80, height: 17, x: 110, y: 64, toJSON() {} } as DOMRect;
      }
      return origRect.call(this);
    };

    try {
      const { container, rerender } = render(
        <NogginTree
          nodes={projectTree(noggin)}
          actions={createNogginActions(noggin)}
          activity={new Map()}
          onSelect={() => {}}
          listWidth={600}
          listHeight={240}
        />,
      );
      expect(animateSpy).not.toHaveBeenCalled();

      // Agent visits the item -> flies down from its top-tab seat (260, 6) to the row (110, 64).
      await verbs.show(noggin, { by: 'agent:copilot/park-1', key: item.targetKey! });
      const activeMap = projectItemActivity(noggin).activity;
      rerender(
        <NogginTree
          nodes={projectTree(noggin)}
          actions={createNogginActions(noggin)}
          activity={new Map([['agent:copilot/park-1', activeMap.get('agent:copilot/park-1')!]])}
          onSelect={() => {}}
          listWidth={600}
          listHeight={240}
        />,
      );

      expect(animateSpy).toHaveBeenCalledTimes(1);
      const [enterKeyframes] = animateSpy.mock.calls[0] as [Keyframe[]];
      expect(enterKeyframes).toEqual([
        { transform: 'translate3d(260px, 6px, 0)', opacity: 0.85 },
        { transform: 'translate3d(110px, 64px, 0)', opacity: 1 },
      ]);
      act(() => { anims[0]?.onfinish?.(); });

      // Agent clears from tree (e.g. becomes inactive) -> flies back up from (110, 64) to park at (260, 6).
      rerender(
        <NogginTree
          nodes={projectTree(noggin)}
          actions={createNogginActions(noggin)}
          activity={new Map()}
          onSelect={() => {}}
          listWidth={600}
          listHeight={240}
        />,
      );

      expect(animateSpy).toHaveBeenCalledTimes(2);
      const [parkKeyframes] = animateSpy.mock.calls[1] as [Keyframe[]];
      expect(parkKeyframes).toEqual([
        { transform: 'translate3d(110px, 64px, 0)', opacity: 1 },
        { transform: 'translate3d(260px, 6px, 0)', opacity: 0.92, offset: 0.85 },
        { transform: 'translate3d(260px, 6px, 0)', opacity: 0 },
      ]);
      act(() => { anims[1]?.onfinish?.(); });
      expect(container.querySelectorAll('.noggin-attention-flight-chip')).toHaveLength(0);
    } finally {
      HTMLElement.prototype.animate = origAnimate;
      HTMLElement.prototype.getBoundingClientRect = origRect;
    }
  });

  it('water-fills collaborator label widths, prioritizes labels over static toolbar chrome, and keeps selected labels when crowded', async () => {
    // Water-filling gives short names ("you" = 20px) their natural width and divides
    // the rest fairly among longer names: (140 - 20) / 2 = 60px each.
    expect(waterFillLabelCap([20, 120, 100], 140)).toBe(60);
    expect(waterFillLabelCap([20, 50, 60], 200)).toBe(Infinity);

    const sevenChips = [
      { id: 'user', naturalLabelWidth: 20, selected: false },
      { id: 'a1', naturalLabelWidth: 110, selected: true },
      { id: 'a2', naturalLabelWidth: 95, selected: false },
      { id: 'a3', naturalLabelWidth: 130, selected: false },
      { id: 'a4', naturalLabelWidth: 85, selected: false },
      { id: 'a5', naturalLabelWidth: 100, selected: false },
      { id: 'a6', naturalLabelWidth: 90, selected: false },
    ];

    // At 540px middle space (e.g. wide toolbar ~1100px): 540 - 7*31 - 6*4 = 299px text budget,
    // user takes 20px, remaining 279/6 = 46px cap across the 6 longer labels.
    const wideFit = solveCollaboratorLayout(sevenChips, 540);
    expect(wideFit.mode).toBe('all');
    expect(wideFit.maxLabelWidth).toBe(46);
    expect(wideFit.fits).toBe(true);

    // At 300px middle space: all 7 labels would fall below 36px, so selected chip ('a1')
    // keeps its label while the 6 unselected chips switch to icon-only.
    const selectedFit = solveCollaboratorLayout(sevenChips, 300);
    expect(selectedFit.mode).toBe('selected');
    expect(selectedFit.maxLabelWidth).toBeNull();
    expect(selectedFit.fits).toBe(true);

    // When nothing is selected at 300px, all chips fall back to icons-only.
    const unselectedChips = sevenChips.map((c) => ({ ...c, selected: false }));
    const iconsFit = solveCollaboratorLayout(unselectedChips, 300);
    expect(iconsFit.mode).toBe('none');
    expect(iconsFit.fits).toBe(true);

    // Toolbar tier choice: compacts static chrome (wide -> standard -> compact) to preserve
    // all collaborator labels before dropping them to icons-only.
    const tiers = ['wide', 'standard', 'compact', 'narrow', 'ultra-narrow'] as const;
    const chrome = { wide: 500, standard: 420, compact: 345, narrow: 195, 'ultra-narrow': 120 };
    const compactChoice = chooseToolbarTierAndLayout(
      unselectedChips,
      tiers,
      (t) => 850 - chrome[t],
    );
    expect(compactChoice.tier).toBe('compact');
    expect(compactChoice.layout.mode).toBe('all');
    expect(compactChoice.layout.maxLabelWidth).toBeGreaterThanOrEqual(36);

    // When even ultra-narrow cannot fit all 12 labels, avoid staying stuck at ultra-narrow:
    // pick the widest tier where icons-only (or selected-labels) fits.
    const twelveChips = Array.from({ length: 12 }, (_, i) => ({
      id: `a${i}`,
      naturalLabelWidth: 100,
      selected: false,
    }));
    const relaxedChoice = chooseToolbarTierAndLayout(
      twelveChips,
      tiers,
      (t) => 800 - chrome[t],
    );
    expect(relaxedChoice.tier).toBe('wide');
    expect(relaxedChoice.layout.mode).toBe('none');
    expect(relaxedChoice.layout.fits).toBe(true);

    // When inline chips are empty (only the '+N inactive' overflow pill is shown)
    // and availableWidth is negative at wider tiers, compact the toolbar tier so
    // the overflow pill never gets clipped on the right.
    const overflowOnlyChoice = chooseToolbarTierAndLayout(
      [],
      tiers,
      (t) => 560 - chrome[t] - 90,
    );
    expect(overflowOnlyChoice.tier).toBe('standard');
    expect(overflowOnlyChoice.layout.mode).toBe('all');
    expect(overflowOnlyChoice.layout.fits).toBe(true);

    // When inline chips + compact overflow reserve exceed available width, solver reports fits: false
    // so TreeToolbar drops collaborators to the second row instead of clipping the overflow button.
    const tightWithOverflow = solveCollaboratorLayout(
      [
        { id: 'a', naturalLabelWidth: 70, selected: false },
        { id: 'b', naturalLabelWidth: 70, selected: false },
        { id: 'c', naturalLabelWidth: 70, selected: false },
      ],
      100,
      {
        labeledChrome: 31,
        iconOnlyWidth: 20,
        chipGap: 4,
        minReadableLabel: 36,
        overflowReserve: { labeled: 92, compact: 50 },
      },
    );
    expect(tightWithOverflow.fits).toBe(false);

    // Component rendering of labelMode="selected" + maxLabelWidth keeps only selected chip's label.
    const noggin = await openMemoryNoggin();
    await verbs.add(noggin, { by: 'agent:copilot/alice', byName: 'Alice Long Name', title: 'A' });
    await verbs.add(noggin, { by: 'agent:copilot/bob', byName: 'Bob Long Name', title: 'B' });
    const { container } = render(
      <NogginCollaborators
        noggin={noggin}
        variant="tab"
        labelMode="selected"
        maxLabelWidth={48}
        selectedIds={new Set(['agent:copilot/alice'])}
        onToggleCollaborator={() => {}}
      />,
    );
    const aliceChip = container.querySelector('[data-collaborator-tab-id="agent:copilot/alice"]') as HTMLElement;
    const bobChip = container.querySelector('[data-collaborator-tab-id="agent:copilot/bob"]') as HTMLElement;
    const aliceName = aliceChip.querySelector('.noggin-collaborator-name') as HTMLElement;
    expect(aliceName).toHaveTextContent('Alice Long Name');
    expect(aliceName.style.maxWidth).toBe('48px');
    expect(bobChip.querySelector('.noggin-collaborator-name')).toBeNull();
    expect(bobChip.classList.contains('noggin-collaborator-chip--icon-only')).toBe(true);
  });

  it('moves unselected inactive collaborators into a +N inactive overflow menu, promotes selected ones inline, and supports removal', async () => {
    const now = Date.now();
    const isoAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        collaborators: [
          { id: 'user', color: 0, firstSeenAt: isoAgo(120), lastSeenAt: isoAgo(2) },
          { id: 'agent:copilot/live', name: 'Active Session', color: 1, firstSeenAt: isoAgo(30), lastSeenAt: isoAgo(0) },
          { id: 'agent:copilot/old-1', name: 'Older Session', color: 2, firstSeenAt: isoAgo(200), lastSeenAt: isoAgo(90) },
          { id: 'agent:copilot/old-2', name: 'Recent Finished', color: 3, firstSeenAt: isoAgo(60), lastSeenAt: isoAgo(20) },
        ],
        items: [],
      },
    });

    // Pure partition helper keeps active/idle inline and sorts inactive newest-first.
    const part = partitionCollaborators(noggin.collaborators, undefined, undefined, now);
    expect(part.inline.map((r) => r.collaborator.id)).toEqual(['user', 'agent:copilot/live']);
    expect(part.overflow.map((r) => r.collaborator.id)).toEqual(['agent:copilot/old-2', 'agent:copilot/old-1']);

    const user = userEvent.setup();
    const onArchive = vi.fn();
    let selected = new Set<string>();
    const onToggle = (id: string) => {
      selected = new Set(selected);
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      rerender(
        <NogginCollaborators
          noggin={noggin}
          variant="tab"
          selectedIds={selected}
          onToggleCollaborator={onToggle}
          onArchiveCollaborator={onArchive}
        />,
      );
    };

    const { rerender } = render(
      <NogginCollaborators
        noggin={noggin}
        variant="tab"
        selectedIds={selected}
        onToggleCollaborator={onToggle}
        onArchiveCollaborator={onArchive}
      />,
    );

    // Inline shows 'you', 'Active Session', plus the '+2 inactive' trigger.
    expect(screen.getByRole('button', { name: 'you' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Active Session' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Recent Finished' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Older Session' })).toBeNull();

    const trigger = screen.getByRole('button', { name: '+2 inactive' });
    expect(trigger).toHaveTextContent('+2 inactive');
    await user.click(trigger);

    // Overflow menu groups inactive collaborators into People, Agents, and Workflows (omitting empty groups).
    const menu = await screen.findByRole('menu');
    expect(Array.from(menu.querySelectorAll('.ctx-header')).map((el) => el.textContent)).toEqual(['Agents']);
    const menuItems = within(menu).getAllByRole('menuitem');
    expect(menuItems.map((el) => el.querySelector('.noggin-collab-overflow-name')?.textContent)).toEqual([
      'Recent Finished',
      'Older Session',
    ]);
    expect(menuItems[0]).toHaveTextContent('20m ago');
    expect(menuItems[1]).toHaveTextContent('1h ago');

    // Hovering an overflow collaborator opens its CollaboratorHoverCard, and
    // moving to another row replaces it so at most one hover card is visible.
    const row0 = menuItems[0]!.closest('.noggin-collab-overflow-row') as HTMLElement;
    const row1 = menuItems[1]!.closest('.noggin-collab-overflow-row') as HTMLElement;
    fireEvent.pointerEnter(row0);
    expect(await screen.findByText('agent:copilot/old-2')).toBeInTheDocument();
    expect(document.querySelectorAll('.noggin-collab-card')).toHaveLength(1);
    fireEvent.pointerEnter(row1);
    expect(await screen.findByText('agent:copilot/old-1')).toBeInTheDocument();
    expect(screen.queryByText('agent:copilot/old-2')).toBeNull();
    expect(document.querySelectorAll('.noggin-collab-card')).toHaveLength(1);
    fireEvent.pointerLeave(row1);

    // Selecting 'Recent Finished' promotes it inline as a selected filter and leaves '+1 inactive'.
    await user.click(menuItems[0]!);
    const promoted = screen.getByRole('button', { name: 'Recent Finished' });
    expect(promoted).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '+1 inactive' })).toHaveTextContent('+1 inactive');

    // Archiving 'Older Session' from the overflow menu archives it on the noggin and hides the trigger.
    await user.click(screen.getByRole('button', { name: '+1 inactive' }));
    const archiveBtn = await screen.findByRole('button', { name: 'Archive Older Session' });
    await user.click(archiveBtn);
    expect(onArchive).toHaveBeenCalledWith('agent:copilot/old-1');
    expect(noggin.collaborators.find((c) => c.id === 'agent:copilot/old-1')?.archived).toBe(true);
    expect(screen.queryByRole('button', { name: /\+\d+ inactive/ })).toBeNull();

    // Deselecting 'Recent Finished' sends it back into '+1 inactive'.
    await user.click(screen.getByRole('button', { name: 'Recent Finished' }));
    expect(screen.queryByRole('button', { name: 'Recent Finished' })).toBeNull();
    expect(screen.getByRole('button', { name: '+1 inactive' })).toBeInTheDocument();

    // Icons-only mode compacts '+1 inactive' to '+1' when inline chips exist.
    rerender(
      <NogginCollaborators
        noggin={noggin}
        variant="tab"
        labelMode="none"
        selectedIds={selected}
        onToggleCollaborator={onToggle}
      />,
    );
    expect(screen.getByRole('button', { name: '+1 inactive' })).toHaveTextContent('+1');
  });

  it('delays opening CollaboratorHoverCard until the pointer settles and resets the dwell timer while moving', async () => {
    vi.useFakeTimers();
    try {
      const noggin = await openMemoryNoggin();
      await verbs.show(noggin, { by: 'agent:copilot/dwell-1', byName: 'Dweller' });

      render(
        <CollaboratorHoverCard
          noggin={noggin}
          by="agent:copilot/dwell-1"
          name="Dweller"
          icon="copilot"
          color={0}
          presence="active"
          scope={{ kind: 'all' }}
        >
          <button type="button">Dwell trigger</button>
        </CollaboratorHoverCard>,
      );

      const trigger = screen.getByRole('button', { name: 'Dwell trigger' });
      fireEvent.pointerEnter(trigger, { clientX: 10, clientY: 10 });

      // Does not open immediately or while the mouse is still moving across the trigger.
      act(() => { vi.advanceTimersByTime(COLLABORATOR_HOVER_OPEN_DELAY_MS - 100); });
      expect(screen.queryByText('agent:copilot/dwell-1')).toBeNull();

      // Moving >= 3px resets the dwell timer so passing-by motion never flashes the card.
      fireEvent.pointerMove(trigger, { clientX: 30, clientY: 10 });
      act(() => { vi.advanceTimersByTime(COLLABORATOR_HOVER_OPEN_DELAY_MS - 100); });
      expect(screen.queryByText('agent:copilot/dwell-1')).toBeNull();

      // Leaving before settling cancels the open completely.
      fireEvent.pointerLeave(trigger);
      act(() => { vi.advanceTimersByTime(COLLABORATOR_HOVER_OPEN_DELAY_MS + 200); });
      expect(screen.queryByText('agent:copilot/dwell-1')).toBeNull();

      // Re-entering and pausing for the full dwell delay opens the card.
      fireEvent.pointerEnter(trigger, { clientX: 10, clientY: 10 });
      act(() => { vi.advanceTimersByTime(COLLABORATOR_HOVER_OPEN_DELAY_MS); });
      expect(screen.getByText('agent:copilot/dwell-1')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('surfaces workflow collaborators with zap icons, normal aging + unread dot on overflow, and hover-card controls', async () => {
    const now = Date.now();
    const isoAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        collaborators: [
          { id: 'workflow:copilot/live', name: 'decompose', color: 1, firstSeenAt: isoAgo(15), lastSeenAt: isoAgo(15) },
          { id: 'workflow:copilot/done-old', name: 'progress-report', color: 2, firstSeenAt: isoAgo(30), lastSeenAt: isoAgo(20) },
        ],
        items: [],
      },
    });

    const runningRun = {
      runId: 'live',
      collaboratorId: 'workflow:copilot/live',
      nogginUri: 'memory://test',
      skillName: 'decompose',
      status: 'running' as const,
      canControl: true,
      latestActivity: 'Adding child tasks',
      createdAt: isoAgo(15),
      updatedAt: isoAgo(15),
    };
    const doneOldRun = {
      runId: 'done-old',
      collaboratorId: 'workflow:copilot/done-old',
      nogginUri: 'memory://test',
      skillName: 'progress-report',
      status: 'completed' as const,
      output: '# Done\nShipped!',
      unread: true,
      createdAt: isoAgo(30),
      updatedAt: isoAgo(20),
      completedAt: isoAgo(20),
    };

    // Running workflow stays pinned inline even if lastSeenAt > 10m; completed workflow ages into overflow.
    const wfMap = new Map<string, NogginWorkflowRun>([
      [runningRun.collaboratorId, runningRun],
      [doneOldRun.collaboratorId, doneOldRun],
    ]);
    const part = partitionCollaborators(noggin.collaborators, undefined, undefined, now, wfMap);
    expect(part.inline.map((r) => r.collaborator.id)).toEqual(['workflow:copilot/live']);
    expect(part.overflow.map((r) => r.collaborator.id)).toEqual(['workflow:copilot/done-old']);

    const onPause = vi.fn();
    const onViewOutput = vi.fn();
    const onArchive = vi.fn();
    const onToggle = vi.fn();
    const user = userEvent.setup();

    render(
      <NogginCollaborators
        noggin={noggin}
        workflowRuns={[runningRun, doneOldRun]}
        workflowActions={{ onPause, onViewOutput, onArchive }}
        variant="tab"
        onToggleCollaborator={onToggle}
      />,
    );

    // Running workflow chip stays inline; clicking it toggles filter (Option A).
    const liveChip = screen.getByRole('button', { name: 'decompose' });
    expect(liveChip).toHaveAttribute('data-workflow-status', 'running');
    await user.click(liveChip);
    expect(onToggle).toHaveBeenCalledWith('workflow:copilot/live');

    // Completed old workflow moved to '+1 inactive' with unread dot indicator.
    const overflowTrigger = screen.getByRole('button', { name: '+1 inactive' });
    expect(overflowTrigger.querySelector('.noggin-workflow-unread-dot')).not.toBeNull();

    // Hovering the workflow chip opens the hover card with View output + Archive controls.
    render(
      <CollaboratorHoverCard
        noggin={noggin}
        by={doneOldRun.collaboratorId}
        name="progress-report"
        icon="zap"
        color={2}
        presence="inactive"
        scope={{ kind: 'all' }}
        open
        workflowRun={doneOldRun}
        workflowActions={{ onPause, onViewOutput, onArchive }}
      >
        <button type="button">Done WF</button>
      </CollaboratorHoverCard>,
    );

    await user.click(screen.getByRole('button', { name: /View output/i }));
    expect(onViewOutput).toHaveBeenCalledWith(doneOldRun);
    await user.click(screen.getByRole('button', { name: 'Archive progress-report' }));
    expect(onArchive).toHaveBeenCalledWith(doneOldRun);
  });

  it('keeps an open overflow hover card alive while moving diagonally across sibling rows toward the card', async () => {
    const cardRect = { left: 300, top: 100, right: 680, bottom: 420, width: 380, height: 320 };
    // Diagonal sweep down-right from row 0 (180, 115) across row 1 (225, 145) toward card buttons.
    expect(isPointAimingAtRect({ x: 225, y: 145 }, { x: 180, y: 115 }, cardRect, 'right')).toBe(true);
    // Straight down along the list (180, 145) is NOT aiming toward the card on the right.
    expect(isPointAimingAtRect({ x: 180, y: 145 }, { x: 180, y: 115 }, cardRect, 'right')).toBe(false);
    // Moving away (left) is NOT aiming toward a card on the right.
    expect(isPointAimingAtRect({ x: 140, y: 145 }, { x: 180, y: 115 }, cardRect, 'right')).toBe(false);

    const now = Date.now();
    const isoAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        collaborators: [
          { id: 'workflow:copilot/wf-a', name: 'decompose', color: 1, firstSeenAt: isoAgo(30), lastSeenAt: isoAgo(20) },
          { id: 'user', color: 0, firstSeenAt: isoAgo(40), lastSeenAt: isoAgo(25) },
        ],
        items: [],
      },
    });
    const wfRun = {
      runId: 'wf-a',
      collaboratorId: 'workflow:copilot/wf-a',
      nogginUri: 'memory://test',
      skillName: 'decompose',
      status: 'completed' as const,
      output: '# Decomposed',
      createdAt: isoAgo(30),
      updatedAt: isoAgo(20),
      completedAt: isoAgo(20),
    };

    const origRect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function mockRect(this: HTMLElement) {
      if (this.classList.contains('noggin-collab-card')) {
        return { ...cardRect, x: cardRect.left, y: cardRect.top, toJSON() {} } as DOMRect;
      }
      if (this.classList.contains('noggin-collaborator-overflow-menu')) {
        return { left: 40, top: 80, right: 288, bottom: 380, width: 248, height: 300, x: 40, y: 80, toJSON() {} } as DOMRect;
      }
      return origRect.call(this);
    };

    const onViewOutput = vi.fn();
    const user = userEvent.setup();
    try {
      render(
        <NogginCollaborators
          noggin={noggin}
          workflowRuns={[wfRun]}
          workflowActions={{ onViewOutput }}
          variant="tab"
          onToggleCollaborator={() => {}}
        />,
      );

      await user.click(screen.getByRole('button', { name: '+2 inactive' }));
      const menu = await screen.findByRole('menu');
      const items = within(menu).getAllByRole('menuitem');
      const wfItem = items.find((el) => el.textContent?.includes('decompose'))!;
      const otherItem = items.find((el) => el.textContent?.includes('you'))!;
      const wfRow = wfItem.closest('.noggin-collab-overflow-row') as HTMLElement;
      const otherRow = otherItem.closest('.noggin-collab-overflow-row') as HTMLElement;

      // Hover the `decompose` row so its hover card opens to the right.
      fireEvent.pointerEnter(wfRow, { clientX: 180, clientY: 115 });
      const viewBtn = await screen.findByRole('button', { name: /View output/i });
      const cardEl = document.querySelector('.noggin-collab-card') as HTMLElement;
      cardEl.setAttribute('data-side', 'right');

      // Internal DropdownMenu.Item blur (e.g. moving across the row's archive button) does not close the card.
      fireEvent.blur(wfItem);
      expect(screen.getByRole('button', { name: /View output/i })).toBeInTheDocument();

      // Brushing the sibling row diagonally toward the card keeps the workflow card open!
      fireEvent.pointerLeave(wfRow, { clientX: 215, clientY: 138 });
      fireEvent.pointerEnter(otherRow, { clientX: 225, clientY: 145 });
      expect(screen.getByRole('button', { name: /View output/i })).toBeInTheDocument();

      // Entering the card and clicking View output works without the card disappearing.
      fireEvent.pointerEnter(cardEl, { clientX: 320, clientY: 210 });
      await user.click(viewBtn);
      expect(onViewOutput).toHaveBeenCalledWith(wfRun);
    } finally {
      HTMLElement.prototype.getBoundingClientRect = origRect;
    }
  });

  it('keeps inline collaborator chips in place when they fit, and docks them left of ItemRowActions when they collide', async () => {
    const noggin = await openMemoryNoggin();
    const origRect = HTMLElement.prototype.getBoundingClientRect;
    let chipRight = 240;
    const actionsLeft = 420;
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.classList.contains('noggin-row-activity-group')) {
        return { left: 150, right: chipRight, top: 0, bottom: 20, width: chipRight - 150, height: 20, x: 150, y: 0, toJSON: () => ({}) } as DOMRect;
      }
      if (this.classList.contains('noggin-item-actions')) {
        return { left: actionsLeft, right: 630, top: 0, bottom: 20, width: 210, height: 20, x: actionsLeft, y: 0, toJSON: () => ({}) } as DOMRect;
      }
      return origRect.call(this);
    });
    try {
      const k2 = (await noggin.add({ by: 'agent:copilot/s1', byName: 'Skills', title: 'Quiet task' })).targetKey!;
      const k1 = (await noggin.add({ by: 'agent:copilot/s1', byName: 'Skills', title: 'Active task' })).targetKey!;
      await noggin.note({ by: 'agent:copilot/s1', byName: 'Skills', key: k1, text: 'Working on it' });

      const actions = createNogginActions(noggin);
      const { activity } = projectItemActivity(noggin);

      const { container } = render(
        <NogginTree
          nodes={projectTree(noggin)}
          actions={actions}
          activity={activity}
          onSelect={vi.fn()}
          listWidth={640}
          listHeight={240}
        />,
      );

      const activeRow = container.querySelector<HTMLElement>(`[data-row-id="${k1}"]`)!;
      const quietRow = container.querySelector<HTMLElement>(`[data-row-id="${k2}"]`)!;

      // Quiet row never mounts a hover dock.
      expect(quietRow.querySelector('.noggin-item-hover-dock')).toBeNull();
      expect(quietRow.querySelector('.noggin-item-actions')).not.toBeNull();

      // Case 1: chip fits cleanly before ItemRowActions (240 + 6 <= 420) — stays inline, no hover dock.
      fireEvent.mouseEnter(activeRow);
      expect(activeRow.querySelector('.noggin-item-hover-dock')).toBeNull();
      expect(activeRow.querySelectorAll('.noggin-row-activity')).toHaveLength(1);

      // Case 2: chip would collide with ItemRowActions (500 + 6 > 420) — docks to the left of ItemRowActions.
      chipRight = 500;
      fireEvent.mouseEnter(activeRow);
      const dock = activeRow.querySelector<HTMLElement>('.noggin-item-hover-dock')!;
      expect(dock).not.toBeNull();
      const leading = dock.firstElementChild as HTMLElement;
      const actionsPill = dock.lastElementChild as HTMLElement;
      expect(leading).toHaveClass('noggin-item-hover-dock-leading');
      expect(actionsPill).toHaveClass('noggin-item-actions');
      const hoverChip = leading.querySelector<HTMLElement>('.noggin-hover-collaborator-chip')!;
      expect(hoverChip).not.toBeNull();
      expect(hoverChip).toHaveTextContent('Skills');
      expect(hoverChip).not.toHaveAttribute('data-attention-by');

      // Hovering the collaborator pill inside the dock opens its CollaboratorHoverCard and
      // pins the composite surface open via data-menu-open="true".
      fireEvent.pointerEnter(hoverChip);
      await waitFor(
        () => expect(document.querySelector('.noggin-collab-card')).not.toBeNull(),
        { timeout: 1500 },
      );
      expect(dock).toHaveAttribute('data-menu-open', 'true');

      // Case 3: once widened again (240 + 6 <= 420), hovering restores in-place mode.
      chipRight = 240;
      fireEvent.mouseEnter(activeRow);
      expect(activeRow.querySelector('.noggin-item-hover-dock')).toBeNull();
    } finally {
      rectSpy.mockRestore();
      await noggin.dispose();
    }
  });

  it('propagates live presence, connected plug badge, and folder/branch metadata to chips and hover cards', async () => {
    const now = Date.now();
    const isoAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        collaborators: [
          {
            id: 'agent:copilot/sess-live',
            name: 'Live Chat',
            color: 3,
            firstSeenAt: isoAgo(60),
            lastSeenAt: isoAgo(25), // would be inactive on disk alone
          },
          {
            id: 'agent:copilot/sess-other',
            name: 'Other Worktree Chat',
            color: 1,
            firstSeenAt: isoAgo(60),
            lastSeenAt: isoAgo(2),
            workspace: 'C:\\repos\\noggin-wt-other',
            worktree: true,
            branch: 'feat/other-branch',
          },
          {
            id: 'agent:copilot/sess-peer',
            name: 'Peer Chat',
            color: 2,
            firstSeenAt: isoAgo(60),
            lastSeenAt: isoAgo(25), // inactive on disk, promoted via live peer presence
          },
        ],
        items: [],
      },
    });
    const livePresence = new Map([
      ['agent:copilot/sess-live', { busy: true, lastActivityAt: new Date(now).toISOString() }],
      ['agent:copilot/sess-peer', { busy: true, lastActivityAt: new Date(now).toISOString() }],
      ['agent:copilot/sess-unseen', { busy: true, lastActivityAt: new Date(now).toISOString() }],
    ]);
    const connectedSession = {
      collaboratorId: 'agent:copilot/sess-live',
      title: 'Live Chat',
      workspacePath: 'C:\\repos\\noggin-wt-1',
      projectPath: 'C:\\repos\\noggin',
      branch: 'users/davidorn/canvas-ui',
    };
    const liveSessions = new Map([
      ['agent:copilot/sess-live', connectedSession],
      ['agent:copilot/sess-peer', {
        collaboratorId: 'agent:copilot/sess-peer',
        title: 'Peer Chat',
        workspacePath: 'C:\\repos\\noggin',
        projectPath: 'C:\\repos\\noggin',
        branch: 'feat/peer-live',
      }],
      ['agent:copilot/sess-unseen', {
        collaboratorId: 'agent:copilot/sess-unseen',
        title: 'Never Touched Noggin',
        workspacePath: 'C:\\repos\\noggin',
        projectPath: 'C:\\repos\\noggin',
        branch: 'main',
      }],
    ]);

    const { container } = render(
      <CollaboratorPresenceProvider presence={livePresence} connectedSession={connectedSession} sessions={liveSessions}>
        <NogginCollaborators noggin={noggin} variant="tab" />
        <CollaboratorHoverCard
          noggin={noggin}
          by="agent:copilot/sess-live"
          name="Live Chat"
          icon="copilot"
          color={3}
          presence="active"
          scope={{ kind: 'all' }}
          open
        >
          <button type="button">Connected card trigger</button>
        </CollaboratorHoverCard>
        <CollaboratorHoverCard
          noggin={noggin}
          by="agent:copilot/sess-other"
          name="Other Worktree Chat"
          icon="copilot"
          color={1}
          presence="idle"
          scope={{ kind: 'all' }}
          open
        >
          <button type="button">Other card trigger</button>
        </CollaboratorHoverCard>
        <CollaboratorHoverCard
          noggin={noggin}
          by="agent:copilot/sess-peer"
          name="Peer Chat"
          icon="copilot"
          color={2}
          presence="active"
          scope={{ kind: 'all' }}
          open
        >
          <button type="button">Peer card trigger</button>
        </CollaboratorHoverCard>
      </CollaboratorPresenceProvider>,
    );

    // Connected collaborator stays inline/active via live presence and gets the connected plug overlay.
    const liveChip = container.querySelector('[data-collaborator-tab-id="agent:copilot/sess-live"]') as HTMLElement;
    expect(liveChip).not.toBeNull();
    expect(liveChip.getAttribute('data-presence')).toBe('active');
    expect(liveChip.getAttribute('data-badge-anchor')).toBe('chip');
    expect(liveChip.querySelector('.noggin-avatar[data-connected="true"] .noggin-connected-badge .noggin-connected-plug')).not.toBeNull();
    expect(liveChip.querySelector('.noggin-presence-badge')).not.toBeNull();

    // Non-connected collaborator has no connected plug overlay.
    const otherChip = container.querySelector('[data-collaborator-tab-id="agent:copilot/sess-other"]') as HTMLElement;
    expect(otherChip).not.toBeNull();
    expect(otherChip.querySelector('.noggin-connected-badge')).toBeNull();

    // A live Copilot session that has never touched the noggin is NEVER added as a collaborator chip.
    expect(container.querySelector('[data-collaborator-tab-id="agent:copilot/sess-unseen"]')).toBeNull();

    // Connected hover card shows Connected pill + live folder/worktree & branch.
    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('noggin-wt-1 (worktree)')).toBeInTheDocument();
    expect(screen.getByText('users/davidorn/canvas-ui')).toBeInTheDocument();

    // Non-connected hover card shows persisted workspace/worktree & branch from `.noggin.yaml`.
    expect(screen.getByText('noggin-wt-other (worktree)')).toBeInTheDocument();
    expect(screen.getByText('feat/other-branch')).toBeInTheDocument();

    // Peer hover card enriched purely from live sessions map (no persisted workspace/branch) shows folder & branch.
    expect(screen.getByText('feat/peer-live')).toBeInTheDocument();

    await noggin.dispose();
  });

  it('opens the appearance popover when clicking the hover card avatar, persists custom color and semantic icon, and resets to default', async () => {
    const noggin = await openMemoryNoggin();
    await verbs.add(noggin, { by: 'agent:copilot/s1', byName: 'Release prep', title: 'Ship v1' });

    const user = userEvent.setup();
    const { container } = render(
      <>
        <NogginCollaborators noggin={noggin} variant="tab" />
        <CollaboratorHoverCard
          noggin={noggin}
          by="agent:copilot/s1"
          name="Release prep"
          icon="copilot"
          color={0}
          presence="active"
          scope={{ kind: 'all' }}
          open
        >
          <button type="button">Card trigger</button>
        </CollaboratorHoverCard>
      </>,
    );

    // Click the large avatar inside the collaborator card header to open the picker popover.
    await user.click(screen.getByRole('button', { name: 'Customize Release prep color and icon' }));

    const colorGroup = await screen.findByRole('radiogroup', { name: 'Collaborator color' });
    const iconGroup = screen.getByRole('radiogroup', { name: 'Collaborator icon' });
    expect(within(colorGroup).getAllByRole('radio')).toHaveLength(7);
    expect(within(iconGroup).getAllByRole('radio')).toHaveLength(40);

    // Choose Purple (slot 5) and semantic icon `rocket`.
    await user.click(within(colorGroup).getByRole('radio', { name: 'Purple' }));
    await user.click(within(iconGroup).getByRole('radio', { name: 'Release / Ship (rocket)' }));

    await waitFor(() => {
      const c = noggin.collaborators.find((e) => e.id === 'agent:copilot/s1');
      expect(c?.color).toBe(5);
      expect(c?.icon).toBe('rocket');
    });

    // Collaborator bar chip updates live to the custom icon and color.
    const chip = container.querySelector('[data-collaborator-tab-id="agent:copilot/s1"]') as HTMLElement;
    expect(chip.querySelector('.codicon-rocket')).not.toBeNull();
    expect((chip.querySelector('.noggin-avatar-icon') as HTMLElement).style.color).toBe('var(--noggin-agent-6-fg)');

    // Choose Neutral color (`null`).
    await user.click(within(colorGroup).getByRole('radio', { name: 'Neutral' }));
    await waitFor(() => {
      expect(noggin.collaborators.find((e) => e.id === 'agent:copilot/s1')?.color).toBeNull();
    });
    expect((chip.querySelector('.noggin-avatar-icon') as HTMLElement).style.color).toBe('var(--noggin-canvas-fg-muted)');

    // Reset restores harness default icon (`copilot`) and automatic color slot (`0`).
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => {
      const c = noggin.collaborators.find((e) => e.id === 'agent:copilot/s1');
      expect(c?.icon).toBeUndefined();
      expect(c?.color).toBe(0);
    });
    expect(chip.querySelector('.codicon-copilot')).not.toBeNull();

    await noggin.dispose();
  });

  it('groups inactive overflow collaborators into People, Agents, and Workflows in order', async () => {
    const now = Date.now();
    const isoAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        collaborators: [
          { id: 'workflow:copilot/wf-1', name: 'progress-report', color: 2, firstSeenAt: isoAgo(40), lastSeenAt: isoAgo(15) },
          { id: 'agent:copilot/ag-older', name: 'Older Agent', color: 1, firstSeenAt: isoAgo(90), lastSeenAt: isoAgo(60) },
          { id: 'user', color: 0, firstSeenAt: isoAgo(120), lastSeenAt: isoAgo(45) },
          { id: 'agent:copilot/ag-newer', name: 'Newer Agent', color: 3, firstSeenAt: isoAgo(50), lastSeenAt: isoAgo(20) },
        ],
        items: [],
      },
    });

    const user = userEvent.setup();
    render(<NogginCollaborators noggin={noggin} variant="tab" onToggleCollaborator={() => {}} />);

    await user.click(screen.getByRole('button', { name: '+4 inactive' }));
    const menu = await screen.findByRole('menu');
    expect(Array.from(menu.querySelectorAll('.ctx-header')).map((el) => el.textContent)).toEqual([
      'People',
      'Agents',
      'Workflows',
    ]);
    expect(menu.querySelectorAll('.ctx-sep')).toHaveLength(2);
    expect(
      within(menu).getAllByRole('menuitem').map((el) => el.querySelector('.noggin-collab-overflow-name')?.textContent),
    ).toEqual(['you', 'Newer Agent', 'Older Agent', 'progress-report']);
    // Inactive collaborators omit the corner presence badge entirely.
    expect(menu.querySelectorAll('.noggin-avatar[data-presence="inactive"]')).toHaveLength(4);
    expect(menu.querySelector('.noggin-presence-badge')).toBeNull();

    await noggin.dispose();
  });
});
