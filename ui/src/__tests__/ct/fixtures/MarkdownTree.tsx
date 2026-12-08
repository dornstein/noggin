import { useEffect, useState } from 'react';
import type { Noggin } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import type { SettingsStore } from '@noggin/settings';
import { NogginTree } from '../../../NogginTree';
import { NogginSettingsProvider } from '../../../settings';
import { createNogginActions } from '../../../actions';
import { projectTree } from '../../../treeOps';

async function createFixture() {
  const noggin = await openMemoryNoggin();
  const root = (await noggin.add({ by: 'user', title: 'The complete document' })).targetKey!;
  await noggin.note({
    by: 'user',
    key: root,
    text: `A note with **rendered Markdown**.\n\n\`\`\`text\n${'a_long_code_token_'.repeat(35)}\n\`\`\`\n\n| Item | Result |\n| --- | --- |\n| Reading | All notes visible |`,
  });
  for (let index = 0; index < 12; index++) {
    const key = (await noggin.add({
      by: 'user', title: `Reading item ${index + 1}`, placement: { kind: 'into', anchor: root },
    })).targetKey!;
    await noggin.note({
      by: 'user', key, text: `Context for reading item ${index + 1}.\n\nThe entire note stays visible, with enough detail to read without opening a separate panel.\n\n> A useful decision worth keeping.`,
    });
  }
  const store = createBrowserSettingsStore({ storage: window.localStorage });
  await store.set('tree.view', 'markdown', 'memory://markdown-ct');
  return { noggin, root, store };
}

export function MarkdownTree() {
  const [ready, setReady] = useState<{ noggin: Noggin; root: string; store: SettingsStore }>();
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    let opened: Noggin | undefined;
    void createFixture().then((value) => {
      opened = value.noggin;
      if (cancelled) void opened.dispose();
      else setReady(value);
    }, (err: unknown) => setError(String(err)));
    return () => { cancelled = true; void opened?.dispose(); };
  }, []);
  if (error) return <div role="alert">{error}</div>;
  if (!ready) return <div>Opening fixture</div>;
  return (
    <NogginSettingsProvider store={ready.store}>
      <button type="button" onClick={() => { void ready.noggin.note({ by: 'agent:test', key: ready.root, text: 'A new note above the current reading position.\n\n'.repeat(8) }); }}>
        Append above
      </button>
      <div data-testid="markdown-host" style={{ width: 1000, maxWidth: '100%', height: 560, display: 'flex', flexDirection: 'column' }}>
        <NogginTree
          fileId="memory://markdown-ct"
          nodes={projectTree(ready.noggin)}
          actions={createNogginActions(ready.noggin)}
          onSelect={() => { throw new Error('The reading view must not select editable items'); }}
        />
      </div>
    </NogginSettingsProvider>
  );
}
