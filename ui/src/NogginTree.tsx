// react-arborist-backed tree, lifted from the VS Code extension and
// parameterized over host bindings (handler props instead of postMessage).
//
// - Single-select. Selection mirrors the active item by default.
// - DnD: arborist's onMove fires with { dragIds, parentId, index } plus a
//   visual cursor type ('line' vs 'highlight'). We disambiguate in two
//   passes: first the visual cursor (set by the Node renderer when
//   willReceiveDrop is true), then index-based before/after when it's a
//   line drop. The host gets a clean {fromPath, kind, anchorPath} intent.
// - Custom node renderer: filled (done) or unfilled (open) circle, plus
//   title, plus an inline note-count decoration, plus a hover-reveal
//   action row (add child, goto, delete) for desktop-style interaction.

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  Tree as ArboristTree,
  type CursorProps,
  type NodeApi,
  type NodeRendererProps,
  type TreeApi,
} from 'react-arborist';
import type {
  NogginNode,
  NogginMoveIntent,
  TreeContextMenuEntry,
  TreeContextMenuRenderProps,
  TreeGesture,
} from './types';
import { Icon } from './Icon';
import { cn } from './cn';
import { TreeRowContextMenu } from './internal/TreeContextMenuView';
import { TreeToolbar, toTreeRowLabel, type TreeRowLabel } from './internal/TreeToolbar';
import type { NogginActions, NogginItemKey } from './actions';
import { buildTreeMenuEntries } from './buildTreeMenuEntries';
import { parentOf, pathNear } from './treeOps';
import { useSetting } from './settings';

/**
 * @public
 * Optional class-name overrides for {@link NogginTree}.
 *
 * Every slot listed here is composed with the built-in class via
 * space-separated concatenation — the consumer's class wins on any
 * conflicting property (last-wins in CSS). Slots not listed are not
 * stable override points and may be renamed in future minor versions;
 * if you need to reach one, target its built-in class name directly
 * in your stylesheet.
 */
export interface NogginTreeClassNames {
  /** The outer scrolling container that hosts the virtualized tree. */
  root?: string;
  /** Every row, regardless of state. Composes with rowSelected /
   *  rowActive / rowDone when applicable. */
  row?: string;
  /** Added to a row when it is the keyboard-selected row. */
  rowSelected?: string;
  /** Added to a row when it is the engine-active row (the persistent
   *  "spotlight"). */
  rowActive?: string;
  /** Added to a row when its item is done. */
  rowDone?: string;
  /** The item title span inside a row. */
  title?: string;
  /** The label span before the title (position, path, or key). */
  path?: string;
}

export interface NogginTreeHandlers {
  /** Click on a row or keyboard navigation → selects this row. The host
   *  typically uses this to update its `selectedPath` state. Does NOT
   *  imply the engine's `active` should change — that's a separate
   *  operation (`actions.activate`) so users can browse the tree without
   *  disturbing the engine's persistent spotlight. */
  onSelect: (path: string) => void;
  /** F2, the "Rename" menu pick, OR a fresh add gesture → host
   *  should set `renamingPath = path` to switch the row into
   *  inline-rename mode. `opts.isNew` is `true` only when the call
   *  is the tree's own follow-up after an `addX` action created the
   *  row; user-driven rename requests omit it. Hosts use the hint
   *  to arm a cancel-then-delete fallback for empty-title fresh
   *  rows. Optional: if omitted, F2 / fresh-add follow-up silently
   *  do nothing.
   *  (Double-click is NOT a rename gesture — it activates the row.
   *  See `TreeGesture.activate`.) */
  onRequestRename?: (path: string, opts?: { isNew?: boolean }) => void;
  /**
   * Inline rename ended (the rename input is closing).
   *   - `committed: true` — the user typed a new title and confirmed
   *     it via Enter, blur, ArrowUp/ArrowDown, or an
   *     auto-commit-on-gesture path. `actions.rename(...)` has
   *     already been dispatched. Hosts should clear `renamingPath`
   *     and trust the new title to land via the engine.
   *   - `committed: false` — the user abandoned the rename via
   *     Escape, an empty / unchanged blur, or an
   *     auto-commit-on-gesture with an empty input. No rename verb
   *     fired. Hosts should clear `renamingPath` and may treat this
   *     as a cue to delete an empty fresh-add row (the "I changed
   *     my mind" gesture).
   *
   * Optional: if omitted, the host gets no notification when rename
   * mode ends \u2014 expect `renamingPath` to stay stale until the host
   * clears it some other way.
   */
  onRenameEnd?: (opts: { committed: boolean }) => void;
}

export interface NogginTreeProps extends NogginTreeHandlers {
  /**
   * The verb-dispatch surface. Built via
   * {@link import('./actions').createNogginActions} from a `Noggin`
   * (or provided by the host for fancier control — e.g.
   * confirm-before-delete decoration). All structural mutations the
   * tree initiates go through this object: drag-drop, the
   * hover-reveal action buttons, the right-click menu, and every
   * keyboard gesture.
   *
   * The tree consumes the result of each action automatically to
   * drive UI state — newly-added rows enter rename mode via
   * `onRequestRename`, moved rows pull selection forward via
   * `onSelect`, deletions fall back to a sensible focus target.
   * Hosts that need different behaviour wrap the actions object.
   */
  actions: NogginActions;
  nodes: NogginNode[];
  /** Stable id for the open noggin; tree state resets when it changes. */
  fileId?: string | null;
  /** Key of the active item, or null. */
  activeKey: string | null;
  /** Path of the path the user has selected, if separate from active. */
  selectedPath?: string | null;
  /** Path of the row currently in inline-rename mode (or null). */
  renamingPath?: string | null;
  /** Fixed row height when rows render on a single line. Default 22
   *  (VS Code-style). When `wrap` is set, the tree uses this as the
   *  minimum / initial-guess height and grows individual rows to fit
   *  their measured content. */
  rowHeight?: number;
  /** Enable word-wrap for row titles. Off by default because
   *  react-arborist virtualizes with react-window, which needs an
   *  explicit height per row — when this is on the tree measures each
   *  visible row's rendered content with a `ResizeObserver` and grows
   *  its slot to fit, so wrapped titles show their full text instead
   *  of clipping. Uses react-arborist 3.10+'s function-form
   *  `rowHeight` and `TreeApi.redrawList` under the hood.
   *  Note: only rows currently in the viewport are measured, so the
   *  virtualized list's total scroll height is approximate (the
   *  unmeasured rows are assumed to be at the default `rowHeight`).
   *  That's a react-window constraint — good enough for a hundreds-of-
   *  rows tree with occasionally-long titles. */
  wrap?: boolean;
  /** Indent per level. Default 14. */
  indent?: number;
  /** Optional explicit size for the virtualized list. Defaults to filling parent. */
  width?: number;
  height?: number;
  /** Per-slot class-name overrides. See {@link NogginTreeClassNames}. */
  classNames?: NogginTreeClassNames;
  /**
   * Optional render override for the right-click context menu. The tree
   * always decides the menu's contents — items, labels, shortcuts,
   * enabled/disabled state — but a host can swap the popup
   * implementation (e.g. a VS Code-native menu in the extension) by
   * providing this. Receives the entries the tree built; the host
   * dispatches `entry.onClick()` to fire actions. Item picks auto-dismiss
   * the menu via the bound onClick; outside-click / Escape should call
   * `onClose()`.
   *
   * When omitted, the tree uses its built-in popup.
   */
  renderContextMenu?: (props: TreeContextMenuRenderProps) => ReactNode;
}

