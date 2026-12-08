// Golden tests for the text tree agents read (formatTree and friends).

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  verbs, STATE_MARKS, formatTree, formatTarget, formatDeleteResult, formatErrorText, NogginError,
} from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';

const pad = (depth) => '  '.repeat(depth);
const KEY = '[a-z0-9]+(?:-[a-z0-9]+)*';
const ROW = new RegExp(`^- (?:([1-9]\\d*(?:\\.[1-9]\\d*)*) )?([${Object.values(STATE_MARKS).join('')}]) (.*) \\[(${KEY})(?: → (${KEY}))?\\]$`, 'u');
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const NOTE_HEADER = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))(?: \((.+)\))?$/;
const HISTORY_HEADER = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))(?: \(([^)]+)\))? (.+)$/;

// A parser for the grammar in docs/site/pages/text-format.md.
// Throws on any line the grammar doesn't allow.
function parseTextTree(text) {
  const lines = text.split('\n');
  assert.equal(lines.pop(), '', 'output ends in a newline');
  let i = 0;
  const rowAt = (depth) => {
    const line = lines[i];
    if (line === undefined || !line.startsWith(`${pad(depth)}- `) || line[depth * 2] !== '-') return null;
    const m = ROW.exec(line.slice(depth * 2));
    if (!m) return null;
    i++;
    return { path: m[1] ?? null, mark: m[2], title: m[3], key: m[4], ...(m[5] ? { linkTo: m[5] } : {}) };
  };
  const entries = (depth) => {
    const out = [];
    for (let node = rowAt(depth); node; node = rowAt(depth)) {
      if (!node.linkTo) {
        if (lines[i] === `${pad(depth + 1)}- prerequisites:`) {
          i++;
          node.prerequisites = [];
          for (let p = rowAt(depth + 2); p; p = rowAt(depth + 2)) node.prerequisites.push(p);
          assert.ok(node.prerequisites.length > 0, 'prerequisites list is not empty');
        }
        if (lines[i] === `${pad(depth + 1)}- notes:`) {
          i++;
          node.notes = [];
          while (lines[i]?.startsWith(`${pad(depth + 2)}- `) && lines[i][(depth + 2) * 2] === '-') {
            const header = lines[i++].slice((depth + 2) * 2 + 2);
            const hm = NOTE_HEADER.exec(header);
            assert.ok(hm, `invalid note header: ${header}`);
            const body = [];
            while (i < lines.length && (lines[i] === '' || lines[i].startsWith(pad(depth + 3)))) {
              body.push(lines[i] === '' ? '' : lines[i].slice((depth + 3) * 2));
              i++;
            }
            node.notes.push({ timestamp: hm[1], ...(hm[2] ? { by: hm[2] } : {}), text: body.join('\n') });
          }
          assert.ok(node.notes.length > 0, 'notes list is not empty');
        }
        if (lines[i] === `${pad(depth + 1)}- history:`) {
          i++;
          node.history = [];
          while (lines[i]?.startsWith(`${pad(depth + 2)}- `) && lines[i][(depth + 2) * 2] === '-') {
            const header = lines[i++].slice((depth + 2) * 2 + 2);
            const hm = HISTORY_HEADER.exec(header);
            assert.ok(hm, `invalid history header: ${header}`);
            const body = [];
            while (i < lines.length && (lines[i] === '' || lines[i].startsWith(pad(depth + 3)))) {
              body.push(lines[i] === '' ? '' : lines[i].slice((depth + 3) * 2));
              i++;
            }
            node.history.push({ timestamp: hm[1], ...(hm[2] ? { by: hm[2] } : {}), summary: hm[3], text: body.join('\n') });
          }
          assert.ok(node.history.length > 0, 'history list is not empty');
        }
        node.children = entries(depth + 1);
      }
      out.push(node);
    }
    return out;
  };
  const tree = entries(0);
  assert.equal(i, lines.length, `line the grammar doesn't allow: ${JSON.stringify(lines[i])}`);
  return tree;
}

const T1 = '2026-12-05T14:00:00.000Z';
const T2 = '2026-12-05T15:30:00.000Z';

