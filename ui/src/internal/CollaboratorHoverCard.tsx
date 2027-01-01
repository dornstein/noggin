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

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import * as HoverCard from '@radix-ui/react-hover-card';
import { isPersonId, type Noggin } from '@noggin/engine';
import { AGENT_COLOR_COUNT, PRESENCE_LABEL, collaboratorIcon, lastActiveAt, readingIn, type PresenceLevel } from '../activity';
import { useCollaboratorLiveActivity, useCollaboratorSession, useConnectedSession } from '../collaboratorPresence';
import { collaboratorSpot, useWork } from '../work.js';
import { WorkDetails } from '../WorkIndicator';
import { ArchiveButton, useArchiveSession } from './ArchiveSession';
import { Icon } from '../Icon';
import { folderDisplayName, normalizeWorkspacePath } from '../nogginStackStore';
import { ActivityEntryRow } from './ActivityEntryRow';
import { CollaboratorAppearancePopover } from './CollaboratorAppearancePopover';
import { CollaboratorAttachments } from './CollaboratorAttachments';
import { CollaboratorAvatar } from './CollaboratorAvatar';
import { useChatRenaming, useRenamingGuard } from './RenameChat';
import { projectHistoryEvents } from './timelineView';
import { HOVER_CLOSE_DELAY_MS, HOVER_OPEN_DELAY_MS, useHoverDwell } from './useHoverDwell';

const MAX_SHOWN_EVENTS = 50;

