// Collaborator icon with a Teams-style corner presence badge and optional
// top-left connected-session plug overlay. Shared across collaborator chips,
// inactive overflow rows, tree rows, and hover cards so identity, presence,
// and connected state use one visual encoding everywhere.

import { Icon } from '../Icon';
import { cn } from '../cn';
import { collaboratorColor, type PresenceLevel } from '../activity';
import { useIsConnectedCollaborator } from '../collaboratorPresence';
import { collaboratorSpot } from '../work.js';
import { WorkIndicator } from '../WorkIndicator';

export interface CollaboratorAvatarProps {
  /** Collaborator identity (`user`, `agent:copilot/...`, etc.). */
  by: string;
  /** Codicon name (e.g. `copilot`, `account`, `robot`). */
  icon: string;
  /** 0-based agent palette slot, or `null` for neutral. */
  color: number | null;
  /** Collaborator presence tier. */
  presence: PresenceLevel;
  /** Render the corner presence dot overlay (enabled only for bottom garage rail chips). */
  showPresence?: boolean;
  /** Override whether this avatar shows the connected-session plug overlay (defaults from CollaboratorPresenceProvider). */
  connected?: boolean;
  /** Extra class on the wrapper. */
  className?: string;
  /** Optional tooltip on the avatar. */
  title?: string;
}

const CONNECTED_PLUG_PATH =
  'M6 2v3.2M10 2v3.2M4 5.2h8v2.6a4 4 0 0 1-8 0V5.2ZM8 11.8V14.5';

const plugLine = (
  <path
    d={CONNECTED_PLUG_PATH}
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

/** The connected-session plug on its own, sized by its CSS class. */
export function ConnectedPlugIcon({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true">{plugLine}</svg>;
}

/** Connected-session plug overlay shared by collaborator avatars and stream icons. */
export function ConnectedPlugBadge() {
  return (
    <span className="noggin-connected-badge" aria-hidden="true">
      <svg className="noggin-connected-plug" viewBox="0 0 16 16" fill="none">
        <path
          className="noggin-connected-plug-halo"
          d={CONNECTED_PLUG_PATH}
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {plugLine}
      </svg>
    </span>
  );
}

export function CollaboratorAvatar({
  by,
  icon,
  color,
  presence,
  showPresence = false,
  connected,
  className,
  title,
}: CollaboratorAvatarProps) {
  const isConnectedFromContext = useIsConnectedCollaborator(by);
  const isConnected = connected ?? isConnectedFromContext;
  return (
    <span
      className={cn('noggin-avatar', className)}
      data-presence={presence}
      data-connected={isConnected ? 'true' : undefined}
      title={title}
      aria-hidden={title ? undefined : true}
    >
      <span
        className="noggin-avatar-icon"
        style={{ color: collaboratorColor(by, color) }}
        aria-hidden="true"
      >
        <WorkIndicator passive spots={[collaboratorSpot(by)]}>
          <Icon name={icon} />
        </WorkIndicator>
      </span>
      {isConnected && <ConnectedPlugBadge />}
      {showPresence && presence !== 'inactive' && (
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
      )}
    </span>
  );
}
