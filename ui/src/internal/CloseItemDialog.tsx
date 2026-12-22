// The dialog that opens when the user marks done an item that still
// has open subitems or open prerequisites. It lists both, live; each
// list's "Close all" closes its rows one at a time (deepest first),
// and the bottom button marks the item done, with `force` while
// anything is still open.
//
// "Close all" never closes anything that isn't listed: a row whose own
// close would need something else closed first (open subitems that
// aren't its listed ones, or open prerequisites) is left open and
// marked with the reason. The engine refuses those closes too; the
// dialog checks first so the refusal shows on the row instead of in
// the host's error banner.

import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Entry, Noggin } from '@noggin/engine';
import type { NogginActions, NogginItemKey } from '../actions';
import { countOpenDescendants, isLinkEntry, itemFor, prerequisitesOf } from '../treeOps';
import { uiErrorMessage } from '../errors';
import type { RenderableError } from '../errors';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { StateGlyph, underlyingStateOf, type LiveItemState } from './StateGlyph';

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
// 'blocked' rows show closeBlocker's current reason at render time, so
// the reason tracks the live noggin instead of the moment Close all ended.
type RowStatus =
  | { kind: 'queued' }
  | { kind: 'closing' }
  | { kind: 'blocked' }
  | { kind: 'failed'; reason: string };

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

/** Why closing `key`'s item on its own would be refused, or null. */
export function closeBlocker(noggin: Noggin, key: string): string | null {
  const open = countOpenDescendants(noggin, key);
  if (open > 0) return `${open} open subitem${open === 1 ? '' : 's'}`;
  const prereqs = prerequisitesOf(noggin, key).filter((p) => p.status !== 'done');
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
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const [status, setStatus] = useState<ReadonlyMap<string, RowStatus>>(new Map());
  const [running, setRunning] = useState<Section | 'item' | null>(null);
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

  const closeAll = async (section: Section) => {
    const sk = (k: string) => `${section}:${k}`;
    const update = (k: string, s?: RowStatus) => setStatus((prev) => {
      const next = new Map(prev);
      if (s) next.set(sk(k), s);
      else next.delete(sk(k));
      return next;
    });
    let pending = rowsOf(section)
      .filter((r) => !r.done)
      .sort((a, b) => b.depth - a.depth)
      .map((r) => r.key);
    if (pending.length === 0) return;
    setRunning(section);
    for (const k of pending) update(k, { kind: 'queued' });
    // A row can be blocked only by a row closed later in the same pass
    // (e.g. a sibling it waits on), so keep passing while rows close.
    let progressed = true;
    while (pending.length && progressed && alive.current) {
      progressed = false;
      const next: string[] = [];
      for (const k of pending) {
        if (!alive.current) return;
        const row = rowsOf(section).find((r) => r.key === k);
        if (!row || row.done) { update(k); continue; }
        if (closeBlocker(noggin, row.itemKey)) { next.push(k); continue; }
        update(k, { kind: 'closing' });
        try {
          await actions.markDone(row.itemKey);
          update(k);
          progressed = true;
        } catch (err) {
          update(k, { kind: 'failed', reason: uiErrorMessage(err as RenderableError) });
        }
      }
      pending = next;
    }
    if (!alive.current) return;
    for (const k of pending) {
      const row = rowsOf(section).find((r) => r.key === k);
      update(k, row && closeBlocker(noggin, row.itemKey) ? { kind: 'blocked' } : undefined);
    }
    setRunning(null);
  };

  const shownStatus = (section: Section) => (row: CloseRow): RowStatus | undefined => {
    const s = status.get(`${section}:${row.key}`);
    if (s?.kind === 'blocked') {
      const reason = row.done ? null : closeBlocker(noggin, row.itemKey);
      return reason ? { kind: 'failed', reason } : undefined;
    }
    if (s?.kind === 'failed' && row.done) return undefined;
    return s;
  };

  const markDone = async () => {
    setRunning('item');
    try {
      await actions.markDone(itemKey, anyOpen ? { force: true } : {});
      onItemClosed?.();
      onClose();
    } catch {
      // The host's actions middleware reports the error.
    } finally {
      if (alive.current) setRunning(null);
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
          // Keep keys inside the dialog: hosts (and the details pane)
          // listen for tree gestures on ancestors in the React tree.
          onKeyDown={(e) => { e.stopPropagation(); }}
        >
          <Dialog.Title className="noggin-dialog-title">
            <span className={cn('noggin-state', titleState, titleArchived && 'is-archived')}>
              <StateGlyph state={titleState} archived={titleArchived} size={16} />
            </span>
            <span>{item.title || '(untitled)'}</span>
          </Dialog.Title>
          {subitems.length > 0 && (
            <CloseSection
              label="Open subitems"
              rows={subitems}
              status={shownStatus('subitems')}
              onCloseAll={() => void closeAll('subitems')}
              disabled={running !== null || !subitems.some((r) => !r.done)}
            />
          )}
          {prereqs.length > 0 && (
            <CloseSection
              label="Prerequisites"
              rows={prereqs}
              status={shownStatus('prerequisites')}
              onCloseAll={() => void closeAll('prerequisites')}
              disabled={running !== null || !prereqs.some((r) => !r.done)}
            />
          )}
          <div className="noggin-dialog-buttons">
            <button
              type="button"
              className="noggin-dialog-btn primary"
              disabled={running !== null}
              onClick={() => void markDone()}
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

function CloseSection({ label, rows, status, onCloseAll, disabled }: {
  label: string;
  rows: CloseRow[];
  status: (row: CloseRow) => RowStatus | undefined;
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
          const s = status(r);
          const state = r.state;
          return (
            <li
              key={r.key}
              className={cn('noggin-close-row', r.done && 'done', s?.kind === 'failed' && 'failed')}
              style={{ paddingLeft: 4 + r.depth * 16 }}
            >
              <span className={cn('noggin-state', state, r.archived && 'is-archived')}>
                {s?.kind === 'closing'
                  ? <Icon name="loading" className="codicon-modifier-spin" title="Closing" />
                  : <StateGlyph state={state} archived={r.archived} />}
              </span>
              {r.isLink && <Icon name="link" className="link-icon" title="Link" />}
              <span className="noggin-close-title">{r.title || '(untitled)'}</span>
              {s?.kind === 'failed' && (
                <span className="noggin-close-failed">
                  <Icon name="error" /> {s.reason}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
