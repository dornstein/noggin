// RemoteNoggin — the client side of a noggin-rpc connection.
//
// Wraps an `RpcClient` so callers can drive verbs on a remote noggin
// with the same shape as an in-process one. Implements the engine's
// {@link Noggin} interface — UI components and gestures take a
// `Noggin` and never know whether it lives locally or behind a wire.
//
// Two pillars:
//
//   1. Verb dispatch       → calls send `verb.X` RPC requests.
//                           Replies (CurrentTreeView / DeleteResult)
//                           are returned to the caller.
//
//   2. Optimistic apply    → every verb is also run locally against a
//                           held memory noggin BEFORE the RPC fires.
//                           The cached snapshot updates immediately
//                           and `onDidChange` fires; the UI re-renders
//                           with no round-trip latency. When the
//                           server's authoritative `noggin.changed`
//                           notification lands, the local memory
//                           noggin is re-seeded from the server's
//                           snapshot and any pending ops are replayed
//                           on top. Errors and cancels roll the
//                           prediction back.
//
// The optimistic engine is the real engine — we use a memory noggin
// from `@noggin/engine` so predictions are guaranteed equivalent to
// what the server would compute. No separate "prediction" code path.
//
// Lifecycle:
//
//   const rn = await openRemoteNoggin({ client, location });
//   //  ↑ sends noggin.open + noggin.subscribe under the hood
//
//   rn.onDidChange((changes) => /* re-render */);
//   await rn.add({ title: 'x' });
//
//   await rn.dispose();
//   //  ↑ sends noggin.unsubscribe + noggin.close

import type {
  AddOptions,
  AddResult,
  CancelOptions,
  ChangeEvent,
  Collaborator,
  CurrentTreeView,
  DeleteOptions,
  DeleteResult,
  RestoreOptions,
  RestoreResult,
  Disposable,
  DoneOptions,
  EditOptions,
  Entry,
  HistoryEntry,
  InstructionsOptions,
  InstructionsResult,
  SetSkillOptions,
  SetSkillResult,
  DeleteSkillOptions,
  DeleteSkillResult,
  TitleOptions,
  TitleResult,
  Item,
  ItemKey,
  ItemPath,
  LinkOptions,
  MoveOptions,
  Noggin,
  NogginDocument,
  NogginStore,
  NoteOptions,
  ArchiveCollaboratorOptions,
  ArchiveCollaboratorResult,
  SetCollaboratorAppearanceOptions,
  SetCollaboratorAppearanceResult,
  ReplaceCollaboratorOptions,
  ReplaceCollaboratorResult,
  ShowOptions,
  VerbContext,
} from '@noggin/engine';
import {
  diffDocuments,
  isLink,
  newKey,
  NogginError,
  verbs as engineVerbs,
} from '@noggin/engine';
import { skillsEqual, type NogginSkill } from '@noggin/engine/skills';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import type { PersonSettingRecord } from '@noggin/settings';

import type { RpcClient } from './client.ts';
import { NogginRpcError } from './errors.ts';
import type {
  IdentityCurrentResponse,
  NogginChangedNotification,
  NogginErroredNotification,
  SessionId,
  SettingsChangedNotification,
  SubscriptionId,
} from './protocol.ts';

// Verb names this client dispatches over the wire. `show` is excluded
// (read-only and not a UI gesture); `copy` is excluded (two-noggin op
// not modelled in the protocol). Anything in this list is also a method
// on `Noggin` and on the local memory noggin so optimistic replay works.
type RemoteVerb =
  | 'add' | 'move' | 'done' | 'edit' | 'note' | 'delete' | 'restore' | 'link' | 'setTitle' | 'setInstructions' | 'setSkill' | 'deleteSkill' | 'archiveCollaborator' | 'setCollaboratorAppearance' | 'replaceCollaborator';

