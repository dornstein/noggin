// Internal context-menu chrome.
//
// Three components live here, all consumed only by NogginTree /
// NogginDetails; nothing in this file is part of @noggin/ui's public
// surface.
//
//   - `TreeRowContextMenu` (default) — Radix-backed right-click menu
//     wrapping a tree row. Used when the host did NOT pass a
//     `renderContextMenu` override on NogginTree.
//
//   - `DetailsActionsMenu` (default) — Radix DropdownMenu for the
//     details-pane kebab button. Used when the host did NOT pass a
//     `renderContextMenu` override on NogginDetails.
//
//   - `TreeContextMenuView` (override path) — the legacy hand-rolled
//     popup. Kept so the `renderContextMenu` override contract
//     (`{ position, entries, onClose }`) still has a primitive a host
//     can mount if it doesn't want to bring its own popup.
//
// Why two code paths? Radix's context-menu / dropdown-menu primitives
// own their own open/close state and anchor placement — the natural
// path is to wrap each row in `<ContextMenu.Root>` and let Radix
// handle right-click, position, focus management, ARIA, and keyboard
// nav. That's the default. When a host wants to render something
// platform-specific (a real VS Code menu, a mobile sheet, etc.), the
// imperative API gives them position + items and gets out of the
// way; we mount `TreeContextMenuView` for that flow if they want our
// chrome, but they're free to render whatever.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import * as ContextMenuPrimitive from '@radix-ui/react-context-menu';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { useSkillExecution } from '../NogginSkillsProvider';
import { useNogginPaneTools } from './paneToolsContext';
import { setMenuGroupPinned, useMenuGroupPinned } from './menuPinStore';
import {
  isSkillModeAvailable,
  resolveEffectiveSkillMode,
  SKILL_MODE_META,
  SKILL_MODE_ORDER,
} from './skillMenu';
import type { NogginSkillRunMode, TreeContextMenuEntry, TreeContextMenuRenderProps } from '../types';

type MenuPrimitive = typeof ContextMenuPrimitive | typeof DropdownMenuPrimitive;

// Only drop flyouts in genuinely ultra-narrow panes where a flyout would
// completely cover the root menu. At normal side-panel widths (>= 340px),
// Radix Popper flips left/right and clamps via collisionPadding.
const MIN_FLYOUT_VIEWPORT_WIDTH_PX = 340;
const FLYOUT_SWITCH_DELAY_MS = 75;
const FLYOUT_LEAVE_DELAY_MS = 180;

function measureCanFlyout(): boolean {
  if (typeof window === 'undefined') return true;
  const vw = window.innerWidth;
  if (vw <= 0) return true;
  return vw >= MIN_FLYOUT_VIEWPORT_WIDTH_PX;
}

interface MenuSurfaceContextValue {
  readonly primitive: MenuPrimitive;
  readonly canFlyout: boolean;
  readonly closeOnSelect: boolean;
  readonly reserveCheckColumn: boolean;
  readonly ephemeralExpanded: ReadonlySet<string>;
  readonly toggleEphemeral: (key: string) => void;
}

const MenuSurfaceContext = createContext<MenuSurfaceContextValue | null>(null);

/** Per-level flyout coordinator so at most ONE sibling submenu can ever be open at a time. */
interface SubmenuLevelContextValue {
  readonly openKey: string | null;
  readonly openImmediate: (key: string) => void;
  readonly scheduleOpen: (key: string) => void;
  readonly closeKey: (key: string) => void;
  readonly scheduleClose: () => void;
  readonly cancelTimers: () => void;
}

const SubmenuLevelContext = createContext<SubmenuLevelContextValue | null>(null);

/**
 * Shared Radix menu-entries renderer supporting both `ContextMenu` and
 * `DropdownMenu`, including foldable submenus (hover flyout + pin inline +
 * automatic inline folding in ultra-narrow viewports).
 */
