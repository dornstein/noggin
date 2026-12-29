// How waiting and failing look, everywhere: a turning ring in place of the
// icon that was there, or an error icon. Clicking either says more and offers
// to cancel, try again, or dismiss. Nothing shows while all is well.

import {
  createContext,
  forwardRef,
  useContext,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Icon } from './Icon';
import { cn } from './cn';
import { formatCompactAge } from './internal/orientView.js';
import { cancelWork, dismissWork, retryWork, useBackgroundWait, useIsWaiting, useWork, type Work, type WorkNames } from './work.js';

const MayFinish = createContext<string | undefined>(undefined);

/** @public Says who may finish what the app asks of them even after it's canceled, like "VS Code". */
export function MayFinishProvider({ who, children }: { who: string; children?: ReactNode }) {
  return <MayFinish.Provider value={who}>{children}</MayFinish.Provider>;
}

/** The {@link WorkSpec.mayFinish} for work the app hands to someone else. */
export const useMayFinish = (): string | undefined => useContext(MayFinish);

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
const keepFocus = (e: ReactMouseEvent) => {
  e.preventDefault();
  e.stopPropagation();
};

const failed = (works: readonly Work[]) => works.find((work) => work.phase === 'failed');

function summaryOf(work: Work): string {
  if (work.phase === 'failed') return `${work.doing} failed`;
  return work.phase === 'canceling' ? 'Canceling…' : `${work.doing}…`;
}

function WorkIcon({ works, size }: { works: readonly Work[]; size?: number }) {
  const style = size === undefined ? undefined : { fontSize: size };
  return failed(works)
    ? <Icon name="error" className="noggin-work-failed" style={style} />
    : <Icon name="loading" className="noggin-work-waiting codicon-modifier-spin" style={style} />;
}

const labelOf = (works: readonly Work[]) => [...new Set(works.map(summaryOf))].join(', ');

/** What's going on, with what the user can do about it. */
export function WorkDetails({ works, onAct }: { works: readonly Work[]; onAct?: () => void }) {
  const groups = new Map<string, Work[]>();
  for (const work of works) {
    const text = [summaryOf(work), work.error, work.mayFinish].join('\n');
    groups.set(text, [...(groups.get(text) ?? []), work]);
  }
  const act = (what: (id: number) => void, group: readonly Work[]) => () => {
    onAct?.();
    for (const { id } of group) what(id);
  };
  return [...groups.values()].map((group) => ({ group, work: group[0]! })).map(({ group, work }) => (
    <div key={work.id} className="noggin-work">
      <div className="noggin-work-summary">{summaryOf(work)}</div>
      {work.phase === 'failed' && <div className="noggin-work-detail">{work.error}</div>}
      {work.phase !== 'failed' && work.mayFinish && (
        <div className="noggin-work-detail">
          {work.phase === 'waiting' && 'If you cancel, '}{work.mayFinish} may still finish it.
        </div>
      )}
      {work.phase === 'failed' ? (
        <div className="noggin-dialog-buttons">
          <button type="button" className="noggin-dialog-btn small primary" onClick={act(retryWork, group)}>Try again</button>
          <button type="button" className="noggin-dialog-btn small" onClick={act(dismissWork, group)}>Dismiss</button>
        </div>
      ) : work.phase === 'waiting' && (
        <div className="noggin-dialog-buttons">
          <button type="button" className="noggin-dialog-btn small" onClick={act(cancelWork, group)}>Cancel</button>
        </div>
      )}
    </div>
  ));
}

/** The popup, and what its anchor needs to open it. */
function useWorkPopup(works: readonly Work[]) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLElement | null>(null);
  const openedByKeyboard = useRef(false);
  const returnTo = useRef<HTMLElement | null>(null);
  const isOpen = open && works.length > 0;

  const toggle = (e: { detail: number }) => {
    openedByKeyboard.current = e.detail === 0;
    returnTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(!isOpen);
  };

  const wrap = (anchor: ReactElement) => (
    <Popover.Root open={isOpen} onOpenChange={setOpen}>
      <Popover.Anchor asChild>{anchor}</Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          className="noggin-work-popup"
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          aria-label={labelOf(works)}
          // The mouse leaves focus where it was, so the tree keeps its keyboard.
          onOpenAutoFocus={(e) => { if (!openedByKeyboard.current) e.preventDefault(); }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const focused = document.activeElement;
            if (!focused || focused === document.body) returnTo.current?.focus({ preventScroll: true });
          }}
          // Menus move focus along with the mouse, which mustn't close it.
          onFocusOutside={(e) => { if (!openedByKeyboard.current) e.preventDefault(); }}
          onInteractOutside={(e) => {
            if (anchorRef.current?.contains(e.target as Node)) e.preventDefault();
          }}
          // React passes events through the portal to the row underneath.
          onClick={stop}
          onDoubleClick={stop}
          onKeyDown={stop}
          onMouseDown={keepFocus}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
        >
          <WorkDetails works={works} onAct={() => setOpen(false)} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
  return { isOpen, anchorRef, toggle, wrap };
}

