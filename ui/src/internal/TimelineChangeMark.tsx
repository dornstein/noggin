// Shared change-kind glyph used in Pulse rows, Details history audit rows,
// and CollaboratorHoverCard activity rows so every activity list shares one
// visual encoding.

import { cn } from '../cn';
import { Icon } from '../Icon';
import { StateGlyph } from './StateGlyph';
import type { TimelineChangeKind } from './timelineView';

const PLAIN_CHANGE_MARKS: Record<'added' | 'moved' | 'edited' | 'deleted', string> = {
  added: '+',
  moved: '→',
  edited: '✎',
  deleted: '×',
};

export function TimelineChangeMark({ kind }: { kind: TimelineChangeKind }) {
  if (kind === 'note') {
    return (
      <span className={cn('noggin-timeline-mark', 'noggin-timeline-mark-note')} aria-hidden="true">
        <Icon name="note" />
      </span>
    );
  }
  if (kind === 'linked') {
    return (
      <span className={cn('noggin-timeline-mark', 'noggin-timeline-mark-linked')} aria-hidden="true">
        <Icon name="link" />
      </span>
    );
  }
  if (kind === 'unlinked') {
    return (
      <span className={cn('noggin-timeline-mark', 'noggin-timeline-mark-unlinked')} aria-hidden="true">
        <span className="codicon noggin-icon-svg">
          <svg
            viewBox="0 0 16 16"
            width="1em"
            height="1em"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M6.5 9.5l3-3" />
            <path d="M9.8 10.2l-1.3 1.3a2.8 2.8 0 0 1-4-4l1.3-1.3" />
            <path d="M6.2 5.8l1.3-1.3a2.8 2.8 0 0 1 4 4l-1.3 1.3" />
            <path d="M2.5 2.5l11 11" />
          </svg>
        </span>
      </span>
    );
  }
  if (kind === 'added' || kind === 'moved' || kind === 'edited' || kind === 'deleted') {
    return (
      <span className={cn('noggin-timeline-mark', `noggin-timeline-mark-${kind}`)} aria-hidden="true">
        {PLAIN_CHANGE_MARKS[kind]}
      </span>
    );
  }
  return (
    <span className={cn('noggin-timeline-mark', 'noggin-state', kind)} aria-hidden="true">
      <StateGlyph state={kind} size={11} />
    </span>
  );
}
