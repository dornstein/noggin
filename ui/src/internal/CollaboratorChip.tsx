// Collaborator chip: pill with CollaboratorAvatar (icon + Teams-style presence
// badge) and display name. When `showName` is true, connected (top-left) and
// presence (bottom-right) overlays anchor on the curved pill bubble itself so
// the icon stays unobstructed; icon-only chips keep them anchored on the icon.
// Shared by the collaborators strip (NogginCollaborators, default size) and
// inline tree rows (NogginTree, compact size).

import { forwardRef, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '../cn';
import { collaboratorColor, type PresenceLevel, type RowActivityKind } from '../activity';
import { Icon } from '../Icon';
import type { NogginWorkflowStatus } from '../types';
import { AttentionActionIcon } from './AttentionActionIcon';
import { CollaboratorAvatar } from './CollaboratorAvatar';

export interface CollaboratorChipProps extends Omit<HTMLAttributes<HTMLElement>, 'color' | 'title'> {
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
  /** Optional trailing action cue (`eye` for reads, `edit` pencil for writes). */
  actionKind?: RowActivityKind;
  /** Optional workflow execution state for `workflow:` collaborator chips. */
  workflowStatus?: NogginWorkflowStatus;
  /** True when a completed workflow has unviewed output. */
  workflowUnread?: boolean;
  /** Chip scale: `'default'` for the collaborators strip, `'compact'` for tree rows. */
  size?: 'default' | 'compact';
  /** Whether to show the collaborator's name next to the avatar (default `true`). */
  showName?: boolean;
  /** Optional max width in pixels for the collaborator's name label (water-filling truncation). */
  maxLabelWidth?: number | null;
  /** Filter state when used as a toggleable collaborator filter chip. */
  filterState?: 'selected' | 'dimmed';
  /** Wrapper element tag (`'span'` by default, `'button'` when interactive, `'li'` inside a list). */
  as?: 'span' | 'button' | 'li';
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
    icon,
    color,
    presence,
    actionKind,
    workflowStatus,
    workflowUnread,
    size = 'default',
    showName = true,
    maxLabelWidth,
    filterState,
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
  const hasColor = color !== null;
  const colorToken = hasColor ? collaboratorColor(by, color) : undefined;
  const accent = colorToken ?? 'var(--noggin-focus-ring)';
  const mergedStyle: CSSProperties | undefined = hasColor || filterState === 'selected'
    ? ({
        ...style,
        ...(colorToken ? { '--noggin-chip-color': colorToken } : undefined),
        ...(filterState === 'selected' ? { '--noggin-chip-accent': accent } : undefined),
      } as CSSProperties)
    : style;
  return (
    <Tag
      {...(as === 'button' ? { type: 'button' } : {})}
      {...rest}
      ref={ref as React.Ref<HTMLSpanElement>}
      style={mergedStyle}
      className={cn(
        'noggin-collaborator-chip',
        size === 'compact' && 'noggin-collaborator-chip--compact',
        !showName && 'noggin-collaborator-chip--icon-only',
        as === 'button' && 'noggin-collaborator-chip--interactive',
        className,
      )}
      data-has-color={hasColor ? 'true' : undefined}
      data-presence={presence}
      data-action={actionKind}
      data-workflow-status={workflowStatus}
      data-filter-state={filterState}
      data-badge-anchor={showName ? 'chip' : 'avatar'}
      title={title}
      aria-label={!showName ? name : rest['aria-label']}
    >
      <CollaboratorAvatar
        by={by}
        icon={icon}
        color={color}
        presence={presence}
        className="noggin-collaborator-avatar"
      />
      {showName && (
        <span
          className="noggin-collaborator-name"
          style={maxLabelWidth != null ? { maxWidth: `${maxLabelWidth}px` } : undefined}
        >
          {name}
        </span>
      )}
      {actionKind && <AttentionActionIcon kind={actionKind} by={by} />}
      {(workflowStatus === 'running' || workflowStatus === 'pending') && (
        <Icon name="loading" className="codicon-modifier-spin noggin-workflow-chip-badge" title="Running" />
      )}
      {workflowStatus === 'paused' && (
        <Icon name="debug-pause" className="noggin-workflow-chip-badge noggin-workflow-chip-badge--paused" title="Paused" />
      )}
      {(workflowStatus === 'error' || workflowStatus === 'halted') && (
        <Icon name="warning" className="noggin-workflow-chip-badge noggin-workflow-chip-badge--error" title="Workflow failed" />
      )}
      {workflowStatus === 'completed' && workflowUnread && (
        <span className="noggin-workflow-unread-dot" aria-label="Unread output" title="Unread output" />
      )}
      {children}
    </Tag>
  );
});
