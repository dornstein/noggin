// Floating quick-add box, collapsible to a "+", with its split Add button + shared initial-state
// flyout menu + inline phantom child row used when clicking "+" in an item's flyout.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type RefObject,
} from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Icon } from '../Icon';
import { cn } from '../cn';
import type { QuickAddOptions } from '../actions';
import { useSetting } from '../settings';
import type { NogginSkillOption } from '../types';
import { WorkIndicator } from '../WorkIndicator';
import { ComposerInput, useComposerMultiline } from './ComposerInput';
import { SkillName } from './SkillName';
import { filterItemSkills } from './skillMenu';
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

/** Titles are one line, so the first line is the title and the rest the description. */
function splitQuickAddText(text: string): Pick<QuickAddOptions, 'title' | 'description'> {
  const [first = '', ...rest] = text.trim().split(/\r\n?|\n/);
  const description = rest.join('\n').trim();
  return { title: first.trim(), ...(description ? { description } : {}) };
}

/**
 * What's being written: a title, and a description once the user asks for one
 * (null until then). Pasting several lines into the title fills in both.
 */
function useQuickAddDraft() {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState<string | null>(null);
  const titleRef = useRef<HTMLTextAreaElement | null>(null);
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null);
  const focusDescriptionRef = useRef(false);

  useLayoutEffect(() => {
    const el = descriptionRef.current;
    if (!focusDescriptionRef.current || !el) return;
    focusDescriptionRef.current = false;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  });

  const changeTitle = useCallback((next: string) => {
    if (!/[\r\n]/.test(next)) {
      setTitle(next);
      return;
    }
    const pasted = splitQuickAddText(next);
    setTitle(pasted.title);
    if (!pasted.description) return;
    focusDescriptionRef.current = true;
    setDescription((prev) => (prev ? `${pasted.description}\n${prev}` : pasted.description!));
  }, []);

  const openDescription = useCallback(() => {
    if (descriptionRef.current) {
      descriptionRef.current.focus({ preventScroll: true });
      return;
    }
    focusDescriptionRef.current = true;
    setDescription('');
  }, []);

  const closeDescription = useCallback(() => {
    titleRef.current?.focus({ preventScroll: true });
    setDescription(null);
  }, []);

  const reset = useCallback(() => {
    setTitle('');
    setDescription(null);
  }, []);

  const trimmedTitle = title.trim();
  const trimmedDescription = description?.trim() ?? '';
  const fields: Pick<QuickAddOptions, 'title' | 'description'> = {
    title: trimmedTitle,
    ...(trimmedDescription ? { description: trimmedDescription } : {}),
  };
  return {
    title,
    description,
    titleRef,
    descriptionRef,
    changeTitle,
    changeDescription: setDescription,
    openDescription,
    closeDescription,
    reset,
    hasTitle: trimmedTitle.length > 0,
    isEmpty: !trimmedTitle && !trimmedDescription,
    fields,
  };
}

type QuickAddDraft = ReturnType<typeof useQuickAddDraft>;

function composerKeysHint({ description }: QuickAddDraft): string {
  return `Enter · Shift+Enter for a ${description === null ? 'description' : 'new line'} · Ctrl+Enter to keep adding`;
}

/** Opens the description; shown until it is. */
function AddDescriptionButton({ draft, className }: {
  draft: QuickAddDraft;
  className: string;
}) {
  if (draft.description !== null) return null;
  return (
    <button
      type="button"
      className={className}
      aria-label="Add a description"
      title="Add a description (Shift+Enter)"
      onMouseDown={(e) => e.preventDefault()}
      onClick={draft.openDescription}
    >
      <Icon name="description" />
    </button>
  );
}

