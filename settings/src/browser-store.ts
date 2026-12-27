// Settings in browser storage, for hosts with no Node side (the docs
// playground). Same document format as the settings file, kept under one
// storage key; other tabs' writes arrive through the `storage` event.

import {
  emptySettingsDocument,
  parseSettingsDocument,
  serializeSettingsDocument,
} from './document.ts';
import type { NogginSettingsError } from './errors.ts';
import { createDocumentSettingsStore, type SettingsStore } from './store.ts';

/** @public Options for {@link createBrowserSettingsStore}. */
export interface BrowserSettingsStoreOptions {
  /** Default: `globalThis.localStorage`. */
  storage?: Storage;
  /** Storage key. Default: `'noggin.settings'`. */
  key?: string;
  /** Called when stored settings can't be read or written. */
  onError?: (error: NogginSettingsError) => void;
}

/** @public A {@link SettingsStore} that can be disposed. */
export interface DisposableSettingsStore extends SettingsStore {
  dispose(): void;
}

/** @public A settings store kept in browser storage. */
export function createBrowserSettingsStore(opts: BrowserSettingsStoreOptions = {}): DisposableSettingsStore {
  const storage = opts.storage ?? globalThis.localStorage;
  const key = opts.key ?? 'noggin.settings';
  const source = `browser storage '${key}'`;
  const load = () => {
    const text = storage.getItem(key);
    return text === null ? null : parseSettingsDocument(text, source);
  };
  const store = createDocumentSettingsStore({
    load,
    update(change) {
      const next = change(load() ?? emptySettingsDocument());
      storage.setItem(key, serializeSettingsDocument(next));
      return next;
    },
    onError: opts.onError,
  });

  const onStorage = (e: StorageEvent) => { if (e.key === key || e.key === null) store.refresh(); };
  const canListen = !opts.storage && typeof window !== 'undefined';
  if (canListen) window.addEventListener('storage', onStorage);

  return {
    get: store.get,
    set: store.set,
    onDidChange: store.onDidChange,
    dispose() { if (canListen) window.removeEventListener('storage', onStorage); },
  };
}
