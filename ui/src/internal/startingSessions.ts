// Items whose new session is still being created. Shared by every card that
// shows the item, so they all look busy and none can start a second one.

import { useSyncExternalStore } from 'react';
import type { NogginSkillItemTarget } from '../types.js';

const starting = new Set<string>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Start a session for an item, unless one is already being created for it. */
export async function startItemSession(
  target: NogginSkillItemTarget,
  start: (target: NogginSkillItemTarget) => void | Promise<void>,
): Promise<void> {
  if (starting.has(target.key)) return;
  starting.add(target.key);
  notify();
  try {
    await start(target);
  } finally {
    starting.delete(target.key);
    notify();
  }
}

/** True while a new session is being created for the item. */
export function useIsStartingSession(itemKey: string): boolean {
  return useSyncExternalStore(subscribe, () => starting.has(itemKey), () => false);
}
