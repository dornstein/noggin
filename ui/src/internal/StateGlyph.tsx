// The one picture of an item's state, used everywhere an item's state
// shows: tree rows, the details pane, the Related panel, the close
// dialog, and the agent todo panel. A plain text symbol, the same one
// the agent-facing text tree uses (the engine's STATE_MARKS):
//   ready        ○  (U+25CB)
//   waiting      ⊖  (U+2296; pending, with a prerequisite that isn't done)
//   in progress  ◑  (U+25D1)
//   paused       ⦷  (U+29B7)
//   done         ✓  (U+2713)
// Callers color it (currentColor) with the state color tokens.

import type { ItemStatus } from '@noggin/engine';

export type ItemState = 'ready' | 'waiting' | 'in_progress' | 'paused' | 'done';

/** The state to show; the first that applies wins: done, paused, in progress, waiting, ready. */
export function stateOf(item: { status: ItemStatus; paused?: boolean; waiting?: boolean }): ItemState {
  if (item.status === 'done') return 'done';
  if (item.paused) return 'paused';
  if (item.status === 'in_progress') return 'in_progress';
  return item.waiting ? 'waiting' : 'ready';
}

/** Short display name for each state. */
export const STATE_NAME: Record<ItemState, string> = {
  ready: 'Ready',
  waiting: 'Waiting',
  in_progress: 'In progress',
  paused: 'Paused',
  done: 'Done',
};

/**
 * The symbol for each state. A copy of the engine's `STATE_MARKS`
 * (a test keeps them equal): importing the engine's runtime here would
 * pull it into every UI bundle.
 */
export const STATE_MARK: Readonly<Record<ItemState, string>> = {
  ready: '○',
  waiting: '⊖',
  in_progress: '◑',
  paused: '⦷',
  done: '✓',
};

/** The state's symbol in a `size`-pixel square, so rows line up. */
export function StateGlyph({ state, size = 14 }: { state: ItemState; size?: number }) {
  return (
    <span className="noggin-state-glyph" aria-hidden="true" style={{ fontSize: size }}>
      {STATE_MARK[state]}
    </span>
  );
}
