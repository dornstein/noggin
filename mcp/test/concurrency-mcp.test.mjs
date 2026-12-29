// MCP multi-session concurrency behavioral tests (TDD foundation).
//
// Models multiple long-lived `noggin-mcp` processes (Claude Code, Codex CLI,
// Copilot CLI sessions) sharing one `.noggin.yaml` file concurrently.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { verbs } from '@noggin/engine';
import '@noggin/engine/providers/file';
import { openFileNoggin } from '@noggin/engine/providers/file';
import '@noggin/engine/providers/http';
import '@noggin/engine/providers/memory';
import { fromYaml } from '@noggin/engine/serializers/yaml';
import { openStateDb } from '@noggin/settings/state-db';

import { TOOLS, disposeCachedNoggins, openNogginByLocation } from '../tools.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MCP = path.resolve(HERE, '..', 'noggin-mcp.mjs');

// A tool call saves what its agent is doing, which mustn't land in the real one.
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-home-'));
test.after(() => fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));

/**
 * Interactive long-lived MCP stdio client (mirrors how real agent hosts keep
 * one `noggin-mcp` server running across many tool calls in a session).
 */
function startMcpClient(clientName, env = { ...process.env, NOGGIN_HOME: HOME }, cwd = process.cwd()) {
  const child = spawn(process.execPath, [MCP], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env,
    cwd,
  });
  let nextId = 1;
  let buf = '';
  let stderr = '';
  const pending = new Map();

  child.stderr.on('data', (d) => { stderr += d; });
  child.stdout.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.id != null && pending.has(msg.id)) {
        const { resolve } = pending.get(msg.id);
        pending.delete(msg.id);
        resolve(msg);
      }
    }
  });
  child.on('exit', (code) => {
    for (const { reject } of pending.values()) {
      reject(new Error(`MCP (${clientName}) exited ${code}; stderr:\n${stderr}`));
    }
    pending.clear();
  });

  function send(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  return {
    async init() {
      await send('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: clientName, version: '0' },
      });
    },
    async callTool(name, args) {
      const resp = await send('tools/call', { name, arguments: args });
      return {
        isError: resp.result?.isError === true,
        text: resp.result?.content?.[0]?.text ?? '',
      };
    },
    close() {
      return new Promise((resolve) => {
        if (child.exitCode !== null) { resolve(); return; }
        child.once('exit', () => resolve());
        child.stdin.end();
      });
    },
  };
}

test('long-lived MCP server immediately observes an external session’s child add before closing the parent (without 2s poll delay)', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-watch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.noggin.yaml');

  const mcp = startMcpClient('session-1');
  t.after(() => mcp.close());
  await mcp.init();

  // Session 1 (MCP) creates Parent — server opens and caches the noggin.
  const added = await mcp.callTool('noggin_add', { noggin: file, title: 'Parent task' });
  assert.equal(added.isError, false, added.text);
  const keyMatch = added.text.match(/\[(i-[a-z0-9-]+)\]/);
  assert.ok(keyMatch, `expected key in ${added.text}`);
  const parentKey = keyMatch[1];

  // Session 2 (external process / handle) adds an open child under Parent.
  const peer = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
  await verbs.add(peer, {
    by: 'agent:session-2',
    title: 'Blocking child',
    placement: { kind: 'into', anchor: parentKey },
  });
  await peer.dispose();

  // Wait 200ms (past the 50ms fs.watch debounce, far below the 2000ms poll interval).
  await new Promise((r) => setTimeout(r, 200));

  // Session 1 attempts to close Parent without force/closeAll: MUST fail with open-descendants!
  const closed = await mcp.callTool('noggin_done', { noggin: file, key: parentKey });
  assert.equal(closed.isError, true, `expected open-descendants error, got success: ${closed.text}`);
  assert.match(closed.text, /open-descendants/);

  const doc = fromYaml(fs.readFileSync(file, 'utf8'));
  assert.equal(doc.items.find((i) => i.key === parentKey).status, 'pending');
});

