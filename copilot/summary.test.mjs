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
    const fixKey = (await verbs.add(n, { by: BY, title: 'Fix parsing' })).targetKey;
    const deskKey = (await verbs.add(n, { by: BY, title: 'Desktop polish' })).targetKey;
    const turn = new Map();
    let addKey;
    await call(n, turn, 'noggin_add', async () => {
      const r = await verbs.add(n, { by: BY, title: 'Add the verb' });
      addKey = r.targetKey;
      return r;
    });
    await call(n, turn, 'noggin_edit', () => verbs.edit(n, { by: BY, key: addKey, status: 'in_progress' }));
    await call(n, turn, 'noggin_edit', () => verbs.edit(n, { by: BY, key: fixKey, status: 'in_progress' }));
    await call(n, turn, 'noggin_note', () => verbs.note(n, { by: BY, key: fixKey, text: 'found it' }));
    await call(n, turn, 'noggin_done', () => verbs.done(n, { by: BY, key: fixKey }));
    await call(n, turn, 'noggin_edit', () => verbs.edit(n, { by: BY, key: deskKey, paused: true }));
    expect(formatSummaryLine(turn.values())).toBe(
      `\\+ \`Add the verb\`${EM2}$\\color{seagreen}{\\text{✓}}$ \`Fix parsing\`${EM2}$\\color{darkgoldenrod}{\\text{⦷}}$ \`Desktop polish\``,
    );
    await n.dispose();
  });

  it('lists a deleted subtree item by item, without the links it took along', async () => {
    const n = await openMemoryNoggin();
    const parentKey = (await verbs.add(n, { by: BY, title: 'Parent' })).targetKey;
    const childKey = (await verbs.add(n, { by: BY, title: 'Child', placement: { kind: 'into', anchor: parentKey } })).targetKey;
    const otherKey = (await verbs.add(n, { by: BY, title: 'Other' })).targetKey;
    await verbs.link(n, { by: BY, key: childKey, placement: { kind: 'into', anchor: otherKey } });
    const turn = new Map();
    await call(n, turn, 'noggin_delete', () => verbs.delete(n, { by: BY, key: parentKey, recursive: true }));
    expect(formatSummaryLine(turn.values())).toBe(`× \`Parent\`${EM2}× \`Child\``);
    await n.dispose();
  });

  it('shows a move within one parent, a rename as a word, and a title with backticks as a valid code span', async () => {
    const n = await openMemoryNoggin();
    const firstKey = (await verbs.add(n, { by: BY, title: 'First' })).targetKey;
    const secondKey = (await verbs.add(n, { by: BY, title: 'Second' })).targetKey;
    const turn = new Map();
    await call(n, turn, 'noggin_move', () => verbs.move(n, { by: BY, key: secondKey, placement: { kind: 'before', anchor: firstKey } }));
    await call(n, turn, 'noggin_edit', () => verbs.edit(n, { by: BY, key: firstKey, title: 'Use `x` here' }));
    expect(formatSummaryLine(turn.values())).toBe(`→ \`Second\`${EM2}renamed \`\` Use \`x\` here \`\``);
    await n.dispose();
  });

  it('records attachment edits in the summary line', async () => {
    const n = await openMemoryNoggin();
    const key = (await verbs.add(n, { by: BY, title: 'Attach docs' })).targetKey;
    const turn = new Map();
    await call(n, turn, 'noggin_edit', () => verbs.edit(n, { by: BY, key, addAttachments: ['docs/spec.md'] }));
    expect(formatSummaryLine(turn.values())).toBe('attachments `Attach docs`');
    await n.dispose();
  });

  it('lists every item created by a bulk noggin_add in one transaction', async () => {
    const n = await openMemoryNoggin();
    const turn = new Map();
    await call(n, turn, 'noggin_add', () => verbs.add(n, {
      by: BY,
      title: 'Feature',
      children: [{ title: 'Step 1' }, { title: 'Step 2' }],
    }));
    expect(formatSummaryLine(turn.values())).toBe(`\\+ \`Feature\`${EM2}+ \`Step 1\`${EM2}+ \`Step 2\``);
    await n.dispose();
  });

  it('prepends the configured item.titlePrefix (path, position, key, or none) per noggin', async () => {
    const n = await openMemoryNoggin();
    const parentKey = (await verbs.add(n, { by: BY, title: 'Parent' })).targetKey;
    const childKey = (await verbs.add(n, { by: BY, title: 'Child', placement: { kind: 'into', anchor: parentKey } })).targetKey;
    const secondKey = (await verbs.add(n, { by: BY, title: 'Second child', placement: { kind: 'into', anchor: parentKey } })).targetKey;
    const turn = new Map();
    await call(n, turn, 'noggin_done', () => verbs.done(n, { by: BY, key: secondKey }));
    await call(n, turn, 'noggin_delete', () => verbs.delete(n, { by: BY, key: childKey }));

    expect(formatSummaryLine(turn.values(), { prefix: 'path' })).toBe(
      `$\\color{seagreen}{\\text{✓}}$ \`1.2 Second child\`${EM2}× \`1.1 Child\``,
    );
    expect(formatSummaryLine(turn.values(), { prefix: 'position' })).toBe(
      `$\\color{seagreen}{\\text{✓}}$ \`2 Second child\`${EM2}× \`1 Child\``,
    );
    expect(formatSummaryLine(turn.values(), { prefix: 'key' })).toBe(
      `$\\color{seagreen}{\\text{✓}}$ \`${secondKey} Second child\`${EM2}× \`${childKey} Child\``,
    );
    expect(formatSummaryLine(turn.values(), { prefix: 'none' })).toBe(
      `$\\color{seagreen}{\\text{✓}}$ \`Second child\`${EM2}× \`Child\``,
    );
    expect(formatSummaryLine(turn.values(), { prefixFor: (loc) => (loc === n.location ? 'path' : 'none') })).toBe(
      `$\\color{seagreen}{\\text{✓}}$ \`1.2 Second child\`${EM2}× \`1.1 Child\``,
    );
    await n.dispose();
  });
});
