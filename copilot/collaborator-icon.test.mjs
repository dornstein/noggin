import { describe, expect, it } from 'vitest';
import { openMemoryNoggin } from '../engine/providers/memory.mjs';
import { COLLABORATOR_ICONS } from '../engine/noggin-api.mjs';
import { pickCollaboratorIcon } from './collaborator-icon.mjs';
import { bridgesOver } from './test-bridges.mjs';

const A = 'agent:copilot/a';
const B = 'agent:copilot/b';
const C = 'agent:copilot/c';

async function nogginWith(...ids) {
  const noggin = await openMemoryNoggin();
  for (const by of ids) await noggin.add({ title: `Work by ${by}`, by });
  return noggin;
}

/** A session whose model gives `reply`: text, or a function called with the prompt. */
function sessionReplying(reply) {
  return {
    rpc: {
      mcp: {
        executeSampling: async ({ request }) => {
          const text = typeof reply === 'function' ? await reply(request.messages[0].content.text) : reply;
          return { action: 'success', result: { content: { type: 'text', text } } };
        },
      },
    },
  };
}

const pick = (noggin, by, session) => pickCollaboratorIcon({
  noggin, by, title: 'Fix the flaky tests', askModel: bridgesOver(session).copilot.askModel, serverName: 'noggin',
});
const iconOf = (noggin, id) => noggin.collaborators.find((c) => c.id === id).icon;

describe('pickCollaboratorIcon', () => {
  it('offers only icons no active collaborator uses, and saves the best one', async () => {
    const noggin = await nogginWith(A, B, C);
    await noggin.setCollaboratorAppearance({ id: B, icon: 'bug' });
    await noggin.setCollaboratorAppearance({ id: C, icon: 'flask' });
    await noggin.archiveCollaborator({ id: C, archived: true });

    let offered;
    await pick(noggin, A, sessionReplying((prompt) => {
      offered = prompt.split('Icons: ')[1].split(', ');
      return 'Bug, flask, tools.';
    }));

    expect(offered).toEqual(COLLABORATOR_ICONS.filter((icon) => icon !== 'bug'));
    expect(iconOf(noggin, A)).toBe('flask');
  });

  it('gives two chats that join together different icons', async () => {
    const noggin = await nogginWith(A, B);
    const session = sessionReplying('bug, flask, tools');
    await Promise.all([pick(noggin, A, session), pick(noggin, B, session)]);
    expect([iconOf(noggin, A), iconOf(noggin, B)].sort()).toEqual(['bug', 'flask']);
  });

  it('keeps an icon the user chose while the model was answering', async () => {
    const noggin = await nogginWith(A);
    await pick(noggin, A, sessionReplying(async () => {
      await noggin.setCollaboratorAppearance({ id: A, icon: 'heart' });
      return 'bug, flask, tools';
    }));
    expect(iconOf(noggin, A)).toBe('heart');
  });

  it('leaves the default icon when the model names none of the icons, or the call fails', async () => {
    const noggin = await nogginWith(A);
    await pick(noggin, A, sessionReplying('unicorn'));
    const failing = { rpc: { mcp: { executeSampling: async () => ({ action: 'failure', error: 'not allowed' }) } } };
    await expect(pick(noggin, A, failing)).rejects.toThrow('not allowed');
    expect(iconOf(noggin, A)).toBeUndefined();
  });
});
