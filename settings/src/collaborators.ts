// What each collaborator is doing on this machine: when it last used noggin,
// the item it's reading, and its folder and branch. Kept in `state.db`, never
// in a noggin. See docs/plans/2026-12-live-chat-details-in-database.md.
//
// No Node here: the views use these types.

import type { NotificationDisposable } from './notifications.ts';

/** The item a collaborator read last. */
export interface CollaboratorReading {
  readonly nogginUri: string;
  readonly key: string;
  readonly at: string;
}

export interface CollaboratorDetails {
  /** The same id the noggins use. */
  readonly id: string;
  /** App that runs its session, such as `vscode`. Whoever saves the folder gives it. */
  readonly host?: string;
  readonly workspace?: string;
  /** True when `workspace` is a git worktree. */
  readonly worktree?: boolean;
  readonly branch?: string;
  /** When it last used noggin. */
  readonly seenAt: string;
  readonly reading?: CollaboratorReading;
}

/**
 * What to change. Anything left out stays as it is. `host`, `worktree`, and
 * `branch` describe `workspace`, so they count only along with it.
 */
export type CollaboratorChanges = Partial<Omit<CollaboratorDetails, 'id'>>;

export interface CollaboratorStore {
  list(): CollaboratorDetails[];
  /** Without `seenAt`, changes only a collaborator that's already there. */
  save(id: string, changes: CollaboratorChanges): Promise<void>;
  onDidChange(listener: () => void): NotificationDisposable;
}

const isNewer = (at: string, than: string | undefined): boolean => than === undefined || Date.parse(at) > Date.parse(than);

/** Returns the same `rows` if nothing differs. */
export function applyCollaboratorChanges(
  rows: readonly CollaboratorDetails[],
  id: string,
  changes: CollaboratorChanges,
): readonly CollaboratorDetails[] {
  const before = rows.find((row) => row.id === id);
  if (!before && !changes.seenAt) return rows;

  const after: { -readonly [K in keyof CollaboratorDetails]: CollaboratorDetails[K] } = before
    ? { ...before }
    : { id, seenAt: changes.seenAt! };
  if (changes.seenAt && isNewer(changes.seenAt, before?.seenAt)) after.seenAt = changes.seenAt;
  if (changes.reading && isNewer(changes.reading.at, before?.reading?.at)) after.reading = changes.reading;
  if (changes.workspace) {
    const isSameFolder = before?.workspace === changes.workspace && before.host === changes.host;
    after.host = changes.host;
    after.workspace = changes.workspace;
    // In the same folder, a missing one means "not known".
    after.worktree = (changes.worktree ?? (isSameFolder && before.worktree)) || undefined;
    after.branch = changes.branch || (isSameFolder ? before.branch : undefined);
  }

  const isSame = before && (Object.keys(after) as (keyof CollaboratorDetails)[]).every((field) => after[field] === before[field]);
  if (isSame) return rows;
  return before ? rows.map((row) => (row === before ? after : row)) : [...rows, after];
}