export function MenuEntries({
  entries,
  primitive = DropdownMenuPrimitive,
  closeOnSelect = false,
  reserveCheckColumn = false,
}: {
  entries: readonly TreeContextMenuEntry[];
  primitive?: MenuPrimitive;
  closeOnSelect?: boolean;
  reserveCheckColumn?: boolean;
  /** @deprecated No longer needed — viewport width drives narrow fallback directly. */
  menuRef?: RefObject<HTMLElement | null>;
}) {
  const [canFlyout, setCanFlyout] = useState<boolean>(() => measureCanFlyout());
  const [ephemeralExpanded, setEphemeralExpanded] = useState<ReadonlySet<string>>(() => new Set());

  useLayoutEffect(() => {
    const update = () => { setCanFlyout(measureCanFlyout()); };
    update();
    window.addEventListener('resize', update);
    return () => { window.removeEventListener('resize', update); };
  }, []);

  const toggleEphemeral = useCallback((key: string) => {
    setEphemeralExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const ctx = useMemo<MenuSurfaceContextValue>(() => ({
    primitive,
    canFlyout,
    closeOnSelect,
    reserveCheckColumn,
    ephemeralExpanded,
    toggleEphemeral,
  }), [
    primitive,
    canFlyout,
    closeOnSelect,
    reserveCheckColumn,
    ephemeralExpanded,
    toggleEphemeral,
  ]);

  return (
    <MenuSurfaceContext.Provider value={ctx}>
      <MenuEntryList entries={entries} reserveCheckColumn={reserveCheckColumn} />
    </MenuSurfaceContext.Provider>
  );
}

// ── Radix-backed default: tree-row right-click ─────────────────────────

/**
 * Wraps a single tree row. The row's children act as the trigger; the
 * popup is mounted lazily by Radix when the user right-clicks.
 *
 * The `entries` array is recomputed lazily via the `buildEntries`
 * callback on every open, so we don't pay the cost of building every
 * row's menu items on every render.
 */
export function TreeRowContextMenu({ buildEntries, onOpen, children }: {
  buildEntries: () => readonly TreeContextMenuEntry[];
  /** Called the first moment the user opens this row's menu. Hosts use
   *  this to also push the row into selection. */
  onOpen: () => void;
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  return (
    <ContextMenuPrimitive.Root
      modal={false}
      onOpenChange={(open) => { if (open) onOpen(); }}
    >
      <ContextMenuPrimitive.Trigger asChild>
        {children}
      </ContextMenuPrimitive.Trigger>
      <ContextMenuPrimitive.Portal>
        <ContextMenuPrimitive.Content
          ref={menuRef}
          className="ctx-menu"
          collisionPadding={8}
          // If picking a menu item opened an inline rename input, don't let
          // Radix restore focus back to the trigger row (which would blur and
          // immediately exit rename mode).
          onCloseAutoFocus={(e) => {
            if (document.querySelector('.noggin-row-rename, .noggin-details-title-edit')) {
              e.preventDefault();
            }
          }}
          // Stop arrow / Home / End / character keys from bubbling out
          // of the menu into ancestors. react-arborist (the tree's
          // virtualizer) listens for the same keys to drive tree
          // navigation; without this, opening the menu and pressing
          // ArrowDown moves the tree's selection AND dismisses the
          // menu instead of moving to the next menu item.
          onKeyDown={(e) => { e.stopPropagation(); }}
        >
          <MenuEntries entries={buildEntries()} primitive={ContextMenuPrimitive} menuRef={menuRef} />
        </ContextMenuPrimitive.Content>
      </ContextMenuPrimitive.Portal>
    </ContextMenuPrimitive.Root>
  );
}

// ── Radix-backed default: details-pane kebab ───────────────────────────

/**
 * The actions-button on NogginDetails. Trigger is the kebab button
 * itself; Radix anchors the popup to that button automatically and
 * handles dismiss / keyboard nav.
 */
export function DetailsActionsMenu({ buildEntries, triggerProps }: {
  buildEntries: () => readonly TreeContextMenuEntry[];
  triggerProps?: { title?: string; ariaLabel?: string };
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  return (
    <DropdownMenuPrimitive.Root>
      <DropdownMenuPrimitive.Trigger
        type="button"
        className="noggin-details-iconbtn noggin-details-menu-btn"
        title={triggerProps?.title ?? 'Actions'}
        aria-label={triggerProps?.ariaLabel ?? 'Item actions'}
      >
        <Icon name="kebab-vertical" />
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          ref={menuRef}
          className="ctx-menu"
          align="end"
          sideOffset={2}
          collisionPadding={8}
          onCloseAutoFocus={(e) => {
            if (document.querySelector('.noggin-row-rename, .noggin-details-title-edit')) {
              e.preventDefault();
            }
          }}
          // See TreeRowContextMenu.
          onKeyDown={(e) => { e.stopPropagation(); }}
        >
          <MenuEntries entries={buildEntries()} primitive={DropdownMenuPrimitive} menuRef={menuRef} />
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}

/**
 * Generic dropdown-trigger Radix wrapper. Hosts that want the same
 * popup chrome the rest of the app uses pass a custom `trigger`
 * (any focusable element) and a `buildEntries` callback. The result
 * is a click-to-open menu anchored to that trigger.
 *
 * Distinct from `DetailsActionsMenu` because that one hard-codes
 * the kebab button shape; this one lets the host bring its own
 * trigger (an icon button in the sidebar, a header chip, etc.).
 */
export function DropdownActionsMenu({
  buildEntries,
  trigger,
  align = 'end',
  side,
  sideOffset = 4,
  closeOnSelect = false,
  reserveCheckColumn = false,
  className,
}: {
  buildEntries: () => readonly TreeContextMenuEntry[];
  /** The trigger element. Use `asChild`-shaped JSX (a single element
   *  the menu can attach event handlers + ARIA to). Wrap an icon
   *  button here. */
  trigger: ReactNode;
  /** Radix `align` for the popup. Default `'end'` (right edge of the
   *  trigger). Pass `'start'` to anchor at the left edge instead. */
  align?: 'start' | 'center' | 'end';
  /** Optional Radix `side` for the popup. */
  side?: 'top' | 'right' | 'bottom' | 'left';
  /** Distance from the trigger in CSS pixels. Default `4`. */
  sideOffset?: number;
  /** Close the menu when a checkbox or radio entry is picked. By
   *  default they keep it open so several can be changed at once. */
  closeOnSelect?: boolean;
  /** Reserve a leading checkmark column on non-toggle rows so icons align with checkboxes. */
  reserveCheckColumn?: boolean;
  /** Optional extra CSS class on the menu popup. */
  className?: string;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  return (
    <DropdownMenuPrimitive.Root>
      <DropdownMenuPrimitive.Trigger asChild>
        {trigger}
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          ref={menuRef}
          className={cn('ctx-menu', className)}
          side={side}
          align={align}
          sideOffset={sideOffset}
          collisionPadding={8}
          onCloseAutoFocus={(e) => {
            if (document.querySelector('.noggin-row-rename, .noggin-details-title-edit')) {
              e.preventDefault();
            }
          }}
          onKeyDown={(e) => { e.stopPropagation(); }}
        >
          <MenuEntries
            entries={buildEntries()}
            primitive={DropdownMenuPrimitive}
            closeOnSelect={closeOnSelect}
            reserveCheckColumn={reserveCheckColumn}
            menuRef={menuRef}
          />
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}

// ── Shared entry list & foldable submenu implementation ────────────────

function isInteractiveEntry(entry: TreeContextMenuEntry): boolean {
  return entry.kind === 'item'
    || entry.kind === 'checkbox'
    || entry.kind === 'radio'
    || entry.kind === 'submenu'
    || entry.kind === 'skill-split';
}

function isEntryDisabled(entry: TreeContextMenuEntry): boolean {
  if (entry.kind === 'item' || entry.kind === 'checkbox' || entry.kind === 'radio') {
    return Boolean(entry.disabled);
  }
  if (entry.kind === 'submenu') {
    if (entry.disabled) return true;
    const interactive = entry.entries.filter(isInteractiveEntry);
    return interactive.length > 0 && interactive.every(isEntryDisabled);
  }
  return false;
}

function MenuEntryList({
  entries,
  reserveCheckColumn,
}: {
  entries: readonly TreeContextMenuEntry[];
  reserveCheckColumn: boolean;
}) {
  const ctx = useContext(MenuSurfaceContext)!;
  const [openKey, setOpenKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const cancelTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => cancelTimers, [cancelTimers]);

  useEffect(() => {
    if (!ctx.canFlyout) {
      cancelTimers();
      setOpenKey(null);
    }
  }, [ctx.canFlyout, cancelTimers]);

  const openImmediate = useCallback((key: string) => {
    cancelTimers();
    setOpenKey(key);
  }, [cancelTimers]);

  const scheduleOpen = useCallback((key: string) => {
    cancelTimers();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setOpenKey(key);
    }, FLYOUT_SWITCH_DELAY_MS);
  }, [cancelTimers]);

  const closeKey = useCallback((key: string) => {
    setOpenKey((cur) => (cur === key ? null : cur));
  }, []);

  const scheduleClose = useCallback(() => {
    cancelTimers();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setOpenKey(null);
    }, FLYOUT_LEAVE_DELAY_MS);
  }, [cancelTimers]);

  const level = useMemo<SubmenuLevelContextValue>(() => ({
    openKey,
    openImmediate,
    scheduleOpen,
    closeKey,
    scheduleClose,
    cancelTimers,
  }), [openKey, openImmediate, scheduleOpen, closeKey, scheduleClose, cancelTimers]);

  return (
    <SubmenuLevelContext.Provider value={level}>
      {entries.map((entry, idx) => (
        <MenuEntryNode
          key={entry.key}
          entry={entry}
          idx={idx}
          arr={entries}
          ctx={ctx}
          level={level}
          reserveCheckColumn={reserveCheckColumn}
        />
      ))}
    </SubmenuLevelContext.Provider>
  );
}

function MenuEntryNode({
  entry,
  idx,
  arr,
  ctx,
  level,
  reserveCheckColumn,
}: {
  entry: TreeContextMenuEntry;
  idx: number;
  arr: readonly TreeContextMenuEntry[];
  ctx: MenuSurfaceContextValue;
  level: SubmenuLevelContextValue;
  reserveCheckColumn: boolean;
}) {
  const { primitive, closeOnSelect } = ctx;
  const keepOpen = closeOnSelect ? undefined : (e: Event) => e.preventDefault();
  const onHoverPlainItem = level.openKey !== null
    ? () => { level.scheduleClose(); }
    : undefined;

  if (entry.kind === 'separator') {
    return <primitive.Separator className="ctx-sep" />;
  }
  if (entry.kind === 'header') {
    return <div className="ctx-header" role="presentation">{entry.label}</div>;
  }
  if (entry.kind === 'checkbox') {
    return (
      <primitive.CheckboxItem
        className={cn('ctx-item', 'ctx-item-toggle', entry.disabled && 'disabled')}
        disabled={entry.disabled}
        title={entry.title}
        checked={entry.checked}
        onPointerEnter={onHoverPlainItem}
        onCheckedChange={(next) => entry.onCheckedChange(next === true)}
        onSelect={keepOpen}
      >
        <ToggleBody label={entry.label} icon={entry.icon} shortcut={entry.shortcut} />
      </primitive.CheckboxItem>
    );
  }
  if (entry.kind === 'radio') {
    // Radix's RadioGroup wraps a contiguous block of radios sharing `groupKey`.
    const isFirstInGroup = idx === 0
      || arr[idx - 1]!.kind !== 'radio'
      || (arr[idx - 1] as { groupKey: string }).groupKey !== entry.groupKey;
    if (!isFirstInGroup) return null;
    const groupEntries: Extract<TreeContextMenuEntry, { kind: 'radio' }>[] = [];
    for (let i = idx; i < arr.length; i++) {
      const e = arr[i]!;
      if (e.kind !== 'radio' || e.groupKey !== entry.groupKey) break;
      groupEntries.push(e);
    }
    return (
      <primitive.RadioGroup
        value={entry.groupValue}
        onValueChange={(v) => entry.onSelectValue(v)}
      >
        {groupEntries.map((g) => (
          <primitive.RadioItem
            key={g.key}
            value={g.value}
            className={cn(
              'ctx-item',
              'ctx-item-toggle',
              g.description && 'noggin-view-menu-item',
              g.disabled && 'disabled',
            )}
            aria-label={g.description ? g.label : undefined}
            disabled={g.disabled}
            onPointerEnter={onHoverPlainItem}
            onSelect={keepOpen}
          >
            <ToggleBody label={g.label} icon={g.icon} description={g.description} />
          </primitive.RadioItem>
        ))}
      </primitive.RadioGroup>
    );
  }
  if (entry.kind === 'skill-split') {
    return <SkillSplitMenuRow entry={entry} primitive={primitive} />;
  }
  if (entry.kind === 'submenu') {
    return (
      <FoldableSubmenu
        entry={entry}
        ctx={ctx}
        level={level}
        reserveCheckColumn={reserveCheckColumn}
      />
    );
  }
  return (
    <primitive.Item
      className={cn(
        'ctx-item',
        entry.description && 'noggin-skill-menu-item',
        entry.danger && 'danger',
        entry.disabled && 'disabled',
      )}
      disabled={entry.disabled}
      title={entry.title}
      onPointerEnter={onHoverPlainItem}
      onSelect={(e) => {
        if (entry.disabled) { e.preventDefault(); return; }
        entry.onClick();
      }}
    >
      {reserveCheckColumn && <span className="ctx-icon" aria-hidden="true" />}
      <ItemBody entry={entry} />
    </primitive.Item>
  );
}

/**
 * Reusable foldable submenu primitive:
 * - Standard viewport: hover opens a single coordinated Radix flyout (`Sub`);
 *   clicking the outline pin (or the group row) pins the section inline, and
 *   clicking the filled pin unpins it and pops the flyout back open in place.
 * - Ultra-narrow viewport (< 340px): automatically folds inline on click
 *   (ephemeral per open; pin button hidden).
 * - All-disabled group: collapses cleanly into one disabled row.
 */
function FoldableSubmenu({
  entry,
  ctx,
  level,
  reserveCheckColumn,
}: {
  entry: Extract<TreeContextMenuEntry, { kind: 'submenu' }>;
  ctx: MenuSurfaceContextValue;
  level: SubmenuLevelContextValue;
  reserveCheckColumn: boolean;
}) {
  const { primitive, canFlyout } = ctx;
  const pinId = entry.pinId ?? entry.key;
  const isPinned = useMenuGroupPinned(pinId);
  const effectiveDisabled = isEntryDisabled(entry);

  const isExpanded = !effectiveDisabled && (
    canFlyout ? isPinned : ctx.ephemeralExpanded.has(entry.key)
  );
  const isFlyoutOpen = canFlyout && !isExpanded && level.openKey === entry.key;

  useEffect(() => {
    if (isExpanded && level.openKey === entry.key) {
      level.closeKey(entry.key);
    }
  }, [isExpanded, level, entry.key]);

  if (effectiveDisabled) {
    return (
      <primitive.Item
        className="ctx-item ctx-group-head disabled"
        disabled
        title={entry.title}
        onPointerEnter={level.openKey !== null ? () => { level.scheduleClose(); } : undefined}
        onSelect={(e) => e.preventDefault()}
      >
        {reserveCheckColumn && <span className="ctx-icon" aria-hidden="true" />}
        <span className="ctx-icon" aria-hidden="true">
          {entry.icon ? <Icon name={entry.icon} /> : null}
        </span>
        <span className="ctx-label">{entry.label}</span>
        {entry.hint && <span className="ctx-item-hint">{entry.hint}</span>}
      </primitive.Item>
    );
  }

  if (isExpanded) {
    return (
      <>
        <div
          className="ctx-group-row is-expanded"
          role="none"
          onPointerEnter={level.openKey !== null ? () => { level.scheduleClose(); } : undefined}
        >
          <primitive.Item
            className="ctx-item ctx-group-head is-expanded"
            title={entry.title}
            aria-expanded="true"
            onSelect={(e) => {
              e.preventDefault();
              if (canFlyout) setMenuGroupPinned(pinId, false);
              else ctx.toggleEphemeral(entry.key);
            }}
          >
            {reserveCheckColumn && <span className="ctx-icon" aria-hidden="true" />}
            <span className="ctx-icon" aria-hidden="true">
              {entry.icon ? <Icon name={entry.icon} /> : null}
            </span>
            <span className="ctx-label">{entry.label}</span>
            {entry.hint && <span className="ctx-item-hint">{entry.hint}</span>}
            {canFlyout && <span className="ctx-group-pin-spacer" aria-hidden="true" />}
            <Icon name="chevron-right" className="ctx-item-chev" />
          </primitive.Item>
          {canFlyout && (
            <button
              type="button"
              tabIndex={-1}
              className="ctx-group-pin"
              title="Unpin to flyout"
              aria-label={`Unpin ${entry.label} to flyout`}
              onPointerDown={(e) => { e.stopPropagation(); }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMenuGroupPinned(pinId, false);
                level.openImmediate(entry.key);
              }}
            >
              <PinFilledIcon />
            </button>
          )}
        </div>
        <div
          className={cn('ctx-group-inline', reserveCheckColumn && 'ctx-group-inline--reserved')}
          role="group"
          aria-label={entry.label}
        >
          <MenuEntryList entries={entry.entries} reserveCheckColumn={false} />
        </div>
      </>
    );
  }

  if (!canFlyout) {
    return (
      <primitive.Item
        className="ctx-item ctx-group-head"
        title={entry.title}
        aria-expanded="false"
        onSelect={(e) => {
          e.preventDefault();
          ctx.toggleEphemeral(entry.key);
        }}
      >
        {reserveCheckColumn && <span className="ctx-icon" aria-hidden="true" />}
        <span className="ctx-icon" aria-hidden="true">
          {entry.icon ? <Icon name={entry.icon} /> : null}
        </span>
        <span className="ctx-label">{entry.label}</span>
        {entry.hint && <span className="ctx-item-hint">{entry.hint}</span>}
        <Icon name="chevron-right" className="ctx-item-chev" />
      </primitive.Item>
    );
  }

  return (
    <primitive.Sub
      open={isFlyoutOpen}
      onOpenChange={(next) => {
        if (next) level.openImmediate(entry.key);
        else level.closeKey(entry.key);
      }}
    >
      <div
        className={cn('ctx-group-row', isFlyoutOpen && 'is-flyout-open')}
        role="none"
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse') return;
          if (level.openKey === entry.key) {
            level.cancelTimers();
          } else {
            level.scheduleOpen(entry.key);
          }
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'mouse') return;
          if (level.openKey === entry.key) {
            level.scheduleClose();
          }
        }}
      >
        <primitive.SubTrigger
          className="ctx-item ctx-group-head"
          title={entry.title}
          onClick={(e) => {
            e.preventDefault();
            level.cancelTimers();
            level.closeKey(entry.key);
            setMenuGroupPinned(pinId, true);
          }}
        >
          {reserveCheckColumn && <span className="ctx-icon" aria-hidden="true" />}
          <span className="ctx-icon" aria-hidden="true">
            {entry.icon ? <Icon name={entry.icon} /> : null}
          </span>
          <span className="ctx-label">{entry.label}</span>
          {entry.hint && <span className="ctx-item-hint">{entry.hint}</span>}
          <span className="ctx-group-pin-spacer" aria-hidden="true" />
          <Icon name="chevron-right" className="ctx-item-chev" />
        </primitive.SubTrigger>
        <button
          type="button"
          tabIndex={-1}
          className="ctx-group-pin"
          title="Pin inline"
          aria-label={`Pin ${entry.label} inline`}
          onPointerDown={(e) => { e.stopPropagation(); }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            level.cancelTimers();
            level.closeKey(entry.key);
            setMenuGroupPinned(pinId, true);
          }}
        >
          <PinOutlineIcon />
        </button>
      </div>
      <primitive.Portal>
        <primitive.SubContent
          className={cn('ctx-menu', 'ctx-menu--flyout', entry.contentClassName)}
          sideOffset={4}
          collisionPadding={8}
          onPointerEnter={() => { level.cancelTimers(); }}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') level.scheduleClose();
          }}
          onClick={(e) => { e.stopPropagation(); }}
          onKeyDown={(e) => { e.stopPropagation(); }}
        >
          <MenuEntryList entries={entry.entries} reserveCheckColumn={false} />
        </primitive.SubContent>
      </primitive.Portal>
    </primitive.Sub>
  );
}

function PinOutlineIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9.8 2.4l3.8 3.8-1.2 1.2-1-.3-2.5 2.5.4 1.6-1.1 1.1-2.5-2.5L3 12.5l-.5.5.5-.5 2.7-2.7-2.5-2.5 1.1-1.1 1.6.4 2.5-2.5-.3-1z" />
    </svg>
  );
}

function PinFilledIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M5.2 2.5h5.6a.6.6 0 0 1 .4 1L10.3 4.5v3.2l1.6 1.5a.5.5 0 0 1-.35.85H8.6v3.7a.6.6 0 0 1-1.2 0V10.05H4.45a.5.5 0 0 1-.35-.85L5.7 7.7V4.5l-.9-1a.6.6 0 0 1 .4-1z" />
    </svg>
  );
}

/** Legacy compatibility wrapper used by callers that map entries directly. */
export function renderRadixDropdownItem(
  entry: TreeContextMenuEntry,
  idx: number,
  arr: readonly TreeContextMenuEntry[],
  closeOnSelect = false,
  reserveCheckColumn = false,
) {
  // Prefer `<MenuEntries>` for menus with submenus; this shim keeps simple
  // flat lists (e.g. Skills dropdowns) working without changing their markup.
  const ctx: MenuSurfaceContextValue = {
    primitive: DropdownMenuPrimitive,
    canFlyout: true,
    closeOnSelect,
    reserveCheckColumn,
    ephemeralExpanded: new Set(),
    toggleEphemeral: () => {},
  };
  const noopLevel: SubmenuLevelContextValue = {
    openKey: null,
    openImmediate: () => {},
    scheduleOpen: () => {},
    closeKey: () => {},
    scheduleClose: () => {},
    cancelTimers: () => {},
  };
  return (
    <MenuEntryNode
      key={entry.key}
      entry={entry}
      idx={idx}
      arr={arr}
      ctx={ctx}
      level={noopLevel}
      reserveCheckColumn={reserveCheckColumn}
    />
  );
}

