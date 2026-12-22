import type { ReactNode } from 'react';
import { createBrowserSettingsStore } from '@noggin/settings/browser';

import { NogginSettingsProvider } from '../../settings';

/**
 * A `render` wrapper with in-memory settings, so an item card's chevron works,
 * and every card starting expanded or compact.
 */
export async function cardSettings(expanded: boolean) {
  const data = new Map<string, string>();
  const store = createBrowserSettingsStore({
    storage: {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    } as Storage,
  });
  await store.set('item.cardExpanded', expanded);
  return ({ children }: { children: ReactNode }) => (
    <NogginSettingsProvider store={store}>{children}</NogginSettingsProvider>
  );
}
