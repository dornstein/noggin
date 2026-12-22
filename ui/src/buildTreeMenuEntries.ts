// buildTreeMenuEntries — canonical right-click / kebab menu builder.
//
// Both NogginTree and NogginDetails call this for their built-in
// menus; it's also exported publicly so hosts that render the menu
// in a native popup (e.g. VS Code's `showQuickPick`) get exactly
// the same entries the components would have shown.
//
// Pure builder — no React, no menu chrome. The caller passes the
// action surface (so each entry's `onClick` is pre-wired) and the
// item the menu anchors to (by key). Disabled state and labels are
// derived against the action's bound noggin at call time.

import type { NogginActions, NogginItemKey } from './actions.js';
import type { TreeContextMenuEntry } from './types.js';
import { buildItemCommands, type ItemContextCommand, type ItemReveal } from './internal/itemCommands.js';

/**
 * @public
 * Options for {@link buildTreeMenuEntries}.
 */
export interface BuildTreeMenuEntriesOptions {
  /** The action surface to fire from each entry. */
  readonly actions: NogginActions;
  /** The item the menu anchors to. */
  readonly key: NogginItemKey;
  /**
   * Optional callback for the "Rename" entry. Renaming is a UI
   * state change (flip the row into inline-rename mode), not a
   * verb call — components hook this to their own renamingPath
   * sink. Omit if the surface does not support inline rename
   * (the entry renders disabled).
   */
  readonly onRequestRename?: (key: NogginItemKey) => void;
  /**
   * Enables "Copy reference": called with the key of the item the row
   * shows (the linked item, for a link row). The caller remembers it
   * and passes it back as `linkSourceKey`; the shared components use
   * `actions.copiedReference` for both. Omit to hide the entry.
   */
  readonly onCopyAsLink?: (itemKey: NogginItemKey) => void;
  /**
   * Item most recently copied with "Copy reference". When set (and
   * still present), the menu offers "Paste link after", "Paste link
   * inside" (item rows only), and "Add … as prerequisite".
   */
  readonly linkSourceKey?: NogginItemKey | null;
  /** Optional "Open details" entry (modal/dialog hosts). */
  readonly onOpenDetails?: () => void;
  /** Optional "Reveal in" entries, one per view. */
  readonly reveal?: ItemReveal;
  /** Optional inline phantom child creation handler for the "Add -> Child" entry. */
  readonly onAddChild?: () => void;
  /** Optional custom handler for "Copy item key" (defaults to system clipboard). */
  readonly onCopyKey?: (key: NogginItemKey) => void;
  /** Include "Copy item key". Defaults to `true`. */
  readonly copyKey?: boolean;
  /** Enable positional move/indent entries. Defaults to `true`. */
  readonly allowStructuralMoves?: boolean;
  /** Optional view- or card-specific commands placed at the top of the menu. */
  readonly contextCommands?: readonly ItemContextCommand[];
}

/**
 * @public
 * Build the canonical context-menu entries for an item.
 *
 * Returns an empty array when the item isn't present in the bound
 * noggin (e.g. the menu was opened on a row that's since been
 * removed).
 */
export function buildTreeMenuEntries(
  opts: BuildTreeMenuEntriesOptions,
): readonly TreeContextMenuEntry[] {
  return buildItemCommands(opts).menuEntries;
}
