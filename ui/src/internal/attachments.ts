// Shared attachment display and external drag-and-drop helpers for @noggin/ui.
// Platform-neutral (browser-safe, no node:* imports).

import type { Attachment } from '@noggin/engine';
import type { WorkOptions } from '../work.js';

const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]+:/;

export type AttachmentKind = 'url' | 'file';

export interface AttachmentDisplay {
  kind: AttachmentKind;
  primary: string;
  secondary?: string;
  tooltip: string;
}

/** Strip matching surrounding quotes (e.g. Windows Explorer "Copy as path"). */
export function stripSurroundingQuotes(value: string): string {
  let s = value.trim();
  if (s.length >= 2) {
    const first = s[0];
    const last = s[s.length - 1];
    if ((first === '"' && last === '"') || (first === '\'' && last === '\'')) {
      s = s.slice(1, -1).trim();
    }
  }
  return s;
}

/** True when `target` is a non-`file:` URL (`https://`, `http://`, `vscode://`, …). */
export function isUrlAttachment(target: string): boolean {
  const trimmed = stripSurroundingQuotes(target);
  return URL_SCHEME_RE.test(trimmed) && !/^file:/i.test(trimmed);
}

/** True when `target` is an http(s) URL that a browser can open directly. */
export function isHttpUrl(target: string): boolean {
  return /^https?:\/\//i.test(target.trim());
}

/** Codicon name for an attachment target (`globe` for URLs, `file` for local files). */
export function attachmentIconName(target: string): 'globe' | 'file' {
  return isUrlAttachment(target) ? 'globe' : 'file';
}

function cleanFilePathForDisplay(target: string): string {
  const trimmed = target.trim();
  if (/^file:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      let pathname = decodeURIComponent(parsed.pathname);
      if (/^\/[A-Za-z]:\//.test(pathname)) pathname = pathname.slice(1);
      return pathname;
    } catch {
      return trimmed.replace(/^file:\/\//i, '');
    }
  }
  return trimmed;
}

function basenameOf(p: string): string {
  const normalized = p.replace(/\\/g, '/').replace(/\/+$/, '');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

/** Derive primary label, optional muted subtitle, kind, and tooltip for an attachment. */
export function formatAttachmentDisplay(att: Attachment): AttachmentDisplay {
  const target = att.target.trim();
  const tooltip = att.label ? `${att.label}\n${target}` : target;

  if (isUrlAttachment(target)) {
    let host = '';
    let readableUrl = target;
    try {
      const u = new URL(target);
      host = u.host;
      const pathAndMore = (u.pathname === '/' ? '' : u.pathname) + u.search + u.hash;
      readableUrl = host ? `${host}${pathAndMore}` : target;
    } catch {
      // Custom scheme or non-standard URL: fall back to raw target.
    }
    if (att.label) {
      return {
        kind: 'url',
        primary: att.label,
        secondary: host || target,
        tooltip,
      };
    }
    return {
      kind: 'url',
      primary: readableUrl,
      tooltip,
    };
  }

  const displayPath = cleanFilePathForDisplay(target);
  const name = basenameOf(displayPath) || displayPath;
  if (att.label) {
    return {
      kind: 'file',
      primary: att.label,
      secondary: displayPath,
      tooltip,
    };
  }
  return {
    kind: 'file',
    primary: name,
    secondary: displayPath !== name ? displayPath : undefined,
    tooltip,
  };
}

// Track whether an internal Noggin item drag is active so external attachment
// and pane drop handlers never hijack tree reordering, Alt-drag transclusion
// links, or drag-to-chat payloads from any view or modal.
let internalTreeDragActive = false;
let internalDragGen = 0;
let cleanupDragListeners: (() => void) | null = null;

export function setInternalTreeDragActive(active: boolean): void {
  internalDragGen += 1;
  internalTreeDragActive = active;
  if (cleanupDragListeners) {
    cleanupDragListeners();
    cleanupDragListeners = null;
  }
  if (active && typeof document !== 'undefined') {
    const gen = internalDragGen;
    const resetNow = () => {
      if (internalDragGen === gen) setInternalTreeDragActive(false);
    };
    const resetAfterDrop = () => {
      // Defer past synchronous bubble-phase onDrop handlers so they still see
      // `isInternalTreeDragActive() === true` during the drop tick.
      queueMicrotask(resetNow);
    };
    document.addEventListener('dragend', resetNow, true);
    document.addEventListener('drop', resetAfterDrop, true);
    cleanupDragListeners = () => {
      document.removeEventListener('dragend', resetNow, true);
      document.removeEventListener('drop', resetAfterDrop, true);
    };
  }
}

export function isInternalTreeDragActive(): boolean {
  return internalTreeDragActive;
}

/**
 * True when a DataTransfer looks like an external file or URL drop (OS file
 * manager, browser link/address bar, VS Code Explorer/editor tab), and NOT an
 * internal NogginTree reorder/drag-to-chat operation.
 */
export function isExternalAttachmentDrag(dt: DataTransfer | null | undefined): boolean {
  if (!dt || internalTreeDragActive) return false;
  const types = Array.from(dt.types ?? []);
  if (types.includes('application/vnd.code.symbols')) return false;
  return types.includes('Files')
    || types.includes('text/uri-list')
    || types.includes('application/vnd.code.uri-list')
    || types.includes('ResourceURLs');
}

function parseUriList(raw: string): string[] {
  const out: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = stripSurroundingQuotes(line);
    if (!trimmed || trimmed.startsWith('#')) continue;
    out.push(trimmed);
  }
  return out;
}

export interface DroppedAttachmentPayload {
  /** Direct URI/path strings captured synchronously from DataTransfer. */
  directTargets: string[];
  /** Dropped File objects captured synchronously so they remain readable across awaits. */
  files: File[];
}

/**
 * Synchronously capture all drop payload data during the `drop` event tick
 * (before the browser clears `event.dataTransfer`).
 */
export function captureDroppedPayload(dt: DataTransfer | null | undefined): DroppedAttachmentPayload {
  if (!dt) return { directTargets: [], files: [] };
  const directTargets: string[] = [];
  const files = dt.files && dt.files.length > 0 ? Array.from(dt.files) : [];

  const uriList = dt.getData?.('text/uri-list') || dt.getData?.('application/vnd.code.uri-list');
  if (uriList) directTargets.push(...parseUriList(uriList));

  if (directTargets.length === 0) {
    const resourceUrls = dt.getData?.('ResourceURLs');
    if (resourceUrls) {
      try {
        const parsed = JSON.parse(resourceUrls);
        if (Array.isArray(parsed)) {
          for (const entry of parsed) {
            if (typeof entry === 'string' && entry.trim()) directTargets.push(stripSurroundingQuotes(entry));
          }
        }
      } catch { /* ignore malformed ResourceURLs */ }
    }
  }

  if (directTargets.length === 0 && files.length === 0) {
    const text = stripSurroundingQuotes(dt.getData?.('text/plain') ?? '');
    if (text && /^(https?|file):\/\//i.test(text) && !/[\r\n\s]/.test(text)) {
      directTargets.push(text);
    }
  }

  return { directTargets, files };
}

/**
 * Extract raw attachment targets synchronously (legacy/sync helper).
 */
export function extractDroppedTargets(
  dt: DataTransfer | null | undefined,
  resolveDroppedFile?: (file: File) => string | null,
): string[] {
  const { directTargets, files } = captureDroppedPayload(dt);
  const raw: string[] = [];
  for (const file of files) {
    const resolved = resolveDroppedFile?.(file)
      || ((file as File & { path?: string }).path ?? '');
    if (resolved && resolved.trim()) raw.push(stripSurroundingQuotes(resolved));
  }
  if (raw.length === 0) raw.push(...directTargets);

  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const target of raw) {
    if (seen.has(target)) continue;
    seen.add(target);
    deduped.push(target);
  }
  return deduped;
}

