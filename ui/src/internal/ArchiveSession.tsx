// What a collaborator's archive button does, and the confirmation shown before
// a whole session is archived. A collaborator is archived when its chat is, so
// where the host can archive chats, the button acts on the chat and the
// collaborator follows.

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Noggin } from '@noggin/engine';
import type { LiveCollaboratorPresenceMap } from '../activity';
import type { ConnectedSessionInfo } from '../collaboratorPresence';
import { uiErrorMessage, type RenderableError } from '../errors';

export interface ArchiveAction {
  readonly label: 'Archive chat' | 'Archive session' | 'Archive collaborator';
  /** Why it can't be used right now. */
  readonly disabledReason?: string;
  readonly run: () => Promise<void>;
}

interface ArchiveSessionContextValue {
  readonly archiveActionFor: (noggin: Noggin, by: string) => ArchiveAction;
  /** Resolves false when the user backs out. */
  readonly confirmWholeSession: () => Promise<boolean>;
}

const archiveCollaboratorOnly = (noggin: Noggin, by: string): ArchiveAction => ({
  label: 'Archive collaborator',
  run: async () => { await noggin.archiveCollaborator({ id: by }); },
});

const ArchiveSessionContext = createContext<ArchiveSessionContextValue>({
  archiveActionFor: archiveCollaboratorOnly,
  confirmWholeSession: () => Promise.resolve(false),
});

export function useArchiveSession(): ArchiveSessionContextValue {
  return useContext(ArchiveSessionContext);
}

export function ArchiveSessionProvider({ sessions, presence, onArchiveSession, onError, children }: {
  sessions: ReadonlyMap<string, ConnectedSessionInfo>;
  presence: LiveCollaboratorPresenceMap;
  onArchiveSession?: (collaboratorId: string, noggin: Noggin) => Promise<void>;
  onError?: (message: string) => void;
  children: ReactNode;
}) {
  const [confirming, setConfirming] = useState(false);
  const answerRef = useRef<((confirmed: boolean) => void) | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  const answer = useCallback((confirmed: boolean) => {
    answerRef.current?.(confirmed);
    answerRef.current = null;
    setConfirming(false);
  }, []);

  const confirmWholeSession = useCallback(() => new Promise<boolean>((resolve) => {
    answerRef.current?.(false);
    answerRef.current = resolve;
    setConfirming(true);
  }), []);

  const archiveActionFor = useCallback((noggin: Noggin, by: string): ArchiveAction => {
    const session = sessions.get(by);
    const action = !onArchiveSession || !session
      ? archiveCollaboratorOnly(noggin, by)
      : {
        label: session.isMain === false ? 'Archive chat' as const : 'Archive session' as const,
        // Archiving doesn't stop its work, and may take the worktree away from under it.
        ...(presence.get(by)?.busy ? { disabledReason: 'It can be archived when it stops working' } : {}),
        run: async () => {
          if (session.isMain === false || await confirmWholeSession()) await onArchiveSession(by, noggin);
        },
      };
    return { ...action, run: () => action.run().catch((error) => { onError?.(uiErrorMessage(error as RenderableError)); }) };
  }, [sessions, presence, onArchiveSession, onError, confirmWholeSession]);

  const value = useMemo(() => ({ archiveActionFor, confirmWholeSession }), [archiveActionFor, confirmWholeSession]);

  return (
    <ArchiveSessionContext.Provider value={value}>
      {children}
      <Dialog.Root open={confirming} onOpenChange={(open) => { if (!open) answer(false); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="noggin-dialog-overlay" />
          <Dialog.Content
            className="noggin-dialog"
            onOpenAutoFocus={(e) => { e.preventDefault(); cancelRef.current?.focus(); }}
            onKeyDown={(e) => { e.stopPropagation(); }}
          >
            <Dialog.Title className="noggin-dialog-title">Archive the whole session?</Dialog.Title>
            <Dialog.Description className="noggin-dialog-description">
              Its nested chats are archived too. If it has its own worktree,
              the changes there are committed and the worktree is removed.
            </Dialog.Description>
            <div className="noggin-dialog-buttons">
              <button type="button" className="noggin-dialog-btn primary" onClick={() => answer(true)}>
                Archive session
              </button>
              <button type="button" className="noggin-dialog-btn" ref={cancelRef} onClick={() => answer(false)}>
                Cancel
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </ArchiveSessionContext.Provider>
  );
}