function SkillSplitMenuRow({
  entry,
  primitive,
}: {
  entry: Extract<TreeContextMenuEntry, { kind: 'skill-split' }>;
  primitive: typeof DropdownMenuPrimitive | typeof ContextMenuPrimitive;
}) {
  const { skill, target, onRun } = entry;
  const {
    canRunWorkflows,
    canRunInNewSession,
    canRunInChat,
    savedMode,
    setSkillMode,
    onAboutSkill,
    onEditSkill,
    copySkillPrompt,
  } = useSkillExecution(skill.name);
  const paneTools = useNogginPaneTools();

  const caps = { canRunWorkflows, canRunInNewSession, canRunInChat };
  const effectiveMode = resolveEffectiveSkillMode(savedMode, caps);
  const meta = SKILL_MODE_META[effectiveMode];

  const executeMode = (mode: NogginSkillRunMode, persist: boolean) => {
    if (!isSkillModeAvailable(mode, caps)) return;
    if (persist) setSkillMode(skill.name, mode);
    if (mode === 'copy') {
      copySkillPrompt(skill, target);
    }
    onRun(mode);
  };

  const MenuItem = primitive.Item;
  const MenuSub = primitive.Sub;
  const MenuSubTrigger = primitive.SubTrigger;
  const MenuPortal = primitive.Portal;
  const MenuSubContent = primitive.SubContent;
  const MenuSeparator = primitive.Separator;

  return (
    <div className="noggin-skill-split-row" data-skill-mode={effectiveMode} role="none">
      <MenuItem
        className="ctx-item noggin-skill-split-main"
        title={skill.description || `${meta.actionLabel}: ${skill.name}`}
        onSelect={() => executeMode(effectiveMode, false)}
      >
        <span className="ctx-label noggin-skill-menu-name">{skill.name}</span>
        <span className="noggin-skill-mode-badge">
          <Icon name={meta.icon} />
          <span>{meta.label}</span>
        </span>
      </MenuItem>
      <MenuSub>
        <MenuSubTrigger
          className="ctx-item noggin-skill-split-caret"
          aria-label={`More options for ${skill.name}`}
          title={`More options for ${skill.name}`}
        >
          <Icon name="chevron-right" />
        </MenuSubTrigger>
        <MenuPortal>
          <MenuSubContent
            className="ctx-menu noggin-skill-mode-menu"
            sideOffset={2}
            collisionPadding={8}
            onClick={(e) => { e.stopPropagation(); }}
            onKeyDown={(e) => { e.stopPropagation(); }}
          >
            {SKILL_MODE_ORDER.map((mode) => {
              const m = SKILL_MODE_META[mode];
              const available = isSkillModeAvailable(mode, caps);
              const selected = effectiveMode === mode;
              return (
                <MenuItem
                  key={mode}
                  className={cn(
                    'ctx-item',
                    'noggin-skill-mode-item',
                    selected && 'is-selected',
                    !available && 'disabled',
                  )}
                  disabled={!available}
                  onSelect={(e) => {
                    if (!available) { e.preventDefault(); return; }
                    executeMode(mode, true);
                  }}
                >
                  <span className={cn('ctx-icon', mode === 'workflow' && available && 'noggin-skill-mode-accent')}>
                    <Icon name={m.icon} />
                  </span>
                  <span className="ctx-label">{m.label}</span>
                  {!available ? (
                    <span className="noggin-skill-mode-unavail">Unavailable</span>
                  ) : selected ? (
                    <span className="noggin-skill-mode-check" aria-hidden="true">
                      <Icon name="check" />
                    </span>
                  ) : null}
                </MenuItem>
              );
            })}
            <MenuSeparator className="ctx-sep" />
            {skill.layer !== 'builtin' && onEditSkill && (
              <MenuItem
                className="ctx-item noggin-skill-mode-item"
                onSelect={() => { onEditSkill(skill, paneTools?.noggin ?? null); }}
              >
                <span className="ctx-icon"><Icon name="edit" /></span>
                <span className="ctx-label">Edit skill…</span>
              </MenuItem>
            )}
            <MenuItem
              className="ctx-item noggin-skill-mode-item"
              onSelect={() => { onAboutSkill(skill); }}
            >
              <span className="ctx-icon"><Icon name="info" /></span>
              <span className="ctx-label">About skill…</span>
            </MenuItem>
          </MenuSubContent>
        </MenuPortal>
      </MenuSub>
    </div>
  );
}

