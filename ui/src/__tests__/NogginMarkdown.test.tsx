import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import type { Noggin } from '@noggin/engine';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { NogginTree } from '../NogginTree';
import { NogginSettingsProvider } from '../settings';
import { projectTree } from '../treeOps';
import { mockActions } from './helpers/mockActions';

const location = 'memory://markdown-view';
const opened: Noggin[] = [];

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});
afterEach(async () => {
  for (const noggin of opened.splice(0)) await noggin.dispose();
  vi.unstubAllGlobals();
});

function settingsStore() {
  const values = new Map<string, string>();
  const storage: Storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
    clear: () => values.clear(),
    key: (index) => Array.from(values.keys())[index] ?? null,
    get length() { return values.size; },
  };
  return createBrowserSettingsStore({ storage });
}

async function fixture(view = 'markdown') {
  const noggin = await openMemoryNoggin();
  opened.push(noggin);
  const store = settingsStore();
  await store.set('tree.view', view, location);
  const root = (await noggin.add({ by: 'user', title: 'Ship the reader' })).targetKey!;
  const child = (await noggin.add({ by: 'user', title: 'Completed child', placement: { kind: 'into', anchor: root } })).targetKey!;
  await noggin.note({ by: 'user', key: root, text: 'First **rich** note\n\n> A quotation\n\n- A list item\n\n```js\nconst answer = 42;\n```\n\n| State | Meaning |\n| --- | --- |\n| Ready | Can begin |' });
  await noggin.note({ by: 'user', key: root, text: 'Second note' });
  await noggin.note({ by: 'user', key: child, text: 'Completed notes stay readable' });
  await noggin.done({ by: 'user', key: child });
  const paused = (await noggin.add({ by: 'user', title: 'Paused work' })).targetKey!;
  await noggin.edit({ by: 'user', key: paused, paused: true });
  const waiting = (await noggin.add({ by: 'user', title: 'Waiting work' })).targetKey!;
  await noggin.edit({ by: 'user', key: waiting, addPrerequisites: [paused] });
  await noggin.link({ by: 'user', key: root });
  await noggin.setTitle({ title: 'Reading room' });
  await noggin.setInstructions({ text: 'Local **instructions**' });
  const actions = mockActions({ noggin });
  const onSelect = vi.fn();
  const onOpenDetails = vi.fn();
  const onRequestRename = vi.fn();
  const result = render(
    <NogginSettingsProvider store={store}>
      <NogginTree
        fileId={location}
        nodes={projectTree(noggin)}
        actions={actions}
        onSelect={onSelect}
        onOpenDetails={onOpenDetails}
        onRequestRename={onRequestRename}
        listWidth={800}
        listHeight={600}
      />
    </NogginSettingsProvider>,
  );
  return { noggin, store, root, child, paused, waiting, actions, onSelect, onOpenDetails, onRequestRename, ...result };
}

