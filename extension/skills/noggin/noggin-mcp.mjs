#!/usr/bin/env node
// AUTO-SYNCED FROM mcp/noggin-mcp.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// noggin MCP server — exposes the noggin verbs over the Model Context Protocol
// via stdio. Hosts that can't see the VS Code language-model tools (GitHub
// Copilot CLI, Claude Code, Codex) can spawn this server to get the same
// toolset.
//
// Multi-noggin: every tool call requires a `noggin` parameter, a canonical
// location string (e.g. `~/.noggin.yaml`, `./.noggin.yaml`, `file:///abs/path`).
// The server opens that noggin per call, caches the result for the lifetime
// of the process, and routes the verb to it. There is no server-wide default
// and no env-var fallback — every call carries the noggin it operates on so
// agents can work with multiple noggins in one session.
//
// Wire-up (varies by host):
//   - Codex CLI: declared in plugin/.codex-plugin/plugin.json
//   - Claude Code / GitHub Copilot CLI: user adds an mcpServers entry pointing here
//   - VS Code (outside the extension): user adds the same to .vscode/mcp.json
//
// The protocol layer (request parsing, schema validation, stdio framing) is
// provided by @modelcontextprotocol/sdk. Tool bodies just call the existing
// in-process API and wrap results in the same JSON envelope the CLI emits.

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

import { formatSuccess, formatError } from '@noggin/engine';
import { TOOLS, openNogginByLocation } from './tools.mjs';
import url from 'node:url';
import pkg from './package.json' with { type: 'json' };
import { mcpErrorMessage } from './error-messages.mjs';

// Bundled clients (Codex plugin) and direct runs (npx noggin-mcp) both pick
// up the version from package.json — esbuild inlines the JSON, Node imports
// it at runtime.
const PKG = { name: 'noggin-mcp', version: pkg.version };

// Re-exported so the docs site can render a generated tool reference
// without spawning the server.
export { TOOLS };

// Only attach the stdio transport when this file is the entry point. Importing
// the module (e.g. from the docs generator) must not start a server.
if (typeof process !== 'undefined' && Array.isArray(process.argv) && process.argv[1] &&
    import.meta.url === url.pathToFileURL(process.argv[1]).href) {
  const server = new Server(PKG, { capabilities: { tools: {} } });
  // Loaded here, not at the top, so importing this module (the docs
  // generator does) doesn't load @noggin/settings, which ships as TypeScript.
  const { openFileSettingsStore } = await import('@noggin/settings/file');
  const settings = openFileSettingsStore({
    onError: (error) => { process.stderr.write(`noggin-mcp: settings: ${error.message}\n`); },
  });

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params;
    const tool = TOOLS.find((t) => t.name === name);
    const verb = name.replace(/^noggin_/, '').replace(/_/g, '-');
    // Changes are attributed to the client that named itself in the MCP
    // handshake (e.g. `agent:claude-code`).
    const by = `agent:${server.getClientVersion()?.name || 'mcp'}`;
    if (!tool) {
      const envelope = formatError({ verb, error: new Error(`unknown tool: ${name}`) });
      envelope.error.message = mcpErrorMessage({ verb, ...envelope.error });
      return { isError: true, content: [{ type: 'text', text: JSON.stringify(envelope, null, 2) }] };
    }
    try {
      let data;
      if (tool.skipNoggin) {
        data = await tool.handler(args, undefined, by, settings);
      } else {
        const location = typeof args.noggin === 'string' ? args.noggin.trim() : '';
        if (!location) throw new Error('`noggin` parameter is required: pass the canonical location of the noggin to operate on (e.g. "~/.noggin.yaml")');
        const noggin = await openNogginByLocation(location);
        data = await tool.handler(args, noggin, by, settings);
      }
      const envelope = formatSuccess({ verb, data });
      return { content: [{ type: 'text', text: JSON.stringify(envelope, null, 2) }] };
    } catch (err) {
      const envelope = formatError({ verb, error: err });
      envelope.error.message = mcpErrorMessage({ verb, ...envelope.error });
      return { isError: true, content: [{ type: 'text', text: JSON.stringify(envelope, null, 2) }] };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}
