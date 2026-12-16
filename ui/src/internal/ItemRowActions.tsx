// Canonical per-item inline action bar shared across Natural, Flow, Pulse,
// Orient/NogginSlice, NogginDetails header, HierarchyPanel, and RelatedPanel.
//
// All buttons are derived from `buildItemCommands` so inline hover tools are
// strictly a subset of the item's full context menu (same icons, labels,
// handlers, and read-only gating).

import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { NogginActions, NogginItemKey } from '../actions';
import type {
  NogginSkillItemTarget,
  NogginSkillOption,
  NogginSkillRunMode,
  TreeContextMenuEntry,
} from '../types';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { copyText } from './clipboard';
import { StateButtons } from './StateButtons';
import { MenuEntries, renderRadixDropdownItem } from './TreeContextMenuView';
import { buildSkillMenuEntries } from './skillMenu';
import {
  buildItemCommands,
  type InlineItemCommand,
  type ItemContextCommand,
  type ItemSkillMenu,
} from './itemCommands';

export interface ItemRowActionsProps {
  actions: NogginActions;
  itemKey: NogginItemKey;
  /** Item title (used for accessible Restore label on Pulse tombstones). */
  title?: string;
  /** True for deleted item tombstones in Pulse view. */
  isDeleted?: boolean;
  /** Open item details (modal/dialog hosts). Omit in split-pane hosts. */
  onOpenDetails?: () => void;
  /** Jump to this item in Natural view (non-Natural views: Flow, Pulse, Orient). */
  onRevealInNatural?: () => void;
  /** Custom key-copy handler; defaults to writing `itemKey` to the system clipboard. */
  onCopyKey?: (key: NogginItemKey) => void;
  /** Include "Copy item key" (`@`). Defaults to `true` for live items. */
  copyKey?: boolean;
  /** Render inline `<StateButtons>` (hidden automatically when read-only). Defaults to `true`. */
  showStateButtons?: boolean;
  /** Context-specific commands slotted before the standard navigation commands. */
  contextCommands?: readonly ItemContextCommand[];
  /** Skills available on this noggin (`item` / `both` surface behind a sparkle dropdown when `onRunSkill` is set). */
  skills?: readonly NogginSkillOption[];
  /** Invoked when the user picks an item-scoped skill from the sparkle dropdown. */
  onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  /**
   * Lazy builder for the trailing `⋯` context-menu dropdown. When omitted, falls
   * back to the canonical `buildItemCommands` entries for `itemKey`.
   */
  buildMenuEntries?: () => readonly TreeContextMenuEntry[];
  /**
   * Host-menu override (e.g. VS Code / Electron native menu). When provided,
   * clicking `⋯` calls this with the anchor coordinates instead of opening the
   * built-in Radix dropdown.
   */
  onOpenHostMenu?: (position: { x: number; y: number }) => void;
  /**
   * Optional pills rendered to the left of the action pill inside a composite
   * hover surface (e.g. active collaborator pills on tree and Pulse rows).
   * Only applies when `reveal === 'hover'`.
   */
  leadingOverlay?: ReactNode;
  /** True while a popover inside `leadingOverlay` is open, keeping the composite surface pinned. */
  leadingOverlayOpen?: boolean;
  /**
   * `'hover'` (default): right-anchored overlay revealed on row `:hover` / `:focus-visible`
   * / `.noggin-item-actions:focus-within` (and selected rows on `@media (hover: none)`).
   * `'always'`: always visible inline flow (used in NogginDetails header).
   */
  reveal?: 'hover' | 'always';
  /** Button size: `'sm'` (18×18 for list/tree rows) or `'md'` (22×22 for Details header). */
  size?: 'sm' | 'md';
  /** Tab index for buttons (`-1` inside react-arborist tree rows, which own Tab). */
  tabIndex?: number;
  className?: string;
}

