// Collaborators bar: lists everyone recorded in the noggin's `collaborators`
// list as wrapping chips with their permanently assigned icon and color, and
// last-activity details in the tooltip. Sits above the tree view inside the
// noggin pane.

import { useEffect, useState } from 'react';
import type { Collaborator, Noggin } from '@noggin/engine';
import { Icon } from './Icon';
import { cn } from './cn';
import { CollaboratorChip } from './internal/CollaboratorChip';
import { CollaboratorHoverCard } from './internal/CollaboratorHoverCard';
import {
  collaboratorDisplayName,
  nextPresenceChangeMs,
  presenceLevelOf,
  type ItemActivity,
  type PresenceLevel,
} from './activity';

/** @public Props for {@link NogginCollaborators}. */
export interface NogginCollaboratorsProps {
  /** Live noggin whose persisted `collaborators` list to display. */
  noggin: Noggin | null;
  /** Optional live row activity, used to keep currently active agents fresh. */
  activity?: ItemActivity;
  /** Show only collaborator icons with presence badges (no name labels). */
  iconsOnly?: boolean;
  /** Layout variant: `'bar'` (default standalone strip) or `'tab'` (inline tree toolbar tab). */
  variant?: 'bar' | 'tab';
  /** Called when the user clicks an item activity row inside a collaborator hover popover. */
  onSelectItem?: (itemKey: string) => void;
  /** Extra class on the root element. */
  className?: string;
}

const PRESENCE_RANK: Record<PresenceLevel, number> = {
  active: 0,
  recent: 1,
  idle: 2,
  inactive: 3,
};

/**
 * @public
 * Shows every collaborator recorded in `noggin.collaborators` as wrapping
 * chips in the order stored in the noggin, with Teams-style presence overlays
 * derived from `lastSeenAt` and rich hover cards showing all activity by each
 * collaborator. Hidden when the list is empty.
 */
export function NogginCollaborators({
  noggin,
  activity,
  iconsOnly = false,
  variant = 'bar',
  onSelectItem,
  className,
}: NogginCollaboratorsProps) {
  const [collaborators, setCollaborators] = useState<readonly Collaborator[]>(
    () => noggin?.collaborators ?? [],
  );
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!noggin) {
      setCollaborators([]);
      return;
    }
    setCollaborators(noggin.collaborators ?? []);
    setNow(Date.now());
    const sub = noggin.onDidChange(() => {
      setCollaborators(noggin.collaborators ?? []);
      setNow(Date.now());
    });
    return () => sub.dispose();
  }, [noggin]);

  // Schedule a single timer for the earliest upcoming presence tier transition.
  useEffect(() => {
    let soonest: number | null = null;
    for (const c of collaborators) {
      const wait = nextPresenceChangeMs(c.lastSeenAt, now);
      if (wait !== null && (soonest === null || wait < soonest)) soonest = wait;
    }
    if (soonest === null) return;
    const timer = setTimeout(() => setNow(Date.now()), soonest);
    return () => clearTimeout(timer);
  }, [collaborators, now]);

  if (collaborators.length === 0) return null;

  const liveByAgent = new Map<string, PresenceLevel>();
  if (activity) {
    for (const row of activity.values()) {
      const prev = liveByAgent.get(row.by);
      if (!prev || PRESENCE_RANK[row.phase] < PRESENCE_RANK[prev]) {
        liveByAgent.set(row.by, row.phase);
      }
    }
  }

  return (
    <section
      className={cn(
        'noggin-collaborators',
        variant === 'tab' && 'noggin-collaborators--tab',
        iconsOnly && 'noggin-collaborators--icons-only',
        className,
      )}
      aria-label="Collaborators"
    >
      <ul className="noggin-collaborators-list">
        {collaborators.map((c) => {
          const fromStamp = presenceLevelOf(c.lastSeenAt, now);
          const fromLive = liveByAgent.get(c.id);
          const presence = fromLive && PRESENCE_RANK[fromLive] < PRESENCE_RANK[fromStamp]
            ? fromLive
            : fromStamp;
          const displayName = c.name || collaboratorDisplayName(c.id);
          return (
            <CollaboratorHoverCard
              key={c.id}
              noggin={noggin}
              by={c.id}
              name={displayName}
              icon={c.icon}
              color={c.color}
              presence={presence}
              scope={{ kind: 'all' }}
              openDelay={300}
              closeDelay={150}
              onSelectItem={onSelectItem}
            >
              <CollaboratorChip
                as="li"
                className="noggin-collaborator-row"
                size={variant === 'tab' ? 'compact' : 'default'}
                by={c.id}
                name={displayName}
                icon={c.icon}
                color={c.color}
                presence={presence}
                showName={!iconsOnly}
                data-collaborator-tab-id={c.id}
              >
                {noggin && !noggin.readOnly && (
                  <button
                    type="button"
                    className="noggin-collaborator-remove"
                    aria-label={`Remove ${displayName}`}
                    title={`Remove ${displayName}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void noggin.removeCollaborator({ id: c.id }).catch(() => {});
                    }}
                  >
                    <Icon name="close" />
                  </button>
                )}
              </CollaboratorChip>
            </CollaboratorHoverCard>
          );
        })}
      </ul>
    </section>
  );
}
