import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import {
  SIDE_RAIL_COLLABORATORS_BREAKPOINT,
  SIDE_RAIL_CROWN_BREAKPOINT,
  TreeToolbar,
  shouldUseSideRail,
} from '../internal/TreeToolbar';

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

    // Titled in-workspace noggin shows title without a workspace superscript or path text.
    const mainRegion = screen.getByRole('region', { name: 'Noggin' });
    expect(within(mainRegion).getByText('Noggin')).toBeInTheDocument();
    expect(within(mainRegion).queryByLabelText('In active folder')).not.toBeInTheDocument();
    expect(within(mainRegion).queryByText(/\.noggin\.yaml/)).not.toBeInTheDocument();

    // Untitled in-workspace noggin shows relative path + collapsed progress 1/1 (no workspace superscript).
    const authRegion = screen.getByRole('region', { name: 'C:\\repos\\noggin\\packages\\auth\\.noggin.yaml' });
    expect(authRegion).toHaveTextContent('.\\packages\\auth\\.noggin.yaml');
    expect(within(authRegion).queryByLabelText('In active folder')).not.toBeInTheDocument();
    expect(within(authRegion).getByText('1/1')).toBeInTheDocument();

    // External noggin shows no workspace superscript either.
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

    // Expanded with a live tree: no separate pane header bar; Tab 1 carries the always-visible
    // collapse chevron before the title, plus conditional Close after it; Tab 3 carries
    // View dropdown, Hide, Search, always-visible Settings, and More actions (…).
    expect(region.querySelector('.noggin-stack-pane-header')).toBeNull();
    const crownTitle = tab1.querySelector<HTMLElement>('.noggin-tree-toolbar-crown-title')!;
    const collapseBtn = within(tab1).getByRole('button', { name: 'Collapse Active Work' });
    expect(crownTitle.firstElementChild).toBe(collapseBtn);
    expect(within(tab1).getByText('Active Work')).toBeInTheDocument();
    expect(within(tab1).queryByLabelText('In active folder')).toBeNull();
    const crownActions = tab1.querySelector<HTMLElement>('.noggin-tree-toolbar-crown-actions')!;
    expect(Array.from(crownActions.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Close Active Work',
    ]);
    expect(within(tab1).queryByRole('button', { name: /^View:/ })).toBeNull();
    expect(within(tab1).queryByRole('button', { name: 'Noggin settings (Active Work)' })).toBeNull();
    expect(within(tab3).queryByRole('button', { name: /^Items\b/ })).toBeNull();
    expect(within(tab3).queryByRole('button', { name: 'Close Active Work' })).toBeNull();
    const settingsBtn = within(tab3).getByRole('button', { name: 'Noggin settings (Active Work)' });
    expect(settingsBtn.nextElementSibling).toBe(within(tab3).getByRole('button', { name: 'More actions (Active Work)' }));

    // View dropdown sits in Tab 3 immediately before Hide and Search, and lists all views with descriptions and a checkmark on the selection.
    const viewBtn = within(tab3).getByRole('button', { name: 'View: Natural' });
    const hideBtn = within(tab3).getByRole('button', { name: /^Hide\b/ });
    expect(viewBtn.nextElementSibling).toBe(hideBtn);
    expect(hideBtn.querySelector('.codicon-eye-closed')).not.toBeNull();
    expect(hideBtn).toHaveTextContent('Hide');
    await user.click(hideBtn);
    expect(screen.getByText('Hide states')).toBeInTheDocument();
    await user.keyboard('{Escape}');

    await user.click(viewBtn);
    expect(screen.getByRole('menuitemradio', { name: 'Natural' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Group items by state')).toBeInTheDocument();
    await user.click(screen.getByRole('menuitemradio', { name: 'Flow' }));
    expect(within(tab3).getByRole('button', { name: 'View: Flow' })).toBeInTheDocument();

    // The More actions (…) menu contains non-hide controls (Expand all) and pane actions (Copy URI, Close), without Hide states.
    const moreBtn = within(tab3).getByRole('button', { name: /^More actions \(Active Work/ });
    await user.click(moreBtn);
    expect(screen.queryByText('Hide states')).toBeNull();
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

  it('shows the header Skills dropdown for whole-noggin/both skills when onRunSkill is supplied and hides it otherwise', async () => {
    const noggin = await openMemoryNoggin();
    await noggin.setTitle({ title: 'Skills Pane' });
    await noggin.add({ by: 'user', title: 'Task A' });
    const actions = createNogginActions(noggin);
    const nodes = projectTree(noggin);
    const uri = 'file:///C:/repos/noggin/.noggin.yaml';
    const skills = [
      { name: 'release-check', description: 'Verify release gates', scope: 'noggin' as const, layer: 'noggin' as const },
      { name: 'progress-report', description: 'Summarize progress', scope: 'both' as const, layer: 'builtin' as const },
      { name: 'decompose', description: 'Break down one item', scope: 'item' as const, layer: 'builtin' as const },
    ];
    const store = createNogginStackStore({
      initial: { panes: [{ uri, expanded: true, weight: 1 }], focusedUri: uri },
    });
    const onRunSkill = vi.fn();
    const onRunItemSkill = vi.fn();
    const user = userEvent.setup();

    const { rerender } = render(
      <NogginPaneStack
        store={store}
        getPaneData={() => ({ uri, noggin, tick: 0, skills })}
        onRunSkill={onRunSkill}
        renderPaneBody={() => (
          <NogginTree
            nodes={nodes}
            fileId={uri}
            actions={actions}
            onSelect={() => {}}
            skills={skills}
            onRunSkill={onRunItemSkill}
            listWidth={640}
            listHeight={240}
          />
        )}
      />,
    );

    const skillsBtn = screen.getByRole('button', { name: 'Run skill (Skills Pane)' });
    // Skills button is first on the left of Tab 3.
    const tab3 = document.querySelector<HTMLElement>('.noggin-tree-toolbar-right')!;
    expect(tab3.firstElementChild).toBe(skillsBtn);

    await user.click(skillsBtn);
    expect(screen.getByText('This noggin')).toBeInTheDocument();
    expect(screen.getByText('Built-in')).toBeInTheDocument();
    expect(screen.getByText('release-check')).toBeInTheDocument();
    expect(screen.getByText('progress-report')).toBeInTheDocument();
    expect(screen.queryByText('decompose')).not.toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: /^progress-report/ }));
    expect(onRunSkill).toHaveBeenCalledWith(uri, skills[1], 'workflow');

    // Hover bar sparkle button is first on the left and opens item-scoped skills dropdown (both + item, excluding noggin-only).
    const rowSkillBtn = screen.getByRole('button', { name: 'Run skill' });
    const rowActionsPill = rowSkillBtn.closest('.noggin-item-actions')!;
    expect(rowActionsPill.firstElementChild).toBe(rowSkillBtn);
    await user.click(rowSkillBtn);
    expect(screen.queryByText('release-check')).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^progress-report/ })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: /^decompose/ }));
    expect(onRunItemSkill).toHaveBeenCalledWith(skills[2], {
      key: nodes[0]!.key,
      path: '1',
      title: 'Task A',
    }, 'workflow');

    // Trailing ⋯ button on ItemRowActions opens the full item context menu as a dropdown.
    const moreBtn = within(rowActionsPill as HTMLElement).getByRole('button', { name: 'Item actions' });
    expect(rowActionsPill.lastElementChild).toBe(moreBtn);
    await user.click(moreBtn);
    expect(screen.getByRole('menuitem', { name: /Add sibling after/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Copy reference/ })).toBeInTheDocument();
    // Dismissing the menu must not return focus to the hover-bar trigger (which would pin the overlay open).
    fireEvent.pointerDown(document.body, { button: 0, ctrlKey: false });
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(rowActionsPill.contains(document.activeElement)).toBe(false);
    expect(rowActionsPill).not.toHaveAttribute('data-menu-open');

    // Omitting onRunSkill hides the Skills button completely (e.g. Desktop without chat).
    rerender(
      <NogginPaneStack
        store={store}
        getPaneData={() => ({ uri, noggin, tick: 0, skills })}
        renderPaneBody={() => (
          <NogginTree
            nodes={nodes}
            fileId={uri}
            actions={actions}
            onSelect={() => {}}
            listWidth={640}
            listHeight={240}
          />
        )}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Run skill (Skills Pane)' })).not.toBeInTheDocument();
    await noggin.dispose();
  });

  it('moves Tab 3 tools to a right vertical side-tab rail below the narrow breakpoint', async () => {
    expect(shouldUseSideRail(0, { hasCrown: true, hasCollaborators: true })).toBe(false);
    expect(shouldUseSideRail(SIDE_RAIL_CROWN_BREAKPOINT, { hasCrown: true, hasCollaborators: true })).toBe(false);
    expect(shouldUseSideRail(SIDE_RAIL_CROWN_BREAKPOINT - 1, { hasCrown: true, hasCollaborators: true })).toBe(true);
    expect(shouldUseSideRail(SIDE_RAIL_CROWN_BREAKPOINT - 1, { hasCrown: true, hasCollaborators: false })).toBe(true);
    expect(shouldUseSideRail(SIDE_RAIL_COLLABORATORS_BREAKPOINT, { hasCrown: false, hasCollaborators: true })).toBe(false);
    expect(shouldUseSideRail(SIDE_RAIL_COLLABORATORS_BREAKPOINT - 1, { hasCrown: false, hasCollaborators: true })).toBe(true);
    expect(shouldUseSideRail(200, { hasCrown: false, hasCollaborators: false })).toBe(false);

    const noggin = await openMemoryNoggin();
    await noggin.setTitle({ title: 'Narrow Pane' });
    await noggin.add({ by: 'agent:copilot', byName: 'Copilot', title: 'Task A' });
    const uri = 'file:///C:/repos/noggin/narrow.noggin.yaml';
    const store = createNogginStackStore({
      storage: memoryStorage(),
      initial: { panes: [{ uri, expanded: true, weight: 1 }], focusedUri: uri },
    });
    const skills = [{ name: 'status', description: 'Summarize status', scope: 'both' as const, layer: 'builtin' as const }];
    const user = userEvent.setup();

    render(
      <NogginPaneStack
        store={store}
        getPaneData={() => ({ uri, noggin, tick: 0, skills })}
        onRunSkill={vi.fn()}
        renderPaneBody={() => (
          <TreeToolbar
            noggin={noggin}
            view="natural"
            onViewChange={() => {}}
            hiddenStates={['done', 'archived']}
            onHiddenStatesChange={() => {}}
            search=""
            onSearchChange={() => {}}
            rootWidth={340}
          >
            <div className="noggin-tree-body">Body</div>
          </TreeToolbar>
        )}
      />,
    );

    const topBar = document.querySelector<HTMLElement>('.noggin-tree-toolbar')!;
    expect(topBar).toHaveAttribute('data-rail', 'right');
    expect(topBar.querySelector('.noggin-tree-toolbar-left')).not.toBeNull();
    expect(topBar.querySelector('.noggin-tree-toolbar-middle')).not.toBeNull();
    expect(topBar.querySelector('.noggin-tree-toolbar-right')).toBeNull();

    const rail = document.querySelector<HTMLElement>('.noggin-tree-side-rail')!;
    expect(rail).toHaveAttribute('aria-orientation', 'vertical');
    expect(rail).toHaveAttribute('data-rail', 'right');
    expect(rail.classList.contains('noggin-tree-toolbar-right')).toBe(true);

    // Preserves the exact top-bar order: Skills, View, Hide, Search, Settings, More.
    const railButtons = [...rail.querySelectorAll<HTMLButtonElement>(':scope > button')];
    expect(railButtons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Run skill (Narrow Pane)',
      'View: Natural',
      'Hide (2 hidden)',
      'Search items',
      'Noggin settings (Narrow Pane)',
      'More actions (Narrow Pane)',
    ]);

    // Clicking Search opens takeover on the top bar while keeping the right side rail mounted.
    await user.click(screen.getByRole('button', { name: 'Search items' }));
    expect(topBar.querySelector('.noggin-tree-toolbar-search-takeover')).not.toBeNull();
    expect(document.querySelector('.noggin-tree-side-rail')).not.toBeNull();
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

  it('ticks the workspace pill on workspaceTransitionKey bump without rendering a pane superscript or flying badge', () => {
    const store = createNogginStackStore({
      initial: {
        panes: [
          { uri: 'file:///C:/repos/noggin/.noggin.yaml', expanded: true, weight: 1 },
        ],
        focusedUri: 'file:///C:/repos/noggin/.noggin.yaml',
      },
    });
    const { rerender } = render(
      <div>
        <NogginStackBar onBrowse={vi.fn()} workspacePath={'C:\\repos\\noggin'} workspaceTransitionKey={0} />
        <NogginPaneStack
          store={store}
          workspacePath={'C:\\repos\\noggin'}
          getPaneData={(uri) => ({ uri, noggin: null, tick: 0, title: 'Noggin Workings' })}
          renderPaneBody={() => <div>body</div>}
        />
      </div>,
    );

    rerender(
      <div>
        <NogginStackBar onBrowse={vi.fn()} workspacePath={'C:\\repos\\noggin'} workspaceTransitionKey={1} />
        <NogginPaneStack
          store={store}
          workspacePath={'C:\\repos\\noggin'}
          getPaneData={(uri) => ({ uri, noggin: null, tick: 0, title: 'Noggin Workings' })}
          renderPaneBody={() => <div>body</div>}
        />
      </div>,
    );

    const pill = screen.getByRole('button', { name: 'C:\\repos\\noggin' });
    expect(pill.classList.contains('noggin-stack-workspace-pill--tick')).toBe(true);
    expect(document.querySelector('.noggin-ws-flying-folder')).toBeNull();
    expect(document.querySelector('.noggin-pane-ws-sup')).toBeNull();
  });
});
