// NogginStackStore — controller for stackable collapsible noggin panes,
// shared across hosts (Copilot Canvas and Electron Desktop).
//
// Pure JS/TS with zero React or Node dependencies, mirroring
// `createNogginListStore` and `createNogginActions`. Hosts persist the
// serialized snapshot (`panes`, `focusedUri`) in Host-bucket storage
// (e.g. ~/.noggin/canvas-state.json for Canvas, localStorage for Desktop).

/** @public Persisted layout entry for one open noggin pane in a stack. */
export interface NogginStackEntry {
  /** Canonical noggin URI (e.g. `file:///...` or `https://...`). */
  readonly uri: string;
  /** Whether the pane body is expanded. */
  readonly expanded: boolean;
  /** Relative vertical flex weight among expanded panes (default 1). */
  readonly weight: number;
}

/** @public Serialized stack state owned by a Host. */
export interface NogginStackSnapshot {
  readonly panes: readonly NogginStackEntry[];
  readonly focusedUri: string | null;
}

/** @public Undo record for the most recently closed pane. */
export interface ClosedNogginPane {
  readonly uri: string;
  readonly index: number;
  readonly expanded: boolean;
  readonly weight: number;
}

/** @public Options for {@link NogginStackStore.open}. */
export interface OpenPaneOptions {
  /** Collapse other expanded panes when opening. Default false. */
  readonly autoCollapse?: boolean;
  /** Expand the opened pane. Default true. */
  readonly expand?: boolean;
  /** Insertion index when `uri` is not yet open. Default 0 (top of stack). */
  readonly insertAt?: number;
}

/** @public Options for {@link createNogginStackStore}. */
export interface CreateNogginStackStoreOptions {
  readonly initial?: Partial<NogginStackSnapshot>;
  readonly onStateChange?: (snapshot: NogginStackSnapshot) => void;
}

/** @public Controller for a vertical stack of collapsible noggin panes. */
export interface NogginStackStore {
  readonly panes: readonly NogginStackEntry[];
  readonly focusedUri: string | null;
  readonly lastClosed: ClosedNogginPane | null;

  snapshot(): NogginStackSnapshot;
  has(uri: string): boolean;

  /**
   * Open `uri` in the stack.
   *  - If `uri` is already open: preserves its existing position in the stack,
   *    expands it (unless `expand: false`), optionally collapses siblings, and
   *    focuses it.
   *  - If `uri` is not open: inserts it at `insertAt ?? 0` (top of stack),
   *    expands it (unless `expand: false`), optionally collapses siblings, and
   *    focuses it.
   */
  open(uri: string, opts?: OpenPaneOptions): void;

  /** Close a pane and capture it in `lastClosed` for one-step Undo. */
  close(uri: string): void;

  /** Close every pane except `keepUri`, ensuring `keepUri` is expanded & focused. */
  closeOthers(keepUri: string): void;

  /** Restore the most recently closed pane at its previous index. Returns its URI or null. */
  undoClose(): string | null;

  /** Clear any pending undo record without restoring. */
  dismissUndo(): void;

  /** Toggle a pane's expanded/collapsed state. */
  toggleExpanded(uri: string): void;

  /** Explicitly set a pane's expanded/collapsed state. */
  setExpanded(uri: string, expanded: boolean): void;

  /** Move a pane one slot up (-1) or down (+1). */
  move(uri: string, delta: -1 | 1): void;

  /** Move a pane to an explicit index. */
  reorder(uri: string, toIndex: number): void;

  /** Update relative weights of two adjacent expanded panes during splitter drag. */
  setWeights(topUri: string, bottomUri: string, topWeight: number, bottomWeight: number): void;

  /** Reset two adjacent expanded panes back to equal weights (1 : 1). */
  resetWeights(topUri: string, bottomUri: string): void;

  /** Focus an open pane (without toggling expansion). */
  setFocused(uri: string | null): void;

  /** Replace the full stack snapshot (e.g. syncing an external host-state update). Pass `{ persist: true }` for user-initiated replacements. */
  replaceAll(next: Partial<NogginStackSnapshot>, opts?: { readonly persist?: boolean }): void;

  onDidChange(cb: () => void): { dispose: () => void };
}

const MIN_WEIGHT = 0.02;
const DEFAULT_MAX_RECENTS = 25;

function clampWeight(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 1;
  return Math.max(MIN_WEIGHT, n);
}

/** Normalize a URI for equality comparisons (lowercase Windows drive letter on `file://`). */
export function normalizeStackUri(uri: string): string {
  const trimmed = uri.trim();
  if (/^file:\/\/\/[A-Za-z]:/.test(trimmed)) {
    return trimmed.replace(/^file:\/\/\/([A-Za-z]):/, (_m, d: string) => `file:///${d.toLowerCase()}:`);
  }
  return trimmed;
}

