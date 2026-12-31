// What every demo is made with.

import type { DemoApp } from './app.js';
import type { Demo } from './framework.js';

/** Time to see what the last step did. */
export const WATCH_MS = 1800;

export const demo = <Ready>(demo: Demo<DemoApp, Ready>): Demo<DemoApp> => demo;
