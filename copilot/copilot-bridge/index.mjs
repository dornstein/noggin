// The only file that imports the Copilot SDK, so everything else can be tested without it.

import { CanvasError, createCanvas, joinSession } from '@github/copilot-sdk/extension';

import { createCopilotBridge } from './bridge.mjs';

export const copilot = createCopilotBridge({ CanvasError, createCanvas, joinSession });
