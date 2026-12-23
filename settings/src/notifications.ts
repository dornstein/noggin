// Platform-neutral collaborator-linked notifications model, validation,
// host interface (`NotificationStore`), and in-memory implementation.
//
// Notifications live in local machine-wide state (never in `.noggin.yaml`).
// Hosts inject a `NotificationStore` (typically `openFileNotificationStore`
// from `@noggin/settings/notifications-file`, or a custom host backend).

import { nogginSettingsKey } from './normalize.ts';

export const NOTIFICATIONS_FORMAT = 'noggin-notifications';
export const NOTIFICATIONS_VERSION = 1;
export const MAX_STORED_NOTIFICATIONS = 200;
export const MAX_NOTIFICATION_CHOICES = 4;

/** @public Built-in deterministic action kinds a notification choice can invoke. */
export type NogginNotificationActionKind =
  | 'reply'
  | 'close_item'
  | 'archive_session'
  | 'close_and_archive';

/** @public Notification kind: regular interactive `'notification'` or transient `'running'` skill indicator. */
export type NogginNotificationKind = 'notification' | 'running';

const VALID_ACTIONS = new Set<NogginNotificationActionKind>([
  'reply',
  'close_item',
  'archive_session',
  'close_and_archive',
]);

/** @public One clickable action/reply choice attached to a notification. */
export interface NogginNotificationChoice {
  readonly id: string;
  readonly label: string;
  readonly action: NogginNotificationActionKind;
  /** Optional custom reply text sent to the originating session when `action === 'reply'`. */
  readonly reply?: string;
  /** Marks the single recommended choice surfaced on the collapsed 1-row bar. */
  readonly primary?: boolean;
}

/** @public Where the request behind a `'running'` card stands (see requests.ts). */
export interface NogginRunState {
  /** Absent while the chat works on it. `'starting'`: sent, not picked up yet. `'blocked'`: waiting for the user in the chat. */
  readonly phase?: 'starting' | 'blocked';
  /** `'item'`: sent from the noggin, so it always ends in a notification. `'agent'`: the agent named the item. */
  readonly origin: 'item' | 'agent';
  /** Its message, or a marker its message contains, so the chat that receives it can claim this card. */
  readonly request?: string;
  /** The notification it answers, which is dealt with once the chat has the answer. */
  readonly answers?: { readonly id: string; readonly updatedAt: string };
  /** The Host has accepted the message. Until then the chat being idle says nothing about this. */
  readonly delivered?: boolean;
  /** The runtime's id for the conversation working on it, whose log has what it said. */
  readonly conversationId?: string;
  /** The chat has posted a notification about this. */
  readonly posted?: boolean;
  /** The user hid the card. The request still ends in a notification. */
  readonly hidden?: boolean;
}

