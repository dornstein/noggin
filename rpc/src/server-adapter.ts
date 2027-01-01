// createNogginRpcServer — Phase 2 server adapter.
//
// Wires every `RpcProtocol` method to in-process engine + provider
// calls. One call to `createNogginRpcServer({...})` gives you a full
// noggin-rpc server endpoint over any `Transport`.
//
// Architecture:
//   transport ──┐
//               ├─ RpcServer  ───  this adapter  ───┬─ Noggin (per session)
//   client ─────┘                                   ├─ providers registry
//                                                   └─ the app's own requests
//
// Per-connection state lives in a `SessionManager`:
//   sessionId  →  { noggin, subscriptions: Map<subId, dispose> }
//
// When the transport disconnects we tear down every open noggin and
// every active subscription. Idempotent dispose.

import type {
  NogginStore,
  NogginProviderRegistry,
  NogginDocument,
  ChangeEvent,
  HistoryEntry,
  NogginError,
  VerbContext,
} from '@noggin/engine';
import {
  createQueue,
  isLink,
  openNoggin as engineOpenNoggin,
  verbs as engineVerbs,
  providers as defaultProviderRegistry,
  SCHEMA_VERSION,
} from '@noggin/engine';

import type {
  IdentityAccountSource,
  IdentityCurrentRequest,
  IdentityCurrentResponse,
  IdentityFindRequest,
  IdentityFindResponse,
  NogginCloseRequest,
  NogginCloseResponse,
  NogginOpenRequest,
  NogginOpenResponse,
  NogginShowRequest,
  NogginShowResponse,
  NogginSnapshotRequest,
  NogginSnapshotResponse,
  NogginSubscribeRequest,
  NogginSubscribeResponse,
  NogginUnsubscribeRequest,
  NogginUnsubscribeResponse,
  ProviderDescribeRequest,
  ProviderDescribeResponse,
  ProviderCreateRequest,
  ProviderCreateResponse,
  ProviderListInstancesRequest,
  ProviderListInstancesResponse,
  ProviderListResponse,
  ProviderOpenRequest,
  ProviderOpenResponse,
  SessionId,
  SettingsSetRequest,
  SettingsSetResponse,
  SettingsValuesRequest,
  SettingsValuesResponse,
  SubscriptionId,
  VerbCopyRequest,
  VerbRequest,
} from './protocol.ts';
import {
  reconcileStaleItemNotifications,
  settingsSnapshot,
  type NotificationStore,
  type PersonSettingRecord,
  type SettingId,
  type SettingsStore,
} from '@noggin/settings';

import type { AppRequestHandlers, AppRequestTypes, AppUpdateTypes } from './app-channel.ts';
import { APP_PREFIX } from './app-channel.ts';
import { RpcServer, type RpcHandler, type RpcRequestContext, type RpcServerOptions } from './server.ts';
import { NogginRpcError } from './errors.ts';
import type { Transport } from './transport.ts';

/**
 * @public
 * Optional provider-flow extensions. The base engine `Noggin` provider
 * surface is just `{ scheme, open(location, opts) }` — enough to back
 * `noggin.open`. The richer methods `create` / `pickToOpen` /
 * `listInstances` / `describe` are UX flows the host wires per
 * provider; pass them here at server-construction time. The two that
 * wait for the user stop when their request's signal is aborted.
 */
export interface ProviderFlows {
  /** Drive the provider's "Save As…" flow. Resolves to the canonical
   *  location of the newly-created noggin, or null on cancel. */
  create?: (scheme: string, hints?: Record<string, unknown>, context?: RpcRequestContext) => Promise<string | null>;
  /** Drive the provider's "Open…" flow. Resolves to a canonical
   *  location, or null on cancel. */
  pickToOpen?: (scheme: string, hints?: Record<string, unknown>, context?: RpcRequestContext) => Promise<string | null>;
  /** Discoverable instances (recents, catalog, …) keyed by scheme. */
  listInstances?: (scheme: string) => Promise<Array<{ location: string; label?: string; modifiedAt?: string }>>;
  /** Friendly display info per scheme. */
  describe?: (scheme: string) => Promise<{ displayName?: string; description?: string }>;
}

