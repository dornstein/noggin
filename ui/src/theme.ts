// The color theme a host lets the user pick (the tree toolbar's Theme
// menu, shown when NogginTree gets `themeMenu`). The choice is the global
// `theme` setting; useNogginTheme applies it to the page as
// `data-noggin-theme` on <html>, which themes/auto.css reads.

import { useEffect } from 'react';
import { useSetting } from './settings';

/** @public A color theme choice: follow the OS, or force light or dark. */
export type NogginTheme = 'system' | 'light' | 'dark';

/** Maps a stored setting value to a theme, falling back to `system`. */
export function toNogginTheme(value: string): NogginTheme {
  return value === 'light' || value === 'dark' ? value : 'system';
}

/**
 * @public
 * Applies the `theme` setting to the page: sets `data-noggin-theme` on
 * `<html>` to `light` or `dark`, or removes it for `system`. Needs
 * `@noggin/ui/themes/auto.css`. Call once, inside the
 * {@link NogginSettingsProvider}.
 */
export function useNogginTheme(): NogginTheme {
  const [setting] = useSetting('theme');
  const theme = toNogginTheme(setting);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') delete root.dataset.nogginTheme;
    else root.dataset.nogginTheme = theme;
    return () => { delete root.dataset.nogginTheme; };
  }, [theme]);
  return theme;
}
