// Details pane. Shows the selected item's metadata, notes
// (markdown-rendered), and an inline note editor.

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type {
  NogginDetailsItem,
  NogginNode,
  NogginSkillItemTarget,
  NogginSkillOption,
  NogginSkillRunMode,
  TreeContextMenuRenderProps,
  TreeGesture,
} from './types';
import { renderMarkdown } from './markdown';
import { Icon } from './Icon';
import { NogginSection } from './NogginSection';
import { gestureForKey } from './NogginTree';
import { cn } from './cn';
import type { WorkOptions } from './work.js';

import type { NogginActions } from './actions';
import { ItemStateIcon } from './internal/ItemStateIcon';
import { stateLabelOf, underlyingStateOf } from './internal/StateGlyph';
import { ItemCardTools, type ItemCardOptions } from './internal/ItemCard';
import { isActionsReadOnly } from './internal/itemCommands';
import { externalItemDragProps, type RowDragStartHandler } from './internal/itemDrag';
import { useMarkDoneGate } from './internal/CloseItemDialog';
import { useArchiveGate } from './internal/ArchiveItemDialog';
import { RelatedPanel, hasRelated } from './internal/RelatedPanel';
import { AttachmentsPanel } from './internal/AttachmentsPanel';
import { HierarchyPanel, findHierarchySpine } from './internal/HierarchyPanel';
import { StreamsCard } from './internal/StreamsHelp';
import { useStreamAnchorKeys } from './internal/useStreamAnchorKeys';
import { detailsItemAt, findById, projectTree } from './treeOps';
import { collaboratorColor, collaboratorIcon, retainAgentIdentity, type AgentIdentity } from './activity';
import { CollaboratorRail, RailCollaborator, ownedStyle } from './internal/CollaboratorRail';
import { TimelineChangeMark } from './internal/TimelineChangeMark';
import { describeHistoryEntry, resolveHistoryAgent } from './internal/timelineView';
import { useCollaboratorNamer } from './you';
import type { Attachment, Noggin } from '@noggin/engine';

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
   * Optional render override for right-click menus in the Hierarchy and
   * Related lists (mirrors `NogginTree`'s prop of the same name). Lets a host render a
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
  /** Host handler for opening an attachment on click (URL or local file). */
  onOpenAttachment?: (attachment: Attachment, opts: WorkOptions) => Promise<unknown>;
  /** Host helper resolving a dropped File object to an OS path (sync or async). */
  resolveDroppedFile?: (file: File) => string | null | Promise<string | null>;
  /** Host helper normalizing a dropped/typed attachment target before saving. */
  normalizeAttachmentTarget?: (rawTarget: string, opts: WorkOptions) => string | Promise<string>;
  /** Another way to attach a file in this app, for the message about a drop it couldn't resolve: "… paste into + Add, or `hint`." */
  attachmentDropHint?: string;
  /**
   * Optional host hook fired when the user starts dragging an item from the
   * details header (while not renaming), Hierarchy card, Related card, or a
   * layered details dialog (mirrors `NogginTree`'s `onRowDragStart`).
   */
  onRowDragStart?: RowDragStartHandler;
  /** Optional skills available for this noggin (`item` and `both` skills appear on the item card). */
  skills?: readonly NogginSkillOption[];
  /** Optional handler invoked when an item-scoped skill is picked from an item card. */
  onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  /** Optional handler invoked when the user starts a new independent top-level session for this item. Return a promise to show the button as busy until the session is created. */
  onStartNewSession?: (target: NogginSkillItemTarget) => void | Promise<void>;
  /**
   * Internal stacking depth for layered details dialogs (0 for pane or root
   * dialog, incremented by 1 for each nested popup opened from Hierarchy).
   */
  dialogDepth?: number;
}

// Gestures we deliberately do NOT handle when focus is inside the
// details pane. Tab / Shift+Tab move focus among the pane's buttons
// (header buttons, Add note) and stealing them would surprise
// users who are navigating within the pane.
const PANE_SKIP: ReadonlySet<TreeGesture> = new Set(['demote', 'promote']);
const NOTE_COMPOSER_MAX_HEIGHT = 180;
const DESCRIPTION_COMPOSER_MAX_HEIGHT = 320;

