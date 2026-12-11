// Public surface of @noggin/settings: platform-neutral (no Node or DOM
// APIs). The Node file store lives at `@noggin/settings/file`; the
// browser-storage store at `@noggin/settings/browser`.

export {
  SETTINGS,
  isSettingId,
  matchesSettingType,
  sameSettingValue,
  type SettingDefinition,
  type SettingId,
  type SettingKind,
  type SettingType,
  type SettingValue,
  type SkillSettingRecord,
  type SkillSettingScope,
} from './definitions.ts';
export { NogginSettingsError, type NogginSettingsErrorCode } from './errors.ts';
export { nogginSettingsKey } from './normalize.ts';
export {
  SETTINGS_FORMAT,
  SETTINGS_FORMAT_VERSION,
  type SettingsDocument,
} from './document.ts';
export {
  checkSettingAccess,
  checkSettingValue,
  settingsSnapshot,
  type SettingChange,
  type SettingsDisposable,
  type SettingsStore,
} from './store.ts';
