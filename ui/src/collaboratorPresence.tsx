// React context for host-provided in-memory collaborator presence and
// connected-session metadata. Keeps collaborator chips, avatars, and hover
// cards consistent across toolbar strips, overflow menus, tree rows, and
// hover popovers without persisting non-noggin activity to `.noggin.yaml`.

import { createContext, useContext, type ReactElement, type ReactNode } from 'react';
import type { Attachment, Noggin } from '@noggin/engine';
import type { LiveCollaboratorActivity, LiveCollaboratorPresenceMap } from './activity';
import { ArchiveSessionProvider, type SessionHandler } from './internal/ArchiveSession';
import { RenameChatProvider } from './internal/RenameChat';
import type { WorkOptions } from './work.js';

type AttachmentOpener = (attachment: Attachment, opts: WorkOptions) => Promise<unknown>;

/** @public Metadata describing the connected Host Chat (or CLI Host conversation). */
export interface ConnectedSessionInfo {
  /** Collaborator ID for this Host Chat or CLI conversation (e.g. `agent:copilot/<hostChatId>`). */
  readonly collaboratorId?: string | null;
  /** Live Host Chat (or CLI conversation) title. */
  readonly title?: string | null;
  /** Current working directory path. */
  readonly workspacePath?: string | null;
  /** Owning project/repo root path when different from `workspacePath` (worktree). */
  readonly projectPath?: string | null;
  /** Explicit worktree flag (also inferred when `projectPath` differs from `workspacePath`). */
  readonly isWorktree?: boolean;
  /** Whether this is its Host Session's main chat, so archiving it archives the whole session. Omit when not known. */
  readonly isMain?: boolean;
  /** For a main chat, what archiving it takes with it: how many nested chats that aren't archived yet, and whether its worktree is removed. Omit when not known. */
  readonly archiveTakes?: { readonly nestedChats: number; readonly worktree: boolean };
  /** The chat is archived. */
  readonly isArchived?: boolean;
  /** Human-friendly project/repo name (e.g. from host metadata). */
  readonly projectName?: string | null;
  /** Current git branch name, if available. */
  readonly branch?: string | null;
}

const EMPTY_PRESENCE: LiveCollaboratorPresenceMap = new Map();
const EMPTY_SESSIONS: ReadonlyMap<string, ConnectedSessionInfo> = new Map();

const CollaboratorPresenceContext = createContext<LiveCollaboratorPresenceMap>(EMPTY_PRESENCE);
const ConnectedSessionContext = createContext<ConnectedSessionInfo | null>(null);
const CollaboratorSessionsContext = createContext<ReadonlyMap<string, ConnectedSessionInfo>>(EMPTY_SESSIONS);
const AttachmentOpenerContext = createContext<AttachmentOpener | undefined>(undefined);

/** @public Props for {@link CollaboratorPresenceProvider}. */
export interface CollaboratorPresenceProviderProps {
  readonly presence: LiveCollaboratorPresenceMap | null | undefined;
  /** Optional metadata for the currently connected host session. */
  readonly connectedSession?: ConnectedSessionInfo | null;
  /** Optional in-memory session metadata keyed by collaborator ID (enriches existing collaborators without creating new ones). */
  readonly sessions?: ReadonlyMap<string, ConnectedSessionInfo> | null;
  /**
   * Archives the chat behind a collaborator in the host, and then the
   * collaborator. Without it, archive buttons archive only the collaborator.
   * The collaborator's icon shows that it's waiting, or that it failed.
   */
  readonly onArchiveSession?: SessionHandler;
  /** Shows a collaborator's archived chat in the host, for the user to unarchive there. */
  readonly onOpenSession?: SessionHandler;
  /**
   * Renames the chat behind a collaborator in the host, and then the
   * collaborator. Double-clicking a chat's name on a pill edits it there.
   * Without it, names can't be edited. The collaborator's icon shows that it's
   * waiting, or that it failed.
   */
  readonly onRenameChat?: (collaboratorId: string, name: string, noggin: Noggin, opts: WorkOptions) => Promise<void>;
  /**
   * Why this app can't archive or restore a collaborator, for example because
   * another app looks after its chat. The button is disabled and says so.
   */
  readonly archiveDisabledReason?: (collaboratorId: string, action: 'archive' | 'restore') => string | undefined;
  /**
   * Opens one of a collaborator's attachments from its card, which shows that
   * it's waiting, or that it failed. Without it, only web addresses open.
   */
  readonly onOpenAttachment?: (attachment: Attachment, opts: WorkOptions) => Promise<unknown>;
  readonly children: ReactNode;
}

/** @public Supply live in-memory collaborator activity and session metadata to descendant collaborator views. */
export function CollaboratorPresenceProvider({
  presence,
  connectedSession = null,
  sessions = null,
  onArchiveSession,
  onOpenSession,
  onRenameChat,
  archiveDisabledReason,
  onOpenAttachment,
  children,
}: CollaboratorPresenceProviderProps): ReactElement {
  return (
    <CollaboratorPresenceContext.Provider value={presence ?? EMPTY_PRESENCE}>
      <ConnectedSessionContext.Provider value={connectedSession}>
        <CollaboratorSessionsContext.Provider value={sessions ?? EMPTY_SESSIONS}>
          <ArchiveSessionProvider
            sessions={sessions ?? EMPTY_SESSIONS}
            presence={presence ?? EMPTY_PRESENCE}
            onArchiveSession={onArchiveSession}
            onOpenSession={onOpenSession}
            archiveDisabledReason={archiveDisabledReason}
          >
            <RenameChatProvider
              sessions={sessions ?? EMPTY_SESSIONS}
              connectedSession={connectedSession}
              onRenameChat={onRenameChat}
            >
              <AttachmentOpenerContext.Provider value={onOpenAttachment}>
                {children}
              </AttachmentOpenerContext.Provider>
            </RenameChatProvider>
          </ArchiveSessionProvider>
        </CollaboratorSessionsContext.Provider>
      </ConnectedSessionContext.Provider>
    </CollaboratorPresenceContext.Provider>
  );
}

/** @public Read the current host-provided live collaborator presence map. */
export function useCollaboratorPresence(): LiveCollaboratorPresenceMap {
  return useContext(CollaboratorPresenceContext);
}

/** @public Read live activity for a single collaborator ID. */
export function useCollaboratorLiveActivity(by: string | undefined): LiveCollaboratorActivity | undefined {
  const map = useContext(CollaboratorPresenceContext);
  return by ? map.get(by) : undefined;
}

/** How the app opens a collaborator's attachments, if it can. */
export function useAttachmentOpener(): AttachmentOpener | undefined {
  return useContext(AttachmentOpenerContext);
}

/** @public Read the currently connected host session metadata, if any. */
export function useConnectedSession(): ConnectedSessionInfo | null {
  return useContext(ConnectedSessionContext);
}

/** @public Read live session metadata for a single collaborator ID, if known by the host. */
export function useCollaboratorSession(by: string | undefined): ConnectedSessionInfo | undefined {
  const sessions = useContext(CollaboratorSessionsContext);
  const connected = useContext(ConnectedSessionContext);
  if (!by) return undefined;
  const fromMap = sessions.get(by);
  if (fromMap) return fromMap;
  return connected?.collaboratorId?.trim() === by ? connected : undefined;
}

/** @public True when `by` matches the currently connected host session's collaborator ID. */
export function useIsConnectedCollaborator(by: string | undefined): boolean {
  const session = useContext(ConnectedSessionContext);
  const id = session?.collaboratorId?.trim();
  return Boolean(by && id && by === id);
}
