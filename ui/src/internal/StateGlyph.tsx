// The one picture of an item's state, used everywhere an item's state
// shows: tree rows, the details pane, the Related panel, the close
// dialog, and the agent todo panel.
//   ready        ○
//   waiting      stop sign: octagon with a bar (pending, with a
//                prerequisite that isn't done)
//   in progress  ◐
//   paused       ⏸ in a circle
//   done         ✓ (filled)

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

const STROKE = { stroke: 'currentColor', strokeWidth: 1.4, fill: 'none' } as const;

export function StateGlyph({ state, size = 14 }: { state: ItemState; size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      {state === 'done' ? (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="M11.78 5.72a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L4.22 8.78a.75.75 0 1 1 1.06-1.06L7 9.44l3.72-3.72a.75.75 0 0 1 1.06 0Z" fill="var(--noggin-canvas-bg)" />
        </>
      ) : state === 'waiting' ? (
        <>
          <path d="M5.5 2h5L14 5.5v5L10.5 14h-5L2 10.5v-5Z" {...STROKE} strokeLinejoin="round" />
          <path d="M5.25 8h5.5" {...STROKE} strokeWidth={1.8} strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="6" {...STROKE} />
          {state === 'in_progress' && <path d="M8 4a4 4 0 0 1 0 8Z" fill="currentColor" />}
          {state === 'paused' && <path d="M6.5 5.5v5M9.5 5.5v5" {...STROKE} strokeWidth={1.6} strokeLinecap="round" />}
        </>
      )}
    </svg>
  );
}