const REMOTE_VERBS = [
  'add', 'move', 'done', 'edit', 'note', 'delete', 'restore', 'link', 'setTitle', 'setInstructions', 'setSkill', 'deleteSkill', 'archiveCollaborator', 'setCollaboratorAppearance', 'replaceCollaborator',
] as const satisfies readonly RemoteVerb[];

/** Internal record of an op the client predicted but hasn't yet seen confirmed. */
interface PendingOp {
  readonly id: number;
  readonly verb: RemoteVerb;
  readonly opts: unknown;
  /** Keys of the items it makes. The server is sent them, and replays reuse
   *  them, so an item that's already on the screen never changes its key. */
  readonly newKeys: ItemKey[];
}

/**
 * @public
 * Options for {@link RemoteNoggin}. Most callers should use
 * {@link openRemoteNoggin} instead, which handles `noggin.open` +
 * `noggin.subscribe` for you.
 */
export interface RemoteNogginOptions {
  client: RpcClient;
  sessionId: SessionId;
  subscriptionId: SubscriptionId;
  /** Initial document; usually the snapshot returned by `noggin.open`. */
  initialSnapshot: NogginDocument;
  /** Canonical URI the server-side provider resolved. Surfaced as
   *  the `location` accessor to match the engine's `Noggin`
   *  interface. */
  location: string;
  /** Human-readable label (mirrors the engine's `describe()`). Optional;
   *  falls back to the location used to open the noggin. */
  describe?: string;
  /** Whether the server-side provider declared this noggin read-only.
   *  Default `false`. When true, `verb.*` calls will reject with
   *  `code: 'read-only'`; UIs should gate mutation affordances. */
  readOnly?: boolean;
  /** Where a person can look at what's stored, if anywhere. */
  sourceUri?: string;
  /** Who is making the changes, recorded on the items each verb changes.
   *  Fills in `by` on every verb call that doesn't pass its own. Leave it
   *  out for the person using the app: the server knows which of their IDs
   *  they chose for this noggin. */
  by?: string;
}

/**
 * @public
 * Client-side handle for a noggin running behind a noggin-rpc server.
 * Implements the engine's {@link Noggin} interface so UI components and
 * gestures consume it identically to an in-process noggin. Predictions
 * are applied locally so gestures feel sync; the server's authoritative
 * state is reconciled in via `noggin.changed`.
 *
 * Does NOT implement {@link NogginStore}: `apply(ops)` requires
 * locally-constructed atomic ops against current state, which the wire
 * protocol doesn't model. Use the bound verb methods instead.
 */
export class RemoteNoggin implements Noggin {
  private readonly client: RpcClient;
  private readonly sessionId: SessionId;
  private readonly subscriptionId: SubscriptionId;
  private readonly describeLabel: string;
  private readonly by: string | undefined;
  /** Who the person is, once asked. Forgotten when they change it. */
  private person: Promise<PersonSettingRecord | null> | undefined;

  /** Canonical URI the server-side provider resolved. Mirrors
   *  {@link Noggin.location}. */
  readonly location: string;

  /** Whether the server-side provider declared this noggin
   *  read-only. Mirrors {@link Noggin.readOnly}. */
  readonly readOnly: boolean;

  /** Where a person can look at what's stored. Mirrors
   *  {@link Noggin.sourceUri}. */
  readonly sourceUri?: string;

  /** Last document we know the server agrees with. */
  private confirmed: NogginDocument;

  /** Live memory noggin holding `confirmed` + replayed pending ops.
   *  All read accessors and prediction routes through this. */
  private local!: NogginStore;

  /** Verbs sent but not yet confirmed by the server. Replayed on top
   *  of `confirmed` whenever an external change forces a rebase. */
  private readonly pending: PendingOp[] = [];

  /** Monotonic op id; used to identify pending ops uniquely. */
  private nextOpId = 0;

  /** Serialises every state mutation (predict, rebuild) so concurrent
   *  verbs and incoming notifications don't trample each other's
   *  view of `this.local`. */
  private opQueue: Promise<unknown> = Promise.resolve();