function sameUri(a: string, b: string): boolean {
  return normalizeStackUri(a) === normalizeStackUri(b);
}

function sanitizePanes(input: readonly Partial<NogginStackEntry>[] | undefined): NogginStackEntry[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: NogginStackEntry[] = [];
  for (const raw of input) {
    if (!raw || typeof raw.uri !== 'string' || !raw.uri.trim()) continue;
    const uri = raw.uri.trim();
    const key = normalizeStackUri(uri);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      uri,
      expanded: raw.expanded !== false,
      weight: clampWeight(raw.weight),
    });
  }
  return out;
}

/** @public Build a {@link NogginStackStore}. */
export function createNogginStackStore(
  opts: CreateNogginStackStoreOptions = {},
): NogginStackStore {
  let panes: NogginStackEntry[] = sanitizePanes(opts.initial?.panes);
  let focusedUri: string | null =
    typeof opts.initial?.focusedUri === 'string' && panes.some((p) => sameUri(p.uri, opts.initial!.focusedUri!))
      ? panes.find((p) => sameUri(p.uri, opts.initial!.focusedUri!))!.uri
      : (panes.find((p) => p.expanded)?.uri ?? panes[0]?.uri ?? null);
  let lastClosed: ClosedNogginPane | null = null;
  const listeners = new Set<() => void>();

  const snapshot = (): NogginStackSnapshot => ({
    panes: panes.slice(),
    focusedUri,
  });

  const emit = (persist: boolean): void => {
    if (persist && opts.onStateChange) {
      try { opts.onStateChange(snapshot()); }
      catch (err) {
        // eslint-disable-next-line no-console
        console.warn('nogginStackStore: onStateChange threw', err);
      }
    }
    for (const cb of [...listeners]) {
      try { cb(); } catch (err) {
        // eslint-disable-next-line no-console
        console.error('nogginStackStore: onDidChange listener threw', err);
      }
    }
  };

  const findIndex = (uri: string): number => panes.findIndex((p) => sameUri(p.uri, uri));

  return {
    get panes(): readonly NogginStackEntry[] { return panes; },
    get focusedUri(): string | null { return focusedUri; },
    get lastClosed(): ClosedNogginPane | null { return lastClosed; },

    snapshot,

    has(uri: string): boolean {
      return findIndex(uri) >= 0;
    },

    open(uri: string, openOpts: OpenPaneOptions = {}): void {
      const clean = uri.trim();
      if (!clean) return;
      const expand = openOpts.expand !== false;
      const autoCollapse = openOpts.autoCollapse === true;
      const existingIdx = findIndex(clean);

      if (existingIdx >= 0) {
        // Preserve existing order; only expand (and optionally collapse siblings) + focus.
        const existingUri = panes[existingIdx]!.uri;
        let changed = focusedUri !== existingUri;
        const next = panes.map((p, idx) => {
          if (idx === existingIdx) {
            const nextExpanded = expand ? true : p.expanded;
            if (nextExpanded !== p.expanded) changed = true;
            return nextExpanded === p.expanded ? p : { ...p, expanded: nextExpanded };
          }
          if (autoCollapse && expand && p.expanded) {
            changed = true;
            return { ...p, expanded: false };
          }
          return p;
        });
        if (!changed) return;
        panes = next;
        focusedUri = existingUri;
        if (lastClosed && sameUri(lastClosed.uri, existingUri)) lastClosed = null;
        emit(true);
        return;
      }

      const idx = openOpts.insertAt === undefined
        ? 0
        : Math.max(0, Math.min(panes.length, Math.floor(openOpts.insertAt)));
      const adjusted = autoCollapse && expand
        ? panes.map((p) => (p.expanded ? { ...p, expanded: false } : p))
        : panes.slice();
      adjusted.splice(idx, 0, { uri: clean, expanded: expand, weight: 1 });
      panes = adjusted;
      focusedUri = clean;
      if (lastClosed && sameUri(lastClosed.uri, clean)) lastClosed = null;
      emit(true);
    },

    close(uri: string): void {
      const idx = findIndex(uri);
      if (idx < 0) return;
      const removed = panes[idx]!;
      panes = panes.slice(0, idx).concat(panes.slice(idx + 1));
      lastClosed = {
        uri: removed.uri,
        index: idx,
        expanded: removed.expanded,
        weight: removed.weight,
      };
      if (focusedUri && sameUri(focusedUri, removed.uri)) {
        focusedUri = panes[idx]?.uri ?? panes[idx - 1]?.uri ?? panes[0]?.uri ?? null;
      }
      emit(true);
    },

    closeOthers(keepUri: string): void {
      const idx = findIndex(keepUri);
      if (idx < 0) return;
      if (panes.length === 1 && panes[0]!.expanded && focusedUri === panes[0]!.uri) return;
      const kept = panes[idx]!;
      panes = [{ ...kept, expanded: true }];
      focusedUri = kept.uri;
      lastClosed = null;
      emit(true);
    },

    undoClose(): string | null {
      if (!lastClosed) return null;
      const target = lastClosed;
      lastClosed = null;
      const existing = findIndex(target.uri);
      if (existing >= 0) {
        focusedUri = panes[existing]!.uri;
        emit(false);
        return focusedUri;
      }
      const idx = Math.max(0, Math.min(panes.length, target.index));
      const next = panes.slice();
      next.splice(idx, 0, {
        uri: target.uri,
        expanded: target.expanded,
        weight: target.weight,
      });
      panes = next;
      focusedUri = target.uri;
      emit(true);
      return target.uri;
    },

    dismissUndo(): void {
      if (!lastClosed) return;
      lastClosed = null;
      emit(false);
    },

    toggleExpanded(uri: string): void {
      const idx = findIndex(uri);
      if (idx < 0) return;
      const current = panes[idx]!;
      const next = panes.slice();
      next[idx] = { ...current, expanded: !current.expanded };
      panes = next;
      focusedUri = current.uri;
      emit(true);
    },

    setExpanded(uri: string, expanded: boolean): void {
      const idx = findIndex(uri);
      if (idx < 0) return;
      const current = panes[idx]!;
      if (current.expanded === expanded && focusedUri === current.uri) return;
      const next = panes.slice();
      next[idx] = { ...current, expanded };
      panes = next;
      if (expanded) focusedUri = current.uri;
      emit(true);
    },

    move(uri: string, delta: -1 | 1): void {
      const idx = findIndex(uri);
      if (idx < 0) return;
      const toIndex = idx + delta;
      if (toIndex < 0 || toIndex >= panes.length) return;
      const next = panes.slice();
      const [item] = next.splice(idx, 1);
      next.splice(toIndex, 0, item!);
      panes = next;
      emit(true);
    },

    reorder(uri: string, toIndex: number): void {
      const idx = findIndex(uri);
      if (idx < 0) return;
      const clamped = Math.max(0, Math.min(panes.length - 1, Math.floor(toIndex)));
      if (clamped === idx) return;
      const next = panes.slice();
      const [item] = next.splice(idx, 1);
      next.splice(clamped, 0, item!);
      panes = next;
      emit(true);
    },

    setWeights(topUri: string, bottomUri: string, topWeight: number, bottomWeight: number): void {
      const topIdx = findIndex(topUri);
      const botIdx = findIndex(bottomUri);
      if (topIdx < 0 || botIdx < 0 || topIdx === botIdx) return;
      const tw = clampWeight(topWeight);
      const bw = clampWeight(bottomWeight);
      if (panes[topIdx]!.weight === tw && panes[botIdx]!.weight === bw) return;
      const next = panes.slice();
      next[topIdx] = { ...next[topIdx]!, weight: tw };
      next[botIdx] = { ...next[botIdx]!, weight: bw };
      panes = next;
      emit(true);
    },

    resetWeights(topUri: string, bottomUri: string): void {
      const topIdx = findIndex(topUri);
      const botIdx = findIndex(bottomUri);
      if (topIdx < 0 || botIdx < 0 || topIdx === botIdx) return;
      if (panes[topIdx]!.weight === 1 && panes[botIdx]!.weight === 1) return;
      const next = panes.slice();
      next[topIdx] = { ...next[topIdx]!, weight: 1 };
      next[botIdx] = { ...next[botIdx]!, weight: 1 };
      panes = next;
      emit(true);
    },

    setFocused(uri: string | null): void {
      if (uri === null) {
        if (focusedUri === null) return;
        focusedUri = null;
        emit(true);
        return;
      }
      const idx = findIndex(uri);
      if (idx < 0) return;
      const canonical = panes[idx]!.uri;
      if (focusedUri === canonical) return;
      focusedUri = canonical;
      emit(true);
    },

    replaceAll(nextSnapshot: Partial<NogginStackSnapshot>, replaceOpts?: { readonly persist?: boolean }): void {
      panes = sanitizePanes(nextSnapshot.panes);
      focusedUri =
        typeof nextSnapshot.focusedUri === 'string' && panes.some((p) => sameUri(p.uri, nextSnapshot.focusedUri!))
          ? panes.find((p) => sameUri(p.uri, nextSnapshot.focusedUri!))!.uri
          : (panes.find((p) => p.expanded)?.uri ?? panes[0]?.uri ?? null);
      emit(replaceOpts?.persist === true);
    },

    onDidChange(cb: () => void): { dispose: () => void } {
      listeners.add(cb);
      return { dispose: () => { listeners.delete(cb); } };
    },
  };
}