function QuickAddDescription({ draft, onSubmit, onCancel, onBlur }: {
  draft: QuickAddDraft;
  onSubmit: (keepOpen: boolean) => void;
  onCancel: () => void;
  onBlur?: (event: ReactFocusEvent<HTMLTextAreaElement>) => void;
}) {
  if (draft.description === null) return null;
  return (
    <ComposerInput
      ref={draft.descriptionRef}
      multiline
      className="noggin-quick-add-description"
      aria-label="Description"
      placeholder="Add a description…"
      value={draft.description}
      onChange={draft.changeDescription}
      onSubmit={onSubmit}
      onCancel={onCancel}
      onBackspaceEmpty={draft.closeDescription}
      onBlur={onBlur}
    />
  );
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

/** The selected row, as places to add next to. */
export interface QuickAddSelection {
  /** The item itself (a link's target): "Add as child" goes into it. */
  readonly itemKey: string;
  /** The selected row's own entry: "Add as peer" goes right after it. */
  readonly rowKey: string;
}

/** What the split button does, as stored in the `quickAdd.action` setting. */
type QuickAddAction = 'add' | 'child' | 'peer' | 'new-session' | `skill:${string}`;

function QuickAddActionLabel({ action }: { action: QuickAddAction }) {
  if (action.startsWith('skill:')) return <SkillName name={action.slice('skill:'.length)} />;
  switch (action) {
    case 'child': return <>Add as child</>;
    case 'peer': return <>Add as peer</>;
    case 'new-session': return <><Icon name="window" />New session</>;
    default: return <>Add</>;
  }
}

function quickAddActionHint(action: QuickAddAction): string {
  if (action.startsWith('skill:')) return `Add item and run ${action.slice('skill:'.length)}`;
  switch (action) {
    case 'child': return 'Add as the last child of the selected item';
    case 'peer': return 'Add right after the selected item';
    case 'new-session': return 'Add item and start a new session';
    default: return 'Add item';
  }
}

function QuickAddActionItem({ action, disabled, title }: {
  action: QuickAddAction;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <DropdownMenu.RadioItem
      value={action}
      disabled={disabled}
      title={title}
      className={cn('ctx-item ctx-item-toggle noggin-quick-add-action-option', disabled && 'disabled')}
    >
      <span className="ctx-icon" aria-hidden="true">
        <span className="ctx-icon-tick" />
      </span>
      <span className="ctx-label"><QuickAddActionLabel action={action} /></span>
    </DropdownMenu.RadioItem>
  );
}

export interface QuickAddPillProps {
  /** Where adding an item shows that it's slow or failed. */
  spot?: string;
  /** Add an item. What's typed is cleared right away; see `startWork` for what happens when it fails. */
  onQuickAdd: (opts: QuickAddOptions) => Promise<{ newKey: string | null } | void>;
  /** Hide the pill and disable the shortcut on read-only noggins. */
  readOnly?: boolean;
  /** Root element scoping the `Q` keyboard shortcut to this noggin pane. */
  scopeRef?: RefObject<HTMLElement | null>;
  /** The selected row, or null when nothing is selected. */
  selection?: QuickAddSelection | null;
  /** The noggin's skills; the ones that apply to the new item are offered when `onRunSkill` is given. */
  skills?: readonly NogginSkillOption[];
  /** Run a skill on the item just added. */
  onRunSkill?: (skill: NogginSkillOption, newKey: string) => void;
  /** Start a new session for the item just added. */
  onStartNewSession?: (newKey: string) => void;
}

/**
 * Floating quick-add box anchored above/outside the collaborators dock. The
 * button on its left edge collapses it to a "+" and back (saved in the
 * `quickAdd.collapsed` setting); while it's in use it's always expanded. Adds
 * a top-level item unless "Add as child" or "Add as peer" is chosen.
 */
export function QuickAddPill({
  spot,
  onQuickAdd,
  readOnly = false,
  scopeRef,
  selection = null,
  skills,
  onRunSkill,
  onStartNewSession,
}: QuickAddPillProps) {
  // In use: from getting focus until it's submitted, cancelled, or left empty.
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useSetting('quickAdd.collapsed');
  const expanded = open || !collapsed;
  const draft = useQuickAddDraft();
  const { titleRef: inputRef, reset: resetDraft } = draft;
  const hasDescription = draft.description !== null;
  const [stateChoice, setStateChoice] = useState<QuickAddStateChoice>(DEFAULT_QUICK_ADD_STATE);
  const [stateMenuOpen, setStateMenuOpen] = useState(false);
  const [actionMenuOpen, setActionMenuOpen] = useState(false);
  const [savedAction, setSavedAction] = useSetting('quickAdd.action');
  const [confirmed, setConfirmed] = useState(false);

  const chosenState = quickAddStateOptionFor(stateChoice);
  const canRunSkills = Boolean(onRunSkill);
  const itemSkills = useMemo(
    () => (canRunSkills ? filterItemSkills(skills, { status: chosenState.status, paused: chosenState.paused }) : []),
    [canRunSkills, skills, chosenState],
  );
  const isAvailable =
    savedAction === 'child' || savedAction === 'peer' ? selection !== null
      : savedAction === 'new-session' ? Boolean(onStartNewSession)
        : itemSkills.some((s) => savedAction === `skill:${s.name}`);
  // A choice that can't be used right now shows as Add but stays saved.
  const action = isAvailable ? savedAction as QuickAddAction : 'add';

  const openRef = useRef(open);
  openRef.current = open;
  const pillRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const pendingFocusRef = useRef<'input' | 'restore' | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Past one line, or with a description, the text gets the full width with the
  // buttons below it.
  const titleMultiline = useComposerMultiline(inputRef, draft.title, pillRef, hasDescription);
  const multiline = titleMultiline || hasDescription;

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
    if (!openRef.current) return;
    inputRef.current?.focus({ preventScroll: true });
  }, [inputRef]);

  const capturePreviousFocus = useCallback((from: EventTarget | null = document.activeElement) => {
    const target = focusableRestoreTarget(from instanceof Element ? from : null, pillRef.current);
    if (target) previousFocusRef.current = target;
  }, []);

  /** The box's focused element, not counting the collapse button. */
  const focusedInBox = useCallback(() => {
    const active = document.activeElement;
    return active instanceof HTMLElement && active !== toggleRef.current && pillRef.current?.contains(active)
      ? active
      : null;
  }, []);

  const openFlyout = useCallback(() => {
    if (readOnly) return;
    if (!previousFocusRef.current) capturePreviousFocus();
    clearConfirmTimer();
    setConfirmed(false);
    pendingFocusRef.current = 'input';
    setOpen(true);
    queueMicrotask(focusInput);
  }, [readOnly, capturePreviousFocus, clearConfirmTimer, focusInput]);

  const closeFlyout = useCallback((opts?: { restoreFocus?: boolean; reset?: boolean }) => {
    setStateMenuOpen(false);
    setActionMenuOpen(false);
    setOpen(false);
    if (opts?.reset !== false) {
      resetDraft();
      setStateChoice(DEFAULT_QUICK_ADD_STATE);
    }
    if (opts?.restoreFocus) {
      pendingFocusRef.current = 'restore';
    } else {
      pendingFocusRef.current = null;
      previousFocusRef.current = null;
    }
  }, [resetDraft]);

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    pendingFocusRef.current = null;
    if (pending === 'input' && open) {
      inputRef.current?.focus({ preventScroll: true });
    } else if (pending === 'restore' && !open) {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      const target = prev && prev.isConnected ? prev : triggerRef.current;
      if (target) target.focus({ preventScroll: true });
      else focusedInBox()?.blur();
    }
  }, [open, focusedInBox, inputRef]);

  // Going elsewhere ends its use only when nothing is typed (so half-written
  // thoughts are never silently discarded). Clicking an item selects it, which
  // is how you choose where "Add as child" and "Add as peer" go.
  const endsUse = useCallback((target: EventTarget | null) => {
    if (!open || stateMenuOpen || actionMenuOpen || !draft.isEmpty) return false;
    if (target instanceof Node && pillRef.current?.contains(target)) return false;
    return !(
      target instanceof Element
      && scopeRef?.current?.contains(target)
      && target.closest('[role="treeitem"], [data-item-key]')
    );
  }, [open, stateMenuOpen, actionMenuOpen, draft.isEmpty, scopeRef]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!endsUse(event.target)) return;
      closeFlyout();
      focusedInBox()?.blur();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open, endsUse, closeFlyout, focusedInBox]);

  // `Q` goes to quick add from anywhere in this noggin pane (not while typing
  // in an input, textarea, editor, dialog, or menu).
  useEffect(() => {
    if (readOnly) return;
    const onKeyDown = (event: KeyboardEvent) => {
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
  }, [readOnly, scopeRef, openFlyout]);

  const commit = async (keepOpen: boolean, run: QuickAddAction = action) => {
    if (!draft.hasTitle) {
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    const adding = onQuickAdd({
      ...draft.fields,
      status: chosenState.status,
      ...(chosenState.paused ? { paused: true } : {}),
      parentKey: run === 'child' && selection ? selection.itemKey : null,
      ...(run === 'peer' && selection ? { afterKey: selection.rowKey } : {}),
    });
    if (keepOpen) {
      resetDraft();
      focusInput();
    } else {
      closeFlyout({ restoreFocus: true });
    }
    const newKey = (await adding)?.newKey;
    flashConfirmed(keepOpen ? 650 : 900);
    if (!newKey) return;
    if (run === 'new-session') onStartNewSession?.(newKey);
    const skill = itemSkills.find((s) => run === `skill:${s.name}`);
    if (skill) onRunSkill?.(skill, newKey);
  };

  const pickAction = (next: QuickAddAction) => {
    setSavedAction(next);
    void commit(false, next);
  };

  const handleAddClick = (event: ReactMouseEvent) => {
    void commit(event.ctrlKey || event.metaKey);
  };

  const handleFocus = (event: ReactFocusEvent) => {
    if (open) return;
    capturePreviousFocus(event.relatedTarget);
    clearConfirmTimer();
    setConfirmed(false);
    setOpen(true);
  };

  const toggleCollapsed = () => {
    setCollapsed(!collapsed);
    if (collapsed) openFlyout();
    // Collapsing keeps what's typed, for when it's expanded again.
    else closeFlyout({ reset: false, restoreFocus: focusedInBox() !== null });
  };

  if (readOnly) return null;

  const toggleLabel = !collapsed ? 'Collapse quick add' : open ? 'Keep quick add expanded' : 'Expand quick add';
  const actionHint = quickAddActionHint(action);

  return (
    <div
      className="noggin-quick-add-anchor"
      data-docked={collapsed ? undefined : 'true'}
    >
      <div
        ref={pillRef}
        className={cn(
          'noggin-island',
          'noggin-quick-add',
          expanded && 'is-expanded',
          expanded && multiline && 'is-multiline',
          expanded && hasDescription && 'has-description',
          confirmed && !open && 'is-confirmed',
        )}
        data-testid="noggin-quick-add"
        data-expanded={expanded ? 'true' : undefined}
        onBlur={(event) => {
          if (event.relatedTarget && endsUse(event.relatedTarget)) closeFlyout();
        }}
      >
        <button
          ref={toggleRef}
          type="button"
          className="noggin-quick-add-toggle"
          aria-label={toggleLabel}
          aria-expanded={expanded}
          title={toggleLabel}
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggleCollapsed}
        >
          <Icon name={collapsed ? 'chevron-left' : 'chevron-right'} />
        </button>
        <div className="noggin-quick-add-flyout" aria-hidden={!expanded} onFocus={handleFocus}>
          <QuickAddStateMenu
            value={stateChoice}
            onChange={setStateChoice}
            open={stateMenuOpen}
            onOpenChange={setStateMenuOpen}
            tabIndex={expanded ? 0 : -1}
            side="top"
            onReturnFocus={focusInput}
          />

          <ComposerInput
            ref={inputRef}
            multiline={titleMultiline}
            className="noggin-quick-add-input"
            tabIndex={expanded ? 0 : -1}
            aria-label="Quick add item"
            placeholder="Quick add…"
            value={draft.title}
            onChange={draft.changeTitle}
            onLineBreak={draft.openDescription}
            onSubmit={(keepOpen) => void commit(keepOpen)}
            onCancel={() => closeFlyout({ restoreFocus: true })}
          />
          {open && (
            <AddDescriptionButton draft={draft} className="noggin-quick-add-describe" />
          )}
        </div>

        {expanded && (
          <QuickAddDescription
            draft={draft}
            onSubmit={(keepOpen) => void commit(keepOpen)}
            onCancel={() => closeFlyout({ restoreFocus: true })}
          />
        )}

        {expanded && spot && <WorkIndicator spots={[spot]} />}
        {expanded ? (
          <div
            className={cn(
              'noggin-quick-add-split',
              draft.hasTitle && 'is-ready',
              confirmed && 'is-confirmed',
            )}
            role="group"
            aria-label="Add"
            onFocus={handleFocus}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.preventDefault();
              e.stopPropagation();
              closeFlyout({ restoreFocus: true });
            }}
          >
            <button
              type="button"
              className="noggin-quick-add-submit"
              aria-label={actionHint}
              title={`${actionHint} (${composerKeysHint(draft)})`}
              onClick={handleAddClick}
            >
              <QuickAddActionLabel action={action} />
            </button>
            <DropdownMenu.Root open={actionMenuOpen} onOpenChange={setActionMenuOpen}>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className="noggin-quick-add-more"
                  aria-label="Choose how to add"
                  title="Choose how to add"
                >
                  <Icon name="chevron-down" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  className="ctx-menu noggin-quick-add-action-menu"
                  side="top"
                  align="end"
                  sideOffset={8}
                  collisionPadding={8}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                  onCloseAutoFocus={(e) => {
                    e.preventDefault();
                    focusInput();
                  }}
                >
                  <DropdownMenu.RadioGroup
                    value={action}
                    onValueChange={(next) => pickAction(next as QuickAddAction)}
                  >
                    <QuickAddActionItem action="add" />
                    <QuickAddActionItem action="child" disabled={!selection} title={selection ? undefined : 'Select an item first'} />
                    <QuickAddActionItem action="peer" disabled={!selection} title={selection ? undefined : 'Select an item first'} />
                    {itemSkills.length > 0 && <DropdownMenu.Separator className="ctx-sep" />}
                    {itemSkills.map((s) => (
                      <QuickAddActionItem key={s.name} action={`skill:${s.name}`} title={s.description} />
                    ))}
                    {onStartNewSession && (
                      <>
                        <DropdownMenu.Separator className="ctx-sep" />
                        <QuickAddActionItem action="new-session" />
                      </>
                    )}
                  </DropdownMenu.RadioGroup>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        ) : (
          <WorkIndicator spots={spot ? [spot] : []} className="noggin-quick-add-trigger">
            <button
              ref={triggerRef}
              type="button"
              className={cn('noggin-quick-add-trigger', confirmed && 'is-confirmed')}
              aria-label="Quick add"
              aria-expanded={false}
              title="Quick add item (Q)"
              onPointerDown={() => {
                previousFocusRef.current = null;
                capturePreviousFocus();
              }}
              onClick={openFlyout}
            >
              <span className="noggin-quick-add-trigger-icon" aria-hidden="true">
                <Icon name={confirmed ? 'check' : 'add'} />
              </span>
            </button>
          </WorkIndicator>
        )}
      </div>
    </div>
  );
}

