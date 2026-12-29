// Electron implementation of `ProviderFlows`.
//
// The engine providers (`file`, `memory`) know how to open noggins at
// a given location, but they don't know how to PICK a location. That
// UX is host-specific — for desktop it's a native open / save dialog.
//
// We answer the three flow methods we care about today:
//   - pickToOpen('file://', …)   → native open dialog
//   - create('file://', …)       → native save dialog + an empty
//                                    YAML file at the chosen path
//   - describe(scheme)           → static labels per scheme
//
// Electron can't close an open or save dialog from code, so a request
// canceled while one is up stops once the user closes it.
//
// `listInstances` isn't wired here — desktop's "recents" list lives
// in the renderer (`recents.ts` in localStorage), and Phase 4 keeps
// that arrangement. A future phase can move recents into a
// provider-listInstances surface if we want server-side recents.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { dialog, type BrowserWindow } from 'electron';

import { openNoggin } from '@noggin/engine';
import { createFileNoggin } from '@noggin/engine/providers/file';
import type { ProviderFlows } from '@noggin/rpc';

const DESCRIPTIONS: Record<string, { displayName: string; description: string }> = {
  'file://': {
    displayName: 'Local file',
    description: 'YAML file on disk. Watched for external edits.',
  },
  'https://': {
    displayName: 'Public URL',
    description: 'Read-only remote YAML noggin fetched over HTTPS.',
  },
  'memory://': {
    displayName: 'In-memory',
    description: 'Ephemeral noggin held only in this process. Lost on close.',
  },
};

export function createElectronProviderFlows(window: BrowserWindow): ProviderFlows {
  return {
    async describe(scheme: string) {
      return DESCRIPTIONS[scheme] ?? {};
    },

    async pickToOpen(scheme, hints, context): Promise<string | null> {
      if (scheme !== 'file://') return null;
      const defaultPath = typeof hints?.defaultPath === 'string' && hints.defaultPath
        ? hints.defaultPath
        : undefined;
      const result = await dialog.showOpenDialog(window, {
        title: 'Open noggin',
        ...(defaultPath ? { defaultPath } : {}),
        properties: ['openFile'],
        filters: [
          { name: 'Noggin (YAML)', extensions: ['yaml', 'yml'] },
          { name: 'All files', extensions: ['*'] },
        ],
      });
      context?.signal.throwIfAborted();
      if (result.canceled || result.filePaths.length === 0) return null;
      // Return a canonical `file://` location, not the raw OS path: the
      // engine's `noggin.open` resolves providers by URL scheme.
      return pathToFileURL(result.filePaths[0]).href;
    },

    async create(scheme, hints, context): Promise<string | null> {
      if (scheme !== 'file://') return null;
      const title = (typeof hints?.title === 'string' && hints.title.trim()) || undefined;

      // Recreate a missing file in place without showing a save dialog.
      if (typeof hints?.exactUri === 'string' && /^file:\/\//i.test(hints.exactUri)) {
        return createFileNoggin(fileURLToPath(hints.exactUri), { title, signal: context?.signal });
      }

      const defaultFilename = typeof hints?.defaultFilename === 'string' && hints.defaultFilename
        ? hints.defaultFilename
        : '.noggin.yaml';
      const defaultPath = typeof hints?.defaultPath === 'string' && hints.defaultPath
        ? path.join(hints.defaultPath, defaultFilename)
        : defaultFilename;
      const copyFromUri = typeof hints?.copyFromUri === 'string' && hints.copyFromUri
        ? hints.copyFromUri
        : null;

      const result = await dialog.showSaveDialog(window, {
        title: copyFromUri ? 'Save local copy' : 'Create new noggin',
        defaultPath,
        filters: [{ name: 'Noggin (YAML)', extensions: ['yaml'] }],
      });
      context?.signal.throwIfAborted();
      if (result.canceled || !result.filePath) return null;

      if (copyFromUri) {
        const src = await openNoggin(copyFromUri, { watch: false });
        try {
          return await createFileNoggin(result.filePath, { from: src, replace: true, signal: context?.signal });
        } finally {
          await src.dispose();
        }
      }
      return createFileNoggin(result.filePath, { title, signal: context?.signal });
    },
  };
}
