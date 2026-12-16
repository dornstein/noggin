// Persistent per-group pin state for foldable popup menu submenus.
//
// Each foldable menu group (submenu) can live in one of two modes when the
// viewport has room for flyouts:
//   - unpinned (default): hover opens a flyout submenu; clicking the outline
//     pin (or the row) pins it inline.
//   - pinned: expanded inline directly inside the parent menu with a quiet
//     filled pin beside the downward chevron; clicking the filled pin unpins
//     and immediately pops it back out as a flyout.
//
// In narrow panes where flyouts cannot fit horizontally, menus fold inline
// ephemerally per open without mutating the user's wide-mode pins.

import { useSyncExternalStore } from 'react';

const MENU_PINS_STORAGE_KEY = 'noggin.menuPins.v1';

const listeners = new Set<() => void>();
let cachedPins: Set<string> | null = null;

function readPinsFromStorage(): Set<string> {
  if (cachedPins) return cachedPins;
  const out = new Set<string>();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(MENU_PINS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          for (const v of parsed) {
            if (typeof v === 'string' && v.length > 0) out.add(v);
          }
        }
      }
    }
  } catch {
    /* ignore storage errors in restricted environments */
  }
  cachedPins = out;
  return cachedPins;
}

function writePinsToStorage(pins: Set<string>): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(MENU_PINS_STORAGE_KEY, JSON.stringify([...pins]));
    }
  } catch {
    /* ignore storage errors in restricted environments */
  }
}

function notify(): void {
  for (const fn of [...listeners]) fn();
}

export function isMenuGroupPinned(pinId: string): boolean {
  return readPinsFromStorage().has(pinId);
}

export function setMenuGroupPinned(pinId: string, pinned: boolean): void {
  const prev = readPinsFromStorage();
  const has = prev.has(pinId);
  if (has === pinned) return;
  const next = new Set(prev);
  if (pinned) next.add(pinId);
  else next.delete(pinId);
  cachedPins = next;
  writePinsToStorage(next);
  notify();
}

export function toggleMenuGroupPinned(pinId: string): boolean {
  const next = !isMenuGroupPinned(pinId);
  setMenuGroupPinned(pinId, next);
  return next;
}

/** Clear all remembered menu-group pins (primarily for unit tests). */
export function resetPinnedMenuGroups(): void {
  cachedPins = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(MENU_PINS_STORAGE_KEY);
    }
  } catch {
    /* ignore */
  }
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Reactively subscribe to whether a foldable menu group is pinned inline. */
export function useMenuGroupPinned(pinId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => isMenuGroupPinned(pinId),
    () => false,
  );
}
