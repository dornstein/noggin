import { verbs } from '../engine/noggin-api.mjs';
import { openMemoryNoggin } from '../engine/providers/memory.mjs';
import { formatSummaryLine, mergeChanges, snapshot, toolChanges } from './summary.mjs';

const BY = 'agent:copilot/s1';
const EM2 = '\u2003\u2003';

// One verb run the way extension.mjs runs a tool call, folded into `turn`.
async function call(n, turn, toolName, run) {
  const before = snapshot(n);
  const data = await run();
  mergeChanges(turn, toolChanges(toolName, { data, before, after: snapshot(n) }));
}

describe('summary line', () => {
  it('lists each item once, by its most significant change, in the order first changed', async () => {
    const n = await openMemoryNoggin();
    await verbs.add(n, { by: BY, title: 'Fix parsing' });
    await verbs.add(n, { by: BY, title: 'Desktop polish' });
    const turn = new Map();
    await call(n, turn, 'noggin_add', () => verbs.add(n, { by: BY, title: 'Add the verb' }));
    await call(n, turn, 'noggin_edit', () => verbs.edit(n, { by: BY, path: '3', status: 'in_progress' }));
    await call(n, turn, 'noggin_edit', () => verbs.edit(n, { by: BY, path: '1', status: 'in_progress' }));
    await call(n, turn, 'noggin_note', () => verbs.note(n, { by: BY, path: '1', text: 'found it' }));
    await call(n, turn, 'noggin_done', () => verbs.done(n, { by: BY, path: '1' }));
    await call(n, turn, 'noggin_edit', () => verbs.edit(n, { by: BY, path: '2', paused: true }));
    expect(formatSummaryLine(turn.values())).toBe(
      `\\+ \`Add the verb\`${EM2}$\\color{seagreen}{\\text{✓}}$ \`Fix parsing\`${EM2}$\\color{darkgoldenrod}{\\text{⦷}}$ \`Desktop polish\``,
    );
    await n.dispose();
  });

  it('lists a deleted subtree item by item, without the links it took along', async () => {
    const n = await openMemoryNoggin();
    await verbs.add(n, { by: BY, title: 'Parent' });
    await verbs.add(n, { by: BY, title: 'Child', placement: { kind: 'into', anchor: '1' } });
    await verbs.add(n, { by: BY, title: 'Other' });
    await verbs.link(n, { by: BY, path: '1.1', placement: { kind: 'into', anchor: '2' } });
    const turn = new Map();
    await call(n, turn, 'noggin_delete', () => verbs.delete(n, { by: BY, path: '1', recursive: true }));
    expect(formatSummaryLine(turn.values())).toBe(`× \`Parent\`${EM2}× \`Child\``);
    await n.dispose();
  });

  it('shows a move within one parent, a rename as a word, and a title with backticks as a valid code span', async () => {
    const n = await openMemoryNoggin();
    await verbs.add(n, { by: BY, title: 'First' });
    await verbs.add(n, { by: BY, title: 'Second' });
    const turn = new Map();
    await call(n, turn, 'noggin_move', () => verbs.move(n, { by: BY, path: '2', placement: { kind: 'before', anchor: '1' } }));
    await call(n, turn, 'noggin_edit', () => verbs.edit(n, { by: BY, path: '2', title: 'Use `x` here' }));
    expect(formatSummaryLine(turn.values())).toBe(`→ \`Second\`${EM2}renamed \`\` Use \`x\` here \`\``);
    await n.dispose();
  });
});
