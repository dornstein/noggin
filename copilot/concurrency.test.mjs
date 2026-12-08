// Copilot extension multi-session concurrency behavioral tests (TDD foundation).
//
// Covers two multi-session bugs in `copilot/`:
//   1. Summary-line attribution bleed (`extension.mjs` + `summary.mjs`):
//      When Session 1 takes `before = snapshot(noggin)` → runs one verb →
//      takes `after = snapshot(noggin)`, `apply()` pulls in external disk
//      changes made by Sessions 2–5, so Session 1's summary line falsely
//      claims credit for other sessions' adds, closes, renames, and deletes.
//   2. Session-item context loss (`hooks.mjs`):
//      `sessionItemsText` selects open items solely by `lastChangedBy === by`.
//      When Session 2 leaves a note on an item Session 1 is actively working
//      on, that item vanishes from Session 1's prompt context.
//
// Also includes baseline isolation tests that pass today and must stay green.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { verbs } from '../engine/noggin-api.mjs';
import '../engine/providers/file.mjs';
import { openFileNoggin } from '../engine/providers/file.mjs';
import { createNogginHooks } from './hooks.mjs';
import { captureTransaction, formatSummaryLine, mergeChanges, snapshot, toolChanges } from './summary.mjs';

const S1 = 'agent:copilot/s1';
const S2 = 'agent:copilot/s2';

const SKILL = [
  '<!-- noggin:protocol -->',
  '## Behavioral protocol',
  'Keep the noggin up to date.',
  '<!-- /noggin:protocol -->',
].join('\n');

async function withTempFile(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-copilot-concur-'));
  const file = path.join(dir, '.noggin.yaml');
  try {
    return await fn(file);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Mirror how `copilot/extension.mjs` records a single tool call into a turn's
 * summary map: capture `before`/`after` from the committed transaction via
 * `captureTransaction(noggin.location)` and pass `{ input, data, before, after }`
 * to `toolChanges`.
 */
async function runToolLikeExtension(noggin, turn, toolName, input, run) {
  const tx = captureTransaction(noggin.location);
  const data = await run({ onTransaction: tx.onTransaction });
  mergeChanges(turn, toolChanges(toolName, { input, data, before: tx.before, after: tx.after }));
  return data;
}

function makeHooks({ noggin, settings = {} }) {
  const values = {
    'agent.instructions': '',
    'agent.sessionStartContext': true,
    'agent.promptContext': true,
    'agent.midTurnNudge': true,
    'agent.stopCheck': true,
    'agent.nextPromptReminder': false,
    'agent.changeSummary': true,
    'agent.subagentContext': false,
    ...settings,
  };
  return createNogginHooks({
    setting: (id) => values[id],
    workspaceNoggin: async () => noggin,
    readSkill: () => SKILL,
    log: () => {},
  });
}

describe('copilot summary line — no attribution bleed from concurrent sessions', () => {
  it('Session 1 adding an item does not claim Session 2’s concurrent add or close in its summary line', async () => {
    await withTempFile(async (file) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const existingKey = (await verbs.add(seed, { by: 'user', title: 'Existing task' })).targetKey;
      await seed.dispose();

      // Two independent sessions holding the same pre-change snapshot.
      const s1 = await openFileNoggin(file, { watch: false, pollIntervalMs: 0, shared: false });
      const s2 = await openFileNoggin(file, { watch: false, pollIntervalMs: 0, shared: false });
      try {
        // Session 2 adds a new item and closes Existing task on disk.
        await verbs.add(s2, { by: S2, title: 'Session 2 item' });
        await verbs.done(s2, { by: S2, key: existingKey });

        // Session 1 adds ONLY its own item.
        const turn = new Map();
        await runToolLikeExtension(
          s1,
          turn,
          'noggin_add',
          { title: 'Session 1 item' },
          (ctx) => verbs.add(s1, { by: S1, title: 'Session 1 item' }, ctx),
        );

        const line = formatSummaryLine(turn.values());
        expect(line).toContain('Session 1 item');
        expect(line).not.toContain('Session 2 item');
        expect(line).not.toContain('Existing task');
      } finally {
        await s1.dispose();
        await s2.dispose();
      }
    });
  });

  it('Session 1 adding a note does not report Session 2’s concurrent deletion in its summary line', async () => {
    await withTempFile(async (file) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const keepKey = (await verbs.add(seed, { by: 'user', title: 'Item A' })).targetKey;
      const delKey = (await verbs.add(seed, { by: 'user', title: 'Item B' })).targetKey;
      await seed.dispose();

      const s1 = await openFileNoggin(file, { watch: false, pollIntervalMs: 0, shared: false });
      const s2 = await openFileNoggin(file, { watch: false, pollIntervalMs: 0, shared: false });
      try {
        await verbs.delete(s2, { by: S2, key: delKey });

        const turn = new Map();
        await runToolLikeExtension(
          s1,
          turn,
          'noggin_note',
          { key: keepKey, text: 'S1 progress' },
          (ctx) => verbs.note(s1, { by: S1, key: keepKey, text: 'S1 progress' }, ctx),
        );

        const line = formatSummaryLine(turn.values());
        expect(line).toContain('Item A');
        expect(line).not.toContain('Item B');
      } finally {
        await s1.dispose();
        await s2.dispose();
      }
    });
  });

  it('Session 1 closing an item does not report Session 2’s concurrent rename or pause in its summary line', async () => {
    await withTempFile(async (file) => {
      const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
      const aKey = (await verbs.add(seed, { by: 'user', title: 'Item A' })).targetKey;
      const bKey = (await verbs.add(seed, { by: 'user', title: 'Item B' })).targetKey;
      await seed.dispose();

      const s1 = await openFileNoggin(file, { watch: false, pollIntervalMs: 0, shared: false });
      const s2 = await openFileNoggin(file, { watch: false, pollIntervalMs: 0, shared: false });
      try {
        await verbs.edit(s2, { by: S2, key: bKey, title: 'Item B renamed by S2', paused: true });

        const turn = new Map();
        await runToolLikeExtension(
          s1,
          turn,
          'noggin_done',
          { key: aKey },
          (ctx) => verbs.done(s1, { by: S1, key: aKey }, ctx),
        );

        const line = formatSummaryLine(turn.values());
        expect(line).toContain('Item A');
        expect(line).not.toContain('Item B');
      } finally {
        await s1.dispose();
        await s2.dispose();
      }
    });
  });
});