// Cursor type the arborist node renderer last requested. Read at drop
// time so we can distinguish "drop on row" (highlight) from "drop
// between rows" (line). Module-scoped because arborist only renders
// one cursor at a time.
const lastCursorType: { current: 'line' | 'highlight' } = { current: 'line' };

/**
 * Everything `Row` needs that isn't in its own `NodeRendererProps`.
 * Passed via {@link RowContext} instead of closed-over props so the
 * `NodeRow` component we hand to react-arborist stays stable across
 * `NogginTree` re-renders — otherwise every click that shifts
 * `selectedPath` would give arborist a new `children` type, which
 * arborist reconciles as "different renderer" and unmounts +
 * remounts every visible row. Remounts thrash ResizeObservers (see
 * wrap mode), lose scroll position, and are just wasted work. With
 * a stable `NodeRow` + context, changing state re-renders the row
 * instances in place instead.
 */
interface RowContextValue {
  props: NogginTreeProps;
  actions: NogginActions;
  treeRef: React.RefObject<TreeApi<NogginNode> | null>;
  usingHostMenu: boolean;
  openHostMenu: (x: number, y: number, node: NogginNode) => void;
  onRowMenuOpen: (node: NogginNode) => void;
  buildEntries: (node: NogginNode, onAfterClick: () => void) => readonly TreeContextMenuEntry[];
  dispatchGesture: (focusedNode: NogginNode, gesture: TreeGesture) => Promise<void>;
  wrap: boolean;
  heightsRef: React.RefObject<Map<string, number>>;
  requestRedraw: () => void;
  /** Alt is held during the current drag: a drop makes a link. */
  altDrag: boolean;
  /** What each row shows before its title (toolbar's "Show" menu). */
  show: TreeRowLabel;
}

const RowContext = createContext<RowContextValue | null>(null);

/**
 * The stable renderer identity we hand to arborist. Reads its
 * per-row and per-tree state from {@link RowContext} rather than
 * closing over `NogginTree`'s props, so its component type is
 * frozen for the lifetime of the module and arborist never
 * rebuilds its row list on parent re-renders. All the interesting
 * work happens inside {@link Row}.
 */
function NodeRow(np: NodeRendererProps<NogginNode>) {
  const ctx = useContext(RowContext);
  if (!ctx) throw new Error('NogginTree: NodeRow rendered outside RowContext.Provider');
  return <Row np={np} ctx={ctx} />;
}
NodeRow.displayName = 'NogginTreeRow';