  private hasProblem = false;
  private readonly changeListeners = new Set<(changes: ChangeEvent) => void>();
  private readonly errorListeners = new Set<(error: NogginError) => void>();

  private readonly subscriptions: Disposable[] = [];
  private disposed = false;

  /** Construct directly only if you've already issued noggin.open +
   *  noggin.subscribe yourself. Most callers want {@link openRemoteNoggin}. */
  constructor(opts: RemoteNogginOptions) {
    this.client = opts.client;
    this.sessionId = opts.sessionId;
    this.subscriptionId = opts.subscriptionId;
    this.location = opts.location;
    this.describeLabel = opts.describe ?? opts.location;
    this.readOnly = opts.readOnly ?? false;
    this.sourceUri = opts.sourceUri;
    this.by = opts.by;
    this.confirmed = opts.initialSnapshot;

    // Listen for change/error notifications.
    this.subscriptions.push(this.client.onNotification((method, params) => {
      if (this.disposed) return;
      if (method === 'noggin.changed') this.handleChanged(params as NogginChangedNotification);
      else if (method === 'noggin.errored') this.handleErrored(params as NogginErroredNotification);
      else if (method === 'settings.changed' && (params as SettingsChangedNotification).id.startsWith('identity.')) {
        this.person = undefined;
      }
    }));
  }

  /** @internal Lazy local-noggin construction so callers can `await` once. */
  async _initLocal(): Promise<void> {
    this.local = await openMemoryNoggin({
      label: this.describeLabel,
      initialDocument: this.confirmed,
    });
  }

  /** @internal Asks who the person is ahead of time, so their first change doesn't wait for it. */
  _preparePerson(): void {
    if (this.by === undefined) void this.askPerson().catch(() => {});
  }

  // ── Read accessors (Noggin) ────────────────────────────────────────

  get items(): readonly Entry[] { return this.local.items; }
  get roots(): readonly Entry[] { return this.local.roots; }
  get title(): string { return this.local.title ?? ''; }
  get instructions(): string { return this.local.instructions; }
  get skills(): readonly NogginSkill[] { return this.local.skills ?? []; }
  get collaborators(): readonly Collaborator[] { return this.local.collaborators; }
  get deleted(): readonly Item[] { return this.local.deleted ?? []; }
  describe(): string { return this.describeLabel; }
  findByKey(key: ItemKey | null | undefined): Entry | null {
    return this.local.findByKey(key);
  }
  childrenOf(key: ItemKey | null | undefined): readonly Entry[] {
    return this.local.childrenOf(key);
  }
  pathOf(item: Entry | null | undefined): ItemPath | null {
    return this.local.pathOf(item);
  }
  tryResolvePath(path: ItemPath): Entry | null {
    return this.local.tryResolvePath(path);
  }

  onDidChange(handler: (changes: ChangeEvent) => void): Disposable {
    this.changeListeners.add(handler);
    return { dispose: () => { this.changeListeners.delete(handler); } };
  }

  onDidError(handler: (error: NogginError) => void): Disposable {
    this.errorListeners.add(handler);
    return { dispose: () => { this.errorListeners.delete(handler); } };
  }

  // ── Bound verb methods (Noggin) ────────────────────────────────────

  add    = this.makeVerb<AddOptions, AddResult>('add');
  move   = this.makeVerb<MoveOptions, CurrentTreeView>('move');
  done   = this.makeVerb<DoneOptions, CurrentTreeView>('done');
  edit   = this.makeVerb<EditOptions, CurrentTreeView>('edit');
  note   = this.makeVerb<NoteOptions, CurrentTreeView>('note');
  delete  = this.makeVerb<DeleteOptions, DeleteResult>('delete');
  restore = this.makeVerb<RestoreOptions, RestoreResult>('restore');
  link   = this.makeVerb<LinkOptions, CurrentTreeView>('link');
  setTitle        = this.makeVerb<TitleOptions, TitleResult>('setTitle');
  setInstructions = this.makeVerb<InstructionsOptions, InstructionsResult>('setInstructions');
  setSkill        = this.makeVerb<SetSkillOptions, SetSkillResult>('setSkill');
  deleteSkill     = this.makeVerb<DeleteSkillOptions, DeleteSkillResult>('deleteSkill');
  archiveCollaborator = this.makeVerb<ArchiveCollaboratorOptions, ArchiveCollaboratorResult>('archiveCollaborator');
  setCollaboratorAppearance = this.makeVerb<SetCollaboratorAppearanceOptions, SetCollaboratorAppearanceResult>('setCollaboratorAppearance');
  replaceCollaborator = this.makeVerb<ReplaceCollaboratorOptions, ReplaceCollaboratorResult>('replaceCollaborator');

