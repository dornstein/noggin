import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { verbs } from '@noggin/engine';

import { NogginCollaborators, partitionCollaborators } from '../NogginCollaborators';
import { NogginTree } from '../NogginTree';
import { CollaboratorHoverCard, COLLABORATOR_HOVER_OPEN_DELAY_MS } from '../internal/CollaboratorHoverCard';
import {
  chooseToolbarTierAndLayout,
  solveCollaboratorLayout,
  waterFillLabelCap,
} from '../internal/collaboratorLayout';
import { createNogginActions } from '../actions';
import { projectTree } from '../treeOps';
import { ActivityTracker, agentChanges, projectItemActivity, retainAgentIdentity } from '../activity';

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
    // Put user first (slot 0) so the agent gets slot 1 (--noggin-agent-2-fg).
    const itemKey = (await verbs.add(noggin, { by: 'user', title: 'User item' })).targetKey!;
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

  it('removes a collaborator from its hover popover card (not the chip itself), and hides remove when read-only', async () => {
    const noggin = await openMemoryNoggin();
    await verbs.show(noggin, { by: 'agent:copilot/dead-1234' });
    await verbs.add(noggin, { by: 'user', title: 'Keep me' });

    const { container: barContainer } = render(<NogginCollaborators noggin={noggin} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    // Remove button is no longer mounted on the chip itself.
    expect(barContainer.querySelector('.noggin-collaborator-remove')).toBeNull();

    // Open the collaborator hover popover and click its remove button.
    render(
      <CollaboratorHoverCard
        noggin={noggin}
        by="agent:copilot/dead-1234"
        name="copilot · dead-123"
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
    const removeBtn = await screen.findByRole('button', { name: 'Remove copilot · dead-123' });
    await act(async () => {
      fireEvent.click(removeBtn);
    });

    expect(noggin.collaborators.map((c) => c.id)).toEqual(['user']);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('listitem')).toHaveTextContent('you');

    // Read-only noggins omit the popover remove button too.
    const baseRo = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        collaborators: [
          {
            id: 'agent:copilot/dead-1234',
            color: 0,
            icon: 'copilot',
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
    expect(screen.queryByRole('button', { name: 'Remove copilot · dead-123' })).toBeNull();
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
          { id: 'user', color: 0, icon: 'account', firstSeenAt: isoAgo(120), lastSeenAt: isoAgo(2) },
          { id: 'agent:copilot/live', name: 'Active Session', color: 1, icon: 'copilot', firstSeenAt: isoAgo(30), lastSeenAt: isoAgo(0) },
          { id: 'agent:copilot/old-1', name: 'Older Session', color: 2, icon: 'copilot', firstSeenAt: isoAgo(200), lastSeenAt: isoAgo(90) },
          { id: 'agent:copilot/old-2', name: 'Recent Finished', color: 3, icon: 'copilot', firstSeenAt: isoAgo(60), lastSeenAt: isoAgo(20) },
        ],
        items: [],
      },
    });

    // Pure partition helper keeps active/idle inline and sorts inactive newest-first.
    const part = partitionCollaborators(noggin.collaborators, undefined, undefined, now);
    expect(part.inline.map((r) => r.collaborator.id)).toEqual(['user', 'agent:copilot/live']);
    expect(part.overflow.map((r) => r.collaborator.id)).toEqual(['agent:copilot/old-2', 'agent:copilot/old-1']);

    const user = userEvent.setup();
    const onRemove = vi.fn();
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
          onRemoveCollaborator={onRemove}
        />,
      );
    };

    const { rerender } = render(
      <NogginCollaborators
        noggin={noggin}
        variant="tab"
        selectedIds={selected}
        onToggleCollaborator={onToggle}
        onRemoveCollaborator={onRemove}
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

    // Overflow menu lists inactive sessions most-recently-seen first with ages.
    const menu = await screen.findByRole('menu');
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

    // Removing 'Older Session' from the overflow menu removes it from the noggin and hides the trigger.
    await user.click(screen.getByRole('button', { name: '+1 inactive' }));
    const removeBtn = await screen.findByRole('button', { name: 'Remove Older Session' });
    await user.click(removeBtn);
    expect(onRemove).toHaveBeenCalledWith('agent:copilot/old-1');
    expect(noggin.collaborators.map((c) => c.id)).not.toContain('agent:copilot/old-1');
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
});