export function NogginTree(props: NogginTreeProps) {
  const {
    nodes, fileId, activeKey, selectedPath, rowHeight = 22, indent = 14, width, height,
    wrap = false,
  } = props;

  const treeRef = useRef<TreeApi<NogginNode> | null>(null);
  const [showSetting, setShow] = useSetting('tree.show');
  const show = toTreeRowLabel(showSetting);

  // ── Variable-height measurement (wrap mode) ──────────────────────
  // When `wrap` is on, each visible row measures its own natural
  // rendered height with a `ResizeObserver` (see the Row component
  // below) and writes it into this map keyed by the node's row `id`.
  // `rowHeight` (the value we hand to react-arborist) becomes
  // a function that reads from the map, falling back to the numeric
  // default for rows that haven't reported yet. When any row's
  // measurement changes, the Row calls `treeRef.current.redrawList(0)`
  // to invalidate react-window's cached offsets so the new size
  // takes effect.
  //
  // Ref-backed so we don't re-render the whole tree on every
  // measurement update — react-arborist reads the function on demand,
  // and redrawList tells it when to re-read.
  const heightsRef = useRef<Map<string, number>>(new Map());

  // Reset measurements when wrap toggles or the file changes — stale
  // heights from a different noggin (or a different mode) would drive
  // wrong row sizes on the first paint of the new state.
  useLayoutEffect(() => {
    heightsRef.current.clear();
    treeRef.current?.redrawList(0);
  }, [wrap, fileId]);

  const redrawScheduledRef = useRef(false);
  const requestRedraw = useCallback(() => {
    // Coalesce bursts of measurement callbacks (arborist paints ~10
    // rows on mount, each fires its ResizeObserver during the same
    // layout pass) into one redraw so we don't thrash react-window.
    if (redrawScheduledRef.current) return;
    redrawScheduledRef.current = true;
    queueMicrotask(() => {
      redrawScheduledRef.current = false;
      treeRef.current?.redrawList(0);
    });
  }, []);

  const rowHeightArg = useMemo<number | ((node: NodeApi<NogginNode>) => number)>(() => {
    if (!wrap) return rowHeight;
    return (node) => heightsRef.current.get(node.data.id) ?? rowHeight;
  }, [wrap, rowHeight]);

  // ── Context menu state ────────────────────────────────────────────
  // The tree owns the right-click menu end-to-end. Hosts can swap the
  // popup chrome via `renderContextMenu`, but the menu's contents,
  // ordering, labels, and shortcuts are always the tree's call.
  //
  // Default path (no `renderContextMenu`): each row wraps itself in
  // `<TreeRowContextMenu>` (Radix). Radix owns open/close, positioning,
  // focus, keyboard nav, ARIA — we never call the imperative
  // `menuState` below in this case.
  //
  // Override path: the host wants to draw the popup themselves
  // (different theme, different anchoring, native menu, etc.). We
  // track open state imperatively so we can hand them
  // `{ position, entries, onClose }` and stay out of the way.
  const usingHostMenu = !!props.renderContextMenu;
  const [menuState, setMenuState] = useState<{
    position: { x: number; y: number };
    node: NogginNode;
  } | null>(null);
  const closeMenu = () => setMenuState(null);
  const openHostMenu = (x: number, y: number, node: NogginNode) => {
    // Right-click also selects the row — ensures a follow-up keyboard
    // gesture targets the row the menu is anchored to.
    if (node.path !== selectedPath) props.onSelect(node.path);
    setMenuState({ position: { x, y }, node });
  };
  const onRowMenuOpen = (_node: NogginNode) => {
    // Intentionally no-op. Right-click used to ALSO dispatch
    // props.onSelect to mirror the row into host selection, but that
    // state update caused React to re-render the Row mid-Radix-open
    // animation, sometimes destroying Radix's internal open state.
    // The Radix menu knows which row it belongs to via its <Trigger>;
    // the menu's actions take a `node` argument computed at trigger
    // time, so selection sync isn't required for correctness.
    //
    // If a host needs the row visually highlighted while its menu is
    // open, target `.noggin-row[data-state="open"]` in CSS — Radix
    // sets the attribute automatically on the trigger element.
  };

  // Wrap the host-provided actions surface so every call applies the
  // tree's default post-action UI orchestration: newly-added rows
  // enter rename mode, moved rows pull selection forward, deletes
  // fall back to a sensible focus target. Hosts that need different
  // behaviour wrap the actions object themselves before passing it
  // in. The wrapper is memoized per render \u2014 cheap enough, and avoids
  // stale closures over onSelect/onRequestRename.
  //
  // `actingPathRef` holds the path of the row the user acted from, so
  // when the result shows in several places (under links) selection
  // stays near that row.
  const actingPathRef = useRef<string | null>(null);
  const orchestrated = useMemo<NogginActions>(() => orchestrate(
    props.actions, props.onRequestRename, props.onSelect, actingPathRef,
  ), [props.actions, props.onRequestRename, props.onSelect]);

  // Actions for one row. A row directly under a link row promotes out
  // next to the link (where the user sees it), not next to its real
  // parent elsewhere in the tree.
  const actionsFor = (node: NogginNode): NogginActions => {
    const parent = parentOf(nodes, node.path);
    if (!parent || typeof parent.linkTo !== 'string') return orchestrated;
    return {
      ...orchestrated,
      promote: (k) => k === node.key
        ? orchestrated.move(k, { kind: 'after', anchor: parent.key })
        : orchestrated.promote(k),
    };
  };

  // Item most recently picked with "Copy as link"; the menu offers to
  // paste a link to it until another item is copied.
  const [linkSourceKey, setLinkSourceKey] = useState<NogginItemKey | null>(null);

  // Holding Alt while dropping makes a link instead of moving. arborist's
  // onMove doesn't see the drop event, so capture-phase listeners record
  // the modifier first; state mirrors it so the drop labels can say "Link".
  const altDropRef = useRef(false);
  const [altDrag, setAltDrag] = useState(false);

  // Build canonical entries for a given row. Used by both paths:
  // - Radix path: Row calls this via its TreeRowContextMenu's buildEntries
  //   prop, so it only runs when the user actually opens the menu.
  // - Host-override path: computed from menuState here and handed to
  //   props.renderContextMenu.
  const buildEntriesFor = (node: NogginNode, onAfterClick: () => void): readonly TreeContextMenuEntry[] => {
    const raw = buildTreeMenuEntries({
      actions: actionsFor(node), key: node.key,
      onRequestRename: (key) => {
        const path = pathNear(props.actions.noggin, key, node.path);
        if (path && props.onRequestRename) props.onRequestRename(path);
      },
      onCopyAsLink: setLinkSourceKey,
      linkSourceKey,
    });
    return raw.map((entry) => entry.kind === 'item'
      ? { ...entry, onClick: () => { actingPathRef.current = node.path; entry.onClick(); onAfterClick(); } }
      : entry);
  };

  const hostMenuEntries = useMemo<readonly TreeContextMenuEntry[] | null>(() => {
    if (!menuState) return null;
    return buildEntriesFor(menuState.node, closeMenu);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuState, nodes, activeKey, orchestrated, props.onRequestRename, linkSourceKey]);

  // Auto-size to parent when no explicit width/height is given.
  // Defensive: skip 0×0 measurements. They mean an ancestor has no
  // box (e.g. `display: none`) and the value is uninformative — if
  // we wrote it back the virtualizer would render zero rows until
  // the next ResizeObserver tick caught up. Preserving the previous
  // size keeps the tree usable through display:none → visible
  // transitions.
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [autoSize, setAutoSize] = useState({ w: 320, h: 480 });
  useLayoutEffect(() => {
    if (width != null && height != null) return;
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === 0 || h === 0) return;
      setAutoSize({ w, h });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width, height]);

  // Reveal and select the active row when it changes externally.
  // Active is the engine's persistent spotlight; we keep it visible
  // by scrolling it into view, but we don't touch arborist's focus or
  // selection — those track keyboard navigation separately.
  useEffect(() => {
    const tree = treeRef.current;
    if (!tree) return;
    if (activeKey) tree.scrollTo(activeKey, 'smart');
  }, [activeKey, fileId]);

  // Drive arborist's keyboard focus + selection from `selectedPath`.
  // We only push when arborist's current state disagrees — otherwise
  // we'd fight the user's arrow keys.
  useEffect(() => {
    const tree = treeRef.current;
    if (!tree) return;
    if (!selectedPath) return;
    const node = findNodeByPath(nodes, selectedPath);
    if (!node) return;
    if (tree.focusedNode?.id === node.id) return; // already there
    const renameInput = (typeof document !== 'undefined')
      ? document.querySelector('.noggin-row-rename')
      : null;
    if (renameInput) return;
    // If a Radix popup is open in the document (context menu on a tree
    // row, dropdown on the details kebab, etc.), don't yank focus back
    // to the tree. The user is interacting with the popup; stealing
    // focus would dismiss it.
    const popupOpen = typeof document !== 'undefined'
      && document.querySelector('[role="menu"][data-state="open"]');
    if (popupOpen) return;
    try { tree.focus(node.id, { scroll: false }); } catch { /* ignore */ }
    // If DOM focus is on body or already inside our tree, also pull
    // it onto the tree root so keystrokes actually reach the keydown
    // handler. (See rename-end effect for the longer explanation \u2014
    // arborist's `tree.focus()` is select-only under
    // `selectionFollowsFocus`.) Don't steal focus if it lives on
    // some other interactive element (e.g. a Details-pane input).
    const container = containerRef.current;
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const focusBelongsElsewhere = active
      && active !== document.body
      && container
      && !container.contains(active);
    if (!focusBelongsElsewhere) {
      const root = container?.querySelector<HTMLElement>('[role="tree"]');
      root?.focus({ preventScroll: true });
    }
  }, [selectedPath, nodes]);

  // The Cursor renderer closes over the tree ref so it can derive a
  // human-readable destination label from the live drag state.
  const Cursor = useMemo(() => {
    const Component = (cp: CursorProps) => <DropCursor {...cp} treeRef={treeRef} linkMode={altDrag} />;
    Component.displayName = 'DropCursor';
    return Component;
  }, [altDrag]);

  const treeW = width ?? autoSize.w;
  const treeH = height ?? autoSize.h;

  // When inline rename ends (renamingPath: string → null), put keyboard
  // focus back on the row that was being renamed. Without this, the
  // user-favourite chord "Enter type Enter Enter type Enter ..." breaks
  // after the first commit because focus would otherwise fall to body.
  //
  // Subtle: with `selectionFollowsFocus`, arborist's `tree.focus()` just
  // calls `select` \u2014 it dispatches the selection action but does NOT
  // move DOM focus to the tree container. After the rename input
  // blurs, the actual focused element is `<body>`, so our keydown
  // handler on the tree never fires. We must explicitly DOM-focus
  // the `[role="tree"]` element ourselves.
  const prevRenamingRef = useRef<string | null>(null);
  useEffect(() => {
    const before = prevRenamingRef.current;
    const after = props.renamingPath ?? null;
    if (before && !after) {
      const node = findNodeByPath(nodes, before);
      if (node) {
        try { treeRef.current?.focus(node.id, { scroll: false }); } catch { /* ignore */ }
        // Schedule after the current task so the rename input's own
        // blur/cleanup completes first.
        queueMicrotask(() => {
          const root = containerRef.current?.querySelector<HTMLElement>('[role="tree"]');
          root?.focus({ preventScroll: true });
        });
      }
    }
    prevRenamingRef.current = after;
  }, [props.renamingPath, nodes]);

  // True from the moment we dispatch an add gesture until the new
  // row's rename input mounts. While set, the keydown handler swallows
  // every key so a fast typist's next keystroke doesn't fire a second
  // gesture (or leak as a plain key into the tree) before the input
  // is ready to receive it.
  const addingRow = useRef(false);
  useEffect(() => {
    if (props.renamingPath) addingRow.current = false;
  }, [props.renamingPath]);

  // Centralised keyboard / menu gesture dispatcher. Maps a
  // TreeGesture (the keyboard vocabulary) onto the orchestrated
  // action surface so each gesture flows through the same wrapper
  // that drives our default post-action UI moves (rename mode for
  // new rows, refocus for moved rows, fallback for deletes).
  //
  // `rename` is intercepted earlier (it's a UI signal, not a verb);
  // this helper assumes the caller already filtered it out.
  const dispatchKeyboardGesture = async (
    focusedNode: NogginNode,
    gesture: TreeGesture,
  ): Promise<void> => {
    const k = focusedNode.key;
    actingPathRef.current = focusedNode.path;
    const rowActions = actionsFor(focusedNode);
    switch (gesture) {
      case 'addSiblingAfter':  await orchestrated.addSiblingAfter(k); return;
      case 'addSiblingBefore': await orchestrated.addSiblingBefore(k); return;
      case 'addChild':         await orchestrated.addChild(k); return;
      case 'addFirstSibling':  await orchestrated.addFirstSibling(k); return;
      case 'addLastSibling':   await orchestrated.addLastSibling(k); return;
      case 'moveUp':           await orchestrated.moveUp(k); return;
      case 'moveDown':         await orchestrated.moveDown(k); return;
      case 'moveToFirst':      await orchestrated.moveToFirst(k); return;
      case 'moveToLast':       await orchestrated.moveToLast(k); return;
      case 'demote':           await orchestrated.demote(k); return;
      case 'promote':          await rowActions.promote(k); return;
      case 'toggleDone':       await orchestrated.toggleDone(k, focusedNode.done); return;
      case 'delete':           await orchestrated.delete(k, focusedNode.children.length > 0); return;
      case 'activate':
        // Activating a row is also a "where I am" signal — pull
        // selection to this row so the user's keyboard focus and
        // the engine's persistent spotlight align (matches the
        // double-click gesture below).
        props.onSelect(focusedNode.path);
        await orchestrated.activate(k); return;
      case 'rename':           // handled by caller
        return;
    }
  };

  // The value plumbed through RowContext. Recreated each render — that
  // just re-renders mounted rows in place (the whole point of the
  // context-instead-of-closure design; see RowContextValue's doc
  // comment). arborist's row instances stay mounted because our
  // NodeRow identity is frozen at module scope.
  //
  // openHostMenu / onRowMenuOpen / buildEntriesFor / dispatchKeyboardGesture
  // close over setMenuState + props; safe to omit from deps (same
  // rationale as the pre-refactor `useMemo(NodeRow)`).
  const rowContextValue = useMemo<RowContextValue>(() => ({
    props,
    actions: orchestrated,
    treeRef,
    usingHostMenu,
    openHostMenu,
    onRowMenuOpen,
    buildEntries: buildEntriesFor,
    dispatchGesture: dispatchKeyboardGesture,
    wrap,
    heightsRef,
    requestRedraw,
    altDrag,
    show,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [props, orchestrated, usingHostMenu, wrap, requestRedraw, altDrag, show]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const track = (e: DragEvent) => {
      altDropRef.current = e.altKey;
      setAltDrag(e.altKey);
    };
    const reset = () => {
      altDropRef.current = false;
      setAltDrag(false);
    };
    el.addEventListener('dragover', track, true);
    el.addEventListener('drop', track, true);
    document.addEventListener('dragend', reset, true);
    return () => {
      el.removeEventListener('dragover', track, true);
      el.removeEventListener('drop', track, true);
      document.removeEventListener('dragend', reset, true);
    };
  }, []);

  // Capture-phase native keydown listener. Mandatory \u2014 react-arborist's
  // default container has a bubble-phase onKeyDown on its
  // `[role="tree"]` div that handles Tab/Shift+Tab by imperatively
  // calling `focusNextElement(e.currentTarget)` to move browser focus
  // OUT of the tree. By then it's too late: a later preventDefault
  // can't undo an imperative focus change. We must run BEFORE
  // arborist's handler and stop the event entirely.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA)$/.test(target.tagName)) return;
      // Swallow keystrokes during an in-flight add (engine round-trip
      // + React re-render). See `addingRow` comment above.
      if (addingRow.current) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return;
      }
      const gesture = gestureForKey(e);
      if (!gesture) return;
      e.preventDefault();
      e.stopPropagation();
      // stopImmediatePropagation prevents both arborist's bubble-phase
      // listener AND React's delegated synthetic dispatch at the root.
      e.stopImmediatePropagation();

      const tree = treeRef.current;
      if (!tree) return;
      let focusedNode: NogginNode | null = tree.focusedNode?.data ?? null;
      if (!focusedNode && props.selectedPath) {
        focusedNode = findNodeByPath(nodes, props.selectedPath);
      }
      if (!focusedNode && tree.selectedNodes[0]) {
        focusedNode = tree.selectedNodes[0].data;
      }
      if (!focusedNode) return;
      // 'rename' is a UI signal — host opens the inline-rename input
      // (or ignores it). Don't route through actions.
      if (gesture === 'rename') {
        props.onRequestRename?.(focusedNode.path);
        return;
      }
      // Any gesture that creates a new row drops the tree into the
      // blocked state. The renamingPath effect above clears it; a
      // 250ms safety timeout clears it too, in case the gesture
      // failed to produce a renamed row (e.g. engine error).
      if (gesture.startsWith('add')) {
        addingRow.current = true;
        window.setTimeout(() => { addingRow.current = false; }, 250);
      }
      void dispatchKeyboardGesture(focusedNode, gesture);
    };
    el.addEventListener('keydown', handler, true);
    return () => el.removeEventListener('keydown', handler, true);
  }, [nodes, props.selectedPath, orchestrated, props.onRequestRename]);

  return (
    <div className={cn('noggin-tree-root', wrap && 'noggin-tree--wrap', props.classNames?.root)}>
      <TreeToolbar show={show} onShowChange={setShow} />
      <div ref={containerRef} className="noggin-tree-body">
        <RowContext.Provider value={rowContextValue}>
          <ArboristTree<NogginNode>
            ref={treeRef}
            data={nodes}
            width={treeW}
            height={treeH}
            rowHeight={rowHeightArg}
            indent={indent}
            openByDefault
            disableMultiSelection
            // Arrow keys move focus AND selection in lock-step. Without
            // this flag, arborist treats focus and selection as separate
            // (WAI-ARIA pattern) and arrow nav doesn't update aria-selected,
            // which our focus ring + host's selectedPath both depend on.
            selectionFollowsFocus
            renderCursor={Cursor}
            idAccessor="id"
            onFocus={(node) => {
              // Arborist's focused node → host selectedPath. With
              // `selectionFollowsFocus`, this fires for arrow nav, clicks,
              // and programmatic focus changes. Skip the echo when path
              // already matches.
              if (node && node.data.path !== selectedPath) {
                props.onSelect(node.data.path);
              }
            }}
            onMove={(args) => {
              const linking = altDropRef.current;
              altDropRef.current = false;
              setAltDrag(false);
              const intent = resolveMoveIntent(treeRef.current, args, lastCursorType.current);
              if (!intent) return;
              // resolveMoveIntent produces path-based anchors (legacy
              // helper); translate to keys for the action surface.
              const from = findNodeByPath(nodes, intent.fromPath);
              const anchor = findNodeByPath(nodes, intent.anchorPath);
              if (!from || !anchor) return;
              actingPathRef.current = anchor.path;
              const placement = { kind: intent.kind, anchor: anchor.key };
              if (linking) void orchestrated.link(from.key, placement);
              else void orchestrated.move(from.key, placement);
            }}
            onSelect={(selected) => {
              // Redundant with onFocus when selectionFollowsFocus is on,
              // but click-only-no-focus paths (e.g. drag selection) still
              // come through here. Mirror to host.
              if (selected.length !== 1) return;
              const node = selected[0]!;
              if (node.data.path !== selectedPath) {
                props.onSelect(node.data.path);
              }
            }}
          >
            {NodeRow}
          </ArboristTree>
        </RowContext.Provider>
        {/* Host-override path only. The Radix default mounts its menu
            inline per row via TreeRowContextMenu and doesn't reach here. */}
        {usingHostMenu && hostMenuEntries && menuState && props.renderContextMenu?.({
          position: menuState.position,
          entries: hostMenuEntries,
          onClose: closeMenu,
        })}
      </div>
    </div>
  );
}

