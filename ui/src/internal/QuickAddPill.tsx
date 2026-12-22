// Floating "+" quick-add pill (top-level capture) + shared initial-state flyout
// menu + inline phantom child row used when clicking "+" in an item's flyout.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Icon } from '../Icon';
import { cn } from '../cn';
import type { NogginActions, QuickAddOptions } from '../actions';
import { StateGlyph, STATE_NAME, type ItemState } from './StateGlyph';

export type QuickAddStateChoice = 'draft' | 'ready' | 'in_progress' | 'paused' | 'done';

export interface QuickAddStateOption {
  readonly value: QuickAddStateChoice;
  readonly glyph: ItemState;
  readonly label: string;
  readonly status: NonNullable<QuickAddOptions['status']>;
  readonly paused?: boolean;
}

export const QUICK_ADD_STATE_OPTIONS: readonly QuickAddStateOption[] = [
  { value: 'draft',       glyph: 'draft',       label: STATE_NAME.draft,       status: 'draft' },
  { value: 'ready',       glyph: 'ready',       label: STATE_NAME.ready,       status: 'pending' },
  { value: 'in_progress', glyph: 'in_progress', label: STATE_NAME.in_progress, status: 'in_progress' },
  { value: 'paused',      glyph: 'paused',      label: STATE_NAME.paused,      status: 'pending', paused: true },
  { value: 'done',        glyph: 'done',        label: STATE_NAME.done,        status: 'done' },
];

export const DEFAULT_QUICK_ADD_STATE: QuickAddStateChoice = 'ready';

export function quickAddStateOptionFor(choice: QuickAddStateChoice): QuickAddStateOption {
  return QUICK_ADD_STATE_OPTIONS.find((o) => o.value === choice) ?? QUICK_ADD_STATE_OPTIONS[1]!;
}

/** Dispatch a quick-add commit via `actions.quickAdd` (falling back to `actions.noggin.add`). */
export async function commitQuickAdd(
  actions: NogginActions,
  opts: QuickAddOptions,
): Promise<{ newKey: string | null }> {
  if (actions.readOnly || actions.noggin.readOnly) return { newKey: null };
  if (actions.quickAdd) {
    return actions.quickAdd(opts);
  }
  const trimmed = opts.title.trim();
  if (!trimmed) return { newKey: null };
  const placement = opts.parentKey && actions.noggin.findByKey(opts.parentKey)
    ? { kind: 'into' as const, anchor: opts.parentKey }
    : undefined;
  const r = await actions.noggin.add({
    title: trimmed,
    ...(opts.status && opts.status !== 'pending' ? { status: opts.status } : {}),
    ...(opts.paused && opts.status !== 'done' ? { paused: true } : {}),
    ...(placement ? { placement } : {}),
  });
  return { newKey: r.targetKey };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return true;
  if (target.closest('[contenteditable="true"], .cm-editor')) return true;
  return false;
}

function focusableRestoreTarget(
  el: Element | null,
  excludeContainer: HTMLElement | null,
): HTMLElement | null {
  if (!(el instanceof HTMLElement)) return null;
  if (el === document.body || el === document.documentElement) return null;
  if (excludeContainer?.contains(el)) return null;
  if (el.closest('.noggin-row-actions')) {
    const owner = el.closest<HTMLElement>(
      '[role="treeitem"], .noggin-row[tabindex], .noggin-slice-row[tabindex], .noggin-pulse-item[tabindex]',
    );
    if (owner) return owner;
  }
  return el;
}

