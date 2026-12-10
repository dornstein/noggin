// Per-canvas-instance HTTP server. Serves the bundled canvas page (built
// from ./canvas/ into the plugin's canvas/ asset folder) and carries the
// page's multi-noggin noggin-rpc traffic:
//
//   GET  config              -> { location?, workspacePath, stack, stale, canReload? }
//   GET  workspace/noggins   -> { workspacePath, noggins }
//   GET  host-state          -> Canvas Host stack snapshot { panes, focusedUri }
//   PUT  host-state          -> persist Canvas Host stack snapshot
//   POST noggin/resolve      -> resolve bare path / ~ / URI -> { uri }
//   POST noggin/create       -> create a YAML noggin in workspace -> { uri }
//   POST noggin/recreate     -> recreate a missing local YAML noggin -> { uri }
//   POST noggin/save-copy    -> save local writable copy of a noggin -> { uri }
//   GET  rpc/events          -> SSE stream; one stream = one rpc connection
//                               with its own createNogginRpcServer
//   POST rpc/<conn>          -> JSON array of rpc messages, delivered in order
//   GET  todos/events        -> SSE stream of the agent's own todo list
//
// Bound to 127.0.0.1 on an ephemeral port; every route lives under a random
// token path segment, and the Host header must match, so other local pages
// can't drive it.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { openNoggin as engineOpenNoggin } from '../engine/noggin-api.mjs';
import '../engine/providers/http.mjs'; // registers http:// and https:// (read-only)
import { normalizeAttachmentTarget, resolveAttachmentTarget } from '../engine/providers/file.mjs';
import { createNogginRpcServer } from '../rpc/src/index.ts';
import { discoverWorkspaceNoggins } from './host-state.mjs';
import { createNodeProviderFlows, pickSaveFileNative, seedNogginYamlFile } from './os-dialogs.mjs';

const OS_PREFER_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.zip', '.7z', '.rar',
]);

const REVEAL_ONLY_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.com', '.msi', '.ps1', '.vbs', '.vbe',
  '.jse', '.wsf', '.wsh', '.scr', '.pif', '.cpl', '.sh', '.command', '.app',
]);

