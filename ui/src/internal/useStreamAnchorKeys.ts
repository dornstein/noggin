import { useMemo } from 'react';
import { useNotificationsForNoggin } from '../NogginNotificationsProvider';
import type { NogginNode } from '../types';
import { activeStreamAnchorKeys } from './orientView';

/** The items to mark as active streams: the ones Orient lists, except those that are finished. */
export function useStreamAnchorKeys(nogginUri: string, nodes: readonly NogginNode[]): ReadonlySet<string> {
  const { byItemKey } = useNotificationsForNoggin(nogginUri);
  return useMemo(() => activeStreamAnchorKeys(nodes, byItemKey), [nodes, byItemKey]);
}
