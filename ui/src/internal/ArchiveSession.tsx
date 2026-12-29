// What a collaborator's archive and restore buttons do, and the confirmation
// shown before a whole session is archived. A collaborator is archived exactly
// when its chat is, so the buttons act on the chat and the collaborator follows.
// One without a chat is archived and restored on its own.

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Noggin } from '@noggin/engine';
import type { LiveCollaboratorPresenceMap } from '../activity';
import type { ConnectedSessionInfo } from '../collaboratorPresence';
import { Icon } from '../Icon';
import { collaboratorSpot, startWork, useIsWaiting, type WorkOptions, type WorkSpec } from '../work.js';
import { useMayFinish } from '../WorkIndicator';

export interface ArchiveAction {
  readonly label: 'Archive chat' | 'Archive session' | 'Archive';
  /** Why it can't be used right now. */
  readonly disabledReason?: string;
  /** Shows that it's waiting, or that it failed, in place of the collaborator's icon. */
  readonly run: () => void;
}

export interface RestoreAction {
  readonly label: 'Restore' | 'Open chat';
  readonly disabledReason?: string;
  readonly run: () => void;
}

/** Archives or opens the chat behind a collaborator. */
export type SessionHandler = (
  collaboratorId: string,
  noggin: Noggin,
  opts: WorkOptions,
) => Promise<void>;

interface ArchiveSessionContextValue {
  readonly archiveActionFor: (noggin: Noggin, by: string) => ArchiveAction;
  readonly restoreActionFor: (noggin: Noggin, by: string) => RestoreAction;
  /**
   * Asks before archiving a main chat, unless that takes nothing else with it.
   * Resolves false when the user backs out.
   */
  readonly confirmWholeSession: (by: string | undefined) => Promise<boolean>;
}

const start = (
  by: string,
  spec: Omit<WorkSpec, 'spot' | 'name'>,
  run: (signal: AbortSignal) => Promise<unknown>,
) => { void startWork({ spot: collaboratorSpot(by), name: 'archive', ...spec }, run); };

const archiveCollaboratorOnly = (noggin: Noggin, by: string): ArchiveAction => ({
  label: 'Archive',
  run: () => start(by, { doing: 'Archiving', edit: true }, (signal) => (
    noggin.archiveCollaborator({ id: by }, { signal })
  )),
});

const restoreCollaboratorOnly = (noggin: Noggin, by: string): RestoreAction => ({
  label: 'Restore',
  run: () => start(by, { doing: 'Restoring', edit: true }, (signal) => (
    noggin.archiveCollaborator({ id: by, archived: false }, { signal })
  )),
});

const ArchiveSessionContext = createContext<ArchiveSessionContextValue>({
  archiveActionFor: archiveCollaboratorOnly,
  restoreActionFor: restoreCollaboratorOnly,
  confirmWholeSession: () => Promise.resolve(false),
});

/** Why this app can't archive or restore a collaborator, if it can't. */
export type ArchiveDisabledReason = (collaboratorId: string, action: 'archive' | 'restore') => string | undefined;

/** What archiving a session takes with it, in words. Empty when that's nothing. */
function describeTaken(takes: ConnectedSessionInfo['archiveTakes']): string {
  if (!takes) {
    return 'Its nested chats are archived too. If it has its own worktree, the changes there are committed and the worktree is removed.';
  }
  const { nestedChats, worktree } = takes;
  return [
    nestedChats === 1 && 'Its nested chat is archived too.',
    nestedChats > 1 && `Its ${nestedChats} nested chats are archived too.`,
    worktree && 'The changes in its worktree are committed and the worktree is removed.',
  ].filter(Boolean).join(' ');
}

export function useArchiveSession(): ArchiveSessionContextValue {
  return useContext(ArchiveSessionContext);
}

/** A button that archives a collaborator, wherever one is offered. */
export function ArchiveButton({ action, by, name, className, onArchive }: {
  action: ArchiveAction;
  by: string;
  name: string;
  className: string;
  /** Called as it starts, to close what it's in. */
  onArchive: () => void;
}) {
  const isWaiting = useIsWaiting(collaboratorSpot(by));
  return (
    <button
      type="button"
      className={className}
      aria-label={`Archive ${name}`}
      title={action.disabledReason ?? action.label}
      disabled={isWaiting || Boolean(action.disabledReason)}
      onClick={(e) => {
        e.stopPropagation();
        onArchive();
        action.run();
      }}
    >
      <Icon name="archive" />
    </button>
  );
}