test('5 parallel MCP server processes concurrently adding prerequisites and appending instructions lose zero updates', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-five-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, '.noggin.yaml');

  // Seed shared target + 5 prerequisite items.
  const seed = await openFileNoggin(file, { watch: false, pollIntervalMs: 0 });
  const targetKey = (await verbs.add(seed, { by: 'user', title: 'Shared epic' })).targetKey;
  const prereqKeys = [];
  for (let i = 0; i < 5; i++) {
    prereqKeys.push((await verbs.add(seed, { by: 'user', title: `Prereq ${i + 1}` })).targetKey);
  }
  await verbs.setInstructions(seed, { text: 'Base.' });
  await seed.dispose();

  const clients = Array.from({ length: 5 }, (_, i) => startMcpClient(`mcp-session-${i + 1}`));
  t.after(() => Promise.all(clients.map((c) => c.close())));
  await Promise.all(clients.map((c) => c.init()));

  // Warm each MCP server's cache on the initial document before racing!
  await Promise.all(clients.map((c) => c.callTool('noggin_show', { noggin: file })));

  // All 5 sessions concurrently add their own prerequisite to Shared epic.
  const editResults = await Promise.all(
    clients.map((c, i) =>
      c.callTool('noggin_edit', { noggin: file, key: targetKey, addPrerequisites: [prereqKeys[i]] }),
    ),
  );
  for (const r of editResults) assert.equal(r.isError, false, r.text);

  // All 5 sessions concurrently append an instruction paragraph.
  const instrResults = await Promise.all(
    clients.map((c, i) =>
      c.callTool('noggin_instructions', { noggin: file, layer: 'noggin', append: `MCP rule ${i + 1}.` }),
    ),
  );
  for (const r of instrResults) assert.equal(r.isError, false, r.text);

  const doc = fromYaml(fs.readFileSync(file, 'utf8'));
  const epic = doc.items.find((i) => i.key === targetKey);
  assert.deepEqual([...(epic.after ?? [])].sort(), [...prereqKeys].sort(),
    'all 5 prerequisites added by parallel MCP servers must survive');
  for (let i = 0; i < 5; i++) {
    assert.ok(
      (doc.instructions ?? '').includes(`MCP rule ${i + 1}.`),
      `missing MCP rule ${i + 1} in:\n${doc.instructions}`,
    );
  }
});

test('a noggin has the same cards however it is opened', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-cards-')));
  const file = path.join(dir, 'work.yaml');
  const uri = pathToFileURL(file).href;
  const home = path.join(dir, 'home');
  const state = openStateDb({ path: path.join(home, 'state.db') });
  const mcp = startMcpClient('session-1', { ...process.env, NOGGIN_HOME: home }, dir);
  t.after(async () => {
    await mcp.close();
    state.dispose();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  await mcp.init();
  await mcp.callTool('noggin_add', { noggin: file, title: 'Task' });

  for (const noggin of [file, './work.yaml', uri]) {
    const posted = await mcp.callTool('noggin_notify', { noggin, summary: `From ${noggin}`, replace: false });
    assert.equal(posted.isError, false, posted.text);
  }
  // While the server saves when its agent was seen, `list` gives what was last read.
  await state.cards.whenRead();
  assert.deepEqual(state.cards.list().map((card) => card.nogginUri), [uri, uri, uri]);
  const dismissed = await mcp.callTool('noggin_notify', { noggin: './work.yaml', dismiss: true });
  assert.match(dismissed.text, /^Dismissed 3 notifications/);
  await state.cards.whenRead();
  assert.deepEqual(state.cards.list(), []);
});

test('a noggin that isn’t a file has cards too, and nothing but the database is created', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-cards-'));
  const state = openStateDb({ path: path.join(dir, 'state.db') });
  const server = http.createServer((req, res) => {
    res.end('schemaVersion: 1\ntitle: From the web\nitems: []\n');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await disposeCachedNoggins();
    server.closeAllConnections();
    server.close();
    state.dispose();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });

  const uris = [`http://127.0.0.1:${server.address().port}/work.yaml`, 'memory://work'];
  const notify = TOOLS.find((tool) => tool.name === 'noggin_notify');
  for (const uri of uris) {
    const noggin = await openNogginByLocation(uri);
    await notify.handler({ summary: 'Ready?' }, noggin, 'agent:test', null, undefined, { notifications: state.cards });
  }
  assert.deepEqual(state.cards.list().map((card) => card.nogginUri), uris);
  assert.deepEqual(fs.readdirSync(dir), ['state.db']);
});

