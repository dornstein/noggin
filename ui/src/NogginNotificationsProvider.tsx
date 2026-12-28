// Host-injected collaborator-linked notifications context for @noggin/ui.
//
// Hosts (Copilot canvas, Electron desktop, tests) mount
// <NogginNotificationsProvider notifications={...} onAction={...}> once around
// their noggin UI; Natural, Flow, Orient, TreeToolbar, and NogginCollaborators
// read scoped notifications directly without prop-drilling.

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Noggin } from '@noggin/engine';
import {
  normalizeNotificationUri,
  type NogginNotification,
  type NogginNotificationActionKind,
  type NogginNotificationAnswer,
} from '@noggin/settings';

import { createNogginActions } from './actions';
import { CloseItemDialog } from './internal/CloseItemDialog';

export type {
  NogginNotification,
  NogginNotificationActionKind,
  NogginNotificationAnswer,
  NogginNotificationChoice,
  NogginNotificationField,
} from '@noggin/settings';

export type NogginNotificationActionRequest = {
  readonly notification: NogginNotification;
  readonly action: NogginNotificationActionKind | 'dismiss';
  readonly replyText?: string;
  /** With `'reply'`: the answers to the notification's `fields`. */
  readonly answer?: NogginNotificationAnswer;
  /** Internal hint set after CloseItemDialog completes the item-close half of `close_and_archive`. */
  readonly allowRecentlyDismissed?: boolean;
};

export interface PendingNotificationCloseDialog {
  readonly noggin: Noggin;
  readonly notification: NogginNotification;
  readonly afterClose: 'dismiss' | 'archive_session';
}

export interface NogginNotificationsContextValue {
  readonly notifications: readonly NogginNotification[];
  readonly onAction?: (request: NogginNotificationActionRequest) => void | Promise<{ warning?: string } | void>;
  readonly canReply: boolean;
  readonly canArchiveSession: boolean;
  /** TEMPORARY (vscode#351856): see internal/RefusedReplyNotice.tsx. */
  readonly onOpenChat?: (notification: NogginNotification) => Promise<void>;
  readonly expandedIds: ReadonlySet<string>;
  readonly toggleExpanded: (id: string) => void;
  readonly setExpanded: (id: string, open: boolean) => void;
  readonly openCloseDialog: (req: PendingNotificationCloseDialog) => void;
}

const EMPTY_SET: ReadonlySet<string> = new Set();

const DEFAULT_CONTEXT: NogginNotificationsContextValue = {
  notifications: [],
  canReply: false,
  canArchiveSession: false,
  expandedIds: EMPTY_SET,
  toggleExpanded: () => {},
  setExpanded: () => {},
  openCloseDialog: () => {},
};

const NogginNotificationsContext = createContext<NogginNotificationsContextValue>(DEFAULT_CONTEXT);

export interface NogginNotificationsProviderProps {
  /** Active notifications across one or more noggins (filtered by URI per view). */
  notifications?: readonly NogginNotification[];
  /** Host handler executing choice/reply/dismiss actions. */
  onAction?: (request: NogginNotificationActionRequest) => void | Promise<{ warning?: string } | void>;
  /** Whether this host can deliver live replies back to originating sessions. */
  canReply?: boolean;
  /** Whether this host can archive the chats notifications come from. */
  canArchiveSession?: boolean;
  /** TEMPORARY (vscode#351856): shows the chat a notification is from, to answer it there. */
  onOpenChat?: (notification: NogginNotification) => Promise<void>;
  children: ReactNode;
}

/**
 * @public
 * Supplies host-managed collaborator-linked notifications and action handlers
 * to every tree view, toolbar, and collaborator strip inside `children`.
 */
