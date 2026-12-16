// Format the live VS Code canvas tab title for the chat's currently open noggin.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_CANVAS_TITLE = 'Noggin';

function normalizeFsPath(p) {
  return String(p ?? '').replace(/[\\/]+$/, '');
}

/**
 * Derive a concise, human-friendly tab title for a noggin URI.
 * Prefers the noggin's explicit `title` when set; otherwise falls back to
 * a clean filename/folder/URL label, or `'Noggin'` when no noggin is open.
 *
 * @param {{ uri?: string | null, title?: string | null, workspacePath?: string | null }} opts
 * @returns {string}
 */
export function formatCanvasTitle({ uri, title, workspacePath } = {}) {
  const cleanUri = typeof uri === 'string' ? uri.trim() : '';
  if (!cleanUri) return DEFAULT_CANVAS_TITLE;

  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  if (cleanTitle) return cleanTitle;

  if (/^file:\/\//i.test(cleanUri)) {
    try {
      const fsPath = fileURLToPath(cleanUri);
      const base = path.basename(fsPath);
      if (base.toLowerCase() === '.noggin.yaml') {
        const dirName = path.basename(path.dirname(fsPath));
        return dirName || base;
      }
      const ws = typeof workspacePath === 'string' && workspacePath.trim()
        ? normalizeFsPath(workspacePath.trim())
        : '';
      if (ws) {
        const rel = path.relative(ws, fsPath);
        if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
          return rel.replace(/\\/g, '/');
        }
      }
      return base || DEFAULT_CANVAS_TITLE;
    } catch {
      return DEFAULT_CANVAS_TITLE;
    }
  }

  if (/^https?:\/\//i.test(cleanUri)) {
    try {
      const u = new URL(cleanUri);
      const pathname = u.pathname.replace(/\/+$/, '');
      const lastSegment = pathname.split('/').filter(Boolean).pop();
      return lastSegment || u.host || DEFAULT_CANVAS_TITLE;
    } catch {
      return DEFAULT_CANVAS_TITLE;
    }
  }

  return cleanUri;
}
