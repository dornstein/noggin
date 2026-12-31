// What each collaborator is doing on this machine: when it last used noggin,
// the item it's reading, its folder and branch, and what it made or looked at.
// Kept in `state.db`, never in a noggin. See
// docs/plans/2026-12-live-chat-details-in-database.md and
// docs/plans/2026-12-chat-artifacts-on-collaborators.md.
//
// No Node here: the views use these types.

import type { NotificationDisposable } from './notifications.ts';

/** The item a collaborator read last. */
export interface CollaboratorReading {
  readonly nogginUri: string;
  readonly key: string;
  readonly at: string;
}

/** Something a collaborator made or looked at, outside the noggins. */
export interface CollaboratorAttachment {
  readonly kind: 'pull_request' | 'issue' | 'commit' | 'page' | 'file' | 'other';
  /** Web address, file address or path, or commit hash. */
  readonly target: string;
  readonly label?: string;
  /** `output` if it made it, `reference` if it only looked at it. */
  readonly role?: 'output' | 'reference';
}

export interface CollaboratorDetails {
  /** The same id the noggins use. */
  readonly id: string;
  /** App that runs its session, such as `vscode`. Whoever saves the folder or attachments gives it. */
  readonly host?: string;
  readonly workspace?: string;
  /** True when `workspace` is a git worktree. */
  readonly worktree?: boolean;
  readonly branch?: string;
  /** When it last used noggin. */
  readonly seenAt: string;
  readonly reading?: CollaboratorReading;
  /** Newest first. */
  readonly attachments?: readonly CollaboratorAttachment[];
}

/**
 * What to change. Anything left out stays as it is. `worktree` and `branch`
 * describe `workspace`, so they count only along with it, and `host` only along
 * with `workspace` or `attachments`. No `attachments` left is an empty list.
 */
export type CollaboratorChanges = Partial<Omit<CollaboratorDetails, 'id'>>;

export interface CollaboratorStore {
  list(): CollaboratorDetails[];
  /** Without `seenAt`, changes only a collaborator that's already there. */
  save(id: string, changes: CollaboratorChanges): Promise<void>;
  onDidChange(listener: () => void): NotificationDisposable;
}

const isNewer = (at: string, than: string | undefined): boolean => than === undefined || Date.parse(at) > Date.parse(than);

const isSameList = (a: readonly CollaboratorAttachment[], b: readonly CollaboratorAttachment[]): boolean => (
  a.length === b.length && a.every((entry, i) => (
    (['kind', 'target', 'label', 'role'] as const).every((field) => entry[field] === b[i][field])
  ))
);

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
  if ((changes.workspace || changes.attachments) && before?.host !== changes.host) {
    after.host = changes.host;
    after.workspace = after.worktree = after.branch = after.attachments = undefined;
  }
  if (changes.workspace) {
    const isSameFolder = after.workspace === changes.workspace;
    after.workspace = changes.workspace;
    // In the same folder, a missing one means "not known".
    after.worktree = (changes.worktree ?? (isSameFolder && after.worktree)) || undefined;
    after.branch = changes.branch || (isSameFolder ? after.branch : undefined);
  }
  if (changes.attachments && !isSameList(changes.attachments, after.attachments ?? [])) {
    after.attachments = changes.attachments.length > 0 ? changes.attachments : undefined;
  }

  const isSame = before && (Object.keys(after) as (keyof CollaboratorDetails)[]).every((field) => after[field] === before[field]);
  if (isSame) return rows;
  return before ? rows.map((row) => (row === before ? after : row)) : [...rows, after];
}
