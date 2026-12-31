// Platform-neutral collaborator-linked notifications model, validation,
// host interface (`NotificationStore`), and in-memory implementation.
//
// Notifications live in local machine-wide state (never in `.noggin.yaml`).
// Hosts inject a `NotificationStore` (typically `openStateDb().cards` from
// `@noggin/settings/state-db`, or a custom host backend).

import { isNogginUri, nogginSettingsKey } from './normalize.ts';

export const NOTIFICATIONS_FORMAT = 'noggin-notifications';
export const NOTIFICATIONS_VERSION = 1;
export const MAX_STORED_NOTIFICATIONS = 200;
export const MAX_NOTIFICATION_CHOICES = 6;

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

/**
 * @public The label and default description of each action other than `'reply'`. The label can't be overridden, so a button that closes or archives always reads the same.
 * `mainChatDescription` replaces the description when a main chat sent the notification, unless it's known to have no chats nested under it.
 */
export const BUILT_IN_NOTIFICATION_ACTIONS: Readonly<Record<
  Exclude<NogginNotificationActionKind, 'reply'>,
  { readonly label: string; readonly description: string; readonly mainChatDescription?: string }
>> = {
  close_item: {
    label: 'Done',
    description: 'Mark this item done',
  },
  archive_session: {
    label: 'Archive',
    description: 'Archive the chat that sent this',
    mainChatDescription: 'Archive the chat that sent this, and any chats nested under it',
  },
  close_and_archive: {
    label: 'Done & Archive',
    description: 'Mark this item done, then archive the chat that sent this',
    mainChatDescription: 'Mark this item done, then archive the chat that sent this and any chats nested under it',
  },
};

/** @public One clickable action/reply choice attached to a notification. */
export interface NogginNotificationChoice {
  readonly id: string;
  readonly label: string;
  /** What clicking it does, shown as its tooltip. Without one, a built-in action shows its default. */
  readonly description?: string;
  readonly action: NogginNotificationActionKind;
  /** Optional custom reply text sent to the originating session when `action === 'reply'`. */
  readonly reply?: string;
  /** Marks the single recommended choice surfaced on the collapsed 1-row bar. */
  readonly primary?: boolean;
}

/** @public What kind of answer a question takes. All but `'text'` also accept the user's own words. */
export type NogginNotificationFieldType = 'select' | 'multiselect' | 'boolean' | 'text' | 'number';

/** @public One answer. A `'multiselect'` field's is a list. */
export type NogginNotificationValue = string | number | boolean | readonly string[];

/** @public A suggested answer to a `'select'` or `'multiselect'` question. */
export interface NogginNotificationFieldOption {
  readonly value: string;
  /** Shown instead of `value`. */
  readonly label?: string;
  readonly description?: string;
}

/** @public One question in a notification. None has to be answered. */
export interface NogginNotificationField {
  /** Names the answer. Unique within the notification. */
  readonly name: string;
  readonly type: NogginNotificationFieldType;
  /** Shown instead of `name`. */
  readonly label?: string;
  readonly description?: string;
  /** `'select'` and `'multiselect'` only, which need at least one. */
  readonly options?: readonly NogginNotificationFieldOption[];
  /** Filled in to begin with. */
  readonly default?: NogginNotificationValue;
}

/** @public What the user answered a notification with. */
export interface NogginNotificationAnswer {
  /** By field name, without the ones left unanswered. */
  readonly values?: Readonly<Record<string, NogginNotificationValue>>;
  /** What the user typed besides, or a `'reply'` choice's text. */
  readonly text?: string;
  /** The user clicked this choice instead of replying. */
  readonly action?: Exclude<NogginNotificationActionKind, 'reply'>;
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
  /** When the agent last said how the work is going. */
  readonly statusAt?: string;
  /** When the chat got to this request, which can be long after it was sent. */
  readonly pickedUpAt?: string;
}

