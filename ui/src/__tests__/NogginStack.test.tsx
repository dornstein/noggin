import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { NogginSettingsProvider } from '../settings';
import { createNogginStackStore } from '../nogginStackStore';
import { NogginPaneStack, type NogginPaneData } from '../NogginPaneStack';
import { NogginStackBar } from '../NogginStackBar';
import { NogginEmptyLauncher } from '../NogginEmptyLauncher';
import { NogginBrowser } from '../NogginBrowser';
import { NogginTree } from '../NogginTree';
import { createNogginActions } from '../actions';
import { projectTree } from '../treeOps';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => { data.delete(key); },
    setItem: (key, value) => { data.set(key, value); },
  };
}

describe('NogginStackBar & NogginPaneStack', () => {
  it('renders single Browse action and right-aligned workspace folder pill only when workspace is attached', async () => {
    const settings = createBrowserSettingsStore({ storage: memoryStorage() });
    const onBrowse = vi.fn();
    const onBrowseWorkspace = vi.fn();
    const user = userEvent.setup();

    const { rerender } = render(
      <NogginSettingsProvider store={settings}>
        <NogginStackBar
          onBrowse={onBrowse}
          workspacePath={'C:\\repos\\noggin'}
          onBrowseWorkspace={onBrowseWorkspace}
        />
      </NogginSettingsProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Browse' }));
    expect(onBrowse).toHaveBeenCalledTimes(1);

    const wsBtn = screen.getByRole('button', { name: 'C:\\repos\\noggin' });
    await user.click(wsBtn);
    expect(onBrowseWorkspace).toHaveBeenCalledTimes(1);

    rerender(
      <NogginSettingsProvider store={settings}>
        <NogginStackBar onBrowse={onBrowse} workspacePath={null} />
      </NogginSettingsProvider>,
    );
    expect(screen.queryByRole('button', { name: 'C:\\repos\\noggin' })).not.toBeInTheDocument();
  });

  it('shows title-or-path (never both), folder superscript + relative path for in-workspace panes, and undo close', async () => {
    const settings = createBrowserSettingsStore({ storage: memoryStorage() });
    const mainNoggin = await openMemoryNoggin();
    await mainNoggin.setTitle({ title: 'Noggin' });
    await mainNoggin.add({ by: 'user', title: 'Task 1' });

    const authNoggin = await openMemoryNoggin();
    await authNoggin.add({ by: 'user', title: 'Auth item' });
    const authKey = authNoggin.items[0]!.key;
    await authNoggin.done({ by: 'user', key: authKey });

    const mainUri = 'file:///C:/repos/noggin/.noggin.yaml';
    const authUri = 'file:///C:/repos/noggin/packages/auth/.noggin.yaml';
    const extUri = 'file:///C:/Users/me/.noggin.yaml';

    const store = createNogginStackStore({
      initial: {
        panes: [
          { uri: mainUri, expanded: true, weight: 1 },
          { uri: authUri, expanded: false, weight: 1 },
          { uri: extUri, expanded: false, weight: 1 },
        ],
      },
    });

    const dataMap: Record<string, NogginPaneData> = {
      [mainUri]: { uri: mainUri, noggin: mainNoggin },
      [authUri]: { uri: authUri, noggin: authNoggin },
      [extUri]: { uri: extUri, noggin: null, title: 'Personal', itemsDone: 2, itemsTotal: 5 },
    };

    const user = userEvent.setup();
    render(
      <NogginSettingsProvider store={settings}>
        <NogginPaneStack
          store={store}
          workspacePath={'C:\\repos\\noggin'}
          getPaneData={(uri) => dataMap[uri] ?? { uri, noggin: null }}
          renderPaneBody={(pane) => <div data-testid={`body-${pane.uri}`}>body</div>}
        />
      </NogginSettingsProvider>,
    );

    // Titled in-workspace noggin shows title + folder superscript, not the path text.
    const mainRegion = screen.getByRole('region', { name: 'Noggin' });
    expect(within(mainRegion).getByText('Noggin')).toBeInTheDocument();
    expect(within(mainRegion).getByLabelText('In active folder')).toBeInTheDocument();
    expect(within(mainRegion).queryByText(/\.noggin\.yaml/)).not.toBeInTheDocument();

    // Untitled in-workspace noggin shows relative path + folder superscript + collapsed progress 1/1.
    const authRegion = screen.getByRole('region', { name: 'C:\\repos\\noggin\\packages\\auth\\.noggin.yaml' });
    expect(authRegion).toHaveTextContent('.\\packages\\auth\\.noggin.yaml');
    expect(within(authRegion).getByLabelText('In active folder')).toBeInTheDocument();
    expect(within(authRegion).getByText('1/1')).toBeInTheDocument();

    // External noggin shows no folder superscript.
    const extRegion = screen.getByRole('region', { name: 'Personal' });
    expect(within(extRegion).queryByLabelText('In active folder')).not.toBeInTheDocument();

    // Closing a pane shows Undo toast and Undo restores it.
    await user.click(within(extRegion).getByRole('button', { name: 'Close Personal' }));
    expect(screen.queryByRole('region', { name: 'Personal' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Closed Personal');

    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('region', { name: 'Personal' })).toBeInTheDocument();

    await mainNoggin.dispose();
    await authNoggin.dispose();
  });

  it('moves settings, pane actions, and close into TreeToolbar tab 3 when expanded and restores them to header when collapsed', async () => {
    const settings = createBrowserSettingsStore({ storage: memoryStorage() });
    const noggin = await openMemoryNoggin();
    await noggin.setTitle({ title: 'Active Work' });
    await noggin.add({ by: 'user', title: 'Ship card unification' });
    const uri = 'file:///C:/repos/noggin/.noggin.yaml';
    const actions = createNogginActions(noggin);
    const nodes = projectTree(noggin);

    const store = createNogginStackStore({
      initial: { panes: [{ uri, expanded: true, weight: 1 }] },
    });

    const user = userEvent.setup();
    render(
      <NogginSettingsProvider store={settings}>
        <NogginPaneStack
          store={store}
          workspacePath={'C:\\repos\\noggin'}
          getPaneData={() => ({ uri, noggin, title: 'Active Work' })}
          renderPaneBody={() => (
            <NogginTree
              actions={actions}
              nodes={nodes}
              fileId={uri}
              listWidth={640}
              listHeight={300}
              onSelect={() => {}}
            />
          )}
        />
      </NogginSettingsProvider>,
    );

    const region = screen.getByRole('region', { name: 'Active Work' });
    const tab1 = region.querySelector<HTMLElement>('.noggin-tree-toolbar-left')!;
    const tab3 = region.querySelector<HTMLElement>('.noggin-tree-toolbar-right')!;

    // Expanded with a live tree: no separate pane header bar; Tab 1 carries the title, workspace icon,
    // collapse chevron, and close button; Tab 3 carries View dropdown, Search, Settings, and More actions (…).
    expect(region.querySelector('.noggin-stack-pane-header')).toBeNull();
    expect(within(tab1).getByText('Active Work')).toBeInTheDocument();
    expect(within(tab1).getByLabelText('In active folder')).toBeInTheDocument();
    expect(within(tab1).getByRole('button', { name: 'Collapse Active Work' })).toBeInTheDocument();
    expect(within(tab1).getByRole('button', { name: 'Close Active Work' })).toBeInTheDocument();
    expect(within(tab1).queryByRole('button', { name: /^View:/ })).toBeNull();
    expect(within(tab3).queryByRole('button', { name: /^Items\b/ })).toBeNull();
    expect(within(tab3).queryByRole('button', { name: 'Close Active Work' })).toBeNull();
    expect(within(tab3).getByRole('button', { name: 'Noggin settings (Active Work)' })).toBeInTheDocument();

    // View dropdown sits in Tab 3 before Search and lists all views with descriptions and a checkmark on the selection.
    const viewBtn = within(tab3).getByRole('button', { name: 'View: Natural' });
    await user.click(viewBtn);
    expect(screen.getByRole('menuitemradio', { name: 'Natural' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Group items by state')).toBeInTheDocument();
    await user.click(screen.getByRole('menuitemradio', { name: 'Flow' }));
    expect(within(tab3).getByRole('button', { name: 'View: Flow' })).toBeInTheDocument();

    // The unified More actions (…) menu contains both item controls (Hide states, Expand all) and pane actions (Copy URI, Close).
    const moreBtn = within(tab3).getByRole('button', { name: /^More actions \(Active Work/ });
    await user.click(moreBtn);
    expect(screen.getByText('Hide states')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Expand all' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Copy URI' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Close' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // Collapsing via the crown chevron folds into the compact header card with Expand, pane actions, and close.
    await user.click(within(tab1).getByRole('button', { name: 'Collapse Active Work' }));
    const collapsedHeader = region.querySelector<HTMLElement>('.noggin-stack-pane-header')!;
    expect(collapsedHeader).not.toBeNull();
    expect(within(collapsedHeader).getByRole('button', { name: 'Pane actions (Active Work)' })).toBeInTheDocument();
    expect(within(collapsedHeader).getByRole('button', { name: 'Close Active Work' })).toBeInTheDocument();

    // Expanding again hides the header bar and restores the crown, and Close works from the crown.
    await user.click(within(collapsedHeader).getByRole('button', { name: 'Expand Active Work' }));
    expect(region.querySelector('.noggin-stack-pane-header')).toBeNull();
    const reopenedTab1 = region.querySelector<HTMLElement>('.noggin-tree-toolbar-left')!;
    await user.click(within(reopenedTab1).getByRole('button', { name: 'Close Active Work' }));
    expect(screen.queryByRole('region', { name: 'Active Work' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Closed Active Work');

    await noggin.dispose();
  });
});

describe('NogginBrowser & NogginEmptyLauncher', () => {
  it('filters entries, rewrites GitHub blob URLs on direct paste, and switches to New flow', async () => {
    const onOpenLocation = vi.fn();
    const onOpenChange = vi.fn();
    const onCreateInWorkspace = vi.fn(async () => 'file:///C:/repos/noggin/release-prep.noggin.yaml');
    const user = userEvent.setup();

    render(
      <NogginBrowser
        open={true}
        onOpenChange={onOpenChange}
        workspacePath={'C:\\repos\\noggin'}
        workspaceNoggins={[
          { uri: 'file:///C:/repos/noggin/.noggin.yaml', title: 'Noggin', itemsDone: 1, itemsTotal: 2 },
          { uri: 'file:///C:/repos/noggin/release.noggin.yaml', title: 'Release', itemsDone: 0, itemsTotal: 3 },
        ]}
        openUris={['file:///C:/repos/noggin/.noggin.yaml']}
        recents={['file:///C:/Users/me/.noggin.yaml']}
        metadataByUri={{
          'file:///C:/repos/noggin/.noggin.yaml': { title: 'Noggin' },
          'file:///C:/Users/me/.noggin.yaml': { title: 'Personal' },
        }}
        onOpenLocation={onOpenLocation}
        onCreateInWorkspace={onCreateInWorkspace}
        onCreateChooseFolder={vi.fn(async () => null)}
      />,
    );

    const search = screen.getByLabelText('Search noggins or paste path or URL');
    await user.type(search, 'https://github.com/dornstein/noggin/blob/main/examples/sample.yaml');
    const directBtn = screen.getByRole('button', { name: /Open GitHub YAML as raw URL/i });
    expect(directBtn).toHaveTextContent('https://raw.githubusercontent.com/dornstein/noggin/main/examples/sample.yaml');
    await user.click(directBtn);
    expect(onOpenLocation).toHaveBeenCalledWith(
      'https://raw.githubusercontent.com/dornstein/noggin/main/examples/sample.yaml',
    );

    // Switch to New… subview and create inside workspace.
    await user.click(screen.getByRole('button', { name: /New…/ }));
    const titleInput = screen.getByPlaceholderText('Optional display title');
    await user.type(titleInput, 'Release prep');
    await user.click(screen.getByRole('button', { name: 'Create & open' }));
    expect(onCreateInWorkspace).toHaveBeenCalledWith({
      title: 'Release prep',
      filename: 'release-prep.noggin.yaml',
    });
  });

  it('hides workspace section in NogginEmptyLauncher when no workspace is attached', async () => {
    const onOpenUri = vi.fn();
    const user = userEvent.setup();
    render(
      <NogginEmptyLauncher
        workspacePath={null}
        recents={[{ uri: 'file:///C:/Users/me/.noggin.yaml', title: 'Personal' }]}
        onOpenUri={onOpenUri}
        onBrowse={vi.fn()}
        onNew={vi.fn()}
        onOpenUrl={vi.fn()}
      />,
    );
    expect(screen.getByText('Recent')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Personal/ }));
    expect(onOpenUri).toHaveBeenCalledWith('file:///C:/Users/me/.noggin.yaml');
  });

  it('plays Kinetic Handoff flying folder badge from workspace pill to matching pane superscript on workspaceTransitionKey bump', async () => {
    const store = createNogginStackStore({
      initial: {
        panes: [
          { uri: 'file:///C:/repos/noggin/.noggin.yaml', expanded: true, weight: 1 },
          { uri: 'file:///C:/repos/other/.noggin.yaml', expanded: false, weight: 1 },
        ],
        focusedUri: 'file:///C:/repos/noggin/.noggin.yaml',
      },
    });
    const fakeRect = { left: 100, top: 20, width: 14, height: 14, right: 114, bottom: 34, x: 100, y: 20, toJSON: () => ({}) } as DOMRect;
    const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(fakeRect);
    let onFinish: (() => void) | null = null;
    const cancelSpy = vi.fn();
    const origAnimate = Element.prototype.animate;
    Element.prototype.animate = vi.fn(() => {
      const anim = {
        cancel: cancelSpy,
        set onfinish(fn: (() => void) | null) { onFinish = fn; },
        get onfinish() { return onFinish; },
        oncancel: null,
      };
      return anim as unknown as Animation;
    });

    try {
      const { rerender } = render(
        <div>
          <NogginStackBar onBrowse={vi.fn()} workspacePath={'C:\\repos\\noggin'} workspaceTransitionKey={0} />
          <NogginPaneStack
            store={store}
            workspacePath={'C:\\repos\\noggin'}
            workspaceTransitionKey={0}
            getPaneData={(uri) => ({
              uri,
              noggin: null,
              tick: 0,
              title: uri.includes('/noggin/') ? 'Noggin Workings' : 'Other',
            })}
            renderPaneBody={() => <div>body</div>}
          />
        </div>,
      );

      expect(document.querySelector('.noggin-ws-flying-folder')).toBeNull();

      rerender(
        <div>
          <NogginStackBar onBrowse={vi.fn()} workspacePath={'C:\\repos\\noggin'} workspaceTransitionKey={1} />
          <NogginPaneStack
            store={store}
            workspacePath={'C:\\repos\\noggin'}
            workspaceTransitionKey={1}
            getPaneData={(uri) => ({
              uri,
              noggin: null,
              tick: 0,
              title: uri.includes('/noggin/') ? 'Noggin Workings' : 'Other',
            })}
            renderPaneBody={() => <div>body</div>}
          />
        </div>,
      );

      const pill = screen.getByRole('button', { name: 'C:\\repos\\noggin' });
      expect(pill.classList.contains('noggin-stack-workspace-pill--tick')).toBe(true);

      const flyer = document.querySelector('.noggin-ws-flying-folder');
      expect(flyer).not.toBeNull();
      const sup = document.querySelector<HTMLElement>('[data-workspace-sup="true"]')!;
      expect(sup.classList.contains('noggin-pane-ws-sup--in-flight')).toBe(true);

      // Finish the WAAPI flight: flyer removed, superscript lands cleanly.
      onFinish?.();
      expect(document.querySelector('.noggin-ws-flying-folder')).toBeNull();
      expect(sup.classList.contains('noggin-pane-ws-sup--in-flight')).toBe(false);
      expect(sup.classList.contains('noggin-pane-ws-sup--land')).toBe(true);
    } finally {
      rectSpy.mockRestore();
      Element.prototype.animate = origAnimate;
    }
  });
});
