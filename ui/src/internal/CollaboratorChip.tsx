// Collaborator chip: pill with CollaboratorAvatar (icon + Teams-style presence
// badge) and display name. When `showName` is true, connected (top-left) and
// presence (bottom-right) overlays anchor on the curved pill bubble itself so
// the icon stays unobstructed; icon-only chips keep them anchored on the icon.
// Shared by the collaborators strip (NogginCollaborators, default size) and
// inline tree rows (NogginTree, compact size).

import { forwardRef, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import type { Noggin } from '@noggin/engine';
import { cn } from '../cn';
import { collaboratorColor, type PresenceLevel, type RowActivityKind } from '../activity';
import { AttentionActionIcon } from './AttentionActionIcon';
import { CollaboratorAvatar } from './CollaboratorAvatar';
import { useChatRenaming } from './RenameChat';

export interface CollaboratorChipProps extends Omit<HTMLAttributes<HTMLElement>, 'color' | 'title'> {
  /** Collaborator identity (`user`, `agent:copilot/...`, etc.). */
  by: string;
  /** Display label shown inside the chip. */
  name: string;
  /** The noggin it's a collaborator of. With it, and its name showing, its chat can be renamed here. */
  noggin?: Noggin | null;
  /** Codicon name (e.g. `copilot`, `account`, `robot`). */
  icon: string;
  /** 0-based agent palette slot, or `null` for neutral. */
  color: number | null;
  /** Collaborator presence tier. */
  presence: PresenceLevel;
  /** Render the corner presence dot overlay (enabled only in the bottom garage rail). */
  showPresence?: boolean;
  /** Optional trailing action cue (`eye` for reads, `edit` pencil for writes), shown only while `presence` is active or recent. */
  actionKind?: RowActivityKind;
  /** Chip scale: `'default'` for the collaborators strip, `'compact'` for tree rows. */
  size?: 'default' | 'compact';
  /** Whether to show the collaborator's name next to the avatar (default `true`). */
  showName?: boolean;
  /** Optional max width in pixels for the collaborator's name label (water-filling truncation). */
  maxLabelWidth?: number | null;
  /** Wrapper element tag (`'span'` by default, `'li'` inside a list). */
  as?: 'span' | 'li';
  /** Optional native tooltip (omitted when wrapped in a CollaboratorHoverCard). */
  title?: string;
  /** Extra class on the wrapper. */
  className?: string;
  /** Optional trailing content. */
  children?: ReactNode;
}

export const CollaboratorChip = forwardRef<HTMLElement, CollaboratorChipProps>(function CollaboratorChip(
  {
    by,
    name,
    noggin,
    icon,
    color,
    presence,
    showPresence = false,
    actionKind,
    size = 'default',
    showName = true,
    maxLabelWidth,
    as = 'span',
    title,
    className,
    style,
    children,
    ...rest
  },
  ref,
) {
  const Tag = as as 'span';
  const renaming = useChatRenaming(showName ? noggin : undefined, by, name);
  const hasColor = color !== null;
  const colorToken = hasColor ? collaboratorColor(by, color) : undefined;
  const mergedStyle: CSSProperties | undefined = colorToken
    ? ({ ...style, '--noggin-chip-color': colorToken } as CSSProperties)
    : style;
  return (
    <Tag
      {...renaming.triggerProps}
      {...rest}
      ref={ref as React.Ref<HTMLSpanElement>}
      style={mergedStyle}
      className={cn(
        'noggin-collaborator-chip',
        size === 'compact' && 'noggin-collaborator-chip--compact',
        !showName && 'noggin-collaborator-chip--icon-only',
        className,
      )}
      data-has-color={hasColor ? 'true' : undefined}
      data-presence={presence}
      data-action={actionKind}
      data-badge-anchor={showName ? 'chip' : 'avatar'}
      title={title}
      aria-label={!showName ? renaming.name : rest['aria-label']}
    >
      <CollaboratorAvatar
        by={by}
        icon={icon}
        color={color}
        presence={presence}
        showPresence={showPresence}
        className="noggin-collaborator-avatar"
      />
      {showName && (
        <span
          className="noggin-collaborator-name"
          data-chat-name={renaming.canRename || undefined}
          style={maxLabelWidth != null ? { maxWidth: `${maxLabelWidth}px` } : undefined}
        >
          {renaming.name}
        </span>
      )}
      {actionKind && (presence === 'active' || presence === 'recent') && (
        <AttentionActionIcon kind={actionKind} by={by} />
      )}
      {children}
    </Tag>
  );
});
