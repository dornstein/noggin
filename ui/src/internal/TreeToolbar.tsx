// The bar above the tree that holds its view options. Internal to
// NogginTree. Radix Toolbar gives it one tab stop and arrow-key movement
// between its controls.

import * as Toolbar from '@radix-ui/react-toolbar';
import { Icon } from '../Icon';
import { DropdownActionsMenu } from './TreeContextMenuView';
import { StateGlyph, STATE_NAME, type ItemState } from './StateGlyph';
import type { TreeContextMenuEntry } from '../types';
import { toNogginTheme, type NogginTheme } from '../theme';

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

const THEME_OPTIONS: ReadonlyArray<{ value: NogginTheme; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function TreeToolbar({
  show,
  onShowChange,
  theme,
  onThemeChange,
  hiddenStates,
  onHiddenStatesChange,
}: {
  show: TreeRowLabel;
  onShowChange: (show: TreeRowLabel) => void;
  /** Omit to leave the Theme menu out. */
  theme?: NogginTheme;
  onThemeChange?: (theme: NogginTheme) => void;
  /** States whose items are filtered out of the tree. */
  hiddenStates: ReadonlySet<ItemState>;
  onHiddenStatesChange: (hidden: Set<ItemState>) => void;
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
  const buildThemeEntries = (): TreeContextMenuEntry[] => THEME_OPTIONS.map((o) => ({
    kind: 'radio',
    key: `theme-${o.value}`,
    label: o.label,
    groupKey: 'theme',
    value: o.value,
    groupValue: theme ?? 'system',
    onSelectValue: (v) => onThemeChange?.(toNogginTheme(v)),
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
      {theme !== undefined && (
        <DropdownActionsMenu
          align="start"
          closeOnSelect
          buildEntries={buildThemeEntries}
          trigger={(
            <Toolbar.Button className="noggin-tree-toolbar-toggle" title="Color theme">
              <Icon name="color-mode" />
              Theme
              <Icon name="chevron-down" />
            </Toolbar.Button>
          )}
        />
      )}
      <Toolbar.ToggleGroup
        type="multiple"
        className="noggin-tree-filters"
        aria-label="Filter out item states"
        value={[...hiddenStates]}
        onValueChange={(values) => onHiddenStatesChange(new Set(values as ItemState[]))}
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
    </Toolbar.Root>
  );
}
