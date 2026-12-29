import { useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import * as HoverCard from '@radix-ui/react-hover-card';

import { Icon } from '../Icon';
import { cn } from '../cn';
import { keepEventsInCard } from './hoverCardEvents';
import { StateGlyph, type ItemState } from './StateGlyph';
import { HOVER_CLOSE_DELAY_MS, HOVER_OPEN_DELAY_MS, useHoverDwell } from './useHoverDwell';

const WORD = 'Streams';

/** `text` with the word "Streams" as a link that explains what streams are. */
export function StreamsHelp({ text }: { text: string }) {
  const at = text.indexOf(WORD);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <StreamsCard>
        <button type="button" className="noggin-help-link">{WORD}</button>
      </StreamsCard>
      {text.slice(at + WORD.length)}
    </>
  );
}

/** Marks an item as a stream, in a row or heading that shows the item. */
export function StreamIcon({ className }: { className?: string }) {
  return (
    <StreamsCard passive>
      {/* The empty title keeps the row's own tooltip from showing beside the card. */}
      <span className={cn('noggin-stream-icon', className)} role="img" aria-label="Stream" title="">
        <Icon name="stream" />
      </span>
    </StreamsCard>
  );
}

/**
 * The card that explains what streams are. It opens once the pointer rests on
 * `children`, one element that takes a ref and props.
 */
export function StreamsCard({ passive, children }: {
  /** Inside something clickable: pressing it closes the card and goes there. Otherwise, clicking opens the card. */
  passive?: boolean;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLAnchorElement>(null);
  const id = useId();
  const dwell = useHoverDwell({ open, delay: HOVER_OPEN_DELAY_MS, onOpen: () => setOpen(true) });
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
      <HoverCard.Trigger
        asChild
        ref={triggerRef}
        {...dwell.triggerProps}
        {...(passive ? { onPointerDown: close } : {
          'aria-expanded': open,
          'aria-describedby': open ? `${id}-what ${id}-when` : undefined,
          onClick: () => {
            dwell.cancel();
            setOpen(true);
          },
        })}
      >
        {children}
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          className="noggin-streams-card"
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={10}
          {...keepEventsInCard}
          // Otherwise pressing the trigger closes the card just before the click reopens it.
          onPointerDownOutside={(e) => {
            if (triggerRef.current?.contains(e.target as Node)) e.preventDefault();
          }}
        >
          <div className="noggin-streams-card-title">
            <Icon name="stream" />
            {WORD}
          </div>
          <p id={`${id}-what`}>
            A stream is a piece of work that’s under way: an item with something active in it, plus everything under it.
          </p>
          <div className="noggin-streams-card-example">
            <div className="noggin-streams-card-stream">
              <ExampleRow icon={<Icon name="stream" />} title="Redesign the website" tag="Stream" isHeading />
              <ExampleRow icon={<State of="in_progress" />} title="Build the header" tag="Active" isChild />
              <ExampleRow icon={<State of="ready" />} title="Write the copy" isChild />
              <ExampleRow icon={<State of="paused" />} title="Choose photos" isChild />
            </div>
            <ExampleRow icon={<State of="ready" />} title="Plan the offsite" tag="Nothing active" isMuted />
          </div>
          <p id={`${id}-when`} className="noggin-streams-card-footer">
            <strong>You don’t create streams.</strong> Start an item and its stream appears. When its active work is done, it stays through the next day.
          </p>
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}

function State({ of }: { of: ItemState }) {
  return <span className={cn('noggin-state', of)}><StateGlyph state={of} /></span>;
}

function ExampleRow({ icon, title, tag, isHeading, isChild, isMuted }: {
  icon: ReactNode;
  title: string;
  tag?: string;
  isHeading?: boolean;
  isChild?: boolean;
  isMuted?: boolean;
}) {
  return (
    <div
      className={cn(
        'noggin-streams-card-row',
        isHeading && 'is-heading',
        isChild && 'is-child',
        isMuted && 'is-muted',
      )}
    >
      {icon}
      <span className="noggin-streams-card-row-title">{title}</span>
      {tag && <span className="noggin-streams-card-tag">{tag}</span>}
    </div>
  );
}
