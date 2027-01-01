import { describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Item, Noggin } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';
import { createBrowserSettingsStore } from '@noggin/settings/browser';
import { GlobalSettingsPalette } from '../GlobalSettingsPalette';
import { NogginIdentityProvider, type AccountSource, type OwnPerson } from '../NogginIdentityProvider';
import { UnnamedChangesOffer } from '../internal/UnnamedChangesOffer';
import { NogginSettingsProvider } from '../settings';

const WORK: OwnPerson = { id: 'person:email/priya@example.com', label: 'priya@example.com', name: 'Priya Shah' };
const HOME: OwnPerson = { id: 'person:email/priya@home.example', label: 'priya@home.example', name: 'Priya Shah' };
const GITHUB: OwnPerson = { id: 'person:github/583', label: 'priya-s', name: 'Priya Shah' };

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => { data.delete(key); },
    setItem: (key, value) => { data.set(key, value); },
  };
}

async function setup(show: (noggin: Noggin) => React.ReactNode, { canFind = true } = {}) {
  const noggin = await openMemoryNoggin();
  await noggin.add({ by: 'user', title: 'Old item' });
  await noggin.add({ by: 'user', title: 'Another old item' });
  await noggin.add({ by: 'agent:claude-code', title: "The agent's" });
  const store = createBrowserSettingsStore({ storage: memoryStorage() });
  await store.set('identity.mine', [WORK]);
  await store.set('identity.current', WORK.id, noggin.location);
  const find = vi.fn(async (_location: string, source: AccountSource) => {
    const found = source === 'git' ? [WORK] : source === 'github' ? [GITHUB] : [];
    const mine = store.get('identity.mine');
    const added = found.filter((person) => !mine.some((other) => other.id === person.id));
    if (added.length) await store.set('identity.mine', [...mine, ...added]);
    return found;
  });
  render(
    <NogginSettingsProvider store={store}>
      <NogginIdentityProvider find={canFind ? find : null}>{show(noggin)}</NogginIdentityProvider>
    </NogginSettingsProvider>,
  );
  return { noggin, store, find, user: userEvent.setup() };
}

const creators = (noggin: Noggin) => noggin.items.map((item) => (item as Item).createdBy);
const offer = () => screen.queryByRole('group', { name: 'Changes with no name' });

describe('choosing who to work as', () => {
  const palette = (noggin: Noggin) => (
    <GlobalSettingsPalette openNoggin={{ uri: noggin.location }} appSettings={[]} />
  );
  const openMenu = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: /priya/ }));
    return screen.findByRole('menu');
  };

  it('lists the accounts found, and saves the one picked for this noggin', async () => {
    const { noggin, store, user } = await setup(palette);
    const menu = await openMenu(user);
    expect(await within(menu).findByRole('menuitemradio', { name: 'priya-s' })).not.toBeChecked();
    expect(within(menu).getByRole('menuitemradio', { name: "priya@example.com · this folder's email" })).toBeChecked();
    await waitFor(() => expect(within(menu).queryByText('Microsoft Entra')).not.toBeInTheDocument());

    await user.click(within(menu).getByRole('menuitemradio', { name: 'priya-s' }));
    await waitFor(() => expect(store.get('identity.current', noggin.location)).toBe(GITHUB.id));
    expect(await screen.findByRole('button', { name: /priya-s/ })).toBeInTheDocument();
  });

  it('takes another email address', async () => {
    const { noggin, store, user } = await setup(palette);
    await user.click(within(await openMenu(user)).getByRole('menuitem', { name: 'Use another email…' }));
    const field = await screen.findByLabelText('Email');
    await user.type(field, 'priya');
    expect(screen.getByRole('button', { name: 'Use' })).toBeDisabled();
    await user.type(field, '@Home.example{Enter}');
    await waitFor(() => expect(store.get('identity.current', noggin.location)).toBe(HOME.id));
    expect(store.get('identity.mine')).toContainEqual(HOME);
  });

  it('lets the palette close once something is picked and the pointer is elsewhere', async () => {
    const { user } = await setup(palette);
    const menu = await openMenu(user);
    const island = document.querySelector('.noggin-global-settings-island')!;
    expect(island).toHaveAttribute('data-expanded', 'true');
    await user.click(await within(menu).findByRole('menuitemradio', { name: 'priya-s' }));
    await waitFor(() => expect(island).not.toHaveAttribute('data-expanded'));
  });

  it("isn't offered by an app that can't look accounts up", async () => {
    await setup(palette, { canFind: false });
    expect(screen.getByRole('button', { name: 'Noggin properties' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /priya/ })).not.toBeInTheDocument();
  });
});

describe('the offer to put a name to old changes', () => {
  const show = (noggin: Noggin) => <UnnamedChangesOffer noggin={noggin} />;

  it('saves them as the person, and comes back if more turn up', async () => {
    const { noggin, user } = await setup(show);
    expect(offer()).toHaveTextContent('Are these 2 changes yours?');
    await user.click(screen.getByRole('button', { name: "Yes, they're mine" }));
    await waitFor(() => expect(offer()).toBeNull());
    expect(creators(noggin)).toEqual([WORK.id, WORK.id, 'agent:claude-code']);
    expect(noggin.collaborators?.find((one) => one.id === WORK.id)?.name).toBe('Priya Shah');

    await act(async () => { await noggin.add({ by: 'user', title: 'From an older noggin' }); });
    expect(offer()).toHaveTextContent('Is this change yours?');
  });

  it("remembers that they're someone else's, for this noggin", async () => {
    const { noggin, store, user } = await setup(show);
    await user.click(screen.getByRole('button', { name: "No, someone else's" }));
    await waitFor(() => expect(offer()).toBeNull());
    expect(store.get('identity.unnamedIsOther', noggin.location)).toBe(true);
    expect(creators(noggin)[0]).toBe('user');
  });

  it('can be put off without changing or saving anything', async () => {
    const { noggin, store, user } = await setup(show);
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(offer()).toBeNull();
    expect(store.get('identity.unnamedIsOther', noggin.location)).toBe(false);
    expect(creators(noggin)[0]).toBe('user');
  });
});
