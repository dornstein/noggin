// What demos can see, do, and ask for in a window that shows noggins.

import type { ComponentType, ReactNode } from 'react';
import type { Noggin } from '@noggin/engine';
import type { SettingsStore } from '@noggin/settings';

/** @public How {@link DemoApp.showForNow} shows a noggin. */
export interface ShowForNowOptions {
  /** Wraps everything that shows the noggin. */
  readonly around?: ComponentType<{ children?: ReactNode }>;
  /**
   * What running a skill does, on an item or on the noggin. The real thing
   * never happens there, so without this it isn't offered.
   */
  readonly onRunSkill?: (skillName: string, itemKey?: string) => void;
  /** The same, for starting a new chat from an item. */
  readonly onStartNewSession?: (itemKey: string) => void;
}

/** @public What an app gives {@link DemoBar} so demos can work with it. */
export interface DemoApp {
  /** The noggin on screen. */
  noggin(): Noggin | null;
  /** Open a noggin without showing it. `openOpts` are for its provider. */
  openNoggin(location: string, openOpts?: Record<string, unknown>): Promise<Noggin>;
  /**
   * Show a noggin in place of the one the user has open, which stays theirs:
   * nothing is saved about the switch. Returns how to go back, which also
   * closes it. If the user has already moved on, going back does nothing.
   */
  showForNow(noggin: Noggin, opts?: ShowForNowOptions): () => void;
  /** The user's real settings. */
  readonly settings: SettingsStore;
}
