// The one picture of an item's state, used everywhere an item's state
// shows: tree rows, the details pane, and the close dialog.
//   open    ○
//   waiting ◷  (open, with an open prerequisite)
//   done    ✓ (filled)

export type ItemState = 'open' | 'waiting' | 'done';

export function stateOf(done: boolean, waiting?: boolean): ItemState {
  if (done) return 'done';
  return waiting ? 'waiting' : 'open';
}

export function StateGlyph({ state, size = 14 }: { state: ItemState; size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      {state === 'done' ? (
        <>
          <circle cx="8" cy="8" r="7" fill="currentColor" />
          <path d="M11.78 5.72a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L4.22 8.78a.75.75 0 1 1 1.06-1.06L7 9.44l3.72-3.72a.75.75 0 0 1 1.06 0Z" fill="var(--noggin-canvas-bg)" />
        </>
      ) : (
        <>
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.4" fill="none" />
          {state === 'waiting' && (
            <path d="M8 4.75V8l2.25 1.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          )}
        </>
      )}
    </svg>
  );
}

/** Tooltip / accessible label for the button that flips an item's state. */
export function stateActionLabel(state: ItemState): string {
  if (state === 'done') return 'Reopen';
  if (state === 'waiting') return 'Mark done (waiting on prerequisites)';
  return 'Mark done';
}