/**
 * Map a KeyboardEvent to a TreeGesture, or null if no gesture matches.
 * Exported only for testing — components don't call this directly.
 *
 * Modifier discipline:
 *   - `mod` = Ctrl on Win/Linux, Cmd on macOS (`ctrlKey || metaKey`).
 *   - `alt` = Alt on Win/Linux, Option on macOS.
 * Conventions chosen to match outliner standards (Workflowy / Roam /
 * Logseq) for add+promote/demote, and VS Code's `Alt+arrows` for move.
 */
export function gestureForKey(e: KeyboardEvent): TreeGesture | null {
  const mod = e.ctrlKey || e.metaKey;
  const alt = e.altKey;
  const shift = e.shiftKey;

  // MOVE — Alt + direction.
  if (alt && !mod && !shift) {
    switch (e.key) {
      case 'ArrowUp':   return 'moveUp';
      case 'ArrowDown': return 'moveDown';
      case 'Home':      return 'moveToFirst';
      case 'End':       return 'moveToLast';
    }
  }

  // ADD — mod (Ctrl/Cmd) + key.
  if (mod && !alt && !shift) {
    if (e.key === 'Enter') return 'addChild';
    if (e.key === 'Home')  return 'addFirstSibling';
    if (e.key === 'End')   return 'addLastSibling';
  }

  // ACTIVATE — Alt+Enter mirrors the "Make active" context-menu item.
  if (alt && !mod && !shift) {
    if (e.key === 'Enter') return 'activate';
  }

  // Outliner conventions — no modifier or Shift only.
  if (!mod && !alt) {
    if (e.key === 'Enter' && !shift) return 'addSiblingAfter';
    if (e.key === 'Enter' && shift)  return 'addSiblingBefore';
    if (e.key === 'Tab'   && !shift) return 'demote';
    if (e.key === 'Tab'   && shift)  return 'promote';
    if (e.key === 'F2')              return 'rename';
    if (e.key === ' ')               return 'toggleDone';
    if (e.key === 'Delete')          return 'delete';
  }

  return null;
}

