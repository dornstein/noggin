// Rich hover popover for collaborator chips: shared header (large avatar,
// display name, raw id, presence + timestamps) and Pulse-format activity
// records underneath.
//
// Two scopes:
//   - `all`  (top collaborator tab): every history entry by this collaborator
//             across the noggin; live rows jump/select the item on click.
//   - `item` (inline tree-row chip): every history entry by this collaborator
//             on that specific item (without repeating the item's title);
//             clicking opens item details when provided.

import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactElement } from 'react';
import * as HoverCard from '@radix-ui/react-hover-card';
import { isLink, type Item, type Noggin } from '@noggin/engine';
import { PRESENCE_LABEL, type PresenceLevel } from '../activity';
import { Icon } from '../Icon';
import { ActivityEntryRow } from './ActivityEntryRow';
import { CollaboratorAvatar } from './CollaboratorAvatar';
import { projectHistoryEvents } from './timelineView';

const MAX_SHOWN_EVENTS = 50;

/** Shared dwell delay (ms) before any CollaboratorHoverCard opens after the pointer settles. */
export const COLLABORATOR_HOVER_OPEN_DELAY_MS = 500;
/** Shared grace delay (ms) before a CollaboratorHoverCard closes after pointer leave. */
export const COLLABORATOR_HOVER_CLOSE_DELAY_MS = 180;
/** Minimum pointer travel (px) that counts as active motion and resets the open dwell timer. */
const DWELL_MOVE_THRESHOLD_PX = 3;

export type CollaboratorHoverScope =
  | { kind: 'all' }
  | { kind: 'item'; itemKey: string; parkedOnAncestor?: boolean };

export interface CollaboratorHoverCardProps {
  noggin: Noggin | null;
  by: string;
  name: string;
  icon: string;
  color: number | null;
  presence: PresenceLevel;
  scope: CollaboratorHoverScope;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  openDelay?: number;
  closeDelay?: number;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  onSelectItem?: (itemKey: string) => void;
  onOpenItemDetails?: (itemKey: string) => void;
  /** Called after the user removes this collaborator from the popover header. */
  onRemoveCollaborator?: (id: string) => void;
  children: ReactElement;
}

function formatFullTs(ts: string): string {
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return ts;
  }
}

