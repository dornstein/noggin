// Collaborators: persisted per-noggin list of participants recorded on
// both writes and reads (`by`), with permanent color assignment.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  COLLABORATOR_ICONS, countChangesBy, diffDocuments, emailPersonId, isPersonId, normalizeDocument, parsePersonId, verbs,
} from '../noggin-api.mjs';
import { openFileNoggin } from '../providers/file.mjs';
import { openLocalStorageNoggin } from '../providers/localstorage.mjs';
import { openMemoryNoggin } from '../providers/memory.mjs';
import { fromYaml, toYaml } from '../serializers/yaml.mjs';
import { fromJson, toJson } from '../serializers/json.mjs';
import { makeTempNoggin } from './helpers.mjs';

describe('collaborators', () => {
  it('records collaborators on writes and reads, preserving color without storing icon', async () => {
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

    // Doing something again keeps the color, takes a new name, and saves nothing else.
    await verbs.note(n, { by: 'agent:copilot/sess-aaaa1111', byName: 'Fix parser', key: item, text: 'checked' }, ctx);
    assert.deepEqual(n.collaborators[0], { id: 'agent:copilot/sess-aaaa1111', name: 'Fix parser', color: 0 });
    assert.equal(n.collaborators.length, 3);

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
        },
        {
          id: 'user',
          color: null,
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

    // Re-archiving and then having the collaborator read or write auto-unarchives it immediately.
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

  it('show changes the noggin only to add, rename, or unarchive the reader', async () => {
    const n = await openMemoryNoggin();
    const key = (await n.add({ by: 'user', title: 'Alpha' })).targetKey;
    const by = 'agent:copilot/s1';
    let changes = 0;
    const sub = n.onDidChange(() => { changes += 1; });
    const changesFrom = async (opts) => {
      changes = 0;
      await n.show({ by, ...opts });
      return changes;
    };

    assert.equal(await changesFrom({ byName: 'First title' }), 1);
    assert.equal(await changesFrom({ byName: 'First title' }), 0);
    assert.equal(await changesFrom({ key }), 0);
    assert.equal(await changesFrom({ byName: 'Second title' }), 1);
    await n.archiveCollaborator({ id: by });
    assert.equal(await changesFrom({}), 1);
    sub.dispose();
  });

  it('drops the live details older noggins kept, at the next save, and reading saves nothing after that', async () => {
    const at = '2026-12-05T00:00:00.000Z';
    const old = {
      schemaVersion: 1,
      items: [],
      collaborators: [{
        id: 'agent:copilot/s1', name: 'Old chat', color: 2, icon: 'rocket', archived: true,
        firstSeenAt: at, lastSeenAt: at, workspace: 'C:\\repos\\a', worktree: true, branch: 'main', attention: { key: 'i-1', kind: 'read', at },
      }],
    };
    const kept = [{ id: 'agent:copilot/s1', name: 'Old chat', color: 2, icon: 'rocket', archived: true }];
    assert.deepEqual(normalizeDocument(old).collaborators, kept);

    const storage = new Map([['noggin:old', toYaml(old)]]);
    const page = await openLocalStorageNoggin({
      slot: 'old', storage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, text) => storage.set(key, text) },
    });
    assert.deepEqual(page.collaborators, kept);
    await page.dispose();

    const temp = makeTempNoggin(old);
    const n = await openFileNoggin(temp.file);
    try {
      assert.deepEqual(n.collaborators, kept);
      const before = temp.readText();
      await n.show({ by: 'user' });
      assert.notEqual(temp.readText(), before);
      assert.deepEqual(temp.read().collaborators, [...kept, { id: 'user', color: null }]);
      const after = temp.readText();
      await n.show({ by: 'user' });
      assert.equal(temp.readText(), after);
    } finally {
      await n.dispose();
      temp.cleanup();
    }
  });

  it('customizes and resets collaborator color and semantic icon via setCollaboratorAppearance', async () => {
    assert.equal(COLLABORATOR_ICONS.length, 40);
    let t = 1_700_000_000_000;
    const ctx = { now: () => new Date(t += 1000) };
    const n = await openMemoryNoggin();

    await verbs.show(n, { by: 'agent:copilot/s1', byName: 'Release prep' }, ctx);
    await verbs.add(n, { by: 'user', title: 'Ship v1' }, ctx);

    const seen = [];
    const sub = n.onDidChange((c) => seen.push(...c));

    // Set both color and semantic icon.
    const r1 = await n.setCollaboratorAppearance({ id: 'agent:copilot/s1', color: 5, icon: 'rocket' });
    assert.deepEqual(r1, { id: 'agent:copilot/s1', color: 5, icon: 'rocket', changed: true });
    assert.equal(n.collaborators[0].color, 5);
    assert.equal(n.collaborators[0].icon, 'rocket');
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

describe('people', () => {
  it('reads and makes person IDs', () => {
    assert.deepEqual(parsePersonId('person:entra/t1/o1'), { kind: 'entra', value: 't1/o1' });
    for (const id of ['user', 'agent:copilot/1', 'person:', 'person:email/', undefined]) assert.equal(parsePersonId(id), null);
    assert.equal(isPersonId('user'), true);
    assert.equal(isPersonId('agent:claude-code'), false);
    assert.equal(emailPersonId(' Ada@Example.com '), 'person:email/ada@example.com');
    for (const text of ['', 'ada', 'a b@example.com', '@example.com']) assert.equal(emailPersonId(text), null);
  });

  it('gives every change saved as user to a person, in history and deleted items too', async () => {
    const me = 'person:email/me@example.com';
    const n = await openMemoryNoggin();
    const key = (await verbs.add(n, { by: 'user', title: 'Mine' })).targetKey;
    await verbs.note(n, { by: 'user', key, text: 'the user asked' });
    await verbs.note(n, { by: 'agent:claude-code', key, text: 'done' });
    const gone = (await verbs.add(n, { by: 'user', title: 'Gone' })).targetKey;
    await verbs.delete(n, { by: 'user', key: gone });
    const seen = [];
    n.onDidChange((changes) => seen.push(...changes));
    assert.equal(countChangesBy(n, 'user'), 4);

    assert.deepEqual(await verbs.replaceCollaborator(n, { from: 'user', to: me, name: 'Me' }), { from: 'user', to: me, changed: true });

    assert.doesNotMatch(JSON.stringify([n.items, n.deleted, n.collaborators]), /"user"/);
    assert.equal(countChangesBy(n, 'user'), 0);
    assert.equal(countChangesBy(n, me), 4);
    const item = n.findByKey(key);
    assert.equal(item.createdBy, me);
    assert.equal(item.lastChangedBy, 'agent:claude-code');
    assert.ok(item.history.some((entry) => entry.text === 'the user asked' && entry.by === me));
    // They're one of several now, so they get a color of their own.
    assert.deepEqual(n.collaborators.map((c) => [c.id, c.name, c.color]), [[me, 'Me', 1], ['agent:claude-code', undefined, 0]]);
    assert.ok(seen.some((change) => change.kind === 'updated' && change.key === key));

    assert.equal((await verbs.replaceCollaborator(n, { from: 'user', to: me })).changed, false);
  });

  it('keeps the appearance of someone who is already here', async () => {
    const me = 'person:email/me@example.com';
    const n = await openMemoryNoggin();
    await verbs.add(n, { by: me, byName: 'Me', title: 'New' });
    await verbs.setCollaboratorAppearance(n, { id: me, icon: 'rocket', color: 4 });
    await verbs.add(n, { by: 'user', title: 'Old' });
    await verbs.replaceCollaborator(n, { from: 'user', to: me });
    assert.deepEqual(n.collaborators, [{ id: me, name: 'Me', color: 4, icon: 'rocket' }]);
  });

  it('replaceCollaborator refuses missing or equal ids', async () => {
    const n = await openMemoryNoggin();
    await assert.rejects(verbs.replaceCollaborator(n, { from: 'user' }), { code: 'id-required' });
    await assert.rejects(verbs.replaceCollaborator(n, { from: 'user', to: 'user' }), { code: 'invalid-option' });
  });
});
