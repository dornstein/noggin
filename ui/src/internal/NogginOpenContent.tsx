// Shared O1 open-noggin surface used by both NogginOpenDialog (modal) and
// NogginEmptyLauncher (zero-state card): flat Workspace + Recent lists,
// inline expandable URL drawer (with GitHub blob -> raw rewrite), and
// footer with From disk… / From URL… actions.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { Icon } from '../Icon';
import { WorkspaceFolderIcon } from '../WorkspaceFolderIcon';
import { cn } from '../cn';
import type { NogginBrowserEntry } from '../NogginEmptyLauncher';
import {
  displayLocationLabel,
  relativePathInWorkspace,
  rewriteGithubBlobUrl,
} from '../nogginStackStore';

export interface NogginOpenContentProps {
  /** Normalized attached workspace folder path, or null. */
  readonly workspacePath: string | null;
  /** Unopened workspace noggin entries to list under Workspace. */
  readonly workspaceEntries: readonly NogginBrowserEntry[];
  /** Unopened recent noggin entries (already deduplicated against workspace) to list under Recent. */
  readonly recentEntries: readonly NogginBrowserEntry[];
  /** Whether any noggins are already open in the stack (adjusts empty-list copy). */
  readonly hasAlreadyOpen?: boolean;
  /** Reset trigger (e.g. dialog open state); resets error/input when becoming true. */
  readonly active?: boolean;
  /** Open with the inline URL input expanded and focused. */
  readonly initialUrlOpen?: boolean;
  /** Open a URI or URL; resolves when opened. */
  readonly onOpenLocation: (locationOrUri: string) => void | Promise<void>;
  /** Called right after an open succeeds (e.g. to close the modal). */
  readonly onOpened?: () => void;
  /** Trigger native OS file picker (`provider.open('file://')`). Returns chosen canonical URI or null. */
  readonly onBrowseOsFile?: () => Promise<string | null>;
}