/** @public A request that's over, as far as anyone can tell, without its chat having posted a result. */
export interface NogginEndedRequest {
  /** Its running card's id. With the rest, enough to bring that card back if the chat turns out to be on it after all. */
  readonly id: string;
  readonly startedAt: string;
  readonly status?: string;
  readonly run: NogginRunState;
  readonly endedAt: string;
  /** What to tell the user about it. */
  readonly summary: string;
  /** What the chat last said, or the error. */
  readonly body?: string;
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
  /** The chat was started to run `skillName`. It's saved on the noggin as soon as it exists. */
  readonly startedForSkill?: boolean;
  /** Single-line summary shown on the collapsed notification bar. On a `'running'` card, an optional progress line ('' for none). */
  readonly summary: string;
  /** `'running'` cards only. */
  readonly run?: NogginRunState;
  /** The chat's latest request here ended without a result of its own. */
  readonly ended?: NogginEndedRequest;
  /** The chat didn't post this: it only says what `ended` does. */
  readonly automatic?: boolean;
  /** Optional Markdown detail shown when the notification card is expanded. */
  readonly body?: string;
  readonly choices?: readonly NogginNotificationChoice[];
  readonly fields?: readonly NogginNotificationField[];
  /** The conversation with a tool call that's waiting for the answer (see questions.ts). Without one, the answer is sent to the chat as a message. */
  readonly wait?: string;
  /** The answer, until the call that's waiting for it takes it. */
  readonly answer?: NogginNotificationAnswer;
  /** Whether to show a freeform reply box in the expanded card (default true). */
  readonly allowReply: boolean;
  /** TEMPORARY (vscode#351856): VS Code would refuse an answer given from the chat that's looking. Never saved. See copilot/refused-replies.mjs. */
  readonly replyRefused?: boolean;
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
  readonly startedForSkill?: boolean;
  /** Required, except on a `'running'` card. */
  readonly summary?: string;
  readonly run?: NogginRunState;
  readonly body?: string;
  /** At most `MAX_NOTIFICATION_CHOICES`; posting more is an error. */
  readonly choices?: readonly {
    readonly id?: string;
    /** Required for `'reply'`, and ignored for the other actions, which have fixed labels. */
    readonly label?: string;
    readonly description?: string;
    readonly action?: NogginNotificationActionKind;
    readonly reply?: string;
    readonly primary?: boolean;
  }[];
  readonly fields?: readonly NogginNotificationField[];
  /** The conversation whose tool call is going to wait for the answer. */
  readonly wait?: string;
  readonly allowReply?: boolean;
  /** Replace any earlier pending notification from the same collaborator for `(nogginUri, itemKey)`. Default: true. `'running'` cards are never replaced: each stands for one request. Neither are ones a call is waiting on, nor do those replace others. */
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
  /** Leave the ones a call is waiting on. */
  readonly keepWaiting?: boolean;
}

/** @public Input for updating which chat notifications are from. The id and name replace what's there; the rest only fills gaps. */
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

function choiceAction(rec: Record<string, unknown>): NogginNotificationActionKind {
  const action = (typeof rec.action === 'string' ? rec.action.trim() : 'reply') as NogginNotificationActionKind;
  return VALID_ACTIONS.has(action) ? action : 'reply';
}

/** Refuses choices that `normalizeChoices` would drop, so whoever is posting them finds out. */
function checkPostedChoices(raw: unknown): void {
  if (!Array.isArray(raw)) return;
  if (raw.length > MAX_NOTIFICATION_CHOICES) {
    throw new Error(`a notification can have at most ${MAX_NOTIFICATION_CHOICES} choices, but this one has ${raw.length}. Nothing was posted: post it again with ${MAX_NOTIFICATION_CHOICES} or fewer`);
  }
  raw.forEach((entry, i) => {
    const rec = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    if (choiceAction(rec) === 'reply' && !cleanSingleLine(rec.label)) {
      throw new Error(`choice ${i + 1} is a reply, so it needs a \`label\`. Nothing was posted`);
    }
  });
}

function normalizeChoices(raw: unknown): NogginNotificationChoice[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: NogginNotificationChoice[] = [];
  let sawPrimary = false;
  for (let i = 0; i < raw.length && out.length < MAX_NOTIFICATION_CHOICES; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const action = choiceAction(rec);
    const label = action === 'reply' ? cleanSingleLine(rec.label) : BUILT_IN_NOTIFICATION_ACTIONS[action].label;
    if (!label) continue;
    const description = cleanMultiline(rec.description);
    const id = cleanSingleLine(rec.id) || `c-${out.length + 1}`;
    const reply = action === 'reply' ? cleanMultiline(rec.reply) : undefined;
    const primary = rec.primary === true && !sawPrimary;
    if (primary) sawPrimary = true;
    out.push({
      id,
      label,
      ...(description ? { description } : {}),
      action,
      ...(reply ? { reply } : {}),
      ...(primary ? { primary: true } : {}),
    });
  }
  return out.length > 0 ? out : undefined;
}