test('a tool call saves when its agent used noggin and the item it read', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-doing-')));
  const noggin = path.join(dir, 'work.yaml');
  const nogginUri = pathToFileURL(noggin).href;
  const home = path.join(dir, 'home');
  const state = openStateDb({ path: path.join(home, 'state.db') });
  const mcp = startMcpClient('session-1', { ...process.env, NOGGIN_HOME: home }, dir);
  t.after(async () => {
    await mcp.close();
    state.dispose();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  const saved = async (isExpected) => {
    for (let i = 0; i < 100; i++) {
      const [row] = state.collaborators.list();
      if (row && isExpected(row)) return row;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.fail(`not saved: ${JSON.stringify(state.collaborators.list())}`);
  };
  const keyIn = (text) => text.match(/\[(i-[a-z0-9-]+)/)[1];

  await mcp.init();
  const item = keyIn((await mcp.callTool('noggin_add', { noggin, title: 'Task' })).text);
  const added = await saved(() => true);
  assert.deepEqual(added, { id: 'agent:session-1', seenAt: added.seenAt });

  const link = keyIn((await mcp.callTool('noggin_link', { noggin, key: item })).text);
  assert.notEqual(link, item);
  await mcp.callTool('noggin_show', { noggin, key: link });
  const read = await saved((row) => row.reading);
  assert.deepEqual(read.reading, { nogginUri, key: item, at: read.reading.at });

  await mcp.callTool('noggin_show', { noggin });
  const later = await saved((row) => row.seenAt > read.seenAt);
  assert.deepEqual(later.reading, read.reading);
});

test('a database that can’t be used doesn’t fail or delay a tool call', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-broken-')));
  const noggin = path.join(dir, 'work.yaml');
  fs.writeFileSync(path.join(dir, 'state.db'), 'not a database');
  const mcp = startMcpClient('session-1', { ...process.env, NOGGIN_HOME: dir }, dir);
  t.after(async () => {
    await mcp.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  await mcp.init();
  assert.equal((await mcp.callTool('noggin_add', { noggin, title: 'Task' })).isError, false);
  const at = Date.now();
  assert.equal((await mcp.callTool('noggin_show', { noggin })).isError, false);
  assert.ok(Date.now() - at < 1_000);
});

test('a tool call doesn’t wait for a busy database', async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-busy-')));
  const noggin = path.join(dir, 'work.yaml');
  const state = openStateDb({ path: path.join(dir, 'state.db') });
  await state.collaborators.save('agent:other', { seenAt: new Date().toISOString() });
  const mcp = startMcpClient('session-1', { ...process.env, NOGGIN_HOME: dir }, dir);
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(state.path, { timeout: 5_000 });
  t.after(async () => {
    db.close();
    await mcp.close();
    state.dispose();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  await mcp.init();
  await mcp.callTool('noggin_add', { noggin, title: 'Task' });
  db.exec('BEGIN EXCLUSIVE');
  const at = Date.now();
  assert.equal((await mcp.callTool('noggin_show', { noggin })).isError, false);
  assert.ok(Date.now() - at < 1_000, `took ${Date.now() - at} ms`);
  db.exec('ROLLBACK');
});
