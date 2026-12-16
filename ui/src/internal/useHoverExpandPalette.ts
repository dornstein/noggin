// Shared hover + keyboard-focus expansion controller for the three floating
// edge palettes (Views, Tools, and States).
//
// Invariants:
// - Stay open while the pointer is hovering the palette (clicking buttons inside
//   never force-collapses it or causes close->open flicker).
// - Only keyboard focus (not pointer clicks or Radix focus restoration after a
//   pointer-driven menu close) pins a palette open when the pointer is outside.
// - Smooth debounce on open (avoids accidental edge-brush flashes) and grace on
//   close (avoids flicker when moving across rows or into a submenu).

import { useCallback, useEffect, useRef, useState, type FocusEvent } from 'react';

type InputModality = 'pointer' | 'keyboard';

let lastInputModality: InputModality = 'pointer';
let modalityListenersInstalled = false;

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta']);

function ensureModalityListeners(): void {
  if (modalityListenersInstalled || typeof window === 'undefined') return;
  modalityListenersInstalled = true;
  const markPointer = () => { lastInputModality = 'pointer'; };
  const markKeyboard = (event: KeyboardEvent) => {
    if (!MODIFIER_KEYS.has(event.key)) lastInputModality = 'keyboard';
  };
  window.addEventListener('pointerdown', markPointer, true);
  window.addEventListener('mousedown', markPointer, true);
  window.addEventListener('keydown', markKeyboard, true);
}

function matchesFocusVisible(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  try {
    return target.matches(':focus-visible');
  } catch {
    return false;
  }
}

export interface UseHoverExpandPaletteOptions {
  /** Keep the palette expanded while an owned submenu / popup is open. */
  readonly pinnedOpen?: boolean;
  /** Delay before expanding on pointer enter (ms). */
  readonly openDelayMs?: number;
  /** Grace period before collapsing after pointer/focus leaves (ms). */
  readonly closeGraceMs?: number;
  /** Optional callback fired when the palette finishes collapsing. */
  readonly onCollapse?: () => void;
}

export interface HoverExpandPaletteController {
  readonly expanded: boolean;
  readonly collapseNow: () => void;
  readonly containerProps: {
    onMouseEnter: () => void;
    onMouseLeave: () => void;
    onFocus: (event: FocusEvent<HTMLElement>) => void;
    onBlur: (event: FocusEvent<HTMLElement>) => void;
  };
}

export function useHoverExpandPalette({
  pinnedOpen = false,
  openDelayMs = 110,
  closeGraceMs = 200,
  onCollapse,
}: UseHoverExpandPaletteOptions = {}): HoverExpandPaletteController {
  ensureModalityListeners();

  const [expanded, setExpanded] = useState(false);
  const expandedRef = useRef(false);
  expandedRef.current = expanded;

  const pinnedOpenRef = useRef(pinnedOpen);
  const prevPinnedRef = useRef(pinnedOpen);
  pinnedOpenRef.current = pinnedOpen;

  const onCollapseRef = useRef(onCollapse);
  onCollapseRef.current = onCollapse;

  const pointerInsideRef = useRef(false);
  const keyboardFocusInsideRef = useRef(false);
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleExpand = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (expandedRef.current || openTimerRef.current !== null) return;
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null;
      if (pointerInsideRef.current || keyboardFocusInsideRef.current || pinnedOpenRef.current) {
        setExpanded(true);
      }
    }, openDelayMs);
  }, [openDelayMs]);

  const scheduleCollapse = useCallback(() => {
    if (openTimerRef.current !== null) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      if (pointerInsideRef.current || keyboardFocusInsideRef.current || pinnedOpenRef.current) return;
      setExpanded(false);
      onCollapseRef.current?.();
    }, closeGraceMs);
  }, [closeGraceMs]);

  const collapseNow = useCallback(() => {
    clearTimers();
    pointerInsideRef.current = false;
    keyboardFocusInsideRef.current = false;
    setExpanded(false);
    onCollapseRef.current?.();
  }, [clearTimers]);

  // Synchronize with owned menus (e.g. Skills or More): hold open while a menu
  // is open, and schedule a clean collapse when it closes if the pointer left.
  useEffect(() => {
    const wasPinned = prevPinnedRef.current;
    prevPinnedRef.current = pinnedOpen;
    if (pinnedOpen) {
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      setExpanded(true);
    } else if (wasPinned && !pointerInsideRef.current && !keyboardFocusInsideRef.current) {
      scheduleCollapse();
    }
  }, [pinnedOpen, scheduleCollapse]);

  useEffect(() => clearTimers, [clearTimers]);

  const onMouseEnter = useCallback(() => {
    pointerInsideRef.current = true;
    scheduleExpand();
  }, [scheduleExpand]);

  const onMouseLeave = useCallback(() => {
    pointerInsideRef.current = false;
    scheduleCollapse();
  }, [scheduleCollapse]);

  const onFocus = useCallback((event: FocusEvent<HTMLElement>) => {
    if (lastInputModality === 'keyboard' || matchesFocusVisible(event.target)) {
      keyboardFocusInsideRef.current = true;
      clearTimers();
      setExpanded(true);
    }
  }, [clearTimers]);

  const onBlur = useCallback((event: FocusEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    keyboardFocusInsideRef.current = false;
    if (!pointerInsideRef.current && !pinnedOpenRef.current) {
      scheduleCollapse();
    }
  }, [scheduleCollapse]);

  return {
    expanded: expanded || pinnedOpen,
    collapseNow,
    containerProps: {
      onMouseEnter,
      onMouseLeave,
      onFocus,
      onBlur,
    },
  };
}
