// The details pane's Attachments card: zero or more files/URLs attached to an
// item, with inline add form, hover-reveal remove, click-to-open, and external
// drag-and-drop support.

import { useEffect, useId, useRef, useState } from 'react';
import type { DragEvent, FormEvent } from 'react';
import type { Attachment } from '@noggin/engine';
import type { NogginActions } from '../actions';
import { Icon } from '../Icon';
import { NogginBanner } from '../NogginBanner';
import { NogginSection } from '../NogginSection';
import { cn } from '../cn';
import {
  attachmentIconName,
  formatAttachmentDisplay,
  formatUnresolvedDropMessage,
  isExternalAttachmentDrag,
  isHttpUrl,
  resolveAndNormalizeDrop,
  stripSurroundingQuotes,
} from './attachments';

export interface AttachmentsPanelProps {
  /** Target item key (already resolved past transclusion links). */
  itemKey: string;
  attachments: readonly Attachment[];
  actions: NogginActions;
  /** Host handler for opening an attachment on click. */
  onOpenAttachment?: (attachment: Attachment) => void;
  /** Host helper resolving a dropped File object to an OS path (sync or async). */
  resolveDroppedFile?: (file: File) => string | null | Promise<string | null>;
  /** Host helper normalizing a dropped/typed target to git-root relative, `~/`, `file://`, or URL. */
  normalizeAttachmentTarget?: (rawTarget: string) => string | Promise<string>;
  /** Optional host callback when a dropped file's path could not be resolved. */
  onAttachmentDropError?: (message: string) => void;
  /** Another way to attach a file in this app, for the message about a drop it couldn't resolve: "… paste into + Add, or `hint`." */
  attachmentDropHint?: string;
}