/**
 * @public
 * Finds out who the person at this computer is. `createIdentity()` from
 * `@noggin/identity` makes one.
 */
export interface IdentityLookup {
  /** Who they work as in a noggin. The first time, picks one and saves it. */
  current(location: string): Promise<PersonSettingRecord>;
  /** The IDs they have in one place. */
  find(location: string, source: IdentityAccountSource, opts?: { readonly signal?: AbortSignal }): Promise<readonly PersonSettingRecord[]>;
  /** Looks for more of their IDs among a noggin's collaborators. */
  recognize(location: string, ids: readonly string[]): Promise<void>;
}

/** @public Options for {@link createNogginRpcServer}. */
export interface CreateNogginRpcServerOptions<Requests extends AppRequestTypes<Requests> = {}> {
  /** The wire-level transport. The adapter constructs the `RpcServer`
   *  internally; callers don't need to touch it directly. */
  transport: Transport;
  /** Engine provider registry. Default: `providers` from
   *  `@noggin/engine`. Inject a custom one for tests. */
  providerRegistry?: NogginProviderRegistry;
  /** Optional provider-flow overrides (create / open / listInstances /
   *  describe). Without these the corresponding `provider.*` RPC
   *  methods reject with `code: 'not-implemented'`. */
  providerFlows?: ProviderFlows;
  /** Machine-wide settings store (usually `openFileSettingsStore()` from
   *  `@noggin/settings/file`). Without it `settings.*` RPC methods reject
   *  with `code: 'not-implemented'`. The caller owns its lifetime. */
  settings?: SettingsStore;
  /** Finds out who the person is. Without it `identity.*` RPC methods reject
   *  with `code: 'not-implemented'`, and callers have to pass `by`. */
  identity?: IdentityLookup;
  /** Optional notification store used to auto-clear stale item-linked
   *  notifications when items are closed, archived, or deleted. */
  notifications?: Pick<NotificationStore, 'list' | 'dismiss'>;
  /** Answers to the app's own requests: everything its UI can ask its
   *  backend for that isn't about noggins or settings. The UI makes them
   *  with {@link createAppClient}. */
  requests?: AppRequestHandlers<Requests>;
  /** Forwarded to the underlying `RpcServer`. */
  serverOptions?: RpcServerOptions;
}

/**
 * @public
 * Handle returned by `createNogginRpcServer`. Mostly opaque; expose
 * `dispose()` so callers can tear down the server when the transport
 * goes away.
 */
export interface NogginRpcServer<Updates extends AppUpdateTypes<Updates> = {}> {
  /** True until `dispose()` or the transport disconnects. */
  readonly connected: boolean;
  /** Tell the app's UI about something it didn't ask for. Does nothing
   *  once disconnected. */
  sendUpdate<Name extends keyof Updates & string>(name: Name, data: Updates[Name]): void;
  /** Tear down every open session, every subscription, and the
   *  underlying RpcServer / transport. Idempotent. */
  dispose(): Promise<void>;
}

interface SessionEntry {
  readonly noggin: NogginStore;
  /** subscriptionId -> dispose handles for both onDidChange and onDidError. */
  readonly subscriptions: Map<SubscriptionId, { dispose: () => void }>;
  /** Session-lifetime subscription reconciling stale item notifications. */
  readonly notificationSub?: { dispose: () => void };
  /** Serializes verb calls on this session so `activeClientOpId` correlates accurately. */
  verbQueue: ReturnType<typeof createQueue>;
  /** Correlation id of the verb currently executing on this session, if any. */
  activeClientOpId?: number;
}

/**
 * @public
 * Build a noggin-rpc server endpoint. Single entry point; everything
 * else in this file is internal plumbing. The returned `NogginRpcServer`
 * is alive as long as the transport is.
 *
 * Example:
 *
 * ```ts
 * import { createMemoryTransportPair } from '@noggin/rpc/transports/memory';
 * import { createNogginRpcServer } from '@noggin/rpc';
 *
 * const { a, b } = createMemoryTransportPair();
 * createNogginRpcServer({ transport: a });
 * // Client side: `b` is now an RpcClient-compatible transport speaking
 * // the noggin-rpc protocol.
 * ```
 */
export function createNogginRpcServer<
  Requests extends AppRequestTypes<Requests> = {},
  Updates extends AppUpdateTypes<Updates> = {},
