// Settings for UI components. Hosts wrap their app in
// <NogginSettingsProvider store={...}> with a SettingsStore from
// @noggin/settings (file, browser) or @noggin/rpc (createRemoteSettings);
// components read and write through useSetting. Without a provider, a
// setting starts at its default and lives only in that component.

import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { SETTINGS, type SettingId, type SettingValue, type SettingsStore } from '@noggin/settings';

const SettingsContext = createContext<SettingsStore | null>(null);

/** @public Props for {@link NogginSettingsProvider}. */
export interface NogginSettingsProviderProps {
  /** Where settings are read from and saved to. `null` keeps them in memory. */
  store: SettingsStore | null;
  children?: ReactNode;
}

/** Sync global motion preference onto `<html>` so CSS `@media (prefers-reduced-motion)` rules respect it. */
function MotionPreferenceBridge() {
  const [ignoreReducedMotion] = useSetting('ui.ignoreReducedMotion');
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (ignoreReducedMotion) root.dataset.nogginIgnoreReducedMotion = 'true';
    else delete root.dataset.nogginIgnoreReducedMotion;
    return () => {
      delete root.dataset.nogginIgnoreReducedMotion;
    };
  }, [ignoreReducedMotion]);
  return null;
}

/** @public Supplies the {@link SettingsStore} that {@link useSetting} reads and writes. */
export function NogginSettingsProvider({ store, children }: NogginSettingsProviderProps) {
  return (
    <SettingsContext.Provider value={store}>
      <MotionPreferenceBridge />
      {children}
    </SettingsContext.Provider>
  );
}

/**
 * @public
 * A setting's current value and a setter. Per-noggin settings need
 * `noggin` (the noggin's location). Failed saves are logged and returned
 * as the third tuple entry; the value the store reports stays on screen.
 */
export function useSetting<K extends SettingId>(
  id: K,
  noggin?: string,
): [SettingValue<K>, (value: SettingValue<K>) => void, string | null] {
  const store = useContext(SettingsContext);
  const needsNoggin = SETTINGS[id].kind === 'noggin';
  const effectiveStore = store && (!needsNoggin || !!noggin) ? store : null;
  const scope = needsNoggin ? noggin : undefined;
  const [local, setLocal] = useState(() => SETTINGS[id].default as SettingValue<K>);
  const [error, setError] = useState<string | null>(null);

  const subscribe = useCallback((onChange: () => void) => {
    if (!effectiveStore) return () => {};
    const sub = effectiveStore.onDidChange((change) => { if (change.id === id) onChange(); });
    return () => sub.dispose();
  }, [effectiveStore, id]);
  const value = useSyncExternalStore(
    subscribe,
    () => (effectiveStore ? effectiveStore.get(id, scope) : local),
  );

  const setValue = useCallback((next: SettingValue<K>) => {
    setError(null);
    if (!effectiveStore) { setLocal(() => next); return; }
    effectiveStore.set(id, next, scope).catch((err: unknown) => {
      console.warn(`[noggin] couldn't save setting '${id}':`, err);
      setError(err instanceof Error ? err.message : String(err));
    });
  }, [effectiveStore, id, scope]);

  return [value, setValue, error];
}
