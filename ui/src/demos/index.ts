// Every demo, in the order they're listed. A demo gets ready in `setup` and
// shows its thing in `play`; see ./framework.ts for what each may rely on.

import type { DemoApp } from './app.js';
import type { Demo } from './framework.js';
import { ADDING } from './adding.js';
import { CARDS } from './cards.js';
import { CHANGING } from './changing.js';
import { CHATS } from './chats.js';

/** @public The demos noggin comes with, for {@link DemoBar}. */
export const DEMOS: readonly Demo<DemoApp>[] = [...ADDING, ...CHANGING, ...CHATS, ...CARDS];