  /** `show` is read-only — no prediction, no RPC; the local mirror is
   *  always authoritative for views. */
  show(opts?: ShowOptions): Promise<CurrentTreeView> {
    return this.local.show(opts);
  }

  private makeVerb<O, R>(verb: RemoteVerb): (opts: O, cancel?: CancelOptions) => Promise<R> {
    const dispatch = async (callOpts: unknown, { signal }: CancelOptions = {}): Promise<unknown> => {
      if (this.disposed) throw new NogginRpcError('rpc.disposed', 'RemoteNoggin is disposed');

      // The same opts drive the local prediction and the server call, so
      // both stamp the same `by`.
      const opts = await this.withBy(callOpts);

      const op: PendingOp = { id: ++this.nextOpId, verb, opts, newKeys: [] };

      // 1. Predict locally. Serialised through opQueue so a notification
      //    arriving mid-flight can't race with us mutating local. The
      //    predict step both mutates `local` and registers the op as
      //    pending, in one atomic block.
      await this.enqueue(async () => {
        const before = snapshotOf(this.local);
        await predict(this.local, op);
        this.pending.push(op);
        const after = snapshotOf(this.local);
        const changes = diffDocuments(before, after);
        if (changes.length > 0) this.fireChanges(changes);
      });

      // 2. Send the RPC. The server fires a noggin.changed notification
      //    BEFORE resolving the response (server-adapter guarantee), so
      //    by the time this await resolves, our notification handler
      //    has already consumed the pending op from the FIFO queue —
      //    unless the verb changed nothing, in which case no
      //    notification came and the op is dropped here.
      let result: unknown;
      try {
        result = await this.dispatchRpc(op, signal);
      } catch (err) {
        // Server rejected or canceled it. If the op is still in pending, remove it
        // and rebuild local. (If the notification already consumed it,
        // that means the engine fired onDidChange before failing — odd
        // but possible; either way we want a fresh local state.)
        await this.enqueue(async () => {
          this.removePending(op.id);
          await this.rebuildLocal();
        });
        throw err;
      }
      await this.enqueue(async () => {
        if (this.removePending(op.id)) await this.rebuildLocal();
      });
      return result;
    };
    return dispatch as (opts: O, cancel?: CancelOptions) => Promise<R>;
  }

  /** Fills in who's making the change, unless the call says. */
  private async withBy(opts: unknown): Promise<unknown> {
    if ((opts as { by?: string } | undefined)?.by !== undefined) return opts;
    if (this.by !== undefined) return { ...(opts as object), by: this.by };
    const person = await this.askPerson();
    return person
      ? { ...(person.name ? { byName: person.name } : {}), ...(opts as object), by: person.id }
      : opts;
  }

  private askPerson(): Promise<PersonSettingRecord | null> {
    if (this.person) return this.person;
    const asked = this.client.request<IdentityCurrentResponse>('identity.current', { noggin: this.location }).then(
      ({ person }) => person,
      (error) => {
        // A server that can't tell leaves it to the caller, and so to the engine's own check.
        if ((error as { code?: string }).code === 'not-implemented') return null;
        if (this.person === asked) this.person = undefined;
        throw error;
      },
    );
    this.person = asked;
    return asked;
  }

