// The instructions agents follow when they keep noggins up to date, in
// two layers: this noggin's (the document's `instructions`) and the
// user's for every noggin (the `agent.instructions` setting). Each
// layer is a markdown editor whose Save replaces that layer.

import { useEffect, useId, useRef, useState } from 'react';
import type { Noggin } from '@noggin/engine';
import { NogginNoteEditor } from './NogginNoteEditor';
import { Icon } from './Icon';
import { useSetting } from './settings';
import { cn } from './cn';

/** @public Props for {@link NogginInstructions}. */
export interface NogginInstructionsProps {
  /** The noggin whose own instructions the "This noggin" layer edits. */
  noggin: Noggin;
  /** Shows a close button that calls this. */
  onClose?: () => void;
  /** Extra class on the root element. */
  className?: string;
}

/**
 * @public
 * Edits the instructions agents follow when they maintain noggins:
 * "This noggin" (stored in the noggin) and "All my noggins" (the
 * `agent.instructions` setting). Saving an empty layer clears it.
 */
export function NogginInstructions({ noggin, onClose, className }: NogginInstructionsProps) {
  const [docText, setDocText] = useState(() => noggin.instructions);
  useEffect(() => {
    setDocText(noggin.instructions);
    const sub = noggin.onDidChange((changes) => {
      if (changes.some((c) => c.kind === 'instructions')) setDocText(noggin.instructions);
    });
    return () => sub.dispose();
  }, [noggin]);
  const [userText, setUserText] = useSetting('agent.instructions');

  return (
    <div className={cn('noggin-details noggin-instructions', className)}>
      <div className="noggin-details-title-row">
        <span className="noggin-details-state-icon" aria-hidden="true">
          <Icon name="book" />
        </span>
        <div className="noggin-details-title-col">
          <h2 className="noggin-details-title">Instructions</h2>
        </div>
        {onClose && (
          <div className="noggin-details-row-actions">
            <button
              type="button"
              className="noggin-details-iconbtn noggin-details-action-btn"
              onClick={onClose}
              title="Close instructions"
              aria-label="Close instructions"
            >
              <Icon name="close" />
            </button>
          </div>
        )}
      </div>
      <InstructionsLayer
        label="This noggin"
        placeholder="How agents should keep this noggin up to date…"
        saved={docText}
        save={async (text) => { await noggin.setInstructions({ text }); }}
        autoFocus
      />
      <InstructionsLayer
        label="All my noggins"
        placeholder="How agents should keep all your noggins up to date…"
        saved={userText}
        save={(text) => setUserText(text)}
      />
    </div>
  );
}

interface InstructionsLayerProps {
  label: string;
  placeholder: string;
  saved: string;
  save: (text: string) => void | Promise<void>;
  autoFocus?: boolean;
}

type SaveStatus = { kind: 'saved' } | { kind: 'error'; message: string } | null;

function InstructionsLayer({ label, placeholder, saved, save, autoFocus = false }: InstructionsLayerProps) {
  const labelId = useId();
  const saveRef = useRef(save);
  saveRef.current = save;
  // The editor reads its text only on mount. Remount it (new key) when
  // the layer changes somewhere else, but not when our own save lands.
  const lastSaved = useRef(saved);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (saved !== lastSaved.current) {
      lastSaved.current = saved;
      setRev((r) => r + 1);
    }
  }, [saved]);

  const [status, setStatus] = useState<SaveStatus>(null);
  useEffect(() => {
    if (status?.kind !== 'saved') return;
    const t = setTimeout(() => setStatus(null), 2000);
    return () => clearTimeout(t);
  }, [status]);

  const onSubmit = async (text: string) => {
    lastSaved.current = text;
    setStatus(null);
    try {
      await saveRef.current(text);
      setStatus({ kind: 'saved' });
    } catch (err) {
      setStatus({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <section className="noggin-details-main noggin-details-card" aria-labelledby={labelId}>
      <div className="noggin-notes-header">
        <h3 id={labelId} className="noggin-details-card-label">{label}</h3>
        {status?.kind === 'saved' && (
          <span className="noggin-instructions-status" role="status">
            <Icon name="check" /> Saved
          </span>
        )}
      </div>
      {status?.kind === 'error' && (
        <div className="noggin-instructions-error" role="alert">{status.message}</div>
      )}
      <NogginNoteEditor
        key={rev}
        initialValue={saved}
        placeholder={placeholder}
        onSubmit={(text) => { void onSubmit(text); }}
        submitLabel="Save"
        submitIcon="save"
        allowEmpty
        autoFocus={autoFocus && rev === 0}
      />
    </section>
  );
}