>(opts: CreateNogginRpcServerOptions<Requests>): NogginRpcServer<Updates> {
  const { transport, providerRegistry, providerFlows, settings, identity, notifications, requests, serverOptions } = opts;

  const registry = providerRegistry ?? defaultProviderRegistry;

  const server = new RpcServer(transport, serverOptions);
  const sessions = new Map<SessionId, SessionEntry>();
  let nextSessionId = 0;
  let nextSubscriptionId = 0;
  let disposed = false;

  const reconcileNotificationsFor = (noggin: NogginStore, changes?: ChangeEvent): void => {
    if (!notifications) return;
    let justClosedKeys: Set<string> | undefined;
    let justArchivedKeys: Set<string> | undefined;
    if (Array.isArray(changes) && changes.length > 0) {
      const byKey = new Map<string, (typeof noggin.items)[number]>();
      for (const item of noggin.items) {
        if (!isLink(item)) byKey.set(item.key, item);
      }
      for (const change of changes) {
        if (change.kind !== 'updated') continue;
        const item = byKey.get(change.key);
        if (!item || isLink(item)) continue;
        if (change.fields.includes('status') && item.status === 'done') {
          (justClosedKeys ??= new Set()).add(change.key);
        }
        if (change.fields.includes('archived') && item.archived === true) {
          (justArchivedKeys ??= new Set()).add(change.key);
        }
      }
    }
    void reconcileStaleItemNotifications(
      notifications,
      noggin.location,
      noggin.items,
      {
        ...(justClosedKeys ? { justClosedKeys } : {}),
        ...(justArchivedKeys ? { justArchivedKeys } : {}),
      },
    ).catch(() => {});
  };

  // ── noggin.* ──────────────────────────────────────────────────────
  server.on<NogginOpenRequest, NogginOpenResponse>('noggin.open', async ({ location, opts }) => {
    // Default to `watch: true` so cross-process mutations (a second
    // app instance, the CLI, an external editor) reach the RPC
    // client over `noggin.changed`. Callers that explicitly pass
    // `watch: false` keep that. Providers that don't understand the
    // `watch` opt ignore it.
    const mergedOpts = { watch: true, ...(opts ?? {}) };
    const noggin = await engineOpenNoggin(location, mergedOpts);
    const sessionId: SessionId = `sess-${++nextSessionId}`;
    const notificationSub = notifications
      ? noggin.onDidChange((changes: ChangeEvent) => reconcileNotificationsFor(noggin, changes))
      : undefined;
    sessions.set(sessionId, { noggin, subscriptions: new Map(), notificationSub, verbQueue: createQueue() });
    reconcileNotificationsFor(noggin);
    // Neither holds up opening. What they find is saved as settings, so there's
    // no choosing for a noggin that can't be changed or won't last.
    if (!noggin.readOnly && !/^memory:/i.test(noggin.location)) void identity?.current(noggin.location).catch(() => {});
    void identity?.recognize(noggin.location, noggin.collaborators.map((c) => c.id)).catch(() => {});
    return {
      sessionId,
      snapshot: snapshotOf(noggin),
      location: noggin.location,
      describe: noggin.describe(),
      readOnly: noggin.readOnly,
      sourceUri: noggin.sourceUri,
    };
  });

  server.on<NogginCloseRequest, NogginCloseResponse>('noggin.close', async ({ sessionId }) => {
    const entry = sessions.get(sessionId);
    if (!entry) throw notFound('session', sessionId);
    entry.notificationSub?.dispose();
    for (const sub of entry.subscriptions.values()) sub.dispose();
    entry.subscriptions.clear();
    await entry.noggin.dispose();
    sessions.delete(sessionId);
    return { sessionId };
  });

  server.on<NogginSnapshotRequest, NogginSnapshotResponse>('noggin.snapshot', ({ sessionId }) => {
    const entry = requireSession(sessions, sessionId);
    return { snapshot: snapshotOf(entry.noggin) };
  });

  server.on<NogginShowRequest, NogginShowResponse>('noggin.show', async ({ sessionId, opts }) => {
    const entry = requireSession(sessions, sessionId);
    return engineVerbs.show(entry.noggin, opts);
  });

  server.on<NogginSubscribeRequest, NogginSubscribeResponse>('noggin.subscribe', ({ sessionId }) => {
    const entry = requireSession(sessions, sessionId);
    const subscriptionId: SubscriptionId = `sub-${++nextSubscriptionId}`;
    const changeSub = entry.noggin.onDidChange((changes: ChangeEvent) => {
      if (!server.connected) return;
      try {
        server.notify('noggin.changed', {
          subscriptionId,
          sessionId,
          changes,
          // Authoritative state AFTER the changes. The client uses this
          // to rebase any optimistic predictions; the diff alone isn't
          // enough because `updated` entries carry only field-name lists.
          snapshot: snapshotOf(entry.noggin),
          ...(entry.activeClientOpId !== undefined ? { clientOpId: entry.activeClientOpId } : {}),
        });
      } catch { /* server is dying — swallow */ }
    });
    const errorSub = entry.noggin.onDidError((err: NogginError) => {
      if (!server.connected) return;
      try {
        server.notify('noggin.errored', {
          subscriptionId,
          sessionId,
          code: err.code,
          message: err.message,
          exitCode: err.exitCode,
        });
      } catch { /* swallow */ }
    });
    entry.subscriptions.set(subscriptionId, {
      dispose: () => { changeSub.dispose(); errorSub.dispose(); },
    });
    return { subscriptionId };
  });

  server.on<NogginUnsubscribeRequest, NogginUnsubscribeResponse>('noggin.unsubscribe', ({ subscriptionId }) => {
    // Walk sessions to find the subscription; the protocol doesn't
    // require carrying sessionId for unsubscribe so we look it up.
    for (const entry of sessions.values()) {
      const sub = entry.subscriptions.get(subscriptionId);
      if (sub) {
        sub.dispose();
        entry.subscriptions.delete(subscriptionId);
        return { subscriptionId };
      }
    }
    // Unknown id is a no-op (idempotent). Spec calls for silent ignore.
    return { subscriptionId };
  });

  // ── verb.* ────────────────────────────────────────────────────────
  // Every verb that changes one noggin has the same request shape.
  // `show` isn't here: clients answer it from their own copy.
  for (const verb of Object.keys(engineVerbs) as Array<keyof typeof engineVerbs>) {
    if (verb === 'show' || verb === 'copy') continue;
    const run = engineVerbs[verb] as (noggin: NogginStore, opts: unknown, ctx: VerbContext) => Promise<unknown>;
    server.on<VerbRequest<unknown>>(`verb.${verb}`, ({ sessionId, opts, clientOpId, newKeys }, { signal }) => {
      const entry = requireSession(sessions, sessionId);
      return entry.verbQueue.run(async () => {
        entry.activeClientOpId = clientOpId;
        try {
          return await run(entry.noggin, opts, { signal, ...(newKeys?.length ? { newKey: repeating(newKeys) } : {}) });
        } finally {
          entry.activeClientOpId = undefined;
        }
      }, signal);
    });
  }

  server.on<VerbCopyRequest>('verb.copy', async ({ sourceSessionId, destSessionId, opts }, { signal }) => {
    const source = requireSession(sessions, sourceSessionId);
    const dest = requireSession(sessions, destSessionId);
    return engineVerbs.copy(source.noggin, dest.noggin, opts, { signal });
  });

  // ── provider.* ────────────────────────────────────────────────────
  server.on<unknown, ProviderListResponse>('provider.list', () => {
    const list = registry.list();
    return {
      providers: list.map((p) => ({ scheme: p.scheme })),
    };
  });

  server.on<ProviderDescribeRequest, ProviderDescribeResponse>('provider.describe', async ({ scheme }) => {
    const entry = registry.get(scheme);
    if (!entry) throw new NogginRpcError('no-provider', `no provider registered for scheme '${scheme}'`);
    const extra = (await providerFlows?.describe?.(scheme)) ?? {};
    return { scheme, ...extra };
  });

  server.on<ProviderCreateRequest, ProviderCreateResponse>('provider.create', async ({ scheme, hints }, context) => {
    if (!providerFlows?.create) throw notImplemented('provider.create');
    const location = await providerFlows.create(scheme, hints, context);
    return { location };
  });

  server.on<ProviderOpenRequest, ProviderOpenResponse>('provider.open', async ({ scheme, hints }, context) => {
    if (!providerFlows?.pickToOpen) throw notImplemented('provider.open');
    const location = await providerFlows.pickToOpen(scheme, hints, context);
    return { location };
  });

  server.on<ProviderListInstancesRequest, ProviderListInstancesResponse>('provider.listInstances', async ({ scheme }) => {
    if (!providerFlows?.listInstances) throw notImplemented('provider.listInstances');
    const instances = await providerFlows.listInstances(scheme);
    return { instances };
  });

  // ── settings.* ────────────────────────────────────────────────────
  server.on<SettingsValuesRequest, SettingsValuesResponse>('settings.values', ({ noggin }) => {
    if (!settings) throw notImplemented('settings.values');
    return { values: settingsSnapshot(settings, noggin) };
  });

  server.on<SettingsSetRequest, SettingsSetResponse>('settings.set', async ({ id, value, noggin }, { signal }) => {
    if (!settings) throw notImplemented('settings.set');
    await settings.set(id as SettingId, value as never, noggin, { signal });
    return { id };
  });

  const settingsSub = settings?.onDidChange((change) => {
    if (!server.connected) return;
    try { server.notify('settings.changed', change); } catch { /* swallow */ }
  });

  // ── identity.* ────────────────────────────────────────────────────
  server.on<IdentityCurrentRequest, IdentityCurrentResponse>('identity.current', async ({ noggin }) => {
    if (!identity) throw notImplemented('identity.current');
    return { person: await identity.current(noggin) };
  });

  server.on<IdentityFindRequest, IdentityFindResponse>('identity.find', async ({ noggin, source }, { signal }) => {
    if (!identity) throw notImplemented('identity.find');
    return { people: await identity.find(noggin, source, { signal }) };
  });

  // ── app.* ─────────────────────────────────────────────────────────
  for (const [name, handler] of Object.entries(requests ?? {})) {
    server.on(APP_PREFIX + name, handler as RpcHandler);
  }

  // ── Teardown ──────────────────────────────────────────────────────
  const disconnectSub = server.onDisconnect(async () => {
    await dispose();
  });

  async function dispose(): Promise<void> {
    if (disposed) return;
    disposed = true;
    disconnectSub.dispose();
    settingsSub?.dispose();
    // Tear down every session's subscriptions + dispose its noggin.
    for (const entry of sessions.values()) {
      entry.notificationSub?.dispose();
      for (const sub of entry.subscriptions.values()) sub.dispose();
      entry.subscriptions.clear();
      try { await entry.noggin.dispose(); } catch { /* swallow */ }
    }
    sessions.clear();
    server.dispose();
  }

  return {
    get connected() { return !disposed && server.connected; },
    sendUpdate(name, data) {
      if (!server.connected) return;
      try { server.notify(APP_PREFIX + name, data); } catch { /* server is dying */ }
    },
    dispose,
  };
}

// ── Helpers ───────────────────────────────────────────────────────────

function snapshotOf(noggin: NogginStore): NogginDocument {
  // The engine doesn't expose the raw doc as a public accessor; build
  // one from the accessors we do have. The shape matches NogginDocument
  // verbatim — schemaVersion (engine const), items array.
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
    // Deep-cloned items: the engine's accessor returns frozen objects
    // we don't want crossing the wire as references.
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

/** Hands out `keys` in order, then again from the start: a save that has to
 *  be tried again makes the same items again. */
function repeating(keys: readonly string[]): () => string {
  let next = 0;
  return () => keys[next++ % keys.length]!;
}

function requireSession(sessions: Map<SessionId, SessionEntry>, sessionId: SessionId): SessionEntry {
  const entry = sessions.get(sessionId);
  if (!entry) throw notFound('session', sessionId);
  return entry;
}

function notFound(kind: 'session' | 'subscription', id: string): NogginRpcError {
  return new NogginRpcError(`no-${kind}`, `unknown ${kind}: ${id}`);
}

function notImplemented(method: string): NogginRpcError {
  return new NogginRpcError(
    'not-implemented',
    `${method} is not implemented by this server (no providerFlows or settings supplied)`,
  );
}
