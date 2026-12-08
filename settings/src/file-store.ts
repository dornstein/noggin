// The machine-wide settings file every Node host shares:
// `~/.noggin/settings.json`, or `$NOGGIN_HOME/settings.json`.
//
// Node only — import from `@noggin/settings/file`. Writes go to a temp file
// that's renamed over the target; changes made by other processes are
// picked up by polling the file's stat.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  parseSettingsDocument,
  serializeSettingsDocument,
  type SettingsDocument,
} from './document.ts';
import { NogginSettingsError } from './errors.ts';
import { withFileLock } from './file-lock.ts';
import { nogginSettingsKey } from './normalize.ts';
import { createDocumentSettingsStore, type SettingsStore } from './store.ts';

/** @public Options for {@link openFileSettingsStore}. */
export interface FileSettingsStoreOptions {
  /** Settings file. Default: {@link defaultSettingsPath}. */
  path?: string;
  /** Pick up other processes' changes. Default: true. */
  watch?: boolean;
  /** How often to check the file for outside changes. Default: 500ms. */
  pollIntervalMs?: number;
  /** Called when the file can't be read (the store keeps its last good
   *  values, or the defaults) or a watched change can't be applied. */
  onError?: (error: NogginSettingsError) => void;
}

/** @public A settings store backed by the settings file. */
export interface FileSettingsStore extends SettingsStore {
  /** The settings file's absolute path. */
  readonly path: string;
  /** Stop watching the file. */
  dispose(): void;
}

/** @public `$NOGGIN_HOME/settings.json`, or `~/.noggin/settings.json`. */
export function defaultSettingsPath(env: Record<string, string | undefined> = process.env): string {
  const home = env.NOGGIN_HOME?.trim() || path.join(os.homedir(), '.noggin');
  return path.resolve(home, 'settings.json');
}

function statFingerprint(file: string): string | null {
  try {
    const s = fs.statSync(file);
    return `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}`;
  } catch {
    return null;
  }
}

/** @public Open the settings file (it needn't exist yet). */
export function openFileSettingsStore(opts: FileSettingsStoreOptions = {}): FileSettingsStore {
  const file = path.resolve(opts.path ?? defaultSettingsPath());
  let writeTail: Promise<unknown> = Promise.resolve();
  let lastFingerprint = statFingerprint(file);
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const next = writeTail.then(() => task());
    writeTail = next.catch(() => {});
    return next;
  };
  const store = createDocumentSettingsStore({
    load: () => {
      const doc = loadFile(file);
      lastFingerprint = statFingerprint(file);
      return doc;
    },
    save: (doc) => {
      saveFile(file, doc);
      lastFingerprint = statFingerprint(file);
    },
    withLock: (task) => enqueue(() => withFileLock(file, task)),
    normalize: (location) => nogginSettingsKey(isUrlOrAbsolute(location) ? location : path.resolve(location)),
    onError: opts.onError,
  });

  const watching = opts.watch !== false;
  const pollMs = opts.pollIntervalMs ?? 500;
  const timer = watching
    ? setInterval(() => {
        const next = statFingerprint(file);
        if (next === lastFingerprint) return;
        lastFingerprint = next;
        store.refresh();
      }, pollMs)
    : null;
  timer?.unref();

  return {
    path: file,
    get: store.get,
    set: store.set,
    onDidChange: store.onDidChange,
    dispose() { if (timer) clearInterval(timer); },
  };
}

function isUrlOrAbsolute(location: string): boolean {
  return path.isAbsolute(location) || /^[A-Za-z][A-Za-z0-9+.-]+:/.test(location);
}

function readFileWithRetry(file: string): string {
  const transient = new Set(['EPERM', 'EBUSY', 'EACCES']);
  for (let attempt = 1; ; attempt++) {
    try { return fs.readFileSync(file, 'utf8'); }
    catch (err) {
      if (attempt >= 6 || !transient.has((err as NodeJS.ErrnoException).code ?? '')) throw err;
      const until = Date.now() + 5 + Math.floor(Math.random() * 15);
      while (Date.now() < until) { /* brief synchronous wait */ }
    }
  }
}

function loadFile(file: string): SettingsDocument | null {
  let text: string;
  try { text = readFileWithRetry(file); }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new NogginSettingsError('settings-io', `couldn't read ${file}: ${(err as Error).message}`, { cause: err });
  }
  return parseSettingsDocument(text, file);
}

function saveFile(file: string, doc: SettingsDocument): void {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(tmp, serializeSettingsDocument(doc), 'utf8');
    renameWithRetry(tmp, file);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
    throw new NogginSettingsError('settings-io', `couldn't write ${file}: ${(err as Error).message}`, { cause: err });
  }
}

// On Windows a rename over a file another process has open (a watcher
// re-reading it, antivirus, the indexer) fails briefly with EPERM/EBUSY/
// EACCES; retry a few times. Same approach as the engine's file provider.
function renameWithRetry(from: string, to: string): void {
  const transient = new Set(['EPERM', 'EBUSY', 'EACCES']);
  for (let attempt = 1; ; attempt++) {
    try { fs.renameSync(from, to); return; }
    catch (err) {
      if (attempt >= 6 || !transient.has((err as NodeJS.ErrnoException).code ?? '')) throw err;
      const until = Date.now() + 5 + Math.floor(Math.random() * 15);
      while (Date.now() < until) { /* brief synchronous wait */ }
    }
  }
}
