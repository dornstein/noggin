// The dialog that opens when the user marks done an item that still
// has open subitems or open prerequisites. It lists both, live; each
// list's "Close all" closes its rows (deepest first), and the bottom
// button marks the item done, with `force` while anything is still
// open.
//
// "Close all" never closes anything that isn't listed: a row whose own
// close would need something else closed first (open subitems that
// aren't its listed ones, or open prerequisites) is left open and
// marked with the reason. The engine refuses those closes too; the
// dialog checks first so the row can say why.

import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Entry, Noggin } from '@noggin/engine';
import type { NogginActions, NogginItemKey } from '../actions';
import { countOpenDescendants, isLinkEntry, itemFor, prerequisitesOf } from '../treeOps';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { ItemStateIcon } from './ItemStateIcon';
import { underlyingStateOf, type LiveItemState } from './StateGlyph';

interface CloseRow {
  /** The entry's key (a link's own key, for a link row). */
  key: string;
  /** The item closing this row closes. */
  itemKey: string;
  title: string;
  depth: number;
  done: boolean;
  state: LiveItemState;
  archived: boolean;
  isLink: boolean;
}

type Section = 'subitems' | 'prerequisites';

function isWaiting(noggin: Noggin, itemKey: string): boolean {
  const item = itemFor(noggin, itemKey);
  return !!item && item.status !== 'done' && prerequisitesOf(noggin, itemKey).some((p) => p.status !== 'done');
}

function rowFor(noggin: Noggin, entry: Entry, depth: number): CloseRow | null {
  const item = isLinkEntry(entry) ? itemFor(noggin, entry.key) : entry;
  if (!item) return null;
  return {
    key: entry.key,
    itemKey: item.key,
    title: item.title,
    depth,
    done: item.status === 'done' || item.archived === true,
    state: underlyingStateOf({ ...item, waiting: isWaiting(noggin, item.key) }),
    archived: item.archived === true,
    isLink: isLinkEntry(entry),
  };
}

/** Every entry under `key`'s item, in tree order. Links are leaves. */
export function subitemRows(noggin: Noggin, key: string): CloseRow[] {
  const item = itemFor(noggin, key);
  if (!item) return [];
  const out: CloseRow[] = [];
  const walk = (parentKey: string, depth: number) => {
    for (const e of noggin.childrenOf(parentKey)) {
      const row = rowFor(noggin, e, depth);
      if (row) out.push(row);
      if (!isLinkEntry(e)) walk(e.key, depth + 1);
    }
  };
  walk(item.key, 0);
  return out;
}

export function prerequisiteRows(noggin: Noggin, key: string): CloseRow[] {
  return prerequisitesOf(noggin, key)
    .map((p) => rowFor(noggin, p, 0))
    .filter((r): r is CloseRow => r !== null);
}

/** Why closing `key`'s item on its own would be refused, or null. Items in `closing` count as done. */
export function closeBlocker(noggin: Noggin, key: string, closing: ReadonlySet<string> = new Set()): string | null {
  const open = countOpenDescendants(noggin, key, closing);
  if (open > 0) return `${open} open subitem${open === 1 ? '' : 's'}`;
  const prereqs = prerequisitesOf(noggin, key).filter((p) => p.status !== 'done' && !closing.has(p.key));
  if (prereqs.length === 1) return `Waiting on \u201c${prereqs[0]!.title || '(untitled)'}\u201d`;
  if (prereqs.length > 1) return `Waiting on ${prereqs.length} prerequisites`;
  return null;
}

/** True when marking `key`'s item done should open the close dialog. */
export function needsCloseDialog(noggin: Noggin, key: string): boolean {
  const item = itemFor(noggin, key);
  return !!item && item.status !== 'done' && closeBlocker(noggin, key) !== null;
}

/**
 * Wraps `actions` so marking an item done opens the close dialog when
 * the item still has open subitems or open prerequisites. Render the
 * returned `dialog` somewhere in the component.
 */
export function useMarkDoneGate(actions: NogginActions): { actions: NogginActions; dialog: ReactNode } {
  const [key, setKey] = useState<NogginItemKey | null>(null);
  const gated = useMemo<NogginActions>(() => ({
    ...actions,
    toggleDone: (k, currentlyDone) => {
      if (!currentlyDone && actions.noggin.readOnly !== true && needsCloseDialog(actions.noggin, k)) {
        setKey(k);
        return Promise.resolve({ key: k, nowDone: false });
      }
      return actions.toggleDone(k, currentlyDone);
    },
  }), [actions]);
  const dialog = key
    ? <CloseItemDialog actions={actions} itemKey={key} onClose={() => setKey(null)} />
    : null;
  return { actions: gated, dialog };
}