  private dispatchRpc({ id, verb, opts, newKeys }: PendingOp, signal?: AbortSignal): Promise<unknown> {
    return this.client.request(`verb.${verb}`, {
      sessionId: this.sessionId, opts, clientOpId: id, ...(newKeys.length ? { newKeys } : {}),
    }, { signal });
  }

  // ── Lifecycle ──────────────────────────────────────────────────────

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    for (const sub of this.subscriptions.splice(0)) sub.dispose();
    this.changeListeners.clear();
    this.errorListeners.clear();
    // Best-effort server-side cleanup. If the transport is already
    // gone these will reject; swallow.
    try { await this.client.request('noggin.unsubscribe', { subscriptionId: this.subscriptionId }); } catch { /* swallow */ }
    try { await this.client.request('noggin.close', { sessionId: this.sessionId }); } catch { /* swallow */ }
    try { await this.local.dispose(); } catch { /* swallow */ }
  }

  // ── Internals ──────────────────────────────────────────────────────

  /** Serialise an async action behind any previously-queued action. */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.opQueue.then(() => fn());
    // Swallow errors on the queue's tail; the caller's `await` still
    // sees them via `next`.
    this.opQueue = next.catch(() => {});
    return next;
  }

  /** Remove an op from `pending` by id. Returns true if it was there. */
  private removePending(opId: number): boolean {
    const idx = this.pending.findIndex((p) => p.id === opId);
    if (idx < 0) return false;
    this.pending.splice(idx, 1);
    return true;
  }

  /** Reset `local` to `confirmed` then replay every still-pending op.
   *  Called inside `enqueue` blocks so concurrent dispatches don't
   *  see a half-rebuilt state. When `suppressTimestampOnly` is true
   *  (an explicitly correlated `clientOpId` confirmation), skip firing
   *  a duplicate `onDidChange` if only minted timestamps shifted.
   *  Returns whether it fired. */
  private async rebuildLocal(opts?: { suppressTimestampOnly?: boolean }): Promise<boolean> {
    const before = snapshotOf(this.local);
    try { await this.local.dispose(); } catch { /* swallow */ }
    this.local = await openMemoryNoggin({
      label: this.describeLabel,
      initialDocument: this.confirmed,
    });
    for (const op of this.pending) {
      try {
        await predict(this.local, op);
      } catch {
        // A pending op failed to replay (e.g. the external change
        // already invalidated its precondition). Skip; the server's
        // upcoming response for that op will likely reject too.
      }
    }
    const after = snapshotOf(this.local);
    const changes = diffDocuments(before, after);
    if (changes.length === 0) return false;
    if (opts?.suppressTimestampOnly && semanticallyEqualIgnoringTimestamps(before, after)) return false;
    this.fireChanges(changes);
    return true;
  }

  private handleChanged(notification: NogginChangedNotification): void {
    if (notification.subscriptionId !== this.subscriptionId) return;
    if (!notification.snapshot) {
      // Bandwidth-optimised transports that send diffs only aren't
      // supported in Phase 3. The reference server adapter always
      // includes a snapshot.
      return;
    }
    const snapshot = notification.snapshot;
    const { clientOpId } = notification;
    void this.enqueue(async () => {
      this.confirmed = snapshot;
      const confirmed = clientOpId !== undefined && this.removePending(clientOpId);
      const fired = await this.rebuildLocal({ suppressTimestampOnly: confirmed });
      // Listeners showing a problem need to hear that it's over even when
      // nothing is different.
      if (this.hasProblem && !fired) this.fireChanges([]);
      this.hasProblem = false;
    });
  }

  private handleErrored(notification: NogginErroredNotification): void {
    if (notification.subscriptionId !== this.subscriptionId) return;
    const err = new NogginError(notification.message, {
      code: notification.code,
      exitCode: notification.exitCode,
    });
    // In the queue, so it can't get ahead of a change that arrived first.
    void this.enqueue(async () => {
      this.hasProblem = true;
      for (const h of [...this.errorListeners]) {
        try { h(err); } catch { /* swallow */ }
      }
    });
  }

  private fireChanges(changes: ChangeEvent): void {
    for (const h of [...this.changeListeners]) {
      try { h(changes); } catch { /* swallow */ }
    }
  }
}

