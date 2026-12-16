import { useState } from 'react';
import { DropdownActionsMenu, TreeRowContextMenu } from '../../../internal/TreeContextMenuView';
import type { TreeContextMenuEntry } from '../../../types';

function makeEntries(onPick: (id: string) => void): TreeContextMenuEntry[] {
  return [
    { kind: 'item', key: 'open-details', label: 'Open details', icon: 'note', onClick: () => onPick('open-details') },
    {
      kind: 'submenu',
      key: 'group-add',
      pinId: 'ct:add',
      label: 'Add',
      icon: 'add',
      entries: [
        { kind: 'item', key: 'add-after', label: 'Sibling after', shortcut: 'Enter', onClick: () => onPick('add-after') },
        { kind: 'item', key: 'add-before', label: 'Sibling before', shortcut: 'Shift+Enter', onClick: () => onPick('add-before') },
        { kind: 'item', key: 'add-child', label: 'Child', shortcut: 'Ctrl+Enter', onClick: () => onPick('add-child') },
      ],
    },
    {
      kind: 'submenu',
      key: 'group-copy',
      pinId: 'ct:copy',
      label: 'Copy & link',
      icon: 'copy',
      entries: [
        { kind: 'item', key: 'copy-key', label: 'Copy item key', onClick: () => onPick('copy-key') },
        { kind: 'item', key: 'copy-ref', label: 'Copy reference', onClick: () => onPick('copy-ref') },
      ],
    },
    {
      kind: 'submenu',
      key: 'group-status',
      pinId: 'ct:status',
      label: 'Status',
      icon: 'check',
      entries: [
        { kind: 'item', key: 'st-done', label: 'Mark done', shortcut: 'Space', onClick: () => onPick('st-done') },
        { kind: 'item', key: 'st-start', label: 'Start', onClick: () => onPick('st-start') },
        { kind: 'item', key: 'st-pause', label: 'Pause', onClick: () => onPick('st-pause') },
      ],
    },
    { kind: 'separator', key: 'sep-end' },
    { kind: 'item', key: 'delete', label: 'Delete (with children)…', icon: 'trash', shortcut: 'Delete', danger: true, onClick: () => onPick('delete') },
  ];
}

export function FoldableMenuFixture({ align = 'start' }: { align?: 'start' | 'end' }) {
  const [lastPick, setLastPick] = useState('(none)');
  return (
    <div style={{ width: '100vw', height: '100vh', padding: 16, display: 'flex', justifyContent: align === 'end' ? 'flex-end' : 'flex-start', alignItems: 'flex-start', gap: 16 }}>
      <DropdownActionsMenu
        align={align}
        buildEntries={() => makeEntries(setLastPick)}
        trigger={<button type="button" data-testid="open-dropdown">Open dropdown</button>}
      />
      <TreeRowContextMenu
        buildEntries={() => makeEntries(setLastPick)}
        onOpen={() => {}}
      >
        <div data-testid="context-row" style={{ padding: '8px 16px', border: '1px solid #888' }}>
          Right-click me
        </div>
      </TreeRowContextMenu>
      <span data-testid="last-pick">{lastPick}</span>
    </div>
  );
}