function formatRelativeTs(ts: string): string {
  try {
    const d = new Date(ts);
    const diff = Date.now() - d.getTime();
    const m = Math.floor(diff / 60_000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    const days = Math.floor(h / 24);
    if (days < 7) return `${days}d ago`;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return ts;
  }
}

function formatEventTime(ts: string): string {
  try {
    const d = new Date(ts);
    const diff = Date.now() - d.getTime();
    if (diff < 24 * 60 * 60_000) {
      return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    }
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return ts;
  }
}

export function CollaboratorHoverCard({
  noggin,
  by,
  name,
  icon,
  color,
  presence,
  scope,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  openDelay = COLLABORATOR_HOVER_OPEN_DELAY_MS,
  closeDelay = COLLABORATOR_HOVER_CLOSE_DELAY_MS,
  side = 'bottom',
  align,
  onSelectItem,
  onOpenItemDetails,
  onRemoveCollaborator,
  children,
}: CollaboratorHoverCardProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

  const clearOpenTimer = () => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  };

  useEffect(() => clearOpenTimer, []);

  const commitOpen = (next: boolean) => {
    clearOpenTimer();
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    controlledOnOpenChange?.(next);
  };

  const scheduleOpen = () => {
    clearOpenTimer();
    if (openDelay <= 0) {
      commitOpen(true);
      return;
    }
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null;
      commitOpen(true);
    }, openDelay);
  };

  const handleRootOpenChange = (next: boolean) => {
    if (next) {
      if (!open) scheduleOpen();
    } else {
      commitOpen(false);
    }
  };

  const handleTriggerPointerEnter = (e: PointerEvent<HTMLElement>) => {
    lastPointerRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleTriggerPointerMove = (e: PointerEvent<HTMLElement>) => {
    if (open || openTimerRef.current === null || openDelay <= 0) return;
    const prev = lastPointerRef.current;
    if (!prev) {
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      return;
    }
    if (Math.hypot(e.clientX - prev.x, e.clientY - prev.y) >= DWELL_MOVE_THRESHOLD_PX) {
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      scheduleOpen();
    }
  };

  const handleTriggerPointerLeave = () => {
    lastPointerRef.current = null;
    clearOpenTimer();
  };

  const setOpen = commitOpen;

  const persisted = useMemo(
    () => (Array.isArray(noggin?.collaborators)
      ? noggin.collaborators.find((c) => c.id === by)
      : undefined),
    // Re-read whenever the card opens so timestamps stay fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [noggin, by, open],
  );

  const allEvents = useMemo(() => {
    if (!open || !noggin) return [];
    return projectHistoryEvents(noggin, {
      by,
      ...(scope.kind === 'item' ? { itemKey: scope.itemKey } : {}),
    });
  }, [open, noggin, by, scope]);

  const shownEvents = allEvents.slice(0, MAX_SHOWN_EVENTS);
  const overflowCount = allEvents.length - shownEvents.length;
  const lastSeenAt = persisted?.lastSeenAt ?? shownEvents[0]?.timestamp;
  const firstSeenAt = persisted?.firstSeenAt;
  const parkedOnAncestor = scope.kind === 'item' && Boolean(scope.parkedOnAncestor);
  const showItemTitle = scope.kind === 'all' || parkedOnAncestor;

  const activeRead = useMemo(() => {
    if (!open || !noggin || by === 'user') return null;
    const attn = persisted?.attention;
    if (!attn || attn.kind !== 'read') return null;
    if (scope.kind === 'item' && attn.key !== scope.itemKey) return null;
    const found = noggin.findByKey(attn.key);
    const item = found && !isLink(found) ? (found as Item) : undefined;
    if (!item) return null;
    return { itemKey: item.key, itemTitle: item.title, at: attn.at };
  }, [open, noggin, by, persisted, scope]);

  return (
    <HoverCard.Root open={open} onOpenChange={handleRootOpenChange} openDelay={0} closeDelay={closeDelay}>
      <HoverCard.Trigger
        asChild
        onPointerEnter={handleTriggerPointerEnter}
        onPointerMove={handleTriggerPointerMove}
        onPointerLeave={handleTriggerPointerLeave}
      >
        {children}
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          className="noggin-collab-card"
          side={side}
          align={align ?? (scope.kind === 'all' ? 'center' : 'start')}
          sideOffset={6}
          collisionPadding={10}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <header className="noggin-collab-card-header">
            <CollaboratorAvatar
              className="noggin-avatar--lg"
              by={by}
              icon={icon}
              color={color}
              presence={presence}
            />
            <div className="noggin-collab-card-identity">
              <div className="noggin-collab-card-name">{name}</div>
              {by !== name && <div className="noggin-collab-card-id">{by}</div>}
              <div className="noggin-collab-card-meta">
                <span className="noggin-collab-card-presence" data-presence={presence}>
                  {PRESENCE_LABEL[presence]}
                </span>
                {lastSeenAt && (
                  <span title={formatFullTs(lastSeenAt)}>
                    · Last active {formatRelativeTs(lastSeenAt)}
                  </span>
                )}
              </div>
              {firstSeenAt && (
                <div className="noggin-collab-card-meta" title={formatFullTs(firstSeenAt)}>
                  First seen {formatFullTs(firstSeenAt)}
                </div>
              )}
            </div>
            {persisted && noggin && !noggin.readOnly && (
              <button
                type="button"
                className="noggin-collab-card-remove"
                aria-label={`Remove ${name}`}
                title={`Remove ${name} from collaborators`}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  onRemoveCollaborator?.(by);
                  void noggin.removeCollaborator({ id: by }).catch(() => {});
                }}
              >
                <Icon name="trash" />
              </button>
            )}
          </header>

          <div className="noggin-collab-card-body">
            {shownEvents.length === 0 && !activeRead ? (
              <div className="noggin-collab-card-empty">No activity</div>
            ) : (
              <ul className="noggin-collab-card-list" aria-label="Collaborator activity">
                {activeRead && (() => {
                  const canSelect = scope.kind === 'all' && Boolean(onSelectItem);
                  const canOpenDetails = scope.kind === 'item' && Boolean(onOpenItemDetails);
                  const interactive = canSelect || canOpenDetails;
                  const onActivate = () => {
                    if (canSelect) {
                      onSelectItem?.(activeRead.itemKey);
                      setOpen(false);
                    } else if (canOpenDetails) {
                      onOpenItemDetails?.(activeRead.itemKey);
                      setOpen(false);
                    }
                  };
                  const readRow = (
                    <div className="noggin-activity-row noggin-activity-row--compact">
                      <div className="noggin-activity-line1">
                        <span className="noggin-activity-action" title="Read item">
                          <Icon name="eye" className="noggin-timeline-mark noggin-timeline-mark-read" />
                          <span className="noggin-activity-verb">Read</span>
                        </span>
                        {showItemTitle && (
                          <span
                            className="title noggin-activity-item-title"
                            title={activeRead.itemTitle}
                          >
                            {activeRead.itemTitle || '(untitled)'}
                          </span>
                        )}
                        <span className="noggin-activity-trailing">
                          <time
                            className="noggin-activity-time"
                            dateTime={activeRead.at}
                            title={formatFullTs(activeRead.at)}
                          >
                            {formatEventTime(activeRead.at)}
                          </time>
                        </span>
                      </div>
                    </div>
                  );
                  return (
                    <li key={`read:${activeRead.itemKey}:${activeRead.at}`} className="noggin-collab-card-event">
                      {interactive ? (
                        <button
                          type="button"
                          className="noggin-collab-card-event-btn"
                          onClick={onActivate}
                        >
                          {readRow}
                        </button>
                      ) : (
                        <div className="noggin-collab-card-event-static">{readRow}</div>
                      )}
                    </li>
                  );
                })()}
                {shownEvents.map((ev) => {
                  const isDeleted = Boolean(ev.deletedItem);
                  const canSelect = scope.kind === 'all' && !isDeleted && Boolean(onSelectItem);
                  const canOpenDetails = scope.kind === 'item' && !isDeleted && Boolean(onOpenItemDetails);
                  const interactive = canSelect || canOpenDetails;
                  const onActivate = () => {
                    if (canSelect) {
                      onSelectItem?.(ev.itemKey);
                      setOpen(false);
                    } else if (canOpenDetails) {
                      onOpenItemDetails?.(ev.itemKey);
                      setOpen(false);
                    }
                  };
                  const inner = (
                    <ActivityEntryRow
                      change={ev}
                      showItemTitle={showItemTitle}
                      isDeleted={isDeleted}
                      timeText={formatEventTime(ev.timestamp)}
                      timeTitle={formatFullTs(ev.timestamp)}
                      compact
                    />
                  );
                  return (
                    <li key={ev.id} className="noggin-collab-card-event">
                      {interactive ? (
                        <button
                          type="button"
                          className="noggin-collab-card-event-btn"
                          onClick={onActivate}
                        >
                          {inner}
                        </button>
                      ) : (
                        <div className="noggin-collab-card-event-static">{inner}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {overflowCount > 0 && (
              <div className="noggin-collab-card-more">+{overflowCount} earlier</div>
            )}
          </div>
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}
