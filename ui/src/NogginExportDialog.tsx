import { useEffect, useRef, useState } from 'react';
import type { Noggin } from '@noggin/engine';
import * as Dialog from '@radix-ui/react-dialog';
import { WorkButton } from './WorkIndicator';
import { writeClipboardText } from './internal/clipboard';
import { formatNogginMarkdown } from './internal/formatNogginMarkdown';
import { displayLocationLabel } from './nogginStackStore';
import { clearFailed, nogginSpot, startWork, useIsWaiting, type WorkOptions } from './work.js';

/** @public Menu label for opening the Markdown export dialog. */
export const EXPORT_MARKDOWN_LABEL = 'Export to Markdown…';

/** @public Props for {@link NogginExportDialog}. Mount the dialog when opened. */
export interface NogginExportDialogProps {
  readonly noggin: Noggin;
  readonly onClose: () => void;
  /** Ask where to save the Markdown; return false if the picker was dismissed. */
  readonly onSave: (text: string, opts: WorkOptions) => Promise<boolean>;
}

/** @public Export the whole noggin, independent of the current view. */
export function NogginExportDialog({ noggin, onClose, onSave }: NogginExportDialogProps) {
  const [includeNotes, setIncludeNotes] = useState(false);
  const [copied, setCopied] = useState(false);
  const previousFocus = useRef<HTMLElement | null>(null);
  const spot = nogginSpot(noggin.location, 'export-markdown');
  const waiting = useIsWaiting(spot);
  const title = noggin.title || (noggin.location && displayLocationLabel(noggin.location)) || 'Noggin';
  useEffect(() => () => clearFailed(spot), [spot]);

  const exportTo = (name: 'copy' | 'save') => {
    if (waiting) return;
    clearFailed(spot);
    setCopied(false);
    const doing = name === 'copy' ? 'Copying to clipboard' : 'Saving Markdown';
    void startWork({ spot, name, doing }, async (signal) => {
      const text = formatNogginMarkdown(noggin, title, includeNotes);
      if (name === 'save') return onSave(text, { signal });
      await writeClipboardText(text, signal);
      return true;
    }).then((finished) => {
      if (!finished) return;
      if (name === 'save') onClose();
      else setCopied(true);
    });
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !waiting) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-browser-dialog noggin-browser-dialog--compact"
          onKeyDown={(event) => event.stopPropagation()}
          onOpenAutoFocus={() => {
            const focused = document.activeElement;
            if (focused instanceof HTMLElement) previousFocus.current = focused;
          }}
          onCloseAutoFocus={(event) => {
            if (previousFocus.current?.isConnected) {
              event.preventDefault();
              previousFocus.current.focus();
            }
          }}
        >
          <div className="noggin-browser-header">
            <Dialog.Title className="noggin-browser-header-title">Export to Markdown</Dialog.Title>
          </div>
          <div className="noggin-export-body">
            <label className="noggin-export-notes">
              <input
                type="checkbox"
                checked={includeNotes}
                disabled={waiting}
                onChange={(event) => {
                  setIncludeNotes(event.currentTarget.checked);
                  setCopied(false);
                  clearFailed(spot);
                }}
              />
              Include notes
            </label>
          </div>
          <div className="noggin-browser-footer noggin-export-footer">
            <span role="status" className="noggin-export-status">{copied && 'Copied to clipboard'}</span>
            <Dialog.Close asChild>
              <button type="button" className="noggin-browser-btn" disabled={waiting}>Cancel</button>
            </Dialog.Close>
            <WorkButton spot={spot} name="save" className="noggin-browser-btn" disabled={waiting} onClick={() => exportTo('save')}>
              Save as…
            </WorkButton>
            <WorkButton spot={spot} name="copy" className="noggin-browser-btn primary" disabled={waiting} onClick={() => exportTo('copy')}>
              Copy to Clipboard
            </WorkButton>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
