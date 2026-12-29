// Electron preload script.
//
// The window runs with Electron's secure defaults (`contextIsolation`,
// `sandbox`, no `nodeIntegration`), so it has no `require`, no `process`,
// and no `electron`. This publishes the two things it does get:
//
//   window.nogginRpcIpc: the `'noggin-rpc'` channel and no other. The
//     window asks main for everything over it.
//   window.dnd: a dropped file's path, which Electron only offers here.

import { contextBridge, ipcRenderer, webUtils } from 'electron';

import type { PreloadBridges } from '../renderer/src/desktop-requests';

const RPC_CHANNEL = 'noggin-rpc';

const nogginRpcIpc: PreloadBridges['nogginRpcIpc'] = {
  send(channel, ...args) {
    if (channel !== RPC_CHANNEL) return;
    ipcRenderer.send(channel, ...args);
  },
  on(channel, listener) {
    if (channel === RPC_CHANNEL) ipcRenderer.on(channel, listener);
    return nogginRpcIpc;
  },
  off(channel, listener) {
    if (channel === RPC_CHANNEL) ipcRenderer.removeListener(channel, listener);
    return nogginRpcIpc;
  },
};

const dnd: PreloadBridges['dnd'] = {
  getPathForFile(file) {
    try { return webUtils.getPathForFile(file); }
    catch { return ''; }
  },
};

contextBridge.exposeInMainWorld('nogginRpcIpc', nogginRpcIpc);
contextBridge.exposeInMainWorld('dnd', dnd);
