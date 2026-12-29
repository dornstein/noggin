// createRemoteSettings — a SettingsStore backed by the `settings.*` RPC
// methods, for UI hosts whose settings live in the host process.
//
// It's an observable cache: `get` is synchronous and returns the default
// until the server's values arrive, then `onDidChange` fires for whatever
// differs. The global scope is fetched as soon as the store is created
// (create it before opening a noggin and the values arrive first); a
// per-noggin scope is fetched the first time it's read.
//
// `set` updates the cache immediately, then writes through. If the server
// can't take it (no settings store wired, an I/O failure) the promise
// rejects but the value stays for this session. Canceling puts back the
// value it had before.

import {
  SETTINGS,
  checkSettingAccess,
  checkSettingValue,
  isSettingId,
  matchesSettingType,
  nogginSettingsKey,
  sameSettingValue,
  type SettingChange,
  type SettingDefinition,
  type SettingId,
  type SettingValue,
  type SettingsStore,
} from '@noggin/settings';

import type { RpcClient } from './client.ts';
import type { SettingsChangedNotification, SettingsValuesResponse } from './protocol.ts';

/** @public Returned by {@link createRemoteSettings}. */
export interface RemoteSettingsStore extends SettingsStore {
  /** Stop listening for server changes. */
  dispose(): void;
}

/** @public Build a {@link RemoteSettingsStore} bound to `client`. */
export function createRemoteSettings(client: RpcClient): RemoteSettingsStore {
  // Scope key ('' for global, else the normalized noggin key) → known values.
  const scopes = new Map<string, Map<SettingId, unknown>>();
  const listeners = new Set<(change: SettingChange) => void>();

  const effective = (values: Map<SettingId, unknown>, id: SettingId) =>
    values.has(id) ? values.get(id) : SETTINGS[id].default;

  function write(scope: string, id: SettingId, value: unknown): void {
    const values = scopes.get(scope);
    if (!values) return;
    const before = effective(values, id);
    values.set(id, value);
    if (sameSettingValue(before, value)) return;
    const change: SettingChange = scope ? { id, value, noggin: scope } : { id, value };
    for (const listener of [...listeners]) {
      try { listener(change); } catch { /* a listener's failure isn't the store's */ }
    }
  }

  function ensureScope(scope: string, noggin?: string): Map<SettingId, unknown> {
    let values = scopes.get(scope);
    if (values) return values;
    values = new Map();
    scopes.set(scope, values);
    const loaded = values;
    client.request<SettingsValuesResponse>('settings.values', noggin === undefined ? {} : { noggin })
      .then(({ values: server }) => {
        for (const [id, value] of Object.entries(server ?? {})) {
          if (!isSettingId(id)) continue;
          // A value set locally (or pushed by the server) while this was
          // in flight is newer than the response.
          if (loaded.has(id)) continue;
          const def: SettingDefinition = SETTINGS[id];
          if (matchesSettingType(def.type, value)) write(scope, id, value);
        }
      }, () => { /* no server store: keep defaults and local changes */ });
    return values;
  }

  const normalize = (location: string) => {
    try { return nogginSettingsKey(location); } catch { return location; }
  };

  const notificationSub = client.onNotification((method, params) => {
    if (method !== 'settings.changed') return;
    const { id, value, noggin } = params as SettingsChangedNotification;
    if (!isSettingId(id)) return;
    write(noggin ?? '', id, value);
  });

  ensureScope('');

  return {
    get(id, noggin) {
      const { key } = checkSettingAccess(id, noggin, normalize);
      const values = ensureScope(key ?? '', noggin);
      return effective(values, id) as SettingValue<typeof id>;
    },
    async set(id, value, noggin, opts) {
      const { def, key } = checkSettingAccess(id, noggin, normalize);
      checkSettingValue(def, value);
      const scope = key ?? '';
      const values = ensureScope(scope, noggin);
      const before = effective(values, id);
      write(scope, id, value);
      try {
        await client.request('settings.set', noggin === undefined ? { id, value } : { id, value, noggin }, opts);
      } catch (err) {
        if (opts?.signal?.aborted && values.get(id) === value) write(scope, id, before);
        throw err;
      }
    },
    onDidChange(listener) {
      listeners.add(listener);
      return { dispose: () => { listeners.delete(listener); } };
    },
    dispose() {
      notificationSub.dispose();
      listeners.clear();
    },
  };
}
