// One chat's card on an item or on the noggin. It shows two independent facts:
//   - What the chat is doing now, with a spinner while it's working.
//   - What it last said or asked: a line or two with a 1-click primary action. It
//     expands to the Markdown body, all choices, and a reply input.
// With both, what it said stays as it was, and what it's doing goes on a line below.
// That line also says when later work ended without a result.
// What the chat is doing or asking comes first. Small tabs hanging below it say which
// chat, in its color, with the time and the buttons to open and dismiss the card.
// An underway card opens too, when it has more to show.
// An open card also names the skill, if there is one, in a small rail at the top,
// and in the bottom bar the item it's about, in another rail below that.

import { useEffect, useReducer, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { Noggin } from '@noggin/engine';
import {
  BUILT_IN_NOTIFICATION_ACTIONS,
  type NogginNotificationActionKind,
  type NogginNotificationAnswer,
  type NogginNotificationChoice,
  type NogginNotificationField,
} from '@noggin/settings';

import {
  AGENT_COLOR_COUNT,
  collaboratorIcon,
  collaboratorOf,
  lastActiveAt,
  presenceOf,
  presenceOfChangesInMs,
} from '../activity';
import { cn } from '../cn';
import { useCollaboratorLiveActivity, useCollaboratorSession } from '../collaboratorPresence';
import { Icon } from '../Icon';
import { renderMarkdown } from '../markdown';
import {
  useNogginNotifications,
  type NogginNotification,
  type NogginNotificationActionRequest,
  type NogginStatusCard,
} from '../NogginNotificationsProvider';
import { clearFailed, startWork, useIsWaiting } from '../work.js';
import { useCollaboratorNamer } from '../you';
import { WorkButton, useMayFinish } from '../WorkIndicator';
import { useArchiveSession } from './ArchiveSession';
import { needsCloseDialog } from './CloseItemDialog';
import { CollaboratorRail, RailCollaborator, ownedStyle } from './CollaboratorRail';
import { CollaboratorHoverCard, type CollaboratorHoverCardProps } from './CollaboratorHoverCard';
import { ComposerInput, useComposerMultiline } from './ComposerInput';
import { REFUSED_REPLY, RefusedReplyMark, RefusedReplyNotice } from './RefusedReplyNotice'; // vscode#351856
import { SkillName } from './SkillName';
import { NotificationFields, buttonField, buttonsOf, defaultDraft, valueOf, type FieldDraft } from './NotificationFields';

/** A button on the card. One that answers a question has that answer. */
type CardChoice = NogginNotificationChoice & { readonly answer?: NogginNotificationAnswer };

/** The two ways to send what the user filled in. */
const SEND_NAMES = ['form', 'freeform-reply'] as const;

function hashColorSlot(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % AGENT_COLOR_COUNT;
}

function formatAge(iso: string, nowMs: number): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diffMin = Math.floor((nowMs - ms) / 60_000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

function formatElapsed(iso: string, nowMs: number): string {
  const startMs = Date.parse(iso);
  if (!Number.isFinite(startMs)) return '';
  const totalSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  const remMin = min % 60;
  return remMin > 0 ? `${hr}h ${remMin}m` : `${hr}h`;
}

/** A status this old gets its age beside it. */
const OLD_STATUS_MS = 3 * 60_000;

function runText(run: NogginNotification): string {
  if (run.run?.phase === 'blocked') return 'Waiting in chat';
  return run.summary || (run.run?.phase === 'starting' ? 'Starting' : 'Working');
}

/** How long ago the agent said what it's doing, once that's worth knowing. */
function statusAge(run: NogginNotification, nowMs: number): string {
  const at = run.summary && run.run?.phase !== 'blocked' ? run.run?.statusAt : undefined;
  return at && nowMs - Date.parse(at) >= OLD_STATUS_MS ? formatAge(at, nowMs) : '';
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

/** For a card in the bottom bar, where it stands in for its chat's chip. */
export interface NotificationOwnerControls {
  readonly side?: CollaboratorHoverCardProps['side'];
  readonly onSelectItem?: (itemKey: string) => void;
}

function CardOwner({ noggin, by, name, icon, color, controls }: {
  noggin: Noggin | null;
  by: string;
  name: string;
  icon: string;
  color: number | null;
  controls?: NotificationOwnerControls;
}) {
  const live = useCollaboratorLiveActivity(by);
  const presence = presenceOf(noggin, by, live);
  const lastActive = lastActiveAt(noggin, by, live);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const wait = presenceOfChangesInMs(noggin, by, live);
    if (wait === null) return;
    const id = window.setTimeout(refresh, wait);
    return () => window.clearTimeout(id);
  }, [noggin, by, lastActive, live, presence]);
  const look = { by, name, icon, color, presence };
  return (
    <CollaboratorHoverCard
      noggin={noggin}
      {...look}
      scope={{ kind: 'all' }}
      align="start"
      side={controls?.side}
      onSelectItem={controls?.onSelectItem}
    >
      <RailCollaborator
        {...look}
        noggin={noggin}
        showName={false}
        role="img"
        tabIndex={0}
        {...(controls ? { showPresence: true, 'data-collaborator-tab-id': by } : {})}
      />
    </CollaboratorHoverCard>
  );
}

/**
 * The color of a chat that isn't saved on the noggin. One that's still being
 * created, or is about to be saved, is neutral, so it's only given a color once.
 */
export function unsavedChatColor(n: NogginStatusCard, isReadOnly: boolean): number | null {
  const isBeingCreated = n.run?.phase === 'starting' && !n.sessionLink;
  return isBeingCreated || (n.startedForSkill && !isReadOnly) ? null : hashColorSlot(n.collaboratorId);
}

export interface NotificationCardProps {
  notification: NogginStatusCard;
  noggin?: Noggin | null;
  /** Set in the bottom bar, where the card also stands in for the chat's chip. */
  owner?: NotificationOwnerControls;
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
  owner,
  itemBadge,
  itemBadgeTitle,
  onJumpToItem,
  className,
}: NotificationCardProps) {
  const mayFinish = useMayFinish();
  const {
    onAction,
    canReply: canReplyAtAll,
    canArchiveSession,
    onOpenChat, // vscode#351856
    expandedIds,
    toggleExpanded,
    setExpanded,
    openCloseDialog,
  } = useNogginNotifications();
  // While the user is answering, keep showing the question they're answering.
  const [held, setHeld] = useState<NogginStatusCard | null>(null);
  const notification: NogginStatusCard = held ? {
    ...held,
    running: latest.kind === 'running' ? latest : latest.running,
    queued: latest.queued,
    ended: latest.id === held.id ? latest.ended : undefined,
  } : latest;
  // TEMPORARY (vscode#351856): see copilot/refused-replies.mjs.
  const isRefused = canReplyAtAll && (latest.kind === 'running' ? held : latest)?.replyRefused === true;
  const canReply = canReplyAtAll && !isRefused;
  const newQuestion = held !== null && latest.kind !== 'running'
    && (latest.id !== held.id || latest.summary !== held.summary || latest.body !== held.body
      || JSON.stringify(latest.fields) !== JSON.stringify(held.fields));
  const { confirmWholeSession } = useArchiveSession();
  const [replyDraft, setReplyDraft] = useState('');
  const replyRef = useRef<HTMLTextAreaElement | null>(null);
  const isReplyMultiline = useComposerMultiline(replyRef, replyDraft);
  // Only the questions the user has changed. The rest have their defaults.
  const [fieldDrafts, setFieldDrafts] = useState<ReadonlyMap<string, FieldDraft>>(new Map());
  // Everything the card's buttons do shows on the button, one at a time.
  const spot = `card:${notification.id}`;
  const isBusy = useIsWaiting(spot);
  const changeReply = (text: string) => {
    clearFailed(spot, SEND_NAMES); // Trying again would send what it said before.
    setReplyDraft(text);
    setHeld(text || fieldDrafts.size > 0 ? (held ?? latest) : null);
  };
  const changeField = (field: NogginNotificationField, draft: FieldDraft) => {
    clearFailed(spot, SEND_NAMES);
    setFieldDrafts(new Map(fieldDrafts).set(field.name, draft));
    setHeld(held ?? latest);
  };
  const discardAnswer = () => {
    clearFailed(spot, SEND_NAMES);
    setReplyDraft('');
    setFieldDrafts(new Map());
    setHeld(null);
  };
  const draftOf = (field: NogginNotificationField) => fieldDrafts.get(field.name) ?? defaultDraft(field);

  // What the main line says the chat is doing. Noggin's own notice that work ended
  // is out of date once the chat is working, even while the user is replying to it.
  const mainRun = notification.kind === 'running' ? notification
    : notification.automatic ? notification.running : undefined;
  const isBlocked = mainRun?.run?.phase === 'blocked';
  const isRunning = mainRun !== undefined && !isBlocked;
  // What it's doing, or how later work ended, under what it last said.
  const alsoRunning = mainRun ? undefined : notification.running;
  const alsoEnded = mainRun || alsoRunning || notification.automatic ? undefined : notification.ended;
  const isWaiting = notification.kind !== 'running';
  const skill = notification.skillName?.trim();
  const showsItem = Boolean(itemBadge && notification.itemKey);
  // An underway card opens only when that would show something more.
  const canExpand = isWaiting || Boolean(skill) || showsItem;
  const expanded = canExpand && expandedIds.has(notification.id);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), isRunning ? 1000 : 15_000);
    return () => window.clearInterval(id);
  }, [isRunning, notification.createdAt, notification.updatedAt, notification.running?.updatedAt, notification.ended?.endedAt]);
  const by = notification.collaboratorId;
  const archiveTakes = useCollaboratorSession(by)?.archiveTakes;
  const nameOf = useCollaboratorNamer(noggin);
  const identity = collaboratorOf(noggin, by);
  const displayName = nameOf(by, identity?.name || notification.collaboratorName);
  const color = identity ? identity.color : unsavedChatColor(notification, noggin?.readOnly === true);

  const quickField = buttonField(notification);
  const formFields = quickField ? [] : notification.fields ?? [];
  // Enter alone sends only when there's nothing else to fill in.
  const submitOn = formFields.length > 1 ? 'mod+enter' : 'enter';
  const choices: readonly CardChoice[] = [
    ...(quickField ? buttonsOf(quickField).map(({ option, value, isDefault }): CardChoice => ({
      id: `answer:${option.value}`,
      label: option.label ?? option.value,
      ...(option.description ? { description: option.description } : {}),
      action: 'reply',
      ...(isDefault ? { primary: true } : {}),
      answer: { values: { [quickField.name]: value } },
    })) : []),
    ...(notification.choices ?? []),
  ];  const primaryChoice = choices.find((c) => c.primary) ?? (choices.length === 1 ? choices[0] : undefined);
  const isReadOnly = noggin?.readOnly === true;
  // Until the chat is known, so is whether this would archive a whole session.
  const canArchiveThis = canArchiveSession && notification.isNestedSession !== undefined;

  const isChoiceDisabled = (choice: NogginNotificationChoice): boolean => {
    if (!onAction) return true;
    if (choice.action === 'reply') return !canReply;
    if (choice.action === 'close_item') return isReadOnly || !notification.itemKey;
    if (choice.action === 'archive_session') return !canArchiveThis;
    if (choice.action === 'close_and_archive') return isReadOnly || !notification.itemKey || !canArchiveThis;
    return false;
  };

  const choiceDisabledReason = (choice: NogginNotificationChoice): string | undefined => {
    if (!isChoiceDisabled(choice)) return undefined;
    if (choice.action === 'reply' && isRefused) return REFUSED_REPLY; // vscode#351856
    if (choice.action === 'archive_session' || choice.action === 'close_and_archive') {
      if (choice.action === 'close_and_archive' && isReadOnly) return 'This noggin is read-only';
      if (choice.action === 'close_and_archive' && !notification.itemKey) return 'Not linked to a noggin item';
      if (!canArchiveSession) return 'This app can\'t archive chats';
      if (notification.isNestedSession === undefined) return 'Still finding this chat…';
    }
    if (choice.action === 'close_item') {
      if (isReadOnly) return 'This noggin is read-only';
      if (!notification.itemKey) return 'Not linked to a noggin item';
    }
    return undefined;
  };

  const defaultDescription = (action: NogginNotificationActionKind): string | undefined => {
    if (action === 'reply') return undefined;
    const { description, mainChatDescription } = BUILT_IN_NOTIFICATION_ACTIONS[action];
    const mayHaveNested = notification.isNestedSession === false && archiveTakes?.nestedChats !== 0;
    return mayHaveNested ? mainChatDescription ?? description : description;
  };
  const choiceTooltip = (choice: NogginNotificationChoice): string | undefined => (
    choiceDisabledReason(choice) ?? choice.description ?? defaultDescription(choice.action)
  );

  const doing: Record<NogginNotificationActionRequest['action'], string> = {
    reply: 'Sending reply',
    close_item: 'Closing item',
    archive_session: notification.isNestedSession ? 'Archiving chat' : 'Archiving session',
    close_and_archive: 'Closing and archiving',
    dismiss: 'Dismissing',
  };

  const startAction = (
    name: string,
    action: NogginNotificationActionRequest['action'],
    more: Partial<NogginNotificationActionRequest> = {},
  ) => {
    if (!onAction || isBusy) return;
    clearFailed(spot);
    const isOurs = action === 'close_item' || action === 'dismiss';
    void startWork({ spot, name, doing: doing[action], ...(isOurs ? {} : { mayFinish }) }, async (signal) => {
      try {
        await onAction({ notification, action, ...more }, { signal });
        return true;
      } catch (err) {
        const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
        // vscode#351856: the notice says it.
        if (code === 'reply-refused') {
          setExpanded(notification.id, true);
          return false;
        }
        if (
          (code === 'open-descendants' || code === 'open-prerequisites')
          && (action === 'close_item' || action === 'close_and_archive')
          && askHowToClose(name, action)
        ) return false;
        throw err;
      }
    }).then((isDone) => { if (isDone && action === 'reply') discardAnswer(); });
  };

  /** Asks what to do about what's keeping the item open, and then does the rest. */
  const askHowToClose = (name: string, action: 'close_item' | 'close_and_archive'): boolean => {
    if (!noggin || isReadOnly || !notification.itemKey) return false;
    openCloseDialog({
      noggin,
      itemKey: notification.itemKey,
      onClosed: () => (action === 'close_and_archive'
        ? startAction(name, 'archive_session', { allowRecentlyDismissed: true })
        : startAction(name, 'dismiss')),
    });
    return true;
  };

  const choiceName = (choice: NogginNotificationChoice) => `choice:${choice.id}`;
  const handleChoiceClick = async (choice: CardChoice, e: MouseEvent | Event) => {
    e.stopPropagation();
    if (isChoiceDisabled(choice)) return;
    const archives = choice.action === 'archive_session' || choice.action === 'close_and_archive';
    if (archives && notification.isNestedSession === false && !await confirmWholeSession(by)) return;
    if (
      (choice.action === 'close_item' || choice.action === 'close_and_archive')
      && noggin
      && notification.itemKey
      && needsCloseDialog(noggin, notification.itemKey)
      && askHowToClose(choiceName(choice), choice.action)
    ) return;
    startAction(choiceName(choice), choice.action, choice.answer
      ? { answer: choice.answer }
      : choice.action === 'reply' ? { replyText: choice.reply ?? choice.label } : {});
  };

  // TEMPORARY (vscode#351856): what the card shows in place of the way to answer.
  const takesAnswer = formFields.length > 0 || notification.allowReply || choices.some((c) => c.action === 'reply');
  const openChatButton = onOpenChat && (
    <WorkButton
      spot={spot}
      name="open-chat"
      icon={<Icon name="comment-discussion" />}
      className="noggin-notif-btn is-primary"
      title="Open the chat that asked, and answer there"
      onClick={(e) => {
        e.stopPropagation();
        clearFailed(spot);
        void startWork({ spot, name: 'open-chat', doing: 'Opening chat', mayFinish }, (signal) => onOpenChat(notification, { signal }));
      }}
    >
      <span>Open chat</span>
    </WorkButton>
  );

  const canSend = canReply && Boolean(onAction) && !isBusy;
  const sendForm = () => {
    if (!canSend) return;
    const text = replyDraft.trim();
    const values = Object.fromEntries(formFields.flatMap((field) => {
      const value = valueOf(field, draftOf(field));
      return value === undefined ? [] : [[field.name, value]];
    }));
    startAction('form', 'reply', { answer: { values, ...(text ? { text } : {}) } });
  };
  const handleReplySubmit = () => {
    const trimmed = replyDraft.trim();
    if (formFields.length > 0) return sendForm();
    if (!trimmed || !canSend) return;
    startAction('freeform-reply', 'reply', quickField
      ? { answer: { values: { [quickField.name]: trimmed } } }
      : { replyText: trimmed });
  };

  const stopBubble = (e: MouseEvent | KeyboardEvent) => {
    e.stopPropagation();
  };

  const choiceButton = (choice: NogginNotificationChoice) => (
    <WorkButton
      key={choice.id}
      spot={spot}
      name={choiceName(choice)}
      icon={<Icon name={iconForAction(choice.action)} />}
      className={cn('noggin-notif-btn', choice.primary && 'is-primary')}
      title={choiceTooltip(choice)}
      disabled={isChoiceDisabled(choice)}
      onClick={(e) => { void handleChoiceClick(choice, e); }}
    >
      <span>{choice.label}</span>
    </WorkButton>
  );

  /** The primary choice, with a menu of the others if there are any. */
  const collapsedAction = (primary: NogginNotificationChoice) => {
    const others = choices.filter((c) => c !== primary);
    if (others.length === 0) return choiceButton(primary);
    return (
      <span className="noggin-notif-split">
        {choiceButton(primary)}
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <WorkButton
              spot={spot}
              name={others.map(choiceName)}
              icon={<Icon name="chevron-down" />}
              className="noggin-notif-btn is-primary noggin-notif-split-caret"
              aria-label="Other choices"
              title="Other choices"
              disabled={!onAction}
              onClick={stopBubble}
            />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            {/* React bubbles the menu's events to the bar, where a click would expand the card. */}
            <DropdownMenu.Content
              className="ctx-menu noggin-notif-choice-menu"
              align="end"
              sideOffset={4}
              collisionPadding={8}
              onClick={stopBubble}
              onKeyDown={stopBubble}
            >
              {others.map((choice) => (
                <DropdownMenu.Item
                  key={choice.id}
                  className={cn('ctx-item', isChoiceDisabled(choice) && 'disabled')}
                  title={choiceTooltip(choice)}
                  disabled={isChoiceDisabled(choice)}
                  onSelect={(e) => { void handleChoiceClick(choice, e); }}
                >
                  <span className="ctx-icon"><Icon name={iconForAction(choice.action)} /></span>
                  <span className="ctx-label">{choice.label}</span>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </span>
    );
  };

  const message = mainRun ? runText(mainRun) : notification.summary;
  const messageAge = mainRun ? statusAge(mainRun, nowMs) : '';
  const elapsed = isRunning ? formatElapsed(mainRun.createdAt, nowMs) : '';
  const updatedAge = formatAge(notification.updatedAt, nowMs);
  const queued = notification.queued ? `${notification.queued} more queued` : '';

  const toggle = (e: MouseEvent) => {
    e.stopPropagation();
    toggleExpanded(notification.id);
  };

  const itemRail = expanded && showsItem ? (
    <div className="noggin-notif-top-rail">
      {onJumpToItem ? (
        <button
          type="button"
          className="noggin-notif-item"
          title={itemBadgeTitle ?? `Jump to ${itemBadge}`}
          onClick={(e) => {
            e.stopPropagation();
            onJumpToItem(notification.itemKey!);
          }}
        >
          {itemBadge}
        </button>
      ) : (
        <span className="noggin-notif-item is-stranded" title={itemBadgeTitle ?? itemBadge}>
          {itemBadge}
        </span>
      )}
    </div>
  ) : null;

  const dismissButton = onAction && (
    <WorkButton
      spot={spot}
      name="dismiss"
      icon={<Icon name="close" />}
      className="noggin-notif-rail-btn"
      aria-label={isWaiting ? `Dismiss notification from ${displayName}` : `Hide running indicator for ${displayName}`}
      title={isWaiting ? 'Dismiss' : 'Hide indicator (chat keeps running)'}
      onClick={(e) => {
        e.stopPropagation();
        startAction('dismiss', 'dismiss');
      }}
    />
  );

  const rail = (
    <CollaboratorRail
      who={(
        <CardOwner
          noggin={noggin ?? null}
          by={by}
          name={displayName}
          icon={identity?.icon ?? collaboratorIcon(by)}
          color={color}
          controls={owner}
        />
      )}
      onClick={canExpand ? toggle : undefined}
      time={isRunning ? elapsed && (
        <time className="noggin-owner-time" dateTime={mainRun.createdAt} title={`Started ${new Date(mainRun.createdAt).toLocaleString()}`}>
          {elapsed}
        </time>
      ) : updatedAge && (
        <time className="noggin-owner-time" dateTime={notification.updatedAt} title={new Date(notification.updatedAt).toLocaleString()}>
          {updatedAge}
        </time>
      )}
      controls={(canExpand || dismissButton) && (<>
        {canExpand && (
          // On a waiting card this is for the mouse only: its message is the same button for the
          // keyboard and screen readers. An underway card's message announces progress instead.
          <button
            type="button"
            className="noggin-notif-rail-btn noggin-notif-chevron"
            {...(isWaiting ? { 'aria-hidden': true, tabIndex: -1 } : {
              'aria-expanded': expanded,
              'aria-label': `Details from ${displayName}`,
            })}
            title={expanded ? 'Collapse' : 'Expand'}
            onClick={toggle}
          >
            <Icon name={expanded ? 'chevron-up' : 'chevron-down'} />
          </button>
        )}
        {dismissButton}
      </>)}
    />
  );

  const spinner = <Icon name="loading" className="codicon-modifier-spin noggin-notif-running-spinner" aria-hidden="true" />;
  const age = (text: string, iso: string) => (
    <time className="noggin-notif-age" dateTime={iso} title={new Date(iso).toLocaleString()}>{text}</time>
  );
  const alsoText = alsoRunning ? runText(alsoRunning) : alsoEnded?.summary;
  const alsoAge = alsoRunning ? statusAge(alsoRunning, nowMs) : '';
  const alsoRow = alsoText && (
    <div className="noggin-notif-also" onClick={canExpand ? toggle : undefined}>
      <div className="noggin-notif-also-line" role="status">
        {alsoRunning && alsoRunning.run?.phase !== 'blocked' && spinner}
        <span className="noggin-notif-also-text" title={expanded ? undefined : alsoText}>{alsoText}</span>
        {alsoRunning
          ? alsoAge && age(alsoAge, alsoRunning.run!.statusAt!)
          : alsoEnded && age(formatAge(alsoEnded.endedAt, nowMs), alsoEnded.endedAt)}
        {queued && <span className="noggin-notif-queued">{queued}</span>}
      </div>
      {expanded && alsoEnded?.body && (
        <div
          className="noggin-notif-body noggin-md"
          dangerouslySetInnerHTML={{ __html: renderMarkdown(alsoEnded.body) }}
        />
      )}
    </div>
  );

  // vscode#351856: the first case. A primary button that isn't an answer still works.
  const action = !isWaiting ? null : isRefused && (formFields.length > 0 || (primaryChoice ? primaryChoice.action === 'reply' : choices.some((c) => c.action === 'reply'))) ? (
    <RefusedReplyMark>{openChatButton}</RefusedReplyMark>
  ) : formFields.length > 0 ? (
    <span className="noggin-notif-choice-hint">
      {formFields.length === 1 ? '1 question' : `${formFields.length} questions`}
    </span>
  ) : primaryChoice ? collapsedAction(primaryChoice) : choices.length > 1 && (
    <span className="noggin-notif-choice-hint">{choices.length} choices</span>
  );

  const card = (
    <div
      className={cn(
        'noggin-notif-card',
        'noggin-owned',
        isRunning && 'is-running',
        expanded && 'is-expanded',
        className,
      )}
      style={ownedStyle(by, color)}
      data-notification-id={notification.id}
      data-notification-kind={isBlocked ? 'blocked' : isRunning ? 'running' : 'notification'}
      data-expanded={expanded ? 'true' : 'false'}
      onClick={stopBubble}
      onDoubleClick={stopBubble}
      onMouseDown={stopBubble}
      onKeyDown={stopBubble}
    >
      <div className="noggin-owned-body">
        {expanded && skill && <div className="noggin-notif-top-rail"><SkillName name={skill} /></div>}
        {itemRail}
        <div
          className={cn('noggin-notif-bar', canExpand && 'is-clickable')}
          onClick={canExpand ? toggle : undefined}
          {...(isWaiting ? {
            role: 'button',
            tabIndex: 0,
            'aria-expanded': expanded,
            'aria-label': `${displayName}: ${message}`,
            'aria-busy': notification.running ? true : undefined,
            onKeyDown: (e: KeyboardEvent) => {
              e.stopPropagation();
              // Keys pressed on the buttons inside it are theirs.
              if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                toggleExpanded(notification.id);
              }
            },
          } : {
            role: 'status',
            'aria-label': `${displayName}: ${message}${elapsed ? `, ${elapsed}` : ''}${queued ? `, ${queued}` : ''}${itemBadge ? ` on ${itemBadge}` : ''}`,
          })}
        >
          <div className="noggin-notif-line">
            {isRunning && spinner}
            <div className="noggin-notif-main">
              <div className="noggin-notif-text">
                <span className="noggin-notif-summary" title={expanded ? undefined : message}>{message}</span>
              </div>
              {mainRun && messageAge && age(messageAge, mainRun.run!.statusAt!)}
              {mainRun && queued && <span className="noggin-notif-queued">{queued}</span>}
              {!expanded && action && <span className="noggin-notif-action">{action}</span>}
            </div>
          </div>
        </div>

        {expanded && (
          <div className="noggin-notif-detail">
            {notification.body && (
              <div
                className="noggin-notif-body noggin-md"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(notification.body) }}
              />
            )}
            {newQuestion && (
              <button type="button" className="noggin-notif-newer" onClick={(e) => { e.stopPropagation(); discardAnswer(); }}>
                New question
              </button>
            )}
            {quickField && (quickField.label ?? quickField.description) && (
              <div className="noggin-notif-field-help">
                {[quickField.label, quickField.description].filter((t, i, all) => t && t !== notification.summary && all.indexOf(t) === i).join(' — ')}
              </div>
            )}
            {/* vscode#351856: what the user filled in already stays, to copy. */}
            {formFields.length > 0 && (
              <NotificationFields
                fields={formFields}
                draftOf={draftOf}
                onChange={changeField}
                onSend={sendForm}
                submitOn={submitOn}
                disabled={(!canReply && !(isRefused && fieldDrafts.size > 0)) || isBusy}
              />
            )}
            {(choices.length > 0 || formFields.length > 0 || (notification.allowReply && canReplyAtAll)) && (
              <div className="noggin-notif-actions">
                {formFields.length > 0 && (
                  <WorkButton
                    spot={spot}
                    name="form"
                    icon={<Icon name="send" />}
                    className={cn('noggin-notif-btn', !choices.some((c) => c.primary) && 'is-primary')}
                    title={submitOn === 'enter' ? 'Send (Enter)' : 'Send (Ctrl+Enter)'}
                    disabled={!canReply || !onAction}
                    onClick={(e) => { e.stopPropagation(); sendForm(); }}
                  >
                    <span>Send</span>
                  </WorkButton>
                )}
                {choices.map(choiceButton)}
                {/* A lone question has its own box to type in. (vscode#351856: as above, for what the user typed.) */}
                {notification.allowReply && (canReply || (isRefused && replyDraft)) && formFields.length !== 1 && (
                  <div className={cn('noggin-notif-reply-wrap', isReplyMultiline && 'is-multiline')}>
                    <ComposerInput
                      ref={replyRef}
                      multiline={isReplyMultiline}
                      className="noggin-notif-reply-input"
                      aria-label={`Reply to ${displayName}`}
                      placeholder={formFields.length > 0 ? 'Add a message…' : quickField ? 'Or type your own…' : 'Reply to chat…'}
                      value={replyDraft}
                      disabled={isBusy}
                      onChange={changeReply}
                      onSubmit={handleReplySubmit}
                      submitOn={submitOn}
                    />
                    {formFields.length === 0 && <WorkButton
                      spot={spot}
                      name="freeform-reply"
                      icon={<Icon name="send" />}
                      className="noggin-notif-reply-send"
                      aria-label={`Send reply to ${displayName}`}
                      title="Send reply (Enter · Shift+Enter for a new line)"
                      disabled={!replyDraft.trim() || !canReply || !onAction}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleReplySubmit();
                      }}
                    />}
                  </div>
                )}
                {isRefused && takesAnswer && <RefusedReplyNotice>{openChatButton}</RefusedReplyNotice>}
              </div>
            )}
          </div>
        )}
        {alsoRow}
      </div>
      {rail}
    </div>
  );

  return card;
}
