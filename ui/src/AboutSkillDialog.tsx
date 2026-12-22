// Simplified read-only About dialog for inspecting a noggin skill's metadata
// and full instructions without invoking it.

import { useRef } from 'react';
import * as Dialog from '@radix-ui/react-dialog';

import { Icon } from './Icon';
import { appliesToLabels } from './internal/skillMenu';
import { renderMarkdown } from './markdown';
import type { NogginSkillLayer, NogginSkillOption, NogginSkillScope } from './types';

export interface AboutSkillDialogProps {
  open: boolean;
  skill: NogginSkillOption | null;
  onClose: () => void;
}

const LAYER_LABELS: Record<NogginSkillLayer, string> = {
  noggin: 'This noggin',
  user: 'All my noggins',
  builtin: 'Built-in',
};

const SCOPE_LABELS: Record<NogginSkillScope, string> = {
  noggin: 'Whole noggin',
  item: 'Item',
  both: 'Noggin or item',
};

export function AboutSkillDialog({ open, skill, onClose }: AboutSkillDialogProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  if (!open || !skill) return null;

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-about-skill-dialog"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            closeBtnRef.current?.focus();
          }}
          onKeyDown={(e) => { e.stopPropagation(); }}
        >
          <Dialog.Title className="noggin-dialog-title noggin-about-skill-title">
            <Icon name="sparkle" className="noggin-about-skill-title-icon" />
            <span className="noggin-about-skill-name">{skill.name}</span>
            <span className="noggin-about-skill-badges">
              <span className="noggin-about-skill-badge">{LAYER_LABELS[skill.layer]}</span>
              <span className="noggin-about-skill-badge">{SCOPE_LABELS[skill.scope]}</span>
              {appliesToLabels(skill.appliesTo).map((label) => (
                <span key={label} className="noggin-about-skill-badge">{label}</span>
              ))}
            </span>
          </Dialog.Title>

          {skill.description && (
            <p className="noggin-about-skill-description">{skill.description}</p>
          )}

          {skill.body && (
            <section className="noggin-about-skill-instructions" aria-label="Skill instructions">
              <div className="noggin-about-skill-instructions-head">Instructions</div>
              <div
                className="noggin-about-skill-instructions-body noggin-md"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(skill.body) }}
              />
            </section>
          )}

          <div className="noggin-dialog-buttons">
            <Dialog.Close asChild>
              <button ref={closeBtnRef} type="button" className="noggin-dialog-btn">
                Close
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
