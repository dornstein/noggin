// Canvas Host state persistence (`~/.noggin/canvas-state.json`, or
// `$NOGGIN_HOME/canvas-state.json`) and read-only workspace YAML discovery.
//
// Bucket: Host (isolated to Copilot Canvas; never stored in ~/.noggin/settings.json).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { fromYaml } from '../engine/serializers/yaml.mjs';
import { withFileLock } from '../settings/src/file-lock.ts';

export const CANVAS_STATE_FORMAT = 'noggin-canvas-state';
export const CANVAS_STATE_VERSION = 2;
const MAX_SESSIONS = 100;

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'out', 'build', 'release',
  '.venv', 'venv', '.cache', '.next', '.vite', 'coverage', 'test-results',
]);

export function defaultCanvasStatePath(env = process.env) {
  const home = env.NOGGIN_HOME?.trim() || path.join(os.homedir(), '.noggin');
  return path.resolve(home, 'canvas-state.json');
}

export function normalizeUri(uri) {
  const trimmed = String(uri ?? '').trim();
  if (/^file:\/\/\/[A-Za-z]:/.test(trimmed)) {
    return trimmed.replace(/^file:\/\/\/([A-Za-z]):/, (_m, d) => `file:///${d.toLowerCase()}:`);
  }
  return trimmed;
}

function parsePanePosition(position) {
  if (position === undefined || position === null || position === '') return null;
  if (typeof position === 'string') {
    const trimmed = position.trim().toLowerCase();
    if (trimmed === 'top') return { kind: 'top' };
    if (trimmed === 'bottom') return { kind: 'bottom' };
    if (/^\d+$/.test(trimmed)) return { kind: 'index', index: Number.parseInt(trimmed, 10) };
    throw new Error(`Invalid position "${position}": expected "top", "bottom", or a non-negative integer`);
  }
  if (typeof position === 'number' && Number.isInteger(position) && position >= 0) {
    return { kind: 'index', index: position };
  }
  throw new Error(`Invalid position "${position}": expected "top", "bottom", or a non-negative integer`);
}

function resolveInsertIndex(parsedPosition, otherCount, defaultIndex) {
  if (!parsedPosition) return defaultIndex;
  if (parsedPosition.kind === 'top') return 0;
  if (parsedPosition.kind === 'bottom') return otherCount;
  return Math.max(0, Math.min(otherCount, parsedPosition.index));
}

export function normalizeWorkspaceKey(workspacePath) {
  if (typeof workspacePath !== 'string') return '';
  let normalized = workspacePath.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (/^[A-Za-z]:/.test(normalized)) {
    normalized = normalized[0].toLowerCase() + normalized.slice(1);
  }
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function sanitizeSessionStack(raw) {
  const seen = new Set();
  const panes = [];
  if (raw && Array.isArray(raw.panes)) {
    for (const p of raw.panes) {
      if (!p || typeof p.uri !== 'string' || !p.uri.trim()) continue;
      const uri = p.uri.trim();
      const key = normalizeUri(uri);
      if (seen.has(key)) continue;
      seen.add(key);
      const weight = typeof p.weight === 'number' && Number.isFinite(p.weight) && p.weight >= 0.2 ? p.weight : 1;
      panes.push({ uri, expanded: p.expanded !== false, weight });
    }
  }
  const focusedMatch = raw && typeof raw.focusedUri === 'string'
    ? panes.find((p) => normalizeUri(p.uri) === normalizeUri(raw.focusedUri))
    : null;
  const updatedAt = raw && typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
    ? raw.updatedAt.trim()
    : new Date().toISOString();
  return {
    panes,
    focusedUri: focusedMatch?.uri ?? panes.find((p) => p.expanded)?.uri ?? panes[0]?.uri ?? null,
    updatedAt,
  };
}

export function sanitizeCanvasHostState(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      format: CANVAS_STATE_FORMAT,
      version: CANVAS_STATE_VERSION,
      lastActiveWorkspace: null,
      sessions: {},
      rootSeeds: {},
    };
  }
  const lastActiveWorkspace = typeof raw.lastActiveWorkspace === 'string' && raw.lastActiveWorkspace.trim()
    ? raw.lastActiveWorkspace.trim()
    : null;
  const sanitizeStackMap = (rawMap) => {
    const out = {};
    if (rawMap && typeof rawMap === 'object' && !Array.isArray(rawMap)) {
      const entries = Object.entries(rawMap)
        .filter(([k, v]) => typeof k === 'string' && k.trim() && v && typeof v === 'object')
        .map(([k, v]) => [k.trim(), sanitizeSessionStack(v)]);
      // Keep the most recently updated entries bounded.
      if (entries.length > MAX_SESSIONS) {
        entries.sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt));
        entries.length = MAX_SESSIONS;
      }
      for (const [k, v] of entries) out[k] = v;
    }
    return out;
  };
  return {
    format: CANVAS_STATE_FORMAT,
    version: CANVAS_STATE_VERSION,
    lastActiveWorkspace,
    sessions: sanitizeStackMap(raw.sessions),
    rootSeeds: sanitizeStackMap(raw.rootSeeds),
  };
}