// ── Helpers ──────────────────────────────────────────────────────────

/** Run a pending op on the local copy, with the same new keys every time. */
async function predict(local: NogginStore, { verb, opts, newKeys }: PendingOp): Promise<void> {
  let next = 0;
  const run = engineVerbs[verb] as unknown as (n: NogginStore, o: unknown, ctx: VerbContext) => Promise<unknown>;
  await run(local, opts, { newKey: () => newKeys[next++] ??= newKey() });
}

/**
 * Capture a memory noggin's current document as a plain NogginDocument.
 * Used to diff before/after snapshots inside the optimistic layer.
 */
function snapshotOf(noggin: Noggin): NogginDocument {
  const SCHEMA_VERSION = 1;
  return {
    schemaVersion: SCHEMA_VERSION,
    ...(noggin.title ? { title: noggin.title } : {}),
    ...(noggin.instructions ? { instructions: noggin.instructions } : {}),
    ...(noggin.skills?.length ? { skills: noggin.skills.map((s) => ({ ...s })) } : {}),
    ...(noggin.collaborators?.length ? { collaborators: noggin.collaborators.map((c) => ({ ...c })) } : {}),
    ...(noggin.deleted?.length ? {
      deleted: noggin.deleted.map((it) => ({
        key: it.key,
        parentKey: it.parentKey,
        title: it.title,
        ...(it.description !== undefined ? { description: it.description } : {}),
        status: it.status,
        ...(it.paused ? { paused: true } : {}),
        ...(it.archived ? { archived: true } : {}),
        createdAt: it.createdAt,
        ...(it.createdBy !== undefined ? { createdBy: it.createdBy } : {}),
        ...(it.lastChangedBy !== undefined ? { lastChangedBy: it.lastChangedBy } : {}),
        ...(it.lastChangedAt !== undefined ? { lastChangedAt: it.lastChangedAt } : {}),
        history: (it.history ?? []).map(cloneHistoryEntry),
        ...(it.after?.length ? { after: [...it.after] } : {}),
        ...(it.attachments?.length ? { attachments: it.attachments.map((a) => ({ ...a })) } : {}),
      })),
    } : {}),
    items: noggin.items.map((it) => isLink(it)
      ? { key: it.key, parentKey: it.parentKey, linkTo: it.linkTo, createdAt: it.createdAt }
      : {
        key: it.key,
        parentKey: it.parentKey,
        title: it.title,
        ...(it.description !== undefined ? { description: it.description } : {}),
        status: it.status,
        ...(it.paused ? { paused: true } : {}),
        ...(it.archived ? { archived: true } : {}),
        createdAt: it.createdAt,
        ...(it.createdBy !== undefined ? { createdBy: it.createdBy } : {}),
        ...(it.lastChangedBy !== undefined ? { lastChangedBy: it.lastChangedBy } : {}),
        ...(it.lastChangedAt !== undefined ? { lastChangedAt: it.lastChangedAt } : {}),
        history: (it.history ?? []).map(cloneHistoryEntry),
        ...(it.after?.length ? { after: [...it.after] } : {}),
        ...(it.attachments?.length ? { attachments: it.attachments.map((a) => ({ ...a })) } : {}),
      }),
  };
}

function cloneHistoryEntry(entry: HistoryEntry): HistoryEntry {
  if (entry.kind === 'prerequisites' || entry.kind === 'attachments') {
    return {
      ...entry,
      ...(entry.added ? { added: [...entry.added] } : {}),
      ...(entry.removed ? { removed: [...entry.removed] } : {}),
    };
  }
  return { ...entry };
}

