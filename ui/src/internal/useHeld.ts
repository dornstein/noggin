import { useRef } from 'react';

/**
 * Keeps showing what it last did for as long as `isHeld` says to, so rows don't
 * move from under a field the user is typing in. A new `showing`, such as
 * another filter, always shows what's live.
 */
export function useHeld<T>(live: T, showing: string, isHeld: (shown: T) => boolean): T {
  const last = useRef({ shown: live, showing });
  if (last.current.showing !== showing || !isHeld(last.current.shown)) last.current = { shown: live, showing };
  return last.current.shown;
}
