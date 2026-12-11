// The settings file's document format, and pure helpers over it.
//
//   {
//     "format": "noggin-settings",
//     "version": 1,
//     "global":  { "theme": "dark" },
//     "noggins": { "file:///c:/repo/.noggin.yaml": { "item.titlePrefix": "none" } }
//   }
//
// Values for ids this version doesn't declare, or with the wrong type, are
// ignored on read (the default applies) but kept on write, so an older
// host never erases a newer host's settings.

import {
  SETTINGS,
  matchesSettingType,
  sameSettingValue,
  type SettingDefinition,
  type SettingId,
} from './definitions.ts';
import { NogginSettingsError } from './errors.ts';
import type { SettingChange } from './store.ts';

/** @public Format marker every settings file carries. */
export const SETTINGS_FORMAT = 'noggin-settings';
/** @public The settings-file version this package reads and writes. */
export const SETTINGS_FORMAT_VERSION = 1;

/** @public The parsed settings file. */
export interface SettingsDocument {
  format: typeof SETTINGS_FORMAT;
  version: typeof SETTINGS_FORMAT_VERSION;
  global: Record<string, unknown>;
  noggins: Record<string, Record<string, unknown>>;
}

export function emptySettingsDocument(): SettingsDocument {
  return { format: SETTINGS_FORMAT, version: SETTINGS_FORMAT_VERSION, global: {}, noggins: {} };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parse settings-file text. Throws `corrupt-settings` for anything that
 *  isn't a version-1 noggin settings document. */
export function parseSettingsDocument(text: string, source: string): SettingsDocument {
  let raw: unknown;
  try { raw = JSON.parse(text); }
  catch (err) {
    throw new NogginSettingsError('corrupt-settings', `${source} isn't valid JSON: ${(err as Error).message}`);
  }
  if (!isPlainObject(raw) || raw.format !== SETTINGS_FORMAT) {
    throw new NogginSettingsError('corrupt-settings', `${source} isn't a noggin settings file (no "format": "${SETTINGS_FORMAT}")`);
  }
  if (raw.version !== SETTINGS_FORMAT_VERSION) {
    throw new NogginSettingsError('corrupt-settings', `${source} has settings version ${JSON.stringify(raw.version)}; this noggin understands version ${SETTINGS_FORMAT_VERSION}`);
  }
  const global = raw.global ?? {};
  const noggins = raw.noggins ?? {};
  if (!isPlainObject(global) || !isPlainObject(noggins) || !Object.values(noggins).every(isPlainObject)) {
    throw new NogginSettingsError('corrupt-settings', `${source} has a malformed "global" or "noggins" section`);
  }
  return {
    ...raw,
    format: SETTINGS_FORMAT,
    version: SETTINGS_FORMAT_VERSION,
    global,
    noggins: noggins as Record<string, Record<string, unknown>>,
  };
}

export function serializeSettingsDocument(doc: SettingsDocument): string {
  return JSON.stringify(doc, null, 2) + '\n';
}

/** The effective value: the stored one when it has the right type, else the default. */
export function readSetting(doc: SettingsDocument, def: SettingDefinition, key: string | null): unknown {
  const scope = key === null ? doc.global : doc.noggins[key];
  const stored = scope?.[def.id];
  return matchesSettingType(def.type, stored) ? stored : def.default;
}

/** A copy of `doc` with one value changed. */
export function withSetting(doc: SettingsDocument, id: SettingId, value: unknown, key: string | null): SettingsDocument {
  if (key === null) return { ...doc, global: { ...doc.global, [id]: value } };
  return { ...doc, noggins: { ...doc.noggins, [key]: { ...doc.noggins[key], [id]: value } } };
}

/** Every effective value that differs between two documents. */
export function diffSettingsDocuments(before: SettingsDocument, after: SettingsDocument): SettingChange[] {
  const changes: SettingChange[] = [];
  const nogginKeys = new Set([...Object.keys(before.noggins), ...Object.keys(after.noggins)]);
  for (const def of Object.values(SETTINGS) as SettingDefinition[]) {
    const id = def.id as SettingId;
    if (def.kind === 'global') {
      const value = readSetting(after, def, null);
      if (!sameSettingValue(value, readSetting(before, def, null))) changes.push({ id, value });
      continue;
    }
    for (const noggin of nogginKeys) {
      const value = readSetting(after, def, noggin);
      if (!sameSettingValue(value, readSetting(before, def, noggin))) changes.push({ id, value, noggin });
    }
  }
  return changes;
}