export function ItemRowActions({
  actions,
  itemKey,
  title,
  isDeleted = false,
  onOpenDetails,
  onRevealInNatural,
  onCopyKey,
  copyKey = true,
  showStateButtons = true,
  contextCommands,
  skills,
  onRunSkill,
  buildMenuEntries,
  onOpenHostMenu,
  leadingOverlay,
  leadingOverlayOpen = false,
  reveal = 'hover',
  size = 'sm',
  tabIndex,
  className,
}: ItemRowActionsProps) {
  const [skillMenuOpen, setSkillMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const cmds = buildItemCommands({
    actions,
    key: itemKey,
    title,
    isDeleted,
    onOpenDetails,
    onRevealInNatural,
    onCopyKey,
    copyKey,
    showStateButtons,
    contextCommands,
    itemSkills: skills,
    onRunSkill,
  });

  if (isDeleted) {
    const restore = cmds.restoreCommand;
    if (!restore) return null;
    return (
      <button
        type="button"
        className="noggin-timeline-restore-btn"
        title={restore.title}
        aria-label={restore.ariaLabel}
        tabIndex={tabIndex}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          restore.onClick();
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Icon name="discard" />
        <span>{restore.label}</span>
      </button>
    );
  }

  const resolveMenuEntries = buildMenuEntries ?? (cmds.menuEntries.length > 0 ? () => cmds.menuEntries : undefined);
  const hasMoreMenu = Boolean(onOpenHostMenu || resolveMenuEntries);

  if (cmds.inlineCommands.length === 0 && !cmds.skillMenu && !cmds.showStateButtons && !hasMoreMenu) return null;

  const pinnedCommands = reveal === 'hover'
    ? cmds.inlineCommands.filter((c) => c.pinned)
    : [];

  const menuOpen = skillMenuOpen || moreMenuOpen;
  const dockOpen = menuOpen || leadingOverlayOpen;

  const actionsPill = (
    <span
      className={cn(
        'noggin-item-actions',
        reveal === 'always' && 'noggin-item-actions--always',
        size === 'md' && 'noggin-item-actions--md',
        className,
      )}
      data-menu-open={menuOpen ? 'true' : undefined}
    >
      {cmds.skillMenu && (
        <ItemSkillMenuButton
          skillMenu={cmds.skillMenu}
          reveal={reveal}
          tabIndex={tabIndex}
          open={skillMenuOpen}
          onOpenChange={setSkillMenuOpen}
        />
      )}
      {cmds.inlineCommands.map((cmd) => (
        <ItemActionButton key={cmd.key} command={cmd} tabIndex={tabIndex} />
      ))}
      {cmds.showStateButtons && (
        <>
          {(cmds.skillMenu || cmds.inlineCommands.length > 0) && (
            <span className="noggin-item-actions-sep" aria-hidden="true" />
          )}
          <StateButtons actions={actions} itemKey={itemKey} tabIndex={tabIndex} />
        </>
      )}
      {hasMoreMenu && (
        <>
          {(cmds.skillMenu || cmds.inlineCommands.length > 0 || cmds.showStateButtons) && (
            <span className="noggin-item-actions-sep" aria-hidden="true" />
          )}
          <ItemMoreMenuButton
            buildEntries={resolveMenuEntries}
            onOpenHostMenu={onOpenHostMenu}
            reveal={reveal}
            tabIndex={tabIndex}
            open={moreMenuOpen}
            onOpenChange={setMoreMenuOpen}
          />
        </>
      )}
    </span>
  );

  return (
    <>
      {pinnedCommands.length > 0 && (
        <span className="noggin-item-actions-pinned" aria-hidden="true">
          {pinnedCommands.map((cmd) => (
            <span
              key={cmd.key}
              className={cn('noggin-item-pin', cmd.active && 'is-active')}
              title={cmd.title}
            >
              <Icon name={cmd.icon} />
            </span>
          ))}
        </span>
      )}
      {reveal === 'hover' && leadingOverlay ? (
        <span
          className="noggin-item-hover-dock"
          data-menu-open={dockOpen ? 'true' : undefined}
        >
          <span
            className="noggin-item-hover-dock-leading"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {leadingOverlay}
          </span>
          {actionsPill}
        </span>
      ) : (
        actionsPill
      )}
    </>
  );
}

function ItemMoreMenuButton({
  buildEntries,
  onOpenHostMenu,
  reveal,
  tabIndex,
  open,
  onOpenChange,
}: {
  buildEntries?: () => readonly TreeContextMenuEntry[];
  onOpenHostMenu?: (position: { x: number; y: number }) => void;
  reveal: 'hover' | 'always';
  tabIndex?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const pointerDismissedRef = useRef(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  if (onOpenHostMenu) {
    return (
      <button
        type="button"
        className="noggin-item-action noggin-item-action--more"
        title="More actions"
        aria-label="Item actions"
        aria-haspopup="menu"
        tabIndex={tabIndex}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={(e) => {
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          onOpenHostMenu({ x: r.left, y: r.bottom + 2 });
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Icon name="ellipsis" />
      </button>
    );
  }

  return (
    <DropdownMenu.Root
      open={open}
      onOpenChange={(next) => {
        if (next) pointerDismissedRef.current = false;
        onOpenChange(next);
      }}
    >
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="noggin-item-action noggin-item-action--more"
          title="More actions"
          aria-label="Item actions"
          tabIndex={tabIndex}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Icon name="ellipsis" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          ref={menuRef}
          className="ctx-menu"
          align="end"
          sideOffset={4}
          collisionPadding={8}
          onPointerDownOutside={() => {
            pointerDismissedRef.current = true;
          }}
          onCloseAutoFocus={(e) => {
            const dismissedByPointer = pointerDismissedRef.current;
            pointerDismissedRef.current = false;
            if (
              reveal === 'hover'
              || dismissedByPointer
              || document.querySelector('.noggin-row-rename, .noggin-details-title-edit')
            ) {
              e.preventDefault();
            }
          }}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {open && buildEntries && <MenuEntries entries={buildEntries()} menuRef={menuRef} />}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function ItemSkillMenuButton({
  skillMenu,
  reveal,
  tabIndex,
  open,
  onOpenChange,
}: {
  skillMenu: ItemSkillMenu;
  reveal: 'hover' | 'always';
  tabIndex?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const pointerDismissedRef = useRef(false);
  const entries = buildSkillMenuEntries(skillMenu.skills, (skill, mode) => {
    skillMenu.onRunSkill(skill, skillMenu.target, mode);
  }, skillMenu.target);

  return (
    <DropdownMenu.Root
      open={open}
      onOpenChange={(next) => {
        if (next) pointerDismissedRef.current = false;
        onOpenChange(next);
      }}
    >
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="noggin-item-action"
          title={skillMenu.label}
          aria-label={skillMenu.label}
          tabIndex={tabIndex}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Icon name={skillMenu.icon} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="ctx-menu noggin-skill-menu"
          align="end"
          sideOffset={4}
          collisionPadding={8}
          onPointerDownOutside={() => {
            pointerDismissedRef.current = true;
          }}
          onCloseAutoFocus={(e) => {
            const dismissedByPointer = pointerDismissedRef.current;
            pointerDismissedRef.current = false;
            if (reveal === 'hover' || dismissedByPointer) {
              e.preventDefault();
            }
          }}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {entries.map((e, i, a) => renderRadixDropdownItem(e, i, a, true))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function ItemActionButton({
  command,
  tabIndex,
}: {
  command: InlineItemCommand;
  tabIndex?: number;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  const flashCopied = () => {
    setCopied(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, 900);
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (command.copyValue !== undefined) {
      if (command.hasCustomCopyHandler) {
        command.onClick();
        flashCopied();
      } else {
        copyText(command.copyValue, flashCopied);
      }
      return;
    }
    command.onClick();
  };

  return (
    <button
      type="button"
      className={cn(
        'noggin-item-action',
        command.active && 'is-active',
        copied && 'is-copied',
      )}
      title={command.title}
      aria-label={command.label}
      aria-pressed={command.active !== undefined ? command.active : undefined}
      tabIndex={tabIndex}
      onMouseDown={(e) => {
        // Keep focus where it is and prevent clicking an action from
        // selecting or dragging the surrounding row.
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={handleClick}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Icon name={copied ? 'check' : command.icon} />
    </button>
  );
}
