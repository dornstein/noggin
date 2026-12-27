import { describe, expect, it, vi } from 'vitest';
import { openMemoryNoggin } from '../engine/providers/memory.mjs';
import { addCollaborator, createCollaboratorSync } from './collaborator-sync.mjs';

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const MAIN = uuid(1);
const NESTED = uuid(2);
const by = (id) => `agent:copilot/${id}`;

/** VS Code's chats. Sessions that are archived as a whole aren't listed. */
function vscode() {
  const chats = new Map();
  const add = (hostChatId, hostSessionId) => chats.set(hostChatId, { hostChatId, hostSessionId, isArchived: false, harness: 'copilot' });
  add(MAIN, MAIN);
  add(NESTED, MAIN);
  const inSession = (id) => [...chats.values()].filter((c) => c.hostSessionId === id).map((c) => ({ ...c }));
  return {
    chats,
    set: (id, isArchived) => { chats.get(id).isArchived = isArchived; },
    list: () => [...new Set([...chats.values()].map((c) => c.hostSessionId))]
      .filter((id) => !chats.get(id).isArchived)
      .flatMap(inSession),
    lookUpSession: vi.fn(async (id) => inSession(id)),
  };
}

async function setup() {
  const host = vscode();
  const noggin = await openMemoryNoggin();
  for (const id of [MAIN, NESTED]) await noggin.add({ title: 'Work', by: by(id) });
  const onArchived = vi.fn();
  const sync = createCollaboratorSync({ lookUpSession: host.lookUpSession, onArchived });
  const refresh = async (listed = host.list()) => {
    await sync.look(listed);
    await sync.identify(noggin);
    await sync.copyTo(noggin);
    sync.forgetDeleted();
  };
  const isArchived = (id) => noggin.collaborators.find((c) => c.id === id)?.archived === true;
  await refresh();
  return { host, noggin, sync, refresh, isArchived, onArchived };
}

describe('addCollaborator', () => {
  it('saves a chat that has not used the noggin yet, once, so it can be customized', async () => {
    const noggin = await openMemoryNoggin();
    expect(await addCollaborator(noggin, { id: by(NESTED), name: '✦ status: Ship it' })).toBe(true);
    await noggin.setCollaboratorAppearance({ id: by(NESTED), color: 4, icon: 'heart' });
    expect(await addCollaborator(noggin, { id: by(NESTED), name: 'Something else' })).toBe(false);
    expect(noggin.collaborators).toEqual([expect.objectContaining({ id: by(NESTED), name: '✦ status: Ship it', color: 4, icon: 'heart' })]);
  });

  it("leaves a noggin it can't write alone", async () => {
    const transact = vi.fn();
    expect(await addCollaborator({ readOnly: true, transact }, { id: by(NESTED) })).toBe(false);
    expect(transact).not.toHaveBeenCalled();
  });
});

describe('createCollaboratorSync', () => {
  it('follows a chat every time it is archived and unarchived in VS Code', async () => {
    const { host, refresh, isArchived, onArchived } = await setup();
    for (let i = 1; i <= 2; i++) {
      host.set(NESTED, true);
      await refresh();
      expect(isArchived(by(NESTED))).toBe(true);
      expect(onArchived).toHaveBeenCalledTimes(i);

      host.set(NESTED, false);
      await refresh();
      await refresh();
      expect(isArchived(by(NESTED))).toBe(false);
    }
    expect(isArchived(by(MAIN))).toBe(false);
  });

  it('follows a whole session, which VS Code stops listing', async () => {
    const { host, refresh, isArchived } = await setup();
    host.set(MAIN, true);
    host.set(NESTED, true);
    await refresh();
    expect([isArchived(by(MAIN)), isArchived(by(NESTED))]).toEqual([true, true]);
  });

  it('doesn\'t bring back a chat archived while VS Code was still answering', async () => {
    const { host, noggin, refresh, isArchived } = await setup();
    const before = host.list();
    host.set(NESTED, true);
    await noggin.archiveCollaborator({ id: by(NESTED) });
    await refresh(before);
    expect(isArchived(by(NESTED))).toBe(true);
    await refresh();
    expect(isArchived(by(NESTED))).toBe(true);
  });

  it('re-archives the collaborator of an archived chat that goes on using the noggin', async () => {
    const { host, noggin, sync, refresh, isArchived } = await setup();
    host.set(NESTED, true);
    await refresh();
    await noggin.add({ title: 'More work', by: by(NESTED) });
    expect(isArchived(by(NESTED))).toBe(false);
    await sync.copyTo(noggin);
    expect(isArchived(by(NESTED))).toBe(true);
  });

  it('archives the collaborator of a chat it saw deleted, once', async () => {
    const { host, noggin, refresh, isArchived } = await setup();
    host.chats.delete(NESTED);
    await refresh();
    expect(isArchived(by(NESTED))).toBe(true);

    await noggin.archiveCollaborator({ id: by(NESTED), archived: false });
    await refresh();
    expect(isArchived(by(NESTED))).toBe(false);
  });

  it('leaves alone collaborators whose chats VS Code doesn\'t know, or can\'t tell it about', async () => {
    const { host, noggin, refresh } = await setup();
    const elsewhere = by(uuid(9));
    await noggin.add({ title: 'Work', by: elsewhere });
    await noggin.add({ title: 'Work', by: 'agent:claude-code' });
    await noggin.archiveCollaborator({ id: 'agent:claude-code' });
    host.lookUpSession.mockResolvedValue(null);
    const before = structuredClone(noggin.collaborators);

    await refresh([]);
    await refresh([]);
    expect(noggin.collaborators).toEqual(before);
  });

  it('writes nothing when everything already matches', async () => {
    const { noggin, refresh } = await setup();
    const transact = vi.spyOn(noggin, 'transact');
    await refresh();
    expect(transact).not.toHaveBeenCalled();
  });
});
