import { useMemo, useState } from 'react';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { NogginSettingsProvider } from '../../../settings';
import { createNogginStackStore } from '../../../nogginStackStore';
import { NogginPaneStack, type NogginPaneData } from '../../../NogginPaneStack';
import { NogginStackBar } from '../../../NogginStackBar';
import { NogginBrowser } from '../../../NogginBrowser';
import { NogginEmptyLauncher } from '../../../NogginEmptyLauncher';
import '../../../styles.css';

const MAIN_URI = 'file:///C:/repos/noggin/.noggin.yaml';
const AUTH_URI = 'file:///C:/repos/noggin/packages/auth/.noggin.yaml';
const EXT_URI = 'file:///C:/Users/me/.noggin.yaml';

export function NogginMultiPaneFixture({
  initialBrowserOpen = false,
  workspacePath = 'C:\\repos\\noggin',
}: {
  initialBrowserOpen?: boolean;
  workspacePath?: string | null;
}) {
  const settings = useMemo(() => createBrowserSettingsStore({ storage: window.localStorage }), []);
  const store = useMemo(
    () =>
      createNogginStackStore({
        initial: {
          panes: [
            { uri: MAIN_URI, expanded: true, weight: 1 },
            { uri: AUTH_URI, expanded: true, weight: 1 },
            { uri: EXT_URI, expanded: false, weight: 1 },
          ],
        },
      }),
    [],
  );
  const [browserOpen, setBrowserOpen] = useState(initialBrowserOpen);
  const [browserTab, setBrowserTab] = useState<'all' | 'workspace' | 'file' | 'url'>('all');

  const data: Record<string, NogginPaneData> = {
    [MAIN_URI]: { uri: MAIN_URI, noggin: null, title: 'Noggin', itemsDone: 3, itemsTotal: 5 },
    [AUTH_URI]: { uri: AUTH_URI, noggin: null, title: '', itemsDone: 1, itemsTotal: 4 },
    [EXT_URI]: { uri: EXT_URI, noggin: null, title: 'Personal', itemsDone: 2, itemsTotal: 6 },
  };

  return (
    <NogginSettingsProvider store={settings}>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', overflow: 'hidden' }}>
        <NogginStackBar
          workspacePath={workspacePath}
          onBrowse={() => { setBrowserTab('all'); setBrowserOpen(true); }}
          onBrowseWorkspace={() => { setBrowserTab('workspace'); setBrowserOpen(true); }}
        />
        <NogginPaneStack
          store={store}
          workspacePath={workspacePath}
          getPaneData={(uri) => data[uri] ?? { uri, noggin: null }}
          renderPaneBody={(pane) => (
            <div data-testid={`pane-body-${pane.uri}`} style={{ padding: 12 }}>
              Body for {pane.title || pane.uri}
            </div>
          )}
          emptyState={(
            <NogginEmptyLauncher
              workspacePath={workspacePath}
              recents={[{ uri: EXT_URI, title: 'Personal' }]}
              onOpenUri={(uri) => store.open(uri)}
              onBrowse={() => setBrowserOpen(true)}
              onNew={() => setBrowserOpen(true)}
              onOpenUrl={() => { setBrowserTab('url'); setBrowserOpen(true); }}
            />
          )}
        />
        <NogginBrowser
          open={browserOpen}
          onOpenChange={setBrowserOpen}
          initialTab={browserTab}
          workspacePath={workspacePath}
          workspaceNoggins={[
            { uri: MAIN_URI, title: 'Noggin', itemsDone: 3, itemsTotal: 5 },
            { uri: AUTH_URI, title: '', itemsDone: 1, itemsTotal: 4 },
          ]}
          openUris={store.panes.map((p) => p.uri)}
          recents={[EXT_URI]}
          metadataByUri={{
            [MAIN_URI]: { title: 'Noggin', itemsDone: 3, itemsTotal: 5 },
            [AUTH_URI]: { title: '', itemsDone: 1, itemsTotal: 4 },
            [EXT_URI]: { title: 'Personal', itemsDone: 2, itemsTotal: 6 },
          }}
          onOpenLocation={(uri) => store.open(uri, { autoCollapse: true })}
          onCloseUri={(uri) => store.close(uri)}
        />
      </div>
    </NogginSettingsProvider>
  );
}