/**
 * True for gestures that should be auto-committed-and-dispatched if the
 * user fires them while the inline rename input has focus. The rule:
 * any gesture that creates, moves, or re-parents a row \u2014 i.e. add /
 * move / demote / promote. Excluded:
 *   - `rename`     \u2014 already in rename mode, pointless
 *   - `toggleDone` \u2014 Space must reach the input as a normal character
 *   - `delete`     \u2014 Delete is a normal text-editing key
 *
 * Everything else (Home, End, Left/Right, plain Up/Down, plain
 * characters) is handled either by our explicit shortcuts (Enter,
 * Escape, plain Up/Down) or by the input itself with no
 * interference (we `stopPropagation()` on every key so arborist's
 * container handler never sees it).
 */
export function shouldInterceptFromRename(g: TreeGesture | null): boolean {
  if (!g) return false;
  return g.startsWith('add') || g.startsWith('move') || g === 'demote' || g === 'promote';
}

function findNodeByPath(nodes: readonly NogginNode[], path: string): NogginNode | null {
  for (const n of nodes) {
    if (n.path === path) return n;
    const f = findNodeByPath(n.children, path);
    if (f) return f;
  }
  return null;
}

// Wrap an actions surface so every call applies the tree's default
// post-action UI orchestration:
//   - add… → newly-added row enters rename mode via onRequestRename
//   - move… / move / demote / promote → selection follows the moved row
//   - delete → fallback focus target receives selection
function orchestrate(
  inner: NogginActions,
  onRequestRename: ((path: string, opts?: { isNew?: boolean }) => void) | undefined,
  onSelect: (path: string) => void,
  actingPathRef: { readonly current: string | null },
): NogginActions {
  // Resolve a key to a path via the bound noggin. Reads through the
  // engine (or RemoteNoggin's optimistic mirror) so newly-created
  // keys are findable right after the verb's promise settles \u2014 the
  // projected `nodes` snapshot the tree is rendering may still be
  // one React tick behind. Prefers the row nearest the one the user
  // acted from, since an item under a link shows in several places.
  const pathOf = (key: NogginItemKey | null): string | null => {
    if (!key) return null;
    return pathNear(inner.noggin, key, actingPathRef.current);
  };
  const afterAdd = async <T extends { newKey: NogginItemKey | null }>(p: Promise<T>): Promise<T> => {
    const r = await p;
    const path = pathOf(r.newKey);
    if (path && onRequestRename) onRequestRename(path, { isNew: true });
    return r;
  };
  const afterMove = async <T extends { movedKey: NogginItemKey | null }>(p: Promise<T>): Promise<T> => {
    const r = await p;
    const path = pathOf(r.movedKey);
    if (path) onSelect(path);
    return r;
  };
  return {
    noggin: inner.noggin,
    rename: (k, t) => inner.rename(k, t),
    toggleDone: (k, c) => inner.toggleDone(k, c),
    activate: (k) => inner.activate(k),
    appendNote: (k, t) => inner.appendNote(k, t),
    delete: async (k, w) => {
      const r = await inner.delete(k, w);
      const path = pathOf(r.fallbackFocusKey);
      if (path) onSelect(path);
      return r;
    },
    addSiblingAfter:  (k) => afterAdd(inner.addSiblingAfter(k)),
    addSiblingBefore: (k) => afterAdd(inner.addSiblingBefore(k)),
    addChild:         (k) => afterAdd(inner.addChild(k)),
    addFirstSibling:  (k) => afterAdd(inner.addFirstSibling(k)),
    addLastSibling:   (k) => afterAdd(inner.addLastSibling(k)),
    moveUp:           (k) => afterMove(inner.moveUp(k)),
    moveDown:         (k) => afterMove(inner.moveDown(k)),
    moveToFirst:      (k) => afterMove(inner.moveToFirst(k)),
    moveToLast:       (k) => afterMove(inner.moveToLast(k)),
    demote:           (k) => afterMove(inner.demote(k)),
    promote:          (k) => afterMove(inner.promote(k)),
    move:             (k, p) => afterMove(inner.move(k, p)),
    link: async (k, p) => {
      const r = await inner.link(k, p);
      const path = pathOf(r.linkKey);
      if (path) onSelect(path);
      return r;
    },
  };
}

