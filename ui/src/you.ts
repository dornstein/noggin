// Who the person at this screen is, for every place that names or draws a
// collaborator. Any ID of theirs is "you" here; everyone else goes by name.

import { useCallback } from 'react';
import { LEGACY_PERSON_ID } from '@noggin/engine';
import { collaboratorDisplayName } from './activity';
import { useSetting } from './settings';

interface NogginAt { readonly location?: string }

/** Tells whether a collaborator is the person at this screen. */
export function useIsYou(noggin: NogginAt | null | undefined): (id: string | null | undefined) => boolean {
  const location = noggin?.location;
  const [mine] = useSetting('identity.mine');
  const [current] = useSetting('identity.current', location);
  const [unnamedIsOther] = useSetting('identity.unnamedIsOther', location);
  return useCallback((id) => {
    if (!id) return false;
    if (id === LEGACY_PERSON_ID) return !unnamedIsOther;
    return id === current || mine.some((person) => person.id === id);
  }, [mine, current, unnamedIsOther]);
}

/** What to call a collaborator, given the name saved for them, if any. */
export type CollaboratorNamer = (id: string, name?: string | null) => string;

/** What each of a noggin's collaborators is called on this screen. */
export function useCollaboratorNamer(noggin: NogginAt | null | undefined): CollaboratorNamer {
  const isYou = useIsYou(noggin);
  return useCallback((id, name) => {
    if (isYou(id)) return 'you';
    return name || (id === LEGACY_PERSON_ID ? id : collaboratorDisplayName(id));
  }, [isYou]);
}
