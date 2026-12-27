import { forwardRef, type CSSProperties, type HTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { collaboratorColor, type PresenceLevel } from '../activity';
import { cn } from '../cn';
import { CollaboratorAvatar } from './CollaboratorAvatar';

/** For the box around what a collaborator is responsible for; `className="noggin-owned"` goes with it. */
export function ownedStyle(by: string | undefined, color: number | null): CSSProperties {
  return { '--noggin-owner-color': collaboratorColor(by, color) } as CSSProperties;
}

/**
 * The small strip along the bottom of whatever one collaborator is responsible
 * for (a card, a note), in their color: who it is on the left, and `children`
 * (the time and any buttons) on the right. What they did or want goes above it, and comes first.
 */
export function CollaboratorRail({ who, onClick, children }: {
  who: ReactNode;
  onClick?: (e: MouseEvent) => void;
  children?: ReactNode;
}) {
  return (
    <div className={cn('noggin-owner-rail', onClick && 'is-clickable')} onClick={onClick}>
      {who}
      <span className="noggin-owner-end">{children}</span>
    </div>
  );
}

export interface RailCollaboratorProps extends Omit<HTMLAttributes<HTMLElement>, 'color'> {
  by: string;
  name: string;
  icon: string;
  color: number | null;
  presence?: PresenceLevel;
  showPresence?: boolean;
}

/** Who a `CollaboratorRail` is about. */
export const RailCollaborator = forwardRef<HTMLSpanElement, RailCollaboratorProps>(function RailCollaborator(
  { by, name, icon, color, presence = 'inactive', showPresence = false, className, ...rest },
  ref,
) {
  return (
    <span
      {...rest}
      ref={ref}
      className={cn('noggin-owner', className)}
    >
      <CollaboratorAvatar by={by} icon={icon} color={color} presence={presence} showPresence={showPresence} />
      <span className="noggin-owner-name">{name}</span>
    </span>
  );
});
