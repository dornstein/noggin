// Per-noggin settings are keyed by the noggin's location. Callers hand
// locations over in whatever form they have (`C:\x\.noggin.yaml`,
// `file:///C:/x/.noggin.yaml`, `/home/me/.noggin.yaml`), so the key is a
// normalized form: file locations become `file://` URLs with a lowercase
// drive letter; locations in any other scheme are kept as given.
//
// Pure string work, so it runs in browsers too. Relative paths are
// rejected here; the Node file store resolves them first.

import { NogginSettingsError } from './errors.ts';

const WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\/]/;
const UNC_PATH = /^[\\/]{2}[^\\/]/;
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

/** @public The settings-file key for the noggin at `location`. */
export function nogginSettingsKey(location: string): string {
  if (typeof location !== 'string' || !location.trim()) {
    throw new NogginSettingsError('invalid-noggin', 'a noggin location is required');
  }
  if (WINDOWS_DRIVE_PATH.test(location) || UNC_PATH.test(location)) {
    return fileUrl(location.replace(/\\/g, '/'));
  }
  if (location.startsWith('/')) return fileUrl(location);
  if (/^file:/i.test(location)) {
    let url: URL;
    try { url = new URL(location); }
    catch { throw new NogginSettingsError('invalid-noggin', `not a valid file URL: ${location}`); }
    return lowercaseDrive(url.href);
  }
  if (SCHEME.test(location)) return location;
  throw new NogginSettingsError('invalid-noggin', `noggin location must be absolute: ${location}`);
}

/** Whether it's a noggin's URI (`file:///…`, `https://…`, `memory://…`), and not a path. */
export function isNogginUri(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z][a-z0-9+.-]*:\/\/\S/i.test(value);
}

function fileUrl(slashedPath: string): string {
  const prefix = slashedPath.startsWith('//') ? 'file:' : slashedPath.startsWith('/') ? 'file://' : 'file:///';
  return lowercaseDrive(new URL(prefix + slashedPath).href);
}

function lowercaseDrive(href: string): string {
  return href.replace(/^file:\/\/\/([A-Za-z]):/, (_m, drive: string) => `file:///${drive.toLowerCase()}:`);
}
