// NogginStackBar — slim top action bar shared by Copilot Canvas and
// Electron Desktop:
//   Left:  single `Browse` button (opens NogginBrowser for Open, Sources, New)
//   Right: quiet active-folder indicator (when a workspace is attached),
//          optional host slot (e.g. Desktop details toggle), global settings gear.

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Icon } from './Icon';
import { WorkspaceFolderIcon } from './WorkspaceFolderIcon';
import { cn } from './cn';
import { NogginSettings } from './NogginSettings';
import { normalizeWorkspacePath } from './nogginStackStore';

/** @public Props for {@link NogginStackBar}. */
export interface NogginStackBarProps {
  /** Open the unified NogginBrowser modal. */
  readonly onBrowse: () => void;
  /** Optional attached workspace folder path. Shown right-aligned when set. */
  readonly workspacePath?: string | null;
  /** Increment to replay the workspace-change transition (e.g. on cross-session reveal). */
  readonly workspaceTransitionKey?: number;
  /** Called when the user clicks the right-aligned workspace folder pill (typically opens Browse -> This folder). */
  readonly onBrowseWorkspace?: () => void;
  /** Optional host-specific right-side controls rendered before the global settings gear. */
  readonly rightTools?: ReactNode;
  /** Whether Global Settings is enabled (default true). */
  readonly settingsEnabled?: boolean;
  /** Optional custom global settings trigger/element; defaults to `<NogginSettings />`. */
  readonly settingsControl?: ReactNode;
  readonly className?: string;
}

/** @public Top action bar for a multi-noggin stack host. */
export function NogginStackBar({
  onBrowse,
  workspacePath,
  workspaceTransitionKey = 0,
  onBrowseWorkspace,
  rightTools,
  settingsEnabled = true,
  settingsControl,
  className,
}: NogginStackBarProps): ReactElement {
  const ws = normalizeWorkspacePath(workspacePath);
  const [tickSeq, setTickSeq] = useState(0);
  const prevWsRef = useRef<string | null>(ws);
  const prevKeyRef = useRef<number>(workspaceTransitionKey);

  useEffect(() => {
    const wsChanged = prevWsRef.current !== ws;
    const keyChanged = prevKeyRef.current !== workspaceTransitionKey;
    const hadPrevWs = Boolean(prevWsRef.current);
    prevWsRef.current = ws;
    prevKeyRef.current = workspaceTransitionKey;
    if (!ws) return;
    if ((wsChanged && hadPrevWs) || keyChanged) {
      setTickSeq((s) => s + 1);
    }
  }, [ws, workspaceTransitionKey]);

  return (
    <div className={cn('noggin-stack-bar', className)} role="toolbar" aria-label="Noggin stack actions">
      <div className="noggin-stack-bar-left">
        <button
          type="button"
          className="noggin-stack-browse-btn"
          title="Browse, open, or create a noggin"
          onClick={onBrowse}
        >
          <Icon name="library" />
          <span>Browse</span>
        </button>
      </div>

      <div className="noggin-stack-bar-right">
        {ws && (
          <button
            key={tickSeq > 0 ? `ws-${tickSeq}` : 'ws-init'}
            type="button"
            className={cn(
              'noggin-stack-workspace-pill',
              tickSeq > 0 && 'noggin-stack-workspace-pill--tick',
            )}
            title={`Active folder: ${ws} — click to browse`}
            onClick={onBrowseWorkspace ?? onBrowse}
          >
            <span className="noggin-stack-workspace-icon" data-workspace-pill-icon="true">
              <WorkspaceFolderIcon size={13} />
            </span>
            <span className="noggin-stack-workspace-text">{ws}</span>
          </button>
        )}
        {rightTools}
        {settingsControl ?? (
          <NogginSettings
            trigger={(
              <button
                type="button"
                className="noggin-stack-pane-tool"
                aria-label="Global settings"
                title="Global settings"
                disabled={!settingsEnabled}
              >
                <Icon name="settings-gear" />
              </button>
            )}
          />
        )}
      </div>
    </div>
  );
}