interface InlineMarkdownComposerProps {
  value: string;
  onChange: (next: string) => void;
  active: boolean;
  onActivate: () => void;
  onCancel: () => void;
  onSave: () => void;
  placeholder: string;
  ariaLabel: string;
  sectionLabel: string;
  allowEmptySave?: boolean;
  autoFocus?: boolean;
  maxHeight?: number;
  className?: string;
  heading?: string;
  headingId?: string;
}

function InlineMarkdownComposer({
  value,
  onChange,
  active,
  onActivate,
  onCancel,
  onSave,
  placeholder,
  ariaLabel,
  sectionLabel,
  allowEmptySave = false,
  autoFocus = false,
  maxHeight = NOTE_COMPOSER_MAX_HEIGHT,
  className,
  heading,
  headingId,
}: InlineMarkdownComposerProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!autoFocus || !active) return;
    const el = inputRef.current;
    if (el && document.body.contains(el)) {
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    }
  }, [autoFocus, active]);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) {
      const next = Math.min(el.scrollHeight, maxHeight);
      el.style.height = `${next}px`;
      el.style.overflowY = el.scrollHeight > maxHeight ? 'auto' : 'hidden';
    }
  }, [value, active, maxHeight]);

  const canSave = allowEmptySave || value.trim().length > 0;

  return (
    <section
      ref={cardRef}
      className={cn('noggin-inline-composer noggin-details-card', active && 'is-active', className)}
      aria-label={heading ? undefined : sectionLabel}
      aria-labelledby={heading ? headingId : undefined}
      onBlur={(e) => {
        if (!active) return;
        const nextFocus = e.relatedTarget as Node | null;
        if (nextFocus && cardRef.current?.contains(nextFocus)) return;
        if (!value.trim() && !allowEmptySave) {
          onCancel();
        }
      }}
    >
      {heading && (
        <div className="noggin-section-card-header noggin-inline-composer-header">
          <h3 id={headingId} className="noggin-section-card-title">{heading}</h3>
        </div>
      )}
      <textarea
        ref={inputRef}
        rows={1}
        className="noggin-note-composer-input"
        aria-label={ariaLabel}
        placeholder={placeholder}
        value={value}
        onFocus={() => { if (!active) onActivate(); }}
        onChange={(e) => {
          const next = e.target.value;
          if (!active && next.length > 0) onActivate();
          onChange(next);
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            if (canSave) onSave();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
            e.currentTarget.blur();
          }
        }}
      />
      {active && (
        <div className="noggin-inline-composer-footer">
          <span className="noggin-inline-composer-hint">Ctrl+Enter to save</span>
          <div className="noggin-inline-composer-buttons">
            <button
              type="button"
              className="noggin-inline-composer-cancel"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onCancel();
                inputRef.current?.blur();
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="noggin-note-composer-save"
              disabled={!canSave}
              title="Save (Ctrl+Enter)"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (canSave) onSave();
              }}
            >
              Save
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export function NogginDetails({
  item,
  actions: hostActions,
  onCollapse,
  collapseIcon = 'chevron-right',
  collapseLabel = 'Collapse details pane',
  renderContextMenu,
  classNames,
  onSelect,
  onOpenAttachment,
  resolveDroppedFile,
  normalizeAttachmentTarget,
  attachmentDropHint,
  onRowDragStart,
  skills,
  onRunSkill,
  onStartNewSession,
  dialogDepth = 0,
}: NogginDetailsProps) {
  // Marking done an item with open subitems or open prerequisites opens
  // the close dialog; archiving/unarchiving with matching descendants
  // opens the archive subtree dialog.
  const closeGate = useMarkDoneGate(hostActions);
  const { actions, dialog: archiveDialog } = useArchiveGate(closeGate.actions);
  const dialog = (
    <>
      {closeGate.dialog}
      {archiveDialog}
    </>
  );
  const [noteDraft, setNoteDraft] = useState('');
  const [noteActive, setNoteActive] = useState(false);
  const [descDraft, setDescDraft] = useState('');
  const [editingDesc, setEditingDesc] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (!renaming) return;
    const focusTitle = () => {
      const el = titleInputRef.current;
      if (el && document.body.contains(el)) {
        el.focus();
        el.select();
      }
    };
    focusTitle();
    const timer = window.setTimeout(focusTitle, 0);
    return () => window.clearTimeout(timer);
  }, [renaming]);
  const nameOf = useCollaboratorNamer(hostActions.noggin);
  const [newestFirst, setNewestFirst] = useState(true);
  const descriptionLabelId = useId();
  const notesLabelId = useId();
  const [docTick, setDocTick] = useState(0);
  const [popupKey, setPopupKey] = useState<string | null>(null);

  useEffect(() => {
    setNoteDraft('');
    setNoteActive(false);
    setDescDraft(item?.description ?? '');
    setEditingDesc(false);
    setPopupKey(null);
  }, [item?.key]);

  useEffect(() => {
    if (!editingDesc) setDescDraft(item?.description ?? '');
  }, [item?.description, editingDesc]);

  useEffect(() => {
    const sub = hostActions.noggin.onDidChange(() => {
      setDocTick((t) => t + 1);
    });
    return () => sub.dispose();
  }, [hostActions.noggin]);

  const liveNodes = useMemo(
    () => projectTree(hostActions.noggin),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hostActions.noggin, docTick, item?.key, item?.path, item?.title, item?.description, item?.status, item?.paused, item?.archived],
  );
  const streamAnchorKeys = useStreamAnchorKeys(hostActions.noggin.location, liveNodes);

  const popupItem = useMemo(
    () => (popupKey ? detailsItemAt(hostActions.noggin, liveNodes, popupKey) : null),
    [hostActions.noggin, liveNodes, popupKey],
  );

  const currentNode = useMemo<NogginNode | null>(() => {
    if (!item) return null;
    const found = findById(liveNodes, item.key);
    if (found) return found;
    return {
      id: item.key,
      key: item.key,
      path: item.path,
      title: item.title,
      status: item.status,
      ...(item.paused ? { paused: true } : {}),
      ...(item.archived ? { archived: true } : {}),
      ...(item.waiting ? { waiting: true } : {}),
      noteCount: item.history.filter((e) => e.kind === 'note').length,
      children: [],
      ...(item.linkTo ? { linkTo: item.linkTo.key } : {}),
    };
  }, [item, liveNodes]);

  useEffect(() => {
    if (popupKey && !popupItem) setPopupKey(null);
  }, [popupKey, popupItem]);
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

  const displayState = underlyingStateOf(item);
  const isArchived = item.archived === true;
  const stateLabel = stateLabelOf(item);
  const isDone = item.status === 'done';
  const related = hasRelated(item);
  const attachments = item.attachments ?? [];
  const showAttachments = !actions.readOnly || attachments.length > 0;
  const itemKey = item.linkTo?.key ?? item.key;
  const hierarchySpine = findHierarchySpine(liveNodes, itemKey);
  const hasHierarchy = Boolean(
    hierarchySpine && (hierarchySpine.ancestors.length > 0 || hierarchySpine.focusNode.children.length > 0),
  );
  const hasAside = showAttachments || hasHierarchy || related;
  const isReadOnly = isActionsReadOnly(actions);
  const hasComposer = !isReadOnly;
  const itemDescription = (item.description ?? '').trim();
  const hasDescriptionCard = !isReadOnly || itemDescription.length > 0;
  // History is stored oldest first; keep each entry's stored index as its key.
  const shownHistory = item.history.map((entry, index) => ({ entry, index }));
  if (newestFirst) shownHistory.reverse();

  const saveDescription = () => {
    const next = descDraft.trim();
    if (actions.setDescription) {
      void actions.setDescription(item.key, next);
    } else {
      void actions.noggin.edit({ key: item.key, description: next });
    }
    setEditingDesc(false);
    setDescDraft(next);
  };

  const cancelDescription = () => {
    setDescDraft(item.description ?? '');
    setEditingDesc(false);
  };

  const startEditDescription = () => {
    if (isReadOnly) return;
    setDescDraft(item.description ?? '');
    setEditingDesc(true);
  };

  const saveNote = () => {
    const trimmed = noteDraft.trim();
    if (!trimmed) return;
    void actions.appendNote(item.key, trimmed);
    setNoteDraft('');
    setNoteActive(false);
  };

  const cancelNote = () => {
    setNoteDraft('');
    setNoteActive(false);
  };

  const cardOptions: ItemCardOptions = {
    actions,
    key: item.key,
    onRequestRename: () => { setRenaming(true); },
    itemSkills: skills,
    onRunSkill,
    onStartNewSession,
  };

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
      <div
        className={cn('noggin-details-title-row', 'has-card', classNames?.header)}
        {...externalItemDragProps(renaming ? null : currentNode, onRowDragStart)}
      >
        <ItemStateIcon
          item={item}
          state={displayState}
          archived={isArchived}
          size={16}
          className={cn('noggin-details-state-icon', displayState, isArchived && 'is-archived')}
          role="img"
          aria-label={`State: ${stateLabel}`}
          title={stateLabel}
        />

        <div className="noggin-details-title-col">
          <div className={cn('noggin-details-title-line', renaming && 'is-renaming')}>
            <ItemCardTools key={item.key} options={cardOptions} />
            {renaming ? (
              <input
                ref={titleInputRef}
                className="noggin-details-title-edit"
                aria-label="Item title"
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
            ) : (
              <h2
                className={cn('noggin-details-title', !item.title && 'untitled', classNames?.title)}
                onClick={() => setRenaming(true)}
                title="Click to rename"
              >
                {item.title || '(untitled)'}
              </h2>
            )}
          </div>
          <div className="noggin-details-title-meta">
            {streamAnchorKeys.has(itemKey) && (
              <StreamsCard>
                <button type="button" className="noggin-details-stream-badge">
                  <Icon name="stream" />
                  <span>Stream</span>
                </button>
              </StreamsCard>
            )}
            <span className={cn('noggin-details-title-path', classNames?.path)}>{item.path}</span>
            <span className="noggin-details-title-key">{item.key}</span>
            {item.lastChangedBy && (
              <ChangedBy by={item.lastChangedBy} at={item.lastChangedAt} noggin={actions.noggin} />
            )}
          </div>
        </div>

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
      <div
        className={cn(
          'noggin-details-body',
          hasDescriptionCard && 'has-description',
          hasComposer && 'has-composer',
          hasAside && 'has-aside',
          related && 'has-related',
        )}
      >
        {hasDescriptionCard && (
          itemDescription && !editingDesc ? (
            <NogginSection
              title="Description"
              headingId={descriptionLabelId}
              headerDivider
              className="noggin-details-description"
              tools={!isReadOnly ? (
                <button
                  type="button"
                  className="noggin-details-iconbtn"
                  title="Edit description"
                  aria-label="Edit description"
                  onClick={startEditDescription}
                >
                  <Icon name="edit" />
                </button>
              ) : undefined}
            >
              <div
                className={cn('noggin-description-body markdown-body', !isReadOnly && 'is-editable')}
                title={!isReadOnly ? 'Click to edit description' : undefined}
                onClick={(e) => {
                  if (isReadOnly) return;
                  if ((e.target as HTMLElement | null)?.closest('a')) return;
                  const sel = window.getSelection?.();
                  if (sel && sel.toString().length > 0) return;
                  startEditDescription();
                }}
                dangerouslySetInnerHTML={{ __html: renderMarkdown(itemDescription, { breaks: false }) }}
              />
            </NogginSection>
          ) : (
            <InlineMarkdownComposer
              className="noggin-details-description"
              sectionLabel="Description"
              heading={itemDescription ? 'Description' : undefined}
              headingId={descriptionLabelId}
              ariaLabel={itemDescription ? 'Description' : 'Add a description'}
              placeholder="Add a description…"
              value={descDraft}
              onChange={setDescDraft}
              active={editingDesc}
              onActivate={startEditDescription}
              onCancel={cancelDescription}
              onSave={saveDescription}
              allowEmptySave={Boolean(itemDescription)}
              autoFocus={Boolean(itemDescription)}
              maxHeight={DESCRIPTION_COMPOSER_MAX_HEIGHT}
            />
          )
        )}
        {hasComposer && (
          <InlineMarkdownComposer
            className={cn('noggin-note-composer', classNames?.addNote)}
            sectionLabel="Add note"
            ariaLabel="Add a note"
            placeholder="Add a note…"
            value={noteDraft}
            onChange={setNoteDraft}
            active={noteActive}
            onActivate={() => setNoteActive(true)}
            onCancel={cancelNote}
            onSave={saveNote}
            allowEmptySave={false}
          />
        )}
        {hasAside && (
          <div className="noggin-details-aside">
            {showAttachments && (
              <AttachmentsPanel
                itemKey={itemKey}
                attachments={attachments}
                actions={actions}
                onOpenAttachment={onOpenAttachment}
                resolveDroppedFile={resolveDroppedFile}
                normalizeAttachmentTarget={normalizeAttachmentTarget}
                attachmentDropHint={attachmentDropHint}
              />
            )}
            {hasHierarchy && (
              <HierarchyPanel
                noggin={hostActions.noggin}
                actions={actions}
                nodes={liveNodes}
                focusKey={itemKey}
                streamAnchorKeys={streamAnchorKeys}
                onOpenPopup={setPopupKey}
                onRowDragStart={onRowDragStart}
                renderContextMenu={renderContextMenu}
                skills={skills}
                onRunSkill={onRunSkill}
                onStartNewSession={onStartNewSession}
              />
            )}
            {related && (
              <RelatedPanel
                item={item}
                actions={actions}
                nodes={liveNodes}
                onSelect={onSelect}
                onOpenDetails={setPopupKey}
                onRowDragStart={onRowDragStart}
                renderContextMenu={renderContextMenu}
                skills={skills}
                onRunSkill={onRunSkill}
                onStartNewSession={onStartNewSession}
              />
            )}
          </div>
        )}
        <NogginSection
          title="History"
          headingId={notesLabelId}
          headerDivider
          className="noggin-details-main"
          headerClassName="noggin-notes-header"
          contentClassName="noggin-section-card-content--fill"
          tools={item.history.length > 1 ? (
            <button
              type="button"
              className="noggin-details-iconbtn noggin-notes-order-btn"
              onClick={() => setNewestFirst((v) => !v)}
              title={newestFirst ? 'Newest first' : 'Oldest first'}
              aria-label={newestFirst ? 'Newest first' : 'Oldest first'}
            >
              <Icon name={newestFirst ? 'arrow-down' : 'arrow-up'} />
            </button>
          ) : undefined}
        >
          <ul className={cn('noggin-notes-list', classNames?.notes)}>
            {shownHistory.map(({ entry, index: i }) => {
              const actor = resolveHistoryAgent(actions.noggin, entry.by);
              const actorLabel = entry.by ? nameOf(entry.by, actor?.name) : null;
              if (entry.kind === 'note') {
                return (
                  <li key={`${entry.timestamp}-${i}`} className={cn('noggin-history-item noggin-history-item--note', classNames?.noteItem)}>
                    <div className="noggin-history-rail" aria-hidden="true">
                      <span className="noggin-history-node noggin-history-node--note">
                        <TimelineChangeMark kind="note" />
                      </span>
                    </div>
                    <div className="noggin-note noggin-owned" style={ownedStyle(actor?.by, actor?.color ?? null)}>
                      <div className="noggin-owned-body">
                        <div
                          className="noggin-note-body markdown-body"
                          dangerouslySetInnerHTML={{ __html: renderMarkdown(entry.text) }}
                        />
                      </div>
                      <CollaboratorRail
                        who={actor && actorLabel
                          ? <RailCollaborator by={actor.by} name={actorLabel} icon={actor.icon} color={actor.color} title={entry.by} />
                          : <span className="noggin-owner">Note</span>}
                        time={(
                          <time
                            className="noggin-owner-time"
                            dateTime={entry.timestamp}
                            title={new Date(entry.timestamp).toLocaleString()}
                          >
                            {formatTs(entry.timestamp)}
                          </time>
                        )}
                      />
                    </div>
                  </li>
                );
              }
              const summary = describeHistoryEntry(entry, actions.noggin);
              return (
                <li
                  key={`${entry.timestamp}-${i}`}
                  className={cn('noggin-history-item noggin-history-item--audit', classNames?.noteItem)}
                >
                  <div className="noggin-history-rail" aria-hidden="true">
                    <span className="noggin-history-node">
                      <TimelineChangeMark kind={summary.kind} />
                    </span>
                  </div>
                  <div className="noggin-history-audit">
                    <span className="noggin-history-audit-text" title={summary.text}>{summary.text}</span>
                    <span className="noggin-history-audit-meta">
                      {actor && actorLabel && (
                        <span className="noggin-history-author" title={entry.by}>
                          <span
                            className="noggin-history-author-icon"
                            style={{ color: collaboratorColor(actor.by, actor.color) }}
                            aria-hidden="true"
                          >
                            <Icon name={actor.icon} />
                          </span>
                          <span className="noggin-history-author-name">{actorLabel}</span>
                        </span>
                      )}
                      <time
                        className="noggin-note-ts"
                        dateTime={entry.timestamp}
                        title={new Date(entry.timestamp).toLocaleString()}
                      >
                        {formatTs(entry.timestamp)}
                      </time>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </NogginSection>
      </div>
      {dialog}
      <NogginDetailsDialog
        item={popupItem}
        actions={hostActions}
        renderContextMenu={renderContextMenu}
        classNames={classNames}
        onSelect={onSelect}
        onOpenAttachment={onOpenAttachment}
        resolveDroppedFile={resolveDroppedFile}
        normalizeAttachmentTarget={normalizeAttachmentTarget}
        attachmentDropHint={attachmentDropHint}
        onRowDragStart={onRowDragStart}
        skills={skills}
        onRunSkill={onRunSkill}
        onStartNewSession={onStartNewSession}
        dialogDepth={dialogDepth + 1}
        onClose={() => setPopupKey(null)}
      />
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
 * rename or note editor before dismissing the dialog. Supports recursive
 * stacking when child details dialogs are opened from the Hierarchy card.
 */
export function NogginDetailsDialog({ item, onClose, dialogDepth = 0, ...rest }: NogginDetailsDialogProps) {
  const overlayZ = 1100 + dialogDepth * 10;
  const contentZ = 1101 + dialogDepth * 10;
  const cascadePx = Math.min(dialogDepth, 4) * 18;
  return (
    <Dialog.Root open={item !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay
          className={cn('noggin-dialog-overlay', dialogDepth > 0 && 'is-layered')}
          style={{ zIndex: overlayZ }}
        />
        <Dialog.Content
          className={cn('noggin-dialog noggin-details-dialog', dialogDepth > 0 && 'is-layered')}
          data-dialog-depth={dialogDepth}
          style={{
            zIndex: contentZ,
            ...(cascadePx > 0 ? {
              transform: `translate(calc(-50% + ${cascadePx}px), calc(-50% + ${cascadePx}px))`,
            } : {}),
          }}
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // Focus the details pane (which owns the F2/keyboard handler)
            // rather than the first state button, so Space/Enter won't
            // accidentally change state right after open while F2 works
            // immediately.
            e.preventDefault();
            const dialog = e.currentTarget as HTMLElement;
            const pane = dialog.querySelector<HTMLElement>('.noggin-details');
            (pane ?? dialog).focus({ preventScroll: true });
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
                dialogDepth={dialogDepth}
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
 * Who changed the item last: an icon, a short name, and when, in the color
 * the tree's activity indicator gives them. The full `by` value is in the
 * tooltip.
 */
function ChangedBy({ by, at, noggin }: { by: string; at?: string; noggin: Noggin }) {
  const nameOf = useCollaboratorNamer(noggin);
  const [agent, setAgent] = useState<AgentIdentity>();
  useEffect(() => {
    let held = retainAgentIdentity(noggin, by);
    setAgent(held?.identity);
    const sub = noggin.onDidChange((changes) => {
      if (!changes.some((c) => c.kind === 'collaborators')) return;
      held?.dispose();
      held = retainAgentIdentity(noggin, by);
      setAgent(held?.identity);
    });
    return () => {
      sub.dispose();
      held?.dispose();
    };
  }, [noggin, by]);
  const icon = agent?.icon ?? collaboratorIcon(by);
  return (
    <span className="noggin-details-changed" title={by}>
      <span
        className="noggin-details-changed-icon"
        style={agent ? { color: collaboratorColor(by, agent.color) } : undefined}
      >
        <Icon name={icon} />
      </span>
      <span className="noggin-details-changed-name">{nameOf(by, agent?.name || agentHost(by))}</span>
      {at && (
        <time dateTime={at} title={new Date(at).toLocaleString()}>{formatTs(at)}</time>
      )}
    </span>
  );
}

/** The host for `agent:<host>/<session>`. */
function agentHost(by: string): string | undefined {
  return by.startsWith('agent:') ? by.slice('agent:'.length).split('/')[0] || by : undefined;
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
