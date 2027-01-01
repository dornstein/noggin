// NogginActions — the verb-dispatch surface UI components consume.
//
// One method per logical user intent. Components and hosts invoke
// the same methods regardless of how the user expressed the intent
// (click, menu pick, keyboard shortcut, drag-drop). The actions
// surface translates intents into one or more engine verb calls and
// returns a typed result describing what happened.
//
// Keys, not paths:
//   Paths shift under structural changes; keys don't. Every method
//   takes a `NogginItemKey` and resolves to a path internally for
//   the engine call. Drag-drop, menu picks, the keyboard handler —
//   all hand the action a key and trust it to survive intermediate
//   re-numbering.
//
// Pure dispatch — no UI state, no React hooks. Components own
// selection / rename-mode state separately as controlled props.
//
// The factory below builds a default `NogginActions` bound to a
// `Noggin`. Hosts decorate the returned object to add pre-flight
// confirmation or wrap individual methods. Slow and failed edits show
// on the item they were made to (see work.ts), so hosts and components
// don't report them, and needn't handle a rejection.

import type { Attachment, CancelOptions, Entry, ItemKey, Noggin } from '@noggin/engine';
import { itemSpot, quickAddSpot, spotForItem, startWork, type WorkSpec } from './work.js';

/**
 * @public
 * Stable identifier for a noggin item. Re-exported from the engine
 * so UI consumers have one consistent name in this layer.
 */
export type NogginItemKey = ItemKey;

// ── Result envelopes ────────────────────────────────────────────────

/** @public Outcome of an `add*` action. `newKey` is null when the
 *  action was a no-op (e.g. add-first against an item that has no
 *  siblings to anchor against; the impl falls back to addChild in
 *  that case but documents the contract conservatively). */
export interface AddResult { newKey: NogginItemKey | null }

/** @public Options for {@link NogginActions.quickAdd}. */
export interface QuickAddOptions {
  /** Non-empty, single-line title for the new item. */
  title: string;
  /** Multi-line Markdown description. */
  description?: string;
  /** Initial status (defaults to `'pending'`). */
  status?: 'draft' | 'pending' | 'in_progress' | 'done';
  /** Create the item paused (ignored when `status` is `'done'`). */
  paused?: boolean;
  /** Optional parent key; omit or pass `null` to add at the end of the top level. */
  parentKey?: NogginItemKey | null;
  /** Add right after this item or link, as its sibling. Takes precedence over `parentKey`. */
  afterKey?: NogginItemKey;
  /** Add right before this item or link, as its sibling. Takes precedence over `afterKey` and `parentKey`. */
  beforeKey?: NogginItemKey;
}

/** Where a quick add goes; undefined means the end of the top level. */
function quickAddPlacement(noggin: Noggin, { parentKey, afterKey, beforeKey }: QuickAddOptions) {
  if (beforeKey && noggin.findByKey(beforeKey)) return { kind: 'before' as const, anchor: beforeKey };
  if (afterKey && noggin.findByKey(afterKey)) return { kind: 'after' as const, anchor: afterKey };
  if (parentKey && noggin.findByKey(parentKey)) return { kind: 'into' as const, anchor: parentKey };
  return undefined;
}

/** @public Outcome of a `move*` action. `movedKey` is null when the
 *  move was a no-op (e.g. moveUp on the first sibling). */
export interface MoveResult { movedKey: NogginItemKey | null }

/** @public Outcome of `delete`. `fallbackFocusKey` is the row a host
 *  should focus after the deletion lands — next sibling, then prev,
 *  then parent, then null when the tree is empty. Computed against
 *  the tree state at action time. */
export interface DeleteResult {
  deletedKey: NogginItemKey;
  fallbackFocusKey: NogginItemKey | null;
}

/** @public Outcome of `toggleDone`. */
export interface ToggleDoneResult { key: NogginItemKey; nowDone: boolean }

/** @public Outcome of `setStatus`. */
export interface SetStatusResult { key: NogginItemKey; status: 'draft' | 'pending' | 'in_progress' }

/** @public Outcome of `setPaused`. */
export interface SetPausedResult { key: NogginItemKey; paused: boolean }

