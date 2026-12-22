import { describe, expect, it, vi } from 'vitest';
import { createMemoryNotificationStore } from '../settings/src/notifications.ts';
import { createNotificationReconciler, isAgentHostSessionLink } from './notification-reconciler.mjs';

const NOGGIN_URI = 'file:///C:/repos/noggin/.noggin.yaml';

describe('createNotificationReconciler', () => {
  it('clears only kind: notification (preserving running) when the user submits a prompt in self chat', async () => {
    const store = createMemoryNotificationStore();
    const n1 = await store.post({
      nogginUri: NOGGIN_URI,
      itemKey: 'i-1',
      collaboratorId: 'agent:copilot/self-chat',
      summary: 'Question waiting for answer',
    });
    const running = await store.post({
      kind: 'running',
      nogginUri: NOGGIN_URI,
      itemKey: 'i-2',
      collaboratorId: 'agent:copilot/self-chat',
      skillName: 'plan',
      summary: 'Running plan…',
    });
    const other = await store.post({
      nogginUri: NOGGIN_URI,
      itemKey: 'i-3',
      collaboratorId: 'agent:copilot/peer-chat',
      summary: 'Peer waiting',
    });

    const reconciler = createNotificationReconciler({ getStore: () => store });
    const res = await reconciler.clearHandledBySelf('agent:copilot/self-chat');
    expect(res.dismissedIds).toEqual([n1.id]);
    expect(store.list().map((n) => n.id)).toEqual([running.id, other.id]);
    store.dispose();
  });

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

  it('clears peer notifications on idle -> busy transition without clearing an in-place replacement', async () => {
    const store = createMemoryNotificationStore();
    const peer = await store.post({
      nogginUri: NOGGIN_URI,
      itemKey: 'i-10',
      collaboratorId: 'agent:copilot/peer-1',
      summary: 'Turn 1 complete',
    });
    const self = await store.post({
      nogginUri: NOGGIN_URI,
      itemKey: 'i-11',
      collaboratorId: 'agent:copilot/self-1',
      summary: 'Self check-in',
    });

    const reconciler = createNotificationReconciler({ getStore: () => store });

    // Poll 1: peer is still busy finishing Turn 1 -> do NOT clear.
    await reconciler.reconcileWithHostChats([
      { hostChatId: 'peer-1', harness: 'copilot', isArchived: false, busy: true },
      { hostChatId: 'self-1', harness: 'copilot', isArchived: false, busy: false },
    ], { selfCollaboratorId: 'agent:copilot/self-1' });
    expect(store.list()).toHaveLength(2);

    // Poll 2: peer goes idle -> recorded in sawIdle, still visible.
    await reconciler.reconcileWithHostChats([
      { hostChatId: 'peer-1', harness: 'copilot', isArchived: false, busy: false },
      { hostChatId: 'self-1', harness: 'copilot', isArchived: false, busy: false },
    ], { selfCollaboratorId: 'agent:copilot/self-1' });
    expect(store.list()).toHaveLength(2);

    // If peer replaces the notification in place (seq bumps) while busy, keep it!
    await store.post({
      nogginUri: NOGGIN_URI,
      itemKey: 'i-10',
      collaboratorId: 'agent:copilot/peer-1',
      summary: 'Turn 2 complete',
    });
    await reconciler.reconcileWithHostChats([
      { hostChatId: 'peer-1', harness: 'copilot', isArchived: false, busy: true },
      { hostChatId: 'self-1', harness: 'copilot', isArchived: false, busy: true },
    ], { selfCollaboratorId: 'agent:copilot/self-1' });
    expect(store.list().map((n) => n.id)).toEqual([self.id, peer.id]);

    // Now observe Turn 2 idle, then peer wakes for Turn 3 without replacing -> cleared!
    await reconciler.reconcileWithHostChats([
      { hostChatId: 'peer-1', harness: 'copilot', isArchived: false, busy: false },
    ], { selfCollaboratorId: 'agent:copilot/self-1' });
    const cleared = await reconciler.reconcileWithHostChats([
      { hostChatId: 'peer-1', harness: 'copilot', isArchived: false, busy: true },
    ], { selfCollaboratorId: 'agent:copilot/self-1' });
    expect(cleared.dismissedIds).toEqual([peer.id]);
    expect(store.list().map((n) => n.id)).toEqual([self.id]);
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
