// Canonical per-item command builder shared by context menus and the item
// card (ItemCard.tsx), so icons, labels, handlers, and read-only rules
// cannot drift between them.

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
import { VIEW_OPTIONS, type TreeView } from './treeViews.js';
import { noteChatLaunch } from './effects/launches';

/** True when mutations against `actions` are disallowed. */
export function isActionsReadOnly(actions: NogginActions): boolean {
  return actions.readOnly === true || actions.noggin.readOnly === true;
}

/**
 * A context-specific per-item command supplied by a view or card
 * (e.g. Orient's "Filter to this item" or Related's "Remove prerequisite").
 * Appears at the top of the item's context menu and on its item card.
 */
export interface ItemContextCommand {
  readonly key: string;
  readonly label: string;
  /** Codicon name. */
  readonly icon: string;
  readonly onClick: () => void;
  /** Toggle state for stateful commands (e.g. active Orient filter). */
  readonly active?: boolean;
  /** Render as destructive in the context menu. */
  readonly danger?: boolean;
  /** Mutating command — disabled when read-only. */
  readonly mutates?: boolean;
  readonly disabled?: boolean;
  /** Always recommend it on the item card (it's what this row is for). */
  readonly recommended?: boolean;
}

export interface ItemReveal {
  /** The view the item is showing in now. */
  readonly view: TreeView;
  /** Switch to `view` and bring this item into sight there. */
  readonly onReveal: (view: TreeView) => void;
}

export interface BuildItemCommandsOptions {
  readonly actions: NogginActions;
  readonly key: NogginItemKey;
  /** Open item details (modal/dialog hosts). Omit in split-pane hosts. */
  readonly onOpenDetails?: () => void;
  /** Offer "Reveal in" for each view; the one already showing is disabled. */
  readonly reveal?: ItemReveal;
  /** Trigger inline phantom child creation under this item. */
  readonly onAddChild?: () => void;
  /** Ask for a new sibling's title in place, for surfaces that can't show a new untitled row. */
  readonly onAddSibling?: (place: { beforeKey: NogginItemKey } | { afterKey: NogginItemKey }) => void;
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
  /** View- or card-specific commands slotted before the standard navigation commands. */
  readonly contextCommands?: readonly ItemContextCommand[];
  /** Skills available on this noggin; `item` and `both` skills appear under "Run skill" when `onRunSkill` is provided. */
  readonly itemSkills?: readonly NogginSkillOption[];
  /** Invoked when the user triggers an item-scoped skill from this item's menu. Goes through `startWork` like {@link onStartNewSession}, under any name. */
  readonly onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  /**
   * Invoked when the user starts a new independent top-level session for this
   * item. Do it with `startWork`, on the item's spot and named
   * {@link SESSION_WORK}, so every row and card for the item shows it.
   */
  readonly onStartNewSession?: (target: NogginSkillItemTarget) => void;
  /** Invoked after any menu item's `onClick` fires (e.g. closing an imperative host menu). */
  readonly onAfterMenuClick?: () => void;
  /** Invoked immediately before any menu item's `onClick` fires (e.g. recording the acting row id). */
  readonly onBeforeMenuClick?: () => void;
}

/** The item-scoped skills an item offers, for the item card. */
export interface ItemSkillMenu {
  readonly label: string;
  readonly icon: string;
  readonly target: NogginSkillItemTarget;
  readonly skills: readonly NogginSkillOption[];
  readonly onRunSkill: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
}

export interface ItemCommands {
  /** The item's row in the tree (absent for missing items). */
  readonly node?: NogginNode;
  /** Full canonical menu entries (right-click / kebab). */
  readonly menuEntries: readonly TreeContextMenuEntry[];
  /** Item-scoped skills, when any can run on this item. */
  readonly skillMenu?: ItemSkillMenu;
}