export function openCanvasHostStateStore({
  filePath = defaultCanvasStatePath(),
  sessionKey = 'default',
  hostSessionKey = null,
  isMainHostChat = false,
  onError,
} = {}) {
  const resolvedPath = path.resolve(filePath);
  const cleanSessionKey = String(sessionKey ?? '').trim() || 'default';
  const cleanOptionalKey = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  let currentHostSessionKey = cleanOptionalKey(hostSessionKey);
  let currentIsMainHostChat = Boolean(isMainHostChat);
  const fileName = path.basename(resolvedPath);
  const dirPath = path.dirname(resolvedPath);
  let writeTail = Promise.resolve();
  const listeners = new Set();
  let watcher = null;
  let watchTimer = null;
  let lastSeenStackJson = '';

  function nextRootSeeds(doc, entry) {
    if (!currentIsMainHostChat || !currentHostSessionKey) return doc.rootSeeds;
    return { ...doc.rootSeeds, [currentHostSessionKey]: entry };
  }

  function readDocSync() {
    try {
      if (!fs.existsSync(resolvedPath)) return sanitizeCanvasHostState(null);
      const parsed = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
      if (parsed?.format !== CANVAS_STATE_FORMAT || parsed?.version !== CANVAS_STATE_VERSION) {
        return sanitizeCanvasHostState(null);
      }
      return sanitizeCanvasHostState(parsed);
    } catch (error) {
      onError?.(error);
      return sanitizeCanvasHostState(null);
    }
  }

  function stackFromDoc(doc) {
    const entry = doc.sessions[cleanSessionKey];
    if (!entry) return { panes: [], focusedUri: null };
    return { panes: entry.panes, focusedUri: entry.focusedUri };
  }

  function serializeStack(stack) {
    return JSON.stringify({ panes: stack.panes, focusedUri: stack.focusedUri });
  }

  function writeDocSync(doc) {
    const clean = sanitizeCanvasHostState(doc);
    const json = JSON.stringify(clean, null, 2) + '\n';
    fs.mkdirSync(dirPath, { recursive: true });
    const tmp = `${resolvedPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, json, 'utf8');
    fs.renameSync(tmp, resolvedPath);
    lastSeenStackJson = serializeStack(stackFromDoc(clean));
    return clean;
  }

  function notifyIfChanged() {
    const stack = stackFromDoc(readDocSync());
    const json = serializeStack(stack);
    if (json === lastSeenStackJson) return;
    lastSeenStackJson = json;
    for (const listener of [...listeners]) {
      try { listener(stack); } catch { /* listener error shouldn't break watch */ }
    }
  }

  function ensureWatching() {
    if (watcher) return;
    try {
      fs.mkdirSync(dirPath, { recursive: true });
      lastSeenStackJson = serializeStack(stackFromDoc(readDocSync()));
      watcher = fs.watch(dirPath, (_eventType, changedName) => {
        if (changedName && changedName.toString() !== fileName && !changedName.toString().startsWith(`${fileName}.`)) {
          return;
        }
        if (watchTimer) clearTimeout(watchTimer);
        watchTimer = setTimeout(() => {
          watchTimer = null;
          notifyIfChanged();
        }, 40);
        watchTimer.unref?.();
      });
      watcher.unref?.();
    } catch (error) {
      onError?.(error);
    }
  }

  function stopWatchingIfIdle() {
    if (listeners.size > 0) return;
    if (watchTimer) {
      clearTimeout(watchTimer);
      watchTimer = null;
    }
    if (watcher) {
      try { watcher.close(); } catch { /* ignore */ }
      watcher = null;
    }
  }

  function enqueue(task) {
    const next = writeTail.then(() => task());
    writeTail = next.catch(() => {});
    return next;
  }

  return {
    path: resolvedPath,
    sessionKey: cleanSessionKey,
    get hostSessionKey() {
      return currentHostSessionKey;
    },
    get isMainHostChat() {
      return currentIsMainHostChat;
    },
    setHostSessionContext({ hostSessionKey: nextHostSessionKey, isMainHostChat: nextIsMain } = {}) {
      if (nextHostSessionKey !== undefined) currentHostSessionKey = cleanOptionalKey(nextHostSessionKey);
      if (nextIsMain !== undefined) currentIsMainHostChat = Boolean(nextIsMain);
    },
    hasSession() {
      return Object.prototype.hasOwnProperty.call(readDocSync().sessions, cleanSessionKey);
    },
    read() {
      return stackFromDoc(readDocSync());
    },
    async write(nextStack) {
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync();
        const entry = sanitizeSessionStack({
          panes: nextStack?.panes,
          focusedUri: nextStack?.focusedUri,
          updatedAt: new Date().toISOString(),
        });
        const saved = writeDocSync({
          ...doc,
          sessions: { ...doc.sessions, [cleanSessionKey]: entry },
          rootSeeds: nextRootSeeds(doc, entry),
        });
        return stackFromDoc(saved);
      }));
    },
    async ensureOpen(uri, {
      autoCollapse = true,
      expanded = true,
      collapseOthers,
      position,
    } = {}) {
      const cleanUri = String(uri ?? '').trim();
      if (!cleanUri) return stackFromDoc(readDocSync());
      const nextExpanded = expanded !== false;
      const shouldCollapseOthers = typeof collapseOthers === 'boolean'
        ? collapseOthers
        : (nextExpanded ? autoCollapse === true : false);
      const parsedPosition = parsePanePosition(position);
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync();
        const cur = stackFromDoc(doc);
        const key = normalizeUri(cleanUri);
        const idx = cur.panes.findIndex((p) => normalizeUri(p.uri) === key);
        const existing = idx >= 0 ? cur.panes[idx] : null;
        const targetPane = existing
          ? { ...existing, expanded: nextExpanded }
          : { uri: cleanUri, expanded: nextExpanded, weight: 1 };
        const others = cur.panes
          .filter((_p, i) => i !== idx)
          .map((p) => (shouldCollapseOthers ? { ...p, expanded: false } : p));
        const insertAt = resolveInsertIndex(parsedPosition, others.length, idx >= 0 ? idx : 0);
        const panes = [...others.slice(0, insertAt), targetPane, ...others.slice(insertAt)];
        let nextFocusedUri;
        if (nextExpanded) {
          nextFocusedUri = targetPane.uri;
        } else if (
          cur.focusedUri
          && normalizeUri(cur.focusedUri) !== key
          && panes.some((p) => normalizeUri(p.uri) === normalizeUri(cur.focusedUri))
        ) {
          nextFocusedUri = cur.focusedUri;
        } else {
          nextFocusedUri = panes.find((p) => p.expanded)?.uri ?? targetPane.uri;
        }
        const entry = sanitizeSessionStack({
          panes,
          focusedUri: nextFocusedUri,
          updatedAt: new Date().toISOString(),
        });
        const saved = writeDocSync({
          ...doc,
          sessions: { ...doc.sessions, [cleanSessionKey]: entry },
          rootSeeds: nextRootSeeds(doc, entry),
        });
        return stackFromDoc(saved);
      }));
    },
    async close(uris, { all = false } = {}) {
      const rawList = Array.isArray(uris) ? uris : (uris ? [uris] : []);
      const targets = new Set(rawList.map((u) => normalizeUri(u)).filter(Boolean));
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync();
        const cur = stackFromDoc(doc);
        if (all) {
          const closed = cur.panes.map((p) => p.uri);
          if (closed.length === 0 && Object.prototype.hasOwnProperty.call(doc.sessions, cleanSessionKey)) {
            return { panes: [], focusedUri: null, closed: [] };
          }
          const entry = sanitizeSessionStack({
            panes: [],
            focusedUri: null,
            updatedAt: new Date().toISOString(),
          });
          const saved = writeDocSync({
            ...doc,
            sessions: { ...doc.sessions, [cleanSessionKey]: entry },
            rootSeeds: nextRootSeeds(doc, entry),
          });
          const stack = stackFromDoc(saved);
          return { panes: stack.panes, focusedUri: stack.focusedUri, closed };
        }
        if (targets.size === 0) {
          return { panes: cur.panes, focusedUri: cur.focusedUri, closed: [] };
        }
        const closed = [];
        const remaining = [];
        for (const p of cur.panes) {
          if (targets.has(normalizeUri(p.uri))) closed.push(p.uri);
          else remaining.push(p);
        }
        if (closed.length === 0) {
          return { panes: cur.panes, focusedUri: cur.focusedUri, closed: [] };
        }
        const focusedStillPresent = cur.focusedUri
          && remaining.some((p) => normalizeUri(p.uri) === normalizeUri(cur.focusedUri));
        const nextFocusedUri = focusedStillPresent
          ? cur.focusedUri
          : (remaining.find((p) => p.expanded)?.uri ?? remaining[0]?.uri ?? null);
        const entry = sanitizeSessionStack({
          panes: remaining,
          focusedUri: nextFocusedUri,
          updatedAt: new Date().toISOString(),
        });
        const saved = writeDocSync({
          ...doc,
          sessions: { ...doc.sessions, [cleanSessionKey]: entry },
          rootSeeds: nextRootSeeds(doc, entry),
        });
        const stack = stackFromDoc(saved);
        return { panes: stack.panes, focusedUri: stack.focusedUri, closed };
      }));
    },
    /**
     * When this chat has no saved pane stack yet, copy the initial open panes
     * from its owning Host Session's root-chat snapshot (`rootSeeds[hostSessionKey]`,
     * falling back to legacy `sessions[hostSessionKey]`). Subsequent edits stay
     * isolated to this chat's `sessionKey`.
     */
    async seedFromRootIfEmpty(explicitHostSessionKey) {
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync();
        if (Object.prototype.hasOwnProperty.call(doc.sessions, cleanSessionKey)) {
          const existing = stackFromDoc(doc);
          return { seeded: false, panes: existing.panes, focusedUri: existing.focusedUri };
        }
        const rootKey = cleanOptionalKey(explicitHostSessionKey) ?? currentHostSessionKey;
        const seed = rootKey ? (doc.rootSeeds[rootKey] ?? doc.sessions[rootKey]) : null;
        if (!seed || seed.panes.length === 0) {
          return { seeded: false, panes: [], focusedUri: null };
        }
        const entry = sanitizeSessionStack({
          panes: seed.panes.map((p) => ({ ...p })),
          focusedUri: seed.focusedUri,
          updatedAt: new Date().toISOString(),
        });
        const saved = writeDocSync({
          ...doc,
          sessions: { ...doc.sessions, [cleanSessionKey]: entry },
          rootSeeds: nextRootSeeds(doc, entry),
        });
        const stack = stackFromDoc(saved);
        return { seeded: true, panes: stack.panes, focusedUri: stack.focusedUri };
      }));
    },
    /**
     * Mirror this chat's current saved stack into `rootSeeds[hostSessionKey]`
     * once it is confirmed to be the Host Session's `main` Host Chat.
     */
    async syncRootSeed() {
      if (!currentIsMainHostChat || !currentHostSessionKey) return;
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync();
        const existing = doc.sessions[cleanSessionKey];
        if (!existing || existing.panes.length === 0) return;
        const currentSeed = doc.rootSeeds[currentHostSessionKey];
        if (currentSeed && serializeStack(currentSeed) === serializeStack(existing)) return;
        writeDocSync({
          ...doc,
          rootSeeds: { ...doc.rootSeeds, [currentHostSessionKey]: existing },
        });
      }));
    },
    async recordActiveWorkspace(workspacePath) {
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync();
        const nextWs = typeof workspacePath === 'string' && workspacePath.trim() ? workspacePath.trim() : null;
        const prevWs = doc.lastActiveWorkspace;
        const diff = normalizeWorkspaceKey(nextWs) !== normalizeWorkspaceKey(prevWs);
        const workspaceChanged = Boolean(nextWs && prevWs && diff);
        let latestDoc = doc;
        if (nextWs && diff) {
          latestDoc = writeDocSync({ ...doc, lastActiveWorkspace: nextWs });
        }
        const stack = stackFromDoc(latestDoc);
        return {
          workspaceChanged,
          panes: stack.panes,
          focusedUri: stack.focusedUri,
        };
      }));
    },
    onDidChange(listener) {
      listeners.add(listener);
      ensureWatching();
      return {
        dispose() {
          listeners.delete(listener);
          stopWatchingIfIdle();
        },
      };
    },
    dispose() {
      listeners.clear();
      stopWatchingIfIdle();
    },
  };
}

/**
 * Inspect a single YAML noggin file read-only to extract its display title
 * and done/total item counts (links excluded). Returns null if unreadable
 * or not a valid noggin YAML file.
 */
export function inspectNogginYamlFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return null;
    const text = fs.readFileSync(filePath, 'utf8');
    if (!/schemaVersion\s*:\s*1\b/.test(text)) return null;
    const doc = fromYaml(text);
    if (!doc || typeof doc !== 'object') return null;
    const items = Array.isArray(doc.items) ? doc.items : [];
    let total = 0;
    let done = 0;
    for (const item of items) {
      if (!item || typeof item !== 'object' || 'linkTo' in item) continue;
      total += 1;
      if (item.status === 'done') done += 1;
    }
    return {
      uri: pathToFileURL(path.resolve(filePath)).href,
      ...(typeof doc.title === 'string' && doc.title.trim() ? { title: doc.title.trim() } : {}),
      itemsDone: done,
      itemsTotal: total,
    };
  } catch {
    return null;
  }
}

function isNogginYamlFilename(name) {
  const lower = name.toLowerCase();
  return lower === '.noggin.yaml'
    || lower === '.noggin.yml'
    || lower === 'noggin.yaml'
    || lower === 'noggin.yml'
    || lower.endsWith('.noggin.yaml')
    || lower.endsWith('.noggin.yml');
}

/**
 * Discover noggin YAML files inside `workspacePath` (bounded depth and count).
 * Root `.noggin.yaml` is sorted first, followed by shallower / alphabetical files.
 */
export function discoverWorkspaceNoggins(workspacePath, { maxDepth = 3, maxResults = 30 } = {}) {
  if (!workspacePath || typeof workspacePath !== 'string') return [];
  const root = path.resolve(workspacePath);
  if (!fs.existsSync(root)) return [];

  const found = [];

  function walk(dir, depth) {
    if (found.length >= maxResults) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    // Inspect files at this level first.
    for (const entry of entries) {
      if (found.length >= maxResults) return;
      if (!entry.isFile() || !isNogginYamlFilename(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const info = inspectNogginYamlFile(full);
      if (info) found.push({ ...info, depth, rel: path.relative(root, full) });
    }
    if (depth >= maxDepth) return;
    for (const entry of entries) {
      if (found.length >= maxResults) return;
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      walk(path.join(dir, entry.name), depth + 1);
    }
  }

  walk(root, 0);

  found.sort((a, b) => {
    const aRoot = a.rel.toLowerCase() === '.noggin.yaml' ? 0 : 1;
    const bRoot = b.rel.toLowerCase() === '.noggin.yaml' ? 0 : 1;
    if (aRoot !== bRoot) return aRoot - bRoot;
    if (a.depth !== b.depth) return a.depth - b.depth;
    return a.rel.localeCompare(b.rel);
  });

  return found.map(({ uri, title, itemsDone, itemsTotal }) => ({
    uri,
    ...(title ? { title } : {}),
    itemsDone,
    itemsTotal,
  }));
}
