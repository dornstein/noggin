import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createMemoryNotificationStore,
  findStaleItemNotificationIds,
  normalizeNotificationUri,
  reconcileStaleItemNotifications,
} from '../src/notifications.ts';
import { openFileNotificationStore } from '../src/notifications-file-store.ts';

const execFileAsync = promisify(execFile);

const tempDirs: string[] = [];
function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-notif-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('notification choices', () => {
  const base = { nogginUri: 'file:///n.yaml', collaboratorId: 'agent:copilot/c1', summary: 'Ready?' };
  const replies = (n: number) => Array.from({ length: n }, (_, i) => ({ label: `Option ${i + 1}` }));

  it('gives built-in actions their fixed labels, and keeps the label and description of a reply', async () => {
    const { choices } = await createMemoryNotificationStore().post({
      ...base,
      choices: [
        { action: 'close_item' },
        { action: 'archive_session', label: 'Looks good' },
        { action: 'close_and_archive', description: 'Ship it' },
        { label: 'Fix it', description: 'Fix the two failures, then rerun' },
      ],
    });
    expect(choices?.map((c) => [c.label, c.description])).toEqual([
      ['Done', undefined],
      ['Archive', undefined],
      ['Done & Archive', 'Ship it'],
      ['Fix it', 'Fix the two failures, then rerun'],
    ]);
  });

  it('refuses choices it would have to drop, leaving the earlier notification in place', async () => {
    const store = createMemoryNotificationStore();
    await store.post({ ...base, choices: replies(6) });
    await expect(store.post({ ...base, choices: replies(7) })).rejects.toThrow('at most 6 choices, but this one has 7');
    await expect(store.post({ ...base, choices: [{ label: 'Yes' }, { action: 'reply' }] })).rejects.toThrow('choice 2');
    expect(store.list().map((n) => n.choices?.length)).toEqual([6]);
  });
});

