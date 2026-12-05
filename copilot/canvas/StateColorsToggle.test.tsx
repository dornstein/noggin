import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NogginSettingsProvider } from '@noggin/ui';
import { createBrowserSettingsStore } from '../../settings/src/browser-store';

import { StateColorsToggle } from './StateColorsToggle';

describe('Colored titles toggle', () => {
  it('flips and saves the tree.stateColoredTitles setting', async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    } as Storage;
    render(
      <NogginSettingsProvider store={createBrowserSettingsStore({ storage })}>
        <StateColorsToggle />
      </NogginSettingsProvider>,
    );
    const button = screen.getByRole('button', { name: 'Color titles by state' });
    expect(button.getAttribute('aria-pressed')).toBe('true');

    const user = userEvent.setup();
    await user.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(JSON.parse(data.get('noggin.settings')!).global).toEqual({ 'tree.stateColoredTitles': false });

    await user.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });
});
