// The instructions agents follow when they keep noggins up to date, in
// two layers: this noggin's (the document's `instructions`) and the
// user's for every noggin (the `agent.instructions` setting). Each
// layer is a markdown editor whose Save replaces that layer.

import { useEffect, useId, useState } from 'react';
import type { Noggin } from '@noggin/engine';
import { NogginNoteEditor } from './NogginNoteEditor';
import { NogginSection } from './NogginSection';
import { Icon } from './Icon';
import { SETTINGS_SPOT, settingWork, useSavedSetting } from './settings';
import { cn } from './cn';
import {
  nogginInstructionsWork,
  useInstructionsEditor,
  type InstructionsLayer as Layer,
} from './internal/useInstructionsEditor';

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
  const [userText, saveUserText] = useSavedSetting('agent.instructions');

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
        work={nogginInstructionsWork(noggin.location ?? '')}
        saved={docText}
        save={(text, opts) => noggin.setInstructions({ text }, opts)}
        autoFocus
      />
      <InstructionsLayer
        label="All my noggins"
        placeholder="How agents should keep all your noggins up to date…"
        work={{ spot: SETTINGS_SPOT, name: settingWork('agent.instructions') }}
        saved={userText}
        save={saveUserText}
      />
    </div>
  );
}

interface InstructionsLayerProps extends Layer {
  label: string;
  placeholder: string;
  autoFocus?: boolean;
}

function InstructionsLayer({ label, placeholder, work, saved, save, autoFocus = false }: InstructionsLayerProps) {
  const labelId = useId();
  const { justSaved, editorKey, editorProps } = useInstructionsEditor({ work, saved, save });

  return (
    <NogginSection
      title={label}
      headingId={labelId}
      headerDivider
      className="noggin-details-main"
      tools={justSaved ? (
        <span className="noggin-instructions-status" role="status">
          <Icon name="check" /> Saved
        </span>
      ) : undefined}
    >
      <NogginNoteEditor
        key={editorKey}
        {...editorProps}
        placeholder={placeholder}
        autoFocus={autoFocus && editorKey === 0}
      />
    </NogginSection>
  );
}