describe('notifications memory store', () => {
  it('posts, replaces same-scope notifications preserving id/createdAt, orders by monotonic seq, and dismisses', async () => {
    const store = createMemoryNotificationStore();
    const events: number[] = [];
    const sub = store.onDidChange((list) => events.push(list.length));

    const first = await store.post({
      nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
      itemKey: 'i-49',
      collaboratorId: 'agent:copilot/c1',
      collaboratorName: 'go: Drag-and-drop',
      sessionLink: 'agent-host-session://s1?chat=c1',
      isNestedSession: true,
      summary: 'Working on step 1',
      choices: [
        { label: 'Close & archive', action: 'close_and_archive', primary: true },
        { label: 'Keep open', action: 'reply', primary: true }, // second primary ignored
      ],
    });
    expect(first.seq).toBe(1);
    expect(first.choices?.map((c) => Boolean(c.primary))).toEqual([true, false]);

    // Chained update replaces the prior notification for the same (noggin, collaborator, itemKey)
    const updated = await store.post({
      nogginUri: 'file:///c:/repos/noggin/.noggin.yaml', // different drive casing still matches
      itemKey: 'i-49',
      collaboratorId: 'agent:copilot/c1',
      summary: 'All 18 tests pass — ready to wrap up?',
      body: 'Verified Orient, Natural, and Flow.',
    });
    expect(updated.id).toBe(first.id);
    expect(updated.createdAt).toBe(first.createdAt);
    expect(updated.seq).toBe(2);
    expect(store.list()).toHaveLength(1);

    // Different collaborator on the same item coexists cleanly
    const second = await store.post({
      nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
      itemKey: 'i-49',
      collaboratorId: 'agent:copilot/c2',
      summary: 'Review findings ready',
      allowReply: false,
    });
    expect(second.seq).toBe(3);
    expect(second.allowReply).toBe(false);
    expect(store.list({ nogginUri: 'file:///C:/repos/noggin/.noggin.yaml' }).map((n) => n.seq)).toEqual([2, 3]);

    // Noggin-level notification (no itemKey) is distinct from item-scoped notification
    const whole = await store.post({
      nogginUri: 'file:///C:/repos/noggin/.noggin.yaml',
      collaboratorId: 'agent:copilot/c1',
      summary: 'Whole-noggin check-in',
    });
    expect(whole.itemKey).toBeUndefined();
    expect(store.list()).toHaveLength(3);

    const dismissed = await store.dismiss({ id: updated.id });
    expect(dismissed.dismissedIds).toEqual([updated.id]);
    expect(store.list().map((n) => n.id)).toEqual([second.id, whole.id]);

    expect(events).toEqual([1, 1, 2, 3, 2]);
    sub.dispose();
    store.dispose();
  });

  it('keeps a running card and a notification from the same chat apart', async () => {
    const store = createMemoryNotificationStore();
    const scope = { nogginUri: 'file:///C:/repo/.noggin.yaml', itemKey: 'i-49', collaboratorId: 'agent:copilot/c1' };
    const running = await store.post({ ...scope, kind: 'running', skillName: 'go' });
    expect(running).toMatchObject({ kind: 'running', summary: '', allowReply: false });

    const question = await store.post({ ...scope, summary: 'Ready to wrap up?' });
    expect(question.kind).toBeUndefined();
    const later = await store.post({ ...scope, kind: 'running' });
    expect(store.list().map((n) => n.id)).toEqual([running.id, question.id, later.id]);

    await store.dismiss({ collaboratorId: scope.collaboratorId, kind: 'running' });
    expect(store.list().map((n) => n.id)).toEqual([question.id]);
    store.dispose();
  });

  it('normalizes Windows file URIs consistently', () => {
    expect(normalizeNotificationUri('file:///C:/Repos/Noggin/.noggin.yaml'))
      .toBe(normalizeNotificationUri('file:///c:/Repos/Noggin/.noggin.yaml'));
  });

  it('batch-dismisses multiple ids in one seq increment and ignores empty ids arrays', async () => {
    const store = createMemoryNotificationStore();
    const events: number[] = [];
    const sub = store.onDidChange((list) => events.push(list.length));

    const a = await store.post({ nogginUri: 'file:///C:/repo/.noggin.yaml', collaboratorId: 'agent:copilot/c1', summary: 'A' });
    const b = await store.post({ nogginUri: 'file:///C:/repo/.noggin.yaml', collaboratorId: 'agent:copilot/c2', summary: 'B' });
    const c = await store.post({ nogginUri: 'file:///C:/repo/.noggin.yaml', collaboratorId: 'agent:copilot/c3', summary: 'C' });

    expect((await store.dismiss({ ids: [] })).dismissedIds).toEqual([]);
    expect(store.list()).toHaveLength(3);

    const res = await store.dismiss({ ids: [a.id, c.id] });
    expect(res.dismissedIds).toEqual([a.id, c.id]);
    expect(store.list().map((n) => n.id)).toEqual([b.id]);
    // 3 posts + 1 single batch dismiss = 4 change events
    expect(events).toEqual([1, 2, 3, 1]);
    sub.dispose();
    store.dispose();
  });

  it('identifies stale item notifications for deleted, closed, and archived items while preserving post-close wrap-ups and running indicators', async () => {
    const uri = 'file:///C:/repo/.noggin.yaml';
    const base = {
      nogginUri: uri,
      collaboratorId: 'agent:copilot/c1',
      allowReply: true,
      summary: 'Check-in',
    };
    const notifications = [
      // Deleted item -> both notification and running are stale
      { ...base, id: 'ntf-del', seq: 1, itemKey: 'i-deleted', createdAt: '2026-12-19T10:00:00.000Z', updatedAt: '2026-12-19T10:00:00.000Z' },
      { ...base, id: 'ntf-del-run', seq: 2, kind: 'running' as const, itemKey: 'i-deleted', allowReply: false, createdAt: '2026-12-19T10:00:00.000Z', updatedAt: '2026-12-19T10:00:00.000Z' },
      // Item closed AFTER notification -> stale
      { ...base, id: 'ntf-closed-after', seq: 3, itemKey: 'i-closed-after', createdAt: '2026-12-19T10:00:00.000Z', updatedAt: '2026-12-19T10:00:00.000Z' },
      // Running indicator on item closed AFTER notification -> preserved (owned by 52.8)
      { ...base, id: 'ntf-closed-run', seq: 4, kind: 'running' as const, itemKey: 'i-closed-after', allowReply: false, createdAt: '2026-12-19T10:00:00.000Z', updatedAt: '2026-12-19T10:00:00.000Z' },
      // Wrap-up notification posted AFTER item closed -> preserved
      { ...base, id: 'ntf-wrapup', seq: 5, itemKey: 'i-closed-before', createdAt: '2026-12-19T10:05:00.000Z', updatedAt: '2026-12-19T10:05:00.000Z' },
      // Item archived AFTER notification -> stale
      { ...base, id: 'ntf-arch-after', seq: 6, itemKey: 'i-archived', createdAt: '2026-12-19T10:00:00.000Z', updatedAt: '2026-12-19T10:00:00.000Z' },
      // Noggin-level notification (no itemKey) -> preserved
      { ...base, id: 'ntf-noggin', seq: 7, createdAt: '2026-12-19T10:00:00.000Z', updatedAt: '2026-12-19T10:00:00.000Z' },
      // Different noggin URI -> preserved
      { ...base, id: 'ntf-other-uri', seq: 8, nogginUri: 'file:///C:/other/.noggin.yaml', itemKey: 'i-deleted', createdAt: '2026-12-19T10:00:00.000Z', updatedAt: '2026-12-19T10:00:00.000Z' },
    ];
    const items = [
      {
        key: 'i-closed-after',
        status: 'done',
        history: [{ kind: 'status', to: 'done', timestamp: '2026-12-19T10:02:00.000Z' }],
      },
      {
        key: 'i-closed-before',
        status: 'done',
        history: [{ kind: 'status', to: 'done', timestamp: '2026-12-19T10:04:00.000Z' }],
      },
      {
        key: 'i-archived',
        status: 'pending',
        archived: true,
        history: [{ kind: 'archived', archived: true, timestamp: '2026-12-19T10:03:00.000Z' }],
      },
    ];

    expect(findStaleItemNotificationIds(notifications, 'file:///c:/repo/.noggin.yaml', items)).toEqual([
      'ntf-del',
      'ntf-del-run',
      'ntf-closed-after',
      'ntf-arch-after',
    ]);

    // Same-millisecond live transition clears via `justClosedKeys`
    const store = createMemoryNotificationStore(notifications);
    const res = await reconcileStaleItemNotifications(store, uri, items, {
      justClosedKeys: new Set(['i-closed-before']),
    });
    expect(res.dismissedIds).toContain('ntf-wrapup');
    expect(store.list().map((n) => n.id)).toEqual(['ntf-closed-run', 'ntf-noggin', 'ntf-other-uri']);
    store.dispose();
  });
});

