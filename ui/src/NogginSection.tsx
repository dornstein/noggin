// Reusable minor-zone section card shared across settings dialogs,
// item details panels, and instructions views: rounded elevated surface
// with an uppercase header label, optional badge, right-aligned tools slot,
// optional description, and content slot.

import { useCallback, useId, useState, useSyncExternalStore, type HTMLAttributes, type ReactNode } from 'react';
import { Icon } from './Icon';
import { cn } from './cn';

// ── In-memory section collapse store (canvas / UI lifetime, no storage) ──

const memorySectionState = new Map<string, boolean>();
const memorySectionListeners = new Set<() => void>();

function notifyMemorySectionListeners(): void {
  for (const fn of [...memorySectionListeners]) fn();
}

function subscribeMemorySections(listener: () => void): () => void {
  memorySectionListeners.add(listener);
  return () => { memorySectionListeners.delete(listener); };
}

/**
 * @public
 * In-memory open/collapsed state for a collapsible {@link NogginSection}.
 * Survives dialog close/reopen and view switches for the lifetime of the
 * canvas/renderer without writing to disk or settings storage.
 */
export function useMemorySectionState(
  sectionKey: string,
  defaultOpen = true,
): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(
    subscribeMemorySections,
    () => memorySectionState.get(sectionKey) ?? defaultOpen,
    () => defaultOpen,
  );
  const setOpen = useCallback((next: boolean) => {
    if ((memorySectionState.get(sectionKey) ?? defaultOpen) === next) return;
    memorySectionState.set(sectionKey, next);
    notifyMemorySectionListeners();
  }, [sectionKey, defaultOpen]);
  return [open, setOpen];
}

/** @public Reset all in-memory section collapse states (useful in tests). */
export function resetMemorySectionStates(): void {
  memorySectionState.clear();
  notifyMemorySectionListeners();
}

/** @public Props for {@link NogginSection}. */
export interface NogginSectionProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  /** Section heading rendered in the minor-zone uppercase label style. */
  title: ReactNode;
  /** Optional inline badge or count shown right next to `title`. */
  badge?: ReactNode;
  /** Optional right-aligned header tools slot (buttons, status pills, toggles). */
  tools?: ReactNode;
  /** Optional muted helper/description copy rendered below the header. */
  description?: ReactNode;
  /** Main section body content. */
  children?: ReactNode;
  /** Semantic wrapper element. Default `'section'`. */
  as?: 'section' | 'aside' | 'div';
  /** Optional explicit id for the heading (auto-generated when omitted). */
  headingId?: string;
  /** Render a subtle hairline divider under the header row. Default `false`. */
  headerDivider?: boolean;
  /** Hide the header row while preserving card chrome (e.g. empty drop zones). */
  hideHeader?: boolean;
  /** Allow the section to collapse/expand via a chevron in the upper-right corner (to the right of `tools`). Default `false`. */
  collapsible?: boolean;
  /** Controlled open state when `collapsible` is true. Omit for uncontrolled state initialized by `defaultOpen`. */
  open?: boolean;
  /** Initial open state when `collapsible` is true and `open` is uncontrolled. Default `true`. */
  defaultOpen?: boolean;
  /** Called whenever the user toggles a collapsible section, letting the owner persist state. */
  onOpenChange?: (open: boolean) => void;
  /** Extra class on the header row. */
  headerClassName?: string;
  /** Extra class on the content slot wrapper. */
  contentClassName?: string;
}

/**
 * @public
 * Minor-zone card container: elevated rounded panel with a consistent
 * uppercase section header, optional right-aligned `tools` slot, optional
 * collapse chevron (to the right of `tools`), optional `description`, and
 * content slot.
 */
export function NogginSection({
  title,
  badge,
  tools,
  description,
  children,
  as = 'section',
  headingId,
  headerDivider = false,
  hideHeader = false,
  collapsible = false,
  open,
  defaultOpen = true,
  onOpenChange,
  className,
  headerClassName,
  contentClassName,
  'aria-labelledby': ariaLabelledBy,
  'aria-label': ariaLabel,
  ...rest
}: NogginSectionProps) {
  const autoId = useId();
  const contentId = useId();
  const resolvedHeadingId = headingId ?? autoId;
  const Tag = as;

  const isControlled = open !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = collapsible ? (isControlled ? open : uncontrolledOpen) : true;

  const handleToggle = () => {
    if (!collapsible) return;
    const next = !isOpen;
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  const labelledBy = ariaLabelledBy ?? (!hideHeader && !ariaLabel ? resolvedHeadingId : undefined);
  const hasTools = tools !== undefined && tools !== null && tools !== false;
  const titleText = typeof title === 'string' ? title : undefined;

  return (
    <Tag
      {...rest}
      className={cn(
        'noggin-details-card noggin-section-card',
        collapsible && !isOpen && 'is-collapsed',
        className,
      )}
      aria-labelledby={labelledBy}
      aria-label={ariaLabel}
    >
      {!hideHeader && (
        <div
          className={cn(
            'noggin-section-card-header',
            headerDivider && isOpen && 'has-divider',
            collapsible && 'is-collapsible',
            headerClassName,
          )}
        >
          <div
            className="noggin-section-card-title-group"
            onClick={collapsible ? handleToggle : undefined}
          >
            <h3 id={resolvedHeadingId} className="noggin-details-card-label noggin-section-card-title">
              {title}
            </h3>
            {badge}
          </div>
          {(hasTools || collapsible) && (
            <div className="noggin-section-card-header-right">
              {hasTools && (
                <div className="noggin-section-card-tools">{tools}</div>
              )}
              {collapsible && (
                <button
                  type="button"
                  className="noggin-details-iconbtn noggin-section-card-chevron"
                  aria-expanded={isOpen}
                  aria-controls={contentId}
                  aria-label={titleText
                    ? `${isOpen ? 'Collapse' : 'Expand'} ${titleText}`
                    : (isOpen ? 'Collapse section' : 'Expand section')}
                  title={isOpen ? 'Collapse' : 'Expand'}
                  onClick={handleToggle}
                >
                  <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} />
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {isOpen && (
        <>
          {description !== undefined && description !== null && description !== false && (
            <p className="noggin-section-card-description">{description}</p>
          )}
          {children !== undefined && children !== null && (
            <div id={collapsible ? contentId : undefined} className={cn('noggin-section-card-content', contentClassName)}>
              {children}
            </div>
          )}
        </>
      )}
    </Tag>
  );
}
