import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NogginSettingsProvider, useNogginTheme } from '@noggin/ui';
import { createBrowserSettingsStore } from '../../settings/src/browser-store';

import { ThemeMenu } from './ThemeMenu';

describe('Theme menu', () => {
  it('saves the theme setting and useNogginTheme applies it to the page', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    } as Storage;
    function ApplyTheme() { useNogginTheme(); return null; }
    render(
      <NogginSettingsProvider store={createBrowserSettingsStore({ storage })}>
        <ApplyTheme />
        <ThemeMenu />
      </NogginSettingsProvider>,
    );
    const root = document.documentElement;
    expect(root.dataset.nogginTheme).toBeUndefined();

    const user = userEvent.setup();
    const pick = async (option: string) => {
      await user.click(screen.getByRole('button', { name: 'Theme' }));
      await user.click(await screen.findByRole('menuitemradio', { name: option }));
      expect(screen.queryByRole('menu')).toBeNull();
    };
    await pick('Dark');
    expect(root.dataset.nogginTheme).toBe('dark');
    expect(JSON.parse(data.get('noggin.settings')!).global).toEqual({ theme: 'dark' });

    await pick('System');
    expect(root.dataset.nogginTheme).toBeUndefined();
  });
});