function historyEntriesEqualIgnoringTimestamps(a: HistoryEntry, b: HistoryEntry): boolean {
  if (a.kind !== b.kind || a.by !== b.by) return false;
  switch (a.kind) {
    case 'created':
    case 'description':
    case 'deleted':
    case 'restored':
      return true;
    case 'note':
      return b.kind === 'note' && a.text === b.text;
    case 'status':
      return b.kind === 'status' && a.from === b.from && a.to === b.to;
    case 'paused':
      return b.kind === 'paused' && a.paused === b.paused;
    case 'archived':
      return b.kind === 'archived' && a.archived === b.archived;
    case 'renamed':
      return b.kind === 'renamed' && a.from === b.from && a.to === b.to;
    case 'moved':
      return b.kind === 'moved'
        && a.fromParentKey === b.fromParentKey
        && a.toParentKey === b.toParentKey
        && a.fromPosition === b.fromPosition
        && a.toPosition === b.toPosition;
    case 'prerequisites':
    case 'attachments': {
      if (b.kind !== a.kind) return false;
      const aa = a.added ?? []; const ba = b.added ?? [];
      const ar = a.removed ?? []; const br = b.removed ?? [];
      return aa.length === ba.length && aa.every((k, i) => k === ba[i])
        && ar.length === br.length && ar.every((k, i) => k === br[i]);
    }
    case 'linked':
    case 'unlinked':
      return b.kind === a.kind && a.parentKey === b.parentKey;
  }
}

function semanticallyEqualIgnoringTimestamps(a: NogginDocument, b: NogginDocument): boolean {
  if ((a.title ?? '') !== (b.title ?? '')) return false;
  if ((a.instructions ?? '') !== (b.instructions ?? '')) return false;
  if (!skillsEqual(a.skills, b.skills)) return false;
  if (!entriesEqualIgnoringTimestamps(a.items, b.items)) return false;
  if (!entriesEqualIgnoringTimestamps(a.deleted ?? [], b.deleted ?? [])) return false;
  const ac = a.collaborators ?? [];
  const bc = b.collaborators ?? [];
  if (ac.length !== bc.length) return false;
  for (let i = 0; i < ac.length; i++) {
    if (ac[i].id !== bc[i].id || (ac[i].name ?? '') !== (bc[i].name ?? '')
      || ac[i].color !== bc[i].color) {
      return false;
    }
  }
  return true;
}

function entriesEqualIgnoringTimestamps(a: readonly Entry[], b: readonly Entry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.key !== y.key || x.parentKey !== y.parentKey) return false;
    if (isLink(x) || isLink(y)) {
      if (!isLink(x) || !isLink(y) || x.linkTo !== y.linkTo) return false;
      continue;
    }
    if (x.title !== y.title || (x.description ?? '') !== (y.description ?? '') || x.status !== y.status || Boolean(x.paused) !== Boolean(y.paused) || Boolean(x.archived) !== Boolean(y.archived)) return false;
    if (x.createdBy !== y.createdBy || x.lastChangedBy !== y.lastChangedBy) return false;
    const xa = x.after ?? [];
    const ya = y.after ?? [];
    if (xa.length !== ya.length || xa.some((k, idx) => k !== ya[idx])) return false;
    const xatt = x.attachments ?? [];
    const yatt = y.attachments ?? [];
    if (xatt.length !== yatt.length || xatt.some((att, idx) => att.target !== yatt[idx]?.target || att.label !== yatt[idx]?.label)) return false;
    const xh = x.history ?? [];
    const yh = y.history ?? [];
    if (xh.length !== yh.length || xh.some((h, idx) => !historyEntriesEqualIgnoringTimestamps(h, yh[idx]!))) return false;
  }
  return true;
}

// Silence "imported but unused" — REMOTE_VERBS is exported below for
// tests / introspection.
void REMOTE_VERBS;

/** @public List of verb names the remote noggin dispatches over the wire. */
export const remoteVerbs: readonly RemoteVerb[] = REMOTE_VERBS;