function ItemBody({ entry }: { entry: Extract<TreeContextMenuEntry, { kind: 'item' }> }) {
  return (
    <>
      <span className="ctx-icon">
        {entry.icon ? <Icon name={entry.icon} /> : null}
      </span>
      {entry.description ? (
        <span className="noggin-skill-menu-text">
          <span className="ctx-label noggin-skill-menu-name">{entry.label}</span>
          <span className="noggin-skill-menu-desc">{entry.description}</span>
        </span>
      ) : (
        <span className="ctx-label">{entry.label}</span>
      )}
      {entry.hint && <span className="ctx-item-hint">{entry.hint}</span>}
      {entry.shortcut && <span className="ctx-shortcut">{entry.shortcut}</span>}
    </>
  );
}

/** Body for checkbox + radio entries. The check mark itself is
 *  painted via CSS on `[data-state="checked"]` so we don't need to
 *  branch on state here. */
function ToggleBody({
  label,
  icon,
  description,
  shortcut,
}: {
  label: string;
  icon?: string;
  description?: string;
  shortcut?: string;
}) {
  return (
    <>
      <span className="ctx-icon ctx-icon-tick" aria-hidden="true" />
      {icon && (
        <span className="ctx-icon" aria-hidden="true">
          <Icon name={icon} />
        </span>
      )}
      {description ? (
        <span className="noggin-view-menu-text">
          <span className="noggin-view-menu-label">{label}</span>
          <span className="noggin-view-menu-desc">{description}</span>
        </span>
      ) : (
        <span className="ctx-label">{label}</span>
      )}
      {shortcut && <span className="ctx-shortcut">{shortcut}</span>}
    </>
  );
}

