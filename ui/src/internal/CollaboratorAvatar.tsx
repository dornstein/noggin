// Collaborator icon with a Teams-style corner presence badge. Shared by
// collaborator chips (NogginCollaborators) and tree rows (NogginTree) so
// identity (icon + color) and presence (active / recent / idle / inactive)
// use one encoding everywhere.

import { Icon } from '../Icon';
import { cn } from '../cn';
import { collaboratorColor, type PresenceLevel } from '../activity';

export interface CollaboratorAvatarProps {
  /** Collaborator identity (`user`, `agent:copilot/...`, etc.). */
  by: string;
  /** Codicon name (e.g. `copilot`, `account`, `robot`). */
  icon: string;
  /** 0-based agent palette slot, or `null` for neutral. */
  color: number | null;
  /** Collaborator presence tier. */
  presence: PresenceLevel;
  /** Extra class on the wrapper. */
  className?: string;
  /** Optional tooltip on the avatar. */
  title?: string;
}

export function CollaboratorAvatar({
  by,
  icon,
  color,
  presence,
  className,
  title,
}: CollaboratorAvatarProps) {
  return (
    <span
      className={cn('noggin-avatar', className)}
      data-presence={presence}
      title={title}
      aria-hidden={title ? undefined : true}
    >
      <span
        className="noggin-avatar-icon"
        style={{ color: collaboratorColor(by, color) }}
        aria-hidden="true"
      >
        <Icon name={icon} />
      </span>
      <span className="noggin-presence-badge" data-presence={presence} aria-hidden="true">
        {presence === 'idle' && (
          <svg className="noggin-presence-clock" viewBox="0 0 10 10" width="7" height="7">
            <path
              d="M5 2.2V5l2 1.3"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </span>
    </span>
  );
}
