import { describe, expect, it } from 'vitest';

import { liveActivityOf } from './live-activity';
import type { PanelSession } from './panel-requests';

const EARLY = '2026-12-01T10:00:00.000Z';
const LATE = '2026-12-01T11:00:00.000Z';
const reading = { nogginUri: 'file:///c:/a/.noggin.yaml', key: 'i-1', at: EARLY };

const of = (session: PanelSession, id = 'agent:copilot/a') => liveActivityOf(session).get(id);

describe('liveActivityOf', () => {
  it('shows a saved folder and attachments only for chats of this app', () => {
    const attachments = [{ kind: 'page', target: 'https://example.com' }] as const;
    const saved = [{ id: 'agent:copilot/a', host: 'vscode', workspace: 'C:\\a', worktree: true, branch: 'main', seenAt: EARLY, reading, attachments }];

    expect(of({ host: 'vscode', saved })).toMatchObject({ workspace: 'C:\\a', worktree: true, branch: 'main', reading, lastActivityAt: EARLY, attachments });
    for (const host of ['copilot-cli', undefined]) {
      const live = of({ host, saved });
      expect(live).toMatchObject({ reading, lastActivityAt: EARLY });
      expect(live?.workspace).toBeUndefined();
      expect(live?.branch).toBeUndefined();
      expect(live?.attachments).toBeUndefined();
    }
  });

  it('takes the newest time from VS Code or what was saved', () => {
    const at = (saved: string, chat: string) => of({
      saved: [{ id: 'agent:copilot/a', seenAt: saved, reading }],
      sessions: [{ collaboratorId: 'agent:copilot/a', lastActivityAt: chat }],
    });
    expect(at(EARLY, LATE)).toMatchObject({ lastActivityAt: LATE, reading });
    expect(at(LATE, EARLY)).toMatchObject({ lastActivityAt: LATE, reading });
  });

  it('believes the chat itself about whether it is busy', () => {
    const chat = { collaboratorId: 'agent:copilot/a', lastActivityAt: LATE };
    expect(of({ ...chat, busy: false, sessions: [{ ...chat, busy: true }] })?.busy).toBe(false);
    expect(of({ ...chat, busy: true, sessions: [{ ...chat, busy: false }] })?.busy).toBe(true);
  });
});
