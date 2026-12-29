// NogginOpenDialog — Radix Dialog modal for opening existing noggins
// from workspace discovery, recents, local disk, or URLs.
//
// Shared by Copilot Canvas and Electron Desktop so both hosts get the
// exact same multi-noggin open experience.

import { useMemo, type ReactElement } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Icon } from './Icon';
import { NogginOpenContent } from './internal/NogginOpenContent';
import type { WorkOptions } from './work.js';
import type { NogginBrowserEntry } from './NogginEmptyLauncher';
import { normalizeStackUri, normalizeWorkspacePath } from './nogginStackStore';

/** @public Props for {@link NogginOpenDialog}. */
export interface NogginOpenDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Open with the inline URL input expanded and focused. */
  readonly initialUrlOpen?: boolean;
  /** Optional attached workspace folder path. */
  readonly workspacePath?: string | null;
  /** Auto-discovered noggins inside `workspacePath`. */
  readonly workspaceNoggins?: readonly NogginBrowserEntry[];
  /** Currently open pane URIs (excluded from Open lists). */
  readonly openUris: readonly string[];
  /** Shared User recent noggin URIs, most recent first. */
  readonly recents: readonly string[];
  /** Optional known metadata (title, counts) keyed by URI. */
  readonly metadataByUri?: Readonly<Record<string, Omit<NogginBrowserEntry, 'uri'>>>;
  /** Open a URI (or raw path/URL input; host resolves bare paths). */
  readonly onOpenLocation: (locationOrUri: string, opts: WorkOptions) => void | Promise<void>;
  /** Trigger native OS file picker (`provider.open('file://')`). Returns chosen canonical URI or null. */
  readonly onBrowseOsFile?: (opts: WorkOptions) => Promise<string | null>;
}

/** @public Open-noggin modal shared across hosts. */
export function NogginOpenDialog({
  open,
  onOpenChange,
  initialUrlOpen = false,
  workspacePath,
  workspaceNoggins = [],
  openUris,
  recents,
  metadataByUri = {},
  onOpenLocation,
  onBrowseOsFile,
}: NogginOpenDialogProps): ReactElement {
  const ws = normalizeWorkspacePath(workspacePath);

  const lookupMeta = (uri: string): Omit<NogginBrowserEntry, 'uri'> => {
    const direct = metadataByUri[uri];
    if (direct) return direct;
    const norm = normalizeStackUri(uri);
    for (const [k, v] of Object.entries(metadataByUri)) {
      if (normalizeStackUri(k) === norm) return v;
    }
    const wsMatch = workspaceNoggins.find((w) => normalizeStackUri(w.uri) === norm);
    return wsMatch ?? {};
  };

  const openSet = useMemo(() => new Set(openUris.map(normalizeStackUri)), [openUris]);

  const wsEntriesUnopened = useMemo(
    () => workspaceNoggins.filter((e) => !openSet.has(normalizeStackUri(e.uri))),
    [workspaceNoggins, openSet],
  );

  const wsUriSet = useMemo(() => new Set(workspaceNoggins.map((w) => normalizeStackUri(w.uri))), [workspaceNoggins]);

  const recentEntries = useMemo(
    () => recents
      .filter((uri, i, arr) => {
        const norm = normalizeStackUri(uri);
        if (openSet.has(norm) || wsUriSet.has(norm)) return false;
        return arr.findIndex((x) => normalizeStackUri(x) === norm) === i;
      })
      .map((uri) => ({ uri, ...lookupMeta(uri) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recents, openSet, wsUriSet, metadataByUri, workspaceNoggins],
  );

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-browser-dialog noggin-open-dialog"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Dialog.Title className="noggin-sr-only">Open noggin</Dialog.Title>
          <Dialog.Description className="noggin-sr-only">
            Open a noggin from this workspace, your recent list, disk, or a URL.
          </Dialog.Description>

          <div className="noggin-browser-header">
            <span className="noggin-browser-header-title">Open noggin</span>
            <Dialog.Close asChild>
              <button type="button" className="noggin-stack-pane-tool" aria-label="Close" title="Close">
                <Icon name="close" />
              </button>
            </Dialog.Close>
          </div>

          <NogginOpenContent
            workspacePath={ws}
            workspaceEntries={wsEntriesUnopened}
            recentEntries={recentEntries}
            hasAlreadyOpen={openUris.length > 0}
            active={open}
            initialUrlOpen={initialUrlOpen}
            onOpenLocation={onOpenLocation}
            onOpened={() => onOpenChange(false)}
            onBrowseOsFile={onBrowseOsFile}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
