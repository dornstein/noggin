// Right-edge vertical tab showing all 7 item states with untinted icon buttons.
// States that currently hide items display a small grey dot in the upper-right
// corner of their button box. Hovering any state icon opens a portaled leftward
// two-section flyout (tinted state name + total count on the left; Show / Hide
// items (N) / Hide branches (N) controls + a "Hover to peek" bubble on the
// right that temporarily reveals hidden items in place while hovered).

import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import * as HoverCard from '@radix-ui/react-hover-card';
import { Icon } from '../Icon';
import { cn } from '../cn';
import {
  parseHiddenStates,
  type HiddenStateEntry,
  type StateHideMode,
  type StateVisibilityCount,
} from './collaboratorFilter';
import { isPointAimingAtRect, type Point2D } from './hoverSafeTriangle';
import { StateGlyph, STATE_NAME, type ItemState } from './StateGlyph';
import { useHoverExpandPalette } from './useHoverExpandPalette';

/** States in the canonical order their visibility controls appear in the right rail. */
export const FILTER_STATES: readonly ItemState[] = [
  'draft',
  'ready',
  'in_progress',
  'done',
  'paused',
  'waiting',
  'archived',
];

const EMPTY_COUNTS: Readonly<Record<ItemState, StateVisibilityCount>> = {
  draft: { itemCount: 0, branchCount: 0 },
  ready: { itemCount: 0, branchCount: 0 },
  in_progress: { itemCount: 0, branchCount: 0 },
  done: { itemCount: 0, branchCount: 0 },
  paused: { itemCount: 0, branchCount: 0 },
  waiting: { itemCount: 0, branchCount: 0 },
  archived: { itemCount: 0, branchCount: 0 },
};

const CLOSE_GRACE_MS = 140;
const AIM_BREAK_MS = 320;
const AIM_CONE_PAD_PX = 20;

export interface StateVisibilityRailProps {
  /** Persisted hidden-state entries (`'done'`, `'paused:branch'`, etc.). */
  hiddenStates: readonly HiddenStateEntry[];
  /** Update the persisted hidden-state entries. */
  onHiddenStatesChange: (next: HiddenStateEntry[]) => void;
  /** Per-state canonical item and branch counts across the whole noggin. */
  stateCounts?: Readonly<Record<ItemState, StateVisibilityCount>>;
  /** Called while hovering a hidden state icon (or `null` on unhover / explicit mode click). */
  onPeekStateChange?: (state: ItemState | null) => void;
  /** Normalize/apply a state hide mode change. */
  setMode: (current: readonly HiddenStateEntry[], state: ItemState, mode: StateHideMode) => HiddenStateEntry[];
  /** Surface styling: `'rail'` attaches as a right-edge tab; `'island'` floats as a rounded pill. */
  variant?: 'rail' | 'island';
}

