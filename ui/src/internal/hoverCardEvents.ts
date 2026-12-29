import type { SyntheticEvent } from 'react';

const stop = (e: SyntheticEvent) => e.stopPropagation();

/**
 * For a hover card opened from something in a row. The card is portaled, but its
 * React events still reach the row, which would select, open, or drag the item.
 */
export const keepEventsInCard = {
  onPointerDown: stop,
  onMouseDown: stop,
  onClick: stop,
  onDoubleClick: stop,
  onContextMenu: stop,
  onDragStart: stop,
};
