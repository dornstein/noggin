// One history event in a CollaboratorHoverCard's activity feed (top
// collaborator tab + item-row chip).

import { cn } from '../cn';
import { TimelineChangeMark } from './TimelineChangeMark';
import type { TimelineChange } from './timelineView';

export interface ActivityEntryRowProps {
  change: TimelineChange;
  /** Show the item's title (true in top collaborator cards; false in item-scoped cards). */
  showItemTitle?: boolean;
  /** Mark item title as deleted (strikethrough). */
  isDeleted?: boolean;
  /** Formatted timestamp string (defaults to locale time string). */
  timeText?: string;
  /** Full timestamp tooltip string (defaults to locale full string). */
  timeTitle?: string;
  /** Compact density inside hover popovers. */
  compact?: boolean;
}

export function ActivityEntryRow({
  change,
  showItemTitle = true,
  isDeleted = false,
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
        {showItemTitle && (
          <span
            className={cn('title noggin-activity-item-title', isDeleted && 'deleted')}
            title={change.itemTitle}
          >
            {change.itemTitle || '(untitled)'}
          </span>
        )}
        {showDetailText && (
          <span className="noggin-activity-detail" title={change.text}>
            {change.text}
          </span>
        )}
        <span className="noggin-activity-meta">
          <time className="noggin-activity-time" dateTime={change.timestamp} title={formattedTimeTitle}>
            {formattedTime}
          </time>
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
