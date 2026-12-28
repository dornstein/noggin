import { useEffect, useRef, type PointerEvent } from 'react';

/** How long the pointer must rest on something before its hover card opens. */
export const HOVER_OPEN_DELAY_MS = 500;
/** How long a hover card stays up after the pointer leaves. */
export const HOVER_CLOSE_DELAY_MS = 280;
/** Pointer travel (px) that counts as still moving, and restarts the wait. */
const MOVE_THRESHOLD_PX = 3;

/** Opens a hover card once the pointer rests, not while it's passing over. */
export function useHoverDwell({ open, delay, onOpen }: { open: boolean; delay: number; onOpen: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);

  const cancel = () => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);

  const schedule = () => {
    cancel();
    if (delay <= 0) {
      onOpen();
      return;
    }
    timer.current = setTimeout(() => {
      timer.current = null;
      onOpen();
    }, delay);
  };

  return {
    schedule,
    cancel,
    triggerProps: {
      onPointerEnter: (e: PointerEvent<HTMLElement>) => {
        lastPointer.current = { x: e.clientX, y: e.clientY };
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        if (open || timer.current === null || delay <= 0) return;
        const prev = lastPointer.current;
        if (prev && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < MOVE_THRESHOLD_PX) return;
        lastPointer.current = { x: e.clientX, y: e.clientY };
        if (prev) schedule();
      },
      onPointerLeave: () => {
        lastPointer.current = null;
        cancel();
      },
    },
  };
}
