// Which noggin this chat's panel shows, and which noggin files are in the workspace.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { fromYaml } from '../engine/serializers/yaml.mjs';
import { isNogginUri } from '../settings/src/normalize.ts';

/** How long the panel waits for the database before going on without it. */
const WAIT_MS = 2_000;

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'dist', 'out', 'build', 'release',
  '.venv', 'venv', '.cache', '.next', '.vite', 'coverage', 'test-results',
]);

export function normalizeUri(uri) {
  const trimmed = String(uri ?? '').trim();
  if (/^file:\/\/\/[A-Za-z]:/.test(trimmed)) {
    return trimmed.replace(/^file:\/\/\/([A-Za-z]):/, (_m, d) => `file:///${d.toLowerCase()}:`);
  }
  return trimmed;
}

/** The form the panel's page takes it in. */
const stackOf = (uri) => ({
  panes: uri ? [{ uri, expanded: true, weight: 1 }] : [],
  focusedUri: uri || null,
});

/**
 * What one chat's panel shows, kept in the chat's row in the database. The
 * panel works without the database: a choice shows at once, whether or not it
 * can be saved.
 *
 * @param {object} deps
 * @param {import('../settings/src/state-db.ts').ChatStore} deps.chat
 * @param {(error: Error) => void} [deps.onError]  A choice couldn't be saved.
 * @param {number} [deps.waitMs]
 */
export function openPanelState({ chat, onError = () => {}, waitMs = WAIT_MS }) {
  /** Listener -> the URI it last knew. */
  const listeners = new Map();
  /** What's shown when the row doesn't say: null if nothing has been opened, '' if the user closed it. */
  let shown = null;
  /** Shown because the database couldn't say what should be. Nobody chose it, so it's never saved. */
  let standIn = null;
  /** The user's latest choice, until it's saved. It stays if it can't be. */
  let unsaved = null;

  function chosen() {
    if (unsaved) return unsaved.uri;
    shown = chat.read()?.nogginUri ?? shown;
    return shown;
  }
  const current = () => chosen() ?? standIn;

  /** Goes on without it after `waitMs`. */
  async function waitFor(saving, onFailed = onError) {
    let timer;
    await Promise.race([
      saving.catch(onFailed),
      new Promise((resolve) => { timer = setTimeout(resolve, waitMs); }),
    ]);
    clearTimeout(timer);
  }

  async function choose(uri) {
    if (uri !== '' && !isNogginUri(uri)) throw new Error(`a noggin's URI is needed here, not '${uri}'`);
    const mine = { uri };
    unsaved = mine;
    shown = uri;
    for (const listener of listeners.keys()) listeners.set(listener, uri);
    await waitFor(chat.setNoggin(uri).then(() => { if (unsaved === mine) unsaved = null; }));
    return stackOf(current());
  }

  return {
    read: () => stackOf(current()),
    /** Whether this chat has ever had a noggin open, including one the user has closed. */
    hasOpened: () => chosen() !== null,
    ensureOpen: (uri) => choose(uri),
    /** Take what the panel's page shows. */
    write: (stack) => choose(stack?.focusedUri ?? stack?.panes?.[0]?.uri ?? ''),
    /** Close it if it's one of `uris`, or whatever it is with `all`. */
    async close(uris = [], { all = false } = {}) {
      const uri = current();
      if (!uri || !(all || uris.some((u) => normalizeUri(u) === normalizeUri(uri)))) return { ...stackOf(uri), closed: [] };
      return { ...await choose(''), closed: [uri] };
    },
    /**
     * When the panel opens. A chat that has never had a noggin open gets the one
     * its session's main chat has open, or else the workspace's. If the database
     * can't be used in time it shows the workspace's, and asks again next time.
     */
    async openFirst({ hostSessionId, workspaceUri }) {
      if (chosen() === null) {
        const isKnown = standIn !== null;
        await waitFor(
          chat.setFirstNoggin({ hostSessionId, fallbackUri: workspaceUri, timeoutMs: waitMs }),
          isKnown ? () => {} : onError,
        );
        standIn = workspaceUri ?? null;
      }
      return stackOf(current());
    },
    /** Changes made somewhere else than here. */
    onDidChange(listener) {
      listeners.set(listener, current());
      const subscription = chat.onDidChange(() => {
        const uri = current();
        if (uri === listeners.get(listener)) return;
        listeners.set(listener, uri);
        listener(stackOf(uri));
      });
      return {
        dispose() {
          listeners.delete(listener);
          subscription.dispose();
        },
      };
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
