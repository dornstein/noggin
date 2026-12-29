// The machine-wide settings file every Node host shares:
// `~/.noggin/settings.json`, or `$NOGGIN_HOME/settings.json`.
//
// Node only — import from `@noggin/settings/file`. It's saved the same way as
// a noggin file (see engine/providers/safe-file.mjs), and changes made by other
// processes are picked up by checking whether the file is a different version.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  createReader,
  fileStamp,
  SAVE_TIMEOUT_MS,
  saveFile,
  type SafeFileError,
} from '../../engine/providers/safe-file.mjs';
import {
  emptySettingsDocument,
  parseSettingsDocument,
  serializeSettingsDocument,
  type SettingsDocument,
} from './document.ts';
import { NogginSettingsError } from './errors.ts';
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

/** @public Open the settings file (it needn't exist yet). */
export function openFileSettingsStore(opts: FileSettingsStoreOptions = {}): FileSettingsStore {
  const file = path.resolve(opts.path ?? defaultSettingsPath());
  let tail: Promise<unknown> = Promise.resolve();
  /** The version of the file these values are from. */
  let stamp: string | null = null;
  let hadContents = false;
  /** The reader for a load that's waiting for the file to settle. */
  let reader: ReturnType<typeof createReader> | null = null;
  let firstLoad = true;

  const load = () => {
    const isFirst = firstLoad;
    firstLoad = false;
    reader ??= createReader(file, { hadContents, missingIsNew: true });
    const seen = stampOrProblem(file);
    try {
      const found = reader.attempt();
      if (!found) return isFirst ? readAsItIs(file) : undefined;
      reader = null;
      stamp = found.stamp;
      hadContents = found.bytes !== null;
      return parse(found.bytes, file);
    } catch (error) {
      reader = null;
      stamp = seen;
      throw settingsProblem(error, file);
    }
  };

  const store = createDocumentSettingsStore({
    load,
    update(change, { signal } = {}) {
      const deadline = performance.now() + SAVE_TIMEOUT_MS;
      const saving = tail.then(async () => {
        try {
          const saved = await saveFile(file, (bytes) => {
            const value = change(parse(bytes, file) ?? emptySettingsDocument());
            return { next: serializeSettingsDocument(value), value };
          }, { deadline, hadContents, missingIsNew: true, signal });
          reader = null;
          stamp = saved.stamp;
          hadContents = true;
          return saved.value;
        } catch (error) {
          if (signal?.aborted && error === signal.reason) throw error;
          throw settingsProblem(error, file, 'NOT saved. ');
        }
      });
      tail = saving.catch(() => {});
      return saving;
    },
    normalize: (location) => nogginSettingsKey(isUrlOrAbsolute(location) ? location : path.resolve(location)),
    onError: opts.onError,
  });

  const timer = opts.watch === false ? null : setInterval(() => {
    if (reader || stampOrProblem(file) !== stamp) store.refresh();
  }, opts.pollIntervalMs ?? 500);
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

function parse(bytes: Uint8Array | null, file: string): SettingsDocument | null {
  return bytes && parseSettingsDocument(new TextDecoder().decode(bytes), file);
}

/** For the first load, when there are no earlier values to show while the
 *  file settles. Half of a settings file isn't valid JSON, so it's skipped. */
function readAsItIs(file: string): SettingsDocument | undefined {
  try { return parse(fs.readFileSync(file), file) ?? undefined; } catch { return undefined; }
}

/** For noticing that something about the file is different. Never throws. */
function stampOrProblem(file: string): string | null {
  try { return fileStamp(file); }
  catch (error) { return String((error as NodeJS.ErrnoException).code); }
}

function settingsProblem(error: unknown, file: string, prefix = ''): NogginSettingsError {
  if (error instanceof NogginSettingsError) {
    return prefix ? new NogginSettingsError(error.code, prefix + error.message, { cause: error }) : error;
  }
  const { message, reason } = error as SafeFileError;
  const advice = reason === 'empty' ? ' Delete it to go back to the default settings.' : '';
  return new NogginSettingsError('settings-io', `${prefix}${message}${advice} (${file})`, { cause: error });
}