/** @public Outcome of `setArchived`. */
export interface SetArchivedResult { key: NogginItemKey; archived: boolean }

/** @public Outcome of `setDescription`. */
export interface SetDescriptionResult { key: NogginItemKey; description: string }

/** @public Outcome of `rename`. */
export interface RenameResult { key: NogginItemKey; title: string }

/** @public Outcome of `appendNote`. */
export interface AppendNoteResult { key: NogginItemKey }

/** @public Outcome of `link`. `linkKey` is the new link's key, or null
 *  when nothing was created. */
export interface LinkResult { linkKey: NogginItemKey | null }

/** @public Outcome of `addPrerequisite` / `removePrerequisite`. */
export interface PrerequisiteResult { key: NogginItemKey; prerequisiteKey: NogginItemKey }

/** @public Outcome of `addAttachment` / `addAttachments` / `removeAttachment`. */
export interface AttachmentResult { key: NogginItemKey; targets: string[] }

/**
 * @public
 * The item most recently picked with the context menu's "Copy
 * reference". Not the system clipboard: it lives on the actions object,
 * so every menu built from that object (or a wrapper that carries this
 * field over) sees the same copied item.
 */
export interface CopiedReference {
  get(): NogginItemKey | null;
  set(key: NogginItemKey | null): void;
}

// ── Actions interface ───────────────────────────────────────────────

/**
 * @public
 * The verb-dispatch surface every UI component consumes. One method
 * per logical user intent — invoke from a click, a menu pick, a
 * keyboard shortcut, anywhere.
 *
 * Each method returns a typed result so hosts can drive follow-on
 * UI state (rename mode for new rows, focus restoration after
 * delete, etc.) without needing a separate callback channel.
 *
 * After a failure the promise stays pending, because the user can still
 * try again, and it rejects once they dismiss the error. So don't hold up
 * the UI waiting for it.
 *
 * Engine-side these turn into one or more verb calls. That
 * translation is the only thing this object does. It holds no
 * React and no event listeners; its only state is
 * {@link NogginActions.copiedReference}.
 */
export interface NogginActions {
  /**
   * The bound noggin. Components and helpers (`buildTreeMenuEntries`)
   * reach through to it for read-only state (sibling indices, etc.). Read-only by convention \u2014 always mutate
   * via the action methods below so slow and failed edits show.
   */
  readonly noggin: Noggin;

  /** True when the bound noggin is read-only. */
  readonly readOnly?: boolean;

  /**
   * The item picked with "Copy reference", shared by the tree's and the
   * details pane's menus. Wrappers must carry this same object over
   * (spreading the actions does) so the menus keep sharing it.
   */
  readonly copiedReference: CopiedReference;

  // ── Item-local intents ────────────────────────────────────────────

  /** Set an item's title. */
  rename(key: NogginItemKey, newTitle: string): Promise<RenameResult>;

  /** Set or clear (when blank) an item's multi-line Markdown description. */
  setDescription?(key: NogginItemKey, description: string): Promise<SetDescriptionResult>;

  /** Flip an item's done state. `currentlyDone` is the state at
   *  invocation time so the impl picks the correct verb (done vs
   *  edit-open). */
  toggleDone(key: NogginItemKey, currentlyDone: boolean): Promise<ToggleDoneResult>;

  /** Mark an item done. Refused (like the `done` verb) while it has
   *  open subitems or open prerequisites, unless `force` is set, which
   *  closes just this item and leaves the rest open. */
  markDone(key: NogginItemKey, opts?: { force?: boolean; archived?: boolean }): Promise<ToggleDoneResult>;

  /** Set an item's open status (`draft`, `pending`, or `in_progress`).
   *  Closing goes through `toggleDone` / `markDone`. Optional `opts.paused`
   *  and `opts.archived` set or clear flags in the same atomic edit. */
  setStatus(
    key: NogginItemKey,
    status: 'draft' | 'pending' | 'in_progress',
    opts?: { paused?: boolean; archived?: boolean },
  ): Promise<SetStatusResult>;

  /** Pause (`true`) or resume (`false`) an item. Its status is kept. */
  setPaused(key: NogginItemKey, paused: boolean, opts?: { archived?: boolean }): Promise<SetPausedResult>;

