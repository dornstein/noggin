// Collaborators: persisted per-noggin list of participants recorded on
// both writes and reads (`by`), with permanent color and icon assignment.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { diffDocuments, verbs } from '../noggin-api.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
import { fromYaml, toYaml } from '../serializers/yaml.mjs';
import { fromJson, toJson } from '../serializers/json.mjs';

describe('collaborators', () => {
  it('records collaborators on writes and reads, preserving color, icon, and firstSeenAt', async () => {
    let t = 1_700_000_000_000;
    const ctx = { now: () => new Date(t += 1000) };
    const n = await openMemoryNoggin();

    assert.deepEqual(n.collaborators, []);

    // Read without `by` does not record a collaborator.
    await verbs.show(n, {}, ctx);
    assert.deepEqual(n.collaborators, []);

    // Read with `by` records the collaborator with permanent color + icon.
    await verbs.show(n, { by: 'agent:copilot/sess-aaaa1111' }, ctx);
    assert.equal(n.collaborators.length, 1);
    const first = n.collaborators[0];
    assert.equal(first.id, 'agent:copilot/sess-aaaa1111');
    assert.equal(first.color, 0);
    assert.equal(first.icon, 'copilot');
    assert.equal(first.firstSeenAt, first.lastSeenAt);

    // A second collaborator gets the next unused color and its own default icon.
    const item = (await verbs.add(n, { by: 'user', title: 'Track presence' }, ctx)).targetKey;
    assert.equal(n.collaborators.length, 2);
    assert.equal(n.collaborators[1].id, 'user');
    assert.equal(n.collaborators[1].color, 1);
    assert.equal(n.collaborators[1].icon, 'account');

    // Non-copilot agent gets `robot` icon and next color.
    await verbs.show(n, { by: 'agent:claude-code' }, ctx);
    assert.equal(n.collaborators.length, 3);
    assert.equal(n.collaborators[2].icon, 'robot');
    assert.equal(n.collaborators[2].color, 2);

    // Subsequent action by the first collaborator updates lastSeenAt (and name when given) without changing color/icon.
    await verbs.note(n, { by: 'agent:copilot/sess-aaaa1111', byName: 'Fix parser', key: item, text: 'checked' }, ctx);
    assert.equal(n.collaborators.length, 3);
    const updated = n.collaborators[0];
    assert.equal(updated.name, 'Fix parser');
    assert.equal(updated.color, first.color);
    assert.equal(updated.icon, first.icon);
    assert.equal(updated.firstSeenAt, first.firstSeenAt);
    assert.notEqual(updated.lastSeenAt, first.lastSeenAt);
  });

  it('round-trips collaborators through YAML and JSON and reports changes in diffDocuments', () => {
    const doc = {
      schemaVersion: 1,
      collaborators: [
        {
          id: 'agent:copilot/s1',
          color: 3,
          icon: 'copilot',
          firstSeenAt: '2026-12-05T00:00:00.000Z',
          lastSeenAt: '2026-12-05T00:05:00.000Z',
        },
      ],
      items: [],
    };
    const yamlText = toYaml(doc);
    assert.ok(yamlText.indexOf('collaborators:') < yamlText.indexOf('items:'));
    assert.deepEqual(fromYaml(yamlText).collaborators, doc.collaborators);
    assert.deepEqual(fromJson(toJson(doc)).collaborators, doc.collaborators);

    const changes = diffDocuments({ schemaVersion: 1, items: [] }, doc);
    assert.deepEqual(changes, [{ kind: 'collaborators' }]);
  });

  it('removes a collaborator by id, frees its color slot, and is idempotent when absent', async () => {
    let t = 1_700_000_000_000;
    const ctx = { now: () => new Date(t += 1000) };
    const n = await openMemoryNoggin();

    await verbs.show(n, { by: 'agent:copilot/dead-session' }, ctx);
    await verbs.add(n, { by: 'user', title: 'Item' }, ctx);
    assert.equal(n.collaborators.length, 2);

    const seen = [];
    const sub = n.onDidChange((c) => seen.push(...c));

    assert.deepEqual(
      await n.removeCollaborator({ id: 'agent:copilot/dead-session' }),
      { id: 'agent:copilot/dead-session', removed: true },
    );
    assert.deepEqual(n.collaborators.map((c) => c.id), ['user']);
    assert.deepEqual(seen, [{ kind: 'collaborators' }]);

    // Removing an absent id is a no-op with no change event.
    seen.length = 0;
    assert.deepEqual(
      await n.removeCollaborator({ id: 'agent:copilot/dead-session' }),
      { id: 'agent:copilot/dead-session', removed: false },
    );
    assert.deepEqual(seen, []);

    // Removing the last collaborator empties the list cleanly without recording `user`.
    assert.deepEqual(await n.removeCollaborator({ id: 'user' }), { id: 'user', removed: true });
    assert.deepEqual(n.collaborators, []);

    // Freed color slot 0 is reused by the next collaborator.
    await verbs.show(n, { by: 'agent:copilot/fresh' }, ctx);
    assert.equal(n.collaborators[0].color, 0);

    // Blank/missing id fails with id-required.
    await assert.rejects(() => n.removeCollaborator({ id: '   ' }), { code: 'id-required' });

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
});
