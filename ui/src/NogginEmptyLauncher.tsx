// NogginEmptyLauncher — zero-state launcher rendered inside an empty
// NogginPaneStack when all panes have been closed (or on first launch
// without an open noggin).

import type { ReactElement } from 'react';
import { Icon } from './Icon';
import { cn } from './cn';
import {
  displayLocationLabel,
  folderDisplayName,
  normalizeWorkspacePath,
  relativePathInWorkspace,
} from './nogginStackStore';

/** @public One discoverable or recent noggin entry shown in Browse / EmptyLauncher. */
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
  readonly onOpenUri: (uri: string) => void;
  readonly onBrowse: () => void;
  readonly onNew: () => void;
  readonly onOpenUrl: () => void;
  readonly className?: string;
}

function isHttpUri(uri: string): boolean {
  return /^https?:\/\//i.test(uri);
}

function ProgressChip({ done, total }: { done?: number | null; total?: number | null }): ReactElement | null {
  if (typeof done !== 'number' || typeof total !== 'number') return null;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return (
    <span className="noggin-stack-pane-progress" title={`${done} of ${total} done`}>
      <span className="noggin-stack-pane-progress-track" aria-hidden="true">
        <span className="noggin-stack-pane-progress-fill" style={{ width: `${pct}%` }} />
      </span>
      <span>{done}/{total}</span>
    </span>
  );
}

/** @public Zero-state launcher card displayed when no noggin panes are open. */
export function NogginEmptyLauncher({
  workspacePath,
  workspaceNoggins = [],
  recents = [],
  onOpenUri,
  onBrowse,
  onNew,
  onOpenUrl,
  className,
}: NogginEmptyLauncherProps): ReactElement {
  const ws = normalizeWorkspacePath(workspacePath);
  const wsSet = new Set(workspaceNoggins.map((w) => w.uri.toLowerCase()));
  const filteredRecents = recents.filter((r) => !wsSet.has(r.uri.toLowerCase()));

  return (
    <div className={cn('noggin-empty-launcher', className)}>
      <div className="noggin-empty-launcher-card">
        <div className="noggin-empty-launcher-head">
          <span className="noggin-empty-launcher-title">Open a noggin</span>
        </div>
        <div className="noggin-empty-launcher-actions">
          <button type="button" className="noggin-browser-btn primary" onClick={onBrowse}>
            <Icon name="library" /> Browse…
          </button>
          <button type="button" className="noggin-browser-btn" onClick={onNew}>
            <Icon name="add" /> New…
          </button>
          <button type="button" className="noggin-browser-btn" onClick={onOpenUrl}>
            <Icon name="globe" /> URL…
          </button>
        </div>

        {ws && workspaceNoggins.length > 0 && (
          <div className="noggin-browser-section">
            <div className="noggin-browser-section-head">
              <span>In {folderDisplayName(ws)} · {ws}</span>
              <span>{workspaceNoggins.length}</span>
            </div>
            <div className="noggin-browser-rows">
              {workspaceNoggins.map((entry) => {
                const rel = relativePathInWorkspace(entry.uri, ws) ?? displayLocationLabel(entry.uri);
                const title = entry.title?.trim();
                return (
                  <button
                    key={entry.uri}
                    type="button"
                    className="noggin-browser-row"
                    title={displayLocationLabel(entry.uri)}
                    onClick={() => onOpenUri(entry.uri)}
                  >
                    <Icon name="file" className="noggin-browser-row-icon" />
                    <span className="noggin-browser-row-main">
                      <span className="noggin-browser-row-title">{title || rel}</span>
                      {title && <span className="noggin-browser-row-sub">{rel}</span>}
                    </span>
                    <ProgressChip done={entry.itemsDone} total={entry.itemsTotal} />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {filteredRecents.length > 0 && (
          <div className="noggin-browser-section">
            <div className="noggin-browser-section-head">
              <span>Recent</span>
              <span>{filteredRecents.length}</span>
            </div>
            <div className="noggin-browser-rows">
              {filteredRecents.slice(0, 8).map((entry) => {
                const isUrl = isHttpUri(entry.uri);
                const label = displayLocationLabel(entry.uri);
                const title = entry.title?.trim();
                return (
                  <button
                    key={entry.uri}
                    type="button"
                    className="noggin-browser-row"
                    title={label}
                    onClick={() => onOpenUri(entry.uri)}
                  >
                    <Icon name={isUrl ? 'globe' : 'file'} className="noggin-browser-row-icon" />
                    <span className="noggin-browser-row-main">
                      <span className="noggin-browser-row-title-row">
                        <span className="noggin-browser-row-title">{title || label}</span>
                        {isUrl && <Icon name="lock-small" className="noggin-browser-row-lock" title="Read-only" />}
                      </span>
                      {title && <span className="noggin-browser-row-sub">{label}</span>}
                    </span>
                    <ProgressChip done={entry.itemsDone} total={entry.itemsTotal} />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
