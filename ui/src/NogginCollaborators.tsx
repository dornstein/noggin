// Collaborators bar: lists everyone recorded in the noggin's `collaborators`
// list as wrapping chips with their permanently assigned icon and color, and
// last-activity details in the tooltip. Sits above the tree view inside the
// noggin pane.

import { useEffect, useState } from 'react';
import type { Collaborator, Noggin } from '@noggin/engine';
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
  /**
   * Fine-grained label visibility mode (used by the responsive toolbar tab):
   * `'all'` shows every label, `'selected'` shows labels only on selected filter
   * chips, and `'none'` hides all labels. Overrides `iconsOnly` when provided.
   */
  labelMode?: 'all' | 'selected' | 'none';
  /** Optional pixel max-width applied to visible collaborator name labels. */
  maxLabelWidth?: number | null;
  /** Layout variant: `'bar'` (default standalone strip) or `'tab'` (inline tree toolbar tab). */
  variant?: 'bar' | 'tab';
  /** Collaborator IDs currently selected as active view filters (empty = show all). */
  selectedIds?: ReadonlySet<string>;
  /** Called when the user clicks a collaborator chip to toggle filtering by that collaborator. */
  onToggleCollaborator?: (id: string) => void;
  /** Called when the user removes a collaborator from the hover popover. */
  onRemoveCollaborator?: (id: string) => void;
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
  labelMode,
  maxLabelWidth = null,
  variant = 'bar',
  selectedIds,
  onToggleCollaborator,
  onRemoveCollaborator,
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

  const hasFilter = Boolean(selectedIds && selectedIds.size > 0);
  const interactive = Boolean(onToggleCollaborator);
  const effectiveLabelMode = labelMode ?? (iconsOnly ? 'none' : 'all');
  const allIconsOnly = effectiveLabelMode === 'none';

  return (
    <section
      className={cn(
        'noggin-collaborators',
        variant === 'tab' && 'noggin-collaborators--tab',
        allIconsOnly && 'noggin-collaborators--icons-only',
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
          const isSelected = Boolean(selectedIds?.has(c.id));
          const filterState = isSelected ? 'selected' : hasFilter ? 'dimmed' : undefined;
          const showChipName = effectiveLabelMode === 'all'
            || (effectiveLabelMode === 'selected' && isSelected);
          return (
            <li
              key={c.id}
              className="noggin-collaborator-item"
              data-presence={presence}
            >
              <CollaboratorHoverCard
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
                onRemoveCollaborator={onRemoveCollaborator}
              >
                <CollaboratorChip
                  as={interactive ? 'button' : 'span'}
                  className="noggin-collaborator-row"
                  size={variant === 'tab' ? 'compact' : 'default'}
                  by={c.id}
                  name={displayName}
                  icon={c.icon}
                  color={c.color}
                  presence={presence}
                  showName={showChipName}
                  maxLabelWidth={showChipName ? maxLabelWidth : null}
                  filterState={filterState}
                  data-collaborator-tab-id={c.id}
                  aria-pressed={interactive ? isSelected : undefined}
                  onClick={interactive ? () => onToggleCollaborator!(c.id) : undefined}
                />
              </CollaboratorHoverCard>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
