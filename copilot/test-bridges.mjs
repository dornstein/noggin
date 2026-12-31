// For tests: the real bridges, over a stand-in for Copilot's session.

import { createCopilotBridge } from './copilot-bridge/bridge.mjs';
import { createVsCodeBridge } from './vscode-bridge/bridge.mjs';

export function bridgesOver(session, { graceMs, ...vscodeDeps } = {}) {
  const copilot = createCopilotBridge({ joinSession: async () => session, graceMs });
  void copilot.join();
  return { copilot, vscode: createVsCodeBridge({ callTool: copilot.callTool, hasTool: copilot.hasTool, graceMs, ...vscodeDeps }) };
}
