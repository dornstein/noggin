// Main-process engine — owns the live `Noggin` instance and the
// `RpcServer` that the renderer talks to.
//
// Phase 4 of `docs/plans/2026-06-noggin-rpc.md` moves engine
// instantiation out of the renderer. Main hosts the engine; the
// renderer drives verbs over `noggin-rpc` via `ElectronIpcTransport`.
//
// This module is small on purpose. It exposes:
//
//   attachRpcServer(window, requests) → AttachedRpcServer
//     Pair an `ElectronIpcMainTransport` to the given window's
//     webContents, build a server that owns the engine + provider
//     registry and answers the window's own requests, and return a
//     handle the caller can dispose when the window closes.
//
// Provider flows (pickToOpen / create) and the answers to the window's
// own requests come from siblings to keep this file focused on "what
// does main know about the engine".

import { ipcMain, type BrowserWindow } from 'electron';

import { createElectronIpcMainTransport } from '@noggin/rpc/transports/electron-ipc';
import { createNogginRpcServer, type AppRequestHandlers, type NogginRpcServer } from '@noggin/rpc';

import '@noggin/engine/providers/file';     // registers file://
import '@noggin/engine/providers/memory';   // registers memory://
import '@noggin/engine/providers/http';     // registers http:// and https:// (read-only)
import { createIdentity, type Identity } from '@noggin/identity';
import { openFileSettingsStore, type FileSettingsStore } from '@noggin/settings/file';

import type { DesktopRequests, DesktopUpdates } from '../renderer/src/desktop-requests.js';
import { createElectronProviderFlows } from './provider-flows-electron.js';

const RPC_CHANNEL = 'noggin-rpc';

// The machine-wide settings file (~/.noggin/settings.json), shared by
// every window.
let settings: FileSettingsStore | null = null;
function settingsStore(): FileSettingsStore {
  settings ??= openFileSettingsStore({
    onError: (err) => console.warn(`[noggin] settings: ${err.message}`),
  });
  return settings;
}

let identity: Identity | null = null;
/** Finds out who the person at this computer is. */
function identityOf(): Identity {
  identity ??= createIdentity({
    choices: settingsStore(),
    onError: (err) => console.warn(`[noggin] identity: ${err.message}`),
  });
  return identity;
}

/** Public handle returned by {@link attachRpcServer}. */
export interface AttachedRpcServer {
  /** The underlying server. Disposed by {@link dispose}. */
  readonly server: NogginRpcServer<DesktopUpdates>;
  /** Tear down the server and free its transport. Idempotent. */
  dispose(): Promise<void>;
}

/**
 * Build and attach a noggin-rpc server to the given window.
 *
 * The server lives until the window is closed (the IPC transport
 * notices `webContents 'destroyed'`) or the caller invokes `dispose()`.
 *
 * One server per window. Each call constructs its own transport bound
 * to that window's `webContents`, so multiple windows speak
 * independent RPC streams. Call it before the page loads: anything the
 * page sends before this is lost.
 */
export function attachRpcServer(
  window: BrowserWindow,
  requests: AppRequestHandlers<DesktopRequests>,
): AttachedRpcServer {
  const transport = createElectronIpcMainTransport(
    ipcMain,
    window.webContents,
    { channel: RPC_CHANNEL },
  );

  const server = createNogginRpcServer<DesktopRequests, DesktopUpdates>({
    transport,
    providerFlows: createElectronProviderFlows(window),
    settings: settingsStore(),
    identity: identityOf(),
    requests,
  });

  let disposed = false;
  return {
    server,
    async dispose() {
      if (disposed) return;
      disposed = true;
      await server.dispose();
    },
  };
}
