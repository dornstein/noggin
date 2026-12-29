// AUTO-SYNCED FROM engine/providers/file.d.mts — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// Type declarations for engine/providers/file.mjs.
//
// Importing this module side-effect-registers a provider under the
// `file://` scheme with the engine's `providers` registry. The
// `fileProvider` symbol is exposed for callers that want to register
// or unregister it programmatically.

import type { CancelOptions, Noggin, NogginProvider, NogginStore } from '../noggin-api.mjs';

/**
 * @public
 * The file provider's Noggin implementation. Registered automatically
 * on import under the `file` scheme.
 */
export const fileProvider: NogginProvider;

/**
 * @public
 * Convenience factory: open a file-backed noggin from a raw filesystem
 * path. Accepts absolute paths, paths relative to `process.cwd()`,
 * and `~`-prefixed paths. The right entry point for hosts whose user
 * input is a real OS path (file dialogs, drop targets, CLI argv);
 * hosts that work with URIs end-to-end should prefer
 * `openNoggin('file://...')` instead.
 */
export function openFileNoggin(
  filePath: string,
  opts?: Record<string, unknown>,
): Promise<NogginStore>;

/** @public Options for {@link createFileNoggin}. */
export interface CreateFileNogginOptions extends CancelOptions {
  /** Title for the new noggin. Overrides the one from `from`. */
  title?: string;
  /** Copy everything in this noggin, whatever its provider. */
  from?: Noggin;
  /** Replace the file if there is one. Without this, it's left alone. */
  replace?: boolean;
}

/**
 * @public
 * Save a new noggin at `filePath`, and return its URI. An existing file is
 * left alone, unless `replace` is set. Takes the same paths as
 * {@link openFileNoggin}.
 */
export function createFileNoggin(filePath: string, opts?: CreateFileNogginOptions): Promise<string>;

/** @public Result of {@link resolveAttachmentTarget}. */
export type ResolvedAttachmentTarget =
  | { kind: 'url'; url: string }
  | { kind: 'file'; path: string };

/**
 * @public
 * Normalize a raw attachment target for storage (git-root / noggin-dir relative
 * POSIX path, `~/...`, `file:///...`, or pass-through URL).
 */
export function normalizeAttachmentTarget(
  rawTarget: string,
  nogginLocation?: string,
): string;

/**
 * @public
 * Resolve a stored attachment target against `nogginLocation` to either a URL
 * or an absolute local filesystem path.
 */
export function resolveAttachmentTarget(
  target: string,
  nogginLocation?: string,
): ResolvedAttachmentTarget;