function StateVisibilityIsland({
  hiddenStates,
  onHiddenStatesChange,
  stateCounts = EMPTY_COUNTS,
  onPeekStateChange,
  setMode,
}: Omit<StateVisibilityRailProps, 'variant'>) {
  const { hiddenItems, hiddenBranches } = parseHiddenStates(hiddenStates);
  const [peekingState, setPeekingState] = useState<ItemState | null>(null);

  const clearPeek = useCallback(() => {
    setPeekingState(null);
    onPeekStateChange?.(null);
  }, [onPeekStateChange]);

  const { expanded, collapseNow, containerProps } = useHoverExpandPalette({
    onCollapse: clearPeek,
  });

  return (
    <div
      className={cn(
        'noggin-island',
        'noggin-island--vertical',
        'noggin-palette',
        'noggin-palette--right',
        'noggin-state-rail',
        'noggin-state-rail--island',
        expanded && 'is-expanded',
      )}
      data-expanded={expanded ? 'true' : undefined}
      role="group"
      aria-label="State visibility"
      data-rail="right"
      onMouseEnter={containerProps.onMouseEnter}
      onMouseLeave={() => {
        clearPeek();
        containerProps.onMouseLeave();
      }}
      onFocus={containerProps.onFocus}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          clearPeek();
        }
        containerProps.onBlur(event);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && expanded) {
          event.stopPropagation();
          event.preventDefault();
          collapseNow();
          (document.activeElement as HTMLElement | null)?.blur?.();
        }
      }}
    >
      {FILTER_STATES.map((state) => {
        const mode: StateHideMode = hiddenBranches.has(state)
          ? 'branch'
          : hiddenItems.has(state)
            ? 'item'
            : 'show';
        const counts = stateCounts[state] ?? { itemCount: 0, branchCount: 0 };
        const isHiding = mode !== 'show';
        const hiddenCount = mode === 'branch'
          ? counts.branchCount
          : mode === 'item'
            ? counts.itemCount
            : 0;
        const hasHiddenItems = hiddenCount > 0;
        const stateName = STATE_NAME[state];
        const stateLower = stateName.toLowerCase();

        const ariaLabel = hasHiddenItems
          ? `${stateName} (${hiddenCount} hidden)`
          : isHiding
            ? `${stateName} (hidden)`
            : stateName;

        const handlePickMode = (nextMode: StateHideMode) => {
          onHiddenStatesChange(setMode(hiddenStates, state, nextMode));
          clearPeek();
        };

        return (
          <div
            key={state}
            className={cn(
              'noggin-state-island-row',
              isHiding && 'is-hiding',
              counts.itemCount === 0 && 'is-zero',
            )}
            data-state-row={state}
            data-hide-mode={mode}
          >
            <div className="noggin-state-island-details">
              <div className="noggin-state-island-details-inner">
                <span className="noggin-state-island-name">{stateName}</span>
                <span className="noggin-state-island-count">{counts.itemCount}</span>
                <div
                  className="noggin-state-island-seg"
                  role="radiogroup"
                  aria-label={`Hide ${stateName}`}
                >
                  {([
                    { value: 'show', label: 'Show', aria: `Show ${stateLower} items`, title: `Show ${stateLower} items` },
                    {
                      value: 'item',
                      label: 'Hide',
                      aria: `Hide items (${counts.itemCount})`,
                      title: `Hide ${stateLower} items (${counts.itemCount})`,
                    },
                    {
                      value: 'branch',
                      label: 'Branch',
                      aria: `Hide branches (${counts.branchCount})`,
                      title: `Hide ${stateLower} items and descendants (${counts.branchCount})`,
                    },
                  ] as const).map((opt) => {
                    const active = mode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        tabIndex={expanded ? 0 : -1}
                        aria-checked={active}
                        aria-label={opt.aria}
                        className={cn('noggin-state-island-opt', active && 'is-active')}
                        title={opt.title}
                        onClick={(event) => {
                          handlePickMode(opt.value);
                          if (event.detail > 0) event.currentTarget.blur();
                        }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <span className="noggin-state-island-peek-slot">
                  {hasHiddenItems && (
                    <button
                      type="button"
                      tabIndex={expanded ? 0 : -1}
                      className={cn('noggin-state-island-peek', peekingState === state && 'is-peeking')}
                      data-state-peek={state}
                      aria-label={`Hover to peek ${stateLower}`}
                      title={`Hover to peek ${stateLower} (${hiddenCount} hidden)`}
                      onMouseEnter={() => {
                        setPeekingState(state);
                        onPeekStateChange?.(state);
                      }}
                      onMouseLeave={() => {
                        setPeekingState((prev) => (prev === state ? null : prev));
                        onPeekStateChange?.(null);
                      }}
                      onFocus={() => {
                        setPeekingState(state);
                        onPeekStateChange?.(state);
                      }}
                      onBlur={() => {
                        setPeekingState((prev) => (prev === state ? null : prev));
                        onPeekStateChange?.(null);
                      }}
                      onClick={(event) => {
                        event.preventDefault();
                        if (event.detail > 0) event.currentTarget.blur();
                      }}
                    >
                      <Icon name="eye" />
                    </button>
                  )}
                </span>
              </div>
            </div>
            <button
              type="button"
              className={cn(
                'noggin-state-rail-btn',
                isHiding && 'is-hiding',
                hasHiddenItems && 'has-hidden',
              )}
              data-state-filter={state}
              data-hide-mode={mode}
              data-has-hidden={hasHiddenItems ? 'true' : undefined}
              aria-label={ariaLabel}
              onClick={(event) => {
                handlePickMode(mode === 'show' ? 'item' : 'show');
                if (event.detail > 0) event.currentTarget.blur();
              }}
            >
              <span className={cn('noggin-state', state)}>
                <StateGlyph state={state} size={13} />
              </span>
              {hasHiddenItems && (
                <span className="noggin-state-rail-dot" aria-hidden="true" />
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function StateVisibilityRail({
  hiddenStates,
  onHiddenStatesChange,
  stateCounts = EMPTY_COUNTS,
  onPeekStateChange,
  setMode,
  variant = 'rail',
}: StateVisibilityRailProps) {
  if (variant === 'island') {
    return (
      <StateVisibilityIsland
        hiddenStates={hiddenStates}
        onHiddenStatesChange={onHiddenStatesChange}
        stateCounts={stateCounts}
        onPeekStateChange={onPeekStateChange}
        setMode={setMode}
      />
    );
  }
  return (
    <StateVisibilityRailPopover
      hiddenStates={hiddenStates}
      onHiddenStatesChange={onHiddenStatesChange}
      stateCounts={stateCounts}
      onPeekStateChange={onPeekStateChange}
      setMode={setMode}
    />
  );
}

function StateVisibilityRailPopover({
  hiddenStates,
  onHiddenStatesChange,
  stateCounts = EMPTY_COUNTS,
  onPeekStateChange,
  setMode,
}: Omit<StateVisibilityRailProps, 'variant'>) {
  const { hiddenItems, hiddenBranches } = parseHiddenStates(hiddenStates);
  const [openState, setOpenState] = useState<ItemState | null>(null);
  const [peekingState, setPeekingState] = useState<ItemState | null>(null);
  const openStateRef = useRef<ItemState | null>(null);
  openStateRef.current = openState;

  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aimBreakTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeFlyoutElRef = useRef<HTMLDivElement | null>(null);
  const aimOriginRef = useRef<Point2D | null>(null);
  const lastPointerRef = useRef<Point2D | null>(null);
  const pendingStateRef = useRef<ItemState | null>(null);
  const pointerInFlyoutRef = useRef(false);
  const pointerInTriggerRef = useRef<ItemState | null>(null);

  const clearTimers = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (aimBreakTimerRef.current !== null) {
      clearTimeout(aimBreakTimerRef.current);
      aimBreakTimerRef.current = null;
    }
  }, []);

  const closeNow = useCallback(() => {
    clearTimers();
    aimOriginRef.current = null;
    pendingStateRef.current = null;
    pointerInFlyoutRef.current = false;
    pointerInTriggerRef.current = null;
    setOpenState(null);
    setPeekingState(null);
    onPeekStateChange?.(null);
  }, [clearTimers, onPeekStateChange]);

  const openForState = useCallback((state: ItemState) => {
    clearTimers();
    pendingStateRef.current = null;
    setOpenState(state);
    setPeekingState(null);
    onPeekStateChange?.(null);
  }, [clearTimers, onPeekStateChange]);

  const isAimingAtActiveFlyout = useCallback((point: Point2D | null): boolean => {
    if (!openStateRef.current) return false;
    if (pointerInFlyoutRef.current) return true;
    const flyoutEl = activeFlyoutElRef.current;
    const origin = aimOriginRef.current;
    if (!flyoutEl || !origin || !point) return false;
    const rect = flyoutEl.getBoundingClientRect();
    return isPointAimingAtRect(point, origin, rect, 'left', AIM_CONE_PAD_PX);
  }, []);

  const scheduleClose = useCallback((delayMs = CLOSE_GRACE_MS) => {
    if (closeTimerRef.current !== null) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      if (pointerInFlyoutRef.current || pointerInTriggerRef.current === openStateRef.current) return;
      closeNow();
    }, delayMs);
  }, [closeNow]);

  const scheduleAimBreak = useCallback(() => {
    if (aimBreakTimerRef.current !== null) clearTimeout(aimBreakTimerRef.current);
    aimBreakTimerRef.current = setTimeout(() => {
      aimBreakTimerRef.current = null;
      if (pointerInFlyoutRef.current) return;
      const next = pendingStateRef.current;
      aimOriginRef.current = null;
      pendingStateRef.current = null;
      if (next) openForState(next);
      else if (pointerInTriggerRef.current !== openStateRef.current) closeNow();
    }, AIM_BREAK_MS);
  }, [openForState, closeNow]);

  // While a flyout is open, track pointer movement so moving diagonally through
  // the safe-triangle aim cone keeps the active flyout alive until the pointer
  // reaches it (or breaks out cleanly once the user heads elsewhere).
  useEffect(() => {
    if (!openState) return;
    const handleMove = (event: PointerEvent | MouseEvent) => {
      const pt: Point2D = { x: event.clientX, y: event.clientY };
      lastPointerRef.current = pt;
      if (pointerInFlyoutRef.current) return;
      if (pointerInTriggerRef.current === openStateRef.current) {
        aimOriginRef.current = pt;
        return;
      }
      if (isAimingAtActiveFlyout(pt)) {
        if (closeTimerRef.current !== null) {
          clearTimeout(closeTimerRef.current);
          closeTimerRef.current = null;
        }
        scheduleAimBreak();
      } else if (aimOriginRef.current) {
        if (aimBreakTimerRef.current !== null) {
          clearTimeout(aimBreakTimerRef.current);
          aimBreakTimerRef.current = null;
        }
        const next = pendingStateRef.current;
        aimOriginRef.current = null;
        pendingStateRef.current = null;
        if (next) openForState(next);
        else scheduleClose(CLOSE_GRACE_MS);
      }
    };
    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('mousemove', handleMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('mousemove', handleMove);
    };
  }, [openState, isAimingAtActiveFlyout, scheduleAimBreak, openForState, scheduleClose]);

  useEffect(() => clearTimers, [clearTimers]);

  const handleTriggerEnter = (state: ItemState, event: ReactMouseEvent<HTMLButtonElement>) => {
    pointerInFlyoutRef.current = false;
    pointerInTriggerRef.current = state;
    const pt: Point2D | null = event.clientX !== 0 || event.clientY !== 0
      ? { x: event.clientX, y: event.clientY }
      : lastPointerRef.current;
    if (pt) lastPointerRef.current = pt;

    if (openStateRef.current && openStateRef.current !== state && isAimingAtActiveFlyout(pt)) {
      pendingStateRef.current = state;
      scheduleAimBreak();
      return;
    }

    if (pt) aimOriginRef.current = pt;
    openForState(state);
  };

  const handleTriggerMove = (state: ItemState, event: ReactMouseEvent<HTMLButtonElement>) => {
    const pt: Point2D = { x: event.clientX, y: event.clientY };
    lastPointerRef.current = pt;
    if (openStateRef.current === state) {
      aimOriginRef.current = pt;
    }
  };

  const handleTriggerLeave = (state: ItemState, event: ReactMouseEvent<HTMLButtonElement>) => {
    if (pointerInTriggerRef.current === state) pointerInTriggerRef.current = null;
    if (pendingStateRef.current === state) pendingStateRef.current = null;
    if (openStateRef.current !== state) return;

    const pt: Point2D | null = event.clientX !== 0 || event.clientY !== 0
      ? { x: event.clientX, y: event.clientY }
      : lastPointerRef.current;
    if (pt && !aimOriginRef.current) aimOriginRef.current = pt;

    if (isAimingAtActiveFlyout(pt)) {
      scheduleAimBreak();
      return;
    }
    scheduleClose(CLOSE_GRACE_MS);
  };

  return (
    <div
      className="noggin-tree-toolbar-tab noggin-tree-side-rail noggin-state-rail"
      role="group"
      aria-label="State visibility"
      data-rail="right"
    >
      {FILTER_STATES.map((state) => {
        const mode: StateHideMode = hiddenBranches.has(state)
          ? 'branch'
          : hiddenItems.has(state)
            ? 'item'
            : 'show';
        const counts = stateCounts[state] ?? { itemCount: 0, branchCount: 0 };
        const isHiding = mode !== 'show';
        const hiddenCount = mode === 'branch'
          ? counts.branchCount
          : mode === 'item'
            ? counts.itemCount
            : 0;
        const hasHiddenItems = hiddenCount > 0;
        const stateName = STATE_NAME[state];
        const stateLower = stateName.toLowerCase();
        const isOpen = openState === state;

        const ariaLabel = hasHiddenItems
          ? `${stateName} (${hiddenCount} hidden)`
          : isHiding
            ? `${stateName} (hidden)`
            : stateName;

        const handlePickMode = (nextMode: StateHideMode) => {
          onHiddenStatesChange(setMode(hiddenStates, state, nextMode));
          setPeekingState(null);
          onPeekStateChange?.(null);
        };

        return (
          <HoverCard.Root
            key={state}
            open={isOpen}
            openDelay={0}
            closeDelay={0}
          >
            <HoverCard.Trigger asChild>
              <button
                type="button"
                className={cn(
                  'noggin-state-rail-btn',
                  isHiding && 'is-hiding',
                  hasHiddenItems && 'has-hidden',
                  isOpen && 'is-open',
                )}
                data-state-filter={state}
                data-hide-mode={mode}
                data-has-hidden={hasHiddenItems ? 'true' : undefined}
                aria-label={ariaLabel}
                onMouseEnter={(event) => handleTriggerEnter(state, event)}
                onMouseMove={(event) => handleTriggerMove(state, event)}
                onMouseLeave={(event) => handleTriggerLeave(state, event)}
                onFocus={() => {
                  pointerInTriggerRef.current = state;
                  openForState(state);
                }}
                onBlur={(event) => {
                  if (pointerInTriggerRef.current === state) pointerInTriggerRef.current = null;
                  const next = event.relatedTarget as HTMLElement | null;
                  if (next?.closest(`[data-state-flyout="${state}"]`)) return;
                  scheduleClose(CLOSE_GRACE_MS);
                }}
                onClick={() => handlePickMode(mode === 'show' ? 'item' : 'show')}
              >
                <span className={cn('noggin-state', state)}>
                  <StateGlyph state={state} size={13} />
                </span>
                {hasHiddenItems && (
                  <span className="noggin-state-rail-dot" aria-hidden="true" />
                )}
              </button>
            </HoverCard.Trigger>
            <HoverCard.Portal>
              <HoverCard.Content
                className="noggin-state-flyout-shell"
                side="left"
                align="center"
                sideOffset={0}
                collisionPadding={8}
                onMouseEnter={() => {
                  pointerInFlyoutRef.current = true;
                  aimOriginRef.current = null;
                  clearTimers();
                  pendingStateRef.current = null;
                }}
                onMouseLeave={() => {
                  pointerInFlyoutRef.current = false;
                  aimOriginRef.current = null;
                  scheduleClose(CLOSE_GRACE_MS);
                }}
                onEscapeKeyDown={() => closeNow()}
                onPointerDownOutside={() => closeNow()}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    closeNow();
                  }
                }}
              >
                <div
                  ref={isOpen ? (el) => { activeFlyoutElRef.current = el; } : undefined}
                  className={cn('noggin-state-flyout', `noggin-state-flyout--${state}`)}
                  data-state-flyout={state}
                >
                  <div className="noggin-state-flyout-header">
                    <span className={cn('noggin-state', state)} aria-hidden="true">
                      <StateGlyph state={state} size={13} />
                    </span>
                    <span className="noggin-state-flyout-name">{stateName}</span>
                    <span className="noggin-state-flyout-total">{counts.itemCount}</span>
                  </div>
                  <div className="noggin-state-flyout-body">
                    <div
                      className="noggin-state-flyout-seg"
                      role="radiogroup"
                      aria-label={`Hide ${stateName}`}
                    >
                      {([
                        { value: 'show', label: 'Show', title: `Show ${stateLower} items` },
                        {
                          value: 'item',
                          label: `Hide items (${counts.itemCount})`,
                          title: `Hide ${stateLower} items`,
                        },
                        {
                          value: 'branch',
                          label: `Hide branches (${counts.branchCount})`,
                          title: `Hide ${stateLower} items and their descendants`,
                        },
                      ] as const).map((opt) => {
                        const active = mode === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={cn(
                              'noggin-state-flyout-opt',
                              active && 'is-active',
                            )}
                            title={opt.title}
                            onClick={() => handlePickMode(opt.value)}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    {hasHiddenItems && (
                      <span
                        className={cn('noggin-state-flyout-peek', peekingState === state && 'is-peeking')}
                        data-state-peek={state}
                        role="button"
                        tabIndex={0}
                        aria-label={`Hover to peek ${stateLower}`}
                        onMouseEnter={() => {
                          setPeekingState(state);
                          onPeekStateChange?.(state);
                        }}
                        onMouseLeave={() => {
                          setPeekingState((prev) => (prev === state ? null : prev));
                          onPeekStateChange?.(null);
                        }}
                        onFocus={() => {
                          setPeekingState(state);
                          onPeekStateChange?.(state);
                        }}
                        onBlur={() => {
                          setPeekingState((prev) => (prev === state ? null : prev));
                          onPeekStateChange?.(null);
                        }}
                      >
                        <Icon name="eye" />
                        <span>Hover to peek</span>
                      </span>
                    )}
                  </div>
                </div>
              </HoverCard.Content>
            </HoverCard.Portal>
          </HoverCard.Root>
        );
      })}
    </div>
  );
}