/** Where an item the user is still typing goes: inside, before, or after another one. */
export type AddPlace = Pick<QuickAddOptions, 'parentKey' | 'beforeKey' | 'afterKey'>;

export interface PhantomChildInputProps extends AddPlace {
  /** Add the new item where the keys say. The row clears or closes right away; the work indicator shows it when that's slow or fails. */
  onCommit: (opts: QuickAddOptions) => Promise<{ newKey: string | null } | void>;
  /** Dismiss the phantom row without saving. */
  onCancel: () => void;
}

/** Ref for a phantom row in a plain scrolling view: its input takes focus without scrolling. */
export function scrollToPhantom(row: HTMLElement | null): void {
  row?.scrollIntoView?.({ block: 'nearest' });
}

/**
 * Inline phantom entry rendered directly inside a hierarchy, in or beside an
 * item, when the user adds one from that item's card. Nothing is persisted
 * until the user confirms; Escape or empty blur discards cleanly.
 */
export function PhantomChildInput({
  parentKey,
  beforeKey,
  afterKey,
  onCommit,
  onCancel,
}: PhantomChildInputProps) {
  const words = beforeKey || afterKey
    ? { placeholder: 'New item title…', field: 'New item title', add: 'Add item', cancel: 'Cancel adding item' }
    : { placeholder: 'New child item…', field: 'New child item title', add: 'Add child item', cancel: 'Cancel adding child' };
  const draft = useQuickAddDraft();
  const { titleRef: inputRef, reset: resetDraft, hasTitle, isEmpty } = draft;
  const [stateChoice, setStateChoice] = useState<QuickAddStateChoice>(DEFAULT_QUICK_ADD_STATE);
  const [stateMenuOpen, setStateMenuOpen] = useState(false);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const stateMenuOpenRef = useRef(false);
  stateMenuOpenRef.current = stateMenuOpen;
  const endedRef = useRef(false);
  const settlingRef = useRef(true);
  const lastAddRef = useRef<ReturnType<PhantomChildInputProps['onCommit']> | null>(null);

  const focusInput = useCallback(() => {
    if (endedRef.current) return;
    inputRef.current?.focus({ preventScroll: true });
  }, [inputRef]);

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
  }, [parentKey, beforeKey, afterKey, inputRef]);

  const cancel = useCallback((opts?: { restoreFocus?: boolean }) => {
    if (endedRef.current) return;
    endedRef.current = true;
    if (opts?.restoreFocus) restorePreviousFocus();
    onCancel();
  }, [onCancel, restorePreviousFocus]);

  const commit = (keepOpen: boolean, opts?: { restoreFocus?: boolean }) => {
    if (!hasTitle) {
      if (!isEmpty) focusInput();
      else if (!keepOpen) cancel({ restoreFocus: opts?.restoreFocus });
      return;
    }
    if (endedRef.current) return;
    const chosen = quickAddStateOptionFor(stateChoice);
    const fields: QuickAddOptions = {
      ...draft.fields,
      status: chosen.status,
      ...(chosen.paused ? { paused: true } : {}),
      parentKey,
      beforeKey,
      afterKey,
    };
    // Items added one after another go below the last one, in the order typed.
    const last = afterKey ? lastAddRef.current : null;
    lastAddRef.current = last
      ? last.catch(() => null).then((added) => onCommit({ ...fields, afterKey: added?.newKey ?? afterKey }))
      : onCommit(fields);
    if (keepOpen) {
      resetDraft();
      focusInput();
    } else {
      cancel(opts);
    }
  };

  const handleBlur = (event: ReactFocusEvent<HTMLTextAreaElement>) => {
    if (endedRef.current || stateMenuOpenRef.current) return;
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
    // A description still waiting for its title stays, so it isn't lost.
    if (hasTitle) commit(false);
    else if (isEmpty) cancel({ restoreFocus: false });
  };

  return (
    <div
      ref={shellRef}
      className={cn('noggin-phantom-child', draft.description !== null && 'has-description')}
      data-testid="noggin-phantom-child"
      data-adding-from={beforeKey ?? afterKey ?? parentKey}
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
      <ComposerInput
        ref={inputRef}
        className="noggin-phantom-child-input"
        aria-label={words.field}
        placeholder={words.placeholder}
        value={draft.title}
        onChange={draft.changeTitle}
        onLineBreak={draft.openDescription}
        onSubmit={(keepOpen) => commit(keepOpen, { restoreFocus: true })}
        onCancel={() => cancel({ restoreFocus: true })}
        onBlur={handleBlur}
      />
      <AddDescriptionButton draft={draft} className="noggin-phantom-child-btn" />
      {hasTitle && (
        <button
          type="button"
          className="noggin-phantom-child-btn is-submit"
          aria-label={words.add}
          title={`${words.add} (${composerKeysHint(draft)})`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => commit(false, { restoreFocus: true })}
        >
          <Icon name="check" />
        </button>
      )}
      <button
        type="button"
        className="noggin-phantom-child-btn"
        aria-label={words.cancel}
        title="Cancel (Esc)"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => cancel({ restoreFocus: true })}
      >
        <Icon name="close" />
      </button>
      <QuickAddDescription
        draft={draft}
        onSubmit={(keepOpen) => commit(keepOpen, { restoreFocus: true })}
        onCancel={() => cancel({ restoreFocus: true })}
        onBlur={handleBlur}
      />
    </div>
  );
}
