import { forwardRef, type CSSProperties, type HTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import type { Noggin } from '@noggin/engine';
import { collaboratorColor, type PresenceLevel } from '../activity';
import { cn } from '../cn';
import { CollaboratorAvatar } from './CollaboratorAvatar';
import { useChatRenaming } from './RenameChat';

/**
 * For the box around what a collaborator is responsible for; `className="noggin-owned"` goes with it.
 * In it are a `noggin-owned-body`, which has the outline, then a `CollaboratorRail`.
 */
export function ownedStyle(by: string | undefined, color: number | null): CSSProperties {
  return { '--noggin-owner-color': collaboratorColor(by, color) } as CSSProperties;
}

/**
 * The small tabs hanging off the bottom of whatever one collaborator is responsible
 * for (a card, a note), in their color: who it is on the left, and the time and any
 * buttons on the right. What they did or want goes above them, and comes first.
 */
export function CollaboratorRail({ who, time, controls, onClick }: {
  who: ReactNode;
  time?: ReactNode;
  controls?: ReactNode;
  /** For a click on any of the tabs, but not between them. */
  onClick?: (e: MouseEvent) => void;
}) {
  return (
    <div className={cn('noggin-owner-rail', onClick && 'is-clickable')} onClick={onClick}>
      <div className="noggin-owner-tab is-who">{who}</div>
      {time && <div className="noggin-owner-tab">{time}</div>}
      {controls && <div className="noggin-owner-tab is-controls">{controls}</div>}
    </div>
  );
}

export interface RailCollaboratorProps extends Omit<HTMLAttributes<HTMLElement>, 'color'> {
  by: string;
  name: string;
  /** The noggin it's a collaborator of. With it, its chat can be renamed here. */
  noggin?: Noggin | null;
  icon: string;
  color: number | null;
  presence?: PresenceLevel;
  showPresence?: boolean;
  showName?: boolean;
}

/** Who a `CollaboratorRail` is about. */
export const RailCollaborator = forwardRef<HTMLSpanElement, RailCollaboratorProps>(function RailCollaborator(
  { by, name, noggin, icon, color, presence = 'inactive', showPresence = false, showName = true, className, ...rest },
  ref,
) {
  const renaming = useChatRenaming(showName ? noggin : undefined, by, name);
  return (
    <span
      {...rest}
      ref={ref}
      className={cn('noggin-owner', className)}
      aria-label={showName ? rest['aria-label'] : renaming.name}
    >
      <CollaboratorAvatar by={by} icon={icon} color={color} presence={presence} showPresence={showPresence} />
      {showName && (
        <span
          className="noggin-owner-name"
          data-chat-name={renaming.canRename || undefined}
          {...renaming.triggerProps}
          // The rail's own click would move the name before the second one.
          onClick={renaming.canRename ? (e) => e.stopPropagation() : undefined}
        >
          {renaming.name}
        </span>
      )}
    </span>
  );
});
