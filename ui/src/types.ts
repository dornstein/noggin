import type { Attachment, HistoryEntry, ItemStatus } from '@noggin/engine';

/**
 * Shape of a tree node the components consume. Mirrors the engine's
 * ViewNode but only the fields the UI actually renders, so callers
 * can adapt their own snapshots to it without coupling to the engine
 * type directly.
 */
export interface NogginNode {
  /**
   * Row id, unique per place the row appears; used as the react-arborist
   * node id. Equals `key` for an item's home row. Rows shown under a link
   * repeat their items' keys, so they get the link row's id plus `>` as a
   * prefix.
   */
  id: string;
  /** Stable opaque key of the item (or link) this row stands for. */
  key: string;
  /** Outline-number path of the row, like `1.2.3`. */
  path: string;
  /** The item's title. */
  title: string;
  /** Where the item's work stands. */
  status: ItemStatus;
  /** True while the item is paused (absent otherwise). */
  paused?: boolean;
  /** True while the item is archived (absent otherwise). */
  archived?: boolean;
  /** True when the item isn't done and at least one of its prerequisites isn't done. */
  waiting?: boolean;
  /** Number of notes attached. */
  noteCount: number;
  /** Children (recursive). Empty array = leaf in the arborist sense. */
  children: NogginNode[];
  /**
   * Set when this row is a link: a second place showing the item with
   * this key (the same item, not a copy). `title`, `status`, `paused`,
   * `waiting`, `noteCount`, and `children` are that item's, so the item's
   * descendants show under the link as well as under the item. Item
   * actions on the row's key (rename, done, note) act on the
   * linked item; move and delete act on the link itself.
   */
  linkTo?: string;
}

/** Item shape the details pane expects. Subset of the engine's Item. */
export interface NogginDetailsItem {
  key: string;
  path: string;
  title: string;
  status: ItemStatus;
  /** True while the item is paused (absent otherwise). */
  paused?: boolean;
  /** True while the item is archived (absent otherwise). */
  archived?: boolean;
  history: HistoryEntry[];
  /** Whether the item has a previous / next sibling (for reorder buttons). */
  hasPrevSibling: boolean;
  hasNextSibling: boolean;
  /**
   * Set when this row is a link: the item it links to, by key and by
   * that item's own path (null if it can't be found). `key` and `path`
   * above are the link's own; `title`, `status`, `paused`, and `history`
   * are the linked item's.
   */
  linkTo?: { key: string; path: string | null };
  /**
   * The links that point at this item, each by its own key and path
   * (null if it can't be found), and the title of the item it sits
   * under (absent for a top-level link). Leaves out the selected row
   * itself when that row is one of them.
   */
  linkedFrom?: Array<{ key: string; path: string | null; parentTitle?: string }>;
  /** True when the item isn't done and at least one of its prerequisites isn't done. */
  waiting?: boolean;
  /**
   * The items this item waits on (the linked item's, for a link), in
   * order.
   */
  prerequisites?: NogginRelatedItem[];
  /** The items that wait on this item (on the linked item, for a link). */
  prerequisiteFor?: NogginRelatedItem[];
  /** Files or URLs attached to this item (the linked item's, for a link). */
  attachments?: Attachment[];
  /**
   * Who changed the item most recently (the linked item, for a link),
   * e.g. `user` or `agent:copilot/<session>`, and when. Absent on
   * items no stamped verb has touched.
   */
  lastChangedBy?: string;
  lastChangedAt?: string;
}

/**
 * An item the details pane lists as related to the shown one: by key,
 * path (null if it can't be found), title, and state (`waiting` when it
 * is itself waiting on a prerequisite).
 */
export interface NogginRelatedItem {
  key: string;
  path: string | null;
  title: string;
  status: ItemStatus;
  paused?: boolean;
  archived?: boolean;
  waiting?: boolean;
}

/** A move intent the tree emits on drag-drop. */
export interface NogginMoveIntent {
  /** Key of the entry being moved. */
  fromKey: string;
  /** Whether the user dropped the item between rows (line) or onto a row. */
  kind: 'before' | 'after' | 'into';
  /** Key of the anchor entry the drop targeted. */
  anchorKey: string;
  /** Canonical row id of the anchor row (for keeping selection near a link row). */
  anchorId?: string;
}

/**
 * Keyboard gestures the tree forwards to the host when a row has focus.
 *
 * Naming convention:
 *   - `addX` gestures create a new item relative to the focused row.
 *     Hosts typically run a verb, capture the new item's key, and
 *     switch the new row into inline-rename mode.
 *   - `moveX` gestures relocate the focused row. The host should keep
 *     selection/focus on the moved item afterwards.
 *   - `delete`, `toggleDone`, `rename` are local edits of the focused row.
 */
