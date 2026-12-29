// TEMPORARY (vscode#351856): goes when refused-replies.mjs does.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openMemoryNoggin } from '../engine/providers/memory.mjs';
import { createMemoryNotificationStore } from '../settings/src/notifications.ts';
import { createNotificationActions } from './notification-actions.mjs';
import { createRefusedReplies } from './refused-replies.mjs';
import { bridgesOver } from './test-bridges.mjs';

const NOGGIN = 'file:///C:/work/.noggin.yaml';
const link = (session) => `agent-host-session://copilotcli/${session}?chat=nested`;

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-refused-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

function saveSession(id, { tied }) {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  fs.mkdirSync(path.join(root, id), { recursive: true });
  const db = new DatabaseSync(path.join(root, id, 'session.db'));
  db.exec('CREATE TABLE IF NOT EXISTS session_metadata (key TEXT PRIMARY KEY, value TEXT)');
  if (tied) db.exec("INSERT INTO session_metadata VALUES ('vscode.credentialPrincipal', 'x')");
  db.close();
}

const from = (own) => createRefusedReplies({ getHostSessionId: () => own, sessionRoots: [path.join(root, 'none'), root] });

describe('refused replies (vscode#351856)', () => {
  beforeEach(() => {
    for (const id of ['tied-1', 'tied-2']) saveSession(id, { tied: true });
    for (const id of ['free-1', 'free-2']) saveSession(id, { tied: false });
  });

  it.each([
    ['free-1', 'tied-1', true],
    ['free-1', 'free-2', false],
    ['tied-1', 'free-1', false],
    ['tied-1', 'tied-2', false],
    ['free-1', 'missing', false],
    ['missing', 'tied-1', false],
    [undefined, 'tied-1', false],
  ])('from %s to %s: %s', (own, target, refused) => {
    expect(from(own).isRefused(link(target))).toBe(refused);
  });

  it("says nothing when it can't read what VS Code saved", () => {
    fs.writeFileSync(path.join(root, 'tied-1', 'session.db'), 'not a database, or not one we know');
    expect(from('free-1').isRefused(link('tied-1'))).toBe(false);
  });

  it('marks only the cards whose answer would be sent, and says so when that changes', () => {
    const card = (id, over) => ({ id, kind: 'notification', collaboratorId: 'agent:copilot/x', sessionLink: link('free-2'), ...over });
    const cards = [card('asks'), card('waits', { wait: true }), card('runs', { kind: 'running' })];
    const adapter = from('free-1').markCards({ list: () => cards, onDidChange: () => () => {}, act: 'kept' });
    const listener = vi.fn();
    adapter.onDidChange(listener);
    adapter.recheck();
    expect(listener).not.toHaveBeenCalled();

    saveSession('free-2', { tied: true });
    adapter.recheck();
    adapter.recheck();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0][0].filter((c) => c.replyRefused).map((c) => c.id)).toEqual(['asks']);
    expect(adapter.act).toBe('kept');
  });

  it('leaves the question up, and sends nothing, when it would be refused', async () => {
    const store = createMemoryNotificationStore();
    const execute = vi.fn(async () => ({ resultType: 'success' }));
    const noggin = await openMemoryNoggin();
    const actions = createNotificationActions({
      getStore: () => store,
      ...bridgesOver({ rpc: { tools: { execute } } }),
      getSelf: () => ({ collaboratorId: 'agent:copilot/me' }),
      openNoggin: async () => noggin,
      archiveChat: async () => ({ archived: true }),
      isReplyRefused: from('free-1').isRefused,
    });
    const ask = (session) => store.post({
      nogginUri: NOGGIN, collaboratorId: `agent:copilot/${session}`, sessionLink: link(session), summary: 'Split it?', allowReply: true,
    });
    const refused = await ask('tied-1');
    await expect(actions.act({ id: refused.id, action: 'reply', replyText: 'Yes' })).rejects.toMatchObject({ code: 'reply-refused' });
    expect(execute).not.toHaveBeenCalled();
    expect(store.list().map((n) => n.id)).toEqual([refused.id]);

    const fine = await ask('free-2');
    await actions.act({ id: fine.id, action: 'reply', replyText: 'Yes' });
    expect(execute).toHaveBeenCalledTimes(1);
  });
});