export function AttachmentsPanel({
  itemKey,
  attachments,
  actions,
  onOpenAttachment,
  resolveDroppedFile,
  normalizeAttachmentTarget,
  onAttachmentDropError,
  attachmentDropHint,
}: AttachmentsPanelProps) {
  const readOnly = actions.readOnly === true;
  const headingId = useId();
  const [adding, setAdding] = useState(false);
  const [targetDraft, setTargetDraft] = useState('');
  const [labelDraft, setLabelDraft] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const [dragCount, setDragCount] = useState(0);
  const [dropWarning, setDropWarning] = useState<string | null>(null);
  const dragDepthRef = useRef(0);
  const targetInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setAdding(false);
    setTargetDraft('');
    setLabelDraft('');
    setDragOver(false);
    setDragCount(0);
    setDropWarning(null);
    dragDepthRef.current = 0;
  }, [itemKey]);

  useEffect(() => {
    if (adding) targetInputRef.current?.focus();
  }, [adding]);

  if (readOnly && attachments.length === 0) return null;

  const openAttachment = (att: Attachment) => {
    if (onOpenAttachment) {
      onOpenAttachment(att);
      return;
    }
    if (isHttpUrl(att.target) && typeof window !== 'undefined') {
      window.open(att.target, '_blank', 'noopener,noreferrer');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const rawTarget = stripSurroundingQuotes(targetDraft);
    if (!rawTarget) return;
    setDropWarning(null);
    const normalized = normalizeAttachmentTarget
      ? stripSurroundingQuotes(await normalizeAttachmentTarget(rawTarget))
      : rawTarget;
    if (!normalized) return;
    const trimmedLabel = labelDraft.trim();
    const attachment: Attachment = trimmedLabel
      ? { target: normalized, label: trimmedLabel }
      : { target: normalized };
    await actions.addAttachment(itemKey, attachment);
    setTargetDraft('');
    setLabelDraft('');
    setAdding(false);
  };

  const handleDragEnter = (e: DragEvent<HTMLElement>) => {
    if (readOnly || !isExternalAttachmentDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setDragOver(true);
    const itemsCount = e.dataTransfer?.items?.length || e.dataTransfer?.files?.length || 0;
    setDragCount(itemsCount);
  };

  const handleDragOver = (e: DragEvent<HTMLElement>) => {
    if (readOnly || !isExternalAttachmentDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (!dragOver) setDragOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLElement>) => {
    if (!dragOver) return;
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setDragOver(false);
      setDragCount(0);
    }
  };

  const handleDrop = async (e: DragEvent<HTMLElement>) => {
    if (readOnly || !isExternalAttachmentDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setDragOver(false);
    setDragCount(0);
    setDropWarning(null);
    const { targets, unresolvedFiles } = await resolveAndNormalizeDrop(e.dataTransfer, {
      resolveDroppedFile,
      normalizeAttachmentTarget,
    });
    if (targets.length > 0) await actions.addAttachments(itemKey, targets);
    if (unresolvedFiles.length > 0) {
      const msg = formatUnresolvedDropMessage(unresolvedFiles, attachmentDropHint);
      setDropWarning(msg);
      onAttachmentDropError?.(msg);
    }
  };

  const empty = attachments.length === 0;
  const dropPrompt = dragOver
    ? (dragCount > 1 ? `Drop to attach (${dragCount} items)` : 'Drop to attach')
    : 'Drop file or URL';

  return (
    <NogginSection
      as="section"
      title={adding && empty ? 'Add attachment' : 'Attachments'}
      headingId={headingId}
      hideHeader={empty && !adding}
      headerClassName="noggin-attachments-header"
      badge={!empty ? (
        <span className="noggin-attachments-count" aria-label={`${attachments.length} attachment${attachments.length === 1 ? '' : 's'}`}>
          {attachments.length}
        </span>
      ) : undefined}
      tools={!readOnly && !adding ? (
        <button
          type="button"
          className="noggin-attachments-add-btn"
          onClick={() => setAdding(true)}
          aria-label="Add attachment"
        >
          <Icon name="add" />
          <span>Add</span>
        </button>
      ) : undefined}
      className={cn(
        'noggin-attachments',
        empty && !adding && 'is-empty',
        dragOver && 'is-drag-over',
      )}
      aria-label={empty && !adding ? 'Attachments' : undefined}
      data-attachment-drop-zone="true"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => { void handleDrop(e); }}
    >

      {!empty && (
        <ul className="noggin-attachments-list">
          {attachments.map((att) => {
            const display = formatAttachmentDisplay(att);
            const iconName = attachmentIconName(att.target);
            const canClick = Boolean(onOpenAttachment) || isHttpUrl(att.target);
            return (
              <li key={att.target} className="noggin-attachment-entry">
                {canClick ? (
                  <button
                    type="button"
                    className="noggin-attachment-target"
                    title={display.tooltip}
                    onClick={() => openAttachment(att)}
                  >
                    <Icon name={iconName} className={cn('noggin-attachment-icon', `is-${display.kind}`)} />
                    <span className="noggin-attachment-text">
                      <span className="noggin-attachment-primary">{display.primary}</span>
                      {display.secondary && (
                        <span className={cn('noggin-attachment-secondary', display.kind === 'file' && 'is-path')}>
                          {display.secondary}
                        </span>
                      )}
                    </span>
                  </button>
                ) : (
                  <span className="noggin-attachment-target" title={display.tooltip}>
                    <Icon name={iconName} className={cn('noggin-attachment-icon', `is-${display.kind}`)} />
                    <span className="noggin-attachment-text">
                      <span className="noggin-attachment-primary">{display.primary}</span>
                      {display.secondary && (
                        <span className={cn('noggin-attachment-secondary', display.kind === 'file' && 'is-path')}>
                          {display.secondary}
                        </span>
                      )}
                    </span>
                  </span>
                )}
                {!readOnly && (
                  <button
                    type="button"
                    className="noggin-details-iconbtn noggin-attachment-remove"
                    onClick={() => void actions.removeAttachment(itemKey, att.target)}
                    title={`Remove attachment "${display.primary}"`}
                    aria-label={`Remove attachment "${display.primary}"`}
                  >
                    <Icon name="close" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {adding && !readOnly && (
        <form
          className="noggin-attachments-form"
          onSubmit={(e) => { void handleSubmit(e); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setAdding(false);
              setTargetDraft('');
              setLabelDraft('');
            }
          }}
        >
          <input
            ref={targetInputRef}
            type="text"
            className="noggin-attachments-input is-target"
            aria-label="Attachment URL or file path"
            placeholder="URL or file path…"
            value={targetDraft}
            onChange={(e) => setTargetDraft(e.currentTarget.value)}
          />
          <input
            type="text"
            className="noggin-attachments-input"
            aria-label="Attachment label (optional)"
            placeholder="Label (optional)"
            value={labelDraft}
            onChange={(e) => setLabelDraft(e.currentTarget.value)}
          />
          <div className="noggin-attachments-form-actions">
            <button
              type="button"
              className="noggin-attachments-cancel"
              onClick={() => {
                setAdding(false);
                setTargetDraft('');
                setLabelDraft('');
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="noggin-attachments-submit"
              disabled={!targetDraft.trim()}
            >
              Add
            </button>
          </div>
        </form>
      )}

      {!readOnly && !adding && (
        <div className={cn('noggin-attachments-drop-strip', dragOver && 'is-active')}>
          <span className="noggin-attachments-drop-label">{dropPrompt}</span>
          {empty && (
            <button
              type="button"
              className="noggin-attachments-add-btn"
              onClick={() => setAdding(true)}
              aria-label="Add attachment"
            >
              <Icon name="add" />
              <span>Add</span>
            </button>
          )}
        </div>
      )}
      {dropWarning && (
        <NogginBanner
          tone="warning"
          compact
          className="noggin-attachments-warning"
          onDismiss={() => setDropWarning(null)}
        >
          {dropWarning}
        </NogginBanner>
      )}
    </NogginSection>
  );
}