/** @public Props for {@link WorkIndicator}. */
export interface WorkIndicatorProps {
  /** Whose work to show. */
  spots: readonly string[];
  /** Show only the work with one of these names. */
  name?: WorkNames;
  /** Icon size in pixels. */
  size?: number;
  /** -1 inside the tree, which handles the keyboard itself. */
  tabIndex?: number;
  /** Only show it, inside something that's a link or button itself. */
  passive?: boolean;
  className?: string;
  /** What shows here while all is well. */
  children?: ReactNode;
}

/**
 * @public
 * Shows its children, or a ring or error icon in their place while there's
 * work on its spots that's waiting or failed.
 */
export function WorkIndicator({ spots, name, size, tabIndex = 0, passive, className, children }: WorkIndicatorProps) {
  const works = useWork(spots, name);
  if (works.length === 0) return <>{children}</>;
  if (!passive) return <ActiveIndicator works={works} size={size} tabIndex={tabIndex} className={className} />;
  const label = labelOf(works);
  return (
    <span className={cn('noggin-work-indicator', 'is-passive', className)} role="img" aria-label={label} title={label}>
      <WorkIcon works={works} size={size} />
    </span>
  );
}

function ActiveIndicator({ works, size, tabIndex, className }: {
  works: readonly Work[];
  size?: number;
  tabIndex: number;
  className?: string;
}) {
  const { isOpen, anchorRef, toggle, wrap } = useWorkPopup(works);
  const label = labelOf(works);
  return wrap(
    // Not a <button>: some rows are buttons themselves, and those can't be nested.
    <span
      ref={anchorRef}
      role="button"
      tabIndex={tabIndex}
      className={cn('noggin-work-indicator', className)}
      title={label}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      onMouseDown={keepFocus}
      onDoubleClick={stop}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle(e); }}
      onKeyDown={(e: ReactKeyboardEvent) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        toggle({ detail: 0 });
      }}
    >
      <WorkIcon works={works} size={size} />
    </span>,
  );
}

/** @public Props for {@link WorkButton}. */
export interface WorkButtonProps extends Omit<ComponentPropsWithoutRef<'button'>, 'type' | 'name'> {
  /** Whose work to show. */
  spot: string;
  /**
   * What this button does, when others share its spot. It shows only that
   * work, and is disabled while one of the others is waiting.
   */
  name?: WorkNames;
  /** The button's normal icon. */
  icon?: ReactNode;
  /** Puts the icon, whichever shows, in a span with this class. */
  iconClassName?: string;
}

/**
 * @public
 * A button whose icon becomes the ring or error icon. Clicking it then opens
 * the popup instead of doing its usual thing. Works as a menu's trigger too.
 */
export const WorkButton = forwardRef<HTMLButtonElement, WorkButtonProps>(function WorkButton(
  { spot, name, icon, iconClassName, children, title, disabled, onClick, onPointerDown, onKeyDown, ...rest },
  ref,
) {
  const works = useWork([spot], name);
  const waiting = useIsWaiting(spot, name);
  const otherWaiting = useIsWaiting(spot) && !waiting;
  const { isOpen, anchorRef, toggle, wrap } = useWorkPopup(works);
  const active = works.length > 0;
  const shownIcon = active ? <WorkIcon works={works} /> : icon;
  const setRef = (el: HTMLButtonElement | null) => {
    anchorRef.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };
  return wrap(
    <button
      {...rest}
      ref={setRef}
      type="button"
      title={active ? labelOf(works) : title}
      aria-busy={waiting || undefined}
      {...(active
        ? { disabled: false, 'aria-haspopup': 'dialog' as const, 'aria-expanded': isOpen, onClick: (e: ReactMouseEvent) => { e.stopPropagation(); toggle(e); } }
        : { disabled: disabled || otherWaiting, onClick: waiting ? stop : onClick, onPointerDown, onKeyDown })}
    >
      {iconClassName ? <span className={iconClassName} aria-hidden="true">{shownIcon}</span> : shownIcon}
      {children}
    </button>,
  );
});
function ageOf(updatedAt: number | null): string {
  if (updatedAt === null) return 'not loaded yet';
  const now = Date.now();
  return `${now - updatedAt < 60_000 ? '<1m' : formatCompactAge(updatedAt, now)} old`;
}

/** The one spot for background work. Nothing shows while all is well. */
export function BackgroundIndicator() {
  const wait = useBackgroundWait();
  return (
    <span className="noggin-background" role="status">
      {wait && !wait.isFailing && (
        <span className="noggin-background-slow" title={`Waiting for ${wait.from}`}>
          <Icon name="sync" className="codicon-modifier-spin" />
        </span>
      )}
      {wait?.isFailing && (
        <Popover.Root>
          <Popover.Trigger className="noggin-background-failing">
            <Icon name="warning" />
            <span>{wait.from} isn't answering</span>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content className="noggin-work-popup" side="bottom" align="end" sideOffset={4} collisionPadding={8} aria-label="What may be out of date">
              <div className="noggin-background-behind">
                <span>{wait.what}</span>
                <span className="noggin-work-detail">{ageOf(wait.updatedAt)}</span>
              </div>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </span>
  );
}
