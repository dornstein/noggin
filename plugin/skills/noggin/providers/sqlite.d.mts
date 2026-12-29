// AUTO-SYNCED FROM engine/providers/sqlite.d.mts — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// Types for sqlite.mjs: the part of Node's SQLite that noggin uses. Internal,
// and not one of the package's exports.

export type SqliteValue = string | number | null;

export interface SqliteStatement {
  get(...params: SqliteValue[]): Record<string, unknown> | undefined;
  all(...params: SqliteValue[]): Record<string, unknown>[];
  run(...params: SqliteValue[]): unknown;
}

export interface SqliteDatabase {
  readonly isTransaction: boolean;
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

export function openDatabase(file: string): SqliteDatabase;
export function pause(file?: string): Promise<void>;
export function takeTurn(file: string, deadline: number, signal?: AbortSignal): Promise<(() => void) | null>;
export function isBusy(error: unknown): boolean;
export function isCantOpen(error: unknown): boolean;
export function isDamaged(error: unknown): boolean;
