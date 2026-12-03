// Declarations for the noggin Copilot SDK extension: the canvas and the
// native tools. extension.mjs registers these (plus handlers), and
// scripts/sync-skill.mjs writes the same objects to extension.json so the
// runtime can list them without starting the extension. Deriving both from
// one module keeps them from drifting.
//
// The tools are the MCP server's tool table (mcp/tools.mjs) with the
// `noggin` parameter made optional: omitted, it means this workspace's
// noggin.

import { TOOLS } from '../mcp/tools.mjs';

export const WORKSPACE_NOGGIN_FILE = '.noggin.yaml';

export const CANVAS = {
  id: 'noggin-workspace',
  displayName: 'Noggin',
  description: "Shows a live view of this workspace's noggin (working-memory tree): the active item, open and done items, and their notes. A separate read-only panel shows the agent's own todo list for this session.",
  inputSchema: {
    type: 'object',
    properties: {
      noggin: {
        type: 'string',
        description: `Location of the noggin to show (path or file:// URI; relative paths resolve against the workspace root). Defaults to ${WORKSPACE_NOGGIN_FILE} at the workspace root.`,
      },
    },
    additionalProperties: false,
  },
};

const NOGGIN_PARAM_DESCRIPTION = `Location of the noggin to operate on (path or file:// URI; relative paths resolve against the workspace root). Omit to use this workspace's noggin: ${WORKSPACE_NOGGIN_FILE} at the workspace root.`;

function withOptionalNoggin(schema) {
  const properties = schema.properties ?? {};
  if (!('noggin' in properties)) return schema;
  const { required: _required, ...rest } = schema;
  const required = (schema.required ?? []).filter((k) => k !== 'noggin');
  return {
    ...rest,
    properties: { ...properties, noggin: { ...properties.noggin, description: NOGGIN_PARAM_DESCRIPTION } },
    ...(required.length ? { required } : {}),
  };
}

export const TOOL_DECLARATIONS = TOOLS.map((tool) => ({
  name: tool.name,
  description: tool.description,
  parameters: withOptionalNoggin(tool.inputSchema),
}));

/** The extension.json contents (Copilot SDK "start on first use" manifest). */
export function extensionManifest() {
  return {
    version: 1,
    initialization: 'module',
    canvases: [CANVAS],
    tools: TOOL_DECLARATIONS,
  };
}
