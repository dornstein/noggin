// Bulk and rich `add` tests: subtrees, sibling batches, rich initial fields,
// intra-batch %ref prerequisites, atomicity, invariants, and formatting.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { verbs, NogginError, formatAddResult } from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';

function makeNoggin() {
  let k = 0;
  return openMemoryNoggin({
    newKey: () => `k-${++k}`,
    now: () => new Date('2026-12-08T12:00:00.000Z'),
  });
}

describe('engine: bulk and rich add', () => {
  it('supports rich fields on a single-item add', async () => {
    const n = await makeNoggin();
    const pre = (await n.add({ by: 'user', title: 'Prereq' })).targetKey;
    const res = await n.add({
      by: 'agent:test',
      title: 'Rich item',
      status: 'in_progress',
      paused: true,
      notes: ['First note', 'Second note'],
      attachments: [
        'https://example.com/spec',
        { target: 'docs/plan.md', label: 'Plan' },
        'https://example.com/spec', // deduplicated
      ],
      prerequisites: [pre],
    });
    assert.deepEqual(res.addedKeys, ['k-2']);
    assert.equal(res.refs, undefined);
    const item = n.findByKey('k-2');
    assert.equal(item.status, 'in_progress');
    assert.equal(item.paused, true);
    assert.deepEqual(item.after, [pre]);
    assert.deepEqual(item.attachments, [
      { target: 'https://example.com/spec' },
      { target: 'docs/plan.md', label: 'Plan' },
    ]);
    assert.deepEqual(
      item.history.map((h) => [h.kind, h.to ?? h.paused ?? h.text ?? null]),
      [
        ['created', null],
        ['status', 'in_progress'],
        ['paused', true],
        ['note', 'First note'],
        ['note', 'Second note'],
      ],
    );
    await n.dispose();
  });

  it('creates a nested subtree atomically with intra-batch %refs', async () => {
    const n = await makeNoggin();
    const changeEvents = [];
    n.onDidChange((changes) => changeEvents.push(changes));

    const res = await n.add({
      by: 'agent:test',
      title: 'Feature',
      status: 'in_progress',
      children: [
        { ref: '%design', title: 'Design', status: 'done' },
        {
          ref: '%engine',
          title: 'Engine',
          prerequisites: ['%design'],
          children: [
            { ref: '%tests', title: 'Tests', prerequisites: ['%engine'] },
          ],
        },
        { title: 'Docs', prerequisites: ['%engine', '%tests'] },
      ],
    });

    assert.equal(changeEvents.length, 1);
    assert.equal(res.targetKey, 'k-1');
    assert.deepEqual(res.addedKeys, ['k-1', 'k-2', 'k-3', 'k-4', 'k-5']);
    assert.deepEqual(res.refs, { '%design': 'k-2', '%engine': 'k-3', '%tests': 'k-4' });
    assert.equal(n.pathOf(n.findByKey('k-4')), '1.2.1');
    assert.deepEqual(n.findByKey('k-3').after, ['k-2']);
    assert.deepEqual(n.findByKey('k-5').after, ['k-3', 'k-4']);

    const text = formatAddResult(res);
    assert.equal(text, [
      '- 1 ◑ Feature [k-1]',
      '  - 1.1 ✓ Design [k-2]',
      '  - 1.2 ○ Engine [k-3]',
      '    - prerequisites:',
      '      - 1.1 ✓ Design [k-2]',
      '    - 1.2.1 ⊖ Tests [k-4]',
      '      - prerequisites:',
      '        - 1.2 ○ Engine [k-3]',
      '  - 1.3 ⊖ Docs [k-5]',
      '    - prerequisites:',
      '      - 1.2 ○ Engine [k-3]',
      '      - 1.2.1 ⊖ Tests [k-4]',
      '',
    ].join('\n'));
    await n.dispose();
  });

  it('places multi-sibling items in order for into, before, and after', async () => {
    const n = await makeNoggin();
    const a = (await n.add({ by: 'u', title: 'A' })).targetKey;
    const b = (await n.add({ by: 'u', title: 'B' })).targetKey;
    const c = (await n.add({ by: 'u', title: 'C' })).targetKey;

    const intoRes = await n.add({
      by: 'u',
      placement: { kind: 'into', anchor: a },
      items: [
        { title: 'A1', children: [{ title: 'A1a' }] },
        { title: 'A2' },
      ],
    });
    assert.deepEqual(n.childrenOf(a).map((x) => x.title), ['A1', 'A2']);
    assert.equal(formatAddResult(intoRes), [
      '- 1.1 ○ A1 [k-4]',
      '  - 1.1.1 ○ A1a [k-5]',
      '- 1.2 ○ A2 [k-6]',
      '',
    ].join('\n'));

    await n.add({
      by: 'u',
      placement: { kind: 'before', anchor: b },
      items: [{ title: 'Before1' }, { title: 'Before2' }],
    });
    assert.deepEqual(n.roots.map((x) => x.title), ['A', 'Before1', 'Before2', 'B', 'C']);

    await n.add({
      by: 'u',
      placement: { kind: 'after', anchor: b },
      items: [{ title: 'After1' }, { title: 'After2' }],
    });
    assert.deepEqual(n.roots.map((x) => x.title), ['A', 'Before1', 'Before2', 'B', 'After1', 'After2', 'C']);
    assert.equal(n.findByKey(c).title, 'C');
    await n.dispose();
  });

  it('enforces done-item invariants and rolls back atomically on any failure', async () => {
    const n = await makeNoggin();
    const openPre = (await n.add({ by: 'u', title: 'Open prereq' })).targetKey;
    const initialCount = n.items.length;

    // done parent with open child
    await assert.rejects(
      n.add({ by: 'u', title: 'Parent', status: 'done', children: [{ title: 'Open kid' }] }),
      (e) => e instanceof NogginError && e.code === 'open-descendants',
    );
    // done item with open existing prereq
    await assert.rejects(
      n.add({ by: 'u', title: 'Closed', status: 'done', prerequisites: [openPre] }),
      (e) => e instanceof NogginError && e.code === 'open-prerequisites',
    );
    // done item with open in-batch prereq
    await assert.rejects(
      n.add({
        by: 'u',
        items: [
          { ref: '%first', title: 'Still open' },
          { title: 'Closed', status: 'done', prerequisites: ['%first'] },
        ],
      }),
      (e) => e instanceof NogginError && e.code === 'open-prerequisites',
    );
    // done + paused refused
    await assert.rejects(
      n.add({ by: 'u', title: 'Bad', status: 'done', paused: true }),
      (e) => e instanceof NogginError && e.code === 'option-misused',
    );
    // cycle among %refs
    await assert.rejects(
      n.add({
        by: 'u',
        items: [
          { ref: '%a', title: 'A', prerequisites: ['%b'] },
          { ref: '%b', title: 'B', prerequisites: ['%a'] },
        ],
      }),
      (e) => e instanceof NogginError && e.code === 'cycle',
    );
    // self-cycle via %ref
    await assert.rejects(
      n.add({ by: 'u', ref: '%self', title: 'Self', prerequisites: ['%self'] }),
      (e) => e instanceof NogginError && e.code === 'cycle',
    );
    // unknown %ref
    await assert.rejects(
      n.add({ by: 'u', title: 'Missing ref', prerequisites: ['%nope'] }),
      (e) => e instanceof NogginError && e.code === 'item-not-found',
    );
    // duplicate %ref
    await assert.rejects(
      n.add({
        by: 'u',
        items: [
          { ref: '%dup', title: 'One' },
          { ref: '%dup', title: 'Two' },
        ],
      }),
      (e) => e instanceof NogginError && e.code === 'option-misused',
    );
    // bad %ref format (missing %)
    await assert.rejects(
      n.add({ by: 'u', ref: 'no-percent', title: 'Bad ref' }),
      (e) => e instanceof NogginError && e.code === 'option-misused',
    );
    // items + title mutually exclusive
    await assert.rejects(
      verbs.add(n, { by: 'u', title: 'Both', items: [{ title: 'One' }] }),
      (e) => e instanceof NogginError && e.code === 'option-misused',
    );

    // Nothing leaked into the document from any rejected call.
    assert.equal(n.items.length, initialCount);

    // A done parent whose children and prerequisites are all done succeeds.
    const ok = await n.add({
      by: 'u',
      items: [
        { ref: '%p', title: 'Done pre', status: 'done' },
        {
          title: 'Done parent',
          status: 'done',
          prerequisites: ['%p'],
          children: [{ title: 'Done kid', status: 'done' }],
        },
      ],
    });
    assert.equal(ok.addedKeys.length, 3);
    assert.equal(n.findByKey(ok.addedKeys[1]).status, 'done');
    await n.dispose();
  });
});
