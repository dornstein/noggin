// NogginNewDialog — Radix Dialog modal for creating a new YAML noggin
// inside the attached workspace or via an OS save dialog.
//
// Shared by Copilot Canvas and Electron Desktop.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Icon } from './Icon';
import { WorkspaceFolderIcon } from './WorkspaceFolderIcon';
import { cn } from './cn';
import type { NogginBrowserEntry } from './NogginEmptyLauncher';
import {
  normalizeWorkspacePath,
  relativePathInWorkspace,
  slugifyNogginFilename,
} from './nogginStackStore';

/** @public Props for {@link NogginNewDialog}. */
export interface NogginNewDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Optional attached workspace folder path (enables Create in workspace). */
  readonly workspacePath?: string | null;
  /** Auto-discovered noggins inside `workspacePath` (used to warn on filename collision). */
  readonly workspaceNoggins?: readonly NogginBrowserEntry[];
  /** Open the created noggin URI after creation. */
  readonly onOpenLocation: (uri: string) => void | Promise<void>;
  /** Create a new noggin directly inside `workspacePath` (returns created canonical URI or null). */
  readonly onCreateInWorkspace?: (opts: { title: string; filename: string }) => Promise<string | null>;
  /** Trigger native OS save dialog (`provider.create('file://')`). Returns created canonical URI or null. */
  readonly onCreateChooseFolder?: (opts: { title: string; defaultFilename: string }) => Promise<string | null>;
}

/** @public New-noggin modal shared across hosts. */
export function NogginNewDialog({
  open,
  onOpenChange,
  workspacePath,
  workspaceNoggins = [],
  onOpenLocation,
  onCreateInWorkspace,
  onCreateChooseFolder,
}: NogginNewDialogProps): ReactElement {
  const ws = normalizeWorkspacePath(workspacePath);
  const hasWorkspaceCreate = Boolean(ws && onCreateInWorkspace);
  const [newTitle, setNewTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const newTitleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setNewTitle('');
    setBusy(false);
    setError(null);
    const t = window.setTimeout(() => { newTitleRef.current?.focus(); }, 0);
    return () => window.clearTimeout(t);
  }, [open]);

  const filename = slugifyNogginFilename(newTitle);

  const existingRootFilenames = useMemo(() => {
    const set = new Set<string>();
    if (!ws) return set;
    for (const entry of workspaceNoggins) {
      const rel = relativePathInWorkspace(entry.uri, ws);
      if (!rel) continue;
      const stripped = rel.replace(/^\.[\\/]/, '');
      if (!stripped.includes('/') && !stripped.includes('\\')) {
        set.add(stripped.toLowerCase());
      }
    }
    return set;
  }, [ws, workspaceNoggins]);

  const existsInWorkspace = hasWorkspaceCreate && existingRootFilenames.has(filename.toLowerCase());

  const runCreateInWorkspace = async () => {
    if (busy || !hasWorkspaceCreate || existsInWorkspace) return;
    const title = newTitle.trim();
    setBusy(true);
    setError(null);
    try {
      const created = await onCreateInWorkspace!({ title, filename });
      if (created) {
        await onOpenLocation(created);
        onOpenChange(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const runSaveElsewhere = async () => {
    if (busy || !onCreateChooseFolder) return;
    const title = newTitle.trim();
    setBusy(true);
    setError(null);
    try {
      const created = await onCreateChooseFolder({ title, defaultFilename: filename });
      if (created) {
        await onOpenLocation(created);
        onOpenChange(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (hasWorkspaceCreate) void runCreateInWorkspace();
    else void runSaveElsewhere();
  };

  const sep = ws && (/^[A-Za-z]:/.test(ws) || ws.startsWith('\\\\')) ? '\\' : '/';
  const workspaceFilePreview = ws ? `${ws.endsWith(sep) ? ws : `${ws}${sep}`}${filename}` : filename;
  const pathPreviewText = existsInWorkspace
    ? (newTitle.trim()
        ? `${filename} already exists in ${ws}`
        : `${filename} already exists — enter a name for a new file`)
    : workspaceFilePreview;

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-browser-dialog noggin-browser-dialog--compact"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Dialog.Title className="noggin-sr-only">New noggin</Dialog.Title>
          <Dialog.Description className="noggin-sr-only">
            Create a new YAML noggin file and open it.
          </Dialog.Description>

          <form className="noggin-browser-new-form" onSubmit={handleSubmit}>
            <div className="noggin-browser-header">
              <span className="noggin-browser-header-title">New noggin</span>
              <Dialog.Close asChild>
                <button type="button" className="noggin-stack-pane-tool" aria-label="Close" title="Close">
                  <Icon name="close" />
                </button>
              </Dialog.Close>
            </div>

            <div className="noggin-browser-new-body">
              {error && <div className="noggin-browser-error" role="alert">{error}</div>}
              <label className="noggin-browser-field">
                <span className="noggin-browser-field-label">Name</span>
                <input
                  ref={newTitleRef}
                  type="text"
                  className="noggin-browser-input"
                  value={newTitle}
                  placeholder="e.g. Release prep"
                  onChange={(e) => setNewTitle(e.currentTarget.value)}
                />
              </label>

              <div
                className={cn(
                  'noggin-browser-path-preview',
                  existsInWorkspace && 'noggin-browser-path-preview--warn',
                )}
                title={pathPreviewText}
              >
                <Icon name={existsInWorkspace ? 'warning' : 'file'} />
                <span>{pathPreviewText}</span>
              </div>
            </div>

            <div className={cn('noggin-browser-footer', hasWorkspaceCreate && onCreateChooseFolder && 'noggin-browser-footer--split')}>
              {hasWorkspaceCreate ? (
                <>
                  {onCreateChooseFolder ? (
                    <button
                      type="button"
                      className="noggin-browser-btn"
                      disabled={busy}
                      onClick={() => { void runSaveElsewhere(); }}
                    >
                      <Icon name="folder-opened" /> Save elsewhere…
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="noggin-browser-btn"
                      onClick={() => { onOpenChange(false); setError(null); }}
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    className="noggin-browser-btn primary"
                    disabled={busy || existsInWorkspace}
                  >
                    <WorkspaceFolderIcon size={13} />
                    <span>{busy ? 'Creating…' : 'Create in workspace'}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="noggin-browser-btn"
                    onClick={() => { onOpenChange(false); setError(null); }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="noggin-browser-btn primary"
                    disabled={busy || !onCreateChooseFolder}
                  >
                    <Icon name="folder-opened" />
                    <span>{busy ? 'Creating…' : 'Choose folder…'}</span>
                  </button>
                </>
              )}
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
