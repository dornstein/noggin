// Collaborators bar: lists everyone recorded in the noggin's `collaborators`
// list as wrapping chips with their permanently assigned icon and color, and
// last-activity details in the tooltip. Sits above the tree view inside the
// noggin pane.

import { useEffect, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { Collaborator, Noggin } from '@noggin/engine';
import { cn } from './cn';
import { Icon } from './Icon';
import { CollaboratorAvatar } from './internal/CollaboratorAvatar';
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

export interface RankedCollaborator {
  readonly collaborator: Collaborator;
  readonly presence: PresenceLevel;
}

/**
 * Partition collaborators into inline chips and overflow (inactive) entries.
 * Active, recent, and idle collaborators always stay inline, along with any
 * inactive collaborator currently selected as an active filter. Remaining
 * inactive collaborators move to the overflow menu, sorted most-recently-seen first.
 */
export function partitionCollaborators(
  collaborators: readonly Collaborator[],
  activity: ItemActivity | undefined,
  selectedIds: ReadonlySet<string> | undefined,
  now: number,
): {
  inline: RankedCollaborator[];
  overflow: RankedCollaborator[];
} {
  const liveByAgent = new Map<string, PresenceLevel>();
  if (activity) {
    for (const row of activity.values()) {
      const prev = liveByAgent.get(row.by);
      if (!prev || PRESENCE_RANK[row.phase] < PRESENCE_RANK[prev]) {
        liveByAgent.set(row.by, row.phase);
      }
    }
  }

  const inline: RankedCollaborator[] = [];
  const overflow: RankedCollaborator[] = [];
  for (const collaborator of collaborators) {
    const fromStamp = presenceLevelOf(collaborator.lastSeenAt, now);
    const fromLive = liveByAgent.get(collaborator.id);
    const presence = fromLive && PRESENCE_RANK[fromLive] < PRESENCE_RANK[fromStamp]
      ? fromLive
      : fromStamp;
    if (presence !== 'inactive' || selectedIds?.has(collaborator.id)) {
      inline.push({ collaborator, presence });
    } else {
      overflow.push({ collaborator, presence });
    }
  }

  overflow.sort((a, b) => {
    const ta = Date.parse(a.collaborator.lastSeenAt);
    const tb = Date.parse(b.collaborator.lastSeenAt);
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });

  return { inline, overflow };
}

function formatInactiveAge(lastSeenAt: string, now: number): string {
  const ms = Date.parse(lastSeenAt);
  if (!Number.isFinite(ms)) return '';
  const diffMin = Math.max(1, Math.floor((now - ms) / 60_000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 14) return `${diffDay}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * @public
 * Shows active, recent, idle, and selected collaborators recorded in
 * `noggin.collaborators` as chips with Teams-style presence overlays derived
 * from `lastSeenAt` and rich hover cards, tucking unselected inactive
 * collaborators into a `+N inactive` overflow menu at the end of the strip.
 * Hidden when the list is empty.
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
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [activeOverflowCardId, setActiveOverflowCardId] = useState<string | null>(null);
  const [overflowCardSide, setOverflowCardSide] = useState<'left' | 'right' | 'bottom'>('left');
  const overflowMenuRef = useRef<HTMLDivElement | null>(null);

  const pickOverflowCardSide = () => {
    const rect = overflowMenuRef.current?.getBoundingClientRect();
    if (!rect || typeof window === 'undefined' || window.innerWidth <= 0) {
      setOverflowCardSide('left');
      return;
    }
    const spaceLeft = rect.left - 16;
    const spaceRight = window.innerWidth - rect.right - 16;
    if (spaceLeft >= 240) setOverflowCardSide('left');
    else if (spaceRight >= 240) setOverflowCardSide('right');
    else setOverflowCardSide('bottom');
  };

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

  const { inline, overflow } = partitionCollaborators(collaborators, activity, selectedIds, now);
  const hasFilter = Boolean(selectedIds && selectedIds.size > 0);
  const interactive = Boolean(onToggleCollaborator);
  const effectiveLabelMode = labelMode ?? (iconsOnly ? 'none' : 'all');
  const allIconsOnly = effectiveLabelMode === 'none';
  const compactOverflow = allIconsOnly;
  const canRemove = Boolean(noggin && !noggin.readOnly);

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
        {inline.map(({ collaborator: c, presence }) => {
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
        {overflow.length > 0 && (
          <li className="noggin-collaborator-item noggin-collaborator-overflow-item" data-presence="inactive">
            <DropdownMenu.Root
              modal={false}
              open={overflowOpen}
              onOpenChange={(next) => {
                setOverflowOpen(next);
                if (!next) setActiveOverflowCardId(null);
              }}
            >
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className={cn(
                    'noggin-collaborator-overflow-btn',
                    variant === 'tab' && 'noggin-collaborator-overflow-btn--compact',
                  )}
                  data-collaborator-overflow="true"
                  aria-label={`+${overflow.length} inactive`}
                  title={`${overflow.length} inactive collaborator${overflow.length === 1 ? '' : 's'}`}
                >
                  <span>{compactOverflow ? `+${overflow.length}` : `+${overflow.length} inactive`}</span>
                  <Icon name="chevron-down" className="noggin-collaborator-overflow-chevron" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  ref={overflowMenuRef}
                  className="ctx-menu noggin-collaborator-overflow-menu"
                  align="end"
                  sideOffset={4}
                  collisionPadding={8}
                  onKeyDown={(event) => { event.stopPropagation(); }}
                  onPointerDownOutside={(event) => {
                    if ((event.target as HTMLElement | null)?.closest?.('.noggin-collab-card')) {
                      event.preventDefault();
                    }
                  }}
                  onInteractOutside={(event) => {
                    if ((event.target as HTMLElement | null)?.closest?.('.noggin-collab-card')) {
                      event.preventDefault();
                    }
                  }}
                >
                  <div className="ctx-header">Inactive collaborators</div>
                  {overflow.map(({ collaborator: c }) => {
                    const displayName = c.name || collaboratorDisplayName(c.id);
                    const age = formatInactiveAge(c.lastSeenAt, now);
                    return (
                      <CollaboratorHoverCard
                        key={c.id}
                        noggin={noggin}
                        by={c.id}
                        name={displayName}
                        icon={c.icon}
                        color={c.color}
                        presence="inactive"
                        scope={{ kind: 'all' }}
                        side={overflowCardSide}
                        align={overflowCardSide === 'bottom' ? 'end' : 'start'}
                        open={activeOverflowCardId === c.id}
                        onOpenChange={(next) => {
                          if (next) pickOverflowCardSide();
                          setActiveOverflowCardId((prev) => (next ? c.id : prev === c.id ? null : prev));
                        }}
                        onSelectItem={onSelectItem ? (itemKey) => {
                          onSelectItem(itemKey);
                          setActiveOverflowCardId(null);
                          setOverflowOpen(false);
                        } : undefined}
                        onRemoveCollaborator={onRemoveCollaborator}
                      >
                        <div
                          className="noggin-collab-overflow-row"
                          onPointerEnter={() => {
                            pickOverflowCardSide();
                            if (activeOverflowCardId && activeOverflowCardId !== c.id) {
                              setActiveOverflowCardId(null);
                            }
                          }}
                        >
                          <DropdownMenu.Item
                            className="ctx-item noggin-collab-overflow-item"
                            disabled={!interactive}
                            onSelect={() => {
                              setActiveOverflowCardId(null);
                              onToggleCollaborator?.(c.id);
                            }}
                          >
                            <CollaboratorAvatar
                              by={c.id}
                              icon={c.icon}
                              color={c.color}
                              presence="inactive"
                              className="noggin-collaborator-avatar"
                            />
                            <span className="noggin-collab-overflow-name">{displayName}</span>
                            {age && <span className="noggin-collab-overflow-age">{age}</span>}
                          </DropdownMenu.Item>
                          {canRemove && (
                            <button
                              type="button"
                              className="noggin-collab-overflow-remove"
                              aria-label={`Remove ${displayName}`}
                              title={`Remove ${displayName} from collaborators`}
                              onClick={(event) => {
                                event.stopPropagation();
                                setActiveOverflowCardId((prev) => (prev === c.id ? null : prev));
                                void noggin!.removeCollaborator({ id: c.id });
                                onRemoveCollaborator?.(c.id);
                              }}
                            >
                              <Icon name="close" />
                            </button>
                          )}
                        </div>
                      </CollaboratorHoverCard>
                    );
                  })}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </li>
        )}
      </ul>
    </section>
  );
}
