import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import type { Noggin } from '@noggin/engine';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { NogginTree } from '../NogginTree';
import { NogginSettingsProvider } from '../settings';
import { projectTree } from '../treeOps';
import { mockActions } from './helpers/mockActions';

const location = 'memory://orient-view';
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
    clear: () => { values.clear(); },
    key: (index) => Array.from(values.keys())[index] ?? null,
    get length() { return values.size; },
  };
  return createBrowserSettingsStore({ storage });
}

async function setup(initialView = 'orient') {
  const noggin = await openMemoryNoggin();
  opened.push(noggin);
  const store = settingsStore();
  await store.set('tree.view', initialView, location);

  const rootA = (await noggin.add({ by: 'user', title: 'Markdown plans' })).targetKey!;
  await noggin.edit({ by: 'user', key: rootA, status: 'in_progress' });
  const activeLeaf = (await noggin.add({ by: 'user', title: 'Pressure test', placement: { kind: 'into', anchor: rootA } })).targetKey!;
  await noggin.edit({ by: 'user', key: activeLeaf, status: 'in_progress' });
  await noggin.note({ by: 'user', key: activeLeaf, text: 'First note line\nSecond line' });

  const blocker = (await noggin.add({ by: 'user', title: 'Build parser', placement: { kind: 'into', anchor: rootA } })).targetKey!;
  const waiter = (await noggin.add({ by: 'user', title: 'Run tests', placement: { kind: 'into', anchor: rootA } })).targetKey!;
  await noggin.edit({ by: 'user', key: waiter, addPrerequisites: [blocker] });

  const rootB = (await noggin.add({ by: 'user', title: 'Orientation view' })).targetKey!;
  await noggin.edit({ by: 'user', key: rootB, status: 'in_progress' });

  const doneItem = (await noggin.add({ by: 'user', title: 'Shipped feature' })).targetKey!;
  await noggin.done({ by: 'user', key: doneItem });

  const actions = mockActions({ noggin });
  const onSelect = vi.fn();
  const onOpenDetails = vi.fn();
  const result = render(
    <NogginSettingsProvider store={store}>
      <NogginTree
        fileId={location}
        nodes={projectTree(noggin)}
        actions={actions}
        onSelect={onSelect}
        onOpenDetails={onOpenDetails}
        listWidth={800}
        listHeight={600}
      />
    </NogginSettingsProvider>,
  );

  return { ...result, noggin, store, onSelect, onOpenDetails, rootA, activeLeaf, blocker, rootB, doneItem };
}

describe('NogginOrient', () => {
  it('renders Now, Up next, and Recent sections with info tips, ancestry eyebrows, and literal note previews', async () => {
    await setup('orient');

    const nowRegion = screen.getByRole('region', { name: 'Now' });
    expect(within(nowRegion).getByText('Markdown plans')).toBeInTheDocument();
    expect(within(nowRegion).getByText('Pressure test')).toBeInTheDocument();
    expect(within(nowRegion).getByText('≡ First note line')).toBeInTheDocument();
    expect(within(nowRegion).getByRole('button', { name: /About Now:/i })).toBeInTheDocument();

    const upNextRegion = screen.getByRole('region', { name: 'Up next' });
    expect(within(upNextRegion).getByText('Build parser')).toBeInTheDocument();
    expect(within(upNextRegion).getByText('Markdown plans')).toBeInTheDocument();
    expect(within(upNextRegion).getByText('unblocks 1')).toBeInTheDocument();

    const recentRegion = screen.getByRole('region', { name: 'Recent' });
    expect(within(recentRegion).getByText('Shipped feature')).toBeInTheDocument();
  });

  it('scopes to a branch when clicking a top-level item in Now and omits empty sections', async () => {
    const user = userEvent.setup();
    const { onSelect, rootB } = await setup('orient');

    const nowRegion = screen.getByRole('region', { name: 'Now' });
    await user.click(within(nowRegion).getByRole('button', { name: /Orientation view/i }));

    expect(onSelect).toHaveBeenCalledWith(rootB);
    // Scoped to rootB which has no Up next items — Up next section disappears completely.
    expect(screen.queryByRole('region', { name: 'Up next' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Clear branch scope' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear branch scope' }));
    expect(screen.getByRole('region', { name: 'Up next' })).toBeInTheDocument();
  });

  it('switches into Orient from the toolbar and jumps to Pulse via Pulse →', async () => {
    const user = userEvent.setup();
    const { store, onOpenDetails, activeLeaf } = await setup('natural');

    await user.click(screen.getByRole('radio', { name: /Orient/i }));
    expect(store.get('tree.view', location)).toBe('orient');
    expect(screen.getByRole('region', { name: 'Orientation' })).toBeInTheDocument();

    await user.dblClick(screen.getByRole('button', { name: /Pressure test/i }));
    expect(onOpenDetails).toHaveBeenCalledWith(activeLeaf);

    await user.click(screen.getByRole('button', { name: 'Pulse →' }));
    expect(store.get('tree.view', location)).toBe('timeline');
  });
});