export type TreeGesture =
  | 'addSiblingAfter'   // Enter
  | 'addSiblingBefore'  // Shift+Enter
  | 'addChild'          // Ctrl+Enter
  | 'addFirstSibling'   // Ctrl+Home  (new item becomes first among focused row's siblings)
  | 'addLastSibling'    // Ctrl+End   (new item becomes last among focused row's siblings)
  | 'moveUp'            // Alt+Up
  | 'moveDown'          // Alt+Down
  | 'demote'            // Tab        (nest under previous sibling)
  | 'promote'           // Shift+Tab  (out to parent's level)
  | 'moveToFirst'       // Alt+Home
  | 'moveToLast'        // Alt+End
  | 'rename'            // F2
  | 'toggleDone'        // Space
  | 'delete';           // Delete

/**
 * @public
 * One entry in the tree's right-click context menu (and the details
 * pane's actions menu). The menu vocabulary is owned by `NogginTree`
 * and `NogginDetails` — hosts receive these via the optional
 * `renderContextMenu` prop and decide how to display them, but they
 * cannot construct, reorder, or relabel entries.
 *
 * Kinds:
 *   - `'item'`: a real menu item. Call `onClick()` to run the
 *     action; the component dismisses itself.
 *   - `'checkbox'`: a toggleable item with a tick on the left when
 *     `checked` is true. `onCheckedChange(next)` fires the toggle.
 *   - `'radio'`: identical look to `checkbox` but semantically a
 *     mutually-exclusive choice within a group. `groupKey` ties the
 *     radios together; only the entry whose `value` matches
 *     `groupValue` renders selected. `onSelectValue(value)` fires
 *     the choice.
 *   - `'header'`: an in-menu section label. Not interactive.
 *   - `'separator'`: a visual separator.
 */
export type TreeContextMenuEntry =
  | {
      readonly kind: 'item';
      readonly key: string;
      readonly label: string;
      /** Optional secondary description shown below the label inside the menu item. */
      readonly description?: string;
      /** Optional inline metadata shown beside the label (e.g. relative time or provider hint). */
      readonly hint?: string;
      /** Optional tooltip text shown when hovering the menu entry. */
      readonly title?: string;
      /** Codicon name. */
      readonly icon?: string;
      /** Display-only keyboard shortcut hint, e.g. `'Ctrl+Enter'`. */
      readonly shortcut?: string;
      /** Render as a destructive action (red text). */
      readonly danger?: boolean;
      /** Grey out; clicks ignored. */
      readonly disabled?: boolean;
      /** Run the verb AND dismiss the menu. Idempotent if `disabled`. */
      readonly onClick: () => void;
    }
  | {
      readonly kind: 'submenu';
      readonly key: string;
      readonly label: string;
      /** Optional inline hint shown beside the group label (e.g. active view name). */
      readonly hint?: string;
      /** Optional tooltip text shown when hovering the group row. */
      readonly title?: string;
      /** Codicon name. */
      readonly icon?: string;
      /** Grey out; submenu will not open or expand. */
      readonly disabled?: boolean;
      /** Stable persistence key for the inline-pin toggle (defaults to `key`). */
      readonly pinId?: string;
      /** Optional extra CSS class applied to the flyout `SubContent` popup. */
      readonly contentClassName?: string;
      readonly entries: readonly TreeContextMenuEntry[];
    }
  | {
      readonly kind: 'checkbox';
      readonly key: string;
      readonly label: string;
      readonly checked: boolean;
      /** Optional Codicon name rendered beside the checkmark column. */
      readonly icon?: string;
      /** Optional tooltip text shown when hovering the checkbox entry. */
      readonly title?: string;
      readonly disabled?: boolean;
      readonly shortcut?: string;
      /** Fires with the new state. The menu stays open after a toggle
       *  so the user can flip several at once. */
      readonly onCheckedChange: (next: boolean) => void;
    }
  | {
      readonly kind: 'radio';
      readonly key: string;
      readonly label: string;
      /** Optional Codicon name rendered beside the selection tick. */
      readonly icon?: string;
      /** Optional secondary description shown below the label. */
      readonly description?: string;
      /** Identifies the mutually-exclusive group. Every radio in a
       *  contiguous block sharing a `groupKey` is one group; the
       *  consumer hands back the selected `value` via
       *  `onSelectValue`. */
      readonly groupKey: string;
      readonly value: string;
      /** The currently-selected value within `groupKey`. Set this to
       *  the same value on every radio in the group so the rendered
       *  state is consistent. */
      readonly groupValue: string;
      readonly disabled?: boolean;
      readonly onSelectValue: (value: string) => void;
    }
  | {
      readonly kind: 'skill-split';
      readonly key: string;
      readonly skill: NogginSkillOption;
      /** Target item when invoked at item scope; omitted for whole-noggin skills. */
      readonly target?: NogginSkillItemTarget;
      /** Invoke the skill in the selected (or remembered) mode. */
      readonly onRun: (mode: NogginSkillRunMode) => void;
    }
  | {
      readonly kind: 'header';
      readonly key: string;
      readonly label: string;
    }
  | {
      readonly kind: 'separator';
      readonly key: string;
    };