export function QuickAddStateMenu({
  value,
  onChange,
  open,
  onOpenChange,
  tabIndex = 0,
  side = 'top',
  glyphSize = 14,
  onReturnFocus,
}: {
  value: QuickAddStateChoice;
  onChange: (next: QuickAddStateChoice) => void;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  tabIndex?: number;
  side?: 'top' | 'bottom';
  glyphSize?: number;
  onReturnFocus: () => void;
}) {
  const activeState = quickAddStateOptionFor(value);
  return (
    <DropdownMenu.Root open={open} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className={cn('noggin-quick-add-state-btn', activeState.glyph)}
          tabIndex={tabIndex}
          aria-label={`State: ${activeState.label}`}
          title={`State: ${activeState.label} — click to choose`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <StateGlyph state={activeState.glyph} size={glyphSize} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="ctx-menu noggin-quick-add-state-menu"
          side={side}
          align="start"
          sideOffset={6}
          collisionPadding={8}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            onReturnFocus();
          }}
        >
          <DropdownMenu.Label className="ctx-header">Initial state</DropdownMenu.Label>
          <DropdownMenu.RadioGroup
            value={value}
            onValueChange={(next) => onChange(next as QuickAddStateChoice)}
          >
            {QUICK_ADD_STATE_OPTIONS.map((opt) => (
              <DropdownMenu.RadioItem
                key={opt.value}
                value={opt.value}
                className="ctx-item ctx-item-toggle noggin-quick-add-state-option"
                aria-label={opt.label}
              >
                <span className="ctx-icon" aria-hidden="true">
                  <span className="ctx-icon-tick" />
                </span>
                <span className={cn('noggin-state', opt.glyph)} aria-hidden="true">
                  <StateGlyph state={opt.glyph} size={13} />
                </span>
                <span className="ctx-label">{opt.label}</span>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export interface QuickAddPillProps {
  /** Commit a top-level quick-added item. */
  onQuickAdd: (opts: QuickAddOptions) => Promise<{ newKey: string | null } | void>;
  /** Hide the pill and disable the shortcut on read-only noggins. */
  readOnly?: boolean;
  /** Root element scoping the `Q` keyboard shortcut to this noggin pane. */
  scopeRef?: RefObject<HTMLElement | null>;
}

/**
 * Floating "+" pill anchored above/outside the collaborators dock, centered
 * with the right-side palettes. Always creates a top-level item.
 */
export function QuickAddPill({
  onQuickAdd,
  readOnly = false,
  scopeRef,
}: QuickAddPillProps) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [stateChoice, setStateChoice] = useState<QuickAddStateChoice>(DEFAULT_QUICK_ADD_STATE);
  const [stateMenuOpen, setStateMenuOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const pillRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const pendingFocusRef = useRef<'input' | 'restore' | null>(null);
  const submittingRef = useRef(false);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearConfirmTimer = useCallback(() => {
    if (confirmTimerRef.current !== null) {
      clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearConfirmTimer, [clearConfirmTimer]);

  const flashConfirmed = useCallback((durationMs: number) => {
    clearConfirmTimer();
    setConfirmed(true);
    confirmTimerRef.current = setTimeout(() => {
      setConfirmed(false);
      confirmTimerRef.current = null;
    }, durationMs);
  }, [clearConfirmTimer]);

  const focusInput = useCallback(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const capturePreviousFocus = useCallback(() => {
    const target = focusableRestoreTarget(document.activeElement, pillRef.current);
    if (target) previousFocusRef.current = target;
  }, []);

  const openFlyout = useCallback(() => {
    if (readOnly) return;
    if (!previousFocusRef.current) capturePreviousFocus();
    clearConfirmTimer();
    setConfirmed(false);
    pendingFocusRef.current = 'input';
    setOpen(true);
    queueMicrotask(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
  }, [readOnly, capturePreviousFocus, clearConfirmTimer]);

  const closeFlyout = useCallback((opts?: { restoreFocus?: boolean; reset?: boolean }) => {
    setStateMenuOpen(false);
    setOpen(false);
    if (opts?.reset !== false) {
      setTitle('');
      setStateChoice(DEFAULT_QUICK_ADD_STATE);
    }
    if (opts?.restoreFocus) {
      pendingFocusRef.current = 'restore';
    } else {
      pendingFocusRef.current = null;
      previousFocusRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (submitting) return;
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;
    if (pending === 'input' && open) {
      inputRef.current?.focus({ preventScroll: true });
    } else if (pending === 'restore' && !open) {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      const target = prev && prev.isConnected ? prev : triggerRef.current;
      target?.focus({ preventScroll: true });
    }
  }, [open, submitting]);

  // Collapse on outside click only when nothing is typed (so half-written
  // thoughts are never silently discarded).
  useEffect(() => {
    if (!open || stateMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && pillRef.current?.contains(target)) return;
      if (title.trim().length === 0) {
        closeFlyout();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open, stateMenuOpen, title, closeFlyout]);

  // `Q` opens quick add from anywhere in this noggin pane (not while typing
  // in an input, textarea, editor, dialog, or menu).
  useEffect(() => {
    if (readOnly) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (open) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      if (event.key !== 'q' && event.key !== 'Q') return;
      if (isEditableTarget(event.target)) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;

      const scope = scopeRef?.current ?? null;
      if (scope) {
        const targetNode = event.target as Node | null;
        const active = document.activeElement;
        const inScope = (targetNode && scope.contains(targetNode))
          || (active && scope.contains(active));
        if (!inScope) {
          const singlePillOnPage = document.querySelectorAll('.noggin-quick-add').length === 1;
          if (!singlePillOnPage || (active && active !== document.body && active !== document.documentElement)) {
            return;
          }
        }
      }

      event.preventDefault();
      event.stopPropagation();
      openFlyout();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [readOnly, open, scopeRef, openFlyout]);

  const commit = useCallback(async (keepOpen: boolean) => {
    const trimmed = title.trim();
    if (!trimmed || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    const chosen = quickAddStateOptionFor(stateChoice);
    try {
      await onQuickAdd({
        title: trimmed,
        status: chosen.status,
        ...(chosen.paused ? { paused: true } : {}),
        parentKey: null,
      });
      setTitle('');
      if (keepOpen) {
        pendingFocusRef.current = 'input';
        flashConfirmed(650);
      } else {
        closeFlyout({ restoreFocus: true });
        flashConfirmed(900);
      }
    } catch (err) {
      pendingFocusRef.current = 'input';
      throw err;
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [title, stateChoice, onQuickAdd, closeFlyout, flashConfirmed]);

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      void commit(event.shiftKey).catch(() => {});
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeFlyout({ restoreFocus: true });
    }
  };

  const handleTriggerClick = () => {
    if (!open) {
      openFlyout();
      return;
    }
    if (title.trim().length > 0) {
      void commit(false).catch(() => {});
    } else {
      closeFlyout({ restoreFocus: true });
    }
  };

  if (readOnly) return null;

  const hasText = title.trim().length > 0;
  const triggerIcon = confirmed
    ? 'check'
    : open && hasText
      ? 'arrow-up'
      : 'add';

  return (
    <div
      className="noggin-quick-add-anchor"
      data-open={open ? 'true' : undefined}
    >
      <div
        ref={pillRef}
        className={cn(
          'noggin-island',
          'noggin-quick-add',
          open && 'is-open',
          confirmed && !open && 'is-confirmed',
        )}
        data-testid="noggin-quick-add"
        data-open={open ? 'true' : undefined}
      >
        <div className="noggin-quick-add-flyout" aria-hidden={!open}>
          <QuickAddStateMenu
            value={stateChoice}
            onChange={setStateChoice}
            open={stateMenuOpen}
            onOpenChange={setStateMenuOpen}
            tabIndex={open ? 0 : -1}
            side="top"
            onReturnFocus={focusInput}
          />

          <input
            ref={inputRef}
            type="text"
            className="noggin-quick-add-input"
            tabIndex={open ? 0 : -1}
            aria-label="Quick add item"
            aria-busy={submitting || undefined}
            placeholder="Quick add…"
            value={title}
            readOnly={submitting}
            onChange={(e) => {
              if (!submittingRef.current) setTitle(e.currentTarget.value);
            }}
            onKeyDown={handleInputKeyDown}
          />
        </div>

        <button
          ref={triggerRef}
          type="button"
          className={cn(
            'noggin-quick-add-trigger',
            open && hasText && 'is-submit',
            open && !hasText && !confirmed && 'is-close',
            confirmed && 'is-confirmed',
          )}
          aria-label={!open ? 'Quick add' : hasText ? 'Add item' : 'Close quick add'}
          aria-expanded={open}
          title={
            !open
              ? 'Quick add top-level item (Q)'
              : hasText
                ? 'Add item (Enter · Shift+Enter to keep adding)'
                : 'Close (Esc)'
          }
          disabled={submitting}
          onPointerDown={() => {
            if (!open) {
              previousFocusRef.current = null;
              capturePreviousFocus();
            }
          }}
          onClick={handleTriggerClick}
        >
          <span className="noggin-quick-add-trigger-icon" aria-hidden="true">
            <Icon name={triggerIcon} />
          </span>
        </button>
      </div>
    </div>
  );
}

export interface PhantomChildInputProps {
  /** Target parent item key. */
  parentKey: string;
  /** Commit the new child item under `parentKey`. */
  onCommit: (opts: QuickAddOptions) => Promise<{ newKey: string | null } | void>;
  /** Dismiss the phantom child row without saving. */
  onCancel: () => void;
  /** Optional placeholder text (defaults to `"New child item…"`). */
  placeholder?: string;
}

/**
 * Inline phantom child entry rendered directly inside a hierarchy under a
 * parent item when the user clicks "+" in that item's flyout. Nothing is
 * persisted until the user confirms; Escape or empty blur discards cleanly.
 */
export function PhantomChildInput({
  parentKey,
  onCommit,
  onCancel,
  placeholder = 'New child item…',
}: PhantomChildInputProps) {
  const [title, setTitle] = useState('');
  const [stateChoice, setStateChoice] = useState<QuickAddStateChoice>(DEFAULT_QUICK_ADD_STATE);
  const [stateMenuOpen, setStateMenuOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const pendingRefocusRef = useRef(false);
  const stateMenuOpenRef = useRef(false);
  stateMenuOpenRef.current = stateMenuOpen;
  const submittingRef = useRef(false);
  const endedRef = useRef(false);
  const settlingRef = useRef(true);

  const focusInput = useCallback(() => {
    if (endedRef.current) return;
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const restorePreviousFocus = useCallback(() => {
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    if (prev && prev.isConnected) {
      queueMicrotask(() => {
        if (prev.isConnected) prev.focus({ preventScroll: true });
      });
    }
  }, []);

  // Mount-only focus with the same settling guard as InlineRenameInput so
  // react-arborist or a closing menu cannot steal focus during the initial tick.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    previousFocusRef.current = focusableRestoreTarget(document.activeElement, shellRef.current);
    el.focus({ preventScroll: true });

    const stopSettling = () => { settlingRef.current = false; };
    document.addEventListener('pointerdown', stopSettling, true);
    document.addEventListener('keydown', stopSettling, true);
    const timer = window.setTimeout(() => {
      if (settlingRef.current && !endedRef.current && document.body.contains(el) && document.activeElement !== el) {
        el.focus({ preventScroll: true });
      }
      settlingRef.current = false;
    }, 0);

    return () => {
      settlingRef.current = false;
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', stopSettling, true);
      document.removeEventListener('keydown', stopSettling, true);
    };
  }, [parentKey]);

  useEffect(() => {
    if (submitting || !pendingRefocusRef.current || endedRef.current) return;
    pendingRefocusRef.current = false;
    inputRef.current?.focus({ preventScroll: true });
  }, [submitting]);

  const cancel = useCallback((opts?: { restoreFocus?: boolean }) => {
    if (endedRef.current) return;
    endedRef.current = true;
    if (opts?.restoreFocus) restorePreviousFocus();
    onCancel();
  }, [onCancel, restorePreviousFocus]);

  const commit = useCallback(async (keepOpen: boolean, opts?: { restoreFocus?: boolean }) => {
    const trimmed = title.trim();
    if (!trimmed) {
      if (!keepOpen) cancel({ restoreFocus: opts?.restoreFocus });
      return;
    }
    if (submittingRef.current || endedRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    const chosen = quickAddStateOptionFor(stateChoice);
    try {
      await onCommit({
        title: trimmed,
        status: chosen.status,
        ...(chosen.paused ? { paused: true } : {}),
        parentKey,
      });
      setTitle('');
      if (keepOpen) {
        pendingRefocusRef.current = true;
      } else {
        endedRef.current = true;
        if (opts?.restoreFocus) restorePreviousFocus();
        onCancel();
      }
    } catch (err) {
      pendingRefocusRef.current = true;
      throw err;
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [title, stateChoice, parentKey, onCommit, onCancel, cancel, restorePreviousFocus]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      void commit(event.shiftKey, { restoreFocus: true }).catch(() => {});
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancel({ restoreFocus: true });
    }
  };

  const handleBlur = (event: React.FocusEvent<HTMLInputElement>) => {
    if (endedRef.current || submittingRef.current || stateMenuOpenRef.current) return;
    const related = event.relatedTarget as HTMLElement | null;
    if (related && shellRef.current?.contains(related)) return;
    if (related && related.closest('[data-radix-popper-content-wrapper]')) return;
    if (settlingRef.current) {
      const el = event.currentTarget;
      queueMicrotask(() => {
        if (!endedRef.current && document.body.contains(el)) {
          el.focus({ preventScroll: true });
        }
      });
      return;
    }
    const trimmed = event.currentTarget.value.trim();
    if (trimmed) {
      void commit(false, { restoreFocus: false }).catch(() => {});
    } else {
      cancel({ restoreFocus: false });
    }
  };

  const hasText = title.trim().length > 0;

  return (
    <div
      ref={shellRef}
      className="noggin-phantom-child"
      data-testid="noggin-phantom-child"
      data-parent-key={parentKey}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <QuickAddStateMenu
        value={stateChoice}
        onChange={setStateChoice}
        open={stateMenuOpen}
        onOpenChange={setStateMenuOpen}
        side="bottom"
        glyphSize={13}
        onReturnFocus={focusInput}
      />
      <input
        ref={inputRef}
        type="text"
        className="noggin-phantom-child-input"
        aria-label="New child item title"
        aria-busy={submitting || undefined}
        placeholder={placeholder}
        value={title}
        readOnly={submitting}
        onChange={(e) => {
          if (!submittingRef.current) setTitle(e.currentTarget.value);
        }}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
      />
      {hasText && (
        <button
          type="button"
          className="noggin-phantom-child-btn is-submit"
          aria-label="Add child item"
          title="Add child item (Enter · Shift+Enter to add another)"
          disabled={submitting}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void commit(false, { restoreFocus: true }).catch(() => {})}
        >
          <Icon name="check" />
        </button>
      )}
      <button
        type="button"
        className="noggin-phantom-child-btn"
        aria-label="Cancel adding child"
        title="Cancel (Esc)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => cancel({ restoreFocus: true })}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}
