// Everything this window asks the main process for, and everything main
// sends it unasked, besides noggins and settings (those are noggin-rpc's
// own). ../../main/index.ts answers these.

import type { IpcRendererLike } from '@noggin/rpc/transports/electron-ipc';

export interface DesktopRequests {
  /** Ask where to save an export. False if the picker was dismissed. */
  'markdown.save': (params: { text: string; sourceUri?: string }) => boolean;

  /** The form a target is stored in, relative to `noggin` where it can be. */
  'attachment.normalize': (params: { target: string; noggin: string }) => string;
  /** Also opens a web address that isn't attached to anything. */
  'attachment.open': (params: { target: string; noggin?: string }) => void;

  /** Changes to it arrive as `update` updates. */
  'update.status': () => UpdaterStatus;
  'update.check': () => void;
  /** Quit, install the downloaded update, and start again. */
  'update.install': () => void;

  'about.show': () => void;
  'feedback.send': () => void;
}

export interface DesktopUpdates {
  update: UpdaterStatus;
}

export type UpdaterStatus =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'up-to-date'; currentVersion: string }
  | { kind: 'available'; version: string }
  | { kind: 'downloading'; version: string; percent: number; bytesPerSecond: number; transferred: number; total: number }
  | { kind: 'downloaded'; version: string }
  | { kind: 'error'; message: string };

/** What the preload puts on `window`: the connection everything above goes
 *  over, and the one thing Electron only offers in the window's process. */
export interface PreloadBridges {
  readonly nogginRpcIpc: IpcRendererLike;
  readonly dnd: {
    /** A dropped file's path, or '' if it isn't a file on disk. */
    getPathForFile(file: File): string;
  };
}

declare global {
  interface Window extends Partial<PreloadBridges> {}
}
