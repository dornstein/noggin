// Shared hover + keyboard-focus expansion controller for the three floating
// edge palettes (Views, Tools, and States).
//
// Invariants:
// - Stay open while the pointer is hovering the palette (clicking buttons inside
//   never force-collapses it or causes close->open flicker).
// - Only keyboard focus (not pointer clicks or Radix focus restoration after a
//   pointer-driven menu close) pins a palette open when the pointer is outside.
// - Open once the pointer rests on the palette, not while it's passing over, and
//   not after a click that already did what the user came for.
// - Grace on close (avoids flicker when moving across rows or into a submenu).

import { useCallback, useEffect, useRef, useState, type FocusEvent, type MouseEvent, type PointerEvent } from 'react';
import { HOVER_OPEN_DELAY_MS, useHoverDwell } from './useHoverDwell';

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
  /** Grace period before collapsing after pointer/focus leaves (ms). */
  readonly closeGraceMs?: number;
  /** Optional callback fired when the palette finishes collapsing. */
  readonly onCollapse?: () => void;
}

export interface HoverExpandPaletteController {
  readonly expanded: boolean;
  readonly collapseNow: () => void;
  readonly containerProps: {
    onMouseEnter: (event: MouseEvent<HTMLElement>) => void;
    onMouseLeave: () => void;
    onPointerEnter: (event: PointerEvent<HTMLElement>) => void;
    onPointerMove: (event: PointerEvent<HTMLElement>) => void;
    onPointerLeave: () => void;
    onPointerDown: () => void;
    onFocus: (event: FocusEvent<HTMLElement>) => void;
    onBlur: (event: FocusEvent<HTMLElement>) => void;
  };
}

export function useHoverExpandPalette({
  pinnedOpen = false,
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

  const containerRef = useRef<HTMLElement | null>(null);
  const pointerInsideRef = useRef(false);
  const keyboardFocusInsideRef = useRef(false);
  const ignoreReturnedFocusRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dwell = useHoverDwell({
    open: expanded,
    delay: HOVER_OPEN_DELAY_MS,
    onOpen: () => {
      if (pointerInsideRef.current) setExpanded(true);
    },
  });

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current === null) return;
    clearTimeout(closeTimerRef.current);
    closeTimerRef.current = null;
  }, []);

  const scheduleCollapse = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      if (containerRef.current?.matches(':hover')) pointerInsideRef.current = true;
      if (pointerInsideRef.current || keyboardFocusInsideRef.current || pinnedOpenRef.current) return;
      setExpanded(false);
      onCollapseRef.current?.();
    }, closeGraceMs);
  }, [clearCloseTimer, closeGraceMs]);

  const collapseNow = () => {
    dwell.cancel();
    clearCloseTimer();
    pointerInsideRef.current = false;
    keyboardFocusInsideRef.current = false;
    setExpanded(false);
    onCollapseRef.current?.();
  };

  // Synchronize with owned menus (e.g. Skills or More): hold open while a menu
  // is open, and schedule a clean collapse when it closes if the pointer left.
  useEffect(() => {
    const wasPinned = prevPinnedRef.current;
    prevPinnedRef.current = pinnedOpen;
    if (pinnedOpen) {
      clearCloseTimer();
      setExpanded(true);
    } else if (wasPinned) {
      // React counts the menu as inside the palette, and sends no leave when
      // the menu goes away under the pointer.
      if (!containerRef.current?.matches(':hover')) pointerInsideRef.current = false;
      // Focus goes back to the menu's button, which browsers can report as
      // keyboard focus even after a click.
      ignoreReturnedFocusRef.current = lastInputModality === 'pointer';
      if (!pointerInsideRef.current && !keyboardFocusInsideRef.current) scheduleCollapse();
    }
  }, [pinnedOpen, clearCloseTimer, scheduleCollapse]);

  useEffect(() => clearCloseTimer, [clearCloseTimer]);

  const onMouseEnter = (event: MouseEvent<HTMLElement>) => {
    containerRef.current = event.currentTarget;
    pointerInsideRef.current = true;
    clearCloseTimer();
    if (!expandedRef.current) dwell.schedule();
  };

  const onMouseLeave = () => {
    pointerInsideRef.current = false;
    dwell.cancel();
    scheduleCollapse();
  };

  const onFocus = (event: FocusEvent<HTMLElement>) => {
    // Focus in an open menu reaches here too; `pinnedOpen` covers that.
    if (!event.currentTarget.contains(event.target)) return;
    const returned = ignoreReturnedFocusRef.current;
    ignoreReturnedFocusRef.current = false;
    if (lastInputModality === 'keyboard' || (!returned && matchesFocusVisible(event.target))) {
      keyboardFocusInsideRef.current = true;
      dwell.cancel();
      clearCloseTimer();
      setExpanded(true);
    }
  };

  const onBlur = (event: FocusEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    keyboardFocusInsideRef.current = false;
    if (!pointerInsideRef.current && !pinnedOpenRef.current) {
      scheduleCollapse();
    }
  };

  return {
    expanded: expanded || pinnedOpen,
    collapseNow,
    containerProps: {
      ...dwell.triggerProps,
      onPointerDown: dwell.cancel,
      onMouseEnter,
      onMouseLeave,
      onFocus,
      onBlur,
    },
  };
}
