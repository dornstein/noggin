// One chat's card on an item (`placement="item"`, with a connected tree elbow)
// or on the noggin (`placement="noggin"`). It shows two independent facts:
//   - Spinner: the chat is working. On its own, that's a quiet line with no box.
//   - Box: the chat needs the user. It says which chat, then one line of what it
//     wants with a 1-click primary action, and expands to the Markdown body, all
//     choices, and a reply input. If the chat starts working again before the
//     user answers, only the spinner is added.
// The chat is shown with the same chip as everywhere else, and only the chip has
// its color. Directly under that chip (`hideActor`), it isn't repeated.

import { useEffect, useReducer, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import type { Noggin } from '@noggin/engine';
import type {
  NogginNotificationActionKind,
  NogginNotificationChoice,
} from '@noggin/settings';

import {
  AGENT_COLOR_COUNT,
  collaboratorDisplayName,
  collaboratorIcon,
  collaboratorOf,
  effectiveNextPresenceChangeMs,
  effectivePresenceOf,
} from '../activity';
import { cn } from '../cn';
import { useCollaboratorLiveActivity } from '../collaboratorPresence';
import { Icon } from '../Icon';
import { renderMarkdown } from '../markdown';
import { useNogginNotifications, type NogginStatusCard } from '../NogginNotificationsProvider';
import { useArchiveSession } from './ArchiveSession';
import { needsCloseDialog } from './CloseItemDialog';
import { CollaboratorChip } from './CollaboratorChip';
import { CollaboratorHoverCard } from './CollaboratorHoverCard';

function hashColorSlot(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % AGENT_COLOR_COUNT;
}

function formatAge(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diffMin = Math.floor((Date.now() - ms) / 60_000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

function formatElapsed(iso: string, nowMs: number): string {
  const startMs = Date.parse(iso);
  if (!Number.isFinite(startMs)) return '';
  const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (min < 60) return sec > 0 ? `${min}m ${sec}s` : `${min}m`;
  const hr = Math.floor(min / 60);
  const remMin = min % 60;
  return remMin > 0 ? `${hr}h ${remMin}m` : `${hr}h`;
}

function iconForAction(action: NogginNotificationActionKind): string {
  switch (action) {
    case 'close_item': return 'check';
    case 'archive_session': return 'archive';
    case 'close_and_archive': return 'check-all';
    case 'reply':
    default:
      return 'comment-discussion';
  }
}

/** The chat's usual chip and hover card. */
function ActorChip({ noggin, by, name }: { noggin: Noggin | null; by: string; name: string }) {
  const identity = collaboratorOf(noggin, by);
  const lastSeenAt = noggin?.collaborators?.find((c) => c.id === by)?.lastSeenAt;
  const live = useCollaboratorLiveActivity(by);
  const presence = effectivePresenceOf(lastSeenAt, live);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const wait = effectiveNextPresenceChangeMs(lastSeenAt, live);
    if (wait === null) return;
    const id = window.setTimeout(refresh, wait);
    return () => window.clearTimeout(id);
  }, [lastSeenAt, live, presence]);
  const look = {
    by,
    name,
    icon: identity?.icon ?? collaboratorIcon(by),
    color: identity ? identity.color : hashColorSlot(by),
    presence,
  };
  return (
    <CollaboratorHoverCard noggin={noggin} {...look} scope={{ kind: 'all' }} align="start">
      <CollaboratorChip {...look} size="compact" className="noggin-notif-actor" />
    </CollaboratorHoverCard>
  );
}

export interface NotificationCardProps {
  notification: NogginStatusCard;
  noggin?: Noggin | null;
  placement: 'item' | 'noggin';
  /** Omit the collaborator's chip when nested directly under that collaborator's own chip. */
  hideActor?: boolean;
  /** Optional item label shown when surfacing a notification out-of-band. */
  itemBadge?: string;
  /** Optional tooltip for `itemBadge` (defaults to "Jump to <itemBadge>" when clickable). */
  itemBadgeTitle?: string;
  onJumpToItem?: (itemKey: string) => void;
  className?: string;
}

export function NotificationCard({
  notification: latest,
  noggin,
  placement,
  hideActor = false,
  itemBadge,
  itemBadgeTitle,
  onJumpToItem,
  className,
}: NotificationCardProps) {
  const {
    onAction,
    canReply,
    canArchiveSession,
    expandedIds,
    toggleExpanded,
    setExpanded,
    openCloseDialog,
  } = useNogginNotifications();
  // While the user types a reply, keep showing the question they're answering.
  const [held, setHeld] = useState<NogginStatusCard | null>(null);
  const notification: NogginStatusCard = held ? { ...held, running: latest.kind === 'running' ? latest : latest.running } : latest;
  const newQuestion = held !== null && latest.kind !== 'running'
    && (latest.id !== held.id || latest.summary !== held.summary || latest.body !== held.body);
  const { confirmWholeSession } = useArchiveSession();
  const [replyDraft, setReplyDraft] = useState('');
  const changeReply = (text: string) => {
    setReplyDraft(text);
    setHeld(text ? (held ?? latest) : null);
  };
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isBlocked = notification.kind === 'running' && notification.run?.phase === 'blocked';
  const isRunning = notification.kind === 'running' && !isBlocked;
  const expanded = notification.kind !== 'running' && expandedIds.has(notification.id);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isRunning) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isRunning, notification.createdAt]);
  const displayName = collaboratorOf(noggin, notification.collaboratorId)?.name
    || notification.collaboratorName
    || collaboratorDisplayName(notification.collaboratorId);

  const choices = notification.choices ?? [];
  const primaryChoice = choices.find((c) => c.primary) ?? (choices.length === 1 ? choices[0] : undefined);
  const isReadOnly = noggin?.readOnly === true;
  // Until the chat is known, so is whether this would archive a whole session.
  const canArchiveThis = canArchiveSession && notification.isNestedSession !== undefined;

  const isChoiceDisabled = (choice: NogginNotificationChoice): boolean => {
    if (!onAction || busyKey !== null) return true;
    if (choice.action === 'reply') return !canReply;
    if (choice.action === 'close_item') return isReadOnly || !notification.itemKey;
    if (choice.action === 'archive_session') return !canArchiveThis;
    if (choice.action === 'close_and_archive') return isReadOnly || !notification.itemKey || !canArchiveThis;
    return false;
  };

  const choiceDisabledReason = (choice: NogginNotificationChoice): string | undefined => {
    if (!isChoiceDisabled(choice) || busyKey !== null) return undefined;
    if (choice.action === 'archive_session' || choice.action === 'close_and_archive') {
      if (choice.action === 'close_and_archive' && isReadOnly) return 'This noggin is read-only';
      if (choice.action === 'close_and_archive' && !notification.itemKey) return 'Not linked to a noggin item';
      if (!canArchiveSession) return 'Archiving sessions is not supported in this host';
      if (notification.isNestedSession === undefined) return 'Waiting for session identity…';
    }
    if (choice.action === 'close_item') {
      if (isReadOnly) return 'This noggin is read-only';
      if (!notification.itemKey) return 'Not linked to a noggin item';
    }
    return undefined;
  };

  const runAction = async (
    key: string,
    action: NogginNotificationActionKind | 'dismiss',
    replyText?: string,
  ) => {
    if (!onAction || busyKey !== null) return;
    setError(null);
    setBusyKey(key);
    try {
      await onAction({ notification, action, ...(replyText ? { replyText } : {}) });
      if (action === 'reply') changeReply('');
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (
        (code === 'open-descendants' || code === 'open-prerequisites')
        && (action === 'close_item' || action === 'close_and_archive')
        && noggin
        && !isReadOnly
        && notification.itemKey
      ) {
        openCloseDialog({
          noggin,
          notification,
          afterClose: action === 'close_and_archive' ? 'archive_session' : 'dismiss',
        });
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
      setExpanded(notification.id, true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleChoiceClick = async (choice: NogginNotificationChoice, e: MouseEvent) => {
    e.stopPropagation();
    if (isChoiceDisabled(choice)) return;
    const archives = choice.action === 'archive_session' || choice.action === 'close_and_archive';
    if (archives && notification.isNestedSession === false && !await confirmWholeSession()) return;
    if (
      (choice.action === 'close_item' || choice.action === 'close_and_archive')
      && noggin
      && !isReadOnly
      && notification.itemKey
      && needsCloseDialog(noggin, notification.itemKey)
    ) {
      openCloseDialog({
        noggin,
        notification,
        afterClose: choice.action === 'close_and_archive' ? 'archive_session' : 'dismiss',
      });
      return;
    }
    const text = choice.action === 'reply' ? (choice.reply ?? choice.label) : undefined;
    void runAction(`choice:${choice.id}`, choice.action, text);
  };

  const handleReplySubmit = () => {
    const trimmed = replyDraft.trim();
    if (!trimmed || !canReply || !onAction || busyKey !== null) return;
    void runAction('freeform-reply', 'reply', trimmed);
  };

  const handleReplyKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleReplySubmit();
    }
  };

  const stopBubble = (e: MouseEvent | KeyboardEvent) => {
    e.stopPropagation();
  };

  const skill = notification.skillName?.trim();
  const status = isBlocked
    ? 'waiting in chat'
    : notification.summary || (notification.run?.phase === 'starting' ? 'starting' : 'running');
  const elapsed = isRunning ? formatElapsed(notification.createdAt, nowMs) : '';

  const itemBadgeEl = itemBadge && notification.itemKey ? (
    onJumpToItem ? (
      <button
        type="button"
        className="noggin-notif-scope-pill"
        title={itemBadgeTitle ?? `Jump to ${itemBadge}`}
        onClick={(e) => {
          e.stopPropagation();
          onJumpToItem(notification.itemKey!);
        }}
      >
        {itemBadge}
      </button>
    ) : (
      <span
        className="noggin-notif-scope-pill is-stranded"
        title={itemBadgeTitle ?? itemBadge}
      >
        {itemBadge}
      </span>
    )
  ) : null;

  const hideButton = onAction && (
    <button
      type="button"
      className="noggin-notif-dismiss noggin-notif-running-dismiss"
      aria-label={`Hide running indicator for ${displayName}`}
      title="Hide indicator (session keeps running)"
      disabled={busyKey !== null}
      onClick={(e) => {
        e.stopPropagation();
        void runAction('dismiss', 'dismiss');
      }}
    >
      <Icon name="close" />
    </button>
  );

  const ageEl = (
    <span className="noggin-notif-time" title={new Date(notification.updatedAt).toLocaleString()}>
      {formatAge(notification.updatedAt)}
    </span>
  );
  const actorEl = hideActor ? null : (
    <ActorChip noggin={noggin ?? null} by={notification.collaboratorId} name={displayName} />
  );
  const spinnerEl = (isRunning || notification.running) && (
    <Icon name="loading" className="codicon-modifier-spin noggin-notif-running-spinner" aria-hidden="true" />
  );

  /** A waiting card's bar: the chat on its own line, unless it's already shown above the card. */
  const barLines = (message: ReactNode, action: ReactNode, controls: ReactNode) => (actorEl ? (
    <>
      <div className="noggin-notif-line">
        {spinnerEl}
        {actorEl}
        {expanded && ageEl}
        <span className="noggin-notif-bar-right">{controls}</span>
      </div>
      {(message || itemBadgeEl) && (
        <div className="noggin-notif-line">
          {itemBadgeEl}
          {message}
          {action && <span className="noggin-notif-bar-right">{action}</span>}
        </div>
      )}
    </>
  ) : (
    <div className="noggin-notif-line">
      {spinnerEl}
      {itemBadgeEl}
      {message}
      {expanded && ageEl}
      <span className="noggin-notif-bar-right">{action}{controls}</span>
    </div>
  ));

  const card = isBlocked ? (
    <div
      className={cn('noggin-notif-card', `noggin-notif-card--${placement}`, className)}
      data-notification-id={notification.id}
      data-notification-kind="blocked"
      onClick={stopBubble}
      onDoubleClick={stopBubble}
      onMouseDown={stopBubble}
      onKeyDown={stopBubble}
    >
      <div className="noggin-notif-bar is-static" role="status" aria-label={`${displayName} ${status}`}>
        {barLines(<span className="noggin-notif-summary">{status}</span>, null, hideButton)}
      </div>
    </div>
  ) : isRunning ? (
    <div
      className={cn(
        'noggin-notif-card',
        `noggin-notif-card--${placement}`,
        'is-running',
        className,
      )}
      data-notification-id={notification.id}
      data-notification-kind="running"
      data-expanded="false"
      onClick={stopBubble}
      onDoubleClick={stopBubble}
      onMouseDown={stopBubble}
      onKeyDown={stopBubble}
    >
      <div
        className="noggin-notif-bar is-running"
        role="status"
        aria-label={`${displayName} ${status}${elapsed ? `, ${elapsed}` : ''}${itemBadge ? ` on ${itemBadge}` : ''}`}
      >
        {spinnerEl}
        {actorEl}
        {!hideActor && skill && (
          <span className="noggin-notif-running-skill">{skill}</span>
        )}
        <span className="noggin-notif-running-verb">{status}</span>
        {itemBadgeEl}
        {elapsed && (
          <>
            <span className="noggin-notif-running-sep" aria-hidden="true">·</span>
            <span className="noggin-notif-running-elapsed">{elapsed}</span>
          </>
        )}
        {hideButton}
      </div>
    </div>
  ) : (
    <div
      className={cn(
        'noggin-notif-card',
        `noggin-notif-card--${placement}`,
        expanded && 'is-expanded',
        className,
      )}
      data-notification-id={notification.id}
      data-notification-kind="notification"
      data-expanded={expanded ? 'true' : 'false'}
      onClick={stopBubble}
      onDoubleClick={stopBubble}
      onMouseDown={stopBubble}
      onKeyDown={stopBubble}
    >
      <div
        className="noggin-notif-bar"
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        aria-label={`${displayName}: ${notification.summary}`}
        aria-busy={notification.running ? true : undefined}
        onClick={(e) => {
          e.stopPropagation();
          toggleExpanded(notification.id);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          // Keys pressed on the buttons inside it are theirs.
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            toggleExpanded(notification.id);
          }
        }}
      >
        {barLines(
          !expanded && (
            <span className="noggin-notif-summary" title={notification.summary}>
              {notification.summary}
            </span>
          ),
          !expanded && primaryChoice ? (
            <button
              type="button"
              className={cn(
                'noggin-notif-btn',
                primaryChoice.primary ? 'is-primary' : 'is-secondary',
              )}
              title={choiceDisabledReason(primaryChoice)}
              disabled={isChoiceDisabled(primaryChoice)}
              onClick={(e) => { void handleChoiceClick(primaryChoice, e); }}
            >
              <Icon name={busyKey === `choice:${primaryChoice.id}` ? 'loading' : iconForAction(primaryChoice.action)} className={busyKey === `choice:${primaryChoice.id}` ? 'codicon-modifier-spin' : undefined} />
              <span>{primaryChoice.label}</span>
            </button>
          ) : !expanded && choices.length > 1 && (
            <span className="noggin-notif-choice-hint">{choices.length} choices</span>
          ),
          <>
            <span className="noggin-notif-chevron" aria-hidden="true">
              <Icon name={expanded ? 'chevron-up' : 'chevron-down'} />
            </span>
            {onAction && (
              <button
                type="button"
                className="noggin-notif-dismiss"
                aria-label={`Dismiss notification from ${displayName}`}
                title="Dismiss"
                disabled={busyKey !== null}
                onClick={(e) => {
                  e.stopPropagation();
                  void runAction('dismiss', 'dismiss');
                }}
              >
                <Icon name="close" />
              </button>
            )}
          </>,
        )}
      </div>

      {expanded && (
        <div className="noggin-notif-detail">
          <div className="noggin-notif-headline">{notification.summary}</div>
          {notification.body && (
            <div
              className="noggin-notif-body noggin-md"
              dangerouslySetInnerHTML={{ __html: renderMarkdown(notification.body) }}
            />
          )}
          {error && (
            <div className="noggin-notif-error" role="alert">
              <Icon name="error" />
              <span>{error}</span>
            </div>
          )}
          {newQuestion && (
            <button type="button" className="noggin-notif-newer" onClick={(e) => { e.stopPropagation(); setHeld(null); }}>
              New question
            </button>
          )}
          {(choices.length > 0 || (notification.allowReply && canReply)) && (
            <div className="noggin-notif-actions">
              {choices.map((choice) => {
                const isDirect = choice.action !== 'reply';
                const isBusy = busyKey === `choice:${choice.id}`;
                return (
                  <button
                    key={choice.id}
                    type="button"
                    className={cn(
                      'noggin-notif-btn',
                      choice.primary ? 'is-primary' : isDirect ? 'is-direct' : 'is-secondary',
                    )}
                    title={choiceDisabledReason(choice)}
                    disabled={isChoiceDisabled(choice)}
                    onClick={(e) => { void handleChoiceClick(choice, e); }}
                  >
                    <Icon name={isBusy ? 'loading' : iconForAction(choice.action)} className={isBusy ? 'codicon-modifier-spin' : undefined} />
                    <span>{choice.label}</span>
                  </button>
                );
              })}
              {notification.allowReply && canReply && (
                <div className="noggin-notif-reply-wrap">
                  <input
                    type="text"
                    className="noggin-notif-reply-input"
                    aria-label={`Reply to ${displayName}`}
                    placeholder="Reply to session…"
                    value={replyDraft}
                    disabled={busyKey !== null}
                    onChange={(e) => changeReply(e.target.value)}
                    onKeyDown={handleReplyKeyDown}
                  />
                  <button
                    type="button"
                    className="noggin-notif-reply-send"
                    aria-label={`Send reply to ${displayName}`}
                    title="Send reply"
                    disabled={!replyDraft.trim() || busyKey !== null}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleReplySubmit();
                    }}
                  >
                    <Icon name={busyKey === 'freeform-reply' ? 'loading' : 'send'} className={busyKey === 'freeform-reply' ? 'codicon-modifier-spin' : undefined} />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (placement === 'item') {
    return (
      <div className={cn('noggin-notif-elbow-wrap', isRunning ? 'is-running' : actorEl && 'has-actor')}>
        <span className="noggin-notif-elbow" aria-hidden="true" />
        {card}
      </div>
    );
  }
  return card;
}
