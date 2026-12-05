// A collapsible section of the canvas page: a header bar (chevron, heading,
// small tools at the right end) over the section's content. Page-wide
// controls go in these header bars, not in @noggin/ui's components.

import type { CSSProperties, ReactElement, ReactNode } from 'react';

import { cn, Icon } from '@noggin/ui';

export interface PaneProps {
  /** Accessible name of the section. */
  label: string;
  /** What the header shows. Defaults to `label`. */
  heading?: ReactNode;
  /** Hover text for the heading, e.g. its full text when it's cut off. */
  headingTitle?: string;
  /** Shown after the heading, e.g. a count. */
  badge?: ReactNode;
  /** Small buttons at the right end of the header. */
  tools?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

export function Pane({
  label, heading, headingTitle, badge, tools, open, onOpenChange, className, style, children,
}: PaneProps): ReactElement {
  return (
    <section className={cn('canvas-pane', className)} data-open={open} aria-label={label} style={style}>
      <div className="canvas-pane-header">
        <button
          type="button"
          className="canvas-pane-toggle"
          aria-expanded={open}
          title={headingTitle}
          onClick={() => onOpenChange(!open)}
        >
          <Icon name={open ? 'chevron-down' : 'chevron-right'} className="canvas-pane-chevron" />
          <span className="canvas-pane-heading">{heading ?? label}</span>
          {badge}
        </button>
        {tools && <div className="canvas-pane-tools">{tools}</div>}
      </div>
      {open && children}
    </section>
  );
}
