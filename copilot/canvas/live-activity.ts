// What the page shows about each collaborator that isn't in the noggin: what
// VS Code says about its chats now, and what every chat and app on this
// machine saved about itself.

import { newerTimestamp, type LiveCollaboratorActivity } from '@noggin/ui';

import type { PanelSession } from './panel-requests';

export function liveActivityOf(session: PanelSession | null): ReadonlyMap<string, LiveCollaboratorActivity> {
  const byId = new Map<string, LiveCollaboratorActivity>();
  if (!session) return byId;

  for (const saved of session.saved ?? []) {
    byId.set(saved.id, {
      lastActivityAt: saved.seenAt,
      ...(saved.reading ? { reading: saved.reading } : {}),
      // What another app's sessions work in and make isn't this app's to show.
      ...(session.host && saved.host === session.host
        ? { workspace: saved.workspace, worktree: saved.worktree, branch: saved.branch, attachments: saved.attachments }
        : {}),
    });
  }

  const addChat = (chat: PanelSession, busy: boolean | undefined) => {
    const id = chat.collaboratorId?.trim();
    if (!id || (!busy && !chat.lastActivityAt)) return;
    const live = byId.get(id);
    byId.set(id, { ...live, busy, lastActivityAt: newerTimestamp(live?.lastActivityAt, chat.lastActivityAt ?? undefined) });
  };
  for (const chat of session.sessions ?? []) addChat(chat, chat.busy);
  addChat(session, session.busy);
  return byId;
}
