// NogginEmptyLauncher — zero-state launcher rendered inside an empty
// NogginPaneStack when all panes have been closed (or on first launch
// without an open noggin). Shares the exact O1 layout of NogginOpenDialog.

import { useMemo, type ReactElement } from 'react';
import { cn } from './cn';
import { NogginOpenContent } from './internal/NogginOpenContent';
import type { WorkOptions } from './work.js';
import { normalizeStackUri, normalizeWorkspacePath } from './nogginStackStore';

/** @public One discoverable or recent noggin entry shown in Open / EmptyLauncher. */
export interface NogginBrowserEntry {
  readonly uri: string;
  readonly title?: string | null;
  readonly itemsDone?: number | null;
  readonly itemsTotal?: number | null;
}

/** @public Props for {@link NogginEmptyLauncher}. */
export interface NogginEmptyLauncherProps {
  readonly workspacePath?: string | null;
  readonly workspaceNoggins?: readonly NogginBrowserEntry[];
  readonly recents?: readonly NogginBrowserEntry[];
  /** Open a chosen URI or URL. */
  readonly onOpenLocation: (locationOrUri: string, opts: WorkOptions) => void | Promise<void>;
  /** Trigger native OS file picker (`provider.open('file://')`). Returns chosen canonical URI or null. */
  readonly onBrowseOsFile?: (opts: WorkOptions) => Promise<string | null>;
  readonly className?: string;
}

/** @public Zero-state launcher card displayed when no noggin panes are open. */
export function NogginEmptyLauncher({
  workspacePath,
  workspaceNoggins = [],
  recents = [],
  onOpenLocation,
  onBrowseOsFile,
  className,
}: NogginEmptyLauncherProps): ReactElement {
  const ws = normalizeWorkspacePath(workspacePath);
  const filteredRecents = useMemo(() => {
    const wsSet = new Set(workspaceNoggins.map((w) => normalizeStackUri(w.uri)));
    return recents
      .filter((r, i, arr) => {
        const norm = normalizeStackUri(r.uri);
        if (wsSet.has(norm)) return false;
        return arr.findIndex((x) => normalizeStackUri(x.uri) === norm) === i;
      })
      .slice(0, 8);
  }, [workspaceNoggins, recents]);

  return (
    <div className={cn('noggin-empty-launcher', className)}>
      <div className="noggin-empty-launcher-card">
        <div className="noggin-browser-header">
          <span className="noggin-browser-header-title">Open noggin</span>
        </div>
        <NogginOpenContent
          workspacePath={ws}
          workspaceEntries={workspaceNoggins}
          recentEntries={filteredRecents}
          onOpenLocation={onOpenLocation}
          onBrowseOsFile={onBrowseOsFile}
        />
      </div>
    </div>
  );
}
