// Per-canvas-instance HTTP server. Serves the bundled canvas page (built
// from ./canvas/ into the plugin's canvas/ asset folder) and carries its
// noggin-rpc connection, over which the page asks for everything it needs:
//
//   GET  rpc/events   -> SSE stream; one stream = one rpc connection with
//                        its own createNogginRpcServer
//   POST rpc/<conn>   -> JSON array of rpc messages, delivered in order
//
// What the page can ask for besides noggins and settings, and what it's sent
// unasked, is listed in ./canvas/panel-requests.ts.
//
// Bound to 127.0.0.1 on an ephemeral port; every route lives under a random
// token path segment, and the Host header must match, so other local pages
// can't drive it.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { openNoggin as engineOpenNoggin } from '../engine/noggin-api.mjs';
import '../engine/providers/http.mjs'; // registers http:// and https:// (read-only)
import '../engine/providers/memory.mjs'; // registers memory://, for the sample noggin demos use
import { createFileNoggin, normalizeAttachmentTarget, resolveAttachmentTarget } from '../engine/providers/file.mjs';
import { createNogginRpcServer } from '../rpc/src/index.ts';
import { discoverWorkspaceNoggins } from './host-state.mjs';
import { createNodeProviderFlows, pickSaveFileNative } from './os-dialogs.mjs';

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
    `${process.execPath} ${process.env.COPILOT_SDK_PATH ?? ''} ${process.env.VSCODE_IPC_HOOK_CLI ?? ''} ${process.env.VSCODE_GIT_ASKPASS_MAIN ?? ''} ${import.meta.url}`,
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
      // Extensions launched by VS Code inherit ELECTRON_RUN_AS_NODE=1; strip
      // it so spawning Code.exe / Code - Insiders.exe runs Electron, not Node.
      const env = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;
      const child = spawn(command, args, {
        detached: true,
        stdio: 'ignore',
        shell: false,
        windowsHide: true,
        env,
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

async function defaultOpenAttachment(resolved, { openInEditor, signal }) {
  if (resolved.kind === 'url') {
    if (!/^https?:\/\//i.test(resolved.url)) throw new Error(`Can't open this kind of link: ${resolved.url}`);
    if (!await openWithOsDefault(resolved.url)) throw new Error(`Couldn't open ${resolved.url}`);
    return;
  }
  if (!fsSync.existsSync(resolved.path)) throw new Error(`File not found: ${resolved.path}`);
  const ext = path.extname(resolved.path).toLowerCase();
  if (!OS_PREFER_EXTENSIONS.has(ext)) {
    if (openInEditor && fsSync.statSync(resolved.path).isFile()) {
      try {
        await openInEditor(resolved.path, { signal });
        return;
      } catch {
        signal?.throwIfAborted();
        // This host has no editor to ask, so try the command line.
      }
    }
    const codeBin = findVsCodeExecutable();
    if (codeBin && await spawnDetached(codeBin, ['--reuse-window', resolved.path])) return;
  }
  if (!await openWithOsDefault(resolved.path, { reveal: REVEAL_ONLY_EXTENSIONS.has(ext) })) {
    throw new Error(`Couldn't open ${resolved.path}`);
  }
}

const MAX_BODY_BYTES = 4 * 1024 * 1024;
/** How long after opening by itself the panel gives the keyboard back. */
const RETURN_KEYBOARD_MS = 5_000;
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
 * @returns {Promise<{ url: string, openNoggin(uri: string): void, setWorkspace(workspacePath: string | null, opts?: { ensureUri?: string | null }): void, setSession(session: Record<string, unknown> | null): void, close(): void }>}
 */
export async function startCanvasServer({
  location = null,
  workspacePath: initialWorkspacePath = null,
  session: initialSession = null,
  startOnThisChat = false,
  returnKeyboard = null,
  hostState = null,
  onHostStateChanged = null,
  onVisibilityChanged = null,
  providerFlows: customProviderFlows = null,
  assetsDir,
  agentTodos,
  settings,
  identity,
  staleness,
  reloadExtensions,
  runSkill = null,
  startNewSession = null,
  archiveChat = null,
  openChat = null,
  renameChat = null,
  skillCapabilities = null,
  notifications = null,
  vscodeWait = null,
  openInEditor = null,
  openAttachment = (resolved, { signal }) => defaultOpenAttachment(resolved, { openInEditor, signal }),
}) {
  // The built page is a flat folder; serve exactly the files it holds.
  const assets = new Set((await fs.readdir(assetsDir, { withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name));

  const token = crypto.randomBytes(16).toString('hex');
  const base = `/${token}/`;
  const connections = new Map();
  const arrivals = new EventEmitter();
  let host = '';
  let reloading = null;
  let lastVisible = false;
  let currentWorkspacePath = initialWorkspacePath;
  let currentSession = initialSession;
  const returnKeyboardUntil = returnKeyboard ? Date.now() + RETURN_KEYBOARD_MS : 0;

  const providerFlows = customProviderFlows ?? createNodeProviderFlows({
    getWorkspacePath: () => currentWorkspacePath,
  });

  function sendUpdate(name, data) {
    for (const { rpc } of connections.values()) rpc.sendUpdate(name, data);
  }

  const isClientVisible = () => [...connections.values()].some((connection) => connection.visible);
  function noteVisibility() {
    const visible = isClientVisible();
    if (visible === lastVisible) return;
    lastVisible = visible;
    onVisibilityChanged?.(visible);
  }

  const stackOf = ({ panes, focusedUri }) => ({ panes, focusedUri });

  const unsubscribeStaleness = staleness?.subscribe(() => sendUpdate('stale', null));
  const unsubscribeHostState = hostState?.onDidChange?.((state) => {
    sendUpdate('stack', stackOf(state));
    void onHostStateChanged?.(state);
  });
  const unsubscribeNotifications = notifications?.onDidChange?.((items) => sendUpdate('notifications', items));
  const unsubscribeVsCodeWait = vscodeWait?.subscribe((wait) => sendUpdate('vscodeWait', wait));

  const heartbeat = setInterval(() => {
    for (const { res } of connections.values()) res.write(': ping\n\n');
  }, HEARTBEAT_MS);
  heartbeat.unref();

  /**
   * The answers to everything the page can ask for.
   * @returns {import('../rpc/src/index.ts').AppRequestHandlers<import('./canvas/panel-requests.ts').PanelRequests>}
   */
  const requestsFor = (connection) => ({
    config: () => ({
      location,
      workspacePath: currentWorkspacePath,
      session: currentSession,
      stack: hostState ? stackOf(hostState.read()) : null,
      notifications: notifications?.list?.() ?? [],
      vscodeWait: vscodeWait?.read() ?? null,
      stale: Boolean(staleness?.check()),
      canReload: Boolean(reloadExtensions),
      canRunSkills: Boolean(runSkill),
      canRunInNestedSession: Boolean(skillCapabilities?.canRunInNestedSession?.()),
      canStartNewSession: Boolean(startNewSession && skillCapabilities?.canStartNewSession?.()),
      canRenameChats: Boolean(renameChat && skillCapabilities?.canRenameChats?.()),
      startOnThisChat,
      returnKeyboardMs: Math.max(0, returnKeyboardUntil - Date.now()),
    }),
    visibility: ({ visible }) => {
      connection.visible = visible;
      noteVisibility();
    },
    'keyboard.return': (_params, { signal }) => returnKeyboard?.({ signal }),
    'workspace.noggins': async () => ({
      workspacePath: currentWorkspacePath,
      noggins: currentWorkspacePath ? await discoverWorkspaceNoggins(currentWorkspacePath) : [],
    }),

    'stack.read': () => (hostState ? stackOf(hostState.read()) : { panes: [], focusedUri: null }),
    'stack.save': async (stack) => {
      const saved = hostState ? await hostState.write(stack) : stack;
      void onHostStateChanged?.(saved);
    },

    'noggin.resolve': ({ input }) => resolveUserInputToUri(input, currentWorkspacePath),
    'noggin.create': ({ title, filename }, { signal }) => {
      if (!currentWorkspacePath) throw new Error('no workspace folder attached');
      const target = path.join(currentWorkspacePath, path.basename(filename.trim()) || '.noggin.yaml');
      return createFileNoggin(target, { title: title.trim() || undefined, signal });
    },
    'noggin.recreate': async ({ uri }, { signal }) => {
      if (!/^file:\/\//i.test(uri)) throw new Error('Only a noggin in a local file can be recreated.');
      await createFileNoggin(fileURLToPath(uri), { signal });
    },
    'noggin.saveCopy': async ({ sourceUri, defaultFilename }, { signal }) => {
      const chosen = await pickSaveFileNative({
        title: 'Save local copy of noggin',
        defaultPath: currentWorkspacePath ?? undefined,
        defaultFilename,
        signal,
      });
      if (!chosen) return null;
      const source = await engineOpenNoggin(sourceUri, { watch: false });
      try {
        return await createFileNoggin(chosen, { from: source, replace: true, signal });
      } finally {
        await source.dispose();
      }
    },
    'markdown.save': async ({ text, sourceUri }, { signal }) => {
      if (typeof text !== 'string') throw new Error('Expected Markdown text.');
      const chosen = await pickSaveFileNative({
        title: 'Export to Markdown',
        defaultPath: currentWorkspacePath ?? undefined,
        defaultFilename: 'noggin.md',
        defaultExt: 'md',
        filter: 'Markdown (*.md)|*.md',
        linuxFilter: 'Markdown | *.md',
        signal,
      });
      signal.throwIfAborted();
      if (!chosen) return false;
      if (path.extname(chosen).toLowerCase() !== '.md') throw new Error('Choose a file ending in .md.');
      if (sourceUri?.startsWith('file:') && !path.relative(fileURLToPath(sourceUri), chosen)) {
        throw new Error('Choose a different file so the export does not replace your noggin.');
      }
      await fs.writeFile(chosen, text, { encoding: 'utf8', signal });
      return true;
    },

    'attachment.normalize': ({ target, noggin }) => normalizeAttachmentTarget(target, noggin),
    'attachment.open': async ({ target, noggin }, { signal }) => {
      await openAttachment(resolveAttachmentTarget(target, noggin ?? location), { signal });
    },

    'skill.run': async (params, { signal }) => {
      const { fallback, fallbackFrom, fallbackReason } = await runSkill(params, { signal });
      return { fallback, fallbackFrom, fallbackReason };
    },
    'session.start': async (params, { signal }) => { await startNewSession(params, { signal }); },
    'chat.archive': async (params, { signal }) => { await archiveChat(params, { signal }); },
    'chat.open': async (params, { signal }) => { await openChat(params, { signal }); },
    'chat.rename': async (params, { signal }) => { await renameChat(params, { signal }); },
    'notification.act': (params, { signal }) => notifications.act(params, { signal }),

    'todos.watch': ({ on }) => {
      connection.stopTodos?.();
      connection.stopTodos = on ? agentTodos?.subscribe((todos) => connection.rpc.sendUpdate('todos', todos)) : null;
    },

    reload: () => {
      reloading ??= Promise.resolve(reloadExtensions()).finally(() => { reloading = null; });
      return reloading;
    },
  });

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
    const connection = { res, transport, rpc: null, visible: false, stopTodos: null };
    connection.rpc = createNogginRpcServer({
      transport,
      settings,
      identity,
      providerFlows,
      notifications: notifications?.list && notifications?.dismiss ? notifications : undefined,
      requests: requestsFor(connection),
    });
    connections.set(id, connection);
    arrivals.emit('page');
    req.on('close', () => closeConnection(id));
    res.write(`event: hello\ndata: ${JSON.stringify({ connection: id })}\n\n`);
  }

  function closeConnection(id) {
    const connection = connections.get(id);
    if (!connection) return;
    connections.delete(id);
    connection.stopTodos?.();
    connection.transport.close();
    noteVisibility();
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
        if (route === 'rpc/events') return openConnection(req, res);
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
    isClientVisible,
    /** Whether a page is connected, seen or not. One that's still loading gets up to `ms` to connect. */
    hasPage: async (ms) => connections.size > 0
      || once(arrivals, 'page', { signal: AbortSignal.timeout(ms) }).then(() => true, () => false),
    openNoggin: (uri) => sendUpdate('openNoggin', { uri }),
    setHostState: (stack) => sendUpdate('stack', stackOf(stack)),
    setWorkspace(nextWorkspacePath, { ensureUri = null } = {}) {
      currentWorkspacePath = nextWorkspacePath ?? null;
      sendUpdate('workspace', { workspacePath: currentWorkspacePath, ...(ensureUri ? { ensureUri } : {}) });
    },
    setSession(nextSession) {
      currentSession = nextSession ?? null;
      sendUpdate('session', currentSession);
    },
    setCapabilities: (capabilities) => sendUpdate('capabilities', capabilities),
    close() {
      unsubscribeStaleness?.();
      unsubscribeHostState?.dispose?.();
      unsubscribeNotifications?.dispose?.();
      unsubscribeVsCodeWait?.();
      clearInterval(heartbeat);
      for (const id of [...connections.keys()]) closeConnection(id);
      server.close();
      server.closeAllConnections?.();
    },
  };
}
