// Per-canvas-instance HTTP server. Serves the bundled canvas page (built
// from ./canvas/ into the plugin's canvas/ asset folder) and carries the
// page's noggin-rpc traffic:
//
//   GET  config          -> { location } — the one noggin this canvas shows
//   GET  rpc/events      -> server-sent events; one stream = one rpc
//                           connection with its own createNogginRpcServer.
//                           The first event (`hello`) names the connection.
//   POST rpc/<conn>      -> JSON array of rpc messages, delivered in order
//   GET  todos/events    -> server-sent events; each `data:` is a full
//                           snapshot of the agent's own todo list (see
//                           ./agent-todos.mjs), sent on connect and on change
//
// Bound to 127.0.0.1 on an ephemeral port; every route lives under a random
// token path segment, and the Host header must match, so other local pages
// can't drive it. The page may only open the canvas's own noggin: any other
// `noggin.open` location is refused before it reaches the rpc server.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

import { normalizeAttachmentTarget, resolveAttachmentTarget } from '../engine/providers/file.mjs';
import { createNogginRpcServer } from '../rpc/src/index.ts';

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
function createSseTransport(res, { allowedLocation }) {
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
      if (message.type === 'request' && message.method === 'noggin.open'
        && message.params?.location !== allowedLocation) {
        transport.send({
          type: 'error',
          id: message.id,
          error: { code: 'forbidden', message: 'this canvas can only open its own noggin' },
        });
        return;
      }
      for (const handler of [...messageHandlers]) handler(message);
    },
  };
  return transport;
}

/**
 * Start a canvas server for one noggin location.
 * @param {{ location: string, assetsDir: string, agentTodos?: { subscribe(listener: (snapshot: object) => void): () => void }, settings?: import('../settings/src/store.ts').SettingsStore, staleness?: { check(): boolean, subscribe(listener: () => void): () => void }, reloadExtensions?: () => Promise<void> | void }} args
 *   `location` is the noggin URL the page opens (e.g. `file:///...`);
 *   `assetsDir` holds the built page (index.html, canvas.js, canvas.css, fonts);
 *   `agentTodos` feeds the page's agent-todo panel (see ./agent-todos.mjs);
 *   `settings` is the machine-wide settings store the page reads and writes;
 *   `staleness` monitors the plugin bundle on disk and notifies open pages when it changes;
 *   `reloadExtensions` triggers a host extension reload when the user clicks Reload on the stale banner.
 * @returns {Promise<{ url: string, close(): void }>}
 */
export async function startCanvasServer({ location, assetsDir, agentTodos, settings, staleness, reloadExtensions, openAttachment = defaultOpenAttachment }) {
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

  function broadcastEvent(event, payload) {
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const { res } of connections.values()) {
      try { res.write(frame); } catch { /* ignore closed stream */ }
    }
  }

  const unsubscribeStaleness = staleness?.subscribe(() => {
    broadcastEvent('stale', {});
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
    const transport = createSseTransport(res, { allowedLocation: location });
    const rpc = createNogginRpcServer({ transport, settings });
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
          return sendJson(res, 200, {
            location,
            stale: Boolean(staleness?.check()),
            ...(reloadExtensions ? { canReload: true } : {}),
          });
        }
        if (route === 'rpc/events') return openConnection(req, res);
        if (route === 'todos/events' && agentTodos) return openTodoStream(req, res);
        if (assets.has(route)) return await serveAsset(res, route);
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
        return sendJson(res, 200, { target: normalizeAttachmentTarget(body.target, location) });
      }
      if (req.method === 'POST' && route === 'attachments/open') {
        let body;
        try { body = JSON.parse(await readBody(req)); }
        catch (error) { return sendJson(res, 400, { error: String(error?.message ?? error) }); }
        if (!body || typeof body.target !== 'string' || !body.target.trim()) {
          return sendJson(res, 400, { error: 'target string required' });
        }
        let resolved;
        try { resolved = resolveAttachmentTarget(body.target, location); }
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
    close() {
      unsubscribeStaleness?.();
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