export function NogginNotificationsProvider({
  notifications = [],
  onAction,
  canReply = Boolean(onAction),
  canArchiveSession = Boolean(onAction),
  onOpenChat, // vscode#351856
  children,
}: NogginNotificationsProviderProps) {
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [pendingClose, setPendingClose] = useState<PendingNotificationCloseDialog | null>(null);

  const toggleExpanded = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const setExpanded = useCallback((id: string, open: boolean) => {
    setExpandedIds((prev) => {
      const has = prev.has(id);
      if (open === has) return prev;
      const next = new Set(prev);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const openCloseDialog = useCallback((req: PendingNotificationCloseDialog) => {
    setPendingClose(req);
  }, []);

  const dialogActions = useMemo(
    () => (pendingClose ? createNogginActions(pendingClose.noggin) : null),
    [pendingClose],
  );

  const handleCloseCompleted = useCallback(() => {
    if (!pendingClose || !onAction) return;
    const { notification, afterClose } = pendingClose;
    if (afterClose === 'archive_session') {
      void Promise.resolve(onAction({
        notification,
        action: 'archive_session',
        allowRecentlyDismissed: true,
      })).catch(() => {});
    } else {
      void Promise.resolve(onAction({
        notification,
        action: 'dismiss',
      })).catch(() => {});
    }
  }, [pendingClose, onAction]);

  const value = useMemo<NogginNotificationsContextValue>(() => ({
    notifications,
    onAction,
    canReply: Boolean(onAction && canReply),
    canArchiveSession: Boolean(onAction && canArchiveSession),
    ...(onOpenChat ? { onOpenChat } : {}), // vscode#351856
    expandedIds,
    toggleExpanded,
    setExpanded,
    openCloseDialog,
  }), [notifications, onAction, canReply, canArchiveSession, onOpenChat, expandedIds, toggleExpanded, setExpanded, openCloseDialog]);

  return (
    <NogginNotificationsContext.Provider value={value}>
      {children}
      {pendingClose && dialogActions && pendingClose.notification.itemKey && (
        <CloseItemDialog
          actions={dialogActions}
          itemKey={pendingClose.notification.itemKey}
          onClose={() => setPendingClose(null)}
          onItemClosed={handleCloseCompleted}
        />
      )}
    </NogginNotificationsContext.Provider>
  );
}

export function useNogginNotifications(): NogginNotificationsContextValue {
  return useContext(NogginNotificationsContext);
}

/**
 * What one chat has to show on one item (or the noggin): its notification, or
 * its running card when it has none waiting.
 */
export interface NogginStatusCard extends NogginNotification {
  /** Stays the same as the chat's notification and running card come and go. */
  readonly cardKey: string;
  /** On a notification: the chat is also working. */
  readonly running?: NogginNotification;
  /** How many more requests the chat has to start on after the one shown. */
  readonly queued?: number;
}

export interface ScopedNogginNotifications {
  readonly all: readonly NogginStatusCard[];
  readonly nogginLevel: readonly NogginStatusCard[];
  readonly byItemKey: ReadonlyMap<string, readonly NogginStatusCard[]>;
  readonly byCollaboratorId: ReadonlyMap<string, readonly NogginStatusCard[]>;
}

/** The request to show for a chat: the one it's on, else the newest it hasn't started. */
function currentRun(runs: readonly NogginNotification[]): { running?: NogginNotification; queued?: number } {
  const isStarting = (n: NogginNotification) => n.run?.phase === 'starting';
  const newest = (from: readonly NogginNotification[], time: 'updatedAt' | 'createdAt') => (
    from.reduce<NogginNotification | undefined>((best, n) => (
      !best || n[time] > best[time] || (n[time] === best[time] && n.createdAt >= best.createdAt) ? n : best
    ), undefined)
  );
  const running = newest(runs.filter((n) => !isStarting(n)), 'updatedAt') ?? newest(runs, 'createdAt');
  const queued = runs.filter((n) => n !== running && isStarting(n)).length;
  return { ...(running ? { running } : {}), ...(queued > 0 ? { queued } : {}) };
}

/** One card per chat per item, in an order that doesn't change as their states do. */
export function toStatusCards(notifications: readonly NogginNotification[]): NogginStatusCard[] {
  const groups = new Map<string, { waiting: NogginNotification[]; runs: NogginNotification[] }>();
  for (const n of notifications) {
    if (n.run?.hidden) continue;
    const key = `${n.collaboratorId}\n${n.itemKey ?? ''}`;
    const group = groups.get(key) ?? { waiting: [], runs: [] };
    groups.set(key, group);
    (n.kind === 'running' ? group.runs : group.waiting).push(n);
  }
  return [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([cardKey, { waiting, runs }]) => {
    const { running, ...rest } = currentRun(runs);
    if (waiting.length === 0) return running ? [{ ...running, cardKey, ...rest }] : [];
    // While a call waits for an answer, the chat isn't working: it can't go on without the user.
    const isAsking = waiting.some((n) => n.wait);
    const last = waiting.filter((n) => !n.wait).at(-1);
    return waiting.map((n): NogginStatusCard => (n === last
      ? { ...n, cardKey, ...(running && !isAsking ? { running, ...rest } : {}) }
      : { ...n, cardKey: `${cardKey}\n${n.id}` }));
  });
}

const EMPTY_SCOPED: ScopedNogginNotifications = {
  all: [],
  nogginLevel: [],
  byItemKey: new Map(),
  byCollaboratorId: new Map(),
};

/** Partition notifications belonging to one noggin URI into item-linked, noggin-level, and collaborator maps. */
export function useNotificationsForNoggin(nogginUri: string | null | undefined): ScopedNogginNotifications {
  const { notifications } = useNogginNotifications();
  return useMemo(() => {
    if (!nogginUri || notifications.length === 0) return EMPTY_SCOPED;
    const key = normalizeNotificationUri(nogginUri);
    if (!key) return EMPTY_SCOPED;

    const all = toStatusCards(notifications.filter((n) => normalizeNotificationUri(n.nogginUri) === key));
    const nogginLevel: NogginStatusCard[] = [];
    const byItem = new Map<string, NogginStatusCard[]>();
    const byCollab = new Map<string, NogginStatusCard[]>();

    for (const n of all) {
      if (n.itemKey) {
        const list = byItem.get(n.itemKey) ?? [];
        list.push(n);
        byItem.set(n.itemKey, list);
      } else {
        nogginLevel.push(n);
      }
      const cList = byCollab.get(n.collaboratorId) ?? [];
      cList.push(n);
      byCollab.set(n.collaboratorId, cList);
    }

    if (all.length === 0) return EMPTY_SCOPED;
    return {
      all,
      nogginLevel,
      byItemKey: byItem,
      byCollaboratorId: byCollab,
    };
  }, [notifications, nogginUri]);
}