  /** Archive (`true`) or unarchive (`false`) an item. Optional `subtree`
   *  cascades to descendants; `force` archives the item alone despite
   *  unarchived descendants. */
  setArchived(
    key: NogginItemKey,
    archived: boolean,
    opts?: { subtree?: boolean; force?: boolean },
  ): Promise<SetArchivedResult>;

  /** Make `prerequisiteKey`'s item a prerequisite of `key`'s item (the
   *  linked items, for links). Refused if it would form a loop. */
  addPrerequisite(key: NogginItemKey, prerequisiteKey: NogginItemKey): Promise<PrerequisiteResult>;

  /** Stop `key`'s item from waiting on `prerequisiteKey`'s item. */
  removePrerequisite(key: NogginItemKey, prerequisiteKey: NogginItemKey): Promise<PrerequisiteResult>;

  /** Attach one file or URL to `key`'s item (the linked item, for a link). */
  addAttachment(key: NogginItemKey, attachment: string | Attachment): Promise<AttachmentResult>;

  /** Attach one or more files or URLs in a single atomic edit. */
  addAttachments(key: NogginItemKey, attachments: ReadonlyArray<string | Attachment>): Promise<AttachmentResult>;

  /** Remove an attachment by its `target` string from `key`'s item. */
  removeAttachment(key: NogginItemKey, target: string): Promise<AttachmentResult>;

  /** Remove an item. `hasChildren` selects the recursive flag.
   *  The result includes a `fallbackFocusKey` for the host to
   *  focus after the deletion lands. */
  delete(key: NogginItemKey, hasChildren: boolean): Promise<DeleteResult>;

  /** Restore a deleted item (and any descendants deleted with it) from tombstones. */
  restore?(key: NogginItemKey): Promise<{ restoredKey: NogginItemKey | null }>;

  /** Append a timestamped note. */
  appendNote(key: NogginItemKey, markdown: string): Promise<AppendNoteResult>;

  // ── Structural intents (anchor computed from tree state) ─────────

  /** Create a new sibling immediately after this item. */
  addSiblingAfter(key: NogginItemKey): Promise<AddResult>;

  /** Create a new sibling immediately before this item. */
  addSiblingBefore(key: NogginItemKey): Promise<AddResult>;

  /** Create a new child of this item (last position). */
  addChild(key: NogginItemKey): Promise<AddResult>;

  /** Create a new sibling at the start of this item's sibling list. */
  addFirstSibling(key: NogginItemKey): Promise<AddResult>;

  /** Create a new sibling at the end of this item's sibling list. */
  addLastSibling(key: NogginItemKey): Promise<AddResult>;

  /** Create a new item immediately with a title (at top level or under `parentKey`),
   *  without entering inline rename mode. */
  quickAdd(opts: QuickAddOptions): Promise<AddResult>;

  /** Swap this item with its previous sibling. */
  moveUp(key: NogginItemKey): Promise<MoveResult>;

  /** Swap this item with its next sibling. */
  moveDown(key: NogginItemKey): Promise<MoveResult>;

  /** Move this item to the first position in its sibling list. */
  moveToFirst(key: NogginItemKey): Promise<MoveResult>;

  /** Move this item to the last position in its sibling list. */
  moveToLast(key: NogginItemKey): Promise<MoveResult>;

  /** Nest this item as the last child of its previous sibling. */
  demote(key: NogginItemKey): Promise<MoveResult>;

  /** Pop this item out to its grandparent's level (immediately after
   *  its current parent). */
  promote(key: NogginItemKey): Promise<MoveResult>;

  // ── Explicit placement ───────────────────────────────────────────

  /** Move an item to an explicit anchor. Used by drag-drop, batch
   *  reorder, programmatic moves — anything that already knows
   *  exactly where the item should go. */
  move(
    key: NogginItemKey,
    placement: { kind: 'before' | 'after' | 'into'; anchor: NogginItemKey },
  ): Promise<MoveResult>;

