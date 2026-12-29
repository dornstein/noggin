// Run by state-db.test.ts as a separate process, so it can be killed or
// frozen partway through a change.
//
//   node state-db-worker.mjs '{"path": "...", "mode": "..."}'

import { openStateDb } from '../src/state-db.ts';

const freeze = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const say = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

const MODES = {
  /**
   * One change after another, reporting each once it's saved. Each replaces
   * this worker's two cards, which have to match, and adds a request.
   */
  async change(state, { name, cards, count }) {
    say({ ready: name });
    for (let i = 0; i < count; i += 1) {
      const id = `${name}-${i}`;
      await state.cards.mutate((doc) => {
        const seq = doc.seq + 1;
        const card = (half) => ({
          id: `${cards}-${half}`, seq, nogginUri: 'file:///c:/n.yaml', collaboratorId: name, summary: id, allowReply: true,
          createdAt: '2026-12-27T00:00:00.000Z', updatedAt: '2026-12-27T00:00:00.000Z',
        });
        const others = doc.notifications.filter((n) => !n.id.startsWith(`${cards}-`));
        return { doc: { ...doc, seq, notifications: [...others, card('a'), card('b')] }, result: undefined };
      });
      await state.archiveRequests.mutate((requests) => ({
        requests: [...requests, { id, chat: name, requestedAt: i, requestedBy: name, refusedBy: [] }],
        result: undefined,
      }));
      say({ saved: id });
    }
  },

  /** Save the same kind of detail over and over, in one row that others save to and in one of its own. */
  async save(state, { name, detail, count }) {
    say({ ready: name });
    for (let i = 0; i < count; i += 1) {
      const at = new Date(i * 1000).toISOString();
      const changes = detail === 'folder'
        ? { host: 'h', workspace: `/${i}` }
        : { reading: { nogginUri: 'file:///n.yaml', key: `i-${i}`, at } };
      await state.collaborators.save('shared', changes);
      await state.collaborators.save(name, { seenAt: at, ...changes });
    }
  },

  /** Die in the middle of a change. */
  async die(state) {
    await state.cards.mutate(() => process.kill(process.pid, 'SIGKILL'));
  },

  /** Stop dead in the middle of a change, then carry on. */
  async freeze(state, { forMs }) {
    await state.archiveRequests.mutate((requests) => {
      say({ frozen: true });
      freeze(forMs);
      return { requests: [...requests, { id: 'frozen', chat: 'c', requestedAt: 1, requestedBy: 'c', refusedBy: [] }], result: undefined };
    });
  },
};

const { mode, path, ...opts } = JSON.parse(process.argv[2]);
const state = openStateDb({ path });
await MODES[mode](state, opts);
state.dispose();