// ── Imperative override path: legacy hand-rolled popup ─────────────────
//
// Only used when a host passes `renderContextMenu` to NogginTree or
// NogginDetails AND chooses to render this chrome (instead of their
// own native popup). The tree/details component still tracks open
// state imperatively in this path; Radix is bypassed.

export function TreeContextMenuView({ position, entries, onClose }: TreeContextMenuRenderProps) {
  const ref = useRef<HTMLUListElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    // Defer to avoid swallowing the click that opened the menu.
    const id = window.setTimeout(() => {
      document.addEventListener('mousedown', onDocClick);
      document.addEventListener('keydown', onKey);
    }, 0);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  // Clamp to viewport so the menu doesn't render off-screen.
  const viewportW = typeof window === 'undefined' ? 1024 : window.innerWidth;
  const viewportH = typeof window === 'undefined' ? 768 : window.innerHeight;
  const estimatedW = 220;
  const estimatedH = entries.length * 26 + 8;
  const left = Math.min(position.x, viewportW - estimatedW - 8);
  const top = Math.min(position.y, viewportH - estimatedH - 8);

  return (
    <ul className="ctx-menu" ref={ref} role="menu" style={{ left, top, position: 'fixed' }}>
      {entries.map((entry) => {
        if (entry.kind === 'separator') {
          return <li key={entry.key} className="ctx-sep" role="separator" />;
        }
        if (entry.kind === 'header') {
          return <li key={entry.key} className="ctx-header" role="presentation">{entry.label}</li>;
        }
        if (entry.kind === 'checkbox') {
          return (
            <li
              key={entry.key}
              className={cn('ctx-item', 'ctx-item-toggle', entry.disabled && 'disabled')}
              role="menuitemcheckbox"
              aria-checked={entry.checked}
              data-state={entry.checked ? 'checked' : 'unchecked'}
              onClick={() => { if (!entry.disabled) entry.onCheckedChange(!entry.checked); }}
            >
              <span className="ctx-icon ctx-icon-tick" aria-hidden="true" />
              <span className="ctx-label">{entry.label}</span>
              {entry.shortcut && <span className="ctx-shortcut">{entry.shortcut}</span>}
            </li>
          );
        }
        if (entry.kind === 'radio') {
          const checked = entry.value === entry.groupValue;
          return (
            <li
              key={entry.key}
              className={cn('ctx-item', 'ctx-item-toggle', entry.disabled && 'disabled')}
              role="menuitemradio"
              aria-checked={checked}
              data-state={checked ? 'checked' : 'unchecked'}
              onClick={() => { if (!entry.disabled) entry.onSelectValue(entry.value); }}
            >
              <span className="ctx-icon ctx-icon-tick" aria-hidden="true" />
              <span className="ctx-label">{entry.label}</span>
            </li>
          );
        }
        if (entry.kind === 'skill-split') {
          const mode = resolveEffectiveSkillMode(undefined);
          const meta = SKILL_MODE_META[mode];
          return (
            <li
              key={entry.key}
              className="ctx-item noggin-skill-split-main"
              role="menuitem"
              title={entry.skill.description || `${meta.actionLabel}: ${entry.skill.name}`}
              onClick={() => entry.onRun(mode)}
            >
              <span className="ctx-label noggin-skill-menu-name">{entry.skill.name}</span>
              <span className="noggin-skill-mode-badge">
                <Icon name={meta.icon} />
                <span>{meta.label}</span>
              </span>
            </li>
          );
        }
        if (entry.kind === 'submenu') {
          return (
            <li key={entry.key} role="presentation">
              <div className="ctx-header">{entry.label}</div>
              {entry.entries.map((sub) => {
                if (sub.kind === 'item') {
                  return (
                    <div
                      key={sub.key}
                      className={cn('ctx-item', sub.description && 'noggin-skill-menu-item', sub.disabled && 'disabled')}
                      role="menuitem"
                      title={sub.title}
                      onClick={() => { if (!sub.disabled) sub.onClick(); }}
                    >
                      <ItemBody entry={sub} />
                    </div>
                  );
                }
                if (sub.kind === 'checkbox') {
                  return (
                    <div
                      key={sub.key}
                      className={cn('ctx-item', 'ctx-item-toggle', sub.disabled && 'disabled')}
                      role="menuitemcheckbox"
                      aria-checked={sub.checked}
                      data-state={sub.checked ? 'checked' : 'unchecked'}
                      onClick={() => { if (!sub.disabled) sub.onCheckedChange(!sub.checked); }}
                    >
                      <ToggleBody label={sub.label} icon={sub.icon} shortcut={sub.shortcut} />
                    </div>
                  );
                }
                if (sub.kind === 'radio') {
                  const checked = sub.value === sub.groupValue;
                  return (
                    <div
                      key={sub.key}
                      className={cn('ctx-item', 'ctx-item-toggle', sub.disabled && 'disabled')}
                      role="menuitemradio"
                      aria-checked={checked}
                      data-state={checked ? 'checked' : 'unchecked'}
                      onClick={() => { if (!sub.disabled) sub.onSelectValue(sub.value); }}
                    >
                      <ToggleBody label={sub.label} icon={sub.icon} description={sub.description} />
                    </div>
                  );
                }
                if (sub.kind === 'skill-split') {
                  const mode = resolveEffectiveSkillMode(undefined);
                  const meta = SKILL_MODE_META[mode];
                  return (
                    <div
                      key={sub.key}
                      className="ctx-item noggin-skill-split-main"
                      role="menuitem"
                      title={sub.skill.description || `${meta.actionLabel}: ${sub.skill.name}`}
                      onClick={() => sub.onRun(mode)}
                    >
                      <span className="ctx-label noggin-skill-menu-name">{sub.skill.name}</span>
                      <span className="noggin-skill-mode-badge">
                        <Icon name={meta.icon} />
                        <span>{meta.label}</span>
                      </span>
                    </div>
                  );
                }
                return null;
              })}
            </li>
          );
        }
        return (
          <li
            key={entry.key}
            className={cn('ctx-item', entry.description && 'noggin-skill-menu-item', entry.danger && 'danger', entry.disabled && 'disabled')}
            role="menuitem"
            title={entry.title}
            onClick={() => {
              if (entry.disabled) return;
              entry.onClick();
            }}
          >
            <ItemBody entry={entry} />
          </li>
        );
      })}
    </ul>
  );
}
