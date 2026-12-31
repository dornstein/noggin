// Everything this panel asks its backend for, and everything its backend
// sends it unasked, besides noggins and settings (those are noggin-rpc's
// own). ../canvas-server.mjs answers these.

import type {
  CollaboratorDetails,
  ConnectedSessionInfo,
  NogginBrowserEntry,
  NogginNotification,
  NogginNotificationActionRequest,
  NogginSkillRunMode,
  NogginStackSnapshot,
} from '@noggin/ui';

export interface PanelSession extends ConnectedSessionInfo {
  readonly busy?: boolean;
  readonly lastActivityAt?: string | null;
  readonly sessions?: readonly PanelSession[];
  /** The app this chat runs in. Absent until known. */
  readonly host?: string;
  /** What each chat and app on this machine saved about itself. Not only this app's. */
  readonly saved?: readonly CollaboratorDetails[];
}

export interface AgentTodo {
  id?: string;
  title?: string;
  description?: string;
  status?: string;
  createdAt?: string;
}

export interface AgentTodoDependency {
  todoId: string;
  dependsOn: string;
}

export type AgentTodoSnapshot =
  | { todos: AgentTodo[]; dependencies: AgentTodoDependency[] }
  | { error: string }
  | { unsupported: true };

/** VS Code hasn't answered what noggin regularly asks: the names and status of chats. */
export interface VsCodeWait {
  waitingMs: number;
  /** How old what the panel shows is. Null when VS Code has never answered. */
  ageMs: number | null;
}

export interface PanelConfig {
  /** The noggin to show when `stack` has none. */
  location: string | null;
  workspacePath: string | null;
  session: PanelSession | null;
  stack: NogginStackSnapshot | null;
  notifications: NogginNotification[];
  vscodeWait: VsCodeWait | null;
  /** A newer version of the plugin is on disk. */
  stale: boolean;
  canReload: boolean;
  canRunSkills: boolean;
  canRunInNestedSession: boolean;
  canStartNewSession: boolean;
  canRenameChats: boolean;
  /** Start with only this chat's items showing, instead of everything. */
  startOnThisChat: boolean;
  /** How much longer to give the keyboard back, because the panel opened by itself. 0 when it didn't. */
  returnKeyboardMs: number;
}

/** The chat behind a collaborator. */
interface ChatOf {
  collaboratorId: string;
  nogginUri: string;
}

export interface PanelRequests {
  /** What the panel needs to start. Changes to it arrive as updates. */
  config: () => PanelConfig;
  /** Whether the user can see the panel right now. */
  visibility: (params: { visible: boolean }) => void;
  /** Give the keyboard back to the chat. */
  'keyboard.return': () => void;
  'workspace.noggins': () => { workspacePath: string | null; noggins: NogginBrowserEntry[] };

  /** What this chat has open. */
  'stack.read': () => NogginStackSnapshot;
  'stack.save': (stack: NogginStackSnapshot) => void;

  /** The URI of a path, `~` path, or URI the user typed. */
  'noggin.resolve': (params: { input: string }) => string;
  /** Create a noggin in the workspace folder. */
  'noggin.create': (params: { title: string; filename: string }) => string;
  /** Create a noggin whose file is gone, in the same place. */
  'noggin.recreate': (params: { uri: string }) => void;
  /** Null when the user closed the file dialog without choosing. */
  'noggin.saveCopy': (params: { sourceUri: string; defaultFilename: string }) => string | null;
  /** Ask where to save an export. False if the picker was dismissed. */
  'markdown.save': (params: { text: string; sourceUri?: string }) => boolean;

  /** The form a target is stored in, relative to `noggin` where it can be. */
  'attachment.normalize': (params: { target: string; noggin: string }) => string;
  'attachment.open': (params: { target: string; noggin?: string }) => void;

  'skill.run': (params: {
    nogginUri: string;
    skillName: string;
    mode: NogginSkillRunMode;
    itemKey?: string;
    itemLabel?: string;
    itemTitle?: string;
  }) => { fallback?: boolean; fallbackFrom?: NogginSkillRunMode; fallbackReason?: string };
  /** Fails with `unavailable` where new sessions can't be started. */
  'session.start': (params: { nogginUri: string; itemKey: string; itemLabel: string }) => void;

  'chat.archive': (params: ChatOf) => void;
  'chat.open': (params: ChatOf) => void;
  'chat.rename': (params: ChatOf & { name: string }) => void;

  'notification.act': (params: Omit<NogginNotificationActionRequest, 'notification'> & {
    id: string;
    seq: number;
    /** The question the user saw, when they're answering it. */
    answering?: string;
  }) => { dismissed?: boolean; warning?: string; notification?: NogginNotification };

  /** Start or stop the `todos` updates. */
  'todos.watch': (params: { on: boolean }) => void;

  /** Restart the plugin. The connection closes when it works. */
  reload: () => void;
}

export interface PanelUpdates {
  session: PanelSession | null;
  notifications: NogginNotification[];
  vscodeWait: VsCodeWait | null;
  stack: NogginStackSnapshot;
  capabilities: { canRunInNestedSession?: boolean; canStartNewSession?: boolean; canRenameChats?: boolean };
  /** `ensureUri` is a noggin to open along with the new workspace. */
  workspace: { workspacePath: string | null; ensureUri?: string };
  openNoggin: { uri: string };
  todos: AgentTodoSnapshot;
  stale: null;
}