/**
 * @public
 * Argument bag passed to a host's `renderContextMenu` override on
 * `NogginTree` / `NogginDetails`. The host renders the popup however
 * it wants (native VS Code menu, custom themed popup, mobile sheet,
 * etc.) and dispatches `entry.onClick()` when the user picks an
 * item. The host must call `onClose()` when dismissed without a pick
 * (outside-click, Escape, blur). Item picks dismiss automatically.
 */
export interface TreeContextMenuRenderProps {
  /** Viewport-relative anchor in CSS pixels. Pre-clamped by the caller. */
  readonly position: { x: number; y: number };
  /** The canonical menu entries the surrounding component produced. */
  readonly entries: readonly TreeContextMenuEntry[];
  /** Dismiss the menu without firing any action. */
  readonly onClose: () => void;
}

/** @public Where a noggin skill can be invoked: whole noggin, one item/branch, or both. */
export type NogginSkillScope = 'noggin' | 'item' | 'both';

/** @public Layer a noggin skill comes from, in precedence order: noggin > user > builtin. */
export type NogginSkillLayer = 'builtin' | 'user' | 'noggin';

/** @public Compact skill descriptor surfaced in canvas menus and item context menus. */
export interface NogginSkillOption {
  readonly name: string;
  readonly description: string;
  readonly scope: NogginSkillScope;
  readonly layer: NogginSkillLayer;
  /** Optional full markdown instructions body (shown in AboutSkillDialog). */
  readonly body?: string;
}

/** @public Target item passed to `onRunSkill` when invoked from an item row or details menu. */
export interface NogginSkillItemTarget {
  readonly key: string;
  readonly path: string;
  readonly title: string;
}

/** @public Execution mode for a skill split control (`workflow`, `session`, `chat`, or `copy`). */
export type NogginSkillRunMode = 'workflow' | 'session' | 'chat' | 'copy';

/** @public Lifecycle status of a workflow-executed skill run. */
export type NogginWorkflowStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'paused'
  | 'halted'
  | 'cancelled'
  | 'error';

/** @public Live or persisted state of one workflow-executed skill run surfaced as a collaborator. */
export interface NogginWorkflowRun {
  /** Stable workflow run ID. */
  readonly runId: string;
  /** Matching collaborator identity recorded on the noggin (`workflow:copilot/<runId>`). */
  readonly collaboratorId: string;
  /** Target noggin URI. */
  readonly nogginUri: string;
  /** Skill name executed by this run. */
  readonly skillName: string;
  /** Disambiguated collaborator display name (e.g. `decompose: Birthday Party #2`). */
  readonly displayName?: string;
  /** Optional target item key when invoked at item scope. */
  readonly itemKey?: string;
  /** Optional human-readable target item label (e.g. `33.4 Increment 3`). */
  readonly itemLabel?: string;
  /** Optional extra instructions provided at launch. */
  readonly extraInstructions?: string;
  /** Owning Copilot session ID. */
  readonly sessionId?: string;
  /** True when the current session owns this run and can pause/resume/cancel it. */
  readonly canControl?: boolean;
  readonly status: NogginWorkflowStatus;
  readonly phase?: string;
  readonly latestActivity?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly completedAt?: string;
  readonly durationMs?: number;
  /** Captured Markdown output when completed. */
  readonly output?: string;
  /** Error message when failed/halted. */
  readonly error?: string;
  /** True when completed output has not been viewed yet. */
  readonly unread?: boolean;
  /** True while this workflow run is archived (hidden from active surfaces; restorable from Noggin settings). */
  readonly archived?: boolean;
}

/** @public Host callbacks wired into collaborator hover cards, {@link WorkflowOutputDialog}, and {@link PerNogginSettings}. */
export interface NogginWorkflowActions {
  readonly onViewOutput?: (run: NogginWorkflowRun) => void;
  readonly onPause?: (run: NogginWorkflowRun) => void | Promise<void>;
  readonly onResume?: (run: NogginWorkflowRun) => void | Promise<void>;
  readonly onCancel?: (run: NogginWorkflowRun) => void | Promise<void>;
  readonly onRerun?: (run: NogginWorkflowRun) => void | Promise<void>;
  readonly onSendToChat?: (run: NogginWorkflowRun) => void | Promise<void>;
  readonly onSaveOutput?: (run: NogginWorkflowRun) => void | Promise<void>;
  readonly onArchive?: (run: NogginWorkflowRun) => void | Promise<void>;
  readonly onRestore?: (run: NogginWorkflowRun) => void | Promise<void>;
}


