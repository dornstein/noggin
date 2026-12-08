// A collapsible section of the canvas page: a header bar (chevron, heading,
// small tools at the right end) over the section's content. Page-wide
// controls go in these header bars, not in @noggin/ui's components.

import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';

import { cn, Icon } from '@noggin/ui';

export interface PaneProps {
  /** Accessible name of the section. */
  label: string;
  /** What the header shows. Defaults to `label`. */
  heading?: ReactNode;
  /** Hover text for the heading, e.g. its full text when it's cut off. */
  headingTitle?: string;
  /**
   * Optional inline editing for the heading text itself. Clicking the
   * heading text opens an inline input; clicking the chevron or the
   * empty area of the header bar still toggles collapse.
   */
  editableHeading?: {
    value: string;
    placeholder?: string;
    onCommit: (next: string) => void;
  };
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
  label, heading, headingTitle, editableHeading, badge, tools, open, onOpenChange, className, style, children,
}: PaneProps): ReactElement {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const startEdit = () => {
    if (!editableHeading) return;
    setDraft(editableHeading.value);
    setEditing(true);
  };

  const commit = () => {
    setEditing(false);
    if (!editableHeading) return;
    const trimmed = draft.trim();
    if (trimmed !== editableHeading.value) {
      editableHeading.onCommit(trimmed);
    }
  };

  const cancel = () => {
    setEditing(false);
  };

  return (
    <section className={cn('canvas-pane', className)} data-open={open} aria-label={label} style={style}>
      <div className="canvas-pane-header">
        {editableHeading ? (
          <div
            className="canvas-pane-bar"
            onClick={() => onOpenChange(!open)}
          >
            <button
              type="button"
              className="canvas-pane-chevron-btn"
              aria-expanded={open}
              aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`}
              onClick={(e) => { e.stopPropagation(); onOpenChange(!open); }}
            >
              <Icon name={open ? 'chevron-down' : 'chevron-right'} className="canvas-pane-chevron" />
            </button>
            {editing ? (
              <input
                ref={inputRef}
                type="text"
                className="canvas-pane-heading-input"
                aria-label={`${label} title`}
                value={draft}
                placeholder={editableHeading.placeholder}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setDraft(e.currentTarget.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commit();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancel();
                  }
                }}
              />
            ) : (
              <button
                type="button"
                className="canvas-pane-heading-btn"
                title={headingTitle ? `${headingTitle} (click to edit title)` : 'Click to edit title'}
                onClick={(e) => { e.stopPropagation(); startEdit(); }}
              >
                <span className="canvas-pane-heading">{heading ?? label}</span>
              </button>
            )}
            {badge}
          </div>
        ) : (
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
        )}
        {tools && <div className="canvas-pane-tools">{tools}</div>}
      </div>
      {open && children}
    </section>
  );
}
