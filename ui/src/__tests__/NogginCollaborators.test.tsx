import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { verbs } from '@noggin/engine';

import { NogginCollaborators } from '../NogginCollaborators';
import { NogginTree } from '../NogginTree';
import { CollaboratorHoverCard } from '../internal/CollaboratorHoverCard';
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

    const seen: Array<ReadonlyMap<string, { by: string; color: number; icon: string }>> = [];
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

  it('removes a collaborator when its remove button is clicked, and hides remove buttons when read-only', async () => {
    const noggin = await openMemoryNoggin();
    await verbs.show(noggin, { by: 'agent:copilot/dead-1234' });
    await verbs.add(noggin, { by: 'user', title: 'Keep me' });

    render(<NogginCollaborators noggin={noggin} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    const removeBtn = screen.getByRole('button', { name: 'Remove copilot · dead-123' });
    await act(async () => {
      fireEvent.click(removeBtn);
    });

    expect(noggin.collaborators.map((c) => c.id)).toEqual(['user']);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('listitem')).toHaveTextContent('you');

    // Read-only noggins omit remove buttons.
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
    const { container } = render(<NogginCollaborators noggin={ro} />);
    expect(container.querySelector('.noggin-collaborator-remove')).toBeNull();
  });

  it('renders tree-row activity as a compact collaborator chip directly after the title', async () => {
    const noggin = await openMemoryNoggin();
    const added = await verbs.add(noggin, {
      by: 'agent:copilot/c275c563-4135',
      byName: 'Noggin Plugin',
      title: 'Explore how noggin relates to plan documents',
    });
    const { activity } = projectItemActivity(noggin);
    const { container } = render(
      <NogginTree
        nodes={projectTree(noggin)}
        actions={createNogginActions(noggin)}
        activity={activity}
        onOpenDetails={() => {}}
        listWidth={500}
        listHeight={200}
      />,
    );

    const row = container.querySelector('.noggin-row') as HTMLElement;
    const title = row.querySelector('.title') as HTMLElement;
    const chip = row.querySelector('.noggin-row-activity') as HTMLElement;
    expect(added.targetKey).toBeTruthy();
    expect(chip).not.toBeNull();
    expect(title.nextElementSibling).toBe(chip);
    expect(chip.classList.contains('noggin-collaborator-chip')).toBe(true);
    expect(chip.classList.contains('noggin-collaborator-chip--compact')).toBe(true);
    expect(chip.getAttribute('data-presence')).toBe('active');
    expect(chip.querySelector('.noggin-collaborator-name')).toHaveTextContent('Noggin Plugin');
    expect(chip.querySelector('.noggin-avatar-icon .codicon-copilot')).not.toBeNull();
    expect(chip.querySelector('.noggin-presence-badge')?.getAttribute('data-presence')).toBe('active');
  });

  it('places collaborators in the middle tree toolbar tab and supports icons-only mode', async () => {
    const emptyNoggin = await openMemoryNoggin();
    const { container: emptyContainer } = render(
      <NogginTree
        nodes={[]}
        actions={createNogginActions(emptyNoggin)}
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
        listWidth={700}
        listHeight={200}
      />,
    );
    const tabs = [...container.querySelectorAll('.noggin-tree-toolbar > .noggin-tree-toolbar-tab')];
    expect(tabs).toHaveLength(3);
    expect(tabs[0].classList.contains('noggin-tree-toolbar-left')).toBe(true);
    expect(tabs[1].classList.contains('noggin-tree-toolbar-middle')).toBe(true);
    expect(tabs[2].classList.contains('noggin-tree-toolbar-right')).toBe(true);
    expect(tabs[1].querySelector('.noggin-collaborators--tab')).not.toBeNull();
    expect(tabs[1].querySelector('.noggin-collaborator-chip--compact')).not.toBeNull();
    expect(tabs[1]).toHaveTextContent('Noggin Plugin');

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
    expect(itemList.querySelector('.noggin-collab-card-item-title')).toBeNull();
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
    expect(bKey).toBeTruthy();
  });
});