function Row({ np, ctx }: { np: NodeRendererProps<NogginNode>; ctx: RowContextValue }) {
  const {
    props: p,
    actions,
    treeRef,
    usingHostMenu,
    openHostMenu,
    onRowMenuOpen,
    buildEntries,
    dispatchGesture,
    wrap,
    heightsRef,
    requestRedraw,
    altDrag,
    show,
  } = ctx;
  const { node, style, dragHandle } = np;
  const d = node.data;
  const isLink = typeof d.linkTo === 'string';
  const isActive = (d.linkTo ?? d.key) === p.activeKey;
  const isSelected = d.path === p.selectedPath;
  const isFocused = node.isFocused;
  const hasKids = node.children && node.children.length > 0;

  // When arborist would drop INTO this node, ask the Cursor to render as
  // highlight (and remember that on drop).
  if (node.willReceiveDrop) lastCursorType.current = 'highlight';

  // Arborist passes the depth indent as inline `style.paddingLeft`. We
  // pass it straight through — the active-item indicator lives on
  // the row's left edge (as an inset box-shadow stripe painted by
  // CSS via `.noggin-row.active`) rather than in a reserved gutter,
  // so titles line up flush against the depth indent with no
  // per-row furniture in between.
  const rowStyle = { ...style, position: 'relative' as const };

  // Wrap-mode measurement: observe the row div's natural height
  // (CSS `.noggin-tree--wrap .noggin-row { height: auto }` lets it
  // grow past react-arborist's assigned slot) and write the measured
  // value back into the shared heights map. When it changes we
  // schedule a coalesced redraw so react-window re-reads rowHeight
  // and re-lays out its offsets.
  //
  // Anchored to the DOM node via a callback ref because that same
  // node also needs `dragHandle` from react-dnd; we compose both
  // refs on the row div below.
  const measureRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!wrap) return;
    const el = measureRef.current;
    if (!el) return;
    const key = d.id;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      // borderBoxSize is the modern, layout-inclusive read; contentRect
      // is the fallback.
      const bb = entry.borderBoxSize?.[0];
      const raw = bb ? bb.blockSize : entry.contentRect.height;
      const h = Math.ceil(raw);
      if (h <= 0) return;
      if (heightsRef.current.get(key) !== h) {
        heightsRef.current.set(key, h);
        requestRedraw();
      }
    });
    observer.observe(el);
    return () => {
      // Only tear down the observer — DON'T clear the height entry.
      // Row unmounts fire on virtualization scroll, on parent-level
      // re-renders that change NogginTree's `NodeRow` identity (any
      // click that shifts `selectedPath` does this today), and on the
      // wrap-off transition. Only the last one wants the map cleared,
      // and it's already handled by the wrap-toggle useLayoutEffect
      // above that calls `heightsRef.current.clear()`. Clearing here
      // instead flashed rows down to the fallback height and back on
      // every click. Heights are content-derived: while a row is
      // mounted the ResizeObserver keeps its entry current; when it
      // unmounts the entry stays valid for the next mount at the
      // same key. Truly-deleted keys leak an ~16-byte entry — fine.
      observer.disconnect();
    };
  }, [wrap, d.id, heightsRef, requestRedraw]);

  // Compose react-dnd's dragHandle with our measurement ref.
  const rowRef = useCallback((el: HTMLDivElement | null) => {
    dragHandle?.(el);
    measureRef.current = el;
  }, [dragHandle]);

  const rowInner = (
    <div
      ref={rowRef}
      style={rowStyle}
      className={cn(
        'noggin-row',
        isActive && 'active',
        isSelected && 'selected',
        isFocused && 'focused',
        node.willReceiveDrop && 'drop-into',
        d.done && 'done',
        isLink && 'link',
        p.classNames?.row,
        isSelected && p.classNames?.rowSelected,
        isActive && p.classNames?.rowActive,
        d.done && p.classNames?.rowDone,
      )}
      onContextMenu={usingHostMenu
        ? (e) => { e.preventDefault(); openHostMenu(e.clientX, e.clientY, d); }
        : undefined /* Radix's ContextMenu.Trigger handles it */}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (isActive) return;
        // Double-click on a non-active row → make it active. Pull
        // selection along so the user's keyboard focus and the
        // engine's persistent spotlight align (same behaviour as
        // Alt+Enter and the "Make active" context-menu item).
        p.onSelect(d.path);
        void actions.activate(d.key);
      }}
    >
      <Twisty open={node.isOpen} hasKids={!!hasKids} onToggle={() => node.toggle()} />
      <DoneIcon
        done={d.done}
        onClick={(e) => {
          e.stopPropagation();
          void actions.toggleDone(d.key, d.done);
        }}
      />
      {show !== 'none' && (
        <span className={cn('row-label', `row-label-${show}`, p.classNames?.path)}>
          {show === 'key' ? d.key : show === 'path' ? d.path : d.path.slice(d.path.lastIndexOf('/') + 1)}
        </span>
      )}
      {isLink && <Icon name="link" className="link-icon" title="Link" />}
      {p.renamingPath === d.path ? (
        <input
          ref={(el) => {
            // Replace `autoFocus`. arborist's row-container useEffect
            // fires `el.focus()` on the row's outer div whenever
            // `node.isFocused && !node.isEditing` \u2014 which races our
            // autoFocus and (sometimes) wins, leaving the input
            // mounted but unfocused. Schedule the input focus on a
            // microtask so it runs AFTER arborist's effect.
            if (!el) return;
            queueMicrotask(() => {
              if (document.body.contains(el)) {
                el.focus();
                el.select();
              }
            });
          }}
          className="noggin-row-rename"
          defaultValue={d.title}
          placeholder={d.title ? '' : 'New item title\u2026'}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            // Stop every key from bubbling to arborist's
            // `[role="tree"]` onKeyDown. Arborist hijacks Home, End,
            // Tab, Space, *, ArrowLeft/Right, ArrowUp/Down as
            // tree-navigation keys without checking the event
            // target. If we let them bubble, pressing Home in the
            // rename input would jump focus to the first tree row
            // instead of moving the caret to the start of the title.
            //
            // We still process our own explicit shortcuts below;
            // everything else falls through to the input's default
            // behaviour (which is what a text field should do for
            // Home/End/arrows/Space/etc).
            e.stopPropagation();

            // Plain Enter (no modifiers) is the "commit" key. We
            // deliberately don't match Ctrl/Meta/Alt/Shift here \u2014
            // those combos are tree gestures (Ctrl+Enter = addChild,
            // Shift+Enter = addSiblingBefore) and need to fall
            // through to the intercept logic below.
            if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
              e.preventDefault();
              const v = e.currentTarget.value.trim();
              const committed = !!v && v !== d.title;
              if (committed) void actions.rename(d.key, v);
              p.onRenameEnd?.({ committed });
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              p.onRenameEnd?.({ committed: false });
              return;
            }
            // Bare ArrowUp / ArrowDown: commit (or cancel if empty /
            // unchanged) then move keyboard focus to the prev / next
            // visible row.
            if (
              (e.key === 'ArrowUp' || e.key === 'ArrowDown')
              && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
            ) {
              e.preventDefault();
              const v = e.currentTarget.value.trim();
              const committed = !!v && v !== d.title;
              if (committed) void actions.rename(d.key, v);
              p.onRenameEnd?.({ committed });
              const dir = e.key;
              // Move arborist focus on the next microtask, after the
              // host's renamingPath state-change has been queued.
              // tree.focus() under selectionFollowsFocus selects the
              // target row too, which propagates back as onSelect \u2014
              // host's selectedPath update then pulls DOM focus to
              // the tree root via the existing effect.
              queueMicrotask(() => {
                const tree = treeRef.current;
                if (!tree) return;
                const target = dir === 'ArrowUp' ? tree.prevNode : tree.nextNode;
                if (target) tree.focus(target);
              });
              return;
            }
            // Tree gesture intercept: the user typed a title and
            // then hit an add/move shortcut without pressing Enter
            // first. Auto-commit the partly-typed title and dispatch
            // the gesture so it lands on the just-saved row. Without
            // this, arborist's container would steal focus away on
            // some of these keys, the input would blur with onBlur
            // possibly racing with React's unmount, and the newly
            // added row would vanish.
            const gesture = gestureForKey(e.nativeEvent);
            if (shouldInterceptFromRename(gesture)) {
              e.preventDefault();
              e.stopPropagation();
              const v = e.currentTarget.value.trim();
              if (!v) {
                // No title typed yet — don't save garbage, but also
                // don't dispatch a gesture against a row that may
                // get auto-deleted (cancel-of-fresh deletes empty
                // new rows). Cancel and bail.
                p.onRenameEnd?.({ committed: false });
                return;
              }
              const committed = v !== d.title;
              if (committed) {
                void actions.rename(d.key, v);
              }
              // Clear the host's `renamingPath` before dispatching
              // a structural gesture. Otherwise the gesture
              // re-numbers rows and the stale `renamingPath` suddenly
              // matches a different item, dropping it into rename
              // mode. Pass through `committed` so the host doesn't
              // mistake a non-committing edit for an abandonment
              // (and delete a fresh row that just had its title
              // dispatched).
              p.onRenameEnd?.({ committed });
              // Engine queue serializes the edit + the gesture's
              // verb in order; dispatch immediately via the tree's
              // dispatcher (which also drives our default UI
              // orchestration — e.g. drop a newly-added row into
              // rename mode).
              void dispatchGesture(d, gesture!);
            }
          }}
          onBlur={(e) => {
            const v = e.currentTarget.value.trim();
            const committed = !!v && v !== d.title;
            if (committed) void actions.rename(d.key, v);
            p.onRenameEnd?.({ committed });
          }}
        />
      ) : (
        <span className={cn('title', p.classNames?.title)} title={d.title}>{d.title || '(untitled)'}</span>
      )}
      {d.noteCount > 0 && (
        <span className="note-badge" title={`${d.noteCount} note${d.noteCount === 1 ? '' : 's'}`}>
          <Icon name="note" /> {d.noteCount}
        </span>
      )}
      {node.willReceiveDrop && (
        <span className="noggin-drop-label">
          {altDrag ? <><Icon name="link" /> Link inside</> : '→ Inside'} &ldquo;{truncate(d.title || '(untitled)')}&rdquo;
        </span>
      )}
    </div>
  );

  if (usingHostMenu) return rowInner;
  return (
    <TreeRowContextMenu
      buildEntries={() => buildEntries(d, () => { /* Radix dismisses; nothing extra needed */ })}
      onOpen={() => onRowMenuOpen(d)}
    >
      {rowInner}
    </TreeRowContextMenu>
  );
}

