// Standalone split-button control for running a noggin skill from toolbars or
// cards. Shares the exact same execution modes (`nested`, `chat`), default
// (the `skills.runIn` setting), mode badge, and secondary menu
// (`About skill…`) as split skill rows inside menus.

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';

import { cn } from './cn';
import { Icon } from './Icon';
import {
  isSkillModeAvailable,
  resolveEffectiveSkillMode,
  SKILL_MODE_META,
  SKILL_MODE_ORDER,
} from './internal/skillMenu';
import { SkillName } from './internal/SkillName';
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
 * main body executes in the mode set by `skills.runIn` (`nested` or `chat`),
 * while the split chevron runs it once in either mode or opens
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
    canRunInNestedSession,
    canRunInCurrentSession,
    runIn,
    onAboutSkill,
  } = useSkillExecution();

  const caps = { canRunInNestedSession, canRunInCurrentSession };
  const effectiveMode = resolveEffectiveSkillMode(runIn, caps);
  const meta = SKILL_MODE_META[effectiveMode];

  const triggerMode = (mode: NogginSkillRunMode) => {
    if (!isSkillModeAvailable(mode, caps)) return;
    onRun(skill, mode, target);
  };

  return (
    <div className={cn('noggin-skill-split-btn', className)} data-skill-mode={effectiveMode}>
      <button
        type="button"
        className="noggin-skill-split-btn-main"
        title={skill.description || `${meta.actionLabel}: ${skill.name}`}
        onClick={() => triggerMode(effectiveMode)}
      >
        <SkillName name={skill.name} />
        <span className="noggin-skill-mode-badge">
          <Icon name={meta.icon} />
          <span>{meta.badgeLabel}</span>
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
                    triggerMode(mode);
                  }}
                >
                  <span className="ctx-icon">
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