// ── Workspace & URI helpers (browser-pure) ──────────────────────────

/** Convert a `file://` URI to an OS-style filesystem path, or null for non-file URIs. */
export function fileUriToFsPath(uri: string): string | null {
  if (!uri || !/^file:\/\//i.test(uri)) return null;
  try {
    const parsed = new URL(uri);
    const pathname = decodeURIComponent(parsed.pathname);
    if (parsed.hostname && parsed.hostname !== 'localhost') {
      return `\\\\${parsed.hostname}${pathname.replace(/\//g, '\\')}`;
    }
    if (/^\/[A-Za-z]:\//.test(pathname)) {
      return pathname.slice(1).replace(/\//g, '\\');
    }
    return pathname;
  } catch {
    return null;
  }
}

/** Human-readable path or URI label for tooltips and untitled pane headers. */
export function displayLocationLabel(uri: string): string {
  return fileUriToFsPath(uri) ?? uri;
}

/** Normalize a workspace folder path (stripping trailing separators) or return null. */
export function normalizeWorkspacePath(workspacePath: string | null | undefined): string | null {
  if (typeof workspacePath !== 'string') return null;
  const trimmed = workspacePath.trim();
  if (!trimmed) return null;
  const fromUri = /^file:\/\//i.test(trimmed) ? fileUriToFsPath(trimmed) : trimmed;
  if (!fromUri) return null;
  // Preserve root slash/drive root (`/` or `C:\`) while trimming redundant trailing slashes.
  if (/^[A-Za-z]:[\\/]+$/.test(fromUri)) return `${fromUri[0]}:\\`;
  if (/^\/+$/.test(fromUri)) return '/';
  return fromUri.replace(/[\\/]+$/, '');
}

/**
 * True when `uri` is a `file://` location inside `workspacePath` (boundary-checked
 * on path separators; case-insensitive on Windows drive paths).
 */
export function isUriInWorkspace(uri: string, workspacePath: string | null | undefined): boolean {
  return relativePathInWorkspace(uri, workspacePath) !== null;
}

/**
 * If `uri` is a `file://` noggin inside `workspacePath`, returns a display-ready
 * workspace-relative path (`.\sub\.noggin.yaml` on Windows or `./sub/.noggin.yaml`
 * on POSIX). Returns null otherwise.
 */
export function relativePathInWorkspace(uri: string, workspacePath: string | null | undefined): string | null {
  const ws = normalizeWorkspacePath(workspacePath);
  if (!ws) return null;
  const fsPath = fileUriToFsPath(uri);
  if (!fsPath) return null;

  const isWin = /^[A-Za-z]:/.test(ws) || ws.startsWith('\\\\');
  const sep = isWin ? '\\' : '/';
  const normWs = ws.replace(/[\\/]/g, sep);
  const normPath = fsPath.replace(/[\\/]/g, sep);
  const prefix = normWs.endsWith(sep) ? normWs : `${normWs}${sep}`;

  const cmpPath = isWin ? normPath.toLowerCase() : normPath;
  const cmpPrefix = isWin ? prefix.toLowerCase() : prefix;
  if (!cmpPath.startsWith(cmpPrefix)) return null;

  const rel = normPath.slice(prefix.length);
  if (!rel) return null;
  return `.${sep}${rel}`;
}

/**
 * Rewrite GitHub `blob` URLs to `raw.githubusercontent.com` so the read-only
 * `https://` provider can fetch raw YAML directly.
 */
export function rewriteGithubBlobUrl(rawUrl: string): { resolved: string; rewritten: boolean } {
  const trimmed = rawUrl.trim();
  const match = /^https?:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/blob\/(.+)$/i.exec(trimmed);
  if (!match) return { resolved: trimmed, rewritten: false };
  return {
    resolved: `https://raw.githubusercontent.com/${match[1]}/${match[2]}/${match[3]}`,
    rewritten: true,
  };
}

/**
 * Move `uri` to the front of a shared User recents list, deduplicating by
 * normalized URI and capping to `max` entries.
 */
export function touchRecentUri(
  recents: readonly string[],
  uri: string,
  max = DEFAULT_MAX_RECENTS,
): string[] {
  const clean = uri.trim();
  if (!clean) return [...recents];
  const key = normalizeStackUri(clean);
  const filtered = recents.filter((entry) => typeof entry === 'string' && entry.trim() && normalizeStackUri(entry) !== key);
  return [clean, ...filtered].slice(0, Math.max(1, max));
}

/** Basename of a folder path for headings like `In noggin · C:\repos\noggin`. */
export function folderDisplayName(workspacePath: string): string {
  const norm = normalizeWorkspacePath(workspacePath) ?? workspacePath;
  const parts = norm.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || norm;
}

/** Turn a noggin title into a safe `.noggin.yaml` filename slug. */
export function slugifyNogginFilename(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug ? `${slug}.noggin.yaml` : '.noggin.yaml';
}
