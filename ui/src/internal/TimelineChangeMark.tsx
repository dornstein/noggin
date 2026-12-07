// Shared change-kind glyph used in Pulse rows, Details history audit rows,
// and CollaboratorHoverCard activity rows so every activity list shares one
// visual encoding.

import { cn } from '../cn';
import { StateGlyph } from './StateGlyph';
import type { TimelineChangeKind } from './timelineView';

const PLAIN_CHANGE_MARKS: Record<'added' | 'moved' | 'note' | 'edited' | 'deleted', string> = {
  added: '+',
  moved: '→',
  note: '≡',
  edited: '✎',
  deleted: '×',
};

export function TimelineChangeMark({ kind }: { kind: TimelineChangeKind }) {
  if (kind === 'added' || kind === 'moved' || kind === 'note' || kind === 'edited' || kind === 'deleted') {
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