describe('openFileNotificationStore concurrency & ordering', () => {
  it('serializes rapid same-process state-chained mutations in exact FIFO order without data loss', async () => {
    const dir = makeTmpDir();
    const file = path.join(dir, 'notifications.json');
    const store = openFileNotificationStore({ path: file, watch: false });

    try {
      // Fire 20 chained updates for collaborator A + 10 distinct collaborator posts concurrently.
      const tasks: Promise<unknown>[] = [];
      for (let i = 1; i <= 20; i++) {
        tasks.push(store.post({
          nogginUri: 'file:///C:/repo/.noggin.yaml',
          itemKey: 'i-chain',
          collaboratorId: 'agent:copilot/chain',
          summary: `State step ${i}`,
        }));
      }
      for (let j = 1; j <= 10; j++) {
        tasks.push(store.post({
          nogginUri: 'file:///C:/repo/.noggin.yaml',
          itemKey: `i-peer-${j}`,
          collaboratorId: `agent:copilot/peer-${j}`,
          summary: `Peer ${j} done`,
        }));
      }
      await Promise.all(tasks);

      const list = store.list();
      expect(list).toHaveLength(11);
      const chained = list.find((n) => n.collaboratorId === 'agent:copilot/chain');
      expect(chained?.summary).toBe('State step 20');
      // All seq numbers are strictly increasing and unique.
      const seqs = list.map((n) => n.seq);
      expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
      expect(new Set(seqs).size).toBe(seqs.length);
    } finally {
      store.dispose();
    }
  });

  it('survives parallel multi-process writers on the same notifications.json with zero lost updates and strict ordering', async () => {
    const dir = makeTmpDir();
    const file = path.join(dir, 'notifications.json');
    const storeModuleUrl = pathToFileURL(
      path.resolve(__dirname, '../src/notifications-file-store.ts'),
    ).href;

    const workerScript = path.join(dir, 'worker.mjs');
    fs.writeFileSync(
      workerScript,
      `
      import { openFileNotificationStore } from ${JSON.stringify(storeModuleUrl)};
      const [filePath, workerId, iterationsStr] = process.argv.slice(2);
      const iterations = Number(iterationsStr);
      const store = openFileNotificationStore({ path: filePath, watch: false });
      try {
        for (let i = 1; i <= iterations; i++) {
          await store.post({
            nogginUri: 'file:///C:/repo/.noggin.yaml',
            itemKey: 'i-' + workerId,
            collaboratorId: 'agent:copilot/' + workerId,
            summary: workerId + ' step ' + i,
          });
        }
        // Also post a distinct non-replaced noggin-level ping
        await store.post({
          nogginUri: 'file:///C:/repo/.noggin.yaml',
          collaboratorId: 'agent:copilot/' + workerId,
          summary: workerId + ' finished',
          replace: false,
        });
      } finally {
        store.dispose();
      }
      `,
      'utf8',
    );

    const workers = ['w1', 'w2', 'w3', 'w4'];
    const iterations = 8;
    await Promise.all(
      workers.map((w) => execFileAsync(process.execPath, [workerScript, file, w, String(iterations)])),
    );

    const reader = openFileNotificationStore({ path: file, watch: false });
    try {
      const list = reader.list();
      // 4 workers * (1 replaced item-scoped + 1 noggin-level) = 8 notifications, zero lost!
      expect(list).toHaveLength(8);
      for (const w of workers) {
        const itemNotif = list.find((n) => n.collaboratorId === `agent:copilot/${w}` && n.itemKey === `i-${w}`);
        expect(itemNotif?.summary).toBe(`${w} step ${iterations}`);
        const nogginNotif = list.find((n) => n.collaboratorId === `agent:copilot/${w}` && !n.itemKey);
        expect(nogginNotif?.summary).toBe(`${w} finished`);
        // Each worker's noggin-level finish came strictly after its last item update.
        expect(nogginNotif!.seq).toBeGreaterThan(itemNotif!.seq);
      }
      const seqs = list.map((n) => n.seq);
      expect(new Set(seqs).size).toBe(8);
    } finally {
      reader.dispose();
    }
  }, 20_000);

  it('propagates cross-store updates live via onDidChange', async () => {
    const dir = makeTmpDir();
    const file = path.join(dir, 'notifications.json');
    const watcher = openFileNotificationStore({ path: file, pollIntervalMs: 50 });
    const writer = openFileNotificationStore({ path: file, watch: false });

    try {
      const seen = new Promise<string>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('timed out waiting for cross-store notification')), 4_000);
        const sub = watcher.onDidChange((list) => {
          if (list.some((n) => n.summary === 'Hello from nested session')) {
            clearTimeout(timeout);
            sub.dispose();
            resolve(list[0]!.id);
          }
        });
      });

      await writer.post({
        nogginUri: 'file:///C:/repo/.noggin.yaml',
        itemKey: 'i-49',
        collaboratorId: 'agent:copilot/nested-1',
        summary: 'Hello from nested session',
      });

      const id = await seen;
      expect(id).toMatch(/^ntf-/);
    } finally {
      watcher.dispose();
      writer.dispose();
    }
  });

  it('enforces seq-guarded dismiss, backfills Turn-0 identity, and keeps archive-only retry cards on item close', async () => {
    const store = createMemoryNotificationStore();
    try {
      const completed = await store.post({
        nogginUri: 'file:///C:/repo/.noggin.yaml',
        itemKey: 'i-10',
        collaboratorId: 'agent:copilot/conv-1',
        summary: 'Done!',
        choices: [{ label: 'Archive session', action: 'archive_session', primary: true }],
      });
      // Turn-0 identity backfill upgrades fallback collaboratorId and fills sessionLink + isNestedSession.
      const patched = await store.patchIdentity!({
        matchCollaboratorIds: ['agent:copilot/conv-1'],
        collaboratorId: 'agent:copilot/chat-1',
        collaboratorName: 'explain: Auth',
        sessionLink: 'agent-host-session://ahp/s1?chat=chat-1',
        isNestedSession: true,
      });
      expect(patched.updatedIds).toEqual([completed.id]);
      const afterPatch = store.get(completed.id)!;
      expect(afterPatch.collaboratorId).toBe('agent:copilot/chat-1');
      expect(afterPatch.sessionLink).toBe('agent-host-session://ahp/s1?chat=chat-1');
      expect(afterPatch.isNestedSession).toBe(true);
      expect(afterPatch.seq).toBeGreaterThan(completed.seq);

      // Stale expectedSeq does not dismiss the newer version; current seq does.
      const staleDismiss = await store.dismiss({ id: completed.id, expectedSeq: completed.seq });
      expect(staleDismiss.dismissedIds).toEqual([]);
      expect(store.get(completed.id)).not.toBeNull();

      // Archive-only retry card survives item transition to done during reconciliation.
      const staleOnClose = findStaleItemNotificationIds(
        store.list(),
        'file:///C:/repo/.noggin.yaml',
        [{ key: 'i-10', status: 'done', lastChangedAt: new Date(Date.now() + 5000).toISOString() }],
        { justClosedKeys: new Set(['i-10']) },
      );
      expect(staleOnClose).toEqual([]);

      const exactDismiss = await store.dismiss({ entries: [{ id: completed.id, seq: afterPatch.seq }] });
      expect(exactDismiss.dismissedIds).toEqual([completed.id]);
      expect(store.list()).toHaveLength(0);
    } finally {
      store.dispose();
    }
  });
});