function findOnPath(names) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const name of names) {
    for (const dir of dirs) {
      const candidate = path.join(dir, name);
      if (fsSync.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function findVsCodeExecutable() {
  const preferInsiders = /insiders/i.test(
    `${process.execPath} ${process.env.VSCODE_IPC_HOOK_CLI ?? ''} ${process.env.VSCODE_GIT_ASKPASS_MAIN ?? ''} ${import.meta.url}`,
  );
  if (process.platform === 'win32') {
    const order = preferInsiders
      ? [
          { cmd: 'code-insiders.cmd', exe: 'Code - Insiders.exe' },
          { cmd: 'code.cmd', exe: 'Code.exe' },
        ]
      : [
          { cmd: 'code.cmd', exe: 'Code.exe' },
          { cmd: 'code-insiders.cmd', exe: 'Code - Insiders.exe' },
        ];
    for (const { cmd, exe } of order) {
      const found = findOnPath([cmd]);
      if (found) {
        const siblingExe = path.resolve(path.dirname(found), '..', exe);
        if (fsSync.existsSync(siblingExe)) return siblingExe;
      }
    }
    return null;
  }
  return findOnPath(preferInsiders ? ['code-insiders', 'code'] : ['code', 'code-insiders']);
}

function spawnDetached(command, args) {
  return new Promise((resolve) => {
    try {
      const child = spawn(command, args, {
        detached: true,
        stdio: 'ignore',
        shell: false,
        windowsHide: true,
      });
      child.once('error', () => resolve(false));
      child.once('spawn', () => {
        child.unref();
        resolve(true);
      });
    } catch {
      resolve(false);
    }
  });
}

async function openWithOsDefault(target, { reveal = false } = {}) {
  if (process.platform === 'win32') {
    if (reveal) return spawnDetached('explorer.exe', [`/select,${target}`]);
    return spawnDetached('rundll32.exe', ['url.dll,FileProtocolHandler', target]);
  }
  if (process.platform === 'darwin') {
    return spawnDetached('open', reveal ? ['-R', target] : [target]);
  }
  return spawnDetached('xdg-open', [reveal ? path.dirname(target) : target]);
}

async function defaultOpenAttachment(resolved) {
  if (resolved.kind === 'url') {
    if (!/^https?:\/\//i.test(resolved.url)) return { opened: false, status: 400, error: 'unsupported URL scheme' };
    const opened = await openWithOsDefault(resolved.url);
    return opened ? { opened: true, status: 200 } : { opened: false, status: 500, error: 'failed to open URL' };
  }
  if (!fsSync.existsSync(resolved.path)) {
    return { opened: false, status: 404, error: `File not found: ${resolved.path}` };
  }
  const ext = path.extname(resolved.path).toLowerCase();
  if (!OS_PREFER_EXTENSIONS.has(ext)) {
    const codeBin = findVsCodeExecutable();
    if (codeBin) {
      const opened = await spawnDetached(codeBin, ['--reuse-window', resolved.path]);
      if (opened) return { opened: true, status: 200 };
    }
  }
  const opened = await openWithOsDefault(resolved.path, { reveal: REVEAL_ONLY_EXTENSIONS.has(ext) });
  return opened ? { opened: true, status: 200 } : { opened: false, status: 500, error: `Could not open ${resolved.path}` };
}

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const HEARTBEAT_MS = 25_000;

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  // Radix and react-arborist position overlays and rows with inline styles.
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
].join('; ');

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('request body too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

// Server half of one page connection: rpc messages out as SSE `data:`
// lines, in via `deliver()` from the POST handler. Implements the rpc
// Transport contract (send / onMessage / onDisconnect / close).
function createSseTransport(res) {
  const messageHandlers = new Set();
  const disconnectHandlers = new Set();
  let closed = false;

  const transport = {
    send(message) {
      if (closed) throw new Error('canvas connection closed');
      res.write(`data: ${JSON.stringify(message)}\n\n`);
    },
    onMessage(handler) {
      messageHandlers.add(handler);
      return { dispose: () => { messageHandlers.delete(handler); } };
    },
    onDisconnect(handler) {
      if (closed) {
        queueMicrotask(handler);
        return { dispose: () => {} };
      }
      disconnectHandlers.add(handler);
      return { dispose: () => { disconnectHandlers.delete(handler); } };
    },
    close() {
      if (closed) return;
      closed = true;
      res.end();
      for (const handler of [...disconnectHandlers]) {
        try { handler(); } catch { /* swallow */ }
      }
      disconnectHandlers.clear();
      messageHandlers.clear();
    },
    deliver(message) {
      if (closed) return;
      for (const handler of [...messageHandlers]) handler(message);
    },
  };
  return transport;
}

function resolveUserInputToUri(rawInput, workspacePath) {
  const loc = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (!loc) throw new Error('location is required');
  if (/^file:\/\//i.test(loc)) return pathToFileURL(fileURLToPath(loc)).href;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(loc)) return loc;
  if (loc === '~' || loc.startsWith('~/') || loc.startsWith('~\\')) {
    return pathToFileURL(path.join(os.homedir(), loc.slice(1))).href;
  }
  const base = workspacePath || process.cwd();
  return pathToFileURL(path.resolve(base, loc)).href;
}

/**
 * Start a multi-noggin canvas server.
 * @returns {Promise<{ url: string, openNoggin(uri: string): void, setWorkspace(workspacePath: string | null, opts?: { ensureUri?: string | null }): void, close(): void }>}
 */
export async function startCanvasServer({
  location = null,
  workspacePath: initialWorkspacePath = null,
  hostState = null,
  providerFlows: customProviderFlows = null,
  assetsDir,
  agentTodos,
  settings,
  staleness,
  reloadExtensions,
  openAttachment = defaultOpenAttachment,
}) {
  // The built page is a flat folder; serve exactly the files it holds.
  const assets = new Set((await fs.readdir(assetsDir, { withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name));

  const token = crypto.randomBytes(16).toString('hex');
  const base = `/${token}/`;
  const connections = new Map();
  const todoStreams = new Map();
  let host = '';
  let reloading = false;
  let currentWorkspacePath = initialWorkspacePath;

  const providerFlows = customProviderFlows ?? createNodeProviderFlows({
    getWorkspacePath: () => currentWorkspacePath,
  });

  function broadcastEvent(event, payload) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const { res } of connections.values()) {
      try { res.write(frame); } catch { /* ignore closed stream */ }
    }
  }

  const unsubscribeStaleness = staleness?.subscribe(() => {
    broadcastEvent('stale', {});
  });
  const unsubscribeHostState = hostState?.onDidChange?.((state) => {
    broadcastEvent('host-state', { panes: state.panes, focusedUri: state.focusedUri });
  });

  const heartbeat = setInterval(() => {
    for (const { res } of connections.values()) res.write(': ping\n\n');
    for (const res of todoStreams.keys()) res.write(': ping\n\n');
  }, HEARTBEAT_MS);
  heartbeat.unref();

  async function serveAsset(res, name) {
    const body = await fs.readFile(path.join(assetsDir, name));
    const headers = {
      'content-type': CONTENT_TYPES[path.extname(name)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    };
    if (name === 'index.html') headers['content-security-policy'] = CSP;
    res.writeHead(200, headers);
    res.end(body);
  }

  function openConnection(req, res) {
    const id = crypto.randomBytes(12).toString('hex');
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    const transport = createSseTransport(res);
    const rpc = createNogginRpcServer({ transport, settings, providerFlows });
    connections.set(id, { res, transport, rpc });
    req.on('close', () => {
      connections.delete(id);
      transport.close();
    });
    res.write(`event: hello\ndata: ${JSON.stringify({ connection: id })}\n\n`);
    if (staleness?.check()) {
      res.write('event: stale\ndata: {}\n\n');
    }
  }

  function openTodoStream(req, res) {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    const unsubscribe = agentTodos.subscribe((snapshot) => {
      res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
    });
    todoStreams.set(res, unsubscribe);
    req.on('close', () => {
      todoStreams.delete(res);
      unsubscribe();
    });
  }

  async function receive(req, res, id) {
    const connection = connections.get(id);
    if (!connection) return sendJson(res, 404, { error: 'unknown connection' });
    let messages;
    try {
      messages = JSON.parse(await readBody(req));
    } catch (error) {
      return sendJson(res, 400, { error: String(error?.message ?? error) });
    }
    const valid = Array.isArray(messages) && messages.every((m) =>
      m && typeof m === 'object' && !Array.isArray(m) && typeof m.type === 'string');
    if (!valid) return sendJson(res, 400, { error: 'body must be an array of rpc messages' });
    for (const message of messages) connection.transport.deliver(message);
    res.writeHead(204, { 'cache-control': 'no-store' });
    res.end();
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.headers.host !== host) return sendJson(res, 403, { error: 'forbidden' });
      const url = new URL(req.url ?? '/', `http://${host}`);
      if (!url.pathname.startsWith(base)) return sendJson(res, 404, { error: 'not found' });
      const route = url.pathname.slice(base.length);

      if (req.method === 'GET') {
        if (route === '') return await serveAsset(res, 'index.html');
        if (route === 'config') {
          const stack = hostState ? hostState.read() : null;
          return sendJson(res, 200, {
            ...(location ? { location } : {}),
            ...(currentWorkspacePath !== null ? { workspacePath: currentWorkspacePath } : {}),
            ...(stack ? { stack: { panes: stack.panes, focusedUri: stack.focusedUri } } : {}),
            stale: Boolean(staleness?.check()),
            ...(reloadExtensions ? { canReload: true } : {}),
          });
        }
        if (route === 'workspace/noggins') {
          return sendJson(res, 200, {
            workspacePath: currentWorkspacePath,
            noggins: currentWorkspacePath ? discoverWorkspaceNoggins(currentWorkspacePath) : [],
          });
        }
        if (route === 'host-state') {
          const stack = hostState ? hostState.read() : { panes: [], focusedUri: null };
          return sendJson(res, 200, { panes: stack.panes, focusedUri: stack.focusedUri });
        }
        if (route === 'rpc/events') return openConnection(req, res);
        if (route === 'todos/events' && agentTodos) return openTodoStream(req, res);
        if (assets.has(route)) return await serveAsset(res, route);
      }
      if (req.method === 'PUT' && route === 'host-state') {
        let body;
        try { body = JSON.parse(await readBody(req)); }
        catch (error) { return sendJson(res, 400, { error: String(error?.message ?? error) }); }
        if (!hostState) return sendJson(res, 200, { panes: body?.panes ?? [], focusedUri: body?.focusedUri ?? null });
        const saved = await hostState.write(body);
        return sendJson(res, 200, { panes: saved.panes, focusedUri: saved.focusedUri });
      }
      if (req.method === 'POST' && route === 'session/activate') {
        if (!hostState) return sendJson(res, 200, { panes: [], focusedUri: null, workspaceChanged: false });
        const { workspaceChanged, panes, focusedUri } = await hostState.recordActiveWorkspace(currentWorkspacePath);
        return sendJson(res, 200, {
          panes,
          focusedUri,
          workspaceChanged,
        });
      }
      if (req.method === 'POST' && route === 'noggin/resolve') {
        let body;
        try { body = JSON.parse(await readBody(req)); }
        catch (error) { return sendJson(res, 400, { error: String(error?.message ?? error) }); }
        try {
          const uri = resolveUserInputToUri(body?.input, currentWorkspacePath);
          return sendJson(res, 200, { uri });
        } catch (error) {
          return sendJson(res, 400, { error: String(error?.message ?? error) });
        }
      }
      if (req.method === 'POST' && route === 'noggin/create') {
        let body;
        try { body = JSON.parse(await readBody(req)); }
        catch (error) { return sendJson(res, 400, { error: String(error?.message ?? error) }); }
        const dir = (typeof body?.directory === 'string' && body.directory.trim()) || currentWorkspacePath;
        if (!dir) return sendJson(res, 400, { error: 'no workspace folder attached' });
        const rawFilename = typeof body?.filename === 'string' ? body.filename.trim() : '.noggin.yaml';
        const safeName = path.basename(rawFilename) || '.noggin.yaml';
        const target = path.join(dir, safeName);
        const uri = seedNogginYamlFile(target, { title: body?.title });
        return sendJson(res, 200, { uri });
      }
      if (req.method === 'POST' && route === 'noggin/recreate') {
        let body;
        try { body = JSON.parse(await readBody(req)); }
        catch (error) { return sendJson(res, 400, { error: String(error?.message ?? error) }); }
        if (!body || typeof body.uri !== 'string' || !/^file:\/\//i.test(body.uri)) {
          return sendJson(res, 400, { error: 'file:// uri required' });
        }
        const targetPath = fileURLToPath(body.uri);
        const uri = seedNogginYamlFile(targetPath, { title: body?.title });
        return sendJson(res, 200, { uri });
      }
      if (req.method === 'POST' && route === 'noggin/save-copy') {
        let body;
        try { body = JSON.parse(await readBody(req)); }
        catch (error) { return sendJson(res, 400, { error: String(error?.message ?? error) }); }
        if (!body || typeof body.sourceUri !== 'string' || !body.sourceUri.trim()) {
          return sendJson(res, 400, { error: 'sourceUri required' });
        }
        const source = await engineOpenNoggin(body.sourceUri, { watch: false });
        let doc;
        try {
          doc = {
            schemaVersion: 1,
            ...(source.title ? { title: source.title } : {}),
            ...(source.instructions ? { instructions: source.instructions } : {}),
            items: source.items.map((it) => ({ ...it })),
          };
        } finally {
          await source.dispose();
        }
        const defaultFilename = (typeof body.defaultFilename === 'string' && body.defaultFilename.trim()) || '.noggin.yaml';
        const chosen = await pickSaveFileNative({
          title: 'Save local copy of noggin',
          defaultPath: currentWorkspacePath ?? undefined,
          defaultFilename,
        });
        if (!chosen) return sendJson(res, 200, { uri: null });
        // Always overwrite on explicit Save As destination choice.
        fsSync.mkdirSync(path.dirname(chosen), { recursive: true });
        if (fsSync.existsSync(chosen)) fsSync.unlinkSync(chosen);
        const uri = seedNogginYamlFile(chosen, { doc });
        return sendJson(res, 200, { uri });
      }
      if (req.method === 'POST' && route === 'reload') {
        if (!reloadExtensions) {
          return sendJson(res, 501, { ok: false, error: 'Extension reload is not supported in this host.' });
        }
        if (reloading) return sendJson(res, 202, { ok: true });
        reloading = true;
        // Respond before triggering reload: on Windows the host terminates this
        // process immediately without a grace period. If the RPC rejects while
        // the process is still alive, surface the error over the SSE stream.
        sendJson(res, 202, { ok: true });
        setImmediate(() => {
          Promise.resolve().then(() => reloadExtensions()).catch((error) => {
            reloading = false;
            broadcastEvent('reload-error', { error: String(error?.message ?? error) });
          });
        });
        return;
      }
      if (req.method === 'POST' && route === 'attachments/normalize') {
        let body;
        try { body = JSON.parse(await readBody(req)); }
        catch (error) { return sendJson(res, 400, { error: String(error?.message ?? error) }); }
        if (!body || typeof body.target !== 'string') return sendJson(res, 400, { error: 'target string required' });
        const owner = (typeof body.noggin === 'string' && body.noggin.trim()) || location;
        return sendJson(res, 200, { target: normalizeAttachmentTarget(body.target, owner) });
      }
      if (req.method === 'POST' && route === 'attachments/open') {
        let body;
        try { body = JSON.parse(await readBody(req)); }
        catch (error) { return sendJson(res, 400, { error: String(error?.message ?? error) }); }
        if (!body || typeof body.target !== 'string' || !body.target.trim()) {
          return sendJson(res, 400, { error: 'target string required' });
        }
        const owner = (typeof body.noggin === 'string' && body.noggin.trim()) || location;
        let resolved;
        try { resolved = resolveAttachmentTarget(body.target, owner); }
        catch (error) { return sendJson(res, 400, { opened: false, error: String(error?.message ?? error) }); }
        const outcome = await openAttachment(resolved);
        return sendJson(res, outcome.status ?? (outcome.opened ? 200 : 400), {
          opened: Boolean(outcome.opened),
          ...(outcome.error ? { error: outcome.error } : {}),
        });
      }
      const post = /^rpc\/([0-9a-f]+)$/.exec(route);
      if (req.method === 'POST' && post) return await receive(req, res, post[1]);
      return sendJson(res, 404, { error: 'not found' });
    } catch (error) {
      if (!res.headersSent) sendJson(res, 500, { error: String(error?.message ?? error) });
      else res.end();
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  host = `127.0.0.1:${server.address().port}`;

  return {
    url: `http://${host}${base}`,
    openNoggin(uri) {
      if (typeof uri === 'string' && uri.trim()) {
        broadcastEvent('open-noggin', { uri: uri.trim() });
      }
    },
    setWorkspace(nextWorkspacePath, { ensureUri = null } = {}) {
      currentWorkspacePath = nextWorkspacePath ?? null;
      broadcastEvent('workspace', {
        workspacePath: currentWorkspacePath,
        ...(ensureUri ? { ensureUri } : {}),
      });
    },
    close() {
      unsubscribeStaleness?.();
      unsubscribeHostState?.dispose?.();
      clearInterval(heartbeat);
      for (const { transport } of connections.values()) transport.close();
      connections.clear();
      for (const [res, unsubscribe] of todoStreams) {
        unsubscribe();
        res.end();
      }
      todoStreams.clear();
      server.close();
      server.closeAllConnections?.();
    },
  };
}
