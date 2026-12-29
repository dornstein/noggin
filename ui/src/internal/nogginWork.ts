// Work on a noggin as a whole, for every place that starts it.

import type { Attachment } from '@noggin/engine';
import type { NogginActions } from '../actions';
import { useMayFinish } from '../WorkIndicator';
import { attachmentSpot, itemSpot, nogginSpot, startWork, type WorkOptions } from '../work.js';
import { captureDroppedPayload, formatUnresolvedDropMessage, resolveAndNormalizeDrop, type DropOptions } from './attachments';

/** The spot for opening a noggin: the dialog's buttons, and the button that opens the dialog. */
export const OPEN_NOGGIN_SPOT = 'open-noggin';

/** The spot for making a noggin: the dialog's buttons, and the button that opens the dialog. */
export const NEW_NOGGIN_SPOT = 'new-noggin';

/** @public Opens a noggin that was dropped on the app. Shows on the button that opens the Open dialog. */
export const openDropped = (open: (opts: WorkOptions) => Promise<unknown>): Promise<unknown> => (
  startWork({ spot: OPEN_NOGGIN_SPOT, name: 'drop', doing: 'Opening the noggin' }, (signal) => open({ signal }))
);

/** Works out what's being attached to an item, before attaching it. Both show on the item. */
export const findAttachments = <T>(itemKey: string, find: (opts: WorkOptions) => Promise<T>): Promise<T> => (
  startWork({ spot: itemSpot(itemKey), doing: 'Attaching', edit: true }, (signal) => find({ signal }))
);

/** Attaches what was dropped on an item. */
export async function attachDropped(
  itemKey: string,
  data: DataTransfer | null,
  actions: NogginActions,
  { attachmentDropHint, ...opts }: DropOptions & { attachmentDropHint?: string },
): Promise<void> {
  // The browser empties what was dropped as soon as the drop's handler returns.
  const dropped = captureDroppedPayload(data);
  const { targets, unresolvedFiles } = await findAttachments(itemKey, (work) => resolveAndNormalizeDrop(dropped, opts, work));
  if (targets.length > 0) void actions.addAttachments(itemKey, targets);
  if (unresolvedFiles.length > 0) {
    void findAttachments(itemKey, () => Promise.reject(new Error(formatUnresolvedDropMessage(unresolvedFiles, attachmentDropHint))));
  }
}

/** Opens an attachment, from every place it's shown. */
export function useOpenAttachment(
  onOpenAttachment: ((attachment: Attachment, opts: WorkOptions) => Promise<unknown>) | undefined,
): ((attachment: Attachment) => void) | undefined {
  const mayFinish = useMayFinish();
  return onOpenAttachment && ((attachment) => {
    void startWork(
      { spot: attachmentSpot(attachment.target), name: 'open', doing: 'Opening the attachment', mayFinish },
      (signal) => onOpenAttachment(attachment, { signal }),
    );
  });
}

/** Renames a noggin. Shows beside its title. */
export const renameNoggin = (uri: string, rename: (opts: WorkOptions) => Promise<unknown>): Promise<unknown> => (
  startWork(
    { spot: nogginSpot(uri, 'title'), name: 'title', doing: 'Renaming the noggin', edit: true },
    (signal) => rename({ signal }),
  )
);

/** Shows what a noggin is stored in, from any button on its `source` spot. */
export function useViewSource(
  onViewSource: ((sourceUri: string, opts: WorkOptions) => Promise<unknown>) | undefined,
): (sourceUri: string) => Promise<unknown> {
  const mayFinish = useMayFinish();
  return (sourceUri) => startWork(
    { spot: nogginSpot(sourceUri, 'source'), name: 'source', doing: 'Opening the source', mayFinish },
    async (signal) => onViewSource?.(sourceUri, { signal }),
  );
}
