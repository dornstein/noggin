// Collaborator chip: pill with CollaboratorAvatar (icon + Teams-style presence
// badge) and display name. Shared by the collaborators strip
// (NogginCollaborators, default size) and inline tree rows (NogginTree, compact
// size) so collaborator identity and presence share one visual encoding.

import type { ReactNode } from 'react';
import { cn } from '../cn';
import type { PresenceLevel } from '../activity';
import { CollaboratorAvatar } from './CollaboratorAvatar';

export interface CollaboratorChipProps {
  /** Collaborator identity (`user`, `agent:copilot/...`, etc.). */
  by: string;
  /** Display label shown inside the chip. */
  name: string;
  /** Codicon name (e.g. `copilot`, `account`, `robot`). */
  icon: string;
  /** 0-based agent palette slot, or `null` for neutral. */
  color: number | null;
  /** Collaborator presence tier. */
  presence: PresenceLevel;
  /** Chip scale: `'default'` for the collaborators strip, `'compact'` for tree rows. */
  size?: 'default' | 'compact';
  /** Whether to show the collaborator's name next to the avatar (default `true`). */
  showName?: boolean;
  /** Wrapper element tag (`'span'` by default, `'li'` inside a list). */
  as?: 'span' | 'li';
  /** Tooltip on the chip. */
  title?: string;
  /** Extra class on the wrapper. */
  className?: string;
  /** Optional trailing content (e.g. remove button in NogginCollaborators). */
  children?: ReactNode;
}

export function CollaboratorChip({
  by,
  name,
  icon,
  color,
  presence,
  size = 'default',
  showName = true,
  as = 'span',
  title,
  className,
  children,
}: CollaboratorChipProps) {
  const Tag = as;
  return (
    <Tag
      className={cn(
        'noggin-collaborator-chip',
        size === 'compact' && 'noggin-collaborator-chip--compact',
        !showName && 'noggin-collaborator-chip--icon-only',
        className,
      )}
      data-presence={presence}
      title={title}
      aria-label={!showName ? name : undefined}
    >
      <CollaboratorAvatar
        by={by}
        icon={icon}
        color={color}
        presence={presence}
        className="noggin-collaborator-avatar"
      />
      {showName && <span className="noggin-collaborator-name">{name}</span>}
      {children}
    </Tag>
  );
}
