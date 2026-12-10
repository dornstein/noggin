// Desktop Host pane stack persistence (localStorage) + one-time legacy
// MRU migration helper.
//
// Bucket 3 (Host state): open panes, expanded/collapsed flags, and
// splitter weights live in Desktop's localStorage (`noggin:stack:v1`),
// strictly isolated from Copilot Canvas's host state.
//
// Bucket 2 (User state): shared `recents` live in ~/.noggin/settings.json
// via `useSetting('recents')`. On first launch after upgrading from the
// sidebar build, `readLegacyMruUris()` lets Desktop seed the shared
// `recents` setting once if it is still empty.

import type { NogginStackEntry, NogginStackSnapshot } from '@noggin/ui';

const STACK_KEY = 'noggin:stack:v1';
const LEGACY_MRU_KEY = 'noggin:mru:v1';

export function loadDesktopStack(initialLocation: string | null): NogginStackSnapshot {
  if (initialLocation === 'memory://demo') {
    return {
      panes: [{ uri: 'memory://demo', expanded: true, weight: 1 }],
      focusedUri: 'memory://demo',
    };
  }
  try {
    const raw = localStorage.getItem(STACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NogginStackSnapshot>;
      if (Array.isArray(parsed.panes)) {
        const panes: NogginStackEntry[] = [];
        for (const p of parsed.panes) {
          if (p && typeof p.uri === 'string' && p.uri.trim()) {
            panes.push({
              uri: p.uri,
              expanded: Boolean(p.expanded),
              weight: typeof p.weight === 'number' && Number.isFinite(p.weight) && p.weight > 0 ? p.weight : 1,
            });
          }
        }
        return {
          panes,
          focusedUri: typeof parsed.focusedUri === 'string' ? parsed.focusedUri : (panes[0]?.uri ?? null),
        };
      }
    }
  } catch { /* fall through */ }

  if (initialLocation) {
    return {
      panes: [{ uri: initialLocation, expanded: true, weight: 1 }],
      focusedUri: initialLocation,
    };
  }
  return { panes: [], focusedUri: null };
}

export function saveDesktopStack(snapshot: NogginStackSnapshot): void {
  try {
    localStorage.setItem(STACK_KEY, JSON.stringify(snapshot));
  } catch { /* ignore quota */ }
}

/** Return legacy localStorage MRU URIs sorted most-recent-first for a
 *  one-time seed of the shared User `recents` setting. */
export function readLegacyMruUris(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LEGACY_MRU_KEY) || '{}');
    if (!raw || typeof raw !== 'object') return [];
    return Object.entries(raw as Record<string, unknown>)
      .filter((entry): entry is [string, string] => typeof entry[0] === 'string' && Boolean(entry[0]) && typeof entry[1] === 'string')
      .sort((a, b) => b[1].localeCompare(a[1]))
      .map(([uri]) => uri);
  } catch {
    return [];
  }
}
