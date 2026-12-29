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
import { WorkButton } from './WorkIndicator';
import { WorkspaceFolderIcon } from './WorkspaceFolderIcon';
import { cn } from './cn';
import { NEW_NOGGIN_SPOT } from './internal/nogginWork';
import { clearFailed, startWork, useIsWaiting, type WorkOptions } from './work.js';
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
  readonly onOpenLocation: (uri: string, opts: WorkOptions) => void | Promise<void>;
  /** Create a new noggin directly inside `workspacePath` (returns created canonical URI or null). */
  readonly onCreateInWorkspace?: (file: { title: string; filename: string }, opts: WorkOptions) => Promise<string | null>;
  /** Trigger native OS save dialog (`provider.create('file://')`). Returns created canonical URI or null. */
  readonly onCreateChooseFolder?: (file: { title: string; defaultFilename: string }, opts: WorkOptions) => Promise<string | null>;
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
  const waiting = useIsWaiting(NEW_NOGGIN_SPOT);

  const newTitleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setNewTitle('');
    clearFailed(NEW_NOGGIN_SPOT);
    const t = window.setTimeout(() => { newTitleRef.current?.focus(); }, 0);
    return () => {
      window.clearTimeout(t);
      clearFailed(NEW_NOGGIN_SPOT);
    };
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

  const create = (name: string, make: (opts: WorkOptions) => Promise<string | null>) => {
    if (waiting) return;
    let created: string | null = null;
    void startWork({ spot: NEW_NOGGIN_SPOT, name, doing: 'Creating the noggin' }, async (signal) => {
      // Trying again after only opening it failed mustn't create it twice.
      created ??= await make({ signal });
      if (created) await onOpenLocation(created, { signal });
      return created;
    }).then((made) => { if (made) onOpenChange(false); });
  };

  const createInWorkspace = () => {
    if (!hasWorkspaceCreate || existsInWorkspace) return;
    create('workspace', (opts) => onCreateInWorkspace!({ title: newTitle.trim(), filename }, opts));
  };

  const saveElsewhere = () => {
    if (!onCreateChooseFolder) return;
    create('elsewhere', (opts) => onCreateChooseFolder({ title: newTitle.trim(), defaultFilename: filename }, opts));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (hasWorkspaceCreate) createInWorkspace();
    else saveElsewhere();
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
              <label className="noggin-browser-field">
                <span className="noggin-browser-field-label">Name</span>
                <input
                  ref={newTitleRef}
                  type="text"
                  className="noggin-browser-input"
                  value={newTitle}
                  placeholder="e.g. Release prep"
                  onChange={(e) => {
                    setNewTitle(e.currentTarget.value);
                    clearFailed(NEW_NOGGIN_SPOT);
                  }}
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
                    <WorkButton
                      spot={NEW_NOGGIN_SPOT}
                      name="elsewhere"
                      icon={<Icon name="folder-opened" />}
                      className="noggin-browser-btn"
                      onClick={saveElsewhere}
                    >
                      Save elsewhere…
                    </WorkButton>
                  ) : (
                    <button
                      type="button"
                      className="noggin-browser-btn"
                      onClick={() => onOpenChange(false)}
                    >
                      Cancel
                    </button>
                  )}
                  <WorkButton
                    spot={NEW_NOGGIN_SPOT}
                    name="workspace"
                    icon={<WorkspaceFolderIcon size={13} />}
                    className="noggin-browser-btn primary"
                    disabled={existsInWorkspace}
                    onClick={createInWorkspace}
                  >
                    Create in workspace
                  </WorkButton>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="noggin-browser-btn"
                    onClick={() => onOpenChange(false)}
                  >
                    Cancel
                  </button>
                  <WorkButton
                    spot={NEW_NOGGIN_SPOT}
                    name="elsewhere"
                    icon={<Icon name="folder-opened" />}
                    className="noggin-browser-btn primary"
                    disabled={!onCreateChooseFolder}
                    onClick={saveElsewhere}
                  >
                    Choose folder…
                  </WorkButton>
                </>
              )}
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
