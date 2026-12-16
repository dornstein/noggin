// Canonical per-item command builder shared by context menus, the Details
// kebab menu, and inline hover-reveal row actions (<ItemRowActions>).
//
// Invariant: inline hover controls are always a strict subset of the full
// context menu. Both projections are derived from the same command
// descriptors so icons, labels, handlers, and read-only rules cannot drift.

import type { NogginActions, NogginItemKey } from '../actions.js';
import type {
  NogginNode,
  NogginSkillItemTarget,
  NogginSkillOption,
  NogginSkillRunMode,
  TreeContextMenuEntry,
} from '../types.js';
import { projectTree, findByPath, itemFor, waitsOn } from '../treeOps.js';
import { copyText } from './clipboard.js';
import { buildSkillMenuEntries, filterItemSkills } from './skillMenu.js';

/** True when mutations against `actions` are disallowed. */
export function isActionsReadOnly(actions: NogginActions): boolean {
  return actions.readOnly === true || actions.noggin.readOnly === true;
}

/**
 * A context-specific per-item command supplied by a view or card
 * (e.g. Orient's "Filter to this item" or Related's "Remove prerequisite").
 * Appears both at the top of the item's context menu and (by default) in
 * its inline hover bar.
 */
export interface ItemContextCommand {
  readonly key: string;
  readonly label: string;
  /** Optional tooltip text (defaults to `label`). */
  readonly title?: string;
  /** Codicon name. */
  readonly icon: string;
  readonly onClick: () => void;
  /** Toggle state for stateful commands (e.g. active Orient filter). */
  readonly active?: boolean;
  /** Keep visible inline even when the row is not hovered. */
  readonly pinned?: boolean;
  /** Render as destructive in the context menu. */
  readonly danger?: boolean;
  /** Mutating command — hidden inline and disabled in menu when read-only. */
  readonly mutates?: boolean;
  readonly disabled?: boolean;
  /** Promote into the inline hover bar (defaults to `true`). */
  readonly inline?: boolean;
}

/** One button rendered inside `<ItemRowActions>`. */
export interface InlineItemCommand {
  readonly key: string;
  readonly label: string;
  readonly title: string;
  readonly icon: string;
  readonly onClick: () => void;
  readonly active?: boolean;
  readonly pinned?: boolean;
  /** When set, clicking copies this value to the clipboard and flashes a check mark. */
  readonly copyValue?: string;
  /** True when the caller supplied a custom `onCopyKey` handler alongside `copyValue`. */
  readonly hasCustomCopyHandler?: boolean;
}

/** Restore affordance for deleted tombstones in Pulse view. */
export interface ItemRestoreCommand {
  readonly label: string;
  readonly title: string;
  readonly ariaLabel: string;
  readonly onClick: () => void;
}

export interface BuildItemCommandsOptions {
  readonly actions: NogginActions;
  readonly key: NogginItemKey;
  /** Item title (used for accessible labels on deleted tombstones). */
  readonly title?: string;
  /** True for deleted item tombstones in Pulse view. */
  readonly isDeleted?: boolean;
  /** Open item details (modal/dialog hosts). Omit in split-pane hosts. */
  readonly onOpenDetails?: () => void;
  /** Jump to this item in Natural view (non-Natural views: Flow, Pulse, Orient). */
  readonly onRevealInNatural?: () => void;
  /** Trigger inline rename for this item. Omit when the surface cannot rename inline. */
  readonly onRequestRename?: (key: NogginItemKey) => void;
  /** Custom key-copy handler; defaults to writing `key` to the system clipboard. */
  readonly onCopyKey?: (key: NogginItemKey) => void;
  /** Include "Copy item key" (`@`). Defaults to `true` for live items. */
  readonly copyKey?: boolean;
  /** Enables "Copy reference" in the context menu. */
  readonly onCopyAsLink?: (itemKey: NogginItemKey) => void;
  /** Item most recently copied with "Copy reference". */
  readonly linkSourceKey?: NogginItemKey | null;
  /** Enable positional reorder/indent menu entries. Defaults to `true`. */
  readonly allowStructuralMoves?: boolean;
  /** Show inline StateButtons in the hover bar (hidden automatically when read-only). Defaults to `true`. */
  readonly showStateButtons?: boolean;
  /** View- or card-specific commands slotted before the standard navigation commands. */
  readonly contextCommands?: readonly ItemContextCommand[];
  /** Skills available on this noggin; `item` and `both` skills appear under "Run skill" when `onRunSkill` is provided. */
  readonly itemSkills?: readonly NogginSkillOption[];
  /** Invoked when the user triggers an item-scoped skill from this item's menu. */
  readonly onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  /** Invoked after any menu item's `onClick` fires (e.g. closing an imperative host menu). */
  readonly onAfterMenuClick?: () => void;
  /** Invoked immediately before any menu item's `onClick` fires (e.g. recording the acting row id). */
  readonly onBeforeMenuClick?: () => void;
}