export function CloseItemDialog({ actions, itemKey, onClose, onItemClosed }: {
  actions: NogginActions;
  itemKey: NogginItemKey;
  onClose: () => void;
  onItemClosed?: () => void;
}) {
  const noggin = actions.noggin;
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const sub = noggin.onDidChange(() => bump());
    return () => sub.dispose();
  }, [noggin]);

  // Rows that Close all had to leave open, by section and key.
  const [blocked, setBlocked] = useState<ReadonlySet<string>>(new Set());
  // Rows stay listed once shown, so closing one turns it ✓ instead of
  // dropping it from the list.
  const shown = useRef(new Set<string>());
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  const item = itemFor(noggin, itemKey);
  const gone = !item || item.status === 'done';
  useEffect(() => { if (gone) onClose(); }, [gone, onClose]);
  if (!item) return null;

  const listed = (rows: CloseRow[]): CloseRow[] => rows.filter((r) => {
    if (!r.done) shown.current.add(r.key);
    return shown.current.has(r.key);
  });
  const subitems = listed(subitemRows(noggin, itemKey));
  const prereqs = listed(prerequisiteRows(noggin, itemKey));
  const anyOpen = subitems.some((r) => !r.done) || prereqs.some((r) => !r.done);
  const titleState = underlyingStateOf({ ...item, waiting: isWaiting(noggin, item.key) });
  const titleArchived = item.archived === true;

  const rowsOf = (section: Section) => section === 'subitems'
    ? subitemRows(noggin, itemKey)
    : prerequisiteRows(noggin, itemKey);

  const closeAll = (section: Section) => {
    let left = rowsOf(section)
      .filter((r) => !r.done)
      .sort((a, b) => b.depth - a.depth);
    const closing = new Set<string>();
    // A row can be blocked only by a row closed later in the same pass
    // (e.g. a sibling it waits on), so keep passing while rows close.
    // Edits are carried out in order, so none has to wait here for the last.
    for (let before = -1; before !== left.length;) {
      before = left.length;
      left = left.filter((row) => {
        if (closing.has(row.itemKey)) return false;
        if (closeBlocker(noggin, row.itemKey, closing)) return true;
        closing.add(row.itemKey);
        void actions.markDone(row.itemKey);
        return false;
      });
    }
    setBlocked((prev) => new Set([
      ...[...prev].filter((k) => !k.startsWith(`${section}:`)),
      ...left.map((row) => `${section}:${row.key}`),
    ]));
  };

  // Looked up as it shows, so the reason keeps up with the noggin.
  const blockerOf = (section: Section) => (row: CloseRow): string | null => (
    !row.done && blocked.has(`${section}:${row.key}`) ? closeBlocker(noggin, row.itemKey) : null
  );

  const markDone = () => {
    void actions.markDone(itemKey, anyOpen ? { force: true } : {}).then(() => onItemClosed?.());
    onClose();
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-close-dialog"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => { e.preventDefault(); cancelRef.current?.focus(); }}
          // Keep keys inside the dialog: hosts (and the details pane)
          // listen for tree gestures on ancestors in the React tree.
          onKeyDown={(e) => { e.stopPropagation(); }}
        >
          <Dialog.Title className="noggin-dialog-title">
            <ItemStateIcon
              item={item}
              state={titleState}
              archived={titleArchived}
              size={16}
              className={cn('noggin-state', titleState, titleArchived && 'is-archived')}
            />
            <span>{item.title || '(untitled)'}</span>
          </Dialog.Title>
          {subitems.length > 0 && (
            <CloseSection
              label="Open subitems"
              rows={subitems}
              blockerOf={blockerOf('subitems')}
              onCloseAll={() => closeAll('subitems')}
              disabled={!subitems.some((r) => !r.done)}
            />
          )}
          {prereqs.length > 0 && (
            <CloseSection
              label="Prerequisites"
              rows={prereqs}
              blockerOf={blockerOf('prerequisites')}
              onCloseAll={() => closeAll('prerequisites')}
              disabled={!prereqs.some((r) => !r.done)}
            />
          )}
          <div className="noggin-dialog-buttons">
            <button
              type="button"
              className="noggin-dialog-btn primary"
              onClick={markDone}
            >
              {anyOpen ? 'Mark done anyway' : 'Mark done'}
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

function CloseSection({ label, rows, blockerOf, onCloseAll, disabled }: {
  label: string;
  rows: CloseRow[];
  blockerOf: (row: CloseRow) => string | null;
  onCloseAll: () => void;
  disabled: boolean;
}) {
  return (
    <section className="noggin-close-section" aria-label={label}>
      <div className="noggin-close-section-header">
        <span className="noggin-close-section-label">{label}</span>
        <button type="button" className="noggin-dialog-btn small" disabled={disabled} onClick={onCloseAll}>
          Close all
        </button>
      </div>
      <ul className="noggin-close-rows" aria-live="polite">
        {rows.map((r) => {
          const blocker = blockerOf(r);
          return (
            <li
              key={r.key}
              className={cn('noggin-close-row', r.done && 'done', blocker && 'failed')}
              style={{ paddingLeft: 4 + r.depth * 16 }}
            >
              <ItemStateIcon
                item={{ key: r.key, linkTo: r.itemKey }}
                state={r.state}
                archived={r.archived}
                className={cn('noggin-state', r.state, r.archived && 'is-archived')}
              />
              {r.isLink && <Icon name="link" className="link-icon" title="Link" />}
              <span className="noggin-close-title">{r.title || '(untitled)'}</span>
              {blocker && (
                <span className="noggin-close-failed">
                  <Icon name="error" /> {blocker}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
