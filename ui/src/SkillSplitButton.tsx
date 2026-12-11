// Standalone split-button control for running a noggin skill from toolbars or
// cards. Shares the exact same 3-mode model (`workflow`, `chat`, `copy`),
// remembered per-skill default, leading mode icon, and secondary menu
// (`About skill…`) as split skill rows inside menus.

import { useEffect, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';

import { cn } from './cn';
import { Icon } from './Icon';
import {
  isSkillModeAvailable,
  resolveEffectiveSkillMode,
  SKILL_MODE_META,
  SKILL_MODE_ORDER,
} from './internal/skillMenu';
import { useSkillExecution } from './NogginSkillsProvider';
import type { NogginSkillItemTarget, NogginSkillOption, NogginSkillRunMode } from './types';

export interface SkillSplitButtonProps {
  skill: NogginSkillOption;
  /** Optional item target when this button acts on a specific item. */
  target?: NogginSkillItemTarget;
  /** Invoked when the skill executes in the active or chosen mode. */
  onRun: (skill: NogginSkillOption, mode: NogginSkillRunMode, target?: NogginSkillItemTarget) => void;
  /** Optional override for `About skill…`; defaults to `NogginSkillsProvider`'s handler. */
  onAbout?: (skill: NogginSkillOption) => void;
  className?: string;
}

/**
 * @public
 * Unified split button for invoking a noggin skill in a toolbar or card:
 * main body executes in the skill's remembered mode (`workflow`, `chat`, or
 * `copy`), while the split chevron switches modes (saving the choice) or opens
 * {@link AboutSkillDialog}.
 */
export function SkillSplitButton({
  skill,
  target,
  onRun,
  onAbout,
  className,
}: SkillSplitButtonProps) {
  const {
    canRunWorkflows,
    canRunInNewSession,
    canRunInChat,
    savedMode,
    setSkillMode,
    onAboutSkill,
    copySkillPrompt,
  } = useSkillExecution(skill.name);
  const [copiedFlash, setCopiedFlash] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  const caps = { canRunWorkflows, canRunInNewSession, canRunInChat };
  const effectiveMode = resolveEffectiveSkillMode(savedMode, caps);
  const meta = SKILL_MODE_META[effectiveMode];

  const triggerMode = (mode: NogginSkillRunMode, persist: boolean) => {
    if (!isSkillModeAvailable(mode, caps)) return;
    if (persist) setSkillMode(skill.name, mode);
    if (mode === 'copy') {
      copySkillPrompt(skill, target, () => {
        setCopiedFlash(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          setCopiedFlash(false);
        }, 1200);
      });
    }
    onRun(skill, mode, target);
  };

  return (
    <div className={cn('noggin-skill-split-btn', className)} data-skill-mode={effectiveMode}>
      <button
        type="button"
        className="noggin-skill-split-btn-main"
        title={skill.description || `${meta.actionLabel}: ${skill.name}`}
        onClick={() => triggerMode(effectiveMode, false)}
      >
        <span className="noggin-skill-split-btn-label">{skill.name}</span>
        <span className="noggin-skill-mode-badge">
          <Icon name={copiedFlash ? 'check' : meta.icon} />
          <span>{copiedFlash ? 'Copied' : meta.label}</span>
        </span>
      </button>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className="noggin-skill-split-btn-caret"
            aria-label={`More options for ${skill.name}`}
            title={`More options for ${skill.name}`}
          >
            <Icon name="chevron-down" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="ctx-menu noggin-skill-mode-menu"
            align="end"
            sideOffset={4}
            collisionPadding={8}
            onKeyDown={(e) => { e.stopPropagation(); }}
          >
            {SKILL_MODE_ORDER.map((mode) => {
              const m = SKILL_MODE_META[mode];
              const available = isSkillModeAvailable(mode, caps);
              const selected = effectiveMode === mode;
              return (
                <DropdownMenu.Item
                  key={mode}
                  className={cn(
                    'ctx-item',
                    'noggin-skill-mode-item',
                    selected && 'is-selected',
                    !available && 'disabled',
                  )}
                  disabled={!available}
                  onSelect={(e) => {
                    if (!available) { e.preventDefault(); return; }
                    triggerMode(mode, true);
                  }}
                >
                  <span className={cn('ctx-icon', mode === 'workflow' && available && 'noggin-skill-mode-accent')}>
                    <Icon name={m.icon} />
                  </span>
                  <span className="ctx-label">{m.label}</span>
                  {!available ? (
                    <span className="noggin-skill-mode-unavail">Unavailable</span>
                  ) : selected ? (
                    <span className="noggin-skill-mode-check" aria-hidden="true">
                      <Icon name="check" />
                    </span>
                  ) : null}
                </DropdownMenu.Item>
              );
            })}
            <DropdownMenu.Separator className="ctx-sep" />
            <DropdownMenu.Item
              className="ctx-item noggin-skill-mode-item"
              onSelect={() => {
                if (onAbout) onAbout(skill);
                else onAboutSkill(skill);
              }}
            >
              <span className="ctx-icon"><Icon name="info" /></span>
              <span className="ctx-label">About skill…</span>
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