// One of everything: each state, a link, prerequisites, multi-line notes,
// a title with brackets, and an empty title.
const VIEW = {
  targetKey: null,
  items: [
    {
      key: 'i-a', path: '1', title: 'Ship [text] results', status: 'in_progress', waiting: false,
      prerequisites: [{ key: 'i-d', path: '2', title: 'Lock grammar', status: 'done', waiting: false }],
      history: [
        { timestamp: T1, by: 'user', kind: 'created' },
        { timestamp: T1, kind: 'note', text: 'first line\r\n\n- not a child\n  indented\n\n' },
        { timestamp: T2, kind: 'note', text: '' },
      ],
      children: [
        { key: 'i-b', path: '1.1', title: 'Paused', status: 'in_progress', paused: true, waiting: false, children: [] },
        { key: 'i-c', path: '1.2', title: 'Blocked', status: 'pending', waiting: true,
          prerequisites: [{ key: 'i-e', path: '3', title: '', status: 'pending', waiting: false }] },
        { key: 'l-x', path: '1.3', linkTo: 'i-d', linkPath: '2', title: 'Lock grammar', status: 'done', waiting: false },
      ],
    },
    { key: 'i-d', path: '2', title: 'Lock grammar', status: 'done', waiting: false, children: [] },
    { key: 'i-e', path: '3', title: '', status: 'pending', waiting: false },
  ],
};

describe('formatTree', () => {
  it('renders one of everything exactly', () => {
    assert.equal(formatTree(VIEW, { notes: true }), [
      '- 1 ◑ Ship [text] results [i-a]',
      '  - prerequisites:',
      '    - 2 ✓ Lock grammar [i-d]',
      '  - notes:',
      `    - ${T1}`,
      '      first line',
      '',
      '      - not a child',
      '        indented',
      `    - ${T2}`,
      '  - 1.1 ⦷ Paused [i-b]',
      '  - 1.2 ⊖ Blocked [i-c]',
      '    - prerequisites:',
      '      - 3 ○  [i-e]',
      '  - 1.3 ✓ Lock grammar [l-x → i-d]',
      '- 2 ✓ Lock grammar [i-d]',
      '- 3 ○  [i-e]',
      '',
    ].join('\n'));
  });

  it('leaves notes out unless asked', () => {
    const text = formatTree(VIEW);
    assert.doesNotMatch(text, /notes:|first line/);
    assert.match(text, /prerequisites:/);
  });

  it('output parses under the grammar and round-trips the tree', () => {
    const tree = parseTextTree(formatTree(VIEW, { notes: true }));
    assert.equal(tree[0].title, 'Ship [text] results');
    assert.equal(tree[0].notes[0].text, 'first line\n\n- not a child\n  indented');
    assert.equal(tree[0].notes[1].text, '');
    assert.deepEqual(tree[0].children.map((c) => c.key), ['i-b', 'i-c', 'l-x']);
    assert.equal(tree[0].children[2].linkTo, 'i-d');
    assert.equal(tree[2].title, '');
  });

  it('an empty tree is the empty string', () => {
    assert.equal(formatTree({ targetKey: null, items: [] }), '');
    assert.equal(formatTree([]), '');
  });

  it('accepts minimal nodes without paths, prerequisites, notes, or children', () => {
    assert.equal(
      formatTree([{ key: 'a', title: 'mine', status: 'in_progress' }, { key: 'b', path: '2', title: 'x', status: 'pending', waiting: true }]),
      '- ◑ mine [a]\n- 2 ⊖ x [b]\n',
    );
  });

  it('with a target, shows notes only for the target and what is under it', async () => {
    const n = await openMemoryNoggin();
    try {
      const pKey = (await verbs.add(n, { by: 't', title: 'parent' })).targetKey;
      const tKey = (await verbs.add(n, { by: 't', title: 'target', placement: { kind: 'into', anchor: pKey } })).targetKey;
      const cKey = (await verbs.add(n, { by: 't', title: 'child', placement: { kind: 'into', anchor: tKey } })).targetKey;
      for (const [label, key] of [['1', pKey], ['1.1', tKey], ['1.1.1', cKey]]) {
        await verbs.note(n, { by: 't', key, text: `note on ${label}` });
      }
      const text = formatTree(await verbs.show(n, { key: tKey, withDescendants: true }), { notes: true });
      assert.doesNotMatch(text, /note on 1\n/);
      assert.match(text, /note on 1\.1\n/);
      assert.match(text, /note on 1\.1\.1\n/);
      parseTextTree(text);
    } finally { await n.dispose(); }
  });

  it('a live tree parses under the grammar', async () => {
    const n = await openMemoryNoggin();
    try {
      const one = (await verbs.add(n, { by: 't', title: 'one' })).targetKey;
      const two = (await verbs.add(n, { by: 't', title: 'two' })).targetKey;
      const three = (await verbs.add(n, { by: 't', title: 'three', placement: { kind: 'into', anchor: one } })).targetKey;
      await verbs.edit(n, { by: 't', key: three, addPrerequisites: [two] });
      await verbs.edit(n, { by: 't', key: two, status: 'in_progress', paused: true });
      await verbs.link(n, { by: 't', key: two, placement: { kind: 'into', anchor: one } });
      await verbs.note(n, { by: 't', key: one, text: 'line one\nline two' });
      const view = await verbs.show(n, {});
      const tree = parseTextTree(formatTree(view, { notes: true }));
      assert.deepEqual(tree.map((e) => [e.path, e.mark, e.title]), [['1', '○', 'one'], ['2', '⦷', 'two']]);
      assert.deepEqual(tree[0].children.map((e) => [e.path, e.mark]), [['1.1', '⊖'], ['1.2', '⦷']]);
      assert.equal(tree[0].children[0].prerequisites[0].mark, '⦷');
      assert.equal(tree[0].notes.at(-1).text, 'line one\nline two');
      const fullHistory = parseTextTree(formatTree(view, { history: true }));
      assert.ok(fullHistory[0].history.some((h) => h.summary === 'created' && h.by === 't'));
      assert.ok(fullHistory[0].history.some((h) => h.summary === 'note' && h.text === 'line one\nline two'));
      assert.ok(fullHistory[1].history.some((h) => h.summary === 'status: pending → in_progress'));
      assert.ok(fullHistory[1].history.some((h) => h.summary === 'paused'));
      assert.ok(fullHistory[1].history.some((h) => h.summary.startsWith('linked:')));
    } finally { await n.dispose(); }
  });
});

