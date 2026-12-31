// Settings for a noggin that's only shown for a while.

import {
  SETTINGS,
  nogginSettingsKey,
  type SettingChange,
  type SettingId,
  type SettingValue,
  type SettingsStore,
} from '@noggin/settings';

/** Settings noggin remembers from what the user does, which a demo isn't. */
const REMEMBERED: ReadonlySet<SettingId> = new Set([
  'item.recentCommands', 'menus.pinned', 'quickAdd.action', 'quickAdd.collapsed', 'recents',
]);

/** @public The user's settings, except for what mustn't be saved. */
export interface PassingSettings extends SettingsStore {
  /** Use this value in place of the user's, without saving it. */
  override<K extends SettingId>(id: K, value: SettingValue<K>): void;
  /** Go back to the user's value. */
  clear(id: SettingId): void;
}

/**
 * The user's settings, for showing `noggin` without saving anything about it.
 * It starts out looking like the noggin `like`.
 */
export function passingSettings(real: SettingsStore, noggin: string, like?: string): PassingSettings {
  const ours = nogginSettingsKey(noggin);
  const kept = new Map<SettingId, unknown>();
  const listeners = new Set<(change: SettingChange) => void>();
  const isOurs = (location?: string) => location !== undefined && nogginSettingsKey(location) === ours;
  const isKept = (id: SettingId, location?: string) => kept.has(id) && (location === undefined || isOurs(location));
  const emit = (change: SettingChange) => { for (const listener of [...listeners]) listener(change); };
  const keep = (id: SettingId, value: unknown, location?: string) => {
    kept.set(id, value);
    emit({ id, value, ...(location === undefined ? {} : { noggin: ours }) });
  };

  if (like !== undefined) {
    for (const id of Object.keys(SETTINGS) as SettingId[]) {
      if (SETTINGS[id].kind === 'noggin') kept.set(id, real.get(id, like));
    }
  }

  return {
    get: <K extends SettingId>(id: K, location?: string) =>
      (isKept(id, location) ? kept.get(id) as SettingValue<K> : real.get(id, location)),
    async set(id, value, location, opts) {
      if (isOurs(location) || REMEMBERED.has(id)) {
        keep(id, value, location);
        return;
      }
      if (location === undefined) kept.delete(id);
      await real.set(id, value, location, opts);
    },
    onDidChange(listener) {
      listeners.add(listener);
      const others = real.onDidChange((change) => { if (!isKept(change.id, change.noggin)) listener(change); });
      return {
        dispose() {
          listeners.delete(listener);
          others.dispose();
        },
      };
    },
    override: (id, value) => keep(id, value),
    clear(id) {
      if (kept.delete(id)) emit({ id, value: real.get(id) });
    },
  };
}
