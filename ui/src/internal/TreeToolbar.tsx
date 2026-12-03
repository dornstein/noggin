// The bar above the tree that holds its view options. Internal to
// NogginTree. Radix Toolbar gives it one tab stop and arrow-key movement
// between its controls.

import * as Toolbar from '@radix-ui/react-toolbar';
import { Icon } from '../Icon';
import { DropdownActionsMenu } from './TreeContextMenuView';
import type { TreeContextMenuEntry } from '../types';

/** What each tree row shows before its title. */
export type TreeRowLabel = 'none' | 'position' | 'path' | 'key';

const ROW_LABEL_OPTIONS: ReadonlyArray<{ value: TreeRowLabel; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'position', label: 'Position' },
  { value: 'path', label: 'Path' },
  { value: 'key', label: 'Key' },
];

/** Maps a stored setting value to a row label, falling back to `path`. */
export function toTreeRowLabel(value: string): TreeRowLabel {
  return ROW_LABEL_OPTIONS.some((o) => o.value === value) ? (value as TreeRowLabel) : 'path';
}

export function TreeToolbar({
  show,
  onShowChange,
}: {
  show: TreeRowLabel;
  onShowChange: (show: TreeRowLabel) => void;
}) {
  const buildEntries = (): TreeContextMenuEntry[] => ROW_LABEL_OPTIONS.map((o) => ({
    kind: 'radio',
    key: `show-${o.value}`,
    label: o.label,
    groupKey: 'show',
    value: o.value,
    groupValue: show,
    onSelectValue: (v) => onShowChange(toTreeRowLabel(v)),
  }));
  return (
    <Toolbar.Root className="noggin-tree-toolbar" aria-label="View options">
      <DropdownActionsMenu
        align="start"
        buildEntries={buildEntries}
        trigger={(
          <Toolbar.Button className="noggin-tree-toolbar-toggle" title="Show before each title">
            <Icon name="eye" />
            Show
            <Icon name="chevron-down" />
          </Toolbar.Button>
        )}
      />
    </Toolbar.Root>
  );
}
