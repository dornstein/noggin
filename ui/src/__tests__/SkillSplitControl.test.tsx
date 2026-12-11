import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { AboutSkillDialog } from '../AboutSkillDialog';
import { NogginSkillsProvider } from '../NogginSkillsProvider';
import { SkillSplitButton } from '../SkillSplitButton';
import { WorkflowOutputDialog } from '../WorkflowOutputDialog';
import { formatSkillCopyPrompt, resetStoredSkillModes } from '../internal/skillMenu';
import type { NogginSkillOption, NogginWorkflowRun } from '../types';

const SAMPLE_SKILL: NogginSkillOption = {
  name: 'progress-report',
  description: 'Summarize recent progress, active work, and blockers.',
  scope: 'both',
  layer: 'builtin',
  body: '### Steps\n1. Inspect recent notes.\n2. Emit concise Markdown.',
};

beforeEach(() => {
  resetStoredSkillModes();
});

afterEach(() => {
  resetStoredSkillModes();
  vi.restoreAllMocks();
});

describe('SkillSplitButton & AboutSkillDialog', () => {
  it('runs immediately in the remembered mode, switches modes via split chevron, supports Copy prompt as a 3rd mode, and opens read-only AboutSkillDialog', async () => {
    const user = userEvent.setup();
    const onRun = vi.fn();
    const onCopyPrompt = vi.fn();
    const target = { key: 'i-1', path: '33.4', title: 'Workflow execution' };

    render(
      <NogginSkillsProvider canRunWorkflows canRunInChat onCopySkillPrompt={onCopyPrompt}>
        <SkillSplitButton skill={SAMPLE_SKILL} target={target} onRun={onRun} />
      </NogginSkillsProvider>,
    );

    // Default mode is workflow when available -> main button shows `Run as workflow` badge, tooltip description, and runs immediately.
    const mainBtn = screen.getByRole('button', { name: /^progress-report/ });
    expect(mainBtn).toHaveAttribute('title', SAMPLE_SKILL.description);
    expect(within(mainBtn).getByText('Run as workflow')).toBeInTheDocument();
    await user.click(mainBtn);
    expect(onRun).toHaveBeenLastCalledWith(SAMPLE_SKILL, 'workflow', target);

    // Split chevron opens 3 modes + separator + About skill…
    const caret = screen.getByRole('button', { name: 'More options for progress-report' });
    await user.click(caret);
    expect(screen.getByRole('menuitem', { name: /Run as workflow/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Run in chat/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Copy prompt/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /About skill/i })).toBeInTheDocument();

    // Choosing "Run in chat" executes in chat AND updates the badge to `Run in chat`.
    await user.click(screen.getByRole('menuitem', { name: /Run in chat/i }));
    expect(onRun).toHaveBeenLastCalledWith(SAMPLE_SKILL, 'chat', target);
    expect(within(mainBtn).getByText('Run in chat')).toBeInTheDocument();
    await user.click(mainBtn);
    expect(onRun).toHaveBeenLastCalledWith(SAMPLE_SKILL, 'chat', target);

    // Choosing "Copy prompt" executes copy AND updates the badge to `Copy prompt`.
    await user.click(caret);
    await user.click(screen.getByRole('menuitem', { name: /Copy prompt/i }));
    expect(onCopyPrompt).toHaveBeenCalledWith(SAMPLE_SKILL, target);
    expect(onRun).toHaveBeenLastCalledWith(SAMPLE_SKILL, 'copy', target);
    await user.click(mainBtn);
    expect(onCopyPrompt).toHaveBeenCalledTimes(2);
    expect(onRun).toHaveBeenLastCalledWith(SAMPLE_SKILL, 'copy', target);

    // Choosing "About skill…" opens read-only AboutSkillDialog without changing saved mode.
    await user.click(caret);
    await user.click(screen.getByRole('menuitem', { name: /About skill/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('progress-report')).toBeInTheDocument();
    expect(within(dialog).getByText('Built-in')).toBeInTheDocument();
    expect(within(dialog).getByText('Noggin or item')).toBeInTheDocument();
    expect(within(dialog).getByText(/Inspect recent notes/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Run workflow|Run in chat/i })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));

    // Saved mode remained 'copy'.
    await user.click(mainBtn);
    expect(onRun).toHaveBeenLastCalledWith(SAMPLE_SKILL, 'copy', target);
  });

  it('disables Workflow mode and defaults to Chat when workflows are unavailable', async () => {
    const user = userEvent.setup();
    const onRun = vi.fn();

    render(
      <NogginSkillsProvider canRunWorkflows={false} canRunInChat>
        <SkillSplitButton skill={SAMPLE_SKILL} onRun={onRun} />
      </NogginSkillsProvider>,
    );

    await user.click(screen.getByRole('button', { name: /^progress-report/ }));
    expect(onRun).toHaveBeenCalledWith(SAMPLE_SKILL, 'chat', undefined);

    await user.click(screen.getByRole('button', { name: 'More options for progress-report' }));
    expect(screen.getByRole('menuitem', { name: /Run as workflow/i })).toHaveAttribute('aria-disabled', 'true');
  });

  it('supports Run in new session as a 4th mode gated by canRunInNewSession', async () => {
    const user = userEvent.setup();
    const onRun = vi.fn();

    const { rerender } = render(
      <NogginSkillsProvider canRunWorkflows canRunInNewSession={false} canRunInChat>
        <SkillSplitButton skill={SAMPLE_SKILL} onRun={onRun} />
      </NogginSkillsProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'More options for progress-report' }));
    expect(screen.getByRole('menuitem', { name: /Run in new session/i })).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Escape}');

    rerender(
      <NogginSkillsProvider canRunWorkflows canRunInNewSession canRunInChat>
        <SkillSplitButton skill={SAMPLE_SKILL} onRun={onRun} />
      </NogginSkillsProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'More options for progress-report' }));
    const newSessionItem = screen.getByRole('menuitem', { name: /Run in new session/i });
    expect(newSessionItem).not.toHaveAttribute('aria-disabled', 'true');
    await user.click(newSessionItem);
    expect(onRun).toHaveBeenLastCalledWith(SAMPLE_SKILL, 'session', undefined);

    const mainBtn = screen.getByRole('button', { name: /^progress-report/ });
    expect(within(mainBtn).getByText('Run in new session')).toBeInTheDocument();
    await user.click(mainBtn);
    expect(onRun).toHaveBeenLastCalledWith(SAMPLE_SKILL, 'session', undefined);
  });

  it('formats concise editable copy prompts for whole-noggin and item targets', () => {
    expect(formatSkillCopyPrompt({ skill: SAMPLE_SKILL })).toBe('Run noggin skill `progress-report`');
    expect(formatSkillCopyPrompt({
      skill: SAMPLE_SKILL,
      target: { key: 'i-42', path: '33', title: 'Birthday Party' },
    })).toBe('Run noggin skill `progress-report` on 33 Birthday Party [i-42]');
  });

  it('renders AboutSkillDialog standalone cleanly', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<AboutSkillDialog open skill={SAMPLE_SKILL} onClose={onClose} />);
    expect(screen.getByText('progress-report')).toBeInTheDocument();
    expect(screen.getByText(/Emit concise Markdown/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('WorkflowOutputDialog', () => {
  it('renders captured Markdown output and wires Send to chat, Save .md, Re-run, and Archive', async () => {
    const user = userEvent.setup();
    const onSendToChat = vi.fn();
    const onSaveOutput = vi.fn();
    const onRerun = vi.fn();
    const onArchive = vi.fn();
    const onClose = vi.fn();

    const run: NogginWorkflowRun = {
      runId: 'wf-10',
      collaboratorId: 'workflow:copilot/wf-10',
      nogginUri: 'file:///C:/repo/.noggin.yaml',
      skillName: 'progress-report',
      itemKey: 'i-1',
      itemLabel: '33.4 Workflow execution',
      status: 'completed',
      createdAt: '2026-12-10T14:00:00.000Z',
      updatedAt: '2026-12-10T14:00:15.000Z',
      completedAt: '2026-12-10T14:00:15.000Z',
      durationMs: 15_000,
      output: '## Progress\n- Built workflow runner',
    };

    render(
      <WorkflowOutputDialog
        run={run}
        actions={{ onSendToChat, onSaveOutput, onRerun, onArchive }}
        onClose={onClose}
      />,
    );

    expect(screen.getByText('progress-report')).toBeInTheDocument();
    expect(screen.getByText('Completed')).toBeInTheDocument();
    expect(screen.getByText('15s')).toBeInTheDocument();
    expect(screen.getByText('Built workflow runner')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Save \.md/i }));
    expect(onSaveOutput).toHaveBeenCalledWith(run);

    await user.click(screen.getByRole('button', { name: /Send to chat/i }));
    expect(onSendToChat).toHaveBeenCalledWith(run);

    await user.click(screen.getByRole('button', { name: /Archive/i }));
    expect(onArchive).toHaveBeenCalledWith(run);
    expect(onClose).toHaveBeenCalled();
  });
});
