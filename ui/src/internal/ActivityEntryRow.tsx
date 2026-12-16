// Shared activity entry row used by BOTH Pulse (NogginTree) and
// CollaboratorHoverCard (top collaborator tab + item-row chip) so all
// activity feeds share one visual encoding and never drift.

import type { ReactNode } from 'react';
import { cn } from '../cn';
import { TimelineChangeMark } from './TimelineChangeMark';
import type { TimelineChange } from './timelineView';

export interface ActivityEntryRowProps {
  change: TimelineChange;
  /** Render the item's path/label before its title (e.g. Pulse row-label). */
  itemLabel?: ReactNode;
  /** Show the item's title (true in Pulse and top collaborator cards; false in item-scoped cards). */
  showItemTitle?: boolean;
  /** Custom title node (e.g. NogginTree's inline-rename-capable titleNode). */
  titleNode?: ReactNode;
  /** Mark item title as deleted (strikethrough). */
  isDeleted?: boolean;
  /** Inline elements placed immediately after the title (e.g. Restore button, CollaboratorChip). */
  afterTitle?: ReactNode;
  /** Trailing action buttons placed just before the timestamp (e.g. OpenDetails, CopyKey). */
  trailingActions?: ReactNode;
  /** Formatted timestamp string (defaults to locale time string). */
  timeText?: string;
  /** Full timestamp tooltip string (defaults to locale full string). */
  timeTitle?: string;
  /** Compact density inside hover popovers. */
  compact?: boolean;
}

export function ActivityEntryRow({
  change,
  itemLabel,
  showItemTitle = true,
  titleNode,
  isDeleted = false,
  afterTitle,
  trailingActions,
  timeText,
  timeTitle,
  compact = false,
}: ActivityEntryRowProps) {
  const isNote = change.entry.kind === 'note';
  const noteText = isNote ? change.text.trim() : '';
  const showDetailText = !showItemTitle && !isNote && change.text && change.text !== change.verbLabel;

  const formattedTime = timeText ?? new Date(change.timestamp).toLocaleTimeString();
  const formattedTimeTitle = timeTitle ?? new Date(change.timestamp).toLocaleString();

  return (
    <div className={cn('noggin-activity-row', compact && 'noggin-activity-row--compact')}>
      <div className="noggin-activity-line1 noggin-item-anchor">
        <span className="noggin-activity-action" title={change.text}>
          <TimelineChangeMark kind={change.kind} />
          <span className="noggin-activity-verb">{change.verbLabel}</span>
        </span>
        {itemLabel}
        {showItemTitle && (
          titleNode ?? (
            <span
              className={cn('title noggin-activity-item-title', isDeleted && 'deleted')}
              title={change.itemTitle}
            >
              {change.itemTitle || '(untitled)'}
            </span>
          )
        )}
        {showDetailText && (
          <span className="noggin-activity-detail" title={change.text}>
            {change.text}
          </span>
        )}
        <span className="noggin-activity-meta">
          {afterTitle}
          <span className="noggin-activity-trailing">
            {trailingActions}
            <time className="noggin-activity-time" dateTime={change.timestamp} title={formattedTimeTitle}>
              {formattedTime}
            </time>
          </span>
        </span>
      </div>
      {noteText && (
        <div className="noggin-activity-note">
          {change.text}
        </div>
      )}
    </div>
  );
}
