// Anchored Radix Popover for customizing a collaborator's palette color
// (6 contrast-safe agent colors + neutral) and semantic icon (40 library-agnostic
// IDs). Opened by clicking the large avatar in CollaboratorHoverCard.

import { useState, type CSSProperties } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { LEGACY_PERSON_ID, isPersonId, type CollaboratorIcon, type Noggin } from '@noggin/engine';
import {
  COLLABORATOR_COLOR_OPTIONS,
  COLLABORATOR_ICON_OPTIONS,
  collaboratorColor,
  type PresenceLevel,
} from '../activity';
import { cn } from '../cn';
import { Icon } from '../Icon';
import { clearFailed, collaboratorSpot, startWork } from '../work.js';
import { CollaboratorAvatar } from './CollaboratorAvatar';

export interface CollaboratorAppearancePopoverProps {
  noggin: Noggin;
  by: string;
  name: string;
  color: number | null;
  customIcon?: CollaboratorIcon;
  resolvedIcon: string;
  presence: PresenceLevel;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const ICON_BY_ID = new Map(COLLABORATOR_ICON_OPTIONS.map((opt) => [opt.id, opt]));

function defaultLabelFor(by: string): string {
  if (isPersonId(by)) return 'Person default';
  if (by === 'agent:copilot' || by.startsWith('agent:copilot/')) return 'Copilot default';
  return 'Agent default';
}

export function CollaboratorAppearancePopover({
  noggin,
  by,
  name,
  color,
  customIcon,
  resolvedIcon,
  presence,
  open,
  onOpenChange,
}: CollaboratorAppearancePopoverProps) {
  const [hoveredIcon, setHoveredIcon] = useState<CollaboratorIcon | null>(null);

  const activeColorOption = COLLABORATOR_COLOR_OPTIONS.find((c) => c.slot === color)
    ?? COLLABORATOR_COLOR_OPTIONS[COLLABORATOR_COLOR_OPTIONS.length - 1]!;
  const accentColor = collaboratorColor(by, color);
  const inspectedIcon = hoveredIcon
    ? ICON_BY_ID.get(hoveredIcon)
    : customIcon
      ? ICON_BY_ID.get(customIcon)
      : undefined;
  const canReset = Boolean(customIcon) || (by === LEGACY_PERSON_ID ? color !== null : true);

  const change = (
    name: 'color' | 'icon' | 'reset',
    doing: string,
    changes: Omit<Parameters<Noggin['setCollaboratorAppearance']>[0], 'id'>,
  ) => {
    const spot = collaboratorSpot(by);
    clearFailed(spot, name === 'reset' ? ['color', 'icon'] : 'reset');
    void startWork({ spot, name, doing, edit: true }, (signal) => (
      noggin.setCollaboratorAppearance({ id: by, ...changes }, { signal })
    ));
  };
  const handleSelectColor = (slot: number | null) => change('color', 'Changing color', { color: slot });
  const handleSelectIcon = (icon: CollaboratorIcon) => change('icon', 'Changing icon', { icon });
  const handleReset = () => change('reset', 'Resetting icon and color', { color: 'default', icon: null });

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) setHoveredIcon(null);
        onOpenChange(next);
      }}
    >
      <Popover.Trigger asChild>
        <button
          type="button"
          className={cn('noggin-collab-avatar-btn', open && 'is-open')}
          style={{ '--noggin-avatar-accent': accentColor } as CSSProperties}
          aria-label={`Customize ${name} color and icon`}
          title="Click to customize icon & color"
          onClick={(e) => e.stopPropagation()}
        >
          <CollaboratorAvatar
            className="noggin-avatar--lg"
            by={by}
            icon={resolvedIcon}
            color={color}
            presence={presence}
          />
          <span className="noggin-collab-avatar-edit-cue" aria-hidden="true">
            <Icon name="edit" />
          </span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="noggin-collab-appearance-popover"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={10}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="noggin-collab-appearance-section">
            <div className="noggin-collab-appearance-head">
              <span className="noggin-collab-appearance-label">Color</span>
              <span className="noggin-collab-appearance-meta">{activeColorOption.name}</span>
            </div>
            <div className="noggin-collab-appearance-swatches" role="radiogroup" aria-label="Color">
              {COLLABORATOR_COLOR_OPTIONS.map((opt) => {
                const isSelected = color === opt.slot;
                const isNeutral = opt.cssVar === null;
                return (
                  <button
                    key={opt.name}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    aria-label={opt.name}
                    title={opt.name}
                    className={cn(
                      'noggin-collab-appearance-swatch',
                      isNeutral && 'is-neutral',
                      isSelected && 'is-selected',
                    )}
                    style={
                      opt.cssVar
                        ? ({ backgroundColor: opt.cssVar, '--noggin-swatch-ring': opt.cssVar } as CSSProperties)
                        : ({ '--noggin-swatch-ring': 'var(--noggin-elevated-fg-muted)' } as CSSProperties)
                    }
                    onClick={() => handleSelectColor(opt.slot)}
                  >
                    {isSelected ? (
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                      </svg>
                    ) : isNeutral ? (
                      <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                        <path d="M2.5 9.5L9.5 2.5" />
                      </svg>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="noggin-collab-appearance-section">
            <div className="noggin-collab-appearance-head">
              <span className="noggin-collab-appearance-label">Icon</span>
              <span className="noggin-collab-appearance-meta">
                {hoveredIcon ? ICON_BY_ID.get(hoveredIcon)?.group ?? 'Icons' : `${COLLABORATOR_ICON_OPTIONS.length} icons`}
              </span>
            </div>
            <div className="noggin-collab-appearance-icons" role="radiogroup" aria-label="Icon">
              {COLLABORATOR_ICON_OPTIONS.map((opt) => {
                const isSelected = customIcon === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    aria-label={`${opt.role} (${opt.id})`}
                    title={`${opt.role} (${opt.id})`}
                    className={cn('noggin-collab-appearance-icon-btn', isSelected && 'is-selected')}
                    style={isSelected ? ({ '--noggin-icon-accent': accentColor } as CSSProperties) : undefined}
                    onMouseEnter={() => setHoveredIcon(opt.id)}
                    onMouseLeave={() => setHoveredIcon((prev) => (prev === opt.id ? null : prev))}
                    onFocus={() => setHoveredIcon(opt.id)}
                    onBlur={() => setHoveredIcon((prev) => (prev === opt.id ? null : prev))}
                    onClick={() => handleSelectIcon(opt.id)}
                  >
                    <Icon name={opt.codicon} />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="noggin-collab-appearance-foot">
            <span className="noggin-collab-appearance-hint">
              {inspectedIcon ? (
                <>
                  <strong>{inspectedIcon.role}</strong>{' '}
                  <code>{inspectedIcon.id}</code>
                </>
              ) : (
                <>
                  <strong>{defaultLabelFor(by)}</strong>{' '}
                  <code>default</code>
                </>
              )}
            </span>
            <button
              type="button"
              className="noggin-collab-appearance-reset"
              disabled={!canReset}
              title="Reset to default icon and color"
              onClick={handleReset}
            >
              Reset
            </button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
