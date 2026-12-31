import { useEffect, useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { NogginSettingsProvider } from '../settings';
import { createNogginStackStore } from '../nogginStackStore';
import { CollaboratorPresenceProvider } from '../collaboratorPresence';
import { NogginPaneStack, type NogginPaneData } from '../NogginPaneStack';
import { NogginStackBar } from '../NogginStackBar';
import { NogginEmptyLauncher } from '../NogginEmptyLauncher';
import { NogginOpenDialog } from '../NogginOpenDialog';
import { NogginNewDialog } from '../NogginNewDialog';
import { NogginTree } from '../NogginTree';
import { createNogginActions } from '../actions';
import { NogginNotificationsProvider } from '../NogginNotificationsProvider';
import { projectTree } from '../treeOps';
import {
  SIDE_RAIL_COLLABORATORS_BREAKPOINT,
  SIDE_RAIL_CROWN_BREAKPOINT,
  TreeToolbar,
  buildViewConnectorPath,
  shouldUseSideRail,
} from '../internal/TreeToolbar';
import { partitionToolbarTools, TOOLBAR_TOOL_PRIORITY } from '../internal/toolbarOverflow';
import { HOVER_OPEN_DELAY_MS } from '../internal/useHoverDwell';
import { GlobalSettingsPalette } from '../GlobalSettingsPalette';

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
  it('renders New and Open actions and right-aligned workspace folder pill only when workspace is attached', async () => {
    const settings = createBrowserSettingsStore({ storage: memoryStorage() });
    const onNew = vi.fn();
    const onOpen = vi.fn();
    const onBrowseWorkspace = vi.fn();
    const user = userEvent.setup();

    const { rerender } = render(
      <NogginSettingsProvider store={settings}>
        <NogginStackBar
          onNew={onNew}
          onOpen={onOpen}
          workspacePath={'C:\\repos\\noggin'}
          onBrowseWorkspace={onBrowseWorkspace}
        />
      </NogginSettingsProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'New' }));
    expect(onNew).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(onOpen).toHaveBeenCalledTimes(1);

    const wsBtn = screen.getByRole('button', { name: 'C:\\repos\\noggin' });
    await user.click(wsBtn);
    expect(onBrowseWorkspace).toHaveBeenCalledTimes(1);

    rerender(
      <NogginSettingsProvider store={settings}>
        <NogginStackBar onNew={onNew} onOpen={onOpen} workspacePath={null} />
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
    expect(within(tab1).queryByRole('button', { name: 'Instructions for agents (Active Work)' })).toBeNull();
    expect(within(tab3).queryByRole('button', { name: /^Items\b/ })).toBeNull();
    expect(within(tab3).queryByRole('button', { name: 'Close Active Work' })).toBeNull();
    const instructionsBtn = within(tab3).getByRole('button', { name: 'Instructions for agents (Active Work)' });
    expect(instructionsBtn.nextElementSibling).toBe(within(tab3).getByRole('button', { name: 'More actions (Active Work)' }));

    // View dropdown sits in Tab 3 (Hide moved to the dedicated right-side state visibility rail).
    const viewBtn = within(tab3).getByRole('button', { name: 'View: Natural' });
    expect(within(tab3).queryByRole('button', { name: /^Hide\b/ })).toBeNull();
    const stateRail = region.querySelector<HTMLElement>('.noggin-state-rail')!;
    expect(stateRail).not.toBeNull();
    expect(stateRail.querySelectorAll('.noggin-state-rail-btn')).toHaveLength(7);

    await user.click(viewBtn);
    expect(screen.getByRole('menuitemradio', { name: 'Natural' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Group items by state')).toBeInTheDocument();
    await user.click(screen.getByRole('menuitemradio', { name: 'Flow' }));
    expect(within(tab3).getByRole('button', { name: 'View: Flow' })).toBeInTheDocument();

    // The More actions (…) menu contains non-hide controls (Expand all) and Copy URI, without Hide states or Close options (Close lives on Tab 1).
    const moreBtn = within(tab3).getByRole('button', { name: /^More actions \(Active Work/ });
    await user.click(moreBtn);
    expect(screen.queryByText('Hide states')).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Expand all' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Copy URI' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Close' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Close others' })).toBeNull();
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
      { name: 'go', description: 'Move item along', scope: 'item' as const, layer: 'noggin' as const },
      { name: 'progress-report', description: 'Summarize progress', scope: 'both' as const, layer: 'builtin' as const },
      { name: 'decompose', description: 'Break down one item', scope: 'item' as const, layer: 'builtin' as const },
      { name: 'plan', description: 'Plan this item', scope: 'item' as const, layer: 'builtin' as const },
      { name: 'validate', description: 'Validate this item', scope: 'item' as const, layer: 'builtin' as const },
      { name: 'close', description: 'Close this item', scope: 'item' as const, layer: 'builtin' as const },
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
            selectedId={nodes[0]!.id}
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
    const headerMenu = screen.getByRole('menu');
    expect(within(headerMenu).getByText('This noggin')).toBeInTheDocument();
    expect(within(headerMenu).getByText('Built-in')).toBeInTheDocument();
    expect(within(headerMenu).getByText('release-check')).toBeInTheDocument();
    expect(within(headerMenu).getByText('progress-report')).toBeInTheDocument();
    expect(within(headerMenu).queryByText('decompose')).not.toBeInTheDocument();

    await user.click(within(headerMenu).getByRole('menuitem', { name: /^progress-report/ }));
    expect(onRunSkill).toHaveBeenCalledWith(uri, skills[2], 'chat');

    // The selected item's card recommends item skills only, on its title line; clicking one runs it.
    const recommended = screen.getByRole('group', { name: 'Recommended actions' });
    expect(within(recommended).queryByRole('button', { name: 'Run skill release-check' })).toBeNull();
    await user.click(within(recommended).getByRole('button', { name: 'Run skill go' }));
    expect(onRunItemSkill).toHaveBeenCalledWith(skills[1], {
      key: nodes[0]!.key,
      path: '1',
      title: 'Task A',
    }, 'chat');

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
      initial: { panes: [{ uri, expanded: true, weight: 1 }], focusedUri: uri },
    });
    const skills = [{ name: 'status', description: 'Summarize status', scope: 'both' as const, layer: 'builtin' as const }];
    const user = userEvent.setup();

    const renderAtWidth = (w: number) => (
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
            rootWidth={w}
          >
            <div className="noggin-tree-body">Body</div>
          </TreeToolbar>
        )}
      />
    );
    const { rerender } = render(renderAtWidth(340));

    const topBar = document.querySelector<HTMLElement>('.noggin-tree-toolbar')!;
    expect(topBar).toHaveAttribute('data-rail', 'right');
    expect(topBar.querySelector('.noggin-tree-toolbar-left')).not.toBeNull();
    // In narrow side-rail mode with a crown title, only the title tab sits on top;
    // collaborators move to a full-width second row inside the body column.
    expect(topBar.querySelector('.noggin-tree-toolbar-middle')).toBeNull();
    expect(topBar.querySelector('.noggin-tree-toolbar-right')).toBeNull();
    const bodyCol = document.querySelector<HTMLElement>('.noggin-tree-body-col')!;
    const collabSubrow = bodyCol.querySelector<HTMLElement>('.noggin-tree-collab-subrow');
    expect(collabSubrow).not.toBeNull();
    expect(collabSubrow?.querySelector('[data-collaborator-tab-id="agent:copilot"]')).not.toBeNull();

    const rail = document.querySelector<HTMLElement>('.noggin-tree-toolbar-right.noggin-tree-side-rail')!;
    expect(rail).toHaveAttribute('aria-orientation', 'vertical');
    expect(rail).toHaveAttribute('data-rail', 'right');
    expect(rail.classList.contains('noggin-tree-toolbar-right')).toBe(true);
    // Dedicated 7-state visibility rail sits as a second vertical tab below the tools rail.
    const stateRail = document.querySelector<HTMLElement>('.noggin-state-rail')!;
    expect(stateRail).not.toBeNull();
    expect(rail.nextElementSibling).toBe(stateRail);

    // Preserves the exact top-bar order (without Hide, which lives in the state rail): Skills, View, Search, Settings, More.
    const railButtons = [...rail.querySelectorAll<HTMLButtonElement>(':scope > button')];
    expect(railButtons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Run skill (Narrow Pane)',
      'View: Natural',
      'Search items',
      'Instructions for agents (Narrow Pane)',
      'More actions (Narrow Pane)',
    ]);

    // Clicking Search opens takeover on the top bar while keeping both right tabs mounted.
    const bodyBeforeGrow = document.querySelector<HTMLElement>('.noggin-tree-body')!;
    await user.click(screen.getByRole('button', { name: 'Search items' }));
    expect(topBar.querySelector('.noggin-tree-toolbar-search-takeover')).not.toBeNull();
    expect(document.querySelector('.noggin-tree-toolbar-right.noggin-tree-side-rail')).not.toBeNull();

    // Growing past SIDE_RAIL_CROWN_BREAKPOINT moves tools back to the top row WITHOUT
    // unmounting/remounting `.noggin-tree-body`, leaving only the single state visibility rail on the right.
    rerender(renderAtWidth(520));
    expect(document.querySelector('.noggin-tree-toolbar-right.noggin-tree-side-rail')).toBeNull();
    expect(document.querySelector('.noggin-state-rail')).not.toBeNull();
    expect(document.querySelector('.noggin-tree-body')).toBe(bodyBeforeGrow);
    await noggin.dispose();
  });

  it('drops collaborators to a second row above the side-rail breakpoint when they cannot fit alongside >= 50px of title and the overflow button', async () => {
    const lastActivityAt = new Date().toISOString();
    const presence = new Map(['s1', 's2', 's3', 's4', 's5', 's6', 's7'].map((id) => [`agent:copilot/${id}`, { lastActivityAt }]));
    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        title: 'Noggin Workings',
        collaborators: [
          { id: 'agent:copilot/s1', name: 'skills-2', color: 0 },
          { id: 'agent:copilot/s2', name: 'Canvas stuff', color: 1 },
          { id: 'agent:copilot/s3', name: 'Markdown plans', color: 2 },
          { id: 'agent:copilot/s4', name: 'Orientation view', color: 3 },
          { id: 'agent:copilot/s5', name: 'Workflow runner', color: 4 },
          { id: 'agent:copilot/s6', name: 'Timeline audit', color: 5 },
          { id: 'agent:copilot/s7', name: 'Sync pipeline', color: 6 },
          { id: 'agent:copilot/old1', name: 'Inactive A', color: 5 },
          { id: 'agent:copilot/old2', name: 'Inactive B', color: 6 },
        ],
        items: [],
      },
    });
    const uri = 'file:///C:/repos/noggin/crowded.noggin.yaml';
    const store = createNogginStackStore({
      initial: { panes: [{ uri, expanded: true, weight: 1 }], focusedUri: uri },
    });
    const skills = [{ name: 'status', description: 'Summarize status', scope: 'both' as const, layer: 'builtin' as const }];

    // Mock realistic offsetWidth on toolbar tabs in jsdom so layout solver runs at 460px (>= 440px, non-side-rail).
    const origOffsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() {
        if (this.classList.contains('noggin-tree-toolbar-left--crown')) return 140;
        if (this.classList.contains('noggin-pane-title-text')) return 86;
        if (this.classList.contains('noggin-tree-toolbar-right')) return 220;
        return 0;
      },
    });

    try {
      render(
        <CollaboratorPresenceProvider presence={presence}>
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
              rootWidth={460}
            >
              <div className="noggin-tree-body">Body</div>
            </TreeToolbar>
          )}
        />
        </CollaboratorPresenceProvider>,
      );

      // Above SIDE_RAIL_CROWN_BREAKPOINT: tools stay on top right, NOT on a side rail.
      const topBar = document.querySelector<HTMLElement>('.noggin-tree-toolbar')!;
      expect(topBar.getAttribute('data-rail')).toBeNull();
      expect(topBar.querySelector('.noggin-tree-toolbar-left--crown')).not.toBeNull();
      expect(topBar.querySelector('.noggin-tree-toolbar-right')).not.toBeNull();
      // Collaborators cannot fit alongside >=50px title + right tools + `+2` overflow button,
      // so they drop to `.noggin-tree-collab-subrow` with the overflow menu still intact.
      expect(topBar.querySelector('.noggin-tree-toolbar-middle')).toBeNull();
      const subrow = document.querySelector<HTMLElement>('.noggin-tree-collab-subrow');
      expect(subrow).not.toBeNull();
      expect(subrow?.querySelector('[data-collaborator-overflow="true"]')).not.toBeNull();
    } finally {
      if (origOffsetWidth) {
        Object.defineProperty(HTMLElement.prototype, 'offsetWidth', origOffsetWidth);
      } else {
        delete (HTMLElement.prototype as { offsetWidth?: unknown }).offsetWidth;
      }
      await noggin.dispose();
    }
  });

  it('dynamically promotes and demotes all tools uniformly in priority order across horizontal Tab 3 and the vertical side rail', async () => {
    const allSlots = [
      ...TOOLBAR_TOOL_PRIORITY.map((id) => ({ id, size: 24 })),
      { id: 'pane:copy-uri' as const, size: 24 },
      { id: 'pane:close' as const, size: 24 },
    ];
    const opts = { gap: 4, padding: 14, overflowSize: 24, alwaysShowOverflow: false };

    // Generous budget promotes EVERY tool + pane action onto the bar/rail and hides `⋯` completely.
    const wide = partitionToolbarTools(allSlots, 400, opts);
    expect(wide.visible).toEqual(allSlots.map((s) => s.id));
    expect(wide.overflow).toEqual([]);
    expect(wide.showOverflowButton).toBe(false);

    // Tight budget peels tools off strictly from lowest priority up (pane actions -> autoFold -> ... -> skills).
    // Budget 120: availableForTools = 120 - 14 - 24 = 82; 2 tools = 24 + 4 + 24 + 4 = 56 <= 82; 3 tools = 84 > 82.
    const tight = partitionToolbarTools(allSlots, 120, opts);
    expect(tight.visible).toEqual(['skills', 'view']);
    expect(tight.overflow).toEqual([
      'search', 'titlePrefix', 'instructions', 'expandAll', 'collapseAll', 'wordWrap', 'foldNow', 'autoFold', 'pane:copy-uri', 'pane:close',
    ]);
    expect(tight.showOverflowButton).toBe(true);

    // Live vertical side-rail check: states tab (163px + 6px gap = 169px) is always prioritized
    // over command buttons. At height 270px (available 256px -> tool budget 87px), only
    // skills + view + `⋯` stay on the command tab while search/settings/expandAll/... overflow.
    const noggin = await openMemoryNoggin({ initialDocument: { schemaVersion: 1, title: 'Short Pane', items: [] } });
    const uri = 'file:///C:/repos/noggin/short.noggin.yaml';
    const store = createNogginStackStore({
      initial: { panes: [{ uri, expanded: true, weight: 1 }], focusedUri: uri },
    });
    const skills = [{ name: 'status', description: 'Summarize status', scope: 'both' as const, layer: 'builtin' as const }];
    const onExpandAll = vi.fn();
    const user = userEvent.setup();

    let mockedSlotHeight = 270;
    const origRect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.classList.contains('noggin-tree-side-rail-slot')) {
        return { width: 30, height: mockedSlotHeight, top: 0, left: 0, right: 30, bottom: mockedSlotHeight, x: 0, y: 0, toJSON() {} } as DOMRect;
      }
      return origRect.call(this);
    };

    try {
      const { unmount } = render(
        <NogginPaneStack
          store={store}
          getPaneData={() => ({ uri, noggin, tick: 0, skills })}
          onRunSkill={vi.fn()}
          renderPaneBody={() => (
            <TreeToolbar
              noggin={noggin}
              view="natural"
              onViewChange={() => {}}
              hiddenStates={['archived']}
              onHiddenStatesChange={() => {}}
              autoFold={false}
              onAutoFoldChange={() => {}}
              onFoldDetailsNow={() => {}}
              onExpandAll={onExpandAll}
              onCollapseAll={() => {}}
              search=""
              onSearchChange={() => {}}
              rootWidth={340}
            >
              <div className="noggin-tree-body">Body</div>
            </TreeToolbar>
          )}
        />,
      );

      const rail = document.querySelector<HTMLElement>('.noggin-tree-toolbar-right.noggin-tree-side-rail')!;
      const railButtons = [...rail.querySelectorAll<HTMLButtonElement>(':scope > button')];
      // Budget = 270 - 14 - 169 = 87; padding=10, overflow=22 -> avail=55; skills(22) + sep(5) + gap(2) + view(22) + gap(2) = 53 <= 55.
      expect(railButtons.map((b) => b.getAttribute('aria-label'))).toEqual([
        'Run skill (Short Pane)',
        'View: Natural',
        'More actions (Short Pane)',
      ]);

      await user.click(screen.getByRole('button', { name: 'More actions (Short Pane)' }));
      expect(screen.getByRole('menuitem', { name: 'Search…' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'Instructions for agents' })).toBeInTheDocument();
      await user.click(screen.getByRole('menuitem', { name: 'Expand all' }));
      expect(onExpandAll).toHaveBeenCalledTimes(1);
      unmount();

      // Very short pane (height 180px): states tab takes priority over every command button,
      // collapsing the entire command tab down to just `⋯` instead of expanding the pane.
      mockedSlotHeight = 180;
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
              hiddenStates={['archived']}
              onHiddenStatesChange={() => {}}
              autoFold={false}
              onAutoFoldChange={() => {}}
              onFoldDetailsNow={() => {}}
              onExpandAll={onExpandAll}
              onCollapseAll={() => {}}
              search=""
              onSearchChange={() => {}}
              rootWidth={340}
            >
              <div className="noggin-tree-body">Body</div>
            </TreeToolbar>
          )}
        />,
      );
      const tightRail = document.querySelector<HTMLElement>('.noggin-tree-toolbar-right.noggin-tree-side-rail')!;
      expect([...tightRail.querySelectorAll<HTMLButtonElement>(':scope > button')].map((b) => b.getAttribute('aria-label'))).toEqual([
        'More actions (Short Pane)',
      ]);
    } finally {
      HTMLElement.prototype.getBoundingClientRect = origRect;
      await noggin.dispose();
    }

    // Tall vertical rail: every tool + Copy URI (without Close/Close others) fits directly on the rail
    // with group separators after Skills, Settings, Collapse all, and Automatically fold; `⋯` is omitted.
    const tallNoggin = await openMemoryNoggin({ initialDocument: { schemaVersion: 1, title: 'Tall Pane', items: [] } });
    const tallUri = 'file:///C:/repos/noggin/tall.noggin.yaml';
    const tallStore = createNogginStackStore({
      initial: { panes: [{ uri: tallUri, expanded: true, weight: 1 }], focusedUri: tallUri },
    });
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.classList.contains('noggin-tree-side-rail-slot')) {
        return { width: 30, height: 500, top: 0, left: 0, right: 30, bottom: 500, x: 0, y: 0, toJSON() {} } as DOMRect;
      }
      return origRect.call(this);
    };
    try {
      const { container: tallContainer } = render(
        <NogginPaneStack
          store={tallStore}
          getPaneData={() => ({ uri: tallUri, noggin: tallNoggin, tick: 0, skills })}
          onRunSkill={vi.fn()}
          renderPaneBody={() => (
            <TreeToolbar
              noggin={tallNoggin}
              view="natural"
              onViewChange={() => {}}
              hiddenStates={['archived']}
              onHiddenStatesChange={() => {}}
              autoFold={false}
              onAutoFoldChange={() => {}}
              onFoldDetailsNow={() => {}}
              onExpandAll={() => {}}
              onCollapseAll={() => {}}
              wordWrap={false}
              onWordWrapChange={() => {}}
              search=""
              onSearchChange={() => {}}
              rootWidth={340}
            >
              <div className="noggin-tree-body">Body</div>
            </TreeToolbar>
          )}
        />,
      );
      const tallRail = tallContainer.querySelector<HTMLElement>('.noggin-tree-side-rail')!;
      const tallSequence = [...tallRail.children].map((el) => (
        el.classList.contains('noggin-tree-tool-sep') ? '|' : el.getAttribute('aria-label')
      ));
      expect(tallSequence).toEqual([
        'Run skill (Tall Pane)',
        '|',
        'View: Natural',
        'Search items',
        'Instructions for agents (Tall Pane)',
        '|',
        'Expand all',
        'Collapse all',
        '|',
        'Word wrap',
        '|',
        'Fold now',
        'Automatically fold',
        '|',
        'Copy URI',
      ]);
      expect(tallRail.querySelector('.noggin-tree-more-btn')).toBeNull();
    } finally {
      HTMLElement.prototype.getBoundingClientRect = origRect;
      await tallNoggin.dispose();
    }
  });
});

