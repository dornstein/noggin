// Settings for UI components. Hosts wrap their app in
// <NogginSettingsProvider store={...}> with a SettingsStore from
// @noggin/settings (file, browser) or @noggin/rpc (createRemoteSettings);
// components read and write through useSetting. Without a provider, a
// setting starts at its default and lives only in that component.

import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { SETTINGS, type SettingId, type SettingValue, type SettingsStore } from '@noggin/settings';
import { toAnimations } from './internal/animations';
import { startWork } from './work.js';

const SettingsContext = createContext<SettingsStore | null>(null);

/** @public Props for {@link NogginSettingsProvider}. */
export interface NogginSettingsProviderProps {
  /** Where settings are read from and saved to. `null` keeps them in memory. */
  store: SettingsStore | null;
  children?: ReactNode;
}

/** Sync the global motion settings onto `<html>` so CSS animations and `@media (prefers-reduced-motion)` rules respect them. */
function MotionPreferenceBridge() {
  const [ignoreReducedMotion] = useSetting('ui.ignoreReducedMotion');
  const [animations] = useSetting('ui.animations');
  const off = toAnimations(animations) === 'off';
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    if (ignoreReducedMotion) root.dataset.nogginIgnoreReducedMotion = 'true';
    else delete root.dataset.nogginIgnoreReducedMotion;
    return () => {
      delete root.dataset.nogginIgnoreReducedMotion;
    };
  }, [ignoreReducedMotion]);
  useEffect(() => {
    if (!off || typeof document === 'undefined') return;
    const root = document.documentElement;
    root.dataset.nogginAnimations = 'off';
    return () => {
      delete root.dataset.nogginAnimations;
    };
  }, [off]);
  return null;
}

/** Inside another provider, whose settings the page as a whole follows. */
const IsNested = createContext(false);

/** @public Supplies the {@link SettingsStore} that {@link useSetting} reads and writes. */
export function NogginSettingsProvider({ store, children }: NogginSettingsProviderProps) {
  const isNested = useContext(IsNested);
  return (
    <SettingsContext.Provider value={store}>
      {!isNested && <MotionPreferenceBridge />}
      <IsNested.Provider value>{children}</IsNested.Provider>
    </SettingsContext.Provider>
  );
}

/** The spot for saving settings: the button that opens them. */
export const SETTINGS_SPOT = 'settings';

/** The {@link WorkSpec.name} of saving one setting. */
export const settingWork = (id: SettingId, noggin = ''): string => `${id}:${noggin}`;

/** A setting's current value, and a way to save it for a UI that shows how that goes itself. */
export function useSavedSetting<K extends SettingId>(
  id: K,
  noggin?: string,
): [SettingValue<K>, (value: SettingValue<K>, opts?: { readonly signal?: AbortSignal }) => Promise<void>] {
  const store = useContext(SettingsContext);
  const needsNoggin = SETTINGS[id].kind === 'noggin';
  const effectiveStore = store && (!needsNoggin || !!noggin) ? store : null;
  const scope = needsNoggin ? noggin : undefined;
  const [local, setLocal] = useState(() => SETTINGS[id].default as SettingValue<K>);

  const subscribe = useCallback((onChange: () => void) => {
    if (!effectiveStore) return () => {};
    const sub = effectiveStore.onDidChange((change) => { if (change.id === id) onChange(); });
    return () => sub.dispose();
  }, [effectiveStore, id]);
  const value = useSyncExternalStore(
    subscribe,
    () => (effectiveStore ? effectiveStore.get(id, scope) : local),
  );

  const save = useCallback(async (next: SettingValue<K>, opts?: { readonly signal?: AbortSignal }) => {
    if (effectiveStore) await effectiveStore.set(id, next, scope, opts);
    else setLocal(() => next);
  }, [effectiveStore, id, scope]);

  return [value, save];
}

/**
 * @public
 * A setting's current value and a setter. Per-noggin settings need
 * `noggin` (the noggin's location). A save that's slow or that failed shows
 * on the button that opens the settings, and beside the setting itself there.
 */
export function useSetting<K extends SettingId>(
  id: K,
  noggin?: string,
): [SettingValue<K>, (value: SettingValue<K>) => void] {
  const [value, save] = useSavedSetting(id, noggin);
  const setValue = useCallback((next: SettingValue<K>) => {
    void startWork(
      { spot: SETTINGS_SPOT, name: settingWork(id, noggin), doing: 'Saving settings', edit: true },
      (signal) => save(next, { signal }),
    );
  }, [save, id, noggin]);
  return [value, setValue];
}
