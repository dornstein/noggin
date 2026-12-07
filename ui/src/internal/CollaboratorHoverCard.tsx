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

import { useMemo, useState, type ReactElement } from 'react';
import * as HoverCard from '@radix-ui/react-hover-card';
import type { Noggin } from '@noggin/engine';
import { cn } from '../cn';
import { PRESENCE_LABEL, type PresenceLevel } from '../activity';
import { CollaboratorAvatar } from './CollaboratorAvatar';
import { TimelineChangeMark } from './TimelineChangeMark';
import { projectHistoryEvents } from './timelineView';

const MAX_SHOWN_EVENTS = 50;

export type CollaboratorHoverScope =
  | { kind: 'all' }
  | { kind: 'item'; itemKey: string };

export interface CollaboratorHoverCardProps {
  noggin: Noggin | null;
  by: string;
  name: string;
  icon: string;
  color: number | null;
  presence: PresenceLevel;
  scope: CollaboratorHoverScope;
  openDelay?: number;
  closeDelay?: number;
  onSelectItem?: (itemKey: string) => void;
  onOpenItemDetails?: (itemKey: string) => void;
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
  openDelay = 300,
  closeDelay = 150,
  onSelectItem,
  onOpenItemDetails,
  children,
}: CollaboratorHoverCardProps) {
  const [open, setOpen] = useState(false);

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

  return (
    <HoverCard.Root open={open} onOpenChange={setOpen} openDelay={openDelay} closeDelay={closeDelay}>
      <HoverCard.Trigger asChild>{children}</HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          className="noggin-collab-card"
          side="bottom"
          align={scope.kind === 'all' ? 'center' : 'start'}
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
          </header>

          <div className="noggin-collab-card-body">
            {shownEvents.length === 0 ? (
              <div className="noggin-collab-card-empty">No activity</div>
            ) : (
              <ul className="noggin-collab-card-list" aria-label="Collaborator activity">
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
                    <>
                      {scope.kind === 'all' && (
                        <div className={cn('noggin-collab-card-item-title', isDeleted && 'deleted')}>
                          {ev.itemTitle || '(untitled)'}
                        </div>
                      )}
                      <div className="noggin-collab-card-event-line">
                        <TimelineChangeMark kind={ev.kind} />
                        <span className="noggin-collab-card-event-text" title={ev.text}>
                          {ev.text}
                        </span>
                        <time
                          className="noggin-collab-card-event-time"
                          dateTime={ev.timestamp}
                          title={formatFullTs(ev.timestamp)}
                        >
                          {formatEventTime(ev.timestamp)}
                        </time>
                      </div>
                    </>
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