const FIELD_TYPES = new Set<unknown>(['select', 'multiselect', 'boolean', 'text', 'number'] satisfies NogginNotificationFieldType[]);
const hasOptions = (type: unknown) => type === 'select' || type === 'multiselect';
const asRecord = (raw: unknown) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;

function cleanValue(raw: unknown): NogginNotificationValue | undefined {
  if (typeof raw === 'string' || typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
  return Array.isArray(raw) ? raw.filter((v) => typeof v === 'string') : undefined;
}

function cleanOptions(raw: unknown): NogginNotificationFieldOption[] {
  const out = new Map<string, NogginNotificationFieldOption>();
  for (const entry of Array.isArray(raw) ? raw : []) {
    const { value, label: rawLabel, description: rawDescription } = asRecord(entry);
    if (typeof value !== 'string' || out.has(value)) continue;
    const label = cleanSingleLine(rawLabel);
    const description = cleanMultiline(rawDescription);
    out.set(value, { value, ...(label ? { label } : {}), ...(description ? { description } : {}) });
  }
  return [...out.values()];
}

/** Refuses fields that `cleanFields` would drop, so whoever is posting them finds out. */
function checkPostedFields(raw: unknown): void {
  if (raw === undefined) return;
  if (!Array.isArray(raw)) throw new Error('`fields` must be a list. Nothing was posted');
  const names = new Set<unknown>();
  raw.forEach((entry, i) => {
    const { name, type, options } = asRecord(entry);
    const fail = (why: string) => { throw new Error(`field ${i + 1} ${why}. Nothing was posted`); };
    if (typeof name !== 'string' || !name) fail('needs a `name`');
    if (names.has(name)) fail(`has the same \`name\` as another ("${name}")`);
    names.add(name);
    if (!FIELD_TYPES.has(type)) fail(`needs a \`type\`: ${[...FIELD_TYPES].join(', ')}`);
    if (hasOptions(type) && cleanOptions(options).length === 0) fail(`is a ${type}, so it needs \`options\`, each with a \`value\``);
  });
}

function cleanFields(raw: unknown): NogginNotificationField[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = new Map<string, NogginNotificationField>();
  for (const entry of raw) {
    const rec = asRecord(entry);
    const { name, type } = rec;
    if (typeof name !== 'string' || !name || out.has(name) || !FIELD_TYPES.has(type)) continue;
    const options = hasOptions(type) ? cleanOptions(rec.options) : undefined;
    if (options?.length === 0) continue;
    const label = cleanSingleLine(rec.label);
    const description = cleanMultiline(rec.description);
    const value = cleanValue(rec.default);
    out.set(name, {
      name,
      type: type as NogginNotificationFieldType,
      ...(label ? { label } : {}),
      ...(description ? { description } : {}),
      ...(options ? { options } : {}),
      ...(value !== undefined ? { default: value } : {}),
    });
  }
  return out.size > 0 ? [...out.values()] : undefined;
}

/** An answer, however it arrived. Undefined when there's nothing usable in it. */
export function cleanNotificationAnswer(raw: unknown): NogginNotificationAnswer | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const values = rec.values && typeof rec.values === 'object'
    ? Object.fromEntries(Object.entries(rec.values).flatMap(([name, v]) => {
      const value = cleanValue(v);
      return value === undefined ? [] : [[name, value]];
    }))
    : undefined;
  const text = cleanMultiline(rec.text);
  const action = typeof rec.action === 'string' && rec.action !== 'reply' && VALID_ACTIONS.has(rec.action as NogginNotificationActionKind)
    ? rec.action as NogginNotificationAnswer['action']
    : undefined;
  if (!values && !text && !action) return undefined;
  return { ...(values ? { values } : {}), ...(text ? { text } : {}), ...(action ? { action } : {}) };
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
    ...(typeof rec.statusAt === 'string' && rec.statusAt ? { statusAt: rec.statusAt } : {}),
    ...(typeof rec.pickedUpAt === 'string' && rec.pickedUpAt ? { pickedUpAt: rec.pickedUpAt } : {}),
  };
}

