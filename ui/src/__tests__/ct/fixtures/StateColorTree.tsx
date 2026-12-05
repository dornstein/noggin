import { useState } from 'react';
import { NogginTree } from '../../../NogginTree';
import type { NogginNode } from '../../../types';
import { mockActions } from '../../helpers/mockActions';

const nodes: NogginNode[] = [
  {
    id: 'ready', key: 'ready', path: '1', title: 'Ready parent', status: 'pending', noteCount: 0,
    children: [{ id: 'child', key: 'child', path: '1.1', title: 'Done child', status: 'done', noteCount: 0, children: [] }],
  },
  { id: 'started', key: 'started', path: '2', title: 'Started item', status: 'in_progress', noteCount: 0, children: [] },
  { id: 'paused', key: 'paused', path: '3', title: 'Paused item', status: 'pending', paused: true, noteCount: 0, children: [] },
  { id: 'waiting', key: 'waiting', path: '4', title: 'Waiting item', status: 'pending', waiting: true, noteCount: 0, children: [] },
  { id: 'done', key: 'done', path: '5', title: 'Done item', status: 'done', noteCount: 0, children: [] },
];

export function StateColorTree() {
  const [actions] = useState(() => mockActions());
  const [selectedPath, onSelect] = useState<string | null>(null);
  return (
    <div style={{ width: 600, height: 400, background: 'var(--noggin-canvas-bg)' }}>
      <NogginTree nodes={nodes} actions={actions} selectedPath={selectedPath} onSelect={onSelect} />
    </div>
  );
}