describe('Markdown view', () => {
  it('renders the complete tree and rich chronological notes, without duplicating linked subtrees', async () => {
    const { store, container } = await fixture();
    await act(async () => {
      await store.set('agent.instructions', 'Global instructions are not document content');
    });
    const document = screen.getByRole('article', { name: 'Noggin document' });
    expect(within(document).getByRole('heading', { level: 1 })).toHaveTextContent('Reading room');
    expect(within(document).getByRole('heading', { name: /Completed child/ })).toBeInTheDocument();
    expect(within(document).getByRole('heading', { name: /Paused work/ })).toBeInTheDocument();
    expect(within(document).getByRole('heading', { name: /Waiting work/ })).toBeInTheDocument();
    expect(within(document).getByText('Completed notes stay readable')).toBeInTheDocument();
    expect(within(document).getAllByText('Completed notes stay readable')).toHaveLength(1);
    expect(within(document).getAllByText('rich')).toHaveLength(1);
    expect(document.querySelector('strong')).toHaveTextContent('rich');
    expect(document.querySelector('blockquote')).toHaveTextContent('A quotation');
    expect(document.querySelector('pre code')).toHaveTextContent('const answer = 42;');
    expect(within(document).getByRole('table')).toHaveTextContent('Ready');
    const notes = Array.from(container.querySelectorAll('.noggin-markdown-note .markdown-body')).map((element) => element.textContent);
    expect(notes[0]).toContain('First rich note');
    expect(notes[1]).toBe('Second note\n');
    expect(within(document).getByRole('heading', { name: 'Instructions' })).toBeInTheDocument();
    expect(within(document).getByText('instructions')).toBeInTheDocument();
    expect(screen.queryByText('Global instructions are not document content')).not.toBeInTheDocument();
    expect(screen.queryByRole('tree')).not.toBeInTheDocument();
    // Shared toolbar filters stay available in Markdown view.
    expect(screen.getByRole('searchbox', { name: 'Search items' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'State visibility' })).toBeInTheDocument();
  });

  it('applies state and search filters across Preview, Source, and Copy Markdown with heading-only context ancestors', async () => {
    const { store } = await fixture();
    const user = userEvent.setup();

    // Hide ready items: "Ship the reader" (ready) stays only as a heading-only context ancestor
    // for its matching child "Completed child" (done).
    await act(async () => {
      await store.set('tree.hiddenStates', ['ready', 'paused', 'waiting'], location);
    });
    const doc = screen.getByRole('article', { name: 'Noggin document' });
    expect(within(doc).getByRole('heading', { name: /Ship the reader/ })).toBeInTheDocument();
    expect(within(doc).queryByText('Second note')).not.toBeInTheDocument();
    expect(within(doc).getByRole('heading', { name: /Completed child/ })).toBeInTheDocument();
    expect(within(doc).getByText('Completed notes stay readable')).toBeInTheDocument();
    expect(within(doc).queryByRole('heading', { name: /Paused work/ })).not.toBeInTheDocument();

    // Source and Copy Markdown match the filtered view.
    await user.click(screen.getByRole('radio', { name: 'Source' }));
    const src = screen.getByLabelText('Markdown source').textContent ?? '';
    expect(src).toContain('## 1 ○ Ship the reader');
    expect(src).not.toContain('Second note');
    expect(src).toContain('### 1.1 ✓ Completed child');
    expect(src).toContain('Completed notes stay readable');
    expect(src).not.toContain('Paused work');

    await user.click(screen.getByRole('button', { name: 'Copy markdown' }));
    expect(await navigator.clipboard.readText()).toBe(src);

    // Search that matches nothing shows the filtered empty message.
    await user.click(screen.getByRole('radio', { name: 'Preview' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search items' }), 'no such title');
    expect(screen.getByText('No items match the current filters.')).toBeInTheDocument();
  });

  it('hides paused branches as a whole in Markdown when paused is hidden', async () => {
    const { noggin, store, paused, rerender, actions, onSelect, onOpenDetails, onRequestRename } = await fixture();
    await act(async () => {
      await noggin.add({ by: 'user', title: 'Paused tranche open child', placement: { kind: 'into', anchor: paused } });
      const doneUnderPaused = (await noggin.add({ by: 'user', title: 'Paused tranche done child', placement: { kind: 'into', anchor: paused } })).targetKey!;
      await noggin.done({ by: 'user', key: doneUnderPaused });
      await store.set('tree.hiddenStates', ['paused'], location);
    });
    rerender(
      <NogginSettingsProvider store={store}>
        <NogginTree
          fileId={location}
          nodes={projectTree(noggin)}
          actions={actions}
          onSelect={onSelect}
          onOpenDetails={onOpenDetails}
          onRequestRename={onRequestRename}
          listWidth={800}
          listHeight={600}
        />
      </NogginSettingsProvider>,
    );
    const doc = screen.getByRole('article', { name: 'Noggin document' });
    // Hiding paused automatically prunes the paused parent and its entire subtree.
    expect(within(doc).queryByRole('heading', { name: /Paused work/ })).not.toBeInTheDocument();
    expect(within(doc).queryByRole('heading', { name: /Paused tranche open child/ })).not.toBeInTheDocument();
    expect(within(doc).queryByRole('heading', { name: /Paused tranche done child/ })).not.toBeInTheDocument();
  });

  it('renders item descriptions with breaks: false in Preview and Source even when Notes are toggled off', async () => {
    const { noggin, root, store, rerender, actions, onSelect, onOpenDetails, onRequestRename } = await fixture();
    await act(async () => {
      await noggin.edit({
        by: 'user',
        key: root,
        description: 'Wrapped spec line one\nwrapped spec line two.\n\nSecond paragraph.',
      });
    });
    rerender(
      <NogginSettingsProvider store={store}>
        <NogginTree
          fileId={location}
          nodes={projectTree(noggin)}
          actions={actions}
          onSelect={onSelect}
          onOpenDetails={onOpenDetails}
          onRequestRename={onRequestRename}
          listWidth={800}
          listHeight={600}
        />
      </NogginSettingsProvider>,
    );

    const user = userEvent.setup();
    const doc = screen.getByRole('article', { name: 'Noggin document' });
    const descEl = doc.querySelector<HTMLElement>('.noggin-markdown-description')!;
    expect(descEl).not.toBeNull();
    // Hard-wrapped single newline does not produce a <br> (breaks: false).
    expect(descEl.querySelectorAll('br')).toHaveLength(0);
    expect(descEl.querySelectorAll('p')).toHaveLength(2);

    // Toggling Notes off hides notes but keeps the item description visible.
    await user.click(screen.getByRole('button', { name: 'Notes' }));
    expect(doc.querySelector('.noggin-markdown-description')).not.toBeNull();
    expect(within(doc).getByText(/Wrapped spec line one/)).toBeInTheDocument();

    // Switching to Source mode also includes the description directly under the heading.
    await user.click(screen.getByRole('radio', { name: 'Source' }));
    const source = screen.getByLabelText('Markdown source');
    expect(source.textContent).toContain('Wrapped spec line one\nwrapped spec line two.');
  });

  it('keeps reference navigation and tree keyboard gestures strictly read-only', async () => {
    const { actions, onSelect, onOpenDetails, onRequestRename } = await fixture();
    const document = screen.getByRole('article', { name: 'Noggin document' });
    const prerequisite = within(document).getByRole('link', { name: /Paused work/ });
    const target = within(document).getByRole('heading', { name: /Paused work/ });
    expect(prerequisite).toHaveAttribute('href', `#${target.id}`);
    fireEvent.click(prerequisite);
    expect(target).toHaveFocus();
    const linkedItem = within(document).getByRole('link', { name: 'Ship the reader' });
    const home = within(document).getAllByRole('heading', { name: /Ship the reader/ })[0]!;
    expect(linkedItem).toHaveAttribute('href', `#${home.id}`);
    fireEvent.click(linkedItem);
    expect(home).toHaveFocus();
    for (const key of ['Enter', 'Delete', 'F2', ' ', 'Tab']) fireEvent.keyDown(home, { key });
    fireEvent.doubleClick(home);
    fireEvent.contextMenu(home);
    expect(onSelect).not.toHaveBeenCalled();
    expect(onOpenDetails).not.toHaveBeenCalled();
    expect(onRequestRename).not.toHaveBeenCalled();
    expect(actions.addChild).not.toHaveBeenCalled();
    expect(actions.delete).not.toHaveBeenCalled();
    expect(actions.rename).not.toHaveBeenCalled();
    expect(actions.toggleDone).not.toHaveBeenCalled();
    expect(document.querySelector('[draggable="true"], input, textarea, [contenteditable="true"]')).toBeNull();
  });

  it('preserves search and hidden states across view switches, persists the view, and keeps collecting Pulse changes', async () => {
    const { noggin, store, root } = await fixture('natural');
    const user = userEvent.setup();
    await act(async () => { await store.set('tree.hiddenStates', ['done', 'paused'], location); });
    await user.type(screen.getByRole('searchbox', { name: 'Search items' }), 'no such title');
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Markdown' }));
    expect(store.get('tree.view', location)).toBe('markdown');
    expect(screen.getByRole('article')).toHaveTextContent('No items match the current filters.');
    await user.clear(screen.getByRole('searchbox', { name: 'Search items' }));
    expect(screen.getByRole('article')).not.toHaveTextContent('Completed notes stay readable');
    await act(async () => {
      await noggin.note({ by: 'agent:test', key: root, text: 'Live note while reading' });
      await noggin.setTitle({ title: 'Updated document title' });
    });
    expect(within(screen.getByRole('article')).getByText('Live note while reading')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Updated document title');
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Natural' }));
    expect(screen.getByRole('searchbox', { name: 'Search items' })).toHaveValue('');
    expect(store.get('tree.hiddenStates', location)).toEqual(['done', 'paused']);
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Pulse' }));
    expect(screen.getByText('Live note while reading')).toBeInTheDocument();
  });

  it('uses stable key anchors, caps indentation, and honors the shared row-label preference', async () => {
    const { noggin, root, store, container } = await fixture();
    let parent = root;
    await act(async () => {
      for (let depth = 0; depth < 7; depth++) {
        parent = (await noggin.add({ by: 'user', title: `Depth ${depth}`, placement: { kind: 'into', anchor: parent } })).targetKey!;
      }
    });
    const heading = screen.getByRole('heading', { name: /Depth 6/ });
    const originalId = heading.id;
    expect(heading.closest('section')?.style.getPropertyValue('--noggin-markdown-depth')).toBe('2');
    await act(async () => {
      await noggin.add({ by: 'user', title: 'Inserted first', placement: { kind: 'before', anchor: root } });
      await store.set('item.titlePrefix', 'key', location);
    });
    expect(screen.getByRole('heading', { name: /Depth 6/ })).toHaveAttribute('id', originalId);
    expect(heading.querySelector('.noggin-markdown-path')).toHaveTextContent(parent);
    await act(async () => { await store.set('item.titlePrefix', 'none', location); });
    expect(container.querySelector('.noggin-markdown-path')).toBeNull();
  });

  it('keeps an empty noggin read-only and updates document instructions without tree changes', async () => {
    const noggin = await openMemoryNoggin();
    opened.push(noggin);
    const store = settingsStore();
    await store.set('tree.view', 'markdown', location);
    render(
      <NogginSettingsProvider store={store}>
        <NogginTree
          fileId={location}
          nodes={[]}
          actions={mockActions({ noggin })}
          onSelect={vi.fn()}
          emptyState={<button type="button">Add first item</button>}
        />
      </NogginSettingsProvider>,
    );
    expect(screen.getByText('This noggin has no items.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add first item' })).not.toBeInTheDocument();
    await act(async () => { await noggin.setInstructions({ text: 'Instructions for an empty tree' }); });
    expect(screen.getByText('Instructions for an empty tree')).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Natural' }));
    expect(screen.getByRole('button', { name: 'Add first item' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Markdown' }));
    expect(screen.getByText('This noggin has no items.')).toBeInTheDocument();
  });

  it('toggles item notes from the Markdown toolbar and persists markdown.includeNotes', async () => {
    const { store } = await fixture();
    const user = userEvent.setup();
    const notesToggle = screen.getByRole('button', { name: 'Notes' });
    expect(notesToggle).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Second note')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /See 1 for notes and children/ })).toBeInTheDocument();

    await user.click(notesToggle);
    expect(notesToggle).toHaveAttribute('aria-pressed', 'false');
    expect(store.get('markdown.includeNotes', location)).toBe(false);
    expect(screen.queryByText('Second note')).not.toBeInTheDocument();
    expect(screen.queryByText('Completed notes stay readable')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Completed child/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /See 1 for children/ })).toBeInTheDocument();

    await user.click(notesToggle);
    expect(notesToggle).toHaveAttribute('aria-pressed', 'true');
    expect(store.get('markdown.includeNotes', location)).toBe(true);
    expect(screen.getByText('Second note')).toBeInTheDocument();
  });

  it('copies the formatted Markdown document to the clipboard respecting current options', async () => {
    const user = userEvent.setup();
    await fixture();

    await user.click(screen.getByRole('button', { name: 'Copy markdown' }));
    const withNotes = await navigator.clipboard.readText();
    expect(withNotes).toContain('# Reading room');
    expect(withNotes).toContain('## 1 ○ Ship the reader');
    expect(withNotes).toContain('### 1.1 ✓ Completed child');
    expect(withNotes).toContain('First **rich** note');
    expect(withNotes).toContain('Waiting on: ⦷ 2 Paused work');
    expect(withNotes).toContain('Linked item · See 1 for notes and children');
    expect(withNotes).toContain('## Instructions\n\nLocal **instructions**');

    await user.click(screen.getByRole('button', { name: 'Notes' }));
    await user.click(screen.getByRole('button', { name: /Copy markdown|Copied markdown/ }));
    const withoutNotes = await navigator.clipboard.readText();
    expect(withoutNotes).toContain('## 1 ○ Ship the reader');
    expect(withoutNotes).not.toContain('First **rich** note');
    expect(withoutNotes).toContain('Linked item · See 1 for children');
  });

  it('places the document title inside the markdown flow after On this page and falls back to the URI', async () => {
    const user = userEvent.setup();
    const { noggin } = await fixture();
    await act(async () => { await noggin.setTitle({ title: '' }); });

    const doc = screen.getByRole('article', { name: 'Noggin document' });
    const title = within(doc).getByRole('heading', { level: 1 });
    expect(title).toHaveTextContent(location);

    const contents = within(doc).getByRole('button', { name: 'On this page' });
    expect(contents.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Copy markdown' }));
    expect(await navigator.clipboard.readText()).toMatch(new RegExp(`^# ${location.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n`));
  });

  it('switches between Preview and Source modes, persists markdown.mode, and stays in sync with Notes and Copy', async () => {
    const user = userEvent.setup();
    const { store, noggin, root } = await fixture();

    const preview = screen.getByRole('radio', { name: 'Preview' });
    const source = screen.getByRole('radio', { name: 'Source' });
    expect(preview).toHaveAttribute('aria-checked', 'true');
    expect(source).toHaveAttribute('aria-checked', 'false');

    await user.click(source);
    expect(source).toHaveAttribute('aria-checked', 'true');
    expect(store.get('markdown.mode', location)).toBe('source');
    expect(screen.queryByRole('article', { name: 'Noggin document' })).not.toBeInTheDocument();

    const pre = screen.getByLabelText('Markdown source');
    expect(pre.textContent).toContain('# Reading room');
    expect(pre.textContent).toContain('## 1 ○ Ship the reader');
    expect(pre.textContent).toContain('First **rich** note');

    await user.click(screen.getByRole('button', { name: 'Copy markdown' }));
    expect(await navigator.clipboard.readText()).toBe(pre.textContent);

    await act(async () => {
      await noggin.note({ by: 'user', key: root, text: 'Fresh source note' });
    });
    expect(screen.getByLabelText('Markdown source').textContent).toContain('Fresh source note');

    await user.click(screen.getByRole('button', { name: 'Notes' }));
    expect(screen.getByLabelText('Markdown source').textContent).not.toContain('Fresh source note');

    await user.click(preview);
    expect(store.get('markdown.mode', location)).toBe('preview');
    expect(screen.getByRole('article', { name: 'Noggin document' })).toBeInTheDocument();
  });

  it('preserves scroll position across view switches in both Preview and Source modes', async () => {
    const user = userEvent.setup();
    await fixture();

    const region = screen.getByRole('region', { name: 'Read-only Markdown view' });
    region.scrollTop = 210;
    region.dispatchEvent(new Event('scroll'));

    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Natural' }));
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Markdown' }));

    expect(screen.getByRole('region', { name: 'Read-only Markdown view' }).scrollTop).toBe(210);

    await user.click(screen.getByRole('radio', { name: 'Source' }));
    const sourceRegion = screen.getByRole('region', { name: 'Read-only Markdown view' });
    sourceRegion.scrollTop = 95;
    sourceRegion.dispatchEvent(new Event('scroll'));

    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Natural' }));
    await user.click(screen.getByRole('button', { name: /^View:/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Markdown' }));

    expect(screen.getByRole('region', { name: 'Read-only Markdown view' }).scrollTop).toBe(95);
  });

  it('supports onRowDragStart on outline item links, headings, and prerequisites while clearing browser link data', async () => {
    const noggin = await openMemoryNoggin();
    opened.push(noggin);
    const store = settingsStore();
    const fileId = `${location}-drag`;
    await store.set('tree.view', 'markdown', fileId);

    const root = (await noggin.add({ by: 'user', title: 'Ship drag support' })).targetKey!;
    await noggin.note({ by: 'user', key: root, text: 'Keep note text selectable' });
    const prereq = (await noggin.add({ by: 'user', title: 'Finish audit' })).targetKey!;
    await noggin.edit({ by: 'user', key: root, addPrerequisites: [prereq] });
    await noggin.setInstructions({ text: 'Local guidance' });

    const onRowDragStart = vi.fn();
    render(
      <NogginSettingsProvider store={store}>
        <NogginTree
          fileId={fileId}
          nodes={projectTree(noggin)}
          actions={mockActions({ noggin })}
          onSelect={vi.fn()}
          onRowDragStart={onRowDragStart}
          listWidth={800}
          listHeight={600}
        />
      </NogginSettingsProvider>,
    );

    const clearData = vi.fn();
    const outlineNav = screen.getByRole('navigation', { name: 'Document outline' });
    const outlineItemLink = within(outlineNav).getByRole('link', { name: /Ship drag support/ });
    const instructionsLink = within(outlineNav).getByRole('link', { name: 'Instructions' });
    expect(outlineItemLink).toHaveAttribute('draggable', 'true');
    expect(instructionsLink).not.toHaveAttribute('draggable');

    fireEvent.dragStart(outlineItemLink, { dataTransfer: { clearData } });
    expect(clearData).toHaveBeenCalled();
    expect(onRowDragStart).toHaveBeenLastCalledWith(
      expect.objectContaining({ key: root, title: 'Ship drag support' }),
      expect.any(Event),
    );
    fireEvent.dragEnd(document);

    const doc = screen.getByRole('article', { name: 'Noggin document' });
    const heading = within(doc).getByRole('heading', { name: /Ship drag support/ });
    expect(heading).toHaveAttribute('draggable', 'true');
    fireEvent.dragStart(heading, { dataTransfer: { clearData } });
    expect(onRowDragStart).toHaveBeenLastCalledWith(
      expect.objectContaining({ key: root, title: 'Ship drag support' }),
      expect.any(Event),
    );
    fireEvent.dragEnd(document);

    const prereqLink = within(doc).getByRole('link', { name: /Finish audit/ });
    expect(prereqLink).toHaveAttribute('draggable', 'true');
    fireEvent.dragStart(prereqLink, { dataTransfer: { clearData } });
    expect(onRowDragStart).toHaveBeenLastCalledWith(
      expect.objectContaining({ key: prereq, title: 'Finish audit' }),
      expect.any(Event),
    );
    fireEvent.dragEnd(document);

    // Note bodies remain non-draggable so users can select and copy prose freely.
    const noteEl = within(doc).getByText('Keep note text selectable');
    expect(noteEl.closest('[draggable="true"]')).toBeNull();
  });
});
