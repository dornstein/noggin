import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expandHostChats, readHostSession } from './chat-title.mjs';
import { openCanvasHostStateStore } from './host-state.mjs';
import { createOwnChatFinder } from './own-chat.mjs';

const ROOT = 'agent-host-session://ahp-session/root-1';
const linkTo = (id) => (id === 'root-1' ? ROOT : `${ROOT}?chat=${id}`);
const nested = (count, status = 'idle') => Array.from({ length: count }, (_, i) => ({ id: `n-${i + 1}`, status }));

const OWN = { resultType: 'failure', error: 'Invalid send_message input: refusing to send a message to the current chat.' };
const OTHER = { resultType: 'success', textResultForLlm: '{"action":"rejected","reason":"messageNotFound"}' };

let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-own-chat-')); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** VS Code, with `own` making the calls. Only the two calls noggin may make are answered. */
function host({ own, chats = [{ id: 'root-1', status: 'idle' }, ...nested(2)], mode = 'allow-all', answer } = {}) {
  const vs = {
    mode,
    chats,
    asked: [],
    session: {
      rpc: {
        permissions: { getMode: async () => ({ mode: vs.mode }) },
        tools: {
          execute: vi.fn(async ({ name, arguments: args }) => {
            if (name === 'get_current_session') {
              return JSON.stringify({
                session: 'ahp-session:/root-1',
                openLink: ROOT,
                title: 'Root',
                chats: vs.chats.map(({ id, ...rest }) => ({ title: id, openLink: linkTo(id), main: id === 'root-1', ...rest })),
              });
            }
            if (name !== 'send_message' || args.operation !== 'cancel') throw new Error(`noggin must not call ${name}`);
            const id = new URLSearchParams(args.session.split('?')[1]).get('chat') ?? 'root-1';
            vs.asked.push(id);
            return answer?.(id) ?? (id === own ? OWN : OTHER);
          }),
        },
      },
    },
  };
  return vs;
}

function finderFor(vs, opts = {}) {
  const found = [];
  const finder = createOwnChatFinder({
    getSession: async () => vs.session,
    getConversationId: () => 'conversation-1',
    onFound: (chat) => { found.push(chat.hostChatId); },
    filePath: path.join(dir, 'own-chats.json'),
    ...opts,
  });
  return {
    ...finder,
    found,
    async look() {
      const hostSession = await readHostSession(vs.session);
      const known = finder.known(hostSession);
      if (known) return known.hostChatId;
      finder.search(expandHostChats(hostSession));
      await finder.wait(5_000);
      return found.at(-1) ?? null;
    },
  };
}