export function buildItemCommands(opts: BuildItemCommandsOptions): ItemCommands {
  const { actions, key, onBeforeMenuClick, onAfterMenuClick } = opts;
  const readOnly = isActionsReadOnly(actions);
  const wrapMenu = (fn: () => void) => () => {
    onBeforeMenuClick?.();
    fn();
    onAfterMenuClick?.();
  };

  // ── Shared top-level (context + navigation) descriptors ──────────
  const topMenuEntries: TreeContextMenuEntry[] = [];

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
  }

  if (opts.reveal) {
    const { view, onReveal } = opts.reveal;
    topMenuEntries.push({
      kind: 'submenu',
      key: 'group-reveal',
      pinId: 'item:reveal',
      label: 'Reveal in',
      icon: 'eye',
      entries: VIEW_OPTIONS.map((option) => ({
        kind: 'item',
        key: `reveal-${option.value}`,
        label: option.label,
        icon: option.icon,
        disabled: option.value === view,
        hint: option.value === view ? 'current' : undefined,
        onClick: wrapMenu(() => { onReveal(option.value); }),
      })),
    });
  }

  if (opts.onOpenDetails) {
    const runOpenDetails = opts.onOpenDetails;
    topMenuEntries.push(
      entry('open-details', 'Open details', 'note', {}, wrapMenu(runOpenDetails)),
    );
  }

  // ── Copy item key (`@`) ──────────
  const includeCopyKey = opts.copyKey !== false;
  const runCopyKey = () => {
    if (opts.onCopyKey) opts.onCopyKey(key);
    else copyText(key, () => {});
  };

  // ── Full menu entries (requires item in live noggin) ─────────────
  const noggin = actions.noggin;
  const item = noggin.findByKey(key);
  if (!item) {
    return { menuEntries: [] };
  }

  const nodes = projectTree(noggin);
  const path = noggin.pathOf(item);
  if (!path) {
    return { menuEntries: [] };
  }
  const node = findByPath(nodes, path);
  if (!node) {
    return { menuEntries: [] };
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

  const runnableSkills = opts.onRunSkill ? filterItemSkills(opts.itemSkills, node) : [];
  const skillTarget: NogginSkillItemTarget = { key: itemKey, path: node.path, title: node.title };
  const { onStartNewSession } = opts;
  if (onStartNewSession) {
    topMenuEntries.push(
      entry('start-new-session', 'Start new session', 'window', {}, wrapMenu(() => {
        noteChatLaunch(itemKey);
        onStartNewSession(skillTarget);
      })),
    );
  }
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
          wrapMenu(() => {
            if (mode === 'nested') noteChatLaunch(itemKey);
            skillMenu.onRunSkill(skill, skillTarget, mode);
          })();
        }, skillTarget),
      }
    : null;
  const navAndSkillEntries: TreeContextMenuEntry[] = [
    ...topMenuEntries,
    ...(skillSubmenuEntry ? [skillSubmenuEntry] : []),
  ];

  const { onAddSibling } = opts;
  const addEntries: TreeContextMenuEntry[] = [
    entry('add-after', 'Sibling after', 'add',
      { shortcut: 'Enter', disabled: readOnly },
      wrapMenu(() => { void (onAddSibling ? onAddSibling({ afterKey: key }) : actions.addSiblingAfter(key)); })),
    entry('add-before', 'Sibling before', 'add',
      { shortcut: 'Shift+Enter', disabled: readOnly },
      wrapMenu(() => { void (onAddSibling ? onAddSibling({ beforeKey: key }) : actions.addSiblingBefore(key)); })),
    entry('add-child', 'Child', 'add',
      { shortcut: 'Ctrl+Enter', disabled: readOnly },
      wrapMenu(opts.onAddChild ?? (() => { void actions.addChild(key); }))),
    entry('add-first', 'First sibling', 'add',
      { shortcut: 'Ctrl+Home', disabled: readOnly },
      wrapMenu(() => { void (onAddSibling ? onAddSibling({ beforeKey: siblings[0]!.key }) : actions.addFirstSibling(key)); })),
    entry('add-last', 'Last sibling', 'add',
      { shortcut: 'Ctrl+End', disabled: readOnly },
      wrapMenu(() => {
        void (onAddSibling ? onAddSibling({ afterKey: siblings[siblings.length - 1]!.key }) : actions.addLastSibling(key));
      })),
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

  return { node, menuEntries, skillMenu };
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