describe('NogginOpenDialog, NogginNewDialog & NogginEmptyLauncher', () => {
  it('renders a flat tab-free list with From disk… and expandable From URL… (with GitHub blob rewrite)', async () => {
    const onOpenLocation = vi.fn();
    const onOpenChange = vi.fn();
    const onBrowseOsFile = vi.fn(async () => 'file:///C:/tmp/picked.yaml');
    const user = userEvent.setup();

    render(
      <NogginOpenDialog
        open={true}
        onOpenChange={onOpenChange}
        workspacePath={'C:\\repos\\noggin'}
        workspaceNoggins={[
          { uri: 'file:///C:/repos/noggin/.noggin.yaml', title: 'Noggin', itemsDone: 1, itemsTotal: 2 },
          { uri: 'file:///C:/repos/noggin/release.noggin.yaml', title: 'Release', itemsDone: 0, itemsTotal: 3 },
        ]}
        openUris={['file:///C:/repos/noggin/.noggin.yaml', 'https://example.com/open.yaml']}
        recents={[
          'file:///C:/repos/noggin/.noggin.yaml',
          'file:///C:/Users/me/.noggin.yaml',
          'https://example.com/open.yaml',
          'https://example.com/recent.yaml',
        ]}
        metadataByUri={{
          'file:///C:/repos/noggin/.noggin.yaml': { title: 'Noggin' },
          'file:///C:/Users/me/.noggin.yaml': { title: 'Personal' },
          'https://example.com/open.yaml': { title: 'Open URL' },
          'https://example.com/recent.yaml': { title: 'Recent URL' },
        }}
        onOpenLocation={onOpenLocation}
        onBrowseOsFile={onBrowseOsFile}
      />,
    );

    // Zero tabs and no search box; already-open noggins are excluded.
    expect(screen.queryByRole('navigation', { name: 'Sources' })).not.toBeInTheDocument();
    expect(screen.queryByText('Noggin')).not.toBeInTheDocument();
    expect(screen.queryByText('Open URL')).not.toBeInTheDocument();
    expect(screen.getByText('Release')).toBeInTheDocument();
    expect(screen.getByText('Personal')).toBeInTheDocument();
    expect(screen.getByText('Recent URL')).toBeInTheDocument();

    // From URL… expands the inline URL input and rewrites GitHub blob -> raw URL.
    expect(screen.queryByLabelText('YAML URL')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /From URL…/ }));
    const urlField = screen.getByLabelText('YAML URL');
    fireEvent.change(urlField, {
      target: { value: 'https://github.com/dornstein/noggin/blob/main/examples/sample.yaml' },
    });
    expect(screen.getByText('https://raw.githubusercontent.com/dornstein/noggin/main/examples/sample.yaml')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(onOpenLocation).toHaveBeenCalledWith(
      'https://raw.githubusercontent.com/dornstein/noggin/main/examples/sample.yaml',
      { signal: expect.any(AbortSignal) },
    );
  });

  it('shows what could not be opened on the row that was clicked, and closes once it opens', async () => {
    const onOpenLocation = vi.fn(async () => {}).mockRejectedValueOnce(new Error('File is locked'));
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    render(
      <NogginOpenDialog
        open={true}
        onOpenChange={onOpenChange}
        workspacePath={'C:\\repos\\noggin'}
        workspaceNoggins={[
          { uri: 'file:///C:/repos/noggin/.noggin.yaml', title: 'Noggin' },
          { uri: 'file:///C:/repos/noggin/release.noggin.yaml', title: 'Release' },
        ]}
        openUris={[]}
        recents={[]}
        metadataByUri={{}}
        onOpenLocation={onOpenLocation}
      />,
    );
    await user.click(screen.getByText('Release'));
    const failed = await screen.findByRole('button', { name: 'Opening the noggin failed' });
    expect(failed.parentElement).toHaveTextContent('Release');
    expect(onOpenChange).not.toHaveBeenCalled();
    await user.click(failed);
    expect(screen.getByText('File is locked')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('does not create a noggin twice when only opening it failed', async () => {
    const onCreateInWorkspace = vi.fn(async () => 'file:///C:/repos/noggin/plan.noggin.yaml');
    const onOpenLocation = vi.fn(async () => {}).mockRejectedValueOnce(new Error('File is locked'));
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    render(
      <NogginNewDialog
        open={true}
        onOpenChange={onOpenChange}
        workspacePath={'C:\\repos\\noggin'}
        onOpenLocation={onOpenLocation}
        onCreateInWorkspace={onCreateInWorkspace}
      />,
    );
    await user.type(screen.getByLabelText('Name'), 'Plan{Enter}');
    const create = screen.getByRole('button', { name: 'Create in workspace' });
    await waitFor(() => expect(create).toHaveAttribute('title', 'Creating the noggin failed'));
    await user.click(create);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onOpenLocation).toHaveBeenCalledTimes(2);
    expect(onCreateInWorkspace).toHaveBeenCalledTimes(1);
  });

  it('warns on existing workspace filename and offers Save elsewhere… / Create in workspace in NogginNewDialog', async () => {
    const onOpenLocation = vi.fn();
    const onOpenChange = vi.fn();
    const onCreateInWorkspace = vi.fn(async () => 'file:///C:/repos/noggin/release-prep.noggin.yaml');
    const onCreateChooseFolder = vi.fn(async () => 'file:///C:/other/.noggin.yaml');
    const user = userEvent.setup();

    render(
      <NogginNewDialog
        open={true}
        onOpenChange={onOpenChange}
        workspacePath={'C:\\repos\\noggin'}
        workspaceNoggins={[
          { uri: 'file:///C:/repos/noggin/.noggin.yaml', title: 'Noggin' },
        ]}
        onOpenLocation={onOpenLocation}
        onCreateInWorkspace={onCreateInWorkspace}
        onCreateChooseFolder={onCreateChooseFolder}
      />,
    );

    // Blank name collides with existing .noggin.yaml -> warns and disables Create in workspace, while Save elsewhere… stays enabled.
    const createWsBtn = screen.getByRole('button', { name: /Create in workspace/i });
    const saveElsewhereBtn = screen.getByRole('button', { name: /Save elsewhere…/i });
    expect(screen.getByText(/\.noggin\.yaml already exists/i)).toBeInTheDocument();
    expect(createWsBtn).toBeDisabled();
    expect(saveElsewhereBtn).toBeEnabled();

    // Typing a new name clears the warning and enables Create in workspace.
    const nameInput = screen.getByLabelText('Name');
    fireEvent.change(nameInput, { target: { value: 'Release prep' } });
    expect(screen.getByText('C:\\repos\\noggin\\release-prep.noggin.yaml')).toBeInTheDocument();
    expect(createWsBtn).toBeEnabled();

    await user.click(createWsBtn);
    expect(onCreateInWorkspace).toHaveBeenCalledWith({
      title: 'Release prep',
      filename: 'release-prep.noggin.yaml',
    }, { signal: expect.any(AbortSignal) });
    expect(onOpenLocation).toHaveBeenCalledWith('file:///C:/repos/noggin/release-prep.noggin.yaml', { signal: expect.any(AbortSignal) });
  });

  it('renders NogginEmptyLauncher with the shared O1 layout and hides Workspace when unattached', async () => {
    const onOpenLocation = vi.fn();
    const user = userEvent.setup();
    render(
      <NogginEmptyLauncher
        workspacePath={null}
        recents={[{ uri: 'file:///C:/Users/me/.noggin.yaml', title: 'Personal' }]}
        onOpenLocation={onOpenLocation}
        onBrowseOsFile={async () => null}
      />,
    );
    expect(screen.queryByText('Workspace')).not.toBeInTheDocument();
    expect(screen.getByText('Recent')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /From disk…/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /From URL…/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Personal/ }));
    expect(onOpenLocation).toHaveBeenCalledWith('file:///C:/Users/me/.noggin.yaml', { signal: expect.any(AbortSignal) });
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
        <NogginStackBar onOpen={vi.fn()} workspacePath={'C:\\repos\\noggin'} workspaceTransitionKey={0} />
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
        <NogginStackBar onOpen={vi.fn()} workspacePath={'C:\\repos\\noggin'} workspaceTransitionKey={1} />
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

  it('renders single-active-noggin mode with top-rail switcher, left 1-click Views island + unified hover flyout, right Tools & States islands, and bottom Collaborators dock', async () => {
    const user = userEvent.setup();
    const alpha = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        title: 'Alpha Plan',
        collaborators: [
          { id: 'user', color: 0 },
        ],
        items: [],
      },
    });
    const beta = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        title: 'Beta Plan',
        items: [],
      },
    });
    const uriA = 'file:///C:/repos/noggin/.noggin.yaml';
    const uriB = 'file:///C:/repos/noggin/beta.noggin.yaml';
    const store = createNogginStackStore({
      initial: {
        panes: [
          { uri: uriA, expanded: true, weight: 1 },
          { uri: uriB, expanded: false, weight: 1 },
        ],
        focusedUri: uriA,
      },
    });
    const onNew = vi.fn();
    const onOpen = vi.fn();

    function SingleHost() {
      const [, force] = useState(0);
      const [view, setView] = useState<'orient' | 'natural' | 'flow' | 'timeline'>('natural');
      const [hiddenStates, setHiddenStates] = useState<Array<'archived' | 'done' | 'done:branch'>>(['archived']);
      const [peeked, setPeeked] = useState<string | null>(null);
      const [search, setSearch] = useState('');
      useEffect(() => store.onDidChange(() => force((n) => n + 1)).dispose, []);
      const dataByUri: Record<string, NogginPaneData> = {
        [uriA]: { uri: uriA, noggin: alpha, tick: 0, title: 'Alpha Plan', itemsDone: 1, itemsTotal: 2 },
        [uriB]: { uri: uriB, noggin: beta, tick: 0, title: 'Beta Plan', itemsDone: 0, itemsTotal: 3 },
      };
      return (
        <div data-peeked={peeked ?? ''}>
          <NogginStackBar
            onNew={onNew}
            onOpen={onOpen}
            openNoggins={store.panes.map((p) => {
              const d = dataByUri[p.uri]!;
              return { uri: p.uri, title: d.title, itemsDone: d.itemsDone, itemsTotal: d.itemsTotal };
            })}
            activeUri={store.focusedUri}
            onSelectNoggin={(uri) => store.setFocused(uri)}
            onCloseNoggin={(uri) => store.close(uri)}
            labelWorkspacePath={'C:\\repos\\noggin'}
            workspacePath={null}
          />
          <NogginPaneStack
            mode="single"
            store={store}
            workspacePath={'C:\\repos\\noggin'}
            getPaneData={(uri) => dataByUri[uri]!}
            renderPaneBody={(pane) => (
              <TreeToolbar
                noggin={pane.noggin}
                view={view}
                onViewChange={setView}
                hiddenStates={hiddenStates}
                onHiddenStatesChange={(next) => setHiddenStates(next as Array<'archived' | 'done' | 'done:branch'>)}
                stateCounts={{
                  draft: { itemCount: 0, branchCount: 0 },
                  ready: { itemCount: 2, branchCount: 2 },
                  in_progress: { itemCount: 1, branchCount: 1 },
                  done: { itemCount: 4, branchCount: 5 },
                  paused: { itemCount: 0, branchCount: 0 },
                  waiting: { itemCount: 0, branchCount: 0 },
                  archived: { itemCount: 1, branchCount: 1 },
                }}
                onPeekStateChange={(st) => setPeeked(st)}
                search={search}
                onSearchChange={setSearch}
              >
                <div className="noggin-tree-body">Body: {pane.title} ({view})</div>
              </TreeToolbar>
            )}
            emptyState={<div>Empty launcher</div>}
          />
        </div>
      );
    }

    const { container } = render(<SingleHost />);

    // Only the active noggin renders in the main area with twin side islands + bottom collaborator dock (no top toolbar bar or pane header).
    expect(screen.getByText('Body: Alpha Plan (natural)')).toBeInTheDocument();
    expect(screen.queryByText(/Body: Beta Plan/)).toBeNull();
    expect(container.querySelectorAll('.noggin-stack-pane')).toHaveLength(1);
    expect(container.querySelector('.noggin-stack-pane-header')).toBeNull();
    expect(container.querySelector('.noggin-tree-toolbar')).toBeNull();
    expect(container.querySelector('.noggin-studio-stage')).not.toBeNull();
    const toolsPalette = container.querySelector<HTMLElement>('.noggin-tools-island')!;
    const statesPalette = container.querySelector<HTMLElement>('.noggin-state-rail--island')!;
    expect(toolsPalette).not.toBeNull();
    expect(statesPalette).not.toBeNull();
    expect(container.querySelector('.noggin-studio-collab-dock')).not.toBeNull();

    // Top of the view displays the active view's name and description.
    const viewHeader = container.querySelector<HTMLElement>('.noggin-view-header')!;
    expect(viewHeader).not.toBeNull();
    expect(within(viewHeader).getByText('Natural')).toBeInTheDocument();
    expect(within(viewHeader).getByText('Items in tree hierarchy')).toBeInTheDocument();

    // Left Views palette exposes all views for 1-click switching and expands in-place on hover (no separate popover).
    const viewsGroup = screen.getByRole('radiogroup', { name: 'Views' });
    const viewRadios = within(viewsGroup).getAllByRole('radio');
    expect(viewRadios.map((el) => el.getAttribute('aria-label'))).toEqual([
      'Orient', 'Natural', 'Flow', 'Pulse',
    ]);
    expect(within(viewsGroup).getByRole('radio', { name: 'Natural' })).toHaveAttribute('aria-checked', 'true');
    expect(viewsGroup).not.toHaveAttribute('data-expanded');

    fireEvent.mouseEnter(viewsGroup);
    await waitFor(() => expect(viewsGroup).toHaveAttribute('data-expanded', 'true'));
    expect(document.querySelector('[data-view-flyout="true"]')).toBeNull();
    expect(within(viewsGroup).getByText('Items in tree hierarchy')).toBeInTheDocument();
    expect(within(viewsGroup).getByText('Group items by state')).toBeInTheDocument();

    // Right Tools palette expands in-place on hover, showing inline labels beside its right-pinned icons.
    expect(toolsPalette).not.toHaveAttribute('data-expanded');
    fireEvent.mouseEnter(toolsPalette);
    await waitFor(() => expect(toolsPalette).toHaveAttribute('data-expanded', 'true'));
    expect(within(toolsPalette).getByText('Search')).toBeInTheDocument();
    expect(within(toolsPalette).getByText('Instructions')).toBeInTheDocument();
    fireEvent.mouseLeave(toolsPalette);
    await waitFor(() => expect(toolsPalette).not.toHaveAttribute('data-expanded'));

    // Right States palette expands in-place on hover into compact 1-click Show/Hide rows
    // (no separate flyout popover or 3-way switch) plus eye hover-to-peek when hidden.
    expect(statesPalette).not.toHaveAttribute('data-expanded');
    fireEvent.mouseEnter(statesPalette);
    await waitFor(() => expect(statesPalette).toHaveAttribute('data-expanded', 'true'));
    expect(document.querySelector('.noggin-state-flyout')).toBeNull();
    const doneRow = statesPalette.querySelector<HTMLElement>('[data-state-row="done"]')!;
    expect(doneRow).toHaveTextContent('Done');
    expect(doneRow).toHaveTextContent('4');
    await user.click(within(doneRow).getByRole('button', { name: 'Hide done items (4)' }));
    expect(doneRow).toHaveAttribute('data-hide-mode', 'hide');
    const peekBtn = within(doneRow).getByRole('button', { name: 'Hover to peek done' });
    fireEvent.mouseEnter(peekBtn);
    expect(container.firstElementChild).toHaveAttribute('data-peeked', 'done');
    fireEvent.mouseLeave(statesPalette);
    await waitFor(() => expect(statesPalette).not.toHaveAttribute('data-expanded'));
    expect(container.firstElementChild).toHaveAttribute('data-peeked', '');

    // Clicking Orient while hovering keeps the Views palette smoothly open (stay-open-on-hover rule),
    // updates the top view header, hides the State Filters palette, and collapses only once the pointer leaves.
    await user.click(within(viewsGroup).getByRole('radio', { name: 'Orient' }));
    expect(screen.getByText('Body: Alpha Plan (orient)')).toBeInTheDocument();
    expect(within(viewHeader).getByText('Orient')).toBeInTheDocument();
    expect(within(viewHeader).getByRole('button', { name: 'Streams' })).toBeInTheDocument();
    expect(viewHeader.querySelector('.noggin-view-header-desc')).toHaveTextContent('Streams of active, next, waiting, and paused work');
    expect(within(viewsGroup).getByText('Streams of active, next, waiting, and paused work')).toBeInTheDocument();
    expect(viewsGroup).toHaveAttribute('data-expanded', 'true');
    expect(container.querySelector('.noggin-state-rail--island')).toBeNull();
    fireEvent.mouseLeave(viewsGroup);
    await waitFor(() => expect(viewsGroup).not.toHaveAttribute('data-expanded'));

    // Clicking Search in the right Tools island opens the center search bar cleanly.
    await user.click(screen.getByRole('button', { name: 'Search items' }));
    const searchInput = screen.getByRole('searchbox', { name: 'Search items' });
    expect(searchInput).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('searchbox', { name: 'Search items' })).toBeNull();

    // Top rail shows the active noggin switcher trigger and a direct close button (no standalone New/Open buttons).
    expect(screen.queryByRole('button', { name: 'New' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
    const trigger = screen.getByRole('button', { name: 'Active noggin: Alpha Plan' });
    expect(trigger).toHaveTextContent('Alpha Plan');
    expect(screen.getByRole('button', { name: 'Close Alpha Plan' })).toBeInTheDocument();

    // Opening the switcher dropdown lists open noggins, a separator, and New/Open menu items.
    await user.click(trigger);
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: /Alpha Plan/ })).toHaveAttribute('aria-current', 'true');
    const betaItem = within(menu).getByRole('menuitem', { name: /Beta Plan/ });
    expect(within(menu).getByRole('separator')).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'New noggin…' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Open noggin…' })).toBeInTheDocument();

    // Selecting Beta Plan switches the active noggin in the main area (and omits the bottom dock when empty of collaborators).
    await user.click(betaItem);
    expect(screen.getByText('Body: Beta Plan (orient)')).toBeInTheDocument();
    expect(screen.queryByText(/Body: Alpha Plan/)).toBeNull();
    expect(container.querySelector('.noggin-studio-collab-dock')).toBeNull();
    expect(screen.getByRole('button', { name: 'Active noggin: Beta Plan' })).toBeInTheDocument();

    // Closing Alpha Plan via its hover-close `×` inside the dropdown keeps Beta Plan active.
    await user.click(screen.getByRole('button', { name: 'Active noggin: Beta Plan' }));
    const menu2 = await screen.findByRole('menu');
    await user.click(within(menu2).getByRole('button', { name: 'Close Alpha Plan' }));
    expect(store.panes.map((p) => p.uri)).toEqual([uriB]);
    expect(screen.getByText('Body: Beta Plan (orient)')).toBeInTheDocument();

    // Clicking New noggin… from the dropdown triggers onNew.
    await user.click(within(menu2).getByRole('menuitem', { name: 'New noggin…' }));
    expect(onNew).toHaveBeenCalledTimes(1);

    // Direct close `×` in the top rail closes Beta Plan and shows the empty launcher + placeholder trigger.
    await user.click(screen.getByRole('button', { name: 'Close Beta Plan' }));
    expect(screen.getByText('Empty launcher')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Noggin menu' })).toHaveTextContent('No open noggin');

    await alpha.dispose();
    await beta.dispose();
  });

  it('opens an edge palette only once the pointer rests on it', () => {
    const { container } = render(<GlobalSettingsPalette onNew={() => {}} />);
    const palette = container.querySelector<HTMLElement>('.noggin-palette')!;
    const expanded = () => palette.hasAttribute('data-expanded');
    const enter = () => {
      fireEvent.pointerEnter(palette, { clientX: 0, clientY: 0 });
      fireEvent.mouseEnter(palette);
    };
    const leave = () => {
      fireEvent.pointerLeave(palette);
      fireEvent.mouseLeave(palette);
    };
    const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

    vi.useFakeTimers();
    try {
      // Passing over it.
      enter();
      advance(HOVER_OPEN_DELAY_MS - 100);
      leave();
      advance(HOVER_OPEN_DELAY_MS * 2);
      expect(expanded()).toBe(false);

      // Still moving restarts the wait.
      enter();
      advance(HOVER_OPEN_DELAY_MS - 100);
      fireEvent.pointerMove(palette, { clientX: 20, clientY: 0 });
      advance(HOVER_OPEN_DELAY_MS - 100);
      expect(expanded()).toBe(false);
      advance(100);
      expect(expanded()).toBe(true);
      leave();
      advance(1000);
      expect(expanded()).toBe(false);

      // Clicking an icon before it opens leaves it closed.
      enter();
      fireEvent.pointerDown(palette);
      advance(HOVER_OPEN_DELAY_MS * 2);
      expect(expanded()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the Views palette mounted and smoothly expanded while clicking across views inside NogginTree', async () => {
    const user = userEvent.setup();
    const noggin = await openMemoryNoggin({
      initialDocument: {
        schemaVersion: 1,
        title: 'Live Noggin',
        items: [
          {
            key: 'k1',
            parentKey: null,
            title: 'Active task',
            status: 'in_progress',
            createdAt: '2026-01-01T00:00:00Z',
            history: [],
          },
        ],
      },
    });
    const uri = 'file:///C:/repos/noggin/live.noggin.yaml';
    const stackStore = createNogginStackStore({
      initial: { panes: [{ uri, expanded: true, weight: 1 }], focusedUri: uri },
    });
    const settingsStore = createBrowserSettingsStore({ storage: memoryStorage() });
    const actions = createNogginActions(noggin);
    const nodes = projectTree(noggin);

    try {
      render(
        <NogginSettingsProvider store={settingsStore}>
          <NogginPaneStack
            mode="single"
            store={stackStore}
            getPaneData={() => ({ uri, noggin, tick: 0, title: 'Live Noggin' })}
            renderPaneBody={() => (
              <NogginTree
                fileId={uri}
                nodes={nodes}
                actions={actions}
                onSelect={() => {}}
                listWidth={640}
                listHeight={400}
              />
            )}
          />
        </NogginSettingsProvider>,
      );

      const viewsGroup = screen.getByRole('radiogroup', { name: 'Views' });
      fireEvent.mouseEnter(viewsGroup);
      await waitFor(() => expect(viewsGroup).toHaveAttribute('data-expanded', 'true'));

      // Switching across InteractiveTree views (Natural, Flow, Pulse) and non-InteractiveTree
      // views must NEVER unmount or collapse the hovered Views palette.
      for (const nextView of ['Orient', 'Natural', 'Flow', 'Pulse', 'Orient'] as const) {
        await user.click(within(viewsGroup).getByRole('radio', { name: nextView }));
        expect(screen.getByRole('radiogroup', { name: 'Views' })).toBe(viewsGroup);
        expect(viewsGroup).toHaveAttribute('data-expanded', 'true');
        expect(within(viewsGroup).getByRole('radio', { name: nextView })).toHaveAttribute('aria-checked', 'true');
      }

      // Leaving the palette collapses it cleanly.
      fireEvent.mouseLeave(viewsGroup);
      await waitFor(() => expect(viewsGroup).not.toHaveAttribute('data-expanded'));
    } finally {
      await noggin.dispose();
    }
  });

  it('narrows every view to one collaborator\'s items from the switch beside the view name', async () => {
    const user = userEvent.setup();
    const me = 'agent:copilot/me';
    const noggin = await openMemoryNoggin({ label: 'scope-switch-test' });
    const parent = (await noggin.add({ by: 'user', title: 'Parent task' })).targetKey!;
    const mine = (await noggin.add({ by: me, title: 'My task', placement: { kind: 'into', anchor: parent } })).targetKey!;
    await noggin.edit({ by: me, key: mine, status: 'in_progress' });
    await noggin.add({ by: 'user', title: 'Child task', placement: { kind: 'into', anchor: mine } });
    await noggin.add({ by: 'user', title: 'Sibling task', placement: { kind: 'into', anchor: parent } });
    const carded = (await noggin.add({ by: 'user', title: 'Carded task' })).targetKey!;
    const theirs = (await noggin.add({ by: 'agent:copilot/other', title: 'Their task' })).targetKey!;
    await noggin.edit({ by: 'agent:copilot/other', key: theirs, status: 'in_progress' });
    const uri = noggin.location;
    const now = new Date().toISOString();
    const stackStore = createNogginStackStore({
      initial: { panes: [{ uri, expanded: true, weight: 1 }], focusedUri: uri },
    });
    const settingsStore = createBrowserSettingsStore({ storage: memoryStorage() });
    const actions = createNogginActions(noggin);
    const nodes = projectTree(noggin);
    const ui = (connected: string | null) => (
      <NogginSettingsProvider store={settingsStore}>
        <CollaboratorPresenceProvider presence={null} connectedSession={connected ? { collaboratorId: connected } : null}>
          <NogginNotificationsProvider
            notifications={[{
              id: 'card-1',
              seq: 1,
              nogginUri: uri,
              itemKey: carded,
              collaboratorId: me,
              summary: 'Waiting on you',
              choices: [],
              allowReply: false,
              createdAt: now,
              updatedAt: now,
            }]}
          >
            <NogginPaneStack
              mode="single"
              store={stackStore}
              getPaneData={() => ({ uri, noggin, tick: 0, title: 'Scoped' })}
              renderPaneBody={() => (
                <NogginTree fileId={uri} nodes={nodes} actions={actions} onSelect={() => {}} listWidth={640} listHeight={400} />
              )}
            />
          </NogginNotificationsProvider>
        </CollaboratorPresenceProvider>
      </NogginSettingsProvider>
    );
    const shown = () => ['Parent task', 'My task', 'Child task', 'Sibling task', 'Carded task', 'Their task']
      .filter((title) => screen.queryAllByText(title, { selector: '.noggin-tree-body-col *, .noggin-studio-center *' }).length > 0);
    const openView = (name: string) => user.click(within(screen.getByRole('radiogroup', { name: 'Views' })).getByRole('radio', { name }));

    const { rerender } = render(ui(me));
    try {
      const scope = within(screen.getByRole('group', { name: 'Whose items to show' }));
      await openView('Natural');
      expect(shown()).toEqual(['Parent task', 'My task', 'Child task', 'Sibling task', 'Carded task', 'Their task']);

      // Its own branch with the parent for context, and the item its card is on.
      await user.click(scope.getByRole('button', { name: 'This chat' }));
      expect(shown()).toEqual(['Parent task', 'My task', 'Child task', 'Carded task']);
      for (const view of ['Orient', 'Flow', 'Pulse']) {
        await openView(view);
        expect(shown(), view).toContain('My task');
        expect(shown(), view).not.toContain('Their task');
        expect(shown(), view).not.toContain('Sibling task');
      }

      await openView('Natural');
      await user.click(scope.getByRole('button', { name: 'Choose a person or chat' }));
      await user.click(screen.getByRole('menuitemradio', { name: /other/ }));
      expect(shown()).toEqual(['Their task']);
      expect(scope.queryByRole('button', { name: 'This chat' })).toBeNull();

      await user.click(scope.getByRole('button', { name: 'Everything' }));
      expect(shown()).toHaveLength(6);

      // "This chat" follows the panel's chat, and means everything without one.
      await user.click(scope.getByRole('button', { name: 'This chat' }));
      rerender(ui('agent:copilot/other'));
      expect(shown()).toEqual(['Their task']);
      rerender(ui(null));
      expect(shown()).toHaveLength(6);
      expect(scope.queryByRole('button', { name: 'This chat' })).toBeNull();
    } finally {
      await noggin.dispose();
    }
  }, 15_000);

  it('says which chat "This chat" is, in the switch and its menu', async () => {
    const user = userEvent.setup();
    const me = 'agent:copilot/me';
    const noggin = await openMemoryNoggin({ label: 'scope-switch-name-test' });
    await noggin.add({ by: me, byName: 'Plan the party', title: 'My task' });
    await noggin.add({ by: 'agent:copilot/other', byName: 'Book the venue', title: 'Their task' });
    await noggin.setCollaboratorAppearance({ id: me, color: 2 });
    const ui = (connected: { collaboratorId: string; title?: string }) => (
      <CollaboratorPresenceProvider presence={null} connectedSession={connected}>
        <NogginTree
          fileId={noggin.location}
          nodes={projectTree(noggin)}
          actions={createNogginActions(noggin)}
          onSelect={() => {}}
          listWidth={640}
          listHeight={400}
        />
      </CollaboratorPresenceProvider>
    );
    const { rerender } = render(ui({ collaboratorId: me }));
    try {
      const group = screen.getByRole('group', { name: 'Whose items to show' });
      const scope = within(group);
      const thisChat = scope.getByRole('button', { name: 'This chat: Plan the party' });
      expect(thisChat.querySelector('.noggin-avatar-icon')).toHaveStyle({ color: 'var(--noggin-agent-3-fg)' });
      expect(thisChat.closest<HTMLElement>('[data-has-color="true"]')?.style.getPropertyValue('--noggin-chip-color')).toBe('var(--noggin-agent-3-fg)');

      await user.click(scope.getByRole('button', { name: 'Choose a person or chat' }));
      expect(screen.getByRole('menuitemradio', { name: 'This chat: Plan the party' })).toHaveTextContent('This chatPlan the party');
      await user.click(screen.getByRole('menuitemradio', { name: 'Book the venue' }));
      expect(scope.getByRole('button', { name: 'Book the venue' })).toBeInTheDocument();
      expect(group).not.toHaveTextContent('This chat');

      // A chat that isn't in the noggin yet goes by the title the app gives it.
      await user.click(scope.getByRole('button', { name: 'Everything' }));
      rerender(ui({ collaboratorId: 'agent:copilot/new', title: 'Order the cake' }));
      expect(scope.getByRole('button', { name: 'This chat: Order the cake' })).toBeInTheDocument();
    } finally {
      await noggin.dispose();
    }
  });

  it("renames the chat the switch shows, whose menu opens only from its arrow, but not from the menu", async () => {
    const user = userEvent.setup();
    const me = 'agent:copilot/me';
    const theirs = 'agent:copilot/other';
    const noggin = await openMemoryNoggin({ label: 'scope-switch-rename-test' });
    await noggin.add({ by: me, byName: 'Plan the party', title: 'My task' });
    await noggin.add({ by: theirs, byName: 'Book the venue', title: 'Their task' });
    const onRenameChat = vi.fn(async (_id: string, _name: string) => {});
    render(
      <CollaboratorPresenceProvider
        presence={null}
        connectedSession={{ collaboratorId: me }}
        sessions={new Map([[theirs, { isMain: false }]])}
        onRenameChat={(id, name) => onRenameChat(id, name)}
      >
        <NogginTree
          fileId={noggin.location}
          nodes={projectTree(noggin)}
          actions={createNogginActions(noggin)}
          onSelect={() => {}}
          listWidth={640}
          listHeight={400}
        />
      </CollaboratorPresenceProvider>,
    );
    try {
      const scope = within(screen.getByRole('group', { name: 'Whose items to show' }));
      const field = () => screen.queryByRole('textbox', { name: 'Chat name' });
      await user.dblClick(scope.getByText('Plan the party'));
      await user.keyboard('Throw the party{Enter}');
      expect(onRenameChat).toHaveBeenLastCalledWith(me, 'Throw the party');

      await user.click(scope.getByRole('button', { name: 'Choose a person or chat' }));
      const row = screen.getByRole('menuitemradio', { name: 'Book the venue' });
      await user.dblClick(within(row).getByText('Book the venue'));
      expect(field()).toBeNull();

      await user.dblClick(scope.getByRole('button', { name: 'Book the venue', pressed: true }));
      expect(screen.queryByRole('menu')).toBeNull();
      await user.keyboard('Book the band{Enter}');
      expect(onRenameChat).toHaveBeenLastCalledWith(theirs, 'Book the band');
    } finally {
      await noggin.dispose();
    }
  });

  it("opens the shown chat's card on hovering the switch, and keeps it out of the menu's way", async () => {
    const user = userEvent.setup();
    const me = 'agent:copilot/me';
    const noggin = await openMemoryNoggin({ label: 'scope-switch-card-test' });
    await noggin.add({ by: me, byName: 'Plan the party', title: 'My task' });
    await noggin.add({ by: 'agent:copilot/other', byName: 'Book the venue', title: 'Their task' });
    const card = () => document.querySelector<HTMLElement>('.noggin-collab-card');
    const waitOutDwell = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, HOVER_OPEN_DELAY_MS + 100); }));
    render(
      <CollaboratorPresenceProvider presence={null} connectedSession={{ collaboratorId: me }}>
        <NogginTree
          fileId={noggin.location}
          nodes={projectTree(noggin)}
          actions={createNogginActions(noggin)}
          onSelect={() => {}}
          listWidth={640}
          listHeight={400}
        />
      </CollaboratorPresenceProvider>,
    );
    try {
      const scope = within(screen.getByRole('group', { name: 'Whose items to show' }));
      await user.hover(scope.getByRole('button', { name: 'This chat: Plan the party' }));
      await waitOutDwell();
      expect(card()).toHaveTextContent('My task');

      await user.click(scope.getByRole('button', { name: 'Choose a person or chat' }));
      expect(card()).toBeNull();
      const theirs = screen.getByRole('menuitemradio', { name: 'Book the venue' });
      await user.hover(theirs);
      await waitOutDwell();
      expect(card()).toBeNull();

      // Picking returns focus to the switch, which isn't a reason to open the card.
      await user.click(theirs);
      await waitOutDwell();
      expect(card()).toBeNull();

      await user.hover(scope.getByRole('button', { name: 'Book the venue' }));
      await waitOutDwell();
      expect(card()).toHaveTextContent('Their task');
    } finally {
      await noggin.dispose();
    }
  });

  it('builds smooth curved connector paths for both adjacent and lower view icons', () => {
    // Top view (Orient): small vertical offset produces a smooth cubic S-curve.
    expect(buildViewConnectorPath(37.5, 30, 51, 21)).toBe('M 37.5 30 C 44.5 30 44.5 21 51 21');
    // Lower view (Natural): rounded quadratic-curve elbow centered inside the left gutter.
    expect(buildViewConnectorPath(37.5, 62, 51, 21)).toBe('M 37.5 62 L 39 62 Q 44.5 62 44.5 56.5 L 44.5 26.5 Q 44.5 21 50 21 L 51 21');
    // Degenerate zero-gap returns null.
    expect(buildViewConnectorPath(40, 30, 41, 21)).toBeNull();
  });
});
