import { describe, expect, it, vi } from 'vitest';
import { createMemoryNotificationStore } from '../settings/src/notifications.ts';
import { createNotificationReconciler, isAgentHostSessionLink } from './notification-reconciler.mjs';

const NOGGIN_URI = 'file:///C:/repos/noggin/.noggin.yaml';

describe('createNotificationReconciler', () => {
  it('clears notifications from archived read-only nested chats independent of doc.collaborators', async () => {
    const store = createMemoryNotificationStore();
    const archivedNotif = await store.post({
      nogginUri: NOGGIN_URI,
      itemKey: 'i-52',
      collaboratorId: 'agent:copilot/readonly-nested',
      sessionLink: 'agent-host-session://ahp/sess-1?chat=readonly-nested',
      isNestedSession: true,
      summary: 'Explain summary ready',
    });
    const activeNotif = await store.post({
      nogginUri: NOGGIN_URI,
      itemKey: 'i-52',
      collaboratorId: 'agent:copilot/active-nested',
      sessionLink: 'agent-host-session://ahp/sess-1?chat=active-nested',
      isNestedSession: true,
      summary: 'Still open',
    });

    const reconciler = createNotificationReconciler({ getStore: () => store });
    const res = await reconciler.reconcileWithHostChats([
      { hostChatId: 'readonly-nested', harness: 'copilot', isArchived: true, busy: false },
      { hostChatId: 'active-nested', harness: 'copilot', isArchived: false, busy: false },
    ]);
    expect(res.dismissedIds).toEqual([archivedNotif.id]);
    expect(store.list().map((n) => n.id)).toEqual([activeNotif.id]);
    store.dispose();
  });

  it("keeps an unanswered notification whatever its chat does", async () => {
    const store = createMemoryNotificationStore();
    const question = await store.post({ nogginUri: NOGGIN_URI, itemKey: 'i-10', collaboratorId: 'agent:copilot/peer-1', summary: 'Which one?' });
    const reconciler = createNotificationReconciler({ getStore: () => store });
    for (const busy of [true, false, true, false]) {
      await reconciler.reconcileWithHostChats([{ hostChatId: 'peer-1', harness: 'copilot', isArchived: false, busy }]);
    }
    expect(store.list()).toEqual([question]);
    store.dispose();
  });

  it("settles a running card once its chat has stayed idle, and one whose launch was abandoned", async () => {
    let clock = Date.now() + 1000;
    const wait = (ms) => { clock += ms; };
    const store = createMemoryNotificationStore();
    const card = { kind: 'running', nogginUri: NOGGIN_URI, itemKey: 'i-1' };
    await store.post({ ...card, collaboratorId: 'agent:copilot/peer-1', skillName: 'plan' });
    const launching = await store.post({ ...card, itemKey: 'i-2', collaboratorId: 'agent:copilot/pending-plan-1', run: { origin: 'item', phase: 'starting', request: 'nr-1' } });
    const reconciler = createNotificationReconciler({ getStore: () => store, now: () => clock });
    const look = (busy, opts, status) => reconciler.reconcileWithHostChats([{ hostChatId: 'peer-1', harness: 'copilot', isArchived: false, busy, status }], opts);

    await look(false);
    await look(true);
    wait(10_000);
    await look(false);
    // Waiting for an answer in the chat is partway through, not idle.
    await look(false, {}, 'inputNeeded');
    expect(store.list({ itemKey: 'i-1' })[0].run.phase).toBe('blocked');
    await look(true, {}, 'inProgress');
    expect(store.list({ itemKey: 'i-1' })[0].run.phase).toBeUndefined();
    await look(false);
    // Asked before the card went up, so it says nothing about it.
    await look(false, { polledAt: Date.now() - 60_000 });
    wait(9_000);
    await look(false);
    // Nobody looked for a while, so the chat may have been busy in between.
    wait(60_000);
    await look(false);
    expect(store.list({ kind: 'running' })).toHaveLength(2);
    wait(10_000);
    await look(false);
    expect(store.list()).toEqual([launching, expect.objectContaining({ itemKey: 'i-1', skillName: 'plan', summary: 'Seems to have stopped without posting a result' })]);

    clock += 900_000;
    await look(false);
    expect(store.list({ itemKey: 'i-2' })).toEqual([expect.objectContaining({ summary: 'Failed', body: 'It never reached its chat.' })]);
    store.dispose();
  });

  it("gives a chat longer to start on what it was sent", async () => {
    let clock = Date.now() + 1000;
    const store = createMemoryNotificationStore();
    await store.post({ kind: 'running', nogginUri: NOGGIN_URI, itemKey: 'i-1', collaboratorId: 'agent:copilot/peer-1', run: { origin: 'item', phase: 'starting', delivered: true, request: 'Yes' } });
    const reconciler = createNotificationReconciler({ getStore: () => store, now: () => clock });
    for (let looks = 0; looks < 12; looks += 1) {
      await reconciler.reconcileWithHostChats([{ hostChatId: 'peer-1', harness: 'copilot', isArchived: false, busy: false }]);
      expect(store.list()[0].kind).toBe('running');
      clock += 10_000;
    }
    await reconciler.reconcileWithHostChats([{ hostChatId: 'peer-1', harness: 'copilot', isArchived: false, busy: false }]);
    expect(store.list()[0].summary).toBe('No sign this chat has started');
    store.dispose();
  });

  it('settles a card in a session only seen by asking about it now and then', async () => {
    let clock = Date.now() + 1000;
    const store = createMemoryNotificationStore();
    await store.post({ kind: 'running', nogginUri: NOGGIN_URI, itemKey: 'i-1', collaboratorId: 'agent:copilot/far', sessionLink: 'agent-host-session://ahp/s?chat=far', isNestedSession: true, run: { origin: 'item' } });
    const reconciler = createNotificationReconciler({
      getStore: () => store,
      probeHostSessionById: async () => [{ hostChatId: 'far', harness: 'copilot', isArchived: false, busy: false }],
      now: () => clock,
    });
    await reconciler.reconcileWithHostChats([]);
    clock += 50_000;
    await reconciler.reconcileWithHostChats([]);
    expect(store.list()[0].summary).toBe('Seems to have stopped without posting a result');
    store.dispose();
  });

  it('probes missing Agent Host sessions for archive/delete (respecting grace window & RPC errors) while preserving CLI/MCP notifications', async () => {
    let clock = Date.parse('2026-12-19T12:00:00.000Z');
    const store = createMemoryNotificationStore([
      {
        id: 'ntf-cli',
        seq: 1,
        nogginUri: NOGGIN_URI,
        collaboratorId: 'agent:claude-code',
        summary: 'CLI MCP check-in',
        allowReply: false,
        createdAt: '2026-12-19T11:50:00.000Z',
        updatedAt: '2026-12-19T11:50:00.000Z',
      },
      {
        id: 'ntf-deleted-old',
        seq: 2,
        nogginUri: NOGGIN_URI,
        collaboratorId: 'agent:copilot/chat-gone',
        sessionLink: 'agent-host-session://ahp/sess-gone?chat=chat-gone',
        isNestedSession: true,
        summary: 'Old deleted chat',
        allowReply: true,
        createdAt: '2026-12-19T11:58:00.000Z',
        updatedAt: '2026-12-19T11:58:00.000Z',
      },
      {
        id: 'ntf-deleted-fresh',
        seq: 3,
        nogginUri: NOGGIN_URI,
        collaboratorId: 'agent:copilot/chat-fresh',
        sessionLink: 'agent-host-session://ahp/sess-fresh?chat=chat-fresh',
        isNestedSession: true,
        summary: 'Fresh chat not indexed yet',
        allowReply: true,
        createdAt: '2026-12-19T11:59:50.000Z',
        updatedAt: '2026-12-19T11:59:50.000Z',
      },
      {
        id: 'ntf-probe-error',
        seq: 4,
        nogginUri: NOGGIN_URI,
        collaboratorId: 'agent:copilot/chat-err',
        sessionLink: 'agent-host-session://ahp/sess-err?chat=chat-err',
        isNestedSession: true,
        summary: 'Transient probe failure',
        allowReply: true,
        createdAt: '2026-12-19T11:50:00.000Z',
        updatedAt: '2026-12-19T11:50:00.000Z',
      },
      {
        id: 'ntf-other-ws-archived',
        seq: 5,
        nogginUri: NOGGIN_URI,
        collaboratorId: 'agent:copilot/chat-other-ws',
        sessionLink: 'agent-host-session://ahp/sess-other-ws?chat=chat-other-ws',
        isNestedSession: true,
        summary: 'Archived in another workspace',
        allowReply: true,
        createdAt: '2026-12-19T11:59:55.000Z',
        updatedAt: '2026-12-19T11:59:55.000Z',
      },
    ]);

    const probeHostSessionById = vi.fn(async (hsId) => {
      if (hsId === 'sess-gone') return [];
      if (hsId === 'sess-fresh') return [];
      if (hsId === 'sess-err') return null; // transient RPC failure
      if (hsId === 'sess-other-ws') {
        return [{ hostChatId: 'chat-other-ws', harness: 'copilot', isArchived: true, busy: false }];
      }
      return [];
    });

    const reconciler = createNotificationReconciler({
      getStore: () => store,
      probeHostSessionById,
      graceMs: 30_000,
      probeTtlMs: 45_000,
      now: () => clock,
    });

    expect(isAgentHostSessionLink('agent-host-session://ahp/123')).toBe(true);
    expect(isAgentHostSessionLink('https://example.com')).toBe(false);

    const res1 = await reconciler.reconcileWithHostChats([]);
    expect(res1.dismissedIds).toEqual(['ntf-deleted-old', 'ntf-other-ws-archived']);
    expect(store.list().map((n) => n.id)).toEqual(['ntf-cli', 'ntf-deleted-fresh', 'ntf-probe-error']);
    expect(probeHostSessionById).toHaveBeenCalledTimes(4);

    // Within TTL -> no re-probe
    clock += 10_000;
    await reconciler.reconcileWithHostChats([]);
    expect(probeHostSessionById).toHaveBeenCalledTimes(4);

    // After TTL & grace window -> fresh missing session is now cleared, CLI & error still preserved
    clock += 45_000;
    const res2 = await reconciler.reconcileWithHostChats([]);
    expect(res2.dismissedIds).toEqual(['ntf-deleted-fresh']);
    expect(store.list().map((n) => n.id)).toEqual(['ntf-cli', 'ntf-probe-error']);
    store.dispose();
  });

  it('uses seq-guarded dismissals so a concurrent in-place replacement during probing is not clobbered', async () => {
    const store = createMemoryNotificationStore();
    const original = await store.post({
      nogginUri: NOGGIN_URI,
      itemKey: 'i-7',
      collaboratorId: 'agent:copilot/chat-race',
      sessionLink: 'agent-host-session://ahp/sess-race?chat=chat-race',
      isNestedSession: true,
      summary: 'Old card',
    });

    const reconciler = createNotificationReconciler({
      getStore: () => store,
      probeHostSessionById: async () => {
        // Simulate a concurrent replacement landing while the probe is in flight.
        await store.post({
          nogginUri: NOGGIN_URI,
          itemKey: 'i-7',
          collaboratorId: 'agent:copilot/chat-race',
          sessionLink: 'agent-host-session://ahp/sess-race?chat=chat-race',
          isNestedSession: true,
          summary: 'Fresh replacement card',
        });
        return [{ hostChatId: 'chat-race', harness: 'copilot', isArchived: true, busy: false }];
      },
    });

    const res = await reconciler.reconcileWithHostChats([]);
    expect(res.dismissedIds).toEqual([]);
    expect(store.get(original.id)?.summary).toBe('Fresh replacement card');
    store.dispose();
  });
});
