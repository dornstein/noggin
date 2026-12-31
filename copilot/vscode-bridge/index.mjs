// The one bridge to VS Code. Only this file imports VS Code's own module, which
// exists only while VS Code runs the extension.

import { copilot } from '../copilot-bridge/index.mjs';
import { createVsCodeBridge } from './bridge.mjs';

export const vscode = createVsCodeBridge({
  callTool: copilot.callTool,
  hasTool: copilot.hasTool,
  importHost: () => import('@vscode/agent-host'),
});
