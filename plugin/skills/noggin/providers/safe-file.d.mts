// AUTO-SYNCED FROM engine/providers/safe-file.d.mts — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// Types for safe-file.mjs. Internal: only the file provider and the settings
// file use it, and it isn't one of the package's exports.

export const SAVE_TIMEOUT_MS: number;

export class SafeFileError extends Error {
  readonly reason: 'empty' | 'gone' | 'held' | 'denied' | 'timeout';
}

export interface FileReaderOptions {
  hadContents?: boolean;
  missingIsNew?: boolean;
  anyContents?: boolean;
  settleMs?: number;
}

export interface FileContents {
  bytes: Uint8Array | null;
  stamp: string | null;
}

export function fileStamp(file: string): string | null;

export function createReader(file: string, opts?: FileReaderOptions): { attempt(): FileContents | null };

export function readFileSafely(file: string, opts?: FileReaderOptions & { timeoutMs?: number }): Promise<FileContents>;

export function saveFile<T>(
  file: string,
  change: (bytes: Uint8Array | null) => { next: string | Uint8Array | null; value: T },
  opts?: FileReaderOptions & { deadline?: number; signal?: AbortSignal; onStep?: (step: number) => void | Promise<void> },
): Promise<FileContents & { value: T }>;