function cleanEnded(raw: unknown): NogginEndedRequest | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const [id, startedAt, endedAt, summary, status] = [rec.id, rec.startedAt, rec.endedAt, rec.summary, rec.status].map(cleanSingleLine);
  const run = cleanRun(rec.run);
  const body = cleanMultiline(rec.body);
  if (!id || !startedAt || !endedAt || !summary || !run) return undefined;
  return { id, startedAt, ...(status ? { status } : {}), run, endedAt, summary, ...(body ? { body } : {}) };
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
  const ended = kind === 'running' ? undefined : cleanEnded(rec.ended);
  const fields = kind === 'running' ? undefined : cleanFields(rec.fields);
  const wait = kind === 'running' ? undefined : cleanSingleLine(rec.wait) || undefined;
  const answer = wait ? cleanNotificationAnswer(rec.answer) : undefined;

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
    ...(skillName && rec.startedForSkill === true ? { startedForSkill: true } : {}),
    summary,
    ...(run ? { run } : {}),
    ...(ended ? { ended } : {}),
    ...(ended && rec.automatic === true ? { automatic: true } : {}),
    ...(body ? { body } : {}),
    ...(choices ? { choices } : {}),
    ...(fields ? { fields } : {}),
    ...(wait ? { wait } : {}),
    ...(answer ? { answer } : {}),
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
  if (!isNogginUri(nogginUri)) throw new Error(`notification nogginUri has to be a URI, not '${nogginUri}'`);
  if (!collaboratorId) throw new Error('notification collaboratorId is required');
  if (!summary && input?.kind !== 'running') throw new Error('notification summary is required');
  checkPostedChoices(input.choices);
  checkPostedFields(input.fields);

  const kind: NogginNotificationKind | undefined = input.kind === 'running' ? 'running' : undefined;
  const itemKey = cleanSingleLine(input.itemKey) || undefined;
  const collaboratorName = cleanSingleLine(input.collaboratorName) || undefined;
  const sessionLink = cleanSingleLine(input.sessionLink) || undefined;
  const isNestedSession = typeof input.isNestedSession === 'boolean' ? input.isNestedSession : undefined;
  const run = kind === 'running' ? cleanRun(input.run) : undefined;
  const body = cleanMultiline(input.body);
  const choices = kind === 'running' ? undefined : normalizeChoices(input.choices);
  const allowReply = kind === 'running' ? false : (input.allowReply === false ? false : true);
  const fields = kind === 'running' ? undefined : cleanFields(input.fields);
  const wait = kind === 'running' ? undefined : cleanSingleLine(input.wait) || undefined;
  const replace = input.replace !== false && !wait;

  const now = new Date().toISOString();
  const nextSeq = doc.seq + 1;
  const scope = { nogginUri, itemKey, collaboratorId };

  // A running card and a notification are separate facts (the chat is working;
  // it needs the user), so neither ever replaces the other.
  const existing = kind === undefined && replace
    ? doc.notifications.find((n) => n.kind !== 'running' && !n.wait && isSameNotificationScope(n, scope))
    : undefined;
  const working = (n: NogginNotification) => n.kind === 'running'
    && n.run?.phase !== 'starting'
    && n.collaboratorId === collaboratorId;
  const existingId = existing?.id;
  const existingCreatedAt = existing?.createdAt;
  // The skill names the card for the whole exchange, so carry it over.
  const source = kind === undefined
    ? [doc.notifications.find((n) => working(n) && isSameNotificationScope(n, scope)), existing].find((n) => n?.skillName)
    : undefined;
  const skillName = cleanSingleLine(input.skillName) || source?.skillName;
  const startedForSkill = Boolean(skillName)
    && (input.startedForSkill === true || (source?.startedForSkill === true && source.skillName === skillName));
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
    ...(startedForSkill ? { startedForSkill } : {}),
    summary,
    ...(run ? { run } : {}),
    ...(body ? { body } : {}),
    ...(choices ? { choices } : {}),
    ...(fields ? { fields } : {}),
    ...(wait ? { wait } : {}),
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
    if (input?.keepWaiting && n.wait) matches = false;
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
    const patchCollabName = nextCollabName && n.collaboratorName !== nextCollabName ? nextCollabName : undefined;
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
