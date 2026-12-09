// Confirmation dialog when archiving an item that still has unarchived
// descendants (or unarchiving an item that has archived descendants).
// Mirrors CloseItemDialog's Radix dialog shell and gate hook pattern.

import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Noggin } from '@noggin/engine';
import type { NogginActions, NogginItemKey } from '../actions';
import { countDescendantsByArchived, isLinkEntry, itemFor, prerequisitesOf } from '../treeOps';
import { cn } from '../cn';
import { StateGlyph, underlyingStateOf, type LiveItemState } from './StateGlyph';

interface ArchiveDialogState {
  key: NogginItemKey;
  archived: boolean;
}

interface SubitemRow {
  key: string;
  title: string;
  depth: number;
  state: LiveItemState;
  archived: boolean;
}

function isWaiting(noggin: Noggin, itemKey: string): boolean {
  const item = itemFor(noggin, itemKey);
  return !!item && item.status !== 'done' && prerequisitesOf(noggin, itemKey).some((p) => p.status !== 'done');
}

function matchingSubitems(noggin: Noggin, key: string, targetArchived: boolean): SubitemRow[] {
  const item = itemFor(noggin, key);
  if (!item) return [];
  const out: SubitemRow[] = [];
  const walk = (parentKey: string, depth: number) => {
    for (const e of noggin.childrenOf(parentKey)) {
      if (isLinkEntry(e)) continue;
      if (Boolean(e.archived) === !targetArchived) {
        out.push({
          key: e.key,
          title: e.title,
          depth,
          state: underlyingStateOf({ ...e, waiting: isWaiting(noggin, e.key) }),
          archived: e.archived === true,
        });
      }
      walk(e.key, depth + 1);
    }
  };
  walk(item.key, 0);
  return out;
}

/** True when setting `archived` on `key` should prompt about descendants. */
export function needsArchiveDialog(noggin: Noggin, key: string, archived: boolean): boolean {
  const item = itemFor(noggin, key);
  if (!item) return false;
  if (Boolean(item.archived) === archived) return false;
  return countDescendantsByArchived(noggin, key, !archived) > 0;
}

/**
 * Wraps `actions` so archiving an item with unarchived descendants (or
 * unarchiving one with archived descendants) opens a confirmation dialog
 * offering subtree vs. single-item action.
 */
export function useArchiveGate(actions: NogginActions): { actions: NogginActions; dialog: ReactNode } {
  const [pending, setPending] = useState<ArchiveDialogState | null>(null);
  const gated = useMemo<NogginActions>(() => ({
    ...actions,
    setArchived: (key, archived, opts) => {
      if (
        actions.noggin.readOnly !== true
        && !opts?.subtree
        && !opts?.force
        && needsArchiveDialog(actions.noggin, key, archived)
      ) {
        setPending({ key, archived });
        return Promise.resolve({ key, archived: !archived });
      }
      return opts !== undefined ? actions.setArchived(key, archived, opts) : actions.setArchived(key, archived);
    },
  }), [actions]);

  const dialog = pending ? (
    <ArchiveItemDialog
      actions={actions}
      itemKey={pending.key}
      archived={pending.archived}
      onClose={() => setPending(null)}
    />
  ) : null;

  return { actions: gated, dialog };
}

export function ArchiveItemDialog({
  actions,
  itemKey,
  archived,
  onClose,
}: {
  actions: NogginActions;
  itemKey: NogginItemKey;
  archived: boolean;
  onClose: () => void;
}) {
  const noggin = actions.noggin;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const sub = noggin.onDidChange(() => bump());
    return () => sub.dispose();
  }, [noggin]);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const [running, setRunning] = useState(false);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  const item = itemFor(noggin, itemKey);
  const gone = !item || Boolean(item.archived) === archived;
  useEffect(() => { if (gone) onClose(); }, [gone, onClose]);
  if (!item) return null;

  const rows = matchingSubitems(noggin, itemKey, archived);
  const titleState = underlyingStateOf({ ...item, waiting: isWaiting(noggin, item.key) });
  const titleArchived = item.archived === true;
  const verb = archived ? 'Archive' : 'Unarchive';

  const run = async (subtree: boolean) => {
    setRunning(true);
    try {
      await actions.setArchived(itemKey, archived, subtree ? { subtree: true } : (archived ? { force: true } : undefined));
      onClose();
    } catch {
      // Host middleware reports errors.
    } finally {
      if (alive.current) setRunning(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-close-dialog"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => { e.preventDefault(); cancelRef.current?.focus(); }}
          onKeyDown={(e) => { e.stopPropagation(); }}
        >
          <Dialog.Title className="noggin-dialog-title">
            <span className={cn('noggin-state', titleState, titleArchived && 'is-archived')}>
              <StateGlyph state={titleState} archived={titleArchived} size={16} />
            </span>
            <span>{item.title || '(untitled)'}</span>
          </Dialog.Title>
          {rows.length > 0 && (
            <section className="noggin-close-section" aria-label={archived ? 'Unarchived subitems' : 'Archived subitems'}>
              <div className="noggin-close-section-header">
                <span className="noggin-close-section-label">
                  {archived ? `Unarchived subitems (${rows.length})` : `Archived subitems (${rows.length})`}
                </span>
              </div>
              <ul className="noggin-close-rows">
                {rows.map((r) => (
                  <li
                    key={r.key}
                    className="noggin-close-row"
                    style={{ paddingLeft: 4 + r.depth * 16 }}
                  >
                    <span className={cn('noggin-state', r.state, r.archived && 'is-archived')}>
                      <StateGlyph state={r.state} archived={r.archived} />
                    </span>
                    <span className="noggin-close-title">{r.title || '(untitled)'}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="noggin-dialog-buttons">
            <button
              type="button"
              className="noggin-dialog-btn primary"
              disabled={running}
              onClick={() => void run(true)}
            >
              {`${verb} subtree (${rows.length + 1})`}
            </button>
            <button
              type="button"
              className="noggin-dialog-btn"
              disabled={running}
              onClick={() => void run(false)}
            >
              {`${verb} this item only`}
            </button>
            <Dialog.Close asChild>
              <button type="button" className="noggin-dialog-btn" ref={cancelRef}>Cancel</button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