describe('createOwnChatFinder', () => {
  it("finds itself among 40 nested chats without reading any of them, starting with the likeliest", async () => {
    const chats = [{ id: 'root-1', status: 'idle' }, ...nested(39, 'idle,archived'), { id: 'busy', status: 'inProgress' }];

    const working = host({ own: 'busy', chats });
    expect(await finderFor(working).look()).toBe('busy');
    expect(working.asked).toEqual(['busy']);

    const last = host({ own: 'n-39', chats });
    expect(await finderFor(last, { filePath: path.join(dir, 'other.json') }).look()).toBe('n-39');
    expect(last.asked).toHaveLength(41);
  });

  it("doesn't ask when the Host already says, or there's only one chat", async () => {
    const solo = host({ own: 'root-1', chats: [{ id: 'root-1', status: 'idle' }] });
    expect(await finderFor(solo).look()).toBe('root-1');
    const marked = host({ own: 'n-2', chats: [{ id: 'root-1' }, { id: 'n-1' }, { id: 'n-2', current: true }] });
    expect(await finderFor(marked).look()).toBe('n-2');
    expect([...solo.asked, ...marked.asked]).toEqual([]);
  });

  it('remembers the answer for the next process, until the chat leaves the session', async () => {
    const vs = host({ own: 'n-2' });
    expect(await finderFor(vs).look()).toBe('n-2');
    await vi.waitFor(() => expect(fs.existsSync(path.join(dir, 'own-chats.json'))).toBe(true));
    await vi.waitFor(() => expect(fs.existsSync(path.join(dir, 'own-chats.json.lock'))).toBe(false));

    vs.asked.length = 0;
    expect(await finderFor(vs).look()).toBe('n-2');
    expect(vs.asked).toEqual([]);

    // Another conversation gets its own answer.
    const sibling = host({ own: 'n-1' });
    expect(await finderFor(sibling, { getConversationId: () => 'conversation-2' }).look()).toBe('n-1');

    const moved = host({ own: 'n-9', chats: [{ id: 'root-1' }, { id: 'n-1' }, { id: 'n-9' }] });
    expect(await finderFor(moved).look()).toBe('n-9');
  });

  it('never takes an unclear answer for its own chat', async () => {
    const answers = [
      () => ({ resultType: 'failure', error: 'Session not found' }),
      () => ({ resultType: 'denied', textResultForLlm: 'The user said no' }),
      () => ({ resultType: 'success', textResultForLlm: '{"action":"cancelled"}' }),
      () => 'not JSON',
      () => { throw new Error('connection lost'); },
      () => new Promise(() => {}),
    ];
    for (const answer of answers) {
      const finder = finderFor(host({ own: 'nobody', answer }), { askTimeoutMs: 5 });
      expect(await finder.look()).toBeNull();
      expect(finder.found).toEqual([]);
    }
    expect(fs.existsSync(path.join(dir, 'own-chats.json'))).toBe(false);
  });

  it("asks nothing in a mode where the user might be asked to approve it, then finds itself once that changes", async () => {
    const vs = host({ own: 'n-1', mode: 'manual' });
    const finder = finderFor(vs);
    expect(await finder.look()).toBeNull();
    expect(vs.asked).toEqual([]);
    vs.mode = 'allow-all';
    expect(await finder.look()).toBe('n-1');
  });

  it("doesn't repeat itself on every refresh: settled chats are never asked again, unclear ones only later", async () => {
    let time = 0;
    const vs = host({ own: 'n-3', answer: (id) => (id === 'n-2' ? { resultType: 'failure', error: 'busy' } : undefined) });
    const finder = finderFor(vs, { now: () => time });
    expect(await finder.look()).toBeNull();
    expect(vs.asked).toEqual(['root-1', 'n-1', 'n-2']);

    vs.asked.length = 0;
    await finder.look();
    expect(vs.asked).toEqual([]);
    time = 31_000;
    await finder.look();
    expect(vs.asked).toEqual(['n-2']);

    // A chat that has just appeared is asked right away.
    vs.asked.length = 0;
    vs.chats = [...vs.chats, { id: 'n-3', status: 'idle' }];
    expect(await finder.look()).toBe('n-3');
    expect(vs.asked).toEqual(['n-3']);
  });

  it("doesn't hold up whoever is waiting, and shares one search", async () => {
    let release;
    const vs = host({ own: 'n-1', answer: () => new Promise((resolve) => { release = () => resolve(OWN); }) });
    const finder = finderFor(vs);
    const chats = expandHostChats(await readHostSession(vs.session));
    finder.search(chats);
    finder.search(chats);
    await finder.wait(10);
    expect(finder.found).toEqual([]);
    expect(vs.asked).toEqual(['root-1']);
    release();
    await finder.wait(5_000);
    expect(finder.found).toEqual(['root-1']);
  });
});

it("still gives new nested chats the root chat's open noggin when the root is identified after its panel opened", async () => {
  const filePath = path.join(dir, 'canvas-state.json');
  const root = openCanvasHostStateStore({ filePath, sessionKey: 'root-conversation', hostSessionKey: 'root-1' });
  await root.ensureOpen('file:///c:/plan.yaml');
  root.setHostSessionContext({ hostSessionKey: 'root-1', isMainHostChat: true });
  await root.syncRootSeed();

  const chat = openCanvasHostStateStore({ filePath, sessionKey: 'nested-conversation', hostSessionKey: 'root-1' });
  expect((await chat.seedFromRootIfEmpty('root-1')).focusedUri).toBe('file:///c:/plan.yaml');
});