export interface ResolvedDropResult {
  targets: string[];
  unresolvedFiles: string[];
}

/** How an app works out what was dropped. */
export interface DropOptions {
  resolveDroppedFile?: (file: File) => string | null | Promise<string | null>;
  normalizeAttachmentTarget?: (rawTarget: string, opts: WorkOptions) => string | Promise<string>;
}

/**
 * Resolve and normalize a synchronously-captured drop payload (supports both
 * sync Electron `webUtils.getPathForFile` and async host file locators).
 */
export async function resolveAndNormalizeDrop(
  { directTargets, files }: DroppedAttachmentPayload,
  opts: DropOptions,
  work: WorkOptions,
): Promise<ResolvedDropResult> {
  const raw: string[] = [];
  const unresolvedFiles: string[] = [];

  if (directTargets.length > 0) {
    raw.push(...directTargets);
  } else if (files.length > 0) {
    for (const file of files) {
      const legacyPath = (file as File & { path?: string }).path ?? '';
      const resolved = legacyPath || (opts.resolveDroppedFile ? await opts.resolveDroppedFile(file) : null) || '';
      if (resolved && resolved.trim()) raw.push(stripSurroundingQuotes(resolved));
      else if (file.name) unresolvedFiles.push(file.name);
    }
  }

  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const cleaned = stripSurroundingQuotes(entry);
    if (!cleaned) continue;
    const next = opts.normalizeAttachmentTarget
      ? stripSurroundingQuotes(await opts.normalizeAttachmentTarget(cleaned, work))
      : cleaned;
    if (!next || seen.has(next)) continue;
    seen.add(next);
    normalized.push(next);
  }
  return { targets: normalized, unresolvedFiles };
}

/** `hint`: another way to attach a file in this app, following "or". */
export function formatUnresolvedDropMessage(unresolvedFiles: readonly string[], hint?: string): string {
  const names = unresolvedFiles.slice(0, 2).map((n) => `"${n}"`).join(', ');
  const more = unresolvedFiles.length > 2 ? ` (+${unresolvedFiles.length - 2} more)` : '';
  return `Can't read the file path for ${names}${more} from an OS drop here. Copy its path and paste into + Add${hint ? `, or ${hint}` : ''}.`;
}
