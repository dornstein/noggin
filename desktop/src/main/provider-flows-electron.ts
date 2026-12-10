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
// `listInstances` isn't wired here — desktop's "recents" list lives
// in the renderer (`recents.ts` in localStorage), and Phase 4 keeps
// that arrangement. A future phase can move recents into a
// provider-listInstances surface if we want server-side recents.

import { writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { dialog, type BrowserWindow } from 'electron';

import { openNoggin, SCHEMA_VERSION } from '@noggin/engine';
import { toYaml } from '@noggin/engine/serializers/yaml';
import type { ProviderFlows } from '@noggin/rpc';

function seedYamlContent(title?: string): string {
  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  if (!cleanTitle) return 'schemaVersion: 1\nitems: []\n';
  return `schemaVersion: 1\ntitle: ${JSON.stringify(cleanTitle)}\nitems: []\n`;
}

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

    async pickToOpen(scheme: string, hints?: Record<string, unknown>): Promise<string | null> {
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
      if (result.canceled || result.filePaths.length === 0) return null;
      // Return a canonical `file://` location, not the raw OS path: the
      // engine's `noggin.open` resolves providers by URL scheme.
      return pathToFileURL(result.filePaths[0]).href;
    },

    async create(scheme: string, hints?: Record<string, unknown>): Promise<string | null> {
      if (scheme !== 'file://') return null;

      // Recreate a missing file in place without showing a save dialog.
      if (typeof hints?.exactUri === 'string' && /^file:\/\//i.test(hints.exactUri)) {
        const fsPath = fileURLToPath(hints.exactUri);
        mkdirSync(path.dirname(fsPath), { recursive: true });
        if (!existsSync(fsPath)) {
          writeFileSync(fsPath, seedYamlContent(typeof hints.title === 'string' ? hints.title : undefined), 'utf8');
        }
        return pathToFileURL(fsPath).href;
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
      if (result.canceled || !result.filePath) return null;

      if (copyFromUri) {
        const src = await openNoggin(copyFromUri, { watch: false });
        try {
          const doc = {
            schemaVersion: SCHEMA_VERSION,
            ...(src.title ? { title: src.title } : {}),
            ...(src.instructions ? { instructions: src.instructions } : {}),
            items: src.items.map((it) => ({ ...it })),
          };
          mkdirSync(path.dirname(result.filePath), { recursive: true });
          writeFileSync(result.filePath, toYaml(doc), 'utf8');
        } finally {
          await src.dispose();
        }
      } else if (!existsSync(result.filePath)) {
        mkdirSync(path.dirname(result.filePath), { recursive: true });
        writeFileSync(
          result.filePath,
          seedYamlContent(typeof hints?.title === 'string' ? hints.title : undefined),
          'utf8',
        );
      }
      return pathToFileURL(result.filePath).href;
    },
  };
}
