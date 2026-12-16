// Collaborators: persisted per-noggin list of participants recorded on
// both writes and reads (`by`), with permanent color assignment.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { COLLABORATOR_ICONS, diffDocuments, normalizeDocument, verbs } from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
import { fromYaml, toYaml } from '../serializers/yaml.mjs';
import { fromJson, toJson } from '../serializers/json.mjs';

describe('collaborators', () => {
  it('records collaborators on writes and reads, preserving color and firstSeenAt without storing icon', async () => {
    let t = 1_700_000_000_000;
    const ctx = { now: () => new Date(t += 1000) };
    const n = await openMemoryNoggin();

    assert.deepEqual(n.collaborators, []);

    // Read without `by` does not record a collaborator.
    await verbs.show(n, {}, ctx);
    assert.deepEqual(n.collaborators, []);

    // Read with `by` records the collaborator with permanent color (no persisted icon).
    await verbs.show(n, { by: 'agent:copilot/sess-aaaa1111' }, ctx);
    assert.equal(n.collaborators.length, 1);
    const first = n.collaborators[0];
    assert.equal(first.id, 'agent:copilot/sess-aaaa1111');
    assert.equal(first.color, 0);
    assert.equal('icon' in first, false);
    assert.equal(first.firstSeenAt, first.lastSeenAt);

    // `user` defaults to neutral (`color: null`) without consuming an agent color slot.
    const item = (await verbs.add(n, { by: 'user', title: 'Track presence' }, ctx)).targetKey;
    assert.equal(n.collaborators.length, 2);
    assert.equal(n.collaborators[1].id, 'user');
    assert.equal(n.collaborators[1].color, null);
    assert.equal('icon' in n.collaborators[1], false);

    // Non-copilot agent gets the next unused agent color slot (1).
    await verbs.show(n, { by: 'agent:claude-code' }, ctx);
    assert.equal(n.collaborators.length, 3);
    assert.equal(n.collaborators[2].color, 1);

    // Subsequent action by the first collaborator updates lastSeenAt (and name/workspace/branch when given) without changing color.
    await verbs.note(n, {
      by: 'agent:copilot/sess-aaaa1111',
      byName: 'Fix parser',
      byWorkspace: 'C:\\repos\\noggin-wt-1',
      byWorktree: true,
      byBranch: 'users/davidorn/canvas-ui',
      key: item,
      text: 'checked',
    }, ctx);
    assert.equal(n.collaborators.length, 3);
    const updated = n.collaborators[0];
    assert.equal(updated.name, 'Fix parser');
    assert.equal(updated.workspace, 'C:\\repos\\noggin-wt-1');
    assert.equal(updated.worktree, true);
    assert.equal(updated.branch, 'users/davidorn/canvas-ui');
    assert.equal(updated.color, first.color);
    assert.equal(updated.firstSeenAt, first.firstSeenAt);
    assert.notEqual(updated.lastSeenAt, first.lastSeenAt);

    // Updating branch/worktree on read-only show bypasses throttle and persists cleanly through YAML/JSON.
    await verbs.show(n, {
      by: 'agent:copilot/sess-aaaa1111',
      byWorktree: false,
      byBranch: 'main',
    }, ctx);
    assert.equal(n.collaborators[0].branch, 'main');
    assert.equal('worktree' in n.collaborators[0], false);
    const roundDoc = { schemaVersion: 1, collaborators: [...n.collaborators], items: [...n.items] };
    assert.deepEqual(fromYaml(toYaml(roundDoc)).collaborators, roundDoc.collaborators);
    assert.deepEqual(fromJson(toJson(roundDoc)).collaborators, roundDoc.collaborators);
  });

  it('round-trips collaborators with custom icon and neutral color through YAML and JSON, strips unknown icons on normalization, and reports changes in diffDocuments', () => {
    const doc = {
      schemaVersion: 1,
      collaborators: [
        {
          id: 'agent:copilot/s1',
          color: 3,
          icon: 'rocket',
          firstSeenAt: '2026-12-05T00:00:00.000Z',
          lastSeenAt: '2026-12-05T00:05:00.000Z',
        },
        {
          id: 'user',
          color: null,
          firstSeenAt: '2026-12-05T00:01:00.000Z',
          lastSeenAt: '2026-12-05T00:05:00.000Z',
        },
      ],
      items: [],
    };
    const yamlText = toYaml(doc);
    assert.ok(yamlText.indexOf('collaborators:') < yamlText.indexOf('items:'));
    assert.deepEqual(fromYaml(yamlText).collaborators, doc.collaborators);
    assert.deepEqual(fromJson(toJson(doc)).collaborators, doc.collaborators);

    // Unknown or legacy icons not in COLLABORATOR_ICONS are silently dropped on normalizeDocument.
    const normalized = normalizeDocument({
      ...doc,
      collaborators: [{ ...doc.collaborators[0], icon: 'nonexistent-legacy-icon' }],
    });
    assert.equal('icon' in normalized.collaborators[0], false);

    const changes = diffDocuments({ schemaVersion: 1, items: [] }, doc);
    assert.deepEqual(changes, [{ kind: 'collaborators' }]);

    // Icon-only change is reported by diffDocuments.
    const iconChanged = {
      ...doc,
      collaborators: [
        { ...doc.collaborators[0], icon: 'bug' },
        doc.collaborators[1],
      ],
    };
    assert.deepEqual(diffDocuments(doc, iconChanged), [{ kind: 'collaborators' }]);
  });

  it('archives and restores a collaborator by id, frees its color slot for new collaborators, auto-unarchives on live activity, and is idempotent', async () => {
    let t = 1_700_000_000_000;
    const ctx = { now: () => new Date(t += 1000) };
    const n = await openMemoryNoggin();

    await verbs.show(n, { by: 'agent:copilot/dead-session', byName: 'Old chat' }, ctx);
    await verbs.add(n, { by: 'user', title: 'Item' }, ctx);
    assert.equal(n.collaborators.length, 2);

    const seen = [];
    const sub = n.onDidChange((c) => seen.push(...c));

    assert.deepEqual(
      await n.archiveCollaborator({ id: 'agent:copilot/dead-session' }),
      { id: 'agent:copilot/dead-session', archived: true, changed: true },
    );
    const archivedEntry = n.collaborators.find((c) => c.id === 'agent:copilot/dead-session');
    assert.equal(archivedEntry.archived, true);
    assert.equal(archivedEntry.name, 'Old chat');
    assert.equal(archivedEntry.color, 0);
    assert.deepEqual(seen, [{ kind: 'collaborators' }]);

    // Archiving an already-archived or absent id is a no-op with no change event.
    seen.length = 0;
    assert.deepEqual(
      await n.archiveCollaborator({ id: 'agent:copilot/dead-session' }),
      { id: 'agent:copilot/dead-session', archived: true, changed: false },
    );
    assert.deepEqual(
      await n.archiveCollaborator({ id: 'agent:copilot/missing' }),
      { id: 'agent:copilot/missing', archived: true, changed: false },
    );
    assert.deepEqual(seen, []);

    // Color slot 0 held only by an archived collaborator is reused for a new collaborator.
    await verbs.show(n, { by: 'agent:copilot/fresh' }, ctx);
    assert.equal(n.collaborators.find((c) => c.id === 'agent:copilot/fresh').color, 0);

    // Explicit restore clears `archived` without recording `user`.
    seen.length = 0;
    assert.deepEqual(
      await n.archiveCollaborator({ id: 'agent:copilot/dead-session', archived: false }),
      { id: 'agent:copilot/dead-session', archived: false, changed: true },
    );
    assert.equal('archived' in n.collaborators.find((c) => c.id === 'agent:copilot/dead-session'), false);
    assert.deepEqual(seen, [{ kind: 'collaborators' }]);

    // Re-archiving and then having the collaborator read or write auto-unarchives it immediately (even within the 3 s show throttle).
    await n.archiveCollaborator({ id: 'agent:copilot/dead-session', archived: true });
    assert.equal(n.collaborators.find((c) => c.id === 'agent:copilot/dead-session').archived, true);
    await verbs.show(n, { by: 'agent:copilot/dead-session' }, ctx);
    assert.equal('archived' in n.collaborators.find((c) => c.id === 'agent:copilot/dead-session'), false);

    // YAML and JSON round-trip `archived: true` and omit `archived: false`.
    await n.archiveCollaborator({ id: 'agent:copilot/dead-session', archived: true });
    const doc = { schemaVersion: 1, collaborators: [...n.collaborators], items: [...n.items] };
    assert.deepEqual(fromYaml(toYaml(doc)).collaborators, doc.collaborators);
    assert.deepEqual(fromJson(toJson(doc)).collaborators, doc.collaborators);

    // Blank/missing id fails with id-required; non-boolean archived fails with invalid-option.
    await assert.rejects(() => n.archiveCollaborator({ id: '   ' }), { code: 'id-required' });
    await assert.rejects(() => n.archiveCollaborator({ id: 'user', archived: 'yes' }), { code: 'invalid-option' });

    sub.dispose();
  });

  it('throttles show() collaborator lastSeenAt writes to 3 s, while writing immediately on new collaborator or rename', async () => {
    let t = 1_700_000_000_000;
    const ctx = { now: () => new Date(t) };
    const n = await openMemoryNoggin();
    const events = [];
    const sub = n.onDidChange((c) => events.push(c));

    // First show registers immediately.
    await verbs.show(n, { by: 'agent:copilot/s1', byName: 'Initial title' }, ctx);
    assert.equal(events.length, 1);
    const firstSeen = n.collaborators[0].lastSeenAt;

    // Repeated shows inside the 3 s window do not write or fire onDidChange.
    t += 1000;
    await verbs.show(n, { by: 'agent:copilot/s1', byName: 'Initial title' }, ctx);
    t += 1999;
    await verbs.show(n, { by: 'agent:copilot/s1', byName: 'Initial title' }, ctx);
    assert.equal(events.length, 1);
    assert.equal(n.collaborators[0].lastSeenAt, firstSeen);

    // Rename inside the 3 s window writes immediately.
    await verbs.show(n, { by: 'agent:copilot/s1', byName: 'Renamed chat' }, ctx);
    assert.equal(events.length, 2);
    assert.equal(n.collaborators[0].name, 'Renamed chat');
    const renamedAt = n.collaborators[0].lastSeenAt;

    // Once 3 s have elapsed, show refreshes lastSeenAt again.
    t += 3000;
    await verbs.show(n, { by: 'agent:copilot/s1', byName: 'Renamed chat' }, ctx);
    assert.equal(events.length, 3);
    assert.notEqual(n.collaborators[0].lastSeenAt, renamedAt);

    sub.dispose();
  });

  it('tracks collaborator attention on writes and targeted show(key) reads, bypassing the 3 s throttle when target changes', async () => {
    let t = 1_700_000_000_000;
    const ctx = { now: () => new Date(t) };
    const n = await openMemoryNoggin();

    const a = (await verbs.add(n, { by: 'agent:copilot/s1', title: 'Alpha' }, ctx)).targetKey;
    t += 500;
    const b = (await verbs.add(n, { by: 'agent:copilot/s1', title: 'Beta' }, ctx)).targetKey;
    assert.deepEqual(n.collaborators[0].attention, {
      key: b,
      kind: 'write',
      at: new Date(t).toISOString(),
    });

    const events = [];
    const sub = n.onDidChange((c) => events.push(c));

    // Targeted read of a different item inside the 3 s window updates attention immediately.
    t += 500;
    await verbs.show(n, { by: 'agent:copilot/s1', key: a }, ctx);
    assert.equal(events.length, 1);
    assert.deepEqual(n.collaborators[0].attention, {
      key: a,
      kind: 'read',
      at: new Date(t).toISOString(),
    });

    // Repeated read of the same item inside 3 s is throttled.
    const readAAt = new Date(t).toISOString();
    t += 1000;
    await verbs.show(n, { by: 'agent:copilot/s1', key: a }, ctx);
    assert.equal(events.length, 1);
    assert.equal(n.collaborators[0].attention.at, readAAt);

    // Jumping to a read of item B inside 3 s writes immediately.
    t += 500;
    await verbs.show(n, { by: 'agent:copilot/s1', key: b }, ctx);
    assert.equal(events.length, 2);
    assert.deepEqual(n.collaborators[0].attention, {
      key: b,
      kind: 'read',
      at: new Date(t).toISOString(),
    });

    // Whole-tree show() refreshes lastSeenAt after 3 s without clearing attention.
    const readBAt = new Date(t).toISOString();
    t += 3500;
    await verbs.show(n, { by: 'agent:copilot/s1' }, ctx);
    assert.equal(events.length, 3);
    assert.equal(n.collaborators[0].lastSeenAt, new Date(t).toISOString());
    assert.deepEqual(n.collaborators[0].attention, {
      key: b,
      kind: 'read',
      at: readBAt,
    });

    // Round-trips attention through YAML and JSON.
    const doc = { schemaVersion: 1, collaborators: [...n.collaborators], items: [...n.items] };
    assert.deepEqual(fromYaml(toYaml(doc)).collaborators, doc.collaborators);
    assert.deepEqual(fromJson(toJson(doc)).collaborators, doc.collaborators);

    sub.dispose();
  });

  it('customizes and resets collaborator color and semantic icon via setCollaboratorAppearance', async () => {
    assert.equal(COLLABORATOR_ICONS.length, 40);
    let t = 1_700_000_000_000;
    const ctx = { now: () => new Date(t += 1000) };
    const n = await openMemoryNoggin();

    await verbs.show(n, { by: 'agent:copilot/s1', byName: 'Release prep' }, ctx);
    await verbs.add(n, { by: 'user', title: 'Ship v1' }, ctx);
    const initialLastSeen = n.collaborators[0].lastSeenAt;

    const seen = [];
    const sub = n.onDidChange((c) => seen.push(...c));

    // Set both color and semantic icon.
    const r1 = await n.setCollaboratorAppearance({ id: 'agent:copilot/s1', color: 5, icon: 'rocket' });
    assert.deepEqual(r1, { id: 'agent:copilot/s1', color: 5, icon: 'rocket', changed: true });
    assert.equal(n.collaborators[0].color, 5);
    assert.equal(n.collaborators[0].icon, 'rocket');
    assert.equal(n.collaborators[0].lastSeenAt, initialLastSeen);
    assert.deepEqual(seen, [{ kind: 'collaborators' }]);

    // Idempotent when setting the same values again.
    seen.length = 0;
    const r2 = await n.setCollaboratorAppearance({ id: 'agent:copilot/s1', color: 5, icon: 'rocket' });
    assert.deepEqual(r2, { id: 'agent:copilot/s1', color: 5, icon: 'rocket', changed: false });
    assert.deepEqual(seen, []);

    // Set neutral (`color: null`) on an agent and custom color on `user`.
    const r3 = await n.setCollaboratorAppearance({ id: 'agent:copilot/s1', color: null });
    assert.deepEqual(r3, { id: 'agent:copilot/s1', color: null, icon: 'rocket', changed: true });
    const rUser = await n.setCollaboratorAppearance({ id: 'user', color: 2, icon: 'star' });
    assert.deepEqual(rUser, { id: 'user', color: 2, icon: 'star', changed: true });

    // Reset `user` back to default (`color: 'default'` -> null, `icon: null` -> omitted).
    const rUserReset = await n.setCollaboratorAppearance({ id: 'user', color: 'default', icon: null });
    assert.deepEqual(rUserReset, { id: 'user', color: null, changed: true });
    assert.equal('icon' in n.collaborators[1], false);

    // Reset agent color with `'default'` picks next unused slot (0) and clears icon.
    const rAgentReset = await n.setCollaboratorAppearance({ id: 'agent:copilot/s1', color: 'default', icon: null });
    assert.deepEqual(rAgentReset, { id: 'agent:copilot/s1', color: 0, changed: true });
    assert.equal('icon' in n.collaborators[0], false);

    // Absent collaborator is a no-op.
    assert.deepEqual(
      await n.setCollaboratorAppearance({ id: 'agent:missing', icon: 'bug' }),
      { id: 'agent:missing', color: null, changed: false },
    );

    // Invalid icon or missing fields are rejected.
    await assert.rejects(() => n.setCollaboratorAppearance({ id: 'agent:copilot/s1', icon: 'not-valid' }), /invalid-option|valid collaborator icon/);
    await assert.rejects(() => n.setCollaboratorAppearance({ id: 'agent:copilot/s1' }), /color or icon is required/);

    sub.dispose();
  });
});
