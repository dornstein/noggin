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
import { AGENT_COLOR_COUNT, PRESENCE_LABEL, collaboratorIcon, effectiveLastSeenAt, type PresenceLevel } from '../activity';
import { useCollaboratorLiveActivity, useCollaboratorSession, useConnectedSession } from '../collaboratorPresence';
import { cn } from '../cn';
import { Icon } from '../Icon';
import { folderDisplayName, normalizeWorkspacePath } from '../nogginStackStore';
import type { NogginWorkflowActions, NogginWorkflowRun } from '../types';
import { formatWorkflowDuration, WORKFLOW_STATUS_LABEL } from '../WorkflowOutputDialog';
import { ActivityEntryRow } from './ActivityEntryRow';
import { CollaboratorAppearancePopover } from './CollaboratorAppearancePopover';
import { CollaboratorAvatar } from './CollaboratorAvatar';
import { projectHistoryEvents } from './timelineView';

const MAX_SHOWN_EVENTS = 50;

/** Shared dwell delay (ms) before any CollaboratorHoverCard opens after the pointer settles. */
export const COLLABORATOR_HOVER_OPEN_DELAY_MS = 500;
/** Shared grace delay (ms) before a CollaboratorHoverCard closes after pointer leave. */
export const COLLABORATOR_HOVER_CLOSE_DELAY_MS = 280;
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
  /** Called after the user archives this collaborator from the popover header. */
  onArchiveCollaborator?: (id: string) => void;
  /** Optional live/persisted workflow run when `by` is a `workflow:` collaborator. */
  workflowRun?: NogginWorkflowRun;
  /** Optional host callbacks for workflow controls inside the hover card. */
  workflowActions?: NogginWorkflowActions;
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
  suppressBlurClose = false,
  contentRef,
  onContentPointerEnter,
  onContentPointerLeave,
  onSelectItem,
  onOpenItemDetails,
  onArchiveCollaborator,
  workflowRun,
  workflowActions,
  children,
}: CollaboratorHoverCardProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [copiedWorkflowOutput, setCopiedWorkflowOutput] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [collabRev, setCollabRev] = useState(0);
  const pickerOpenRef = useRef(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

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

  useEffect(() => {
    if (!open || !noggin) return;
    const sub = noggin.onDidChange((changes) => {
      if (changes.some((c) => c.kind === 'collaborators')) {
        setCollabRev((r) => r + 1);
      }
    });
    return () => sub.dispose();
  }, [open, noggin]);

  const clearOpenTimer = () => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  };

  useEffect(() => clearOpenTimer, []);

  const commitOpen = (next: boolean) => {
    clearOpenTimer();
    if (!next && pickerOpenRef.current) return;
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
    // Re-read whenever the card opens or collaborator metadata changes so timestamps and appearance stay fresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [noggin, by, open, collabRev],
  );
  const resolvedColor = persisted
    ? (persisted.color === null ? null : persisted.color % AGENT_COLOR_COUNT)
    : color;
  const resolvedIcon = persisted ? collaboratorIcon(by, persisted.icon) : icon;
  const canCustomizeAppearance = Boolean(
    persisted && noggin && !noggin.readOnly && !(persisted.archived || workflowRun?.archived),
  );

  const allEvents = useMemo(() => {
    if (!open || !noggin) return [];
    return projectHistoryEvents(noggin, {
      by,
      ...(scope.kind === 'item' ? { itemKey: scope.itemKey } : {}),
    });
  }, [open, noggin, by, scope]);

  const live = useCollaboratorLiveActivity(by);
  const connectedSession = useConnectedSession();
  const isConnected = Boolean(connectedSession?.collaboratorId?.trim() && connectedSession.collaboratorId.trim() === by);
  const liveSession = useCollaboratorSession(by);
  const shownEvents = allEvents.slice(0, MAX_SHOWN_EVENTS);
  const overflowCount = allEvents.length - shownEvents.length;
  const lastSeenAt = effectiveLastSeenAt(persisted?.lastSeenAt ?? shownEvents[0]?.timestamp, live);
  const firstSeenAt = persisted?.firstSeenAt;
  const parkedOnAncestor = scope.kind === 'item' && Boolean(scope.parkedOnAncestor);
  const showItemTitle = scope.kind === 'all' || parkedOnAncestor;

  const rawWorkspace = liveSession?.workspacePath ?? persisted?.workspace;
  const workspacePath = normalizeWorkspacePath(rawWorkspace);
  const projectPath = normalizeWorkspacePath(liveSession?.projectPath);
  const isWorktree = Boolean(
    (liveSession
      ? (liveSession.isWorktree
        || (workspacePath && projectPath
          && workspacePath.replace(/\\/g, '/').toLowerCase() !== projectPath.replace(/\\/g, '/').toLowerCase()))
      : undefined)
    ?? persisted?.worktree,
  );
  const baseFolderName = liveSession?.projectName?.trim()
    || (workspacePath ? folderDisplayName(workspacePath) : '');
  const folderLabel = baseFolderName
    ? (isWorktree ? `${baseFolderName} (worktree)` : baseFolderName)
    : '';
  const branch = (liveSession?.branch ?? persisted?.branch)?.trim() || '';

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
    <HoverCard.Root open={open || pickerOpen} onOpenChange={handleRootOpenChange} openDelay={0} closeDelay={closeDelay}>
      <HoverCard.Trigger
        asChild
        onPointerEnter={handleTriggerPointerEnter}
        onPointerMove={handleTriggerPointerMove}
        onPointerLeave={handleTriggerPointerLeave}
        onBlur={suppressBlurClose ? (e) => { e.preventDefault(); } : undefined}
      >
        {children}
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          ref={contentRef}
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
                <div className="noggin-collab-card-name">{name}</div>
                {isConnected && (
                  <span className="noggin-collab-card-connected" title="Connected to this chat session">
                    <Icon name="plug" />
                    <span>Connected</span>
                  </span>
                )}
              </div>
              {by !== name && <div className="noggin-collab-card-id">{by}</div>}
              <div className="noggin-collab-card-meta">
                {persisted?.archived || workflowRun?.archived ? (
                  <span className="noggin-collab-card-presence" data-presence="inactive">
                    Archived
                  </span>
                ) : (
                  <span className="noggin-collab-card-presence" data-presence={presence}>
                    {PRESENCE_LABEL[presence]}
                  </span>
                )}
                {lastSeenAt && (
                  <span title={formatFullTs(lastSeenAt)}>
                    · Last active {formatRelativeTs(lastSeenAt)}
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
              {firstSeenAt && (
                <div className="noggin-collab-card-meta" title={formatFullTs(firstSeenAt)}>
                  First seen {formatFullTs(firstSeenAt)}
                </div>
              )}
            </div>
            {!(persisted?.archived || workflowRun?.archived) && (
              (workflowRun && workflowActions?.onArchive) ? (
                <button
                  type="button"
                  className="noggin-collab-card-archive"
                  aria-label={`Archive ${name}`}
                  title={`Archive ${name} workflow`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpen(false);
                    void workflowActions.onArchive?.(workflowRun);
                    onArchiveCollaborator?.(by);
                  }}
                >
                  <Icon name="archive" />
                </button>
              ) : persisted && noggin && !noggin.readOnly && (
                <button
                  type="button"
                  className="noggin-collab-card-archive"
                  aria-label={`Archive ${name}`}
                  title={`Archive ${name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpen(false);
                    onArchiveCollaborator?.(by);
                    void noggin.archiveCollaborator({ id: by }).catch(() => {});
                  }}
                >
                  <Icon name="archive" />
                </button>
              )
            )}
          </header>

          {workflowRun && (() => {
            const isActive = workflowRun.status === 'running' || workflowRun.status === 'pending';
            const isPaused = workflowRun.status === 'paused';
            const isSettled = !isActive && !isPaused;
            const hasOutput = Boolean(workflowRun.output && workflowRun.output.trim());
            const duration = formatWorkflowDuration(workflowRun.durationMs);
            const statusClass = workflowRun.status === 'completed'
              ? 'is-done'
              : workflowRun.status === 'error' || workflowRun.status === 'halted'
                ? 'is-error'
                : isPaused
                  ? 'is-paused'
                  : isActive
                    ? 'is-running'
                    : 'is-muted';

            return (
              <section className="noggin-collab-card-workflow" aria-label="Workflow status">
                <div className="noggin-collab-card-workflow-status">
                  <span className={cn('noggin-workflow-status-pill', statusClass)}>
                    {isActive && <Icon name="loading" className="codicon-modifier-spin" />}
                    <span>{WORKFLOW_STATUS_LABEL[workflowRun.status]}</span>
                  </span>
                  {workflowRun.unread && workflowRun.status === 'completed' && (
                    <span className="noggin-workflow-unread-tag">Unread</span>
                  )}
                  {duration && <span className="noggin-collab-card-workflow-meta">{duration}</span>}
                  {workflowRun.latestActivity && (isActive || isPaused) && (
                    <span className="noggin-collab-card-workflow-activity" title={workflowRun.latestActivity}>
                      {workflowRun.latestActivity}
                    </span>
                  )}
                </div>

                {workflowRun.itemLabel && (
                  <div className="noggin-collab-card-workflow-target" title={workflowRun.itemLabel}>
                    <Icon name="list-tree" />
                    <span>{workflowRun.itemLabel}</span>
                  </div>
                )}

                {workflowRun.error && (
                  <div className="noggin-collab-card-workflow-error" title={workflowRun.error}>
                    <Icon name="error" />
                    <span>{workflowRun.error}</span>
                  </div>
                )}

                <div className="noggin-collab-card-workflow-actions">
                  {isActive && workflowRun.canControl && workflowActions?.onPause && (
                    <button
                      type="button"
                      className="noggin-collab-wf-btn"
                      onClick={() => { void workflowActions.onPause?.(workflowRun); }}
                    >
                      <Icon name="debug-pause" /> Pause
                    </button>
                  )}
                  {isPaused && workflowRun.canControl && workflowActions?.onResume && (
                    <button
                      type="button"
                      className="noggin-collab-wf-btn primary"
                      onClick={() => { void workflowActions.onResume?.(workflowRun); }}
                    >
                      <Icon name="play" /> Resume
                    </button>
                  )}
                  {(isActive || isPaused) && workflowRun.canControl && workflowActions?.onCancel && (
                    <button
                      type="button"
                      className="noggin-collab-wf-btn"
                      onClick={() => { void workflowActions.onCancel?.(workflowRun); }}
                    >
                      <Icon name="debug-stop" /> Cancel
                    </button>
                  )}
                  {(hasOutput || workflowRun.error) && workflowActions?.onViewOutput && (
                    <button
                      type="button"
                      className="noggin-collab-wf-btn primary"
                      onClick={() => {
                        setOpen(false);
                        workflowActions.onViewOutput?.(workflowRun);
                      }}
                    >
                      <Icon name="markdown" /> View output
                    </button>
                  )}
                  {hasOutput && (
                    <button
                      type="button"
                      className="noggin-collab-wf-btn"
                      onClick={() => {
                        if (!navigator.clipboard?.writeText) return;
                        void navigator.clipboard.writeText(workflowRun.output!).then(() => {
                          setCopiedWorkflowOutput(true);
                          setTimeout(() => setCopiedWorkflowOutput(false), 1500);
                        }).catch(() => {});
                      }}
                    >
                      <Icon name={copiedWorkflowOutput ? 'check' : 'copy'} /> {copiedWorkflowOutput ? 'Copied' : 'Copy'}
                    </button>
                  )}
                  {hasOutput && workflowActions?.onSendToChat && (
                    <button
                      type="button"
                      className="noggin-collab-wf-btn"
                      onClick={() => {
                        setOpen(false);
                        void workflowActions.onSendToChat?.(workflowRun);
                      }}
                    >
                      <Icon name="comment-discussion" /> Send to chat
                    </button>
                  )}
                  {isSettled && workflowActions?.onRerun && (
                    <button
                      type="button"
                      className="noggin-collab-wf-btn"
                      onClick={() => {
                        setOpen(false);
                        void workflowActions.onRerun?.(workflowRun);
                      }}
                    >
                      <Icon name="refresh" /> Re-run
                    </button>
                  )}
                </div>
              </section>
            );
          })()}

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
          </div>
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}
