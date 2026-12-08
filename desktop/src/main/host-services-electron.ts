// Electron implementation of `HostServices`.
//
// `pickFile` / `pickNewFile` / `showError` / `openExternal` are
// handled natively by main. `showInputBox` / `showQuickPick` /
// `showConfirm` need React UI, which only the renderer can render —
// so main forwards those over the host-services RPC arc to the
// renderer's `HostServicesReactImpl`, and awaits the reply. The
// channel contract is in `@shared/host-services-rpc`; this module is
// the main-side client.
//
// `pickNewFile` only *picks* a path — it does NOT seed a file. Creating
// a new empty noggin is the provider `create` flow's job
// (`provider-flows-electron.ts`), so seeding lives in exactly one place.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { dialog, shell, type BrowserWindow } from 'electron';
import { resolveAttachmentTarget } from '@noggin/engine/providers/file';

import type {
  HostOpenExternalRequest,
  HostOpenExternalResponse,
  HostPickFileRequest,
  HostPickFileResponse,
  HostPickNewFileRequest,
  HostPickNewFileResponse,
  HostShowConfirmRequest,
  HostShowConfirmResponse,
  HostShowErrorRequest,
  HostShowErrorResponse,
  HostShowInputBoxRequest,
  HostShowInputBoxResponse,
  HostShowQuickPickRequest,
  HostShowQuickPickResponse,
  HostServices,
} from '@noggin/rpc';

import { createHostServicesRpcClient } from './host-services-rpc-client.js';

/** Build a HostServices bound to the given window. */
export function createElectronHostServices(window: BrowserWindow): HostServices {
  const rendererImpl = createHostServicesRpcClient(window);

  return {
    async pickFile(opts: HostPickFileRequest): Promise<HostPickFileResponse> {
      const result = await dialog.showOpenDialog(window, {
        title: opts.title ?? 'Open noggin',
        defaultPath: opts.defaultPath,
        filters: toElectronFilters(opts.filters),
        properties: opts.multiple
          ? ['openFile', 'multiSelections']
          : ['openFile'],
      });
      if (result.canceled) return { paths: [] };
      return { paths: result.filePaths };
    },

    async pickNewFile(opts: HostPickNewFileRequest): Promise<HostPickNewFileResponse> {
      const result = await dialog.showSaveDialog(window, {
        title: opts.title ?? 'Create new noggin',
        defaultPath: opts.defaultPath ?? '.noggin.yaml',
        filters: toElectronFilters(opts.filters),
      });
      if (result.canceled || !result.filePath) return { path: null };
      return { path: result.filePath };
    },

    async showError(opts: HostShowErrorRequest): Promise<HostShowErrorResponse> {
      // showErrorBox is sync and modal — fine for an error popup.
      dialog.showErrorBox(opts.message, opts.detail ?? '');
      return { acknowledged: true };
    },

    async openExternal(opts: HostOpenExternalRequest): Promise<HostOpenExternalResponse> {
      if (typeof opts.target !== 'string' || !opts.target.trim()) {
        return { opened: false };
      }
      let resolved;
      try {
        resolved = resolveAttachmentTarget(opts.target, opts.nogginLocation);
      } catch {
        return { opened: false };
      }
      if (resolved.kind === 'url') {
        if (!/^https?:\/\//i.test(resolved.url)) return { opened: false };
        await shell.openExternal(resolved.url);
        return { opened: true };
      }
      if (!existsSync(resolved.path)) return { opened: false };
      const ext = path.extname(resolved.path).toLowerCase();
      if (REVEAL_ONLY_EXTENSIONS.has(ext)) {
        shell.showItemInFolder(resolved.path);
        return { opened: true };
      }
      const err = await shell.openPath(resolved.path);
      return { opened: err === '' };
    },

    showInputBox(opts: HostShowInputBoxRequest): Promise<HostShowInputBoxResponse> {
      return rendererImpl.request<HostShowInputBoxResponse>('inputBox', opts);
    },

    showQuickPick(opts: HostShowQuickPickRequest): Promise<HostShowQuickPickResponse> {
      return rendererImpl.request<HostShowQuickPickResponse>('quickPick', opts);
    },

    showConfirm(opts: HostShowConfirmRequest): Promise<HostShowConfirmResponse> {
      return rendererImpl.request<HostShowConfirmResponse>('confirm', opts);
    },
  };
}

const REVEAL_ONLY_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.com', '.msi', '.ps1', '.vbs', '.vbe',
  '.jse', '.wsf', '.wsh', '.scr', '.pif', '.cpl', '.sh', '.command', '.app',
]);

function toElectronFilters(
  filters: readonly { readonly name: string; readonly extensions: readonly string[] }[] | undefined,
): Electron.FileFilter[] | undefined {
  if (!filters) return undefined;
  return filters.map((f) => ({ name: f.name, extensions: [...f.extensions] }));
}
