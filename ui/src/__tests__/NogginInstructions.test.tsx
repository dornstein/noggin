// <NogginInstructions>: each layer opens with its saved text, Save
// replaces that layer (saving it empty clears it), and a change made
// elsewhere shows up in the editor.
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, act, waitFor, within } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';

import { NogginInstructions } from '../NogginInstructions';
import { NogginSettingsProvider } from '../settings';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
  } as Storage;
}

function layer(label: string) {
  const section = screen.getByRole('region', { name: label });
  const view = EditorView.findFromDOM(section);
  if (!view) throw new Error(`no editor in ${label}`);
  return {
    text: () => view.state.doc.toString(),
    type: (text: string) => act(() => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    }),
    save: () => fireEvent.click(within(section).getByRole('button', { name: /save/i })),
  };
}

describe('<NogginInstructions>', () => {
  it('opens each layer with its saved text, and Save replaces it', async () => {
    const noggin = await openMemoryNoggin();
    await noggin.setInstructions({ text: 'Keep open questions under 9.' });
    const store = createBrowserSettingsStore({ storage: memoryStorage() });
    await store.set('agent.instructions', 'Be brief.');
    render(
      <NogginSettingsProvider store={store}>
        <NogginInstructions noggin={noggin} />
      </NogginSettingsProvider>,
    );

    const mine = layer('This noggin');
    const all = layer('All my noggins');
    expect(mine.text()).toBe('Keep open questions under 9.');
    expect(all.text()).toBe('Be brief.');

    mine.type('Separate UX items from platform items.');
    mine.save();
    await waitFor(() => expect(noggin.instructions).toBe('Separate UX items from platform items.'));

    all.type('Be very brief.');
    all.save();
    await waitFor(() => expect(store.get('agent.instructions')).toBe('Be very brief.'));
  });

  it('clears a layer saved empty', async () => {
    const noggin = await openMemoryNoggin();
    await noggin.setInstructions({ text: 'Keep open questions under 9.' });
    render(<NogginInstructions noggin={noggin} />);

    const mine = layer('This noggin');
    mine.type('');
    mine.save();
    await waitFor(() => expect(noggin.instructions).toBe(''));
  });

  it('shows a change made elsewhere', async () => {
    const noggin = await openMemoryNoggin();
    render(<NogginInstructions noggin={noggin} />);
    expect(layer('This noggin').text()).toBe('');

    await act(async () => { await noggin.setInstructions({ text: 'From the agent.' }); });
    expect(layer('This noggin').text()).toBe('From the agent.');
  });
});