/** Shared dwell delay (ms) before any CollaboratorHoverCard opens after the pointer settles. */
export const COLLABORATOR_HOVER_OPEN_DELAY_MS = HOVER_OPEN_DELAY_MS;
/** Shared grace delay (ms) before a CollaboratorHoverCard closes after pointer leave. */
export const COLLABORATOR_HOVER_CLOSE_DELAY_MS = HOVER_CLOSE_DELAY_MS;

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
  /**
   * When true, internal focus changes (e.g. a nested `DropdownMenu.Item`
   * shifting focus back to the menu container on pointerleave) do not close
   * the hover card. Pointer leave, Escape, and outside clicks still close it.
   */
  suppressBlurClose?: boolean;
  /** Optional ref callback for the rendered card content element (used for aim-cone geometry). */
  contentRef?: (el: HTMLDivElement | null) => void;
  /** Called when the pointer enters the hover card content surface. */
  onContentPointerEnter?: () => void;
  /** Called when the pointer leaves the hover card content surface. */
  onContentPointerLeave?: () => void;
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
  name: savedName,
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
  suppressBlurClose = false,
  contentRef,
  onContentPointerEnter,
  onContentPointerLeave,
  onSelectItem,
  onOpenItemDetails,
  children,
}: CollaboratorHoverCardProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [collabRev, setCollabRev] = useState(0);
  const pickerOpenRef = useRef(false);
  const open = controlledOpen ?? uncontrolledOpen;

  const handlePickerOpenChange = (next: boolean) => {
    pickerOpenRef.current = next;
    setPickerOpen(next);
  };

  useEffect(() => {
    if (!open && pickerOpenRef.current) {
      pickerOpenRef.current = false;
      setPickerOpen(false);
    }
  }, [open]);

  const { name, canRename, triggerProps } = useChatRenaming(noggin, by, savedName);
  const { renamingEl, isReturningFocus } = useRenamingGuard();
  const cardElRef = useRef<HTMLDivElement | null>(null);
  // It stays open while the name on it is changed, and closed while any other name is.
  const isRenamingHere = renamingEl !== null && cardElRef.current?.contains(renamingEl) === true;
  const isRenamingElsewhere = renamingEl !== null && !isRenamingHere;
  // Not just `open`: a menu can say a card is closed, or open another, while a name is changed.
  const isShown = !isRenamingElsewhere && (open || pickerOpen || isRenamingHere);
  const dwell = useHoverDwell({ open, delay: openDelay, onOpen: () => commitOpen(true) });

  const commitOpen = (next: boolean) => {
    dwell.cancel();
    if (next && isRenamingElsewhere) return;
    if (!next && (pickerOpenRef.current || isRenamingHere)) return;
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    controlledOnOpenChange?.(next);
  };

  const handleRootOpenChange = (next: boolean) => {
    if (next) {
      if (!open) dwell.schedule();
    } else {
      commitOpen(false);
    }
  };

  const setOpen = commitOpen;

  useEffect(() => {
    if (isRenamingElsewhere) commitOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRenamingElsewhere, open]);

  useEffect(() => {
    if (!isShown || !noggin) return;
    const sub = noggin.onDidChange((changes) => {
      if (changes.some((c) => c.kind === 'collaborators')) {
        setCollabRev((r) => r + 1);
      }
    });
    return () => sub.dispose();
  }, [isShown, noggin]);

  // The pointer may have left while the card had to stay open.
  const wasRenamingHere = useRef(false);
  useEffect(() => {
    const hasEnded = wasRenamingHere.current && !isRenamingHere;
    wasRenamingHere.current = isRenamingHere;
    if (!hasEnded) return;
    const id = window.setTimeout(() => {
      if (cardElRef.current && !cardElRef.current.matches(':hover')) commitOpen(false);
    }, closeDelay);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRenamingHere]);

  const persisted = useMemo(
    () => (Array.isArray(noggin?.collaborators)
      ? noggin.collaborators.find((c) => c.id === by)
      : undefined),
    // Re-read whenever the card opens or collaborator metadata changes so timestamps and appearance stay fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [noggin, by, isShown, collabRev],
  );
  const resolvedColor = persisted
    ? (persisted.color === null ? null : persisted.color % AGENT_COLOR_COUNT)
    : color;
  const resolvedIcon = persisted ? collaboratorIcon(by, persisted.icon, persisted.name) : icon;
  const canCustomizeAppearance = Boolean(
    persisted && noggin && !noggin.readOnly && !persisted.archived,
  );

  const allEvents = useMemo(() => {
    if (!isShown || !noggin) return [];
    return projectHistoryEvents(noggin, {
      by,
      ...(scope.kind === 'item' ? { itemKey: scope.itemKey } : {}),
    });
  }, [isShown, noggin, by, scope]);

  const live = useCollaboratorLiveActivity(by);
  const works = useWork([collaboratorSpot(by)]);
  const { archiveActionFor } = useArchiveSession();
  const archiveAction = persisted && !persisted.archived && noggin && !noggin.readOnly ? archiveActionFor(noggin, by) : null;
  const connectedSession = useConnectedSession();
  const isConnected = Boolean(connectedSession?.collaboratorId?.trim() && connectedSession.collaboratorId.trim() === by);
  const liveSession = useCollaboratorSession(by);
  const shownEvents = allEvents.slice(0, MAX_SHOWN_EVENTS);
  const overflowCount = allEvents.length - shownEvents.length;
  const lastActive = lastActiveAt(noggin, by, live);
  const parkedOnAncestor = scope.kind === 'item' && Boolean(scope.parkedOnAncestor);
  const showItemTitle = scope.kind === 'all' || parkedOnAncestor;

  // One source for all three, never a mix.
  const place = liveSession?.workspacePath
    ? { workspace: liveSession.workspacePath, worktree: liveSession.isWorktree, branch: liveSession.branch }
    : { workspace: live?.workspace, worktree: live?.worktree, branch: live?.workspace ? live.branch : liveSession?.branch };
  const workspacePath = normalizeWorkspacePath(place.workspace);
  const projectPath = normalizeWorkspacePath(liveSession?.projectPath);
  const isWorktree = Boolean(
    place.worktree
    || (workspacePath && projectPath
      && workspacePath.replace(/\\/g, '/').toLowerCase() !== projectPath.replace(/\\/g, '/').toLowerCase()),
  );
  const baseFolderName = liveSession?.projectName?.trim()
    || (workspacePath ? folderDisplayName(workspacePath) : '');
  const folderLabel = baseFolderName
    ? (isWorktree ? `${baseFolderName} (worktree)` : baseFolderName)
    : '';
  const branch = place.branch?.trim() || '';

  const activeRead = useMemo(() => {
    if (!isShown || !noggin || isPersonId(by)) return null;
    const read = readingIn(noggin, live);
    if (!read || (scope.kind === 'item' && read.item.key !== scope.itemKey)) return null;
    return { itemKey: read.item.key, itemTitle: read.item.title, at: read.at };
  }, [isShown, noggin, by, live, scope]);

  return (
    <HoverCard.Root open={isShown} onOpenChange={handleRootOpenChange} openDelay={0} closeDelay={closeDelay}>
      <HoverCard.Trigger
        asChild
        {...dwell.triggerProps}
        onFocus={(e) => { if (isReturningFocus()) e.preventDefault(); }}
        onBlur={suppressBlurClose ? (e) => { e.preventDefault(); } : undefined}
      >
        {children}
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          ref={(el) => {
            cardElRef.current = el;
            contentRef?.(el);
          }}
          className="noggin-collab-card"
          side={side}
          align={align ?? (scope.kind === 'all' ? 'center' : 'start')}
          sideOffset={6}
          collisionPadding={10}
          onPointerEnter={onContentPointerEnter}
          onPointerLeave={onContentPointerLeave}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <div className="noggin-collab-card-inner">
          <header className="noggin-collab-card-header">
            {canCustomizeAppearance && noggin ? (
              <CollaboratorAppearancePopover
                noggin={noggin}
                by={by}
                name={name}
                color={resolvedColor}
                customIcon={persisted?.icon}
                resolvedIcon={resolvedIcon}
                presence={presence}
                open={pickerOpen}
                onOpenChange={handlePickerOpenChange}
              />
            ) : (
              <CollaboratorAvatar
                className="noggin-avatar--lg"
                by={by}
                icon={resolvedIcon}
                color={resolvedColor}
                presence={presence}
              />
            )}
            <div className="noggin-collab-card-identity">
              <div className="noggin-collab-card-title-row">
                <div className="noggin-collab-card-name" data-chat-name={canRename || undefined} {...triggerProps}>{name}</div>
                {isConnected && (
                  <span className="noggin-collab-card-connected" title="This chat">
                    <Icon name="plug" />
                    <span>Connected</span>
                  </span>
                )}
              </div>
              {by !== name && <div className="noggin-collab-card-id">{by}</div>}
              <div className="noggin-collab-card-meta">
                {persisted?.archived ? (
                  <span className="noggin-collab-card-presence" data-presence="inactive">
                    Archived
                  </span>
                ) : (
                  <span className="noggin-collab-card-presence" data-presence={presence}>
                    {PRESENCE_LABEL[presence]}
                  </span>
                )}
                {lastActive && (
                  <span title={formatFullTs(lastActive)}>
                    · Last active {formatRelativeTs(lastActive)}
                  </span>
                )}
              </div>
              {(folderLabel || branch) && (
                <div className="noggin-collab-card-env">
                  {folderLabel && (
                    <span
                      className="noggin-collab-card-env-item"
                      title={workspacePath ? `${isWorktree ? 'Worktree' : 'Folder'}: ${workspacePath}` : folderLabel}
                    >
                      <Icon name="folder" />
                      <span>{folderLabel}</span>
                    </span>
                  )}
                  {folderLabel && branch && <span aria-hidden="true">·</span>}
                  {branch && (
                    <span className="noggin-collab-card-env-item" title={`Branch: ${branch}`}>
                      <Icon name="git-branch" />
                      <span>{branch}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
            {archiveAction && (
              <ArchiveButton
                action={archiveAction}
                by={by}
                name={name}
                className="noggin-collab-card-archive"
                onArchive={() => setOpen(false)}
              />
            )}
          </header>
          {works.length > 0 && <div className="noggin-collab-card-work"><WorkDetails works={works} /></div>}
          <CollaboratorAttachments attachments={live?.attachments} />

          <div className="noggin-collab-card-body">
            {shownEvents.length === 0 && !activeRead ? (
              <div className="noggin-collab-card-empty">No activity</div>
            ) : (
              <ul className="noggin-collab-card-list" aria-label="Activity">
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
          </div>
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}