describe('copilot hooks — multi-session ownership & isolation', () => {
  it('keeps an item in Session 1’s prompt context after Session 2 adds a note to it', async () => {
    await withTempFile(async (file) => {
      const s1 = await openFileNoggin(file, { watch: false, pollIntervalMs: 0, shared: false });
      try {
        const hooks1 = makeHooks({ noggin: s1 });
        const inv1 = { sessionId: 's1' };

        // Turn 1: Session 1 creates and starts "Build parser" and records its tool change.
        await hooks1.hooks.onUserPromptSubmitted({ prompt: 'start parser' }, inv1);
        const before = snapshot(s1);
        const added = await verbs.add(s1, { by: S1, title: 'Build parser' });
        const itemKey = added.targetKey;
        await verbs.edit(s1, { by: S1, key: itemKey, status: 'in_progress' });
        hooks1.noteNogginChanged();
        hooks1.recordChanges(toolChanges('noggin_edit', { data: added, before, after: snapshot(s1) }));

        // Sanity check: before Session 2 touches it, Session 1 sees "Build parser".
        const promptBefore = await hooks1.hooks.onUserPromptSubmitted({ prompt: 'continue' }, inv1);
        expect(promptBefore?.additionalContext).toContain('Build parser');

        // Session 2 opens the noggin and leaves a helpful note on "Build parser"
        // — overwriting lastChangedBy to s2.
        const s2 = await openFileNoggin(file, { watch: false, pollIntervalMs: 0, shared: false });
        try {
          await verbs.note(s2, { by: S2, key: itemKey, text: 'FYI: edge case in lexer' });
        } finally {
          await s2.dispose();
        }
        // Refresh s1 so it sees Session 2's note (as fs.watch would deliver in real life).
        await verbs.show(s1, { by: S1 });

        // Session 1 is STILL actively working on "Build parser": its next prompt
        // must not lose track of it just because Session 2 left a note.
        const promptAfter = await hooks1.hooks.onUserPromptSubmitted({ prompt: 'next step' }, inv1);
        expect(promptAfter?.additionalContext ?? '').toContain('Build parser');
      } finally {
        await s1.dispose();
      }
    });
  });

  it('baseline: Session 2 changing the noggin does not suppress Session 1’s stop-check reconcile reminder', async () => {
    await withTempFile(async (file) => {
      const s1 = await openFileNoggin(file, { watch: false, pollIntervalMs: 0, shared: false });
      const s2 = await openFileNoggin(file, { watch: false, pollIntervalMs: 0, shared: false });
      try {
        await verbs.add(s1, { by: 'user', title: 'Root' });
        const hooks1 = makeHooks({ noggin: s1 });
        const inv1 = { sessionId: 's1' };

        await hooks1.hooks.onUserPromptSubmitted({ prompt: 'do work' }, inv1);
        await hooks1.hooks.onPostToolUse({ toolName: 'edit' }, inv1);

        // Session 2 edits the noggin, NOT Session 1.
        await verbs.add(s2, { by: S2, title: 'Unrelated S2 work' });

        // Session 1 still hasn't updated the noggin for its own work → must still block once.
        const stop = await hooks1.hooks.onAgentStop({}, inv1);
        expect(stop?.decision).toBe('block');
      } finally {
        await s1.dispose();
        await s2.dispose();
      }
    });
  });
});
