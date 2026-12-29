// @noggin/ui/errors — host-side error catalog for React UI consumers.
//
// Engine errors carry a stable `code` and a structured `data` payload
// (see `engine/noggin-api.d.mts`). This module turns those into the
// short user-facing strings the Copilot plugin canvas and the desktop
// renderer show in banners, modals, and toasts.
//
// The CLI has its own catalog at `cli/error-messages.mjs` because its
// users speak `--flag` vocabulary. This catalog is for clickable UIs:
// it references gestures the user actually performs in the tree (drag,
// right-click, keyboard chords) rather than command-line switches.

import type { NogginErrorData } from '@noggin/engine';

/** Shape of the engine error we render from. Mirrors the engine's
 *  `NogginError` + the `error` object inside a JSON envelope. */
export interface RenderableError {
  readonly code: string;
  readonly message: string;
  readonly data?: NogginErrorData;
}

/** @public What to tell the user about anything that was thrown. */
export function errorText(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'message' in err) {
    return 'code' in err && typeof err.code === 'string'
      ? uiErrorMessage(err as RenderableError)
      : String(err.message);
  }
  return String(err);
}

/**
 * @public
 * Render an engine error as a user-friendly string suitable for a
 * UI banner / toast / modal. Falls back to the engine's `message`
 * when the code isn't in this catalog — that string is host-neutral
 * and short, but not necessarily polished.
 */
export function uiErrorMessage(err: RenderableError): string {
  const { code, message, data = {} } = err;
  switch (code) {
    case 'no-location':
      return 'No noggin file specified.';

    case 'no-provider':
      if (data.scheme) return `No provider for ${data.scheme}://`;
      return 'Could not open this noggin (no default provider registered).';

    case 'path-not-found':
      return `Item not found: ${data.path ?? '(unknown)'}.`;

    case 'item-not-found':
      return `Item not found: ${data.key ?? '(unknown)'}.`;

    case 'key-required':
    case 'path-required':
      return 'No target item selected.';

    case 'invalid-key':
      return message;

    case 'cycle': {
      const title = data.title || 'this item';
      if (data.prerequisite === true) {
        if (data.prerequisitePath === data.path) return "An item can't be its own prerequisite.";
        const pre = data.prerequisiteTitle || 'that item';
        return `"${pre}" can't be a prerequisite of "${title}": it already waits on "${title}".`;
      }
      if (data.link === true) {
        return `A link to "${title}" can't go there: "${title}" would end up inside itself.`;
      }
      if (data.placementKind === 'into') {
        return `Can't move "${title}" into itself or a child of itself.`;
      }
      return `Can't move "${title}" next to a child of itself.`;
    }

    case 'placement-missing':
      return 'Choose where the item should go (before, after, or into).';

    case 'placement-invalid':
      return `Unknown placement: ${data.kind}.`;

    case 'title-required':
      return 'Title required.';

    case 'invalid-title':
      return 'Title must be one line.';

    case 'text-required':
      return 'Note text required.';

    case 'nothing-to-edit':
      return 'Nothing to change.';

    case 'option-misused':
      return message;

    case 'has-descendants': {
      const path = data.path ?? '(this item)';
      const n = data.descendantCount ?? 0;
      const subitem = n === 1 ? 'subitem' : 'subitems';
      return `${path} has ${n} ${subitem}. Delete the subtree to remove them too.`;
    }

    case 'open-descendants': {
      const title = data.title || 'this item';
      const n = data.openCount ?? 0;
      const sub = n === 1 ? 'open subitem' : 'open subitems';
      return `"${title}" has ${n} ${sub}. Close them first, or force-close to mark this item done anyway.`;
    }

    case 'unarchived-descendants': {
      const title = data.title || 'this item';
      const n = data.unarchivedCount ?? 0;
      const sub = n === 1 ? 'unarchived subitem' : 'unarchived subitems';
      return `"${title}" has ${n} ${sub}. Archive the subtree, or archive only this item.`;
    }

    case 'open-prerequisites': {
      const title = data.title || 'this item';
      const n = data.openCount ?? 0;
      const pre = n === 1 ? 'open prerequisite' : 'open prerequisites';
      return `"${title}" is waiting on ${n} ${pre}. Close them first, or mark it done anyway.`;
    }

    case 'invalid-note':
    case 'invalid-op':
      return message;

    case 'source-required':
    case 'dest-required':
    case 'by-required':
      return message;

    // Only the provider knows what went wrong with where a noggin is kept,
    // and what to do about it.
    case 'io':
    case 'no-file':
    case 'lock-timeout':
    case 'invalid-document':
    case 'unsupported-schema':
      return message;

    default:
      return message;
  }
}
