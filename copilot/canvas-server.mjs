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

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

import { createNogginRpcServer } from '../rpc/src/index.ts';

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
 * @param {{ location: string, assetsDir: string, agentTodos?: { subscribe(listener: (snapshot: object) => void): () => void }, settings?: import('../settings/src/store.ts').SettingsStore }} args
 *   `location` is the noggin URL the page opens (e.g. `file:///...`);
 *   `assetsDir` holds the built page (index.html, canvas.js, canvas.css, fonts);
 *   `agentTodos` feeds the page's agent-todo panel (see ./agent-todos.mjs);
 *   `settings` is the machine-wide settings store the page reads and writes.
 * @returns {Promise<{ url: string, close(): void }>}
 */
export async function startCanvasServer({ location, assetsDir, agentTodos, settings }) {
  // The built page is a flat folder; serve exactly the files it holds.
  const assets = new Set((await fs.readdir(assetsDir, { withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name));

  const token = crypto.randomBytes(16).toString('hex');
  const base = `/${token}/`;
  const connections = new Map();
  const todoStreams = new Map();
  let host = '';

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
        if (route === 'config') return sendJson(res, 200, { location });
        if (route === 'rpc/events') return openConnection(req, res);
        if (route === 'todos/events' && agentTodos) return openTodoStream(req, res);
        if (assets.has(route)) return await serveAsset(res, route);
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
