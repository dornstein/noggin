// Shared drag-out helper for dragging noggin items from any view or surface
// (Orient, Pulse, Markdown, Details, etc.) into external drop targets such as
// the VS Code chat composer via `onRowDragStart`.

import type { DragEvent as ReactDragEvent } from 'react';
import type { NogginNode } from '../types';
import { setInternalTreeDragActive } from './attachments';

export type RowDragStartHandler = (node: NogginNode, event: DragEvent) => void;

export interface ExternalItemDragOptions {
  /**
   * Clear browser-populated drag payloads (e.g. `text/uri-list` / `text/plain`
   * automatically attached when dragging an `<a href="...">`) before invoking
   * `onRowDragStart`.
   */
  clearBrowserData?: boolean;
}

export interface ExternalItemDragProps {
  draggable: true;
  onDragStart: (event: ReactDragEvent<HTMLElement>) => void;
}

function clearBrowserDragData(dt: DataTransfer | null | undefined): void {
  if (!dt || typeof dt.clearData !== 'function') return;
  try {
    dt.clearData();
  } catch {
    for (const type of ['text/uri-list', 'text/plain', 'text/html']) {
      try { dt.clearData(type); } catch { /* ignore */ }
    }
  }
}

/**
 * Returns `draggable` + `onDragStart` props for an item element outside
 * `react-arborist` when `onRowDragStart` is provided, or an empty object
 * (omitting `draggable` entirely) when disabled or when `node` is missing.
 */
export function externalItemDragProps(
  node: NogginNode | null | undefined,
  onRowDragStart: RowDragStartHandler | undefined,
  opts?: ExternalItemDragOptions,
): ExternalItemDragProps | Record<string, never> {
  if (!node || !onRowDragStart) return {};
  return {
    draggable: true,
    onDragStart: (event: ReactDragEvent<HTMLElement>) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.closest('input, textarea, [contenteditable="true"]') || target.isContentEditable)) {
        return;
      }
      setInternalTreeDragActive(true);
      // Stop propagation before reaching window-level react-dnd HTML5Backend
      // (which may still be mounted behind a modal dialog or in another pane)
      // so handleTopDragStart does not call preventDefault() on custom-MIME drags.
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation?.();
      if (opts?.clearBrowserData || Boolean(target?.closest('a[href]'))) {
        clearBrowserDragData(event.dataTransfer);
      }
      onRowDragStart(node, event.nativeEvent);
    },
  };
}
