// Lets noggin ask the app which IDs the person at this screen could work under.
// Without it, there's nothing to choose from, so nothing offers a choice.

import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import type { SettingValue } from '@noggin/settings';
import { useSavedSetting } from './settings';
import { nogginSpot, startWork, type WorkOptions } from './work.js';

/** @public One of the IDs the person at this screen can work under. */
export type OwnPerson = SettingValue<'identity.mine'>[number];

/** @public A place their accounts could be set up. */
export type AccountSource = 'git' | 'github' | 'entra';

/** @public Finds the person's IDs from one place, for the noggin at `location`. The app answers with `identity.find`. */
export type FindPeople = (location: string, source: AccountSource, opts: WorkOptions) => Promise<readonly OwnPerson[]>;

const FindPeopleContext = createContext<FindPeople | null>(null);

/** @public Props for {@link NogginIdentityProvider}. */
export interface NogginIdentityProviderProps {
  /** Null while the app has no way to look, for example before it connects. */
  readonly find: FindPeople | null;
  readonly children: ReactNode;
}

/**
 * @public
 * Adds the choice of who to work as to {@link GlobalSettingsPalette}, and the
 * offer to put a name to changes saved before noggin could tell people apart.
 */
export function NogginIdentityProvider({ find, children }: NogginIdentityProviderProps) {
  return <FindPeopleContext.Provider value={find}>{children}</FindPeopleContext.Provider>;
}

/** Finds the person's IDs, or null when this app can't. */
export const useFindPeople = (): FindPeople | null => useContext(FindPeopleContext);

/** Who the person works as in a noggin, who else they could be, and a way to change it. */
export interface PersonChoice {
  /** Undefined until noggin has worked it out. */
  readonly current?: OwnPerson;
  readonly people: readonly OwnPerson[];
  readonly choose: (person: OwnPerson) => void;
  /** Where saving the choice shows. */
  readonly spot: string;
}

export function usePersonChoice(location: string | undefined): PersonChoice {
  const [mine, saveMine] = useSavedSetting('identity.mine');
  const [currentId, saveCurrent] = useSavedSetting('identity.current', location);
  const spot = nogginSpot(location, 'person');
  const choose = useCallback((person: OwnPerson) => {
    void startWork({ spot, doing: `Switching to ${person.label ?? person.id}`, edit: true }, async (signal) => {
      if (!mine.some((other) => other.id === person.id)) await saveMine([...mine, person], { signal });
      await saveCurrent(person.id, { signal });
    });
  }, [spot, mine, saveMine, saveCurrent]);
  return useMemo(() => ({
    current: currentId ? mine.find((person) => person.id === currentId) ?? { id: currentId } : undefined,
    people: mine,
    choose,
    spot,
  }), [currentId, mine, choose, spot]);
}
