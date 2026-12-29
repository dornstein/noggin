// The `SettingsStore` contract every host implements (file, browser, and
// the rpc client in @noggin/rpc), plus the validation every store applies.
//
// Stores are observable caches: `get` is synchronous and returns the
// current value (the default until a value is known), and `onDidChange`
// fires whenever an effective value changes — from this process, another
// process, or a store finishing a load.

import {
  SETTINGS,
  isSettingId,
  matchesSettingType,
  type SettingDefinition,
  type SettingId,
  type SettingValue,
} from './definitions.ts';
import {
  diffSettingsDocuments,
  emptySettingsDocument,
  readSetting,
  withSetting,
  type SettingsDocument,
} from './document.ts';
import { NogginSettingsError } from './errors.ts';
import { nogginSettingsKey } from './normalize.ts';

/** @public One changed value. `noggin` is the normalized key for per-noggin settings. */
export interface SettingChange {
  readonly id: SettingId;
  readonly value: unknown;
  readonly noggin?: string;
}

/** @public */
export interface SettingsDisposable {
  dispose(): void;
}

/** @public Options for {@link SettingsStore.set}. */
export interface SetSettingOptions {
  /** Aborted to stop the change from being saved. If it's too late for that, the change is saved as usual. */
  readonly signal?: AbortSignal;
}

/** @public A place settings are read from and written to. */
export interface SettingsStore {
  /** The current value. Per-noggin settings need `noggin` (its location);
   *  global settings must not have one. */
  get<K extends SettingId>(id: K, noggin?: string): SettingValue<K>;
  /** Change one value. Rejects with a {@link NogginSettingsError}. */
  set<K extends SettingId>(id: K, value: SettingValue<K>, noggin?: string, opts?: SetSettingOptions): Promise<void>;
  /** Fires for every effective value that changes. */
  onDidChange(listener: (change: SettingChange) => void): SettingsDisposable;
}

/**
 * @public
 * Check that `id` exists and that `noggin` is given exactly when the
 * setting is per-noggin. Returns its definition and normalized noggin key.
 */
export function checkSettingAccess(
  id: string,
  noggin?: string | null,
  normalize: (location: string) => string = nogginSettingsKey,
): { def: SettingDefinition; key: string | null } {
  if (!isSettingId(id)) throw new NogginSettingsError('unknown-setting', `unknown setting '${id}'`);
  const def: SettingDefinition = SETTINGS[id];
  const hasNoggin = noggin !== undefined && noggin !== null;
  if (def.kind === 'global' && hasNoggin) {
    throw new NogginSettingsError('noggin-not-allowed', `'${id}' is a global setting; it can't be set per noggin`);
  }
  if (def.kind === 'noggin' && !hasNoggin) {
    throw new NogginSettingsError('noggin-required', `'${id}' is a per-noggin setting; name the noggin`);
  }
  return { def, key: hasNoggin ? normalize(noggin) : null };
}

/** @public Check that `value` has `def`'s declared type. */
export function checkSettingValue(def: SettingDefinition, value: unknown): void {
  if (!matchesSettingType(def.type, value)) {
    throw new NogginSettingsError('invalid-value', `'${def.id}' must be a ${def.type}; got ${JSON.stringify(value)}`);
  }
}

/** @public Every global value (no `noggin`), or every per-noggin value for `noggin`. */
export function settingsSnapshot(store: SettingsStore, noggin?: string): Record<string, unknown> {
  const kind = noggin === undefined ? 'global' : 'noggin';
  const values: Record<string, unknown> = {};
  for (const def of Object.values(SETTINGS) as SettingDefinition[]) {
    if (def.kind === kind) values[def.id] = store.get(def.id as SettingId, noggin);
  }
  return values;
}

/** Storage behind a document-backed store. Failures are NogginSettingsErrors. */
export interface SettingsBackend {
  /** Null when nothing is stored yet, undefined when it can't be read right now. */
  load(): SettingsDocument | null | undefined;
  /** Save what `change` makes of the stored document, and return it. May
   *  run `change` more than once. */
  update(change: (doc: SettingsDocument) => SettingsDocument, opts?: SetSettingOptions): SettingsDocument | Promise<SettingsDocument>;
  normalize?: (location: string) => string;
  onError?: (error: NogginSettingsError) => void;
}

export interface DocumentSettingsStore extends SettingsStore {
  /** Re-read the backend and fire changes for whatever differs. */
  refresh(): void;
}

/**
 * Shared by the file and browser stores. Reads once up front (falling back
 * to defaults and reporting if that fails); each `set` changes one value in
 * what's stored now, so concurrent writers only race on that value.
 * A backend that can't be read is never written.
 */
export function createDocumentSettingsStore(backend: SettingsBackend): DocumentSettingsStore {
  const listeners = new Set<(change: SettingChange) => void>();
  const report = (error: unknown) => {
    const err = error instanceof NogginSettingsError
      ? error
      : new NogginSettingsError('settings-io', String((error as Error)?.message ?? error), { cause: error });
    backend.onError?.(err);
  };

  let doc = emptySettingsDocument();
  try { doc = backend.load() ?? doc; } catch (err) { report(err); }

  function replace(next: SettingsDocument): void {
    const changes = diffSettingsDocuments(doc, next);
    doc = next;
    for (const change of changes) {
      for (const listener of [...listeners]) {
        try { listener(change); } catch { /* a listener's failure isn't the store's */ }
      }
    }
  }

  return {
    get(id, noggin) {
      const { def, key } = checkSettingAccess(id, noggin, backend.normalize);
      return readSetting(doc, def, key) as SettingValue<typeof id>;
    },
    async set(id, value, noggin, opts) {
      const { def, key } = checkSettingAccess(id, noggin, backend.normalize);
      checkSettingValue(def, value);
      const saved = backend.update((stored) => withSetting(stored, id, value, key), opts);
      replace(saved instanceof Promise ? await saved : saved);
    },
    onDidChange(listener) {
      listeners.add(listener);
      return { dispose: () => { listeners.delete(listener); } };
    },
    refresh() {
      try {
        const next = backend.load();
        if (next !== undefined) replace(next ?? emptySettingsDocument());
      } catch (err) { report(err); }
    },
  };
}