  /** Show an item in a second place: create a link to it at an explicit
   *  anchor. When `key` is itself a link, the new link points at the
   *  same item. Remove a link with `delete` on the link's key. */
  link(
    key: NogginItemKey,
    placement: { kind: 'before' | 'after' | 'into'; anchor: NogginItemKey },
  ): Promise<LinkResult>;
}

// ── Factory ────────────────────────────────────────────────────────

/**
 * @public
 * Default factory: bind every action to a {@link Noggin}. Hosts call
 * this once per open noggin and pass the result into
 * `<NogginTree actions={…}>` and `<NogginDetails actions={…}>`.
 *
 * The bound noggin is accessible via the returned object — components
 * and helpers (`buildTreeMenuEntries`) reach through to it for
 * read-only state (sibling indices, etc.).
 */
export function createNogginActions(noggin: Noggin): NogginActions {
  // Read-only gate. When the underlying noggin's provider declared
  // itself read-only (e.g. `http://`), every mutating
  // action short-circuits to a resolved-null result envelope BEFORE
  // touching the noggin. Attempting the verb would only surface a
  // `read-only` `NogginError` and — with an optimistic client like
  // `RemoteNoggin` — trigger a predict → RPC → reject → rebuild
  // cycle that can whipsaw the UI into a paint loop.
  //
  // Hosts SHOULD ALSO gate mutation affordances (menus, drag
  // targets) on `noggin.readOnly`; this guard is the safety net for
  // keyboard gestures and anything the host missed.
  const isReadOnly = noggin.readOnly === true;

  /** Carry out an edit, showing on `spot` when it's slow or fails. */
  const edit = <T>(
    spec: Omit<WorkSpec, 'edit' | 'mayFinish'>,
    fallback: T,
    run: (cancel: CancelOptions) => Promise<T>,
  ): Promise<T> => (isReadOnly
    ? Promise.resolve(fallback)
    : startWork({ ...spec, edit: true }, (signal) => run({ signal })));
  /** Changes to the item itself show wherever it does; changes to where a row is show on that row. */
  const onItem = (key: NogginItemKey) => spotForItem(noggin, key);
  const isLink = (key: NogginItemKey) => {
    const entry = noggin.findByKey(key);
    return !!entry && 'linkTo' in entry && !!entry.linkTo;
  };

  // ── Resolution helpers ───────────────────────────────────────────
  // Every action takes a key and dispatches verbs directly by stable
  // key — never converting back to outline paths (which shift when
  // concurrent sessions mutate siblings).

  const NEW_ITEM_TITLE = '';

  function entryAndSiblings(key: NogginItemKey): {
    entry: Entry;
    siblings: readonly Entry[];
    idx: number;
  } | null {
    const entry = noggin.findByKey(key);
    if (!entry) return null;
    const siblings = noggin.childrenOf(entry.parentKey ?? null);
    const idx = siblings.findIndex((s) => s.key === key);
    return { entry, siblings, idx };
  }

  // ── Method implementations ───────────────────────────────────────

  let copiedKey: NogginItemKey | null = null;

  const actions: NogginActions = {

    noggin,

    readOnly: isReadOnly,

    copiedReference: {
      get: () => copiedKey,
      set: (key) => { copiedKey = key; },
    },

    rename: (key, newTitle) => edit({ spot: onItem(key), name: 'title', doing: 'Renaming' }, { key, title: newTitle }, async (cancel) => {
      if (!noggin.findByKey(key)) return { key, title: newTitle };
      await noggin.edit({ key, title: newTitle }, cancel);
      return { key, title: newTitle };
    }),

    setDescription: (key, description) => edit({ spot: onItem(key), name: 'description', doing: 'Saving description' }, { key, description }, async (cancel) => {
      if (!noggin.findByKey(key)) return { key, description };
      await noggin.edit({ key, description }, cancel);
      return { key, description };
    }),

    toggleDone: (key, currentlyDone) => edit({ spot: onItem(key), name: 'state', doing: currentlyDone ? 'Reopening' : 'Marking done' }, { key, nowDone: currentlyDone }, async (cancel) => {
      if (!noggin.findByKey(key)) return { key, nowDone: !currentlyDone };
      if (currentlyDone) await noggin.edit({ key, status: 'pending' }, cancel);
      else await noggin.done({ key }, cancel);
      return { key, nowDone: !currentlyDone };
    }),

    setStatus: (key, status, opts) => edit({ spot: onItem(key), name: 'state', doing: 'Changing state' }, { key, status }, async (cancel) => {
      if (noggin.findByKey(key)) {
        await noggin.edit({
          key,
          status,
          ...(opts?.paused !== undefined ? { paused: opts.paused } : {}),
          ...(opts?.archived !== undefined ? { archived: opts.archived } : {}),
        }, cancel);
      }
      return { key, status };
    }),

    setPaused: (key, paused, opts) => edit({ spot: onItem(key), name: 'state', doing: paused ? 'Pausing' : 'Resuming' }, { key, paused }, async (cancel) => {
      if (noggin.findByKey(key)) {
        await noggin.edit({
          key,
          paused,
          ...(opts?.archived !== undefined ? { archived: opts.archived } : {}),
        }, cancel);
      }
      return { key, paused };
    }),

    setArchived: (key, archived, opts) => edit({ spot: onItem(key), name: 'state', doing: archived ? 'Archiving' : 'Unarchiving' }, { key, archived }, async (cancel) => {
      if (noggin.findByKey(key)) {
        await noggin.edit({
          key,
          archived,
          ...(opts?.subtree ? { subtree: true } : {}),
          ...(opts?.force ? { force: true } : {}),
        }, cancel);
      }
      return { key, archived };
    }),

    markDone: (key, opts = {}) => edit({ spot: onItem(key), name: 'state', doing: 'Marking done' }, { key, nowDone: false }, async (cancel) => {
      if (!noggin.findByKey(key)) return { key, nowDone: false };
      if (opts.archived !== undefined) {
        await noggin.edit({
          key,
          status: 'done',
          archived: opts.archived,
          ...(opts.force ? { force: true } : {}),
        }, cancel);
      } else {
        await noggin.done({ key, ...(opts.force ? { force: true } : {}) }, cancel);
      }
      return { key, nowDone: true };
    }),

    addPrerequisite: (key, prerequisiteKey) => edit({ spot: onItem(key), name: `prerequisite:${prerequisiteKey}`, doing: 'Adding prerequisite' }, { key, prerequisiteKey }, async (cancel) => {
      if (!noggin.findByKey(key) || !noggin.findByKey(prerequisiteKey)) return { key, prerequisiteKey };
      await noggin.edit({ key, addPrerequisites: [prerequisiteKey] }, cancel);
      return { key, prerequisiteKey };
    }),

    removePrerequisite: (key, prerequisiteKey) => edit({ spot: onItem(key), name: `prerequisite:${prerequisiteKey}`, doing: 'Removing prerequisite' }, { key, prerequisiteKey }, async (cancel) => {
      if (!noggin.findByKey(key) || !noggin.findByKey(prerequisiteKey)) return { key, prerequisiteKey };
      await noggin.edit({ key, removePrerequisites: [prerequisiteKey] }, cancel);
      return { key, prerequisiteKey };
    }),

    addAttachment: (key, attachment) => {
      const target = typeof attachment === 'string' ? attachment : attachment.target;
      return edit({ spot: onItem(key), name: `attachment:${target}`, doing: 'Attaching' }, { key, targets: [] }, async (cancel) => {
        if (!noggin.findByKey(key)) return { key, targets: [] };
        await noggin.edit({ key, addAttachments: [attachment] }, cancel);
        return { key, targets: [target] };
      });
    },

    addAttachments: (key, attachments) => {
      const list = [...attachments];
      const targets = list.map((a) => (typeof a === 'string' ? a : a.target));
      if (list.length === 0) return Promise.resolve({ key, targets: [] });
      const name = `attachment:${targets.join(' ')}`;
      return edit({ spot: onItem(key), name, doing: 'Attaching' }, { key, targets: [] }, async (cancel) => {
        if (!noggin.findByKey(key)) return { key, targets: [] };
        await noggin.edit({ key, addAttachments: list }, cancel);
        return { key, targets };
      });
    },

    removeAttachment: (key, target) => edit({ spot: onItem(key), name: `attachment:${target}`, doing: 'Removing attachment' }, { key, targets: [] }, async (cancel) => {
      if (!noggin.findByKey(key)) return { key, targets: [] };
      await noggin.edit({ key, removeAttachments: [target] }, cancel);
      return { key, targets: [target] };
    }),

    delete: (key, hasChildren) => edit({ spot: itemSpot(key), name: 'delete', doing: isLink(key) ? 'Removing link' : 'Deleting' }, { deletedKey: key, fallbackFocusKey: null }, async (cancel) => {
      const resolved = entryAndSiblings(key);
      let fallbackFocusKey: NogginItemKey | null = null;
      if (resolved) {
        const { entry, siblings, idx } = resolved;
        const fallback = siblings[idx + 1] ?? siblings[idx - 1] ?? (entry.parentKey ? noggin.findByKey(entry.parentKey) : null);
        fallbackFocusKey = fallback?.key ?? null;
        await noggin.delete({ key, recursive: hasChildren }, cancel);
      }
      return { deletedKey: key, fallbackFocusKey };
    }),

    restore: (key) => edit({ spot: itemSpot(key), name: 'delete', doing: 'Restoring' }, { restoredKey: null as string | null }, async (cancel) => {
      const res = await noggin.restore({ key }, cancel);
      return { restoredKey: res.restoredKey };
    }),

    appendNote: (key, text) => edit({ spot: onItem(key), doing: 'Adding note' }, { key }, async (cancel) => {
      if (!noggin.findByKey(key)) return { key };
      await noggin.note({ key, text }, cancel);
      return { key };
    }),

    addSiblingAfter: (key) => edit({ spot: itemSpot(key), doing: 'Adding item' }, { newKey: null }, async (cancel) => {
      if (!noggin.findByKey(key)) return { newKey: null };
      const r = await noggin.add({ title: NEW_ITEM_TITLE, placement: { kind: 'after', anchor: key } }, cancel);
      return { newKey: r.targetKey };
    }),

    addSiblingBefore: (key) => edit({ spot: itemSpot(key), doing: 'Adding item' }, { newKey: null }, async (cancel) => {
      if (!noggin.findByKey(key)) return { newKey: null };
      const r = await noggin.add({ title: NEW_ITEM_TITLE, placement: { kind: 'before', anchor: key } }, cancel);
      return { newKey: r.targetKey };
    }),

    addChild: (key) => edit({ spot: onItem(key), doing: 'Adding item' }, { newKey: null }, async (cancel) => {
      if (!noggin.findByKey(key)) return { newKey: null };
      const r = await noggin.add({ title: NEW_ITEM_TITLE, placement: { kind: 'into', anchor: key } }, cancel);
      return { newKey: r.targetKey };
    }),

    addFirstSibling: (key) => edit({ spot: itemSpot(key), doing: 'Adding item' }, { newKey: null }, async (cancel) => {
      const resolved = entryAndSiblings(key);
      if (!resolved) return { newKey: null };
      const first = resolved.siblings[0];
      if (!first) return { newKey: null };
      const r = await noggin.add({ title: NEW_ITEM_TITLE, placement: { kind: 'before', anchor: first.key } }, cancel);
      return { newKey: r.targetKey };
    }),

    addLastSibling: (key) => edit({ spot: itemSpot(key), doing: 'Adding item' }, { newKey: null }, async (cancel) => {
      const resolved = entryAndSiblings(key);
      if (!resolved) return { newKey: null };
      const last = resolved.siblings[resolved.siblings.length - 1];
      if (!last) return { newKey: null };
      const r = await noggin.add({ title: NEW_ITEM_TITLE, placement: { kind: 'after', anchor: last.key } }, cancel);
      return { newKey: r.targetKey };
    }),

    quickAdd: (opts) => {
      const { title, description, status, paused } = opts;
      const trimmed = title.trim();
      if (!trimmed) return Promise.resolve({ newKey: null });
      const from = quickAddPlacement(noggin, opts)?.anchor;
      const spot = from ? itemSpot(from) : quickAddSpot(noggin);
      return edit({ spot, doing: `Adding "${trimmed}"` }, { newKey: null }, async (cancel) => {
        const placement = quickAddPlacement(noggin, opts);
        const r = await noggin.add({
          title: trimmed,
          ...(description ? { description } : {}),
          ...(status && status !== 'pending' ? { status } : {}),
          ...(paused && status !== 'done' ? { paused: true } : {}),
          ...(placement ? { placement } : {}),
        }, cancel);
        return { newKey: r.targetKey };
      });
    },

    moveUp: (key) => edit({ spot: itemSpot(key), name: 'move', doing: 'Moving' }, { movedKey: null }, async (cancel) => {
      const resolved = entryAndSiblings(key);
      if (!resolved || resolved.idx <= 0) return { movedKey: null };
      const prev = resolved.siblings[resolved.idx - 1]!;
      await noggin.move({ key, placement: { kind: 'before', anchor: prev.key } }, cancel);
      return { movedKey: key };
    }),

    moveDown: (key) => edit({ spot: itemSpot(key), name: 'move', doing: 'Moving' }, { movedKey: null }, async (cancel) => {
      const resolved = entryAndSiblings(key);
      if (!resolved || resolved.idx < 0 || resolved.idx >= resolved.siblings.length - 1) return { movedKey: null };
      const next = resolved.siblings[resolved.idx + 1]!;
      await noggin.move({ key, placement: { kind: 'after', anchor: next.key } }, cancel);
      return { movedKey: key };
    }),

    moveToFirst: (key) => edit({ spot: itemSpot(key), name: 'move', doing: 'Moving' }, { movedKey: null }, async (cancel) => {
      const resolved = entryAndSiblings(key);
      if (!resolved || resolved.idx <= 0) return { movedKey: null };
      const first = resolved.siblings[0]!;
      await noggin.move({ key, placement: { kind: 'before', anchor: first.key } }, cancel);
      return { movedKey: key };
    }),

    moveToLast: (key) => edit({ spot: itemSpot(key), name: 'move', doing: 'Moving' }, { movedKey: null }, async (cancel) => {
      const resolved = entryAndSiblings(key);
      if (!resolved || resolved.idx < 0 || resolved.idx >= resolved.siblings.length - 1) return { movedKey: null };
      const last = resolved.siblings[resolved.siblings.length - 1]!;
      await noggin.move({ key, placement: { kind: 'after', anchor: last.key } }, cancel);
      return { movedKey: key };
    }),

    demote: (key) => edit({ spot: itemSpot(key), name: 'move', doing: 'Moving' }, { movedKey: null }, async (cancel) => {
      // Become last child of previous sibling.
      const resolved = entryAndSiblings(key);
      if (!resolved || resolved.idx <= 0) return { movedKey: null };
      const prev = resolved.siblings[resolved.idx - 1]!;
      await noggin.move({ key, placement: { kind: 'into', anchor: prev.key } }, cancel);
      return { movedKey: key };
    }),

    promote: (key) => edit({ spot: itemSpot(key), name: 'move', doing: 'Moving' }, { movedKey: null }, async (cancel) => {
      // Become next sibling of parent.
      const entry = noggin.findByKey(key);
      if (!entry || !entry.parentKey) return { movedKey: null };
      await noggin.move({ key, placement: { kind: 'after', anchor: entry.parentKey } }, cancel);
      return { movedKey: key };
    }),

    move: (key, placement) => edit({ spot: itemSpot(key), name: 'move', doing: 'Moving' }, { movedKey: null }, async (cancel) => {
      if (!noggin.findByKey(key) || !noggin.findByKey(placement.anchor)) return { movedKey: null };
      await noggin.move({ key, placement: { kind: placement.kind, anchor: placement.anchor } }, cancel);
      return { movedKey: key };
    }),

    link: (key, placement) => edit({ spot: itemSpot(key), doing: 'Adding link' }, { linkKey: null }, async (cancel) => {
      if (!noggin.findByKey(key) || !noggin.findByKey(placement.anchor)) return { linkKey: null };
      const r = await noggin.link({ key, placement: { kind: placement.kind, anchor: placement.anchor } }, cancel);
      return { linkKey: r.targetKey };
    }),
  };

  return actions;
}
