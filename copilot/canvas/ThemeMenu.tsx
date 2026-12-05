// The canvas's Theme menu (System / Light / Dark), a tool in the noggin
// pane's header. It saves the global `theme` setting; the page applies it
// with useNogginTheme (see App.tsx).

import type { ReactElement } from 'react';

import { DropdownActionsMenu, Icon, useSetting, type TreeContextMenuEntry } from '@noggin/ui';

const THEME_OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const;

export function ThemeMenu(): ReactElement {
  const [theme, setTheme] = useSetting('theme');
  return (
    <DropdownActionsMenu
      closeOnSelect
      buildEntries={() => THEME_OPTIONS.map((o): TreeContextMenuEntry => ({
        kind: 'radio',
        key: `theme-${o.value}`,
        label: o.label,
        groupKey: 'theme',
        value: o.value,
        groupValue: theme,
        onSelectValue: setTheme,
      }))}
      trigger={(
        <button type="button" className="canvas-pane-tool" aria-label="Theme" title="Color theme">
          <Icon name="color-mode" />
        </button>
      )}
    />
  );
}
