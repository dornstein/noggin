// Canonical per-item inline action bar shared across Natural, Flow, Pulse,
// Orient/NogginSlice, NogginDetails header, HierarchyPanel, and RelatedPanel.
//
// All buttons are derived from `buildItemCommands` so inline hover tools are
// strictly a subset of the item's full context menu (same icons, labels,
// handlers, and read-only gating).

import { useEffect, useRef, useState } from 'react';
import type { NogginActions, NogginItemKey } from '../actions';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { copyText } from './clipboard';
import { StateButtons } from './StateButtons';
import {
  buildItemCommands,
  type InlineItemCommand,
  type ItemContextCommand,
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
  reveal = 'hover',
  size = 'sm',
  tabIndex,
  className,
}: ItemRowActionsProps) {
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

  if (cmds.inlineCommands.length === 0 && !cmds.showStateButtons) return null;

  const pinnedCommands = reveal === 'hover'
    ? cmds.inlineCommands.filter((c) => c.pinned)
    : [];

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
      <span
        className={cn(
          'noggin-item-actions',
          reveal === 'always' && 'noggin-item-actions--always',
          size === 'md' && 'noggin-item-actions--md',
          className,
        )}
      >
        {cmds.inlineCommands.map((cmd) => (
          <ItemActionButton key={cmd.key} command={cmd} tabIndex={tabIndex} />
        ))}
        {cmds.showStateButtons && (
          <StateButtons actions={actions} itemKey={itemKey} tabIndex={tabIndex} />
        )}
      </span>
    </>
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