describe('formatTarget', () => {
  it('renders the target alone: row and prerequisites, no children', () => {
    assert.equal(formatTarget({ ...VIEW, targetKey: 'i-c' }), '- 1.2 ⊖ Blocked [i-c]\n  - prerequisites:\n    - 3 ○  [i-e]\n');
    assert.equal(formatTarget({ ...VIEW, targetKey: 'i-a' }).split('\n').length, 4);
  });

  it('shows notes only when asked, and nothing without a target', () => {
    assert.match(formatTarget({ ...VIEW, targetKey: 'i-a' }, { notes: true }), /first line/);
    assert.equal(formatTarget(VIEW), '');
    assert.equal(formatTarget(null), '');
  });
});

describe('formatDeleteResult', () => {
  it('describes an item, its descendants, or a link', () => {
    const deleted = { key: 'i-a', path: '1.2', title: 'Fix "the" parser' };
    assert.equal(formatDeleteResult({ deleted, descendantCount: 0, view: null }), 'Deleted 1.2 "Fix \\"the\\" parser".');
    assert.equal(formatDeleteResult({ deleted, descendantCount: 1, view: null }), 'Deleted 1.2 "Fix \\"the\\" parser" and its 1 descendant.');
    assert.equal(formatDeleteResult({ deleted, descendantCount: 3, view: null }), 'Deleted 1.2 "Fix \\"the\\" parser" and its 3 descendants.');
    assert.equal(
      formatDeleteResult({ deleted: { key: 'l-x', path: '2.3', title: 'Fix parser', linkTo: 'i-a' }, descendantCount: 0, view: null }),
      'Deleted the link at 2.3 to "Fix parser".',
    );
  });
});

describe('formatErrorText', () => {
  it('gives the code, message, and data without the verb', () => {
    const error = new NogginError('item has open descendants', { code: 'open-descendants', data: { verb: 'done', path: '1.2', openCount: 3 } });
    assert.equal(formatErrorText(error), 'Error (open-descendants): item has open descendants; path="1.2", openCount=3');
    assert.equal(formatErrorText({ code: 'io', message: 'disk full' }), 'Error (io): disk full');
  });
});
