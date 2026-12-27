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
// confirmation or wrap individual methods; the `middleware` option
// covers the common error-toast / busy-spinner case in one place.

import type { Attachment, Entry, ItemKey, Noggin } from '@noggin/engine';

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
}

/** Where a quick add goes; undefined means the end of the top level. */
export function quickAddPlacement(noggin: Noggin, { parentKey, afterKey }: QuickAddOptions) {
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
 * Engine-side these turn into one or more verb calls. That
 * translation is the only thing this object does. It holds no
 * React and no event listeners; its only state is
 * {@link NogginActions.copiedReference}.
 */
export interface NogginActions {
  /**
   * The bound noggin. Components and helpers (`buildTreeMenuEntries`)
   * reach through to it for read-only state (sibling indices, etc.). Read-only by convention \u2014 always mutate
   * via the action methods below so middleware fires uniformly.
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
  quickAdd?(opts: QuickAddOptions): Promise<AddResult>;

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

/** @public Optional knobs for {@link createNogginActions}. */
export interface CreateNogginActionsOptions {
  /**
   * Wraps every action dispatch. Hosts use this for cross-cutting
   * concerns — error toasts, busy indicators, telemetry. Errors
   * thrown inside `fn` should be re-thrown unless the middleware
   * handles them (e.g. converts to a UI message and resolves to a
   * fallback value).
   */
  middleware?: <T>(fn: () => Promise<T>) => Promise<T>;
}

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
export function createNogginActions(
  noggin: Noggin,
  opts: CreateNogginActionsOptions = {},
): NogginActions {
  const wrap = opts.middleware ?? (<T>(fn: () => Promise<T>) => fn());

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
  const skip = <T,>(fallback: T): Promise<T> => Promise.resolve(fallback);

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

    rename: (key, newTitle) => isReadOnly ? skip({ key, title: newTitle }) : wrap(async () => {
      if (!noggin.findByKey(key)) return { key, title: newTitle };
      await noggin.edit({ key, title: newTitle });
      return { key, title: newTitle };
    }),

    setDescription: (key, description) => isReadOnly ? skip({ key, description }) : wrap(async () => {
      if (!noggin.findByKey(key)) return { key, description };
      await noggin.edit({ key, description });
      return { key, description };
    }),

    toggleDone: (key, currentlyDone) => isReadOnly ? skip({ key, nowDone: currentlyDone }) : wrap(async () => {
      if (!noggin.findByKey(key)) return { key, nowDone: !currentlyDone };
      if (currentlyDone) await noggin.edit({ key, status: 'pending' });
      else await noggin.done({ key });
      return { key, nowDone: !currentlyDone };
    }),

    setStatus: (key, status, opts) => isReadOnly ? skip({ key, status }) : wrap(async () => {
      if (noggin.findByKey(key)) {
        await noggin.edit({
          key,
          status,
          ...(opts?.paused !== undefined ? { paused: opts.paused } : {}),
          ...(opts?.archived !== undefined ? { archived: opts.archived } : {}),
        });
      }
      return { key, status };
    }),

    setPaused: (key, paused, opts) => isReadOnly ? skip({ key, paused }) : wrap(async () => {
      if (noggin.findByKey(key)) {
        await noggin.edit({
          key,
          paused,
          ...(opts?.archived !== undefined ? { archived: opts.archived } : {}),
        });
      }
      return { key, paused };
    }),

    setArchived: (key, archived, opts) => isReadOnly ? skip({ key, archived }) : wrap(async () => {
      if (noggin.findByKey(key)) {
        await noggin.edit({
          key,
          archived,
          ...(opts?.subtree ? { subtree: true } : {}),
          ...(opts?.force ? { force: true } : {}),
        });
      }
      return { key, archived };
    }),

    markDone: (key, opts = {}) => isReadOnly ? skip({ key, nowDone: false }) : wrap(async () => {
      if (!noggin.findByKey(key)) return { key, nowDone: false };
      if (opts.archived !== undefined) {
        await noggin.edit({
          key,
          status: 'done',
          archived: opts.archived,
          ...(opts.force ? { force: true } : {}),
        });
      } else {
        await noggin.done({ key, ...(opts.force ? { force: true } : {}) });
      }
      return { key, nowDone: true };
    }),

    addPrerequisite: (key, prerequisiteKey) => isReadOnly ? skip({ key, prerequisiteKey }) : wrap(async () => {
      if (!noggin.findByKey(key) || !noggin.findByKey(prerequisiteKey)) return { key, prerequisiteKey };
      await noggin.edit({ key, addPrerequisites: [prerequisiteKey] });
      return { key, prerequisiteKey };
    }),

    removePrerequisite: (key, prerequisiteKey) => isReadOnly ? skip({ key, prerequisiteKey }) : wrap(async () => {
      if (!noggin.findByKey(key) || !noggin.findByKey(prerequisiteKey)) return { key, prerequisiteKey };
      await noggin.edit({ key, removePrerequisites: [prerequisiteKey] });
      return { key, prerequisiteKey };
    }),

    addAttachment: (key, attachment) => {
      const target = typeof attachment === 'string' ? attachment : attachment.target;
      return isReadOnly ? skip({ key, targets: [] }) : wrap(async () => {
        if (!noggin.findByKey(key)) return { key, targets: [] };
        await noggin.edit({ key, addAttachments: [attachment] });
        return { key, targets: [target] };
      });
    },

    addAttachments: (key, attachments) => {
      const list = [...attachments];
      const targets = list.map((a) => (typeof a === 'string' ? a : a.target));
      return isReadOnly || list.length === 0 ? skip({ key, targets: [] }) : wrap(async () => {
        if (!noggin.findByKey(key)) return { key, targets: [] };
        await noggin.edit({ key, addAttachments: list });
        return { key, targets };
      });
    },

    removeAttachment: (key, target) => isReadOnly ? skip({ key, targets: [] }) : wrap(async () => {
      if (!noggin.findByKey(key)) return { key, targets: [] };
      await noggin.edit({ key, removeAttachments: [target] });
      return { key, targets: [target] };
    }),

    delete: (key, hasChildren) => isReadOnly ? skip({ deletedKey: key, fallbackFocusKey: null }) : wrap(async () => {
      const resolved = entryAndSiblings(key);
      let fallbackFocusKey: NogginItemKey | null = null;
      if (resolved) {
        const { entry, siblings, idx } = resolved;
        const fallback = siblings[idx + 1] ?? siblings[idx - 1] ?? (entry.parentKey ? noggin.findByKey(entry.parentKey) : null);
        fallbackFocusKey = fallback?.key ?? null;
        await noggin.delete({ key, recursive: hasChildren });
      }
      return { deletedKey: key, fallbackFocusKey };
    }),

    restore: (key) => isReadOnly ? skip({ restoredKey: null }) : wrap(async () => {
      const res = await noggin.restore({ key });
      return { restoredKey: res.restoredKey };
    }),

    appendNote: (key, text) => isReadOnly ? skip({ key }) : wrap(async () => {
      if (!noggin.findByKey(key)) return { key };
      await noggin.note({ key, text });
      return { key };
    }),

    addSiblingAfter: (key) => isReadOnly ? skip({ newKey: null }) : wrap(async () => {
      if (!noggin.findByKey(key)) return { newKey: null };
      const r = await noggin.add({ title: NEW_ITEM_TITLE, placement: { kind: 'after', anchor: key } });
      return { newKey: r.targetKey };
    }),

    addSiblingBefore: (key) => isReadOnly ? skip({ newKey: null }) : wrap(async () => {
      if (!noggin.findByKey(key)) return { newKey: null };
      const r = await noggin.add({ title: NEW_ITEM_TITLE, placement: { kind: 'before', anchor: key } });
      return { newKey: r.targetKey };
    }),

    addChild: (key) => isReadOnly ? skip({ newKey: null }) : wrap(async () => {
      if (!noggin.findByKey(key)) return { newKey: null };
      const r = await noggin.add({ title: NEW_ITEM_TITLE, placement: { kind: 'into', anchor: key } });
      return { newKey: r.targetKey };
    }),

    addFirstSibling: (key) => isReadOnly ? skip({ newKey: null }) : wrap(async () => {
      const resolved = entryAndSiblings(key);
      if (!resolved) return { newKey: null };
      const first = resolved.siblings[0];
      if (!first) return { newKey: null };
      const r = await noggin.add({ title: NEW_ITEM_TITLE, placement: { kind: 'before', anchor: first.key } });
      return { newKey: r.targetKey };
    }),

    addLastSibling: (key) => isReadOnly ? skip({ newKey: null }) : wrap(async () => {
      const resolved = entryAndSiblings(key);
      if (!resolved) return { newKey: null };
      const last = resolved.siblings[resolved.siblings.length - 1];
      if (!last) return { newKey: null };
      const r = await noggin.add({ title: NEW_ITEM_TITLE, placement: { kind: 'after', anchor: last.key } });
      return { newKey: r.targetKey };
    }),

    quickAdd: (opts) => isReadOnly ? skip({ newKey: null }) : wrap(async () => {
      const { title, description, status, paused } = opts;
      const trimmed = title.trim();
      if (!trimmed) return { newKey: null };
      const placement = quickAddPlacement(noggin, opts);
      const r = await noggin.add({
        title: trimmed,
        ...(description ? { description } : {}),
        ...(status && status !== 'pending' ? { status } : {}),
        ...(paused && status !== 'done' ? { paused: true } : {}),
        ...(placement ? { placement } : {}),
      });
      return { newKey: r.targetKey };
    }),

    moveUp: (key) => isReadOnly ? skip({ movedKey: null }) : wrap(async () => {
      const resolved = entryAndSiblings(key);
      if (!resolved || resolved.idx <= 0) return { movedKey: null };
      const prev = resolved.siblings[resolved.idx - 1]!;
      await noggin.move({ key, placement: { kind: 'before', anchor: prev.key } });
      return { movedKey: key };
    }),

    moveDown: (key) => isReadOnly ? skip({ movedKey: null }) : wrap(async () => {
      const resolved = entryAndSiblings(key);
      if (!resolved || resolved.idx < 0 || resolved.idx >= resolved.siblings.length - 1) return { movedKey: null };
      const next = resolved.siblings[resolved.idx + 1]!;
      await noggin.move({ key, placement: { kind: 'after', anchor: next.key } });
      return { movedKey: key };
    }),

    moveToFirst: (key) => isReadOnly ? skip({ movedKey: null }) : wrap(async () => {
      const resolved = entryAndSiblings(key);
      if (!resolved || resolved.idx <= 0) return { movedKey: null };
      const first = resolved.siblings[0]!;
      await noggin.move({ key, placement: { kind: 'before', anchor: first.key } });
      return { movedKey: key };
    }),

    moveToLast: (key) => isReadOnly ? skip({ movedKey: null }) : wrap(async () => {
      const resolved = entryAndSiblings(key);
      if (!resolved || resolved.idx < 0 || resolved.idx >= resolved.siblings.length - 1) return { movedKey: null };
      const last = resolved.siblings[resolved.siblings.length - 1]!;
      await noggin.move({ key, placement: { kind: 'after', anchor: last.key } });
      return { movedKey: key };
    }),

    demote: (key) => isReadOnly ? skip({ movedKey: null }) : wrap(async () => {
      // Become last child of previous sibling.
      const resolved = entryAndSiblings(key);
      if (!resolved || resolved.idx <= 0) return { movedKey: null };
      const prev = resolved.siblings[resolved.idx - 1]!;
      await noggin.move({ key, placement: { kind: 'into', anchor: prev.key } });
      return { movedKey: key };
    }),

    promote: (key) => isReadOnly ? skip({ movedKey: null }) : wrap(async () => {
      // Become next sibling of parent.
      const entry = noggin.findByKey(key);
      if (!entry || !entry.parentKey) return { movedKey: null };
      await noggin.move({ key, placement: { kind: 'after', anchor: entry.parentKey } });
      return { movedKey: key };
    }),

    move: (key, placement) => wrap(async () => {
      if (!noggin.findByKey(key) || !noggin.findByKey(placement.anchor)) return { movedKey: null };
      await noggin.move({ key, placement: { kind: placement.kind, anchor: placement.anchor } });
      return { movedKey: key };
    }),

    link: (key, placement) => isReadOnly ? skip({ linkKey: null }) : wrap(async () => {
      if (!noggin.findByKey(key) || !noggin.findByKey(placement.anchor)) return { linkKey: null };
      const r = await noggin.link({ key, placement: { kind: placement.kind, anchor: placement.anchor } });
      return { linkKey: r.targetKey };
    }),
  };

  return actions;
}
