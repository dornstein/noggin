// Smoke test: the MCP server boots, responds to `tools/list`, and exposes
// the expected verb tools. Mirrors what an MCP host (Codex/VS Code) does
// on first contact, just enough to catch wiring breakage.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MCP = path.resolve(HERE, '..', 'noggin-mcp.mjs');

function callTool(method, params = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MCP], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code !== 0 && code !== null) {
        reject(new Error(`MCP exited ${code}\nstderr: ${stderr}\nstdout: ${stdout}`));
        return;
      }
      const lines = stdout.split('\n').filter(Boolean);
      const responses = lines.map((l) => {
        try { return JSON.parse(l); } catch { return null; }
      }).filter(Boolean);
      const match = responses.find((r) => r.id === 1);
      if (!match) reject(new Error(`no response for id 1\nstdout: ${stdout}\nstderr: ${stderr}`));
      else resolve(match);
    });

    const init = JSON.stringify({
      jsonrpc: '2.0', id: 0, method: 'initialize',
      params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'smoke', version: '0' } },
    });
    const req = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
    child.stdin.write(init + '\n');
    child.stdin.write(req + '\n');
    child.stdin.end();
  });
}

test('MCP server responds to tools/list with the verb tools', async () => {
  const resp = await callTool('tools/list');
  assert.ok(resp.result, `no result: ${JSON.stringify(resp)}`);
  const names = resp.result.tools.map((t) => t.name);
  for (const verb of ['add', 'move', 'done', 'edit', 'show', 'note', 'delete', 'link', 'where']) {
    const name = `noggin_${verb}`;
    assert.ok(names.includes(name), `tools/list missing verb '${name}'; got: ${names.join(', ')}`);
  }
  for (const removed of ['noggin_push', 'noggin_goto', 'noggin_pop']) {
    assert.ok(!names.includes(removed), `tools/list still has '${removed}'`);
  }
  for (const name of ['noggin_done', 'noggin_edit', 'noggin_note', 'noggin_move']) {
    const tool = resp.result.tools.find((t) => t.name === name);
    assert.ok(tool.inputSchema.required.includes('path'), `${name} should require path`);
  }
});

test('tools/call rejects an argument the tool does not declare instead of ignoring it', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const noggin = path.join(dir, 'n.yaml');
  const resp = await callTool('tools/call', { name: 'noggin_note', arguments: { noggin, at: '1', text: 'x' } });
  assert.equal(resp.result?.isError, true, JSON.stringify(resp));
  const envelope = JSON.parse(resp.result.content[0].text);
  assert.match(envelope.error.message, /unknown argument `at` for noggin_note; valid arguments: noggin, path, text/);
  assert.equal(fs.existsSync(noggin), false, 'nothing should have been written');
});