/** Item-scoped skill dropdown descriptor surfaced in `<ItemRowActions>`. */
export interface ItemSkillMenu {
  readonly label: string;
  readonly icon: string;
  readonly target: NogginSkillItemTarget;
  readonly skills: readonly NogginSkillOption[];
  readonly onRunSkill: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
}

export interface ItemCommands {
  /** Full canonical menu entries (right-click / kebab). */
  readonly menuEntries: readonly TreeContextMenuEntry[];
  /** Strict subset promoted to inline hover buttons, in canonical left-to-right order. */
  readonly inlineCommands: readonly InlineItemCommand[];
  /** Optional sparkle dropdown for item-scoped skills in the inline hover bar. */
  readonly skillMenu?: ItemSkillMenu;
  /** Whether to show inline `<StateButtons>` (subset of state menu items). */
  readonly showStateButtons: boolean;
  /** Tombstone restore control (deleted rows in Pulse only). */
  readonly restoreCommand?: ItemRestoreCommand;
}

export function buildItemCommands(opts: BuildItemCommandsOptions): ItemCommands {
  const { actions, key, onBeforeMenuClick, onAfterMenuClick } = opts;
  const readOnly = isActionsReadOnly(actions);
  const wrapMenu = (fn: () => void) => () => {
    onBeforeMenuClick?.();
    fn();
    onAfterMenuClick?.();
  };

  if (opts.isDeleted) {
    const canRestore = !readOnly && Boolean(actions.restore);
    const runRestore = () => { void actions.restore?.(key); };
    const menuEntries: TreeContextMenuEntry[] = [
      entry('restore', 'Restore', 'discard', { disabled: !canRestore }, wrapMenu(runRestore)),
    ];
    return {
      menuEntries,
      inlineCommands: [],
      showStateButtons: false,
      restoreCommand: canRestore
        ? {
            label: 'Restore',
            title: 'Restore deleted item',
            ariaLabel: `Restore ${opts.title || 'item'}`,
            onClick: runRestore,
          }
        : undefined,
    };
  }

  // ── Shared top-level (context + navigation) descriptors ──────────
  const topMenuEntries: TreeContextMenuEntry[] = [];
  const inlineCommands: InlineItemCommand[] = [];

  for (const cmd of opts.contextCommands ?? []) {
    const disabled = Boolean(cmd.disabled || (cmd.mutates && readOnly));
    topMenuEntries.push(
      entry(
        cmd.key,
        cmd.label,
        cmd.icon,
        { disabled, danger: cmd.danger },
        wrapMenu(cmd.onClick),
      ),
    );
    if (cmd.inline !== false && !disabled) {
      inlineCommands.push({
        key: cmd.key,
        label: cmd.label,
        title: cmd.title ?? cmd.label,
        icon: cmd.icon,
        onClick: cmd.onClick,
        active: cmd.active,
        pinned: cmd.pinned,
      });
    }
  }

  if (opts.onRevealInNatural) {
    const runReveal = opts.onRevealInNatural;
    topMenuEntries.push(
      entry('reveal-natural', 'Show in Natural view', 'list-tree', {}, wrapMenu(runReveal)),
    );
    inlineCommands.push({
      key: 'reveal-natural',
      label: 'Show in Natural view',
      title: 'Show in Natural view',
      icon: 'list-tree',
      onClick: runReveal,
    });
  }

  if (opts.onOpenDetails) {
    const runOpenDetails = opts.onOpenDetails;
    topMenuEntries.push(
      entry('open-details', 'Open details', 'note', {}, wrapMenu(runOpenDetails)),
    );
    inlineCommands.push({
      key: 'open-details',
      label: 'Open details',
      title: 'Open details',
      icon: 'note',
      onClick: runOpenDetails,
    });
  }

  // ── Copy item key (`@`) — shared by menu and inline bar ──────────
  const includeCopyKey = opts.copyKey !== false;
  const runCopyKey = () => {
    if (opts.onCopyKey) opts.onCopyKey(key);
    else copyText(key, () => {});
  };
  if (includeCopyKey) {
    inlineCommands.push({
      key: 'copy-key',
      label: 'Copy item key',
      title: key,
      icon: 'mention',
      copyValue: key,
      hasCustomCopyHandler: Boolean(opts.onCopyKey),
      onClick: runCopyKey,
    });
  }

  const showStateButtons = opts.showStateButtons !== false && !readOnly;

  // ── Full menu entries (requires item in live noggin) ─────────────
  const noggin = actions.noggin;
  const item = noggin.findByKey(key);
  if (!item) {
    return { menuEntries: [], inlineCommands, showStateButtons };
  }

  const nodes = projectTree(noggin);
  const path = noggin.pathOf(item);
  if (!path) {
    return { menuEntries: [], inlineCommands, showStateButtons };
  }
  const node = findByPath(nodes, path);
  if (!node) {
    return { menuEntries: [], inlineCommands, showStateButtons };
  }

  const isLinkRow = typeof node.linkTo === 'string';
  const itemKey = node.linkTo ?? key;
  const hasKids = node.children.length > 0;
  const parent = findParent(nodes, node.path);
  const siblings = parent?.children ?? nodes;
  const idx = siblings.findIndex((s) => s.path === node.path);
  const hasPrev = idx > 0;
  const hasNext = idx >= 0 && idx < siblings.length - 1;
  const hasParent = !!parent;
  const isDone = node.status === 'done';
  const movesDisabled = readOnly || opts.allowStructuralMoves === false;

  const linkSource = opts.linkSourceKey ? noggin.findByKey(opts.linkSourceKey) : null;
  const copyLinkEntries: TreeContextMenuEntry[] = [];
  if (includeCopyKey) {
    copyLinkEntries.push(
      entry('copy-key', 'Copy item key', 'mention', {}, wrapMenu(runCopyKey)),
    );
  }
  if (opts.onCopyAsLink) {
    const onCopyAsLink = opts.onCopyAsLink;
    copyLinkEntries.push(
      entry('copy-link', 'Copy reference', 'copy', {}, wrapMenu(() => { onCopyAsLink(itemKey); })),
    );
  }
  if (linkSource && opts.linkSourceKey) {
    const linkSourceKey = opts.linkSourceKey;
    copyLinkEntries.push(
      entry(
        'paste-link-after',
        'Paste link after',
        'link',
        { disabled: readOnly },
        wrapMenu(() => { void actions.link(linkSourceKey, { kind: 'after', anchor: key }); }),
      ),
    );
    if (!isLinkRow) {
      copyLinkEntries.push(
        entry(
          'paste-link-inside',
          'Paste link inside',
          'link',
          { disabled: readOnly },
          wrapMenu(() => { void actions.link(linkSourceKey, { kind: 'into', anchor: key }); }),
        ),
      );
    }
    const source = itemFor(noggin, linkSourceKey);
    const sourceKey = source?.key ?? linkSourceKey;
    const blocked = !source
      || sourceKey === itemKey
      || (itemFor(noggin, itemKey)?.after ?? []).includes(sourceKey)
      || waitsOn(noggin, sourceKey, itemKey);
    copyLinkEntries.push(
      entry(
        'add-prerequisite',
        `Add \u201c${truncate(source?.title || '(untitled)', 30)}\u201d as prerequisite`,
        'clock',
        { disabled: readOnly || blocked },
        wrapMenu(() => { void actions.addPrerequisite(itemKey, sourceKey); }),
      ),
    );
  }

  const runnableSkills = opts.onRunSkill ? filterItemSkills(opts.itemSkills) : [];
  const skillTarget: NogginSkillItemTarget = { key: itemKey, path: node.path, title: node.title };
  const skillMenu: ItemSkillMenu | undefined = runnableSkills.length > 0 && opts.onRunSkill
    ? {
        label: 'Run skill',
        icon: 'sparkle',
        target: skillTarget,
        skills: runnableSkills,
        onRunSkill: opts.onRunSkill,
      }
    : undefined;
  const skillSubmenuEntry: TreeContextMenuEntry | null = skillMenu
    ? {
        kind: 'submenu',
        key: 'run-skill',
        pinId: 'item:skill',
        label: skillMenu.label,
        icon: skillMenu.icon,
        contentClassName: 'noggin-skill-menu',
        entries: buildSkillMenuEntries(runnableSkills, (skill, mode) => {
          wrapMenu(() => { skillMenu.onRunSkill(skill, skillTarget, mode); })();
        }, skillTarget),
      }
    : null;
  const navAndSkillEntries: TreeContextMenuEntry[] = [
    ...topMenuEntries,
    ...(skillSubmenuEntry ? [skillSubmenuEntry] : []),
  ];

  const addEntries: TreeContextMenuEntry[] = [
    entry('add-after', 'Sibling after', 'add',
      { shortcut: 'Enter', disabled: readOnly }, wrapMenu(() => { void actions.addSiblingAfter(key); })),
    entry('add-before', 'Sibling before', 'add',
      { shortcut: 'Shift+Enter', disabled: readOnly }, wrapMenu(() => { void actions.addSiblingBefore(key); })),
    entry('add-child', 'Child', 'add',
      { shortcut: 'Ctrl+Enter', disabled: readOnly }, wrapMenu(() => { void actions.addChild(key); })),
    entry('add-first', 'First sibling', 'add',
      { shortcut: 'Ctrl+Home', disabled: readOnly }, wrapMenu(() => { void actions.addFirstSibling(key); })),
    entry('add-last', 'Last sibling', 'add',
      { shortcut: 'Ctrl+End', disabled: readOnly }, wrapMenu(() => { void actions.addLastSibling(key); })),
  ];

  const moveEntries: TreeContextMenuEntry[] = [
    entry('move-up', 'Up', 'arrow-up',
      { shortcut: 'Alt+\u2191', disabled: movesDisabled || !hasPrev }, wrapMenu(() => { void actions.moveUp(key); })),
    entry('move-down', 'Down', 'arrow-down',
      { shortcut: 'Alt+\u2193', disabled: movesDisabled || !hasNext }, wrapMenu(() => { void actions.moveDown(key); })),
    entry('move-first', 'To first', 'arrow-up',
      { shortcut: 'Alt+Home', disabled: movesDisabled || !hasPrev }, wrapMenu(() => { void actions.moveToFirst(key); })),
    entry('move-last', 'To last', 'arrow-down',
      { shortcut: 'Alt+End', disabled: movesDisabled || !hasNext }, wrapMenu(() => { void actions.moveToLast(key); })),
    entry('demote', 'Demote (indent)', 'arrow-right',
      { shortcut: 'Tab', disabled: movesDisabled || !hasPrev }, wrapMenu(() => { void actions.demote(key); })),
    entry('promote', 'Promote (outdent)', 'arrow-left',
      { shortcut: 'Shift+Tab', disabled: movesDisabled || !hasParent }, wrapMenu(() => { void actions.promote(key); })),
  ];

  const statusEntries: TreeContextMenuEntry[] = [
    entry('toggle-done', isDone ? 'Reopen' : 'Mark done',
      isDone ? 'circle-outline' : 'check',
      { shortcut: 'Space', disabled: readOnly }, wrapMenu(() => { void actions.toggleDone(key, isDone); })),
    ...(isDone || node.paused ? [] : [node.status === 'in_progress'
      ? entry('unstart', 'Mark not started', 'circle-outline', { disabled: readOnly },
        wrapMenu(() => { void actions.setStatus(key, 'pending'); }))
      : entry('start', 'Start', 'play', { disabled: readOnly },
        wrapMenu(() => { void actions.setStatus(key, 'in_progress'); }))]),
    ...(node.status === 'draft'
      ? [entry('undraft', 'Mark ready', 'circle-outline', { disabled: readOnly },
        wrapMenu(() => { void actions.setStatus(key, 'pending'); }))]
      : [entry('draft', 'Mark as draft', 'circle-large-outline', { disabled: readOnly },
        wrapMenu(() => { void actions.setStatus(key, 'draft'); }))]),
    ...(isDone ? [] : [node.paused
      ? entry('resume', 'Resume', 'play', { disabled: readOnly },
        wrapMenu(() => { void actions.setPaused(key, false); }))
      : entry('pause', 'Pause', 'debug-pause', { disabled: readOnly },
        wrapMenu(() => { void actions.setPaused(key, true); }))]),
    ...(node.archived
      ? [entry('unarchive', 'Unarchive', 'archive', { disabled: readOnly },
        wrapMenu(() => { void actions.setArchived(key, false); }))]
      : [entry('archive', 'Archive', 'archive', { disabled: readOnly },
        wrapMenu(() => { void actions.setArchived(key, true); }))]),
  ];

  const copyGroupEntry: TreeContextMenuEntry[] = copyLinkEntries.length > 1
    ? [{
        kind: 'submenu',
        key: 'group-copy',
        pinId: 'item:copy',
        label: 'Copy & link',
        icon: 'copy',
        entries: copyLinkEntries,
      }]
    : copyLinkEntries;

  const menuEntries: TreeContextMenuEntry[] = [
    ...(navAndSkillEntries.length ? [...navAndSkillEntries, sep('sep-after-nav')] : []),

    {
      kind: 'submenu',
      key: 'group-add',
      pinId: 'item:add',
      label: 'Add',
      icon: 'add',
      disabled: readOnly,
      entries: addEntries,
    },
    ...copyGroupEntry,
    {
      kind: 'submenu',
      key: 'group-move',
      pinId: 'item:move',
      label: 'Move',
      icon: 'arrow-swap',
      disabled: movesDisabled || (!hasPrev && !hasNext && !hasParent),
      entries: moveEntries,
    },
    sep('sep-after-move'),

    entry('rename', 'Rename', 'edit',
      { shortcut: 'F2', disabled: readOnly || !opts.onRequestRename },
      wrapMenu(() => { opts.onRequestRename?.(key); })),
    {
      kind: 'submenu',
      key: 'group-status',
      pinId: 'item:status',
      label: 'Status',
      icon: 'check',
      disabled: readOnly,
      entries: statusEntries,
    },
    sep('sep-before-delete'),

    isLinkRow
      ? entry('remove-link', 'Remove link', 'trash',
        { shortcut: 'Delete', disabled: readOnly }, wrapMenu(() => { void actions.delete(key, false); }))
      : entry('delete', hasKids ? 'Delete (with children)\u2026' : 'Delete', 'trash',
        { shortcut: 'Delete', danger: true, disabled: readOnly }, wrapMenu(() => { void actions.delete(key, hasKids); })),
  ];

  return { menuEntries, inlineCommands, skillMenu, showStateButtons };
}

function entry(
  key: string,
  label: string,
  icon: string,
  opts: { shortcut?: string; disabled?: boolean; danger?: boolean; title?: string },
  onClick: () => void,
): TreeContextMenuEntry {
  return {
    kind: 'item',
    key,
    label,
    title: opts.title,
    icon,
    shortcut: opts.shortcut,
    disabled: opts.disabled,
    danger: opts.danger,
    onClick,
  };
}

function sep(key: string): TreeContextMenuEntry {
  return { kind: 'separator', key };
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + '\u2026' : s;
}

function findParent(
  nodes: readonly NogginNode[],
  childPath: string,
  parent: NogginNode | null = null,
): NogginNode | null {
  for (const n of nodes) {
    if (n.path === childPath) return parent;
    const f = findParent(n.children, childPath, n);
    if (f) return f;
  }
  return null;
}
