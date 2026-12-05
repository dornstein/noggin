// Test-only stand-in for the host's attribution. The UI calls verbs
// without `by`; hosts hand it a RemoteNoggin opened with `by: 'user'`,
// which fills it in. Tests that drive an in-process memory noggin wrap
// it with this so the engine's required `by` is present.

import type { Noggin } from '@noggin/engine';

const MUTATING_VERBS = new Set(['add', 'move', 'done', 'edit', 'note', 'delete', 'link']);

export function withBy<T extends Noggin>(noggin: T, by = 'test'): T {
  return new Proxy(noggin, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof prop === 'string' && MUTATING_VERBS.has(prop) && typeof value === 'function') {
        return (opts: object) => value.call(target, { by, ...opts });
      }
      return value;
    },
  });
}