export function ArchiveSessionProvider({
  sessions, presence, onArchiveSession, onOpenSession, archiveDisabledReason, children,
}: {
  sessions: ReadonlyMap<string, ConnectedSessionInfo>;
  presence: LiveCollaboratorPresenceMap;
  onArchiveSession?: SessionHandler;
  onOpenSession?: SessionHandler;
  archiveDisabledReason?: ArchiveDisabledReason;
  children: ReactNode;
}) {
  const mayFinish = useMayFinish();
  const [confirming, setConfirming] = useState({ isOpen: false, text: '' });
  const answerRef = useRef<((confirmed: boolean) => void) | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  const answer = useCallback((confirmed: boolean) => {
    answerRef.current?.(confirmed);
    answerRef.current = null;
    setConfirming((asked) => ({ ...asked, isOpen: false }));
  }, []);

  const confirmWholeSession = useCallback(async (by: string | undefined) => {
    const text = describeTaken(by ? sessions.get(by)?.archiveTakes : undefined);
    if (!text) return true;
    return new Promise<boolean>((resolve) => {
      answerRef.current?.(false);
      answerRef.current = resolve;
      setConfirming({ isOpen: true, text });
    });
  }, [sessions]);

  const archiveActionFor = useCallback((noggin: Noggin, by: string): ArchiveAction => {
    const session = sessions.get(by);
    const isWholeSession = session?.isMain !== false;
    const action: ArchiveAction = !onArchiveSession || !session || session.isArchived
      ? archiveCollaboratorOnly(noggin, by)
      : {
        label: isWholeSession ? 'Archive session' : 'Archive chat',
        // Archiving doesn't stop its work, and may take the worktree away from under it.
        ...(presence.get(by)?.busy ? { disabledReason: 'It can be archived when it stops working' } : {}),
        run: () => {
          const archive = () => start(by, { doing: isWholeSession ? 'Archiving session' : 'Archiving chat', mayFinish }, (signal) => (
            onArchiveSession(by, noggin, { signal })
          ));
          if (isWholeSession) void confirmWholeSession(by).then((isConfirmed) => { if (isConfirmed) archive(); });
          else archive();
        },
      };
    return { ...action, disabledReason: archiveDisabledReason?.(by, 'archive') ?? action.disabledReason };
  }, [sessions, presence, onArchiveSession, archiveDisabledReason, mayFinish, confirmWholeSession]);

  const restoreActionFor = useCallback((noggin: Noggin, by: string): RestoreAction => ({
    ...(onOpenSession && sessions.get(by)?.isArchived
      // The user unarchives the chat in the app, and the collaborator follows.
      ? {
        label: 'Open chat' as const,
        run: () => start(by, { doing: 'Opening chat', mayFinish }, (signal) => onOpenSession(by, noggin, { signal })),
      }
      : restoreCollaboratorOnly(noggin, by)),
    disabledReason: archiveDisabledReason?.(by, 'restore'),
  }), [sessions, onOpenSession, archiveDisabledReason, mayFinish]);

  const value = useMemo(
    () => ({ archiveActionFor, restoreActionFor, confirmWholeSession }),
    [archiveActionFor, restoreActionFor, confirmWholeSession],
  );

  return (
    <ArchiveSessionContext.Provider value={value}>
      {children}
      <Dialog.Root open={confirming.isOpen} onOpenChange={(open) => { if (!open) answer(false); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="noggin-dialog-overlay" />
          <Dialog.Content
            className="noggin-dialog"
            onOpenAutoFocus={(e) => { e.preventDefault(); cancelRef.current?.focus(); }}
            onKeyDown={(e) => { e.stopPropagation(); }}
          >
            <Dialog.Title className="noggin-dialog-title">Archive the whole session?</Dialog.Title>
            <Dialog.Description className="noggin-dialog-description">
              {confirming.text}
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