function Twisty({ open, hasKids, onToggle }: { open: boolean; hasKids: boolean; onToggle: () => void }) {
  if (!hasKids) return <span className="twisty placeholder" />;
  return (
    <button
      className="twisty"
      aria-label={open ? 'Collapse' : 'Expand'}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
    >
      <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true" style={{ transform: open ? 'rotate(90deg)' : 'rotate(0)' }}>
        <path d="M5 3l6 5-6 5z" fill="currentColor" />
      </svg>
    </button>
  );
}

function DoneIcon({ done, onClick }: { done: boolean; onClick: React.MouseEventHandler }) {
  const label = done ? 'Reopen' : 'Mark done';
  return (
    <button
      className={'done-icon ' + (done ? 'done' : 'open')}
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={done}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        {done ? (
          <>
            <circle cx="8" cy="8" r="7" fill="currentColor" />
            <path d="M11.78 5.72a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L4.22 8.78a.75.75 0 1 1 1.06-1.06L7 9.44l3.72-3.72a.75.75 0 0 1 1.06 0Z" fill="var(--noggin-canvas-bg)" />
          </>
        ) : (
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.4" fill="none" />
        )}
      </svg>
    </button>
  );
}

/**
 * Insertion-line cursor with a textual destination badge. Lifted
 * straight from the extension; computes its label from arborist's
 * live drag state (tree.state.dnd) so it always matches what onMove
 * will receive.
 */
