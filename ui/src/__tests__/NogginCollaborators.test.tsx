import { describe, it, expect } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { verbs } from '@noggin/engine';

import { NogginCollaborators } from '../NogginCollaborators';
import { ActivityTracker, agentChanges, retainAgentIdentity } from '../activity';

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
    expect(items[0].getAttribute('title')).toMatch(/Active · last active/);
    expect(items[1]).toHaveTextContent('you');
    expect(items[1].textContent).not.toMatch(/just now|ago|active|recent|idle|inactive/i);
    expect(items[1].getAttribute('data-presence')).toBe('active');
    expect(items[1].getAttribute('title')).toMatch(/Active · last active/);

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
});
