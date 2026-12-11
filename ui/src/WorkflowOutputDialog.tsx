// Modal viewer for Markdown output (or error details) captured from a
// workflow-executed noggin skill run.

import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';

import { cn } from './cn';
import { Icon } from './Icon';
import { renderMarkdown } from './markdown';
import type { NogginWorkflowActions, NogginWorkflowRun, NogginWorkflowStatus } from './types';

export interface WorkflowOutputDialogProps {
  run: NogginWorkflowRun | null;
  actions?: NogginWorkflowActions;
  onClose: () => void;
}

export const WORKFLOW_STATUS_LABEL: Record<NogginWorkflowStatus, string> = {
  pending: 'Starting',
  running: 'Running',
  completed: 'Completed',
  paused: 'Paused',
  halted: 'Halted',
  cancelled: 'Cancelled',
  error: 'Failed',
};

export function formatWorkflowDuration(durationMs?: number): string | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) return null;
  const totalSec = Math.round(durationMs / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return sec > 0 ? `${min}m ${sec}s` : `${min}m`;
}

export function WorkflowOutputDialog({ run, actions, onClose }: WorkflowOutputDialogProps) {
  const [copied, setCopied] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  useEffect(() => {
    setCopied(false);
    setBusyAction(null);
  }, [run?.runId]);

  if (!run) return null;

  const duration = formatWorkflowDuration(run.durationMs);
  const hasOutput = Boolean(run.output && run.output.trim());
  const statusClass = run.status === 'completed'
    ? 'is-done'
    : run.status === 'error' || run.status === 'halted'
      ? 'is-error'
      : run.status === 'paused'
        ? 'is-paused'
        : run.status === 'running' || run.status === 'pending'
          ? 'is-running'
          : 'is-muted';

  const handleCopy = async () => {
    if (!hasOutput || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(run.output!);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard denied */ }
  };

  const runAction = async (name: string, fn: (() => void | Promise<void>) | undefined, closeAfter = false) => {
    if (!fn || busyAction) return;
    setBusyAction(name);
    try {
      await fn();
      if (closeAfter) onClose();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-workflow-output-dialog"
          aria-describedby={undefined}
          onKeyDown={(e) => { e.stopPropagation(); }}
        >
          <Dialog.Title className="noggin-dialog-title noggin-workflow-output-title">
            <Icon name="zap" className="noggin-run-skill-title-icon" />
            <span className="noggin-workflow-output-name">{run.displayName || run.skillName}</span>
            <span className={cn('noggin-workflow-status-pill', statusClass)}>
              {(run.status === 'running' || run.status === 'pending') && (
                <Icon name="loading" className="codicon-modifier-spin" />
              )}
              <span>{WORKFLOW_STATUS_LABEL[run.status]}</span>
            </span>
          </Dialog.Title>

          <div className="noggin-workflow-output-meta">
            {run.itemLabel && (
              <span className="noggin-workflow-output-meta-item">
                <Icon name="list-tree" /> {run.itemLabel}
              </span>
            )}
            {duration && (
              <span className="noggin-workflow-output-meta-item">
                <Icon name="clock" /> {duration}
              </span>
            )}
            {run.completedAt && (
              <span className="noggin-workflow-output-meta-item" title={new Date(run.completedAt).toLocaleString()}>
                {new Date(run.completedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
              </span>
            )}
          </div>

          {run.error && (
            <div className="noggin-run-skill-error" role="alert">
              <Icon name="error" />
              <span>{run.error}</span>
            </div>
          )}

          <div className="noggin-workflow-output-scroll">
            {hasOutput ? (
              <div
                className="noggin-workflow-output-body noggin-md"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(run.output!) }}
              />
            ) : (
              <div className="noggin-workflow-output-empty">
                {run.status === 'running' || run.status === 'pending'
                  ? 'Workflow is still running…'
                  : 'No output was captured for this run.'}
              </div>
            )}
          </div>

          <div className="noggin-workflow-output-footer">
            <div className="noggin-workflow-output-actions">
              {hasOutput && (
                <button
                  type="button"
                  className="noggin-dialog-btn small"
                  onClick={() => void handleCopy()}
                >
                  <Icon name={copied ? 'check' : 'copy'} /> {copied ? 'Copied' : 'Copy'}
                </button>
              )}
              {hasOutput && actions?.onSaveOutput && (
                <button
                  type="button"
                  className="noggin-dialog-btn small"
                  disabled={busyAction !== null}
                  onClick={() => void runAction('save', () => actions.onSaveOutput?.(run))}
                >
                  <Icon name="save" /> Save .md…
                </button>
              )}
              {hasOutput && actions?.onSendToChat && (
                <button
                  type="button"
                  className="noggin-dialog-btn small"
                  disabled={busyAction !== null}
                  onClick={() => void runAction('send', () => actions.onSendToChat?.(run))}
                >
                  <Icon name="comment-discussion" /> Send to chat
                </button>
              )}
              {actions?.onRerun && (
                <button
                  type="button"
                  className="noggin-dialog-btn small"
                  disabled={busyAction !== null}
                  onClick={() => void runAction('rerun', () => actions.onRerun?.(run), true)}
                >
                  <Icon name="refresh" /> Re-run
                </button>
              )}
              {actions?.onArchive && (
                <button
                  type="button"
                  className="noggin-dialog-btn small"
                  disabled={busyAction !== null}
                  onClick={() => void runAction('archive', () => actions.onArchive?.(run), true)}
                >
                  <Icon name="archive" /> Archive
                </button>
              )}
            </div>
            <Dialog.Close asChild>
              <button type="button" className="noggin-dialog-btn">Close</button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
