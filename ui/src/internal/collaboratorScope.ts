// Whose items the views show: everyone's, or one collaborator's directly
// associated items and everything under them.

import { useMemo } from 'react';
import type { Noggin } from '@noggin/engine';
import { useConnectedSession } from '../collaboratorPresence';
import { useNotificationsForNoggin } from '../NogginNotificationsProvider';
import { collaboratorFilter, type CollaboratorFilter } from './collaboratorFilter';

/**
 * `connected` is whichever chat this panel belongs to. It isn't stored as an
 * id, because a new chat's id changes once its Host Chat is found.
 */
export type CollaboratorScope =
  | { readonly kind: 'everything' }
  | { readonly kind: 'connected' }
  | { readonly kind: 'collaborator'; readonly id: string };

export const EVERYTHING: CollaboratorScope = { kind: 'everything' };
export const CONNECTED: CollaboratorScope = { kind: 'connected' };

/** The collaborator `scope` narrows to, or `null` for everything. */
export function scopedCollaboratorId(scope: CollaboratorScope, connectedId: string | null): string | null {
  if (scope.kind === 'collaborator') return scope.id;
  return scope.kind === 'connected' ? connectedId : null;
}

/** The connected chat's collaborator id, or `null` when no chat is connected. */
export function useConnectedCollaboratorId(): string | null {
  return useConnectedSession()?.collaboratorId?.trim() || null;
}

/** The filter for `scope`, or `null` for everything. */
export function useCollaboratorFilter(noggin: Noggin, scope: CollaboratorScope): CollaboratorFilter | null {
  const id = scopedCollaboratorId(scope, useConnectedCollaboratorId());
  const { byCollaboratorId } = useNotificationsForNoggin(noggin.location);
  // A running card is replaced each time its text changes; only which items have one matters.
  const cardItemKeys = [...new Set(
    (id ? byCollaboratorId.get(id) ?? [] : []).flatMap((card) => (card.itemKey ? [card.itemKey] : [])),
  )].sort().join('\n');
  return useMemo(
    () => (id ? collaboratorFilter(noggin, id, new Set(cardItemKeys.split('\n'))) : null),
    [noggin, id, cardItemKeys],
  );
}
