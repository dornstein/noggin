// The one picture of an item's state, used everywhere an item's state
// shows: tree rows, the details pane, the Related panel, the close
// dialog, and the agent todo panel. A plain text symbol, the same one
// the agent-facing text tree uses (the engine's STATE_MARKS):
//   draft        ◌  (U+25CC)
//   ready        ○  (U+25CB)
//   waiting      ⊖  (U+2296; pending, with a prerequisite that isn't done)
//   in progress  ◑  (U+25D1)
//   paused       ⦷  (U+29B7)
//   done         ✓  (U+2713)
//   archived     ⌹  (U+2339; UI renders as a Banker's Box framing the
//                    item's underlying state, or an empty box standalone)
// Callers color it (currentColor) with the state color tokens.

import type { ItemStatus } from '@noggin/engine';

export type ItemState = 'draft' | 'ready' | 'waiting' | 'in_progress' | 'paused' | 'done' | 'archived';
export type LiveItemState = Exclude<ItemState, 'archived'>;

/** The state to show; the first that applies wins: archived, done, paused, in progress, draft, waiting, ready. */
export function stateOf(item: { status: ItemStatus; paused?: boolean; archived?: boolean; waiting?: boolean }): ItemState {
  if (item.archived) return 'archived';
  return underlyingStateOf(item);
}

/**
 * Effective state for grouping and state filtering: matches {@link stateOf},
 * except that an unfinished, unarchived item under a paused, unarchived
 * ancestor is effectively `'paused'`.
 */
export function effectiveStateOf(
  item: { status: ItemStatus; paused?: boolean; archived?: boolean; waiting?: boolean },
  pausedAncestor = false,
): ItemState {
  if (item.archived) return 'archived';
  if (item.status === 'done') return 'done';
  if (item.paused || pausedAncestor) return 'paused';
  return underlyingStateOf(item);
}

/** The item's non-archived state (ignoring `archived`), so archived items can display their underlying state. */
export function underlyingStateOf(item: { status: ItemStatus; paused?: boolean; waiting?: boolean }): LiveItemState {
  if (item.status === 'done') return 'done';
  if (item.paused) return 'paused';
  if (item.status === 'in_progress') return 'in_progress';
  if (item.status === 'draft') return 'draft';
  return item.waiting ? 'waiting' : 'ready';
}

/** Human-readable state label, including the underlying state for archived items (e.g. "Archived (Done)"). */
export function stateLabelOf(item: { status: ItemStatus; paused?: boolean; archived?: boolean; waiting?: boolean }): string {
  const base = underlyingStateOf(item);
  return item.archived ? `${STATE_NAME.archived} (${STATE_NAME[base]})` : STATE_NAME[base];
}

/** Short display name for each state. */
export const STATE_NAME: Record<ItemState, string> = {
  draft: 'Draft',
  ready: 'Ready',
  waiting: 'Waiting',
  in_progress: 'In progress',
  paused: 'Paused',
  done: 'Done',
  archived: 'Archived',
};

/**
 * The symbol for each state. A copy of the engine's `STATE_MARKS`
 * (a test keeps them equal): importing the engine's runtime here would
 * pull it into every UI bundle.
 */
export const STATE_MARK: Readonly<Record<ItemState, string>> = {
  draft: '◌',
  ready: '○',
  waiting: '⊖',
  in_progress: '◑',
  paused: '⦷',
  done: '✓',
  archived: '⌹',
};

/**
 * The state's symbol in a `size`-pixel square, so rows line up.
 * Pass `archived` alongside a live `state` to wrap that underlying state
 * symbol in the Banker's Box overlay without changing the slot size.
 */
export function StateGlyph({
  state,
  archived = false,
  size = 14,
}: {
  state: ItemState;
  archived?: boolean;
  size?: number;
}) {
  if (archived && state !== 'archived') {
    return (
      <span
        className="noggin-state-glyph is-archived"
        aria-hidden="true"
        style={{ fontSize: size }}
      >
        <span className="noggin-state-glyph-inner">{STATE_MARK[state]}</span>
      </span>
    );
  }
  if (state === 'archived') {
    return (
      <span
        className="noggin-state-glyph is-archived is-archived-empty"
        aria-hidden="true"
        style={{ fontSize: size }}
      >
        <span className="noggin-state-glyph-handle" />
      </span>
    );
  }
  return (
    <span className="noggin-state-glyph" aria-hidden="true" style={{ fontSize: size }}>
      {STATE_MARK[state]}
    </span>
  );
}
