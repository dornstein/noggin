import { describe, expect, it, vi } from 'vitest';
import { createMemoryNotificationStore } from '../settings/src/notifications.ts';
import { launchWithRunningCard } from './running-card.mjs';

const NOGGIN_URI = 'file:///C:/repos/noggin/.noggin.yaml';
const CHAT = 'agent:copilot/new-chat';

function start(store, overrides = {}) {
  let finish;
  let fail;
  const created = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
  const run = launchWithRunningCard({
    getStore: () => store,
    nogginUri: NOGGIN_URI,
    itemKey: 'i-1',
    skillName: 'plan',
    launch: () => created,
    identify: () => ({ collaboratorId: CHAT, sessionLink: 'agent-host-session://x?chat=new-chat', isNestedSession: true }),
    ...overrides,
  });
  return { run, finish, fail };
}

describe('launchWithRunningCard', () => {
  it('shows the card while the chat is still being created, then hands the same card to that chat', async () => {
    const store = createMemoryNotificationStore();
    const { run, finish } = start(store);
    await vi.waitFor(() => expect(store.list()).toHaveLength(1));
    const [shown] = store.list();
    expect(shown).toMatchObject({ kind: 'running', itemKey: 'i-1', skillName: 'plan' });

    finish({ mode: 'nested' });
    expect(await run).toEqual({ mode: 'nested' });
    expect(store.list()).toEqual([{
      ...shown,
      seq: expect.any(Number),
      collaboratorId: CHAT,
      sessionLink: 'agent-host-session://x?chat=new-chat',
      isNestedSession: true,
    }]);
  });

  it('takes the card down when the launch fails', async () => {
    const store = createMemoryNotificationStore();
    const { run, fail } = start(store);
    fail(new Error('no chat for you'));
    await expect(run).rejects.toThrow('no chat for you');
    expect(store.list()).toEqual([]);
  });

  it("doesn't bring the card back when the skill reports before its launch returns", async () => {
    const store = createMemoryNotificationStore();
    const { run, finish } = start(store);
    await vi.waitFor(() => expect(store.list()).toHaveLength(1));
    const report = await store.post({ nogginUri: NOGGIN_URI, itemKey: 'i-1', collaboratorId: CHAT, summary: 'Plan ready' });
    finish({ mode: 'nested' });
    await run;
    expect(store.list()).toEqual([report]);
  });

  it('still runs the skill when the card cannot be posted', async () => {
    const store = createMemoryNotificationStore();
    const logWarning = vi.fn();
    const { run, finish } = start(store, {
      getStore: () => ({ ...store, post: () => Promise.reject(new Error('disk full')) }),
      logWarning,
    });
    finish({ mode: 'nested' });
    expect(await run).toEqual({ mode: 'nested' });
    expect(logWarning).toHaveBeenCalledWith(expect.stringContaining('disk full'));
  });
});
