// MCP multi-session concurrency behavioral tests (TDD foundation).
//
// Models multiple long-lived `noggin-mcp` processes (Claude Code, Codex CLI,
// Copilot CLI sessions) sharing one `.noggin.yaml` file concurrently.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { verbs } from '@noggin/engine';
import '@noggin/engine/providers/file';
import { openFileNoggin } from '@noggin/engine/providers/file';
import { fromYaml } from '@noggin/engine/serializers/yaml';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MCP = path.resolve(HERE, '..', 'noggin-mcp.mjs');

/**
 * Interactive long-lived MCP stdio client (mirrors how real agent hosts keep
 * one `noggin-mcp` server running across many tool calls in a session).
 */
function startMcpClient(clientName, env = process.env) {
  const child = spawn(process.execPath, [MCP], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env,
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