function isHttpUri(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function ProgressMini({ done, total }: { done?: number | null; total?: number | null }): ReactElement | null {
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

export function NogginOpenContent({
  workspacePath,
  workspaceEntries,
  recentEntries,
  hasAlreadyOpen = false,
  active = true,
  initialUrlOpen = false,
  onOpenLocation,
  onOpened,
  onBrowseOsFile,
}: NogginOpenContentProps): ReactElement {
  const [urlExpanded, setUrlExpanded] = useState(initialUrlOpen);
  const [urlInput, setUrlInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const urlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!active) return;
    setUrlExpanded(initialUrlOpen);
    setUrlInput('');
    setBusy(false);
    setError(null);
  }, [active, initialUrlOpen]);

  useEffect(() => {
    if (!active || !urlExpanded) return;
    const t = window.setTimeout(() => { urlInputRef.current?.focus(); }, 0);
    return () => window.clearTimeout(t);
  }, [active, urlExpanded]);

  const runOpen = async (rawTarget: string) => {
    const trimmed = rawTarget.trim();
    if (!trimmed || busy) return;
    const target = isHttpUri(trimmed) ? rewriteGithubBlobUrl(trimmed).resolved : trimmed;
    setBusy(true);
    setError(null);
    try {
      await onOpenLocation(target);
      onOpened?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBrowseOs = async () => {
    if (!onBrowseOsFile || busy) return;
    setBusy(true);
    setError(null);
    try {
      const picked = await onBrowseOsFile();
      if (picked) {
        await onOpenLocation(picked);
        onOpened?.();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const urlProbe = useMemo(() => {
    const t = urlInput.trim();
    if (!t) return null;
    const normalized = /^https?:\/\//i.test(t) ? t : `https://${t}`;
    return rewriteGithubBlobUrl(normalized);
  }, [urlInput]);

  const renderEntryRow = (entry: NogginBrowserEntry) => {
    const isUrl = isHttpUri(entry.uri);
    const rel = relativePathInWorkspace(entry.uri, workspacePath);
    const full = displayLocationLabel(entry.uri);
    const title = entry.title?.trim();
    const sub = title ? (rel ?? full) : null;
    return (
      <div
        key={entry.uri}
        className="noggin-browser-row"
        role="button"
        tabIndex={0}
        title={full}
        onClick={() => { void runOpen(entry.uri); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            void runOpen(entry.uri);
          }
        }}
      >
        <Icon name={isUrl ? 'globe' : 'file'} className="noggin-browser-row-icon" />
        <span className="noggin-browser-row-main">
          <span className="noggin-browser-row-title-row">
            <span className="noggin-browser-row-title">{title || rel || full}</span>
            {isUrl && <Icon name="lock-small" className="noggin-browser-row-lock" title="Read-only" />}
          </span>
          {sub && <span className="noggin-browser-row-sub">{sub}</span>}
        </span>
        <span className="noggin-browser-row-right">
          <ProgressMini done={entry.itemsDone} total={entry.itemsTotal} />
        </span>
      </div>
    );
  };

  const hasListItems = (workspacePath && workspaceEntries.length > 0) || recentEntries.length > 0;

  return (
    <>
      {error && <div className="noggin-browser-error noggin-browser-error--bar" role="alert">{error}</div>}

      <div className="noggin-browser-pane-content">
        {workspacePath && workspaceEntries.length > 0 && (
          <div className="noggin-browser-section">
            <div className="noggin-browser-section-head">
              <span className="noggin-browser-section-head-label">
                <WorkspaceFolderIcon size={13} />
                <span>Workspace</span>
                <span className="noggin-browser-section-head-path" title={workspacePath}>· {workspacePath}</span>
              </span>
            </div>
            <div className="noggin-browser-rows">
              {workspaceEntries.map((entry) => renderEntryRow(entry))}
            </div>
          </div>
        )}

        {recentEntries.length > 0 && (
          <div className="noggin-browser-section">
            <div className="noggin-browser-section-head">
              <span>Recent</span>
            </div>
            <div className="noggin-browser-rows">
              {recentEntries.map((entry) => renderEntryRow(entry))}
            </div>
          </div>
        )}

        {!hasListItems && (
          <div className="noggin-browser-empty">
            {hasAlreadyOpen
              ? 'All workspace and recent noggins are already open.'
              : 'No recent noggins yet.'}
          </div>
        )}
      </div>

      {urlExpanded && (
        <div className="noggin-browser-url-drawer">
          <form
            className="noggin-browser-url-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (urlProbe) void runOpen(urlProbe.resolved);
            }}
          >
            <div className="noggin-browser-url-row">
              <input
                ref={urlInputRef}
                type="url"
                aria-label="YAML URL"
                className="noggin-browser-input noggin-browser-input--mono"
                placeholder="https://… (read-only)"
                value={urlInput}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setUrlInput(e.currentTarget.value)}
              />
              <button
                type="submit"
                className="noggin-browser-btn primary"
                disabled={!urlInput.trim() || busy}
              >
                {busy ? 'Opening…' : 'Open'}
              </button>
            </div>
          </form>
          {urlProbe?.rewritten && (
            <div className="noggin-browser-probe-card">
              <div className="noggin-browser-probe-head">
                <span className="noggin-browser-probe-title">
                  <Icon name="check" /> GitHub blob → raw URL
                </span>
              </div>
              <div className="noggin-browser-probe-url" title={urlProbe.resolved}>
                {urlProbe.resolved}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="noggin-browser-footer noggin-browser-footer--split">
        <div className="noggin-browser-footer-actions">
          {onBrowseOsFile && (
            <button
              type="button"
              className="noggin-browser-btn"
              disabled={busy}
              onClick={() => { void handleBrowseOs(); }}
            >
              <Icon name="folder-opened" /> From disk…
            </button>
          )}
          <button
            type="button"
            className={cn('noggin-browser-btn', urlExpanded && 'active-toggle')}
            aria-expanded={urlExpanded}
            disabled={busy}
            onClick={() => setUrlExpanded((v) => !v)}
          >
            <Icon name="globe" /> From URL…
          </button>
        </div>
        <span className="noggin-browser-readonly-pill">
          <Icon name="lock-small" /> URLs are read-only
        </span>
      </div>
    </>
  );
}
