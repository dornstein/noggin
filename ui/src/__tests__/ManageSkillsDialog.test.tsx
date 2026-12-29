import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';

import { ManageSkillsDialog } from '../ManageSkillsDialog';
import { NogginSettingsProvider } from '../settings';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
  } as Storage;
}

function typeInBody(container: HTMLElement, text: string) {
  const view = EditorView.findFromDOM(container);
  if (!view) throw new Error('no CodeMirror editor found');
  act(() => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
  });
}

describe('<ManageSkillsDialog>', () => {
  it('creates, edits, warns on built-in collision, and deletes noggin and user skills', async () => {
    const noggin = await openMemoryNoggin();
    const store = createBrowserSettingsStore({ storage: memoryStorage() });

    render(
      <NogginSettingsProvider store={store}>
        <ManageSkillsDialog open noggin={noggin} onClose={() => {}} />
      </NogginSettingsProvider>,
    );

    // Built-in skill opens read-only with no Override buttons.
    expect(screen.getByText(/Read-only/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /override/i })).toBeNull();

    // Create a new skill in This noggin.
    const newButtons = screen.getAllByRole('button', { name: '+ New' });
    fireEvent.click(newButtons[0]);

    const nameInput = screen.getByLabelText(/Name/i);
    const descInput = screen.getByLabelText(/Description/i);
    fireEvent.change(nameInput, { target: { value: 'release-check' } });
    fireEvent.change(descInput, { target: { value: 'Audit release gates' } });
    fireEvent.click(screen.getByRole('button', { name: 'Both' }));
    typeInBody(document.body, 'Run verify-ship.');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(noggin.skills).toEqual([
      { name: 'release-check', description: 'Audit release gates', scope: 'both', body: 'Run verify-ship.' },
    ]));

    // Rename to a built-in skill name shows warning without blocking Save.
    fireEvent.change(nameInput, { target: { value: 'status' } });
    expect(screen.getByRole('alert').textContent).toMatch(/same name as a built-in skill/i);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(noggin.skills.map((s) => s.name)).toEqual(['status']));

    // Delete the noggin skill via confirm flow.
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(noggin.skills).toEqual([]));

    // Create a global skill in All my noggins.
    fireEvent.click(screen.getAllByRole('button', { name: '+ New' })[1]);
    fireEvent.change(screen.getByLabelText(/Name/i), { target: { value: 'weekly-exec' } });
    fireEvent.change(screen.getByLabelText(/Description/i), { target: { value: 'Weekly digest' } });
    typeInBody(document.body, 'Summarize the week.');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(store.get('agent.skills')).toEqual([
      { name: 'weekly-exec', description: 'Weekly digest', scope: 'noggin', body: 'Summarize the week.' },
    ]));

    await noggin.dispose();
  });

  it('shows a failed save on the Save button until the draft changes', async () => {
    const noggin = await openMemoryNoggin();
    await noggin.setSkill({ name: 'ship', description: '', scope: 'item', body: 'Ship.' });
    const setSkill = vi.spyOn(noggin, 'setSkill').mockRejectedValueOnce(new Error('Disk is full'));
    render(<ManageSkillsDialog open noggin={noggin} onClose={() => {}} />);

    fireEvent.change(screen.getByLabelText(/Description/i), { target: { value: 'Ship it' } });
    const save = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(save);
    await waitFor(() => expect(save).toHaveAttribute('title', 'Saving the skill failed'));
    fireEvent.click(save);
    expect(screen.getByText('Disk is full')).toBeInTheDocument();
    expect(setSkill).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText(/Description/i), { target: { value: 'Ship it now' } });
    expect(save).not.toHaveAttribute('title', 'Saving the skill failed');
    fireEvent.click(save);
    await waitFor(() => expect(noggin.skills[0]?.description).toBe('Ship it now'));
    await noggin.dispose();
  });

  it('edits which items a skill applies to, and blocks a rule that can never match', async () => {
    const noggin = await openMemoryNoggin();
    const record = { name: 'ship', description: '', scope: 'item' as const, body: 'Ship.' };
    await noggin.setSkill(record);
    render(<ManageSkillsDialog open noggin={noggin} onClose={() => {}} />);

    const press = (group: string, name: string) => fireEvent.click(
      within(screen.getByRole('group', { name: group })).getByRole('button', { name }),
    );
    const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;

    press('Status', 'Draft');
    press('Status', 'Done');
    press('Waiting', 'No');
    fireEvent.click(save());
    await waitFor(() => expect(noggin.skills).toEqual([
      { ...record, appliesTo: { status: ['pending', 'in_progress'], waiting: false } },
    ]));

    press('Status', 'Done');
    press('Status', 'Not started');
    press('Status', 'In progress');
    press('Waiting', 'Yes');
    expect(screen.getByRole('alert').textContent).toMatch(/never waiting or paused/);
    expect(save().disabled).toBe(true);

    // Whole-noggin skills have no item to match, so the conditions go away.
    press('Skill scope', 'Noggin');
    expect(screen.queryByRole('group', { name: 'Status' })).toBeNull();
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(noggin.skills).toEqual([{ ...record, scope: 'noggin' }]));

    await noggin.dispose();
  });
});
