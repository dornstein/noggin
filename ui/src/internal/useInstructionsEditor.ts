// Editing one layer of the instructions for agents: a noggin's own, or the
// user's for every noggin. The Save button shows that it's saving, or that it
// failed, and what was typed stays in the editor until it's saved.

import { useEffect, useRef, useState } from 'react';
import type { NogginNoteEditorProps } from '../NogginNoteEditor';
import { clearFailed, nogginSpot, startWork, type WorkOptions } from '../work.js';

export interface InstructionsLayer {
  /** Where saving these shows. */
  readonly work: { readonly spot: string; readonly name: string };
  readonly saved: string;
  readonly save: (text: string, opts: WorkOptions) => Promise<unknown>;
}

/** The instructions of the noggin at `location`. */
export const nogginInstructionsWork = (location: string) => (
  { spot: nogginSpot(location, 'instructions'), name: 'save' }
);

export function useInstructionsEditor({ work, saved, save }: InstructionsLayer): {
  /** True for a moment after saving. */
  readonly justSaved: boolean;
  /** The editor reads its text only when it's created, so give it this as its `key`. */
  readonly editorKey: number;
  readonly editorProps: Pick<
    NogginNoteEditorProps,
    'initialValue' | 'onChange' | 'onSubmit' | 'submitWork' | 'submitLabel' | 'submitIcon' | 'allowEmpty'
  >;
} {
  // Start over with the new text when it changes somewhere else, but not
  // because our own save lands or is taken back.
  const known = useRef<ReadonlySet<string>>(new Set([saved]));
  const [editorKey, setEditorKey] = useState(0);
  useEffect(() => {
    if (known.current.has(saved)) return;
    known.current = new Set([saved]);
    setEditorKey((key) => key + 1);
  }, [saved]);

  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => {
    if (!justSaved) return;
    const t = setTimeout(() => setJustSaved(false), 2000);
    return () => clearTimeout(t);
  }, [justSaved]);

  return {
    justSaved,
    editorKey,
    editorProps: {
      initialValue: saved,
      onChange: () => clearFailed(work.spot, work.name),
      onSubmit: (text) => {
        setJustSaved(false);
        void startWork({ ...work, doing: 'Saving instructions' }, (signal) => {
          known.current = new Set([...known.current, text]);
          return save(text, { signal });
        }).then(() => {
          known.current = new Set([text]);
          setJustSaved(true);
        });
      },
      submitWork: work,
      submitLabel: 'Save',
      submitIcon: 'save',
      allowEmpty: true,
    },
  };
}