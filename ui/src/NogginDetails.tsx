// Details pane. Shows the selected item's metadata, notes
// (markdown-rendered), and an inline note editor.

import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type {
  NogginDetailsItem,
  TreeContextMenuEntry,
  TreeContextMenuRenderProps,
  TreeGesture,
} from './types';
import { renderMarkdown } from './markdown';
import { NogginNoteEditor } from './NogginNoteEditor';
import { Icon } from './Icon';
import { gestureForKey } from './NogginTree';
import { cn } from './cn';
import { DetailsActionsMenu } from './internal/TreeContextMenuView';
import type { NogginActions } from './actions';
import { buildTreeMenuEntries } from './buildTreeMenuEntries';
import { StateGlyph, STATE_NAME, stateOf } from './internal/StateGlyph';
import { StateButtons } from './internal/StateButtons';
import { useMarkDoneGate } from './internal/CloseItemDialog';
import { RelatedPanel, hasRelated } from './internal/RelatedPanel';
import { collaboratorColor, retainAgentIdentity, type AgentIdentity } from './activity';
import type { Noggin } from '@noggin/engine';

/**
 * @public
 * Optional class-name overrides for {@link NogginDetails}.
 */
export interface NogginDetailsClassNames {
  /** Outer pane wrapper. */
  root?: string;
  /** Row containing the state icon, title, and action buttons. */
  header?: string;
  /** The item title element. */
  title?: string;
  /** The dotted-path caption under the title. */
  path?: string;
  /** The notes list (`<ul>`). */
  notes?: string;
  /** Each individual note item (`<li>`). */
  noteItem?: string;
  /** The "Add note" affordance button (collapsed state). */
  addNote?: string;
}

export interface NogginDetailsHandlers {
  /** Collapse or close the details surface. When omitted, the button is hidden. */
  onCollapse?: () => void;
  /** Codicon name for the collapse/close button — host picks based on
   *  presentation (e.g. 'chevron-right' for a pane, 'close' for a dialog).
   *  Default 'chevron-right'. */
  collapseIcon?: string;
  /** Accessible label and tooltip for the collapse/close button.
   *  Default 'Collapse details pane'. */
  collapseLabel?: string;
}

export interface NogginDetailsProps extends NogginDetailsHandlers {
  /** The selected item; null when nothing's selected. */
  item: NogginDetailsItem | null;
  /**
   * The verb-dispatch surface. Built via
   * {@link import('./actions').createNogginActions} from a `Noggin`,
   * or provided directly by the host. Every action this pane
   * initiates — retitle, toggle-done, note-append,
   * kebab-menu picks, keyboard gestures — goes through it.
   */
  actions: NogginActions;
  /**
   * Optional render override for the actions menu (mirrors
   * `NogginTree`'s prop of the same name). Lets a host render a
   * platform-native popup while keeping the contents canonical.
   */
  renderContextMenu?: (props: TreeContextMenuRenderProps) => ReactNode;
  /** Per-slot class-name overrides. See {@link NogginDetailsClassNames}. */
  classNames?: NogginDetailsClassNames;
  /**
   * Select the tree row with canonical row id `id` (equals `key` for
   * home rows). For a link, clicking the linked item selects that item
   * in its own place. When omitted, related targets show as plain text.
   */
  onSelect?: (id: string) => void;
}

// Gestures we deliberately do NOT handle when focus is inside the
// details pane. Tab / Shift+Tab move focus among the pane's buttons
// (header buttons, Add note) and stealing them would surprise
// users who are navigating within the pane.
const PANE_SKIP: ReadonlySet<TreeGesture> = new Set(['demote', 'promote']);

export function NogginDetails({
  item,
  actions: hostActions,
  onCollapse,
  collapseIcon = 'chevron-right',
  collapseLabel = 'Collapse details pane',
  renderContextMenu,
  classNames,
  onSelect,
}: NogginDetailsProps) {
  // Marking done an item with open subitems or open prerequisites opens
  // the close dialog instead of hitting the engine's refusal.
  const { actions, dialog } = useMarkDoneGate(hostActions);
  const [composing, setComposing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [newestFirst, setNewestFirst] = useState(true);
  const notesLabelId = useId();
  // Briefly confirms a Copy reference click; the copy has no other
  // visible effect.
  const [justCopied, setJustCopied] = useState<string | null>(null);
  useEffect(() => {
    if (!justCopied) return;
    const t = setTimeout(() => setJustCopied(null), 1500);
    return () => clearTimeout(t);
  }, [justCopied]);
  // Imperative menu state is ONLY used when the host provides a
  // renderContextMenu override. The default path uses
  // <DetailsActionsMenu> (Radix DropdownMenu) which owns its open
  // state internally.
  const usingHostMenu = !!renderContextMenu;
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);

  const closeMenu = () => setMenuPos(null);

  /** Build the canonical entries for the current item. Shared by both
   *  paths so labels / disabled state stay identical. */
  const buildEntriesForItem = (onAfterClick: () => void): readonly TreeContextMenuEntry[] => {
    if (!item) return [];
    return buildTreeMenuEntries({
      actions,
      key: item.key,
      onRequestRename: () => { setRenaming(true); },
      onCopyAsLink: actions.copiedReference.set,
      linkSourceKey: actions.copiedReference.get(),
    }).map((entry) => entry.kind === 'item'
      ? { ...entry, onClick: () => { entry.onClick(); onAfterClick(); } }
      : entry);
  };

  const hostMenuEntries = useMemo<readonly TreeContextMenuEntry[] | null>(() => {
    if (!menuPos) return null;
    return buildEntriesForItem(closeMenu);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuPos, item, actions]);

  if (!item) {
    return (
      <div className={cn('noggin-details', classNames?.root)}>
        {dialog}
        <div className="noggin-details-empty">
          Select an item in the tree to see its notes and metadata.
        </div>
      </div>
    );
  }

  const state = stateOf(item);
  const isDone = item.status === 'done';
  const related = hasRelated(item);
  // Notes are stored oldest first; keep each note's stored index as its key.
  const shownNotes = item.notes.map((note, index) => ({ note, index }));
  if (newestFirst) shownNotes.reverse();

  return (
    <div
      className={cn('noggin-details', classNames?.root)}
      tabIndex={-1}
      onKeyDown={(e) => {
        // Defer to interactive descendants. Inputs / textareas handle
        // their own keys (rename input has its own auto-commit logic;
        // the note editor is CodeMirror). Buttons handle Enter/Space
        // as click. We only act on keys that bubbled past all of
        // those.
        const t = e.target as HTMLElement | null;
        if (!t) return;
        if (/^(INPUT|TEXTAREA|BUTTON)$/.test(t.tagName)) return;
        if (t.isContentEditable) return;
        const gesture = gestureForKey(e.nativeEvent);
        if (!gesture || PANE_SKIP.has(gesture)) return;
        // Rename is the keyboard form of "click the title". Route
        // locally instead of asking the host to round-trip.
        if (gesture === 'rename') {
          e.preventDefault();
          e.stopPropagation();
          setRenaming(true);
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (gesture === 'toggleDone') {
          void actions.toggleDone(item.key, isDone);
          return;
        }
        if (gesture === 'delete') {
          void actions.delete(item.key, false);
          return;
        }
        void dispatchPaneGesture(actions, item.key, gesture);
      }}
    >
      <div className={cn('noggin-details-title-row', classNames?.header)}>
        <span
          className={cn('noggin-details-state-icon', state)}
          role="img"
          aria-label={`State: ${STATE_NAME[state]}`}
          title={STATE_NAME[state]}
        >
          <StateGlyph state={state} size={16} />
        </span>

        {renaming ? (
          <div className="noggin-details-title-col">
            <input
              className="noggin-details-title-edit"
              autoFocus
              defaultValue={item.title}
              onBlur={(e) => {
                const v = e.currentTarget.value.trim();
                setRenaming(false);
                if (v && v !== item.title) void actions.rename(item.key, v);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const v = e.currentTarget.value.trim();
                  setRenaming(false);
                  if (v && v !== item.title) void actions.rename(item.key, v);
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setRenaming(false);
                }
              }}
            />
            <span className={cn('noggin-details-title-path', classNames?.path)}>{item.path}</span>
            <span className="noggin-details-title-key">{item.key}</span>
            {item.lastChangedBy && (
              <ChangedBy by={item.lastChangedBy} at={item.lastChangedAt} noggin={actions.noggin} />
            )}
          </div>
        ) : (
          <div className="noggin-details-title-col">
            <h2
              className={cn('noggin-details-title', !item.title && 'untitled', classNames?.title)}
              onClick={() => setRenaming(true)}
              title="Click to rename"
            >
              {item.title || '(untitled)'}
            </h2>
            <span className={cn('noggin-details-title-path', classNames?.path)}>{item.path}</span>
            <span className="noggin-details-title-key">{item.key}</span>
            {item.lastChangedBy && (
              <ChangedBy by={item.lastChangedBy} at={item.lastChangedAt} noggin={actions.noggin} />
            )}
          </div>
        )}

        <div className="noggin-details-row-actions">
          <StateButtons actions={actions} itemKey={item.key} />
          <button
            type="button"
            className={cn('noggin-details-iconbtn noggin-details-action-btn', justCopied === item.key && 'copied')}
            onClick={() => {
              actions.copiedReference.set(item.linkTo?.key ?? item.key);
              setJustCopied(item.key);
            }}
            title={justCopied === item.key ? 'Reference copied' : 'Copy reference'}
            aria-label={justCopied === item.key ? 'Reference copied' : 'Copy reference'}
          >
            <Icon name="copy" />
          </button>
          {item.linkTo && (
            <button
              type="button"
              className="noggin-details-iconbtn noggin-details-action-btn"
              onClick={() => void actions.delete(item.key, false)}
              title="Remove link"
              aria-label="Remove link"
            >
              <Icon name="trash" />
            </button>
          )}
          {usingHostMenu ? (
              <button
                type="button"
                className="noggin-details-iconbtn noggin-details-menu-btn"
                onClick={(e) => {
                  // Anchor the menu at the button's bottom-left corner
                  // so it drops down nicely instead of appearing under
                  // the cursor.
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenuPos({ x: r.left, y: r.bottom + 2 });
                }}
                title="Actions"
                aria-label="Item actions"
                aria-haspopup="menu"
              >
                <Icon name="kebab-vertical" />
              </button>
            ) : (
              <DetailsActionsMenu
                buildEntries={() => buildEntriesForItem(() => { /* Radix dismisses itself */ })}
              />
            )}
          {onCollapse && (
            <button
              type="button"
              className="noggin-details-iconbtn noggin-details-collapse-btn"
              onClick={onCollapse}
              title={collapseLabel}
              aria-label={collapseLabel}
            >
              <Icon name={collapseIcon} />
            </button>
          )}
        </div>
      </div>

      <div className={cn('noggin-details-body', related && 'has-related')}>
        {related && <RelatedPanel item={item} actions={actions} onSelect={onSelect} />}
        <section className="noggin-details-main noggin-details-card" aria-labelledby={notesLabelId}>
          <div className="noggin-notes-header">
            <h3 id={notesLabelId} className="noggin-details-card-label">Notes</h3>
            {item.notes.length > 1 && (
              <button
                type="button"
                className="noggin-details-iconbtn noggin-notes-order-btn"
                onClick={() => setNewestFirst((v) => !v)}
                title={newestFirst ? 'Newest first' : 'Oldest first'}
                aria-label={newestFirst ? 'Newest first' : 'Oldest first'}
              >
                <Icon name={newestFirst ? 'arrow-down' : 'arrow-up'} />
              </button>
            )}
          </div>
          <ul className={cn('noggin-notes-list', classNames?.notes)}>
            {shownNotes.map(({ note: n, index: i }) => (
              <li key={`${n.timestamp}-${i}`} className={cn('noggin-note', classNames?.noteItem)}>
                <div className="noggin-note-ts">{formatTs(n.timestamp)}</div>
                <div
                  className="noggin-note-body markdown-body"
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(n.text) }}
                />
              </li>
            ))}
          </ul>

          {composing ? (
            <NogginNoteEditor
              onSubmit={(text) => {
                void actions.appendNote(item.key, text);
                setComposing(false);
              }}
              onCancel={() => setComposing(false)}
            />
          ) : (
            <button
              type="button"
              className={cn('noggin-add-note-affordance', classNames?.addNote)}
              onClick={() => setComposing(true)}
            >
              <Icon name="add" /> <span>Add note</span>
            </button>
          )}
        </section>
      </div>
      {/* Host-override path only. The Radix DropdownMenu mounts its
          own popup inside <DetailsActionsMenu> above. */}
      {usingHostMenu && hostMenuEntries && menuPos && renderContextMenu?.({
        position: menuPos,
        entries: hostMenuEntries,
        onClose: closeMenu,
      })}
      {dialog}
    </div>
  );
}

/** @public Props for {@link NogginDetailsDialog}. */
export interface NogginDetailsDialogProps extends Omit<NogginDetailsProps, 'onCollapse' | 'collapseIcon' | 'collapseLabel'> {
  /** Called when the dialog is dismissed (close button, backdrop click, or Escape). */
  onClose: () => void;
}

/**
 * @public Centered modal dialog hosting {@link NogginDetails}.
 * Opens whenever `item` is non-null. Escape cancels an active inline
 * rename or note editor before dismissing the dialog.
 */
export function NogginDetailsDialog({ item, onClose, ...rest }: NogginDetailsDialogProps) {
  return (
    <Dialog.Root open={item !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-details-dialog"
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // Focus the dialog itself rather than the first state button,
            // so Space/Enter won't accidentally change state right after open.
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          onKeyDown={(e) => e.stopPropagation()}
          onEscapeKeyDown={(e) => {
            const active = document.activeElement as HTMLElement | null;
            if (active && (
              active.matches('input, textarea')
              || active.isContentEditable
              || active.closest('.cm-editor')
            )) {
              e.preventDefault();
            }
          }}
        >
          {item && (
            <>
              <Dialog.Title asChild>
                <span className="noggin-sr-only">Item details</span>
              </Dialog.Title>
              <NogginDetails
                key={item.key}
                item={item}
                onCollapse={onClose}
                collapseIcon="close"
                collapseLabel="Close details"
                {...rest}
              />
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Route a TreeGesture from the details pane to the corresponding
 * named action method. Mirror of NogginTree's keyboard dispatcher
 * for the actions surface (the details pane never wants the
 * tree's rename / focus-restoration UI moves \u2014 it just fires
 * the verb and lets the host's selection effect react).
 */
async function dispatchPaneGesture(
  actions: NogginActions,
  key: string,
  gesture: TreeGesture,
): Promise<void> {
  switch (gesture) {
    case 'addSiblingAfter':  await actions.addSiblingAfter(key); return;
    case 'addSiblingBefore': await actions.addSiblingBefore(key); return;
    case 'addChild':         await actions.addChild(key); return;
    case 'addFirstSibling':  await actions.addFirstSibling(key); return;
    case 'addLastSibling':   await actions.addLastSibling(key); return;
    case 'moveUp':           await actions.moveUp(key); return;
    case 'moveDown':         await actions.moveDown(key); return;
    case 'moveToFirst':      await actions.moveToFirst(key); return;
    case 'moveToLast':       await actions.moveToLast(key); return;
    case 'demote':           await actions.demote(key); return;
    case 'promote':          await actions.promote(key); return;
    case 'toggleDone':       // handled inline by caller
    case 'delete':           // handled inline by caller
    case 'rename':           // handled inline by caller
      return;
  }
}

/**
 * Who changed the item last: an icon, a short name, and when. An agent
 * shows the Copilot icon in the color the tree's activity indicator
 * gives it; the full `by` value is in the tooltip.
 */
function ChangedBy({ by, at, noggin }: { by: string; at?: string; noggin: Noggin }) {
  const [agent, setAgent] = useState<AgentIdentity>();
  useEffect(() => {
    const held = retainAgentIdentity(noggin, by);
    setAgent(held?.identity);
    return () => held?.dispose();
  }, [noggin, by]);
  const icon = agent?.icon ?? (by === 'user' ? 'account' : 'gear');
  return (
    <span className="noggin-details-changed" title={by}>
      <span
        className="noggin-details-changed-icon"
        style={agent ? { color: collaboratorColor(by, agent.color) } : undefined}
      >
        <Icon name={icon} />
      </span>
      <span className="noggin-details-changed-name">{agent?.name || changerName(by)}</span>
      {at && (
        <time dateTime={at} title={new Date(at).toLocaleString()}>{formatTs(at)}</time>
      )}
    </span>
  );
}

/** `you` for `user`, the host for `agent:<host>/<session>`, else `by` as is. */
function changerName(by: string): string {
  if (by === 'user') return 'you';
  if (by.startsWith('agent:')) return by.slice('agent:'.length).split('/')[0] || by;
  return by;
}

function formatTs(ts: string): string {
  try {
    const d = new Date(ts);
    const diff = Date.now() - d.getTime();
    const m = Math.floor(diff / 60_000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`;
    const days = Math.floor(h / 24);
    if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
    return d.toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return ts;
  }
}