function DropCursor({ top, left, indent, treeRef, linkMode }: CursorProps & {
  treeRef: React.RefObject<TreeApi<NogginNode> | null>;
  linkMode: boolean;
}) {
  lastCursorType.current = 'line';

  const tree = treeRef.current;
  const label = describeLineDrop(tree);

  const style: CSSProperties = { top: top - 1, left, right: indent };
  return (
    <div className="noggin-cursor" style={style}>
      <span className="noggin-cursor-dot" />
      {(label || linkMode) && (
        <span className="noggin-cursor-label">
          {linkMode && <><Icon name="link" /> Link{label ? ': ' : ''}</>}
          {label}
        </span>
      )}
    </div>
  );
}

function describeLineDrop(tree: TreeApi<NogginNode> | null): string | null {
  if (!tree) return null;
  const { parentId, index } = tree.state.dnd;
  const parent = parentId ? tree.get(parentId) : null;
  const siblings = parent ? (parent.children ?? []) : tree.root.children ?? [];

  if (typeof index !== 'number') {
    return parent ? `Inside "${truncate(parent.data.title)}"` : null;
  }
  if (siblings.length === 0) {
    return parent ? `First child of "${truncate(parent.data.title)}"` : 'New root';
  }
  if (index === 0) {
    if (parent) return `First child of "${truncate(parent.data.title)}"`;
    return `Before "${truncate(siblings[0]!.data.title)}"`;
  }
  if (index >= siblings.length) {
    return `After "${truncate(siblings[siblings.length - 1]!.data.title)}"`;
  }
  const after = siblings[index - 1];
  if (after) return `After "${truncate(after.data.title)}"`;
  return `Before "${truncate(siblings[index]!.data.title)}"`;
}

/**
 * Translate arborist's (parentId, index, cursorType) into a
 * {fromPath, kind, anchorPath} intent the host can map to verbs.move().
 *
 * - cursorType 'highlight' → drop ONTO a row → kind 'into', anchor = that row.
 * - cursorType 'line' → drop BETWEEN rows:
 *     - index === 0 and parent exists → "first child of parent" → into parent.
 *     - index === 0 and no parent (root) → before first root sibling.
 *     - index > 0 → after sibling[index - 1].
 *     - index >= siblings.length → after last sibling.
 *     - empty parent → into parent (treat the empty gap as "first child").
 */
function resolveMoveIntent(
  tree: TreeApi<NogginNode> | null,
  args: { dragIds: string[]; parentId: string | null; index: number },
  cursorType: 'line' | 'highlight',
): NogginMoveIntent | null {
  if (!tree) return null;
  const dragKey = args.dragIds[0];
  if (!dragKey) return null;
  const source = tree.get(dragKey);
  if (!source) return null;
  const fromPath = source.data.path;

  // Highlight cursor → drop into the parent row directly.
  if (cursorType === 'highlight') {
    if (!args.parentId) return null; // can't drop INTO the root
    const parent = tree.get(args.parentId);
    if (!parent) return null;
    return { fromPath, kind: 'into', anchorPath: parent.data.path };
  }

  // Line cursor: between two rows, or at the boundary of a sibling list.
  const parent = args.parentId ? tree.get(args.parentId) : null;
  const siblings: NodeApi<NogginNode>[] = parent
    ? (parent.children ?? [])
    : (tree.root.children ?? []);

  // Empty parent (or no roots) — treat as "first child of parent".
  if (siblings.length === 0) {
    if (!parent) return null;
    return { fromPath, kind: 'into', anchorPath: parent.data.path };
  }

  // Index === 0 with a parent: "first child of parent".
  if (args.index === 0 && parent) {
    return { fromPath, kind: 'into', anchorPath: parent.data.path };
  }
  // Index === 0 at the root: "before sibling[0]".
  if (args.index === 0) {
    return { fromPath, kind: 'before', anchorPath: siblings[0]!.data.path };
  }
  // Index past the last sibling: "after last sibling".
  if (args.index >= siblings.length) {
    return { fromPath, kind: 'after', anchorPath: siblings[siblings.length - 1]!.data.path };
  }
  // Between two siblings: anchor on the previous sibling, kind 'after'.
  return { fromPath, kind: 'after', anchorPath: siblings[args.index - 1]!.data.path };
}

function truncate(s: string, max = 36): string {
  const t = s || '(untitled)';
  return t.length <= max ? t : t.slice(0, max - 1) + '…';
}
