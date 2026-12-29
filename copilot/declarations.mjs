// Declarations for the noggin Copilot SDK extension: the canvas and the
// native tools, which extension.mjs registers (plus handlers).
//
// There is deliberately no extension.json: without one the runtime starts
// the extension with the session, which its hooks and its MCP switch-off
// need (request-driven activation only covers tool, canvas, and command
// demand).
//
// The tools are the MCP server's tool table (mcp/tools.mjs). Every tool
// that targets a noggin keeps `noggin` required (no implicit default).

import { TOOLS } from '../mcp/tools.mjs';
import { CANVAS_TOOL_DECLARATIONS } from './canvas-tools.mjs';

export { CANVAS_TOOL_DECLARATIONS };

export const WORKSPACE_NOGGIN_FILE = '.noggin.yaml';

export const CANVAS = {
  id: 'noggin-workspace',
  displayName: 'Noggin',
  description: "Shows this chat's open noggin live (one open noggin per chat, with the noggin's title on the tab) plus the agent's own read-only todo list for this chat.",
  inputSchema: {
    type: 'object',
    properties: {
      noggin: {
        type: 'string',
        description: 'Optional URI of a noggin to open in this chat\'s canvas (replacing any currently open noggin; e.g. `file:///...`, `https://...`; bare paths resolve against the workspace root or `~`). Omit to show or focus the canvas with its current noggin.',
      },
      thisChat: {
        type: 'boolean',
        description: 'Set true to have the canvas start on "This chat" (only the items this chat has worked on) instead of "Everything". Only matters when the canvas isn\'t already open.',
      },
    },
    additionalProperties: false,
  },
};

const NOGGIN_PARAM_DESCRIPTION = 'Canonical URI of the noggin to operate on (e.g. `file:///...`, `https://...`; bare paths resolve against the workspace root or `~`). Required on every tool call.';

function withNogginDescription(schema) {
  const properties = schema.properties ?? {};
  if (!('noggin' in properties)) return schema;
  return {
    ...schema,
    properties: { ...properties, noggin: { ...properties.noggin, description: NOGGIN_PARAM_DESCRIPTION } },
  };
}

export const TOOL_DECLARATIONS = TOOLS.map((tool) => ({
  name: tool.name,
  description: tool.description,
  parameters: withNogginDescription(tool.inputSchema),
}));
