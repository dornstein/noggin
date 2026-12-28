import { useMemo, useRef, useState, type SyntheticEvent } from 'react';
import * as HoverCard from '@radix-ui/react-hover-card';
import type { Item } from '@noggin/engine';

import { Icon } from '../Icon';
import { renderMarkdown } from '../markdown';
import { stateOf } from './StateGlyph';
import { HOVER_CLOSE_DELAY_MS, HOVER_OPEN_DELAY_MS, useHoverDwell } from './useHoverDwell';

export interface ShownNote {
  /** Its first non-empty line, shown under the title. */
  readonly line: string;
  /** The whole note, as Markdown. */
  readonly text: string;
}

/**
 * The note shown under an item's title: its latest note while the item is in
 * progress, otherwise nothing. Every view uses this rule. Dimmed rows that are
 * only there for context show no note.
 */
export function shownNoteOf(item: Item | null | undefined): ShownNote | null {
  if (!item || stateOf(item) !== 'in_progress') return null;
  for (let i = item.history.length - 1; i >= 0; i--) {
    const entry = item.history[i]!;
    if (entry.kind !== 'note') continue;
    const line = entry.text.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
    if (line) return { line, text: entry.text };
  }
  return null;
}

// The card is portaled, but its React events still reach the row, which would
// select, open, or drag the item.
const stop = (e: SyntheticEvent) => e.stopPropagation();

/**
 * The note's first line; resting the pointer on it shows the whole note. Its
 * icon hangs to the left, so the text itself starts where it's placed.
 */
export function ItemNote({ note }: { note: ShownNote }) {
  const [open, setOpen] = useState(false);
  const lineRef = useRef<HTMLSpanElement>(null);
  const html = useMemo(() => (open ? renderMarkdown(note.text) : ''), [open, note.text]);

  const openIfMore = () => {
    const el = lineRef.current;
    const isCutOff = el !== null && el.scrollWidth > el.clientWidth;
    const isPlainLine = /^<p>[^<]*<\/p>\s*$/.test(renderMarkdown(note.text));
    if (isCutOff || !isPlainLine) setOpen(true);
  };
  const dwell = useHoverDwell({ open, delay: HOVER_OPEN_DELAY_MS, onOpen: openIfMore });
  const close = () => {
    dwell.cancel();
    setOpen(false);
  };

  return (
    <HoverCard.Root
      open={open}
      onOpenChange={(next) => { if (!next) close(); else if (!open) dwell.schedule(); }}
      openDelay={0}
      closeDelay={HOVER_CLOSE_DELAY_MS}
    >
      <HoverCard.Trigger asChild {...dwell.triggerProps} onPointerDown={close}>
        <div className="noggin-item-note">
          <Icon name="note" />
          <span ref={lineRef} className="noggin-item-note-text">{note.line}</span>
        </div>
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          className="noggin-note-card"
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={10}
          onPointerDown={stop}
          onMouseDown={stop}
          onClick={stop}
          onDoubleClick={stop}
          onContextMenu={stop}
          onDragStart={stop}
        >
          <div className="noggin-note-body markdown-body" dangerouslySetInnerHTML={{ __html: html }} />
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}
