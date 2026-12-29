#!/usr/bin/env node
// AUTO-SYNCED FROM mcp/noggin-mcp.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// noggin MCP server — exposes the noggin verbs over the Model Context Protocol
// via stdio. MCP-capable agent hosts (GitHub Copilot CLI, Claude Code,
// Codex, Cursor, VS Code) can spawn this server to get the complete noggin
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
//   - VS Code: user adds the same to .vscode/mcp.json
//
// The protocol layer (request parsing, schema validation, stdio framing) is
// provided by @modelcontextprotocol/sdk. Tool bodies just call the existing
// in-process API and return the text the agent reads (see toolResultText in
// ./tools.mjs): a compact text tree for show and the changed item for the
// verbs that change one.

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

import { TOOLS, openNogginByLocation, disposeCachedNoggins, activityOf, toolResultText, toolErrorText } from './tools.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';
import pkg from './package.json' with { type: 'json' };

// Bundled clients (Codex plugin) and direct runs (npx noggin-mcp) both pick
// up the version from package.json — esbuild inlines the JSON, Node imports
// it at runtime.
const PKG = { name: 'noggin-mcp', version: pkg.version };

/**
 * Move off the plugin install directory if the host spawned us with cwd inside
 * it. On Windows, a process's cwd holds a kernel directory handle that blocks
 * `copilot plugin update` from replacing the directory (os error 32).
 */
export function releasePluginCwd(scriptPath) {
  try {
    const scriptDir = path.dirname(path.resolve(scriptPath));
    const pluginRoot = path.resolve(scriptDir, '..', '..');
    const isPlugin = fs.existsSync(path.join(pluginRoot, 'plugin.json'))
      || fs.existsSync(path.join(pluginRoot, '.codex-plugin', 'plugin.json'));
    if (!isPlugin) return;
    const norm = (p) => {
      const resolved = fs.existsSync(p) ? fs.realpathSync(p) : path.resolve(p);
      return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    };
    const root = norm(pluginRoot);
    const cwd = norm(process.cwd());
    if (cwd === root || cwd.startsWith(root + path.sep)) {
      process.chdir(os.homedir());
    }
  } catch { /* best-effort: never block server startup */ }
}

// Re-exported so the docs site can render a generated tool reference
// without spawning the server.
export { TOOLS };

// Only attach the stdio transport when this file is the entry point. Importing
// the module (e.g. from the docs generator) must not start a server.
if (typeof process !== 'undefined' && Array.isArray(process.argv) && process.argv[1] &&
    import.meta.url === url.pathToFileURL(process.argv[1]).href) {
  releasePluginCwd(process.argv[1]);
  const server = new Server(PKG, { capabilities: { tools: {} } });
  // Loaded here, not at the top, so importing this module (the docs
  // generator does) doesn't load @noggin/settings, which ships as TypeScript.
  const { openFileSettingsStore } = await import('@noggin/settings/file');
  const { openStateDb } = await import('@noggin/settings/state-db');
  const { reconcileStaleItemNotifications } = await import('@noggin/settings/notifications');
  const settings = openFileSettingsStore({
    onError: (error) => { process.stderr.write(`noggin-mcp: settings: ${error.message}\n`); },
  });
  const state = openStateDb({
    onError: (error) => { process.stderr.write(`noggin-mcp: ${error.message}\n`); },
  });
  const notifications = state.cards;

  const ITEM_LIFECYCLE_TOOLS = new Set(['noggin_done', 'noggin_edit', 'noggin_delete']);

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params;
    const tool = TOOLS.find((t) => t.name === name);
    // Changes are attributed to the client that named itself in the MCP
    // handshake (e.g. `agent:claude-code`).
    const by = `agent:${server.getClientVersion()?.name || 'mcp'}`;
    if (!tool) {
      return { isError: true, content: [{ type: 'text', text: toolErrorText(name, new Error(`unknown tool: ${name}`)) }] };
    }
    try {
      let data;
      let noggin;
      if (tool.skipNoggin) {
        data = await tool.handler(args, undefined, by, settings, undefined, { notifications });
      } else {
        const location = typeof args.noggin === 'string' ? args.noggin.trim() : '';
        if (!location) throw new Error('`noggin` parameter is required: pass the canonical location of the noggin to operate on (e.g. "~/.noggin.yaml")');
        noggin = await openNogginByLocation(location, { watch: true });
        const trackLifecycle = ITEM_LIFECYCLE_TOOLS.has(tool.name);
        const beforeStates = trackLifecycle
          ? new Map(noggin.items.filter((it) => !it.linkTo).map((it) => [it.key, { status: it.status, archived: Boolean(it.archived) }]))
          : null;
        data = await tool.handler(args, noggin, by, settings, undefined, { notifications });
        if (beforeStates) {
          const justClosedKeys = new Set();
          const justArchivedKeys = new Set();
          for (const it of noggin.items) {
            if (it.linkTo) continue;
            const prev = beforeStates.get(it.key);
            if (!prev) continue;
            if (prev.status !== 'done' && it.status === 'done') justClosedKeys.add(it.key);
            if (!prev.archived && it.archived === true) justArchivedKeys.add(it.key);
          }
          await reconcileStaleItemNotifications(notifications, noggin.location, noggin.items, {
            ...(justClosedKeys.size > 0 ? { justClosedKeys } : {}),
            ...(justArchivedKeys.size > 0 ? { justArchivedKeys } : {}),
          }).catch(() => {});
        }
      }
      // Not awaited: it mustn't delay or fail the call.
      void state.collaborators.save(by, activityOf(tool, args, noggin)).catch(() => {});
      return { content: [{ type: 'text', text: toolResultText(tool, data, args) }] };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: toolErrorText(name, err) }] };
    }
  });

  const cleanup = () => {
    settings.dispose();
    state.dispose();
    void disposeCachedNoggins();
  };
  server.onclose = cleanup;
  process.stdin.once('end', cleanup);
  process.stdin.once('close', cleanup);

  const transport = new StdioServerTransport();
  await server.connect(transport);
}
