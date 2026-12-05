// The bar above the tree that holds its view options. Internal to
// NogginTree. Radix Toolbar manages arrow-key movement between buttons;
// the search input keeps normal text-editing keys.

import * as Toolbar from '@radix-ui/react-toolbar';
import { Icon } from '../Icon';
import { DropdownActionsMenu } from './TreeContextMenuView';
import { StateGlyph, STATE_NAME, type ItemState } from './StateGlyph';
import type { TreeContextMenuEntry } from '../types';

/** States in the order their filter buttons appear. */
const FILTER_STATES: readonly ItemState[] = ['ready', 'in_progress', 'done', 'paused', 'waiting'];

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

/** The known states in a stored setting value, in filter-button order. */
export function toHiddenStates(value: readonly string[]): ItemState[] {
  return FILTER_STATES.filter((state) => value.includes(state));
}

/** The outline, state groups, or recently observed changes. */
export type TreeView = 'natural' | 'flow' | 'timeline';

/** Maps a stored setting value to a view, falling back to `natural`. */
export function toTreeView(value: string): TreeView {
  return value === 'flow' || value === 'timeline' ? value : 'natural';
}

export function TreeToolbar({
  show,
  onShowChange,
  view,
  onViewChange,
  hiddenStates,
  onHiddenStatesChange,
  search,
  onSearchChange,
}: {
  show: TreeRowLabel;
  onShowChange: (show: TreeRowLabel) => void;
  view: TreeView;
  onViewChange: (view: TreeView) => void;
  /** States whose items are filtered out of the tree. */
  hiddenStates: readonly ItemState[];
  onHiddenStatesChange: (hidden: ItemState[]) => void;
  search: string;
  onSearchChange: (search: string) => void;
}) {
  const buildShowEntries = (): TreeContextMenuEntry[] => ROW_LABEL_OPTIONS.map((o) => ({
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
        closeOnSelect
        buildEntries={buildShowEntries}
        trigger={(
          <Toolbar.Button className="noggin-tree-toolbar-toggle" title="Show before each title">
            <Icon name="eye" />
            Show
            <Icon name="chevron-down" />
          </Toolbar.Button>
        )}
      />
      <Toolbar.ToggleGroup
        type="single"
        aria-label="View"
        className="noggin-tree-views"
        value={view}
        onValueChange={(value) => { if (value) onViewChange(toTreeView(value)); }}
      >
        <Toolbar.ToggleItem value="natural" className="noggin-tree-toolbar-toggle" title="Show the item's place in the tree">
          Natural
        </Toolbar.ToggleItem>
        <Toolbar.ToggleItem value="flow" className="noggin-tree-toolbar-toggle" title="Group items by state">
          <Icon name="layers" />
          Flow
        </Toolbar.ToggleItem>
        <Toolbar.ToggleItem value="timeline" className="noggin-tree-toolbar-toggle" title="Show recently observed changes">
          Timeline
        </Toolbar.ToggleItem>
      </Toolbar.ToggleGroup>
      <Toolbar.ToggleGroup
        type="multiple"
        className="noggin-tree-filters"
        aria-label="Filter out item states"
        value={[...hiddenStates]}
        onValueChange={(values) => onHiddenStatesChange(toHiddenStates(values))}
      >
        {FILTER_STATES.map((state) => {
          const label = `Filter out ${STATE_NAME[state].toLowerCase()} items`;
          return (
            <Toolbar.ToggleItem
              key={state}
              value={state}
              className="noggin-tree-filter"
              aria-label={label}
              title={label}
            >
              <span className={`noggin-state ${state}`} aria-hidden="true"><StateGlyph state={state} /></span>
            </Toolbar.ToggleItem>
          );
        })}
      </Toolbar.ToggleGroup>
      <input
        type="search"
        className="noggin-tree-search"
        aria-label="Search items"
        placeholder="Search title, key, or path"
        value={search}
        onChange={(event) => onSearchChange(event.currentTarget.value)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape') {
            event.preventDefault();
            onSearchChange('');
          }
        }}
      />
    </Toolbar.Root>
  );
}
