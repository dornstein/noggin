import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createBrowserSettingsStore } from '@noggin/settings/browser';

import { AboutSkillDialog } from '../AboutSkillDialog';
import { NogginSkillsProvider } from '../NogginSkillsProvider';
import { SkillSplitButton } from '../SkillSplitButton';
import { NogginSettingsProvider } from '../settings';
import type { NogginSkillOption } from '../types';

const SAMPLE_SKILL: NogginSkillOption = {
  name: 'status',
  description: 'Summarize recent progress, active work, and blockers.',
  scope: 'both',
  layer: 'builtin',
  body: '### Steps\n1. Inspect recent notes.\n2. Emit concise Markdown.',
};

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
  } as Storage;
}

describe('SkillSplitButton & AboutSkillDialog', () => {
  it('runs in the "Run skills in" mode, runs once in the other mode without changing it, and opens read-only AboutSkillDialog', async () => {
    const user = userEvent.setup();
    const onRun = vi.fn();
    const target = { key: 'i-1', path: '33.11', title: 'Session execution' };
    const store = createBrowserSettingsStore({ storage: memoryStorage() });

    render(
      <NogginSettingsProvider store={store}>
        <NogginSkillsProvider
          canRunInNestedSession
          canRunInCurrentSession
        >
          <SkillSplitButton skill={SAMPLE_SKILL} target={target} onRun={onRun} />
        </NogginSkillsProvider>
      </NogginSettingsProvider>,
    );

    // Default mode is nested session when available -> main button shows `Nested` badge, tooltip description, and runs immediately.
    const mainBtn = screen.getByRole('button', { name: /^status/ });
    expect(mainBtn).toHaveAttribute('title', SAMPLE_SKILL.description);
    expect(within(mainBtn).getByText('Nested')).toBeInTheDocument();
    await user.click(mainBtn);
    expect(onRun).toHaveBeenLastCalledWith(SAMPLE_SKILL, 'nested', target);

    // Split chevron opens only the 2 supported modes + separator + About skill…
    const caret = screen.getByRole('button', { name: 'More options for status' });
    await user.click(caret);
    expect(screen.getByRole('menuitem', { name: /Run in nested session/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Run in current session/i })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Run in new top-level session/i })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Copy prompt/i })).toBeNull();
    expect(screen.getByRole('menuitem', { name: /About skill/i })).toBeInTheDocument();

    // Choosing "Run in current session" runs it there once; the default stays Nested.
    await user.click(screen.getByRole('menuitem', { name: /Run in current session/i }));
    expect(onRun).toHaveBeenLastCalledWith(SAMPLE_SKILL, 'chat', target);
    expect(within(mainBtn).getByText('Nested')).toBeInTheDocument();
    await user.click(mainBtn);
    expect(onRun).toHaveBeenLastCalledWith(SAMPLE_SKILL, 'nested', target);

    // The setting changes the default for every skill.
    await act(async () => { await store.set('skills.runIn', 'chat'); });
    expect(within(mainBtn).getByText('Current')).toBeInTheDocument();

    // Choosing "About skill…" opens read-only AboutSkillDialog.
    await user.click(caret);
    await user.click(screen.getByRole('menuitem', { name: /About skill/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('status')).toBeInTheDocument();
    expect(within(dialog).getByText('Built-in')).toBeInTheDocument();
    expect(within(dialog).getByText('Noggin or item')).toBeInTheDocument();
    expect(within(dialog).getByText(/Inspect recent notes/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Run in/i })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));

    // The setting still decides where it runs.
    await user.click(mainBtn);
    expect(onRun).toHaveBeenLastCalledWith(SAMPLE_SKILL, 'chat', target);
  }, 15_000);

  it('falls back to the current session when nested sessions are unavailable', async () => {
    const user = userEvent.setup();
    const onRun = vi.fn();
    render(
      <NogginSkillsProvider canRunInNestedSession={false} canRunInCurrentSession>
        <SkillSplitButton skill={SAMPLE_SKILL} onRun={onRun} />
      </NogginSkillsProvider>,
    );

    await user.click(screen.getByRole('button', { name: /^status/ }));
    expect(onRun).toHaveBeenCalledWith(SAMPLE_SKILL, 'chat', undefined);

    await user.click(screen.getByRole('button', { name: 'More options for status' }));
    expect(screen.getByRole('menuitem', { name: /Run in nested session/i })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: /Run in current session/i })).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('renders AboutSkillDialog standalone cleanly', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<AboutSkillDialog open skill={SAMPLE_SKILL} onClose={onClose} />);
    expect(screen.getByText('status')).toBeInTheDocument();
    expect(screen.getByText(/Emit concise Markdown/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });
});