/** @public A pending collaborator-linked notification scoped to a noggin (and optionally an item). */
export interface NogginNotification {
  readonly id: string;
  /** Monotonically increasing sequence number across the store (guarantees strict ordering). */
  readonly seq: number;
  /** `'notification'` (default) for agent check-ins/questions, or `'running'` for live skill execution cards. */
  readonly kind?: NogginNotificationKind;
  readonly nogginUri: string;
  readonly itemKey?: string;
  readonly collaboratorId: string;
  readonly collaboratorName?: string;
  /** Host session routing link (e.g. `agent-host-session://.../?chat=...`). */
  readonly sessionLink?: string;
  /** True when the originating chat is a nested Host Chat safe to archive independently. */
  readonly isNestedSession?: boolean;
  /** Optional skill name when posted for a skill run. */
  readonly skillName?: string;
  /** Single-line summary shown on the collapsed notification bar. On a `'running'` card, an optional progress line ('' for none). */
  readonly summary: string;
  /** `'running'` cards only. */
  readonly run?: NogginRunState;
  /** Optional Markdown detail shown when the notification card is expanded. */
  readonly body?: string;
  readonly choices?: readonly NogginNotificationChoice[];
  /** Whether to show a freeform reply box in the expanded card (default true). */
  readonly allowReply: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** @public Input for posting or updating a notification. */
export interface PostNotificationInput {
  readonly kind?: NogginNotificationKind;
  readonly nogginUri: string;
  readonly itemKey?: string;
  readonly collaboratorId: string;
  readonly collaboratorName?: string;
  readonly sessionLink?: string;
  readonly isNestedSession?: boolean;
  readonly skillName?: string;
  /** Required, except on a `'running'` card. */
  readonly summary?: string;
  readonly run?: NogginRunState;
  readonly body?: string;
  readonly choices?: readonly {
    readonly id?: string;
    readonly label: string;
    readonly action?: NogginNotificationActionKind;
    readonly reply?: string;
    readonly primary?: boolean;
  }[];
  readonly allowReply?: boolean;
  /** Replace any earlier pending notification from the same collaborator for `(nogginUri, itemKey)`. Default: true. `'running'` cards are never replaced: each stands for one request. */
  readonly replace?: boolean;
}

/** @public Input for dismissing one or more pending notifications. */
export interface DismissNotificationInput {
  readonly id?: string;
  /** When set alongside `id` (or other filters), only dismiss notifications whose current `seq` matches. */
  readonly expectedSeq?: number;
  readonly ids?: readonly string[];
  /** Batch `seq`-guarded dismissal: only dismisses entries whose current `seq` still matches. */
  readonly entries?: readonly { readonly id: string; readonly seq: number }[];
  readonly kind?: NogginNotificationKind;
  readonly nogginUri?: string;
  readonly itemKey?: string | null;
  readonly collaboratorId?: string;
}

/** @public Input for backfilling Host Chat identity on notifications posted before Turn-0 correlation completed. */
export interface PatchNotificationIdentityInput {
  readonly matchCollaboratorIds: readonly string[];
  readonly collaboratorId?: string;
  readonly collaboratorName?: string;
  readonly sessionLink?: string;
  readonly isNestedSession?: boolean;
}

/** @public Minimal item history entry inspected when checking for stale item notifications. */
export interface NotificationItemHistoryEntry {
  readonly kind?: string;
  readonly to?: string;
  readonly archived?: boolean;
  readonly timestamp?: string;
}

/** @public Minimal item shape inspected by {@link findStaleItemNotificationIds}. */
export interface NotificationItemState {
  readonly key: string;
  readonly linkTo?: string;
  readonly status?: string;
  readonly archived?: boolean;
  readonly lastChangedAt?: string;
  readonly history?: readonly NotificationItemHistoryEntry[];
}

/** @public Optional live-transition hints for {@link findStaleItemNotificationIds}. */
export interface FindStaleItemNotificationsOptions {
  /** Keys that just transitioned to `status === 'done'` in the current change event. */
  readonly justClosedKeys?: ReadonlySet<string>;
  /** Keys that just transitioned to `archived === true` in the current change event. */
  readonly justArchivedKeys?: ReadonlySet<string>;
}

/** @public Filter options for listing pending notifications. */
export interface ListNotificationsFilter {
  readonly nogginUri?: string;
  readonly collaboratorId?: string;
  readonly itemKey?: string;
}

/** @public On-disk / serialized document shape for the notification store. */
export interface NotificationsDocument {
  readonly format: typeof NOTIFICATIONS_FORMAT;
  readonly version: typeof NOTIFICATIONS_VERSION;
  readonly seq: number;
  readonly notifications: readonly NogginNotification[];
}

/** @public Disposable subscription handle. */
export interface NotificationDisposable {
  dispose(): void;
}

/** @public Host-injectable abstraction for storing and observing collaborator-linked notifications. */
export interface NotificationStore {
  list(filter?: ListNotificationsFilter): NogginNotification[];
  get(id: string): NogginNotification | null;
  post(input: PostNotificationInput): Promise<NogginNotification>;
  dismiss(input: DismissNotificationInput): Promise<{ dismissedIds: string[] }>;
  patchIdentity?(input: PatchNotificationIdentityInput): Promise<{ updatedIds: string[] }>;
  /** Run one locked read-modify-write. Return the same `doc` to change nothing. */
  mutate<T>(change: (doc: NotificationsDocument) => { doc: NotificationsDocument; result: T }): Promise<T>;
  onDidChange(listener: (notifications: readonly NogginNotification[]) => void): NotificationDisposable;
  dispose(): void;
}

/** Canonical comparison key for a noggin URI (case-insensitive Windows drive letters, etc.). */
export function normalizeNotificationUri(uri: string): string {
  const trimmed = String(uri ?? '').trim();
  if (!trimmed) return '';
  return nogginSettingsKey(trimmed);
}

function cleanSingleLine(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function cleanMultiline(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function normalizeChoices(raw: unknown): NogginNotificationChoice[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: NogginNotificationChoice[] = [];
  let sawPrimary = false;
  for (let i = 0; i < raw.length && out.length < MAX_NOTIFICATION_CHOICES; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const label = cleanSingleLine(rec.label);
    if (!label) continue;
    const rawAction = typeof rec.action === 'string' ? rec.action.trim() : 'reply';
    const action: NogginNotificationActionKind = VALID_ACTIONS.has(rawAction as NogginNotificationActionKind)
      ? (rawAction as NogginNotificationActionKind)
      : 'reply';
    const id = cleanSingleLine(rec.id) || `c-${out.length + 1}`;
    const reply = action === 'reply' ? cleanMultiline(rec.reply) : undefined;
    const primary = rec.primary === true && !sawPrimary;
    if (primary) sawPrimary = true;
    out.push({
      id,
      label,
      action,
      ...(reply ? { reply } : {}),
      ...(primary ? { primary: true } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

const isAnswer = (raw: unknown): raw is { id: string; updatedAt: string } => {
  const rec = raw as Record<string, unknown> | undefined;
  return typeof rec?.id === 'string' && typeof rec.updatedAt === 'string';
};

function cleanRun(raw: unknown): NogginRunState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  return {
    ...(rec.phase === 'starting' || rec.phase === 'blocked' ? { phase: rec.phase } : {}),
    origin: rec.origin === 'agent' ? 'agent' : 'item',
    ...(typeof rec.request === 'string' && rec.request ? { request: rec.request } : {}),
    ...(isAnswer(rec.answers) ? { answers: { id: rec.answers.id, updatedAt: rec.answers.updatedAt } } : {}),
    ...(rec.delivered === true ? { delivered: true } : {}),
    ...(typeof rec.conversationId === 'string' && rec.conversationId ? { conversationId: rec.conversationId } : {}),
    ...(rec.posted === true ? { posted: true } : {}),
    ...(rec.hidden === true ? { hidden: true } : {}),
  };
}

/** Same noggin, item, and collaborator: one card in the UI. */
export function isSameNotificationScope(
  a: Pick<NogginNotification, 'nogginUri' | 'itemKey' | 'collaboratorId'>,
  b: Pick<NogginNotification, 'nogginUri' | 'itemKey' | 'collaboratorId'>,
): boolean {
  return a.collaboratorId === b.collaboratorId
    && (a.itemKey ?? '') === (b.itemKey ?? '')
    && normalizeNotificationUri(a.nogginUri) === normalizeNotificationUri(b.nogginUri);
}

export function replaceNotifications(
  doc: NotificationsDocument,
  notifications: readonly NogginNotification[],
  seq: number,
): NotificationsDocument {
  return { ...doc, seq, notifications: notifications.slice(-MAX_STORED_NOTIFICATIONS) };
}

export function sanitizeNotification(raw: unknown): NogginNotification | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const id = cleanSingleLine(rec.id);
  const nogginUri = cleanSingleLine(rec.nogginUri);
  const collaboratorId = cleanSingleLine(rec.collaboratorId);
  const summary = cleanSingleLine(rec.summary);
  if (!id || !nogginUri || !collaboratorId || (!summary && rec.kind !== 'running')) return null;

  const seq = typeof rec.seq === 'number' && Number.isInteger(rec.seq) && rec.seq >= 0 ? rec.seq : 0;
  const kind: NogginNotificationKind | undefined = rec.kind === 'running' ? 'running' : undefined;
  const now = new Date().toISOString();
  const createdAt = cleanSingleLine(rec.createdAt) || now;
  const updatedAt = cleanSingleLine(rec.updatedAt) || createdAt;
  const itemKey = cleanSingleLine(rec.itemKey) || undefined;
  const collaboratorName = cleanSingleLine(rec.collaboratorName) || undefined;
  const sessionLink = cleanSingleLine(rec.sessionLink) || undefined;
  const isNestedSession = typeof rec.isNestedSession === 'boolean' ? rec.isNestedSession : undefined;
  const skillName = cleanSingleLine(rec.skillName) || undefined;
  const body = cleanMultiline(rec.body);
  const choices = normalizeChoices(rec.choices);
  const allowReply = kind === 'running' ? false : (rec.allowReply === false ? false : true);
  const run = kind === 'running' ? cleanRun(rec.run) : undefined;

  return {
    id,
    seq,
    ...(kind ? { kind } : {}),
    nogginUri,
    ...(itemKey ? { itemKey } : {}),
    collaboratorId,
    ...(collaboratorName ? { collaboratorName } : {}),
    ...(sessionLink ? { sessionLink } : {}),
    ...(isNestedSession !== undefined ? { isNestedSession } : {}),
    ...(skillName ? { skillName } : {}),
    summary,
    ...(run ? { run } : {}),
    ...(body ? { body } : {}),
    ...(choices ? { choices } : {}),
    allowReply,
    createdAt,
    updatedAt,
  };
}

export function emptyNotificationsDocument(): NotificationsDocument {
  return {
    format: NOTIFICATIONS_FORMAT,
    version: NOTIFICATIONS_VERSION,
    seq: 0,
    notifications: [],
  };
}

export function sanitizeNotificationsDocument(raw: unknown): NotificationsDocument {
  if (!raw || typeof raw !== 'object') return emptyNotificationsDocument();
  const rec = raw as Record<string, unknown>;
  if (rec.format !== NOTIFICATIONS_FORMAT || rec.version !== NOTIFICATIONS_VERSION) {
    return emptyNotificationsDocument();
  }
  const seen = new Set<string>();
  const notifications: NogginNotification[] = [];
  let maxSeq = typeof rec.seq === 'number' && Number.isInteger(rec.seq) && rec.seq >= 0 ? rec.seq : 0;
  if (Array.isArray(rec.notifications)) {
    for (const entry of rec.notifications) {
      const clean = sanitizeNotification(entry);
      if (!clean || seen.has(clean.id)) continue;
      seen.add(clean.id);
      if (clean.seq > maxSeq) maxSeq = clean.seq;
      notifications.push(clean);
    }
  }
  // Keep deterministic ascending sequence order (oldest -> newest; ties broken by id).
  notifications.sort((a, b) => (a.seq - b.seq) || a.id.localeCompare(b.id));
  const trimmed = notifications.length > MAX_STORED_NOTIFICATIONS
    ? notifications.slice(notifications.length - MAX_STORED_NOTIFICATIONS)
    : notifications;
  return {
    format: NOTIFICATIONS_FORMAT,
    version: NOTIFICATIONS_VERSION,
    seq: maxSeq,
    notifications: trimmed,
  };
}

function generateNotificationId(): string {
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `ntf-${stamp}-${rand}`;
}

export function applyPostNotification(
  doc: NotificationsDocument,
  input: PostNotificationInput,
): { doc: NotificationsDocument; notification: NogginNotification } {
  const nogginUri = cleanSingleLine(input?.nogginUri);
  const collaboratorId = cleanSingleLine(input?.collaboratorId);
  const summary = cleanSingleLine(input?.summary);
  if (!nogginUri) throw new Error('notification nogginUri is required');
  if (!collaboratorId) throw new Error('notification collaboratorId is required');
  if (!summary && input?.kind !== 'running') throw new Error('notification summary is required');

  const kind: NogginNotificationKind | undefined = input.kind === 'running' ? 'running' : undefined;
  const itemKey = cleanSingleLine(input.itemKey) || undefined;
  const collaboratorName = cleanSingleLine(input.collaboratorName) || undefined;
  const sessionLink = cleanSingleLine(input.sessionLink) || undefined;
  const isNestedSession = typeof input.isNestedSession === 'boolean' ? input.isNestedSession : undefined;
  const run = kind === 'running' ? cleanRun(input.run) : undefined;
  const body = cleanMultiline(input.body);
  const choices = kind === 'running' ? undefined : normalizeChoices(input.choices);
  const allowReply = kind === 'running' ? false : (input.allowReply === false ? false : true);
  const replace = input.replace !== false;

  const now = new Date().toISOString();
  const nextSeq = doc.seq + 1;
  const scope = { nogginUri, itemKey, collaboratorId };

  // A running card and a notification are separate facts (the chat is working;
  // it needs the user), so neither ever replaces the other.
  const existing = kind === undefined && replace
    ? doc.notifications.find((n) => n.kind !== 'running' && isSameNotificationScope(n, scope))
    : undefined;
  const working = (n: NogginNotification) => n.kind === 'running'
    && n.run?.phase !== 'starting'
    && n.collaboratorId === collaboratorId;
  const existingId = existing?.id;
  const existingCreatedAt = existing?.createdAt;
  // The skill names the card for the whole exchange, so carry it over.
  const skillName = cleanSingleLine(input.skillName)
    || (kind === undefined
      ? doc.notifications.find((n) => working(n) && isSameNotificationScope(n, scope))?.skillName ?? existing?.skillName
      : undefined);
  const kept = doc.notifications.filter((n) => n !== existing);

  const notification: NogginNotification = {
    id: existingId ?? generateNotificationId(),
    seq: nextSeq,
    ...(kind ? { kind } : {}),
    nogginUri,
    ...(itemKey ? { itemKey } : {}),
    collaboratorId,
    ...(collaboratorName ? { collaboratorName } : {}),
    ...(sessionLink ? { sessionLink } : {}),
    ...(isNestedSession !== undefined ? { isNestedSession } : {}),
    ...(skillName ? { skillName } : {}),
    summary,
    ...(run ? { run } : {}),
    ...(body ? { body } : {}),
    ...(choices ? { choices } : {}),
    allowReply,
    createdAt: existingCreatedAt ?? now,
    updatedAt: now,
  };

  kept.push(notification);
  const trimmed = kept.length > MAX_STORED_NOTIFICATIONS
    ? kept.slice(kept.length - MAX_STORED_NOTIFICATIONS)
    : kept;

  return {
    doc: {
      format: NOTIFICATIONS_FORMAT,
      version: NOTIFICATIONS_VERSION,
      seq: nextSeq,
      notifications: trimmed,
    },
    notification,
  };
}

export function applyDismissNotifications(
  doc: NotificationsDocument,
  input: DismissNotificationInput,
): { doc: NotificationsDocument; dismissedIds: string[] } {
  const id = cleanSingleLine(input?.id) || undefined;
  const expectedSeq = typeof input?.expectedSeq === 'number' && Number.isInteger(input.expectedSeq) && input.expectedSeq >= 0
    ? input.expectedSeq
    : undefined;
  const hasIdsParam = input?.ids !== undefined;
  const idSet = Array.isArray(input?.ids)
    ? new Set(input.ids.map((v) => cleanSingleLine(v)).filter(Boolean))
    : undefined;
  if (hasIdsParam && (!idSet || idSet.size === 0)) {
    return { doc, dismissedIds: [] };
  }
  const hasEntriesParam = input?.entries !== undefined;
  let entrySeqMap: Map<string, number> | undefined;
  if (Array.isArray(input?.entries)) {
    entrySeqMap = new Map();
    for (const entry of input.entries) {
      const eid = cleanSingleLine(entry?.id);
      if (!eid) continue;
      if (typeof entry?.seq === 'number' && Number.isInteger(entry.seq) && entry.seq >= 0) {
        entrySeqMap.set(eid, entry.seq);
      }
    }
  }
  if (hasEntriesParam && (!entrySeqMap || entrySeqMap.size === 0)) {
    return { doc, dismissedIds: [] };
  }
  const kind: NogginNotificationKind | undefined =
    input?.kind === 'running' || input?.kind === 'notification' ? input.kind : undefined;
  const uriKey = input?.nogginUri ? normalizeNotificationUri(input.nogginUri) : undefined;
  const collaboratorId = cleanSingleLine(input?.collaboratorId) || undefined;
  const hasItemFilter = input?.itemKey !== undefined;
  const itemKey = typeof input?.itemKey === 'string' ? cleanSingleLine(input.itemKey) : '';

  if (!id && !(idSet && idSet.size > 0) && !(entrySeqMap && entrySeqMap.size > 0) && !uriKey && !collaboratorId && !kind) {
    return { doc, dismissedIds: [] };
  }

  const dismissedIds: string[] = [];
  const kept: NogginNotification[] = [];

  for (const n of doc.notifications) {
    let matches = true;
    const entryKind: NogginNotificationKind = n.kind === 'running' ? 'running' : 'notification';
    if (id && n.id !== id) matches = false;
    if (expectedSeq !== undefined && n.seq !== expectedSeq) matches = false;
    if (idSet && !idSet.has(n.id)) matches = false;
    if (entrySeqMap && entrySeqMap.get(n.id) !== n.seq) matches = false;
    if (kind && entryKind !== kind) matches = false;
    if (uriKey && normalizeNotificationUri(n.nogginUri) !== uriKey) matches = false;
    if (collaboratorId && n.collaboratorId !== collaboratorId) matches = false;
    if (hasItemFilter && (n.itemKey ?? '') !== itemKey) matches = false;
    if (matches) dismissedIds.push(n.id);
    else kept.push(n);
  }

  if (dismissedIds.length === 0) {
    return { doc, dismissedIds: [] };
  }

  return {
    doc: {
      format: NOTIFICATIONS_FORMAT,
      version: NOTIFICATIONS_VERSION,
      seq: doc.seq + 1,
      notifications: kept,
    },
    dismissedIds,
  };
}

export function applyPatchNotificationIdentity(
  doc: NotificationsDocument,
  input: PatchNotificationIdentityInput,
): { doc: NotificationsDocument; updatedIds: string[] } {
  const matchSet = new Set(
    (Array.isArray(input?.matchCollaboratorIds) ? input.matchCollaboratorIds : [])
      .map((v) => cleanSingleLine(v))
      .filter(Boolean),
  );
  if (matchSet.size === 0) return { doc, updatedIds: [] };

  const nextCollabId = cleanSingleLine(input?.collaboratorId) || undefined;
  const nextCollabName = cleanSingleLine(input?.collaboratorName) || undefined;
  const nextSessionLink = cleanSingleLine(input?.sessionLink) || undefined;
  const nextIsNested = typeof input?.isNestedSession === 'boolean' ? input.isNestedSession : undefined;
  if (!nextCollabId && !nextCollabName && !nextSessionLink && nextIsNested === undefined) {
    return { doc, updatedIds: [] };
  }

  let seq = doc.seq;
  const updatedIds: string[] = [];
  const nextList: NogginNotification[] = [];

  for (const n of doc.notifications) {
    if (!matchSet.has(n.collaboratorId)) {
      nextList.push(n);
      continue;
    }
    const patchCollabId = nextCollabId && n.collaboratorId !== nextCollabId ? nextCollabId : undefined;
    const patchCollabName = nextCollabName && !n.collaboratorName ? nextCollabName : undefined;
    const patchLink = nextSessionLink && !n.sessionLink ? nextSessionLink : undefined;
    const patchNested = nextIsNested !== undefined && n.isNestedSession === undefined ? nextIsNested : undefined;
    if (!patchCollabId && !patchCollabName && !patchLink && patchNested === undefined) {
      nextList.push(n);
      continue;
    }
    seq += 1;
    updatedIds.push(n.id);
    nextList.push({
      ...n,
      seq,
      ...(patchCollabId ? { collaboratorId: patchCollabId } : {}),
      ...(patchCollabName ? { collaboratorName: patchCollabName } : {}),
      ...(patchLink ? { sessionLink: patchLink } : {}),
      ...(patchNested !== undefined ? { isNestedSession: patchNested } : {}),
    });
  }

  if (updatedIds.length === 0) return { doc, updatedIds: [] };
  return {
    doc: {
      format: NOTIFICATIONS_FORMAT,
      version: NOTIFICATIONS_VERSION,
      seq,
      notifications: nextList,
    },
    updatedIds,
  };
}

function latestHistoryTimestampMs(
  history: readonly NotificationItemHistoryEntry[] | undefined,
  predicate: (entry: NotificationItemHistoryEntry) => boolean,
): number {
  if (!Array.isArray(history)) return Number.NaN;
  let latest = Number.NaN;
  for (const entry of history) {
    if (!entry || !predicate(entry)) continue;
    const ms = typeof entry.timestamp === 'string' ? Date.parse(entry.timestamp) : Number.NaN;
    if (Number.isFinite(ms) && (!Number.isFinite(latest) || ms > latest)) {
      latest = ms;
    }
  }
  return latest;
}

/**
 * Identify pending item-linked notifications for `nogginUri` that are stale
 * relative to `items`:
 * - Deleted items (`itemKey` missing from non-link items): stale for both
 *   `'notification'` and `'running'`.
 * - Closed (`status === 'done'`) or archived (`archived === true`) items:
 *   stale for `'notification'` only when the item transitioned in the current
 *   change event (`justClosedKeys` / `justArchivedKeys`) or its latest
 *   close/archive timestamp is strictly newer than `notification.updatedAt`
 *   (preserving post-close wrap-up notifications and `'running'` indicators).
 */
export function findStaleItemNotificationIds(
  notifications: readonly NogginNotification[],
  nogginUri: string,
  items: readonly NotificationItemState[],
  opts?: FindStaleItemNotificationsOptions,
): string[] {
  const targetUriKey = normalizeNotificationUri(nogginUri);
  if (!targetUriKey || notifications.length === 0) return [];

  const byKey = new Map<string, NotificationItemState>();
  for (const item of items) {
    if (!item || item.linkTo || !item.key) continue;
    byKey.set(item.key, item);
  }

  const staleIds: string[] = [];
  for (const n of notifications) {
    if (!n.itemKey) continue;
    if (normalizeNotificationUri(n.nogginUri) !== targetUriKey) continue;

    const item = byKey.get(n.itemKey);
    if (!item) {
      staleIds.push(n.id);
      continue;
    }
    if (n.kind === 'running') continue;

    const notifMs = Date.parse(n.updatedAt || n.createdAt);
    if (item.archived === true) {
      if (opts?.justArchivedKeys?.has(n.itemKey)) {
        staleIds.push(n.id);
        continue;
      }
      let archivedMs = latestHistoryTimestampMs(
        item.history,
        (h) => h.kind === 'archived' && h.archived === true,
      );
      if (!Number.isFinite(archivedMs) && item.lastChangedAt) {
        archivedMs = Date.parse(item.lastChangedAt);
      }
      if (Number.isFinite(archivedMs) && Number.isFinite(notifMs) && archivedMs > notifMs) {
        staleIds.push(n.id);
        continue;
      }
    }

    if (item.status === 'done') {
      // Preserve session-only archive retry cards when the item transitions to done;
      // they clear once the originating session itself is archived or dismissed.
      const isArchiveRetryOnly = Array.isArray(n.choices)
        && n.choices.length > 0
        && n.choices.every((c) => c.action === 'archive_session');
      if (isArchiveRetryOnly) continue;
      if (opts?.justClosedKeys?.has(n.itemKey)) {
        staleIds.push(n.id);
        continue;
      }
      let closedMs = latestHistoryTimestampMs(
        item.history,
        (h) => h.kind === 'status' && h.to === 'done',
      );
      if (!Number.isFinite(closedMs) && item.lastChangedAt) {
        closedMs = Date.parse(item.lastChangedAt);
      }
      if (Number.isFinite(closedMs) && Number.isFinite(notifMs) && closedMs > notifMs) {
        staleIds.push(n.id);
      }
    }
  }
  return staleIds;
}

/** Dismiss all stale item-linked notifications for `nogginUri` in one seq-guarded batch write. */
export async function reconcileStaleItemNotifications(
  store: Pick<NotificationStore, 'list' | 'dismiss'>,
  nogginUri: string,
  items: readonly NotificationItemState[],
  opts?: FindStaleItemNotificationsOptions,
): Promise<{ dismissedIds: string[] }> {
  const current = store.list({ nogginUri });
  const ids = new Set(findStaleItemNotificationIds(current, nogginUri, items, opts));
  if (ids.size === 0) return { dismissedIds: [] };
  const entries = current
    .filter((n) => ids.has(n.id))
    .map((n) => ({ id: n.id, seq: n.seq }));
  return store.dismiss({ entries });
}

export function filterNotifications(
  notifications: readonly NogginNotification[],
  filter?: ListNotificationsFilter,
): NogginNotification[] {
  if (!filter) return [...notifications];
  const uriKey = filter.nogginUri ? normalizeNotificationUri(filter.nogginUri) : undefined;
  const collab = cleanSingleLine(filter.collaboratorId) || undefined;
  const itemKey = filter.itemKey !== undefined ? cleanSingleLine(filter.itemKey) : undefined;
  return notifications.filter((n) => {
    if (uriKey && normalizeNotificationUri(n.nogginUri) !== uriKey) return false;
    if (collab && n.collaboratorId !== collab) return false;
    if (itemKey !== undefined && (n.itemKey ?? '') !== itemKey) return false;
    return true;
  });
}

/** @public In-memory NotificationStore for tests and ephemeral hosts. */
export function createMemoryNotificationStore(
  initial: readonly NogginNotification[] = [],
): NotificationStore {
  let doc = sanitizeNotificationsDocument({
    format: NOTIFICATIONS_FORMAT,
    version: NOTIFICATIONS_VERSION,
    seq: initial.reduce((m, n) => Math.max(m, n.seq ?? 0), 0),
    notifications: initial,
  });
  let queue: Promise<unknown> = Promise.resolve();
  const listeners = new Set<(notifications: readonly NogginNotification[]) => void>();

  const emit = () => {
    const snap = [...doc.notifications];
    for (const fn of [...listeners]) {
      try { fn(snap); } catch { /* listener error shouldn't break emit */ }
    }
  };

  const enqueue = <T>(task: () => T | Promise<T>): Promise<T> => {
    const next = queue.then(() => task());
    queue = next.catch(() => {});
    return next;
  };

  return {
    list(filter) {
      return filterNotifications(doc.notifications, filter);
    },
    get(id) {
      return doc.notifications.find((n) => n.id === id) ?? null;
    },
    post(input) {
      return enqueue(() => {
        const res = applyPostNotification(doc, input);
        if (res.doc !== doc) {
          doc = res.doc;
          emit();
        }
        return res.notification;
      });
    },
    dismiss(input) {
      return enqueue(() => {
        const res = applyDismissNotifications(doc, input);
        if (res.dismissedIds.length > 0) {
          doc = res.doc;
          emit();
        }
        return { dismissedIds: res.dismissedIds };
      });
    },
    patchIdentity(input) {
      return enqueue(() => {
        const res = applyPatchNotificationIdentity(doc, input);
        if (res.updatedIds.length > 0) {
          doc = res.doc;
          emit();
        }
        return { updatedIds: res.updatedIds };
      });
    },
    mutate(change) {
      return enqueue(() => {
        const res = change(doc);
        if (res.doc !== doc) {
          doc = res.doc;
          emit();
        }
        return res.result;
      });
    },
    onDidChange(listener) {
      listeners.add(listener);
      return { dispose: () => { listeners.delete(listener); } };
    },
    dispose() {
      listeners.clear();
    },
  };
}
