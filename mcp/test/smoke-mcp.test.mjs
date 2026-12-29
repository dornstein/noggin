// Smoke test: the MCP server boots, responds to `tools/list`, and exposes
// the expected verb tools. Mirrors what an MCP host (Codex/VS Code) does
// on first contact, just enough to catch wiring breakage.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MCP = path.resolve(HERE, '..', 'noggin-mcp.mjs');

// A tool call saves what its agent is doing, which mustn't land in the real one.
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-home-'));
test.after(() => fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));

function callTool(method, params = {}, env = { ...process.env, NOGGIN_HOME: HOME }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MCP], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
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
  for (const verb of ['add', 'move', 'done', 'edit', 'show', 'note', 'delete', 'link', 'where', 'skill']) {
    const name = `noggin_${verb}`;
    assert.ok(names.includes(name), `tools/list missing verb '${name}'; got: ${names.join(', ')}`);
  }
  for (const removed of ['noggin_push', 'noggin_goto', 'noggin_pop']) {
    assert.ok(!names.includes(removed), `tools/list still has '${removed}'`);
  }
  for (const name of ['noggin_done', 'noggin_edit', 'noggin_note', 'noggin_move', 'noggin_delete', 'noggin_link']) {
    const tool = resp.result.tools.find((t) => t.name === name);
    assert.ok(tool.inputSchema.required.includes('key'), `${name} should require key`);
  }
});

test('tools/call rejects an argument the tool does not declare instead of ignoring it', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const noggin = path.join(dir, 'n.yaml');
  const resp = await callTool('tools/call', { name: 'noggin_note', arguments: { noggin, at: '1', text: 'x' } });
  assert.equal(resp.result?.isError, true, JSON.stringify(resp));
  assert.match(resp.result.content[0].text, /^Error \(noggin-error\): unknown argument `at` for noggin_note; valid arguments: noggin, key, text$/);
  assert.equal(fs.existsSync(noggin), false, 'nothing should have been written');
});

test('tools/call rejects outline paths where a key is required', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const noggin = path.join(dir, 'n.yaml');
  await callTool('tools/call', { name: 'noggin_add', arguments: { noggin, title: 'Task' } });
  const resp = await callTool('tools/call', { name: 'noggin_done', arguments: { noggin, key: '1' } });
  assert.equal(resp.result?.isError, true, JSON.stringify(resp));
  assert.match(resp.result.content[0].text, /Error \(invalid-key\): expected an item key, got outline path '1'/);
});

test('tools/call returns the changed item as a text-tree row', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const noggin = path.join(dir, 'n.yaml');
  const resp = await callTool('tools/call', { name: 'noggin_add', arguments: { noggin, title: 'Write the formatter' } });
  assert.equal(resp.result?.isError, undefined, JSON.stringify(resp));
  assert.match(resp.result.content[0].text, /^- 1 ○ Write the formatter \[i-[a-z0-9-]+\]\n$/);
});

test('noggin_add supports bulk subtrees, sibling items, rich fields, and %refs', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const noggin = path.join(dir, 'n.yaml');

  const subtree = await callTool('tools/call', {
    name: 'noggin_add',
    arguments: {
      noggin,
      title: 'Feature',
      status: 'in_progress',
      notes: ['Initial plan'],
      children: [
        { ref: '%a', title: 'Step A', status: 'done' },
        { title: 'Step B', prerequisites: ['%a'], attachments: [{ target: 'docs/spec.md', label: 'Spec' }] },
      ],
    },
  });
  assert.equal(subtree.result?.isError, undefined, JSON.stringify(subtree));
  const out = subtree.result.content[0].text;
  assert.match(out, /^- 1 ◑ Feature \[i-[a-z0-9-]+\]\n/);
  assert.match(out, /  - 1\.1 ✓ Step A \[i-[a-z0-9-]+\]\n/);
  assert.match(out, /  - 1\.2 ○ Step B \[i-[a-z0-9-]+\]\n/);
  assert.match(out, /\[Spec\]\(docs\/spec\.md\)/);

  const featureKey = out.match(/\[([^\]]+)\]/)?.[1];
  const siblings = await callTool('tools/call', {
    name: 'noggin_add',
    arguments: {
      noggin,
      into: featureKey,
      items: [
        { title: 'Step C', children: [{ title: 'Step C.1' }] },
        { title: 'Step D' },
      ],
    },
  });
  assert.equal(siblings.result?.isError, undefined, JSON.stringify(siblings));
  const sibText = siblings.result.content[0].text;
  assert.match(sibText, /^- 1\.3 ○ Step C \[i-[a-z0-9-]+\]\n  - 1\.3\.1 ○ Step C\.1 \[i-[a-z0-9-]+\]\n- 1\.4 ○ Step D \[i-[a-z0-9-]+\]\n$/);

  const badField = await callTool('tools/call', {
    name: 'noggin_add',
    arguments: { noggin, items: [{ title: 'Oops', bogus: true }] },
  });
  assert.equal(badField.result?.isError, true);
  assert.match(badField.result.content[0].text, /unknown field `bogus`/);
});

test('noggin_instructions writes the noggin layer to the noggin and the user layer to settings', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const noggin = path.join(dir, 'n.yaml');
  const env = { ...process.env, NOGGIN_HOME: dir };
  const call = async (args) => {
    const resp = await callTool('tools/call', { name: 'noggin_instructions', arguments: { noggin, ...args } }, env);
    return { isError: resp.result?.isError === true, text: resp.result.content[0].text };
  };
  await call({ layer: 'noggin', replace: 'Track open questions.' });
  await call({ layer: 'user', replace: 'Be brief.' });
  const both = await call({ layer: 'user', append: 'Use keys.' });
  assert.deepEqual(JSON.parse(both.text), { noggin: 'Track open questions.', user: 'Be brief.\n\nUse keys.' });
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).global['agent.instructions'],
    'Be brief.\n\nUse keys.');
  const noLayer = await call({ replace: 'x' });
  assert.equal(noLayer.isError, true);
  assert.match(noLayer.text, /layer is required/);
});

test('noggin_skill lists built-in skills, loads a recipe by name, and rejects unknown names', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const noggin = path.join(dir, 'n.yaml');
  const listResp = await callTool('tools/call', { name: 'noggin_skill', arguments: { noggin } });
  assert.equal(listResp.result?.isError, undefined, JSON.stringify(listResp));
  const listText = listResp.result.content[0].text;
  assert.match(listText, /status \(builtin, scope: noggin & item\)/);
  assert.match(listText, /plan \(builtin, scope: item; applies to: /);
  assert.match(listText, /build \(builtin, scope: item; applies to: /);
  assert.match(listText, /validate \(builtin, scope: item; applies to: /);
  assert.match(listText, /close \(builtin, scope: item; applies to: /);
  assert.match(listText, /explain \(builtin, scope: item\)/);
  assert.doesNotMatch(listText, /\bprogress-report\b/);
  assert.doesNotMatch(listText, /\bdecompose\b/);

  const loadResp = await callTool('tools/call', {
    name: 'noggin_skill',
    arguments: { noggin, name: 'status' },
  });
  assert.equal(loadResp.result?.isError, undefined, JSON.stringify(loadResp));
  assert.match(loadResp.result.content[0].text, /^# Noggin skill: status/);

  const missingResp = await callTool('tools/call', {
    name: 'noggin_skill',
    arguments: { noggin, name: 'does-not-exist' },
  });
  assert.equal(missingResp.result?.isError, true);
  assert.match(missingResp.result.content[0].text, /unknown skill 'does-not-exist'/);
});

test('noggin_skill writes and deletes custom skills in noggin and user layers with precedence and built-in warning', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-skills-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const noggin = path.join(dir, 'n.yaml');
  const env = { ...process.env, NOGGIN_HOME: dir };
  const call = async (args) => {
    const resp = await callTool('tools/call', { name: 'noggin_skill', arguments: { noggin, ...args } }, env);
    return { isError: resp.result?.isError === true, text: resp.result.content[0].text };
  };

  // Save a user-layer skill and a noggin-layer skill.
  const saveUser = await call({
    layer: 'user',
    name: 'weekly-exec',
    description: 'Weekly exec digest',
    scope: 'both',
    body: 'Summarize weekly progress.',
  });
  assert.equal(saveUser.isError, false, saveUser.text);
  assert.match(saveUser.text, /Saved skill `weekly-exec` \(all my noggins, scope: noggin & item\)/);
  assert.doesNotMatch(saveUser.text, /Warning:/);

  const saveNoggin = await call({
    layer: 'noggin',
    name: 'weekly-exec',
    description: 'Repo exec digest',
    scope: 'noggin',
    body: 'Summarize this repo.',
  });
  assert.equal(saveNoggin.isError, false, saveNoggin.text);
  assert.match(saveNoggin.text, /Saved skill `weekly-exec` \(this noggin, scope: noggin\)/);

  // Resolution precedence: noggin > user.
  const loaded = await call({ name: 'weekly-exec' });
  assert.equal(loaded.isError, false, loaded.text);
  assert.match(loaded.text, /Layer: noggin/);
  assert.match(loaded.text, /Summarize this repo\./);

  // Saving with a built-in name succeeds but warns that it hides the built-in.
  const shadow = await call({
    layer: 'noggin',
    name: 'status',
    description: 'Custom status',
    scope: 'both',
    body: 'Custom status recipe.',
  });
  assert.equal(shadow.isError, false, shadow.text);
  assert.match(shadow.text, /Warning: `status` has the same name as a built-in skill/);

  // appliesTo limits which items offer the skill, and shows up when reading it back.
  const limited = await call({
    layer: 'user', name: 'ship', scope: 'item', appliesTo: { status: ['in_progress'], waiting: false }, body: 'Ship.',
  });
  assert.equal(limited.isError, false, limited.text);
  assert.match((await call({ name: 'ship' })).text, /Scope: item; applies to: in_progress, not waiting/);
  assert.equal((await call({ layer: 'user', name: 'ship', delete: true })).isError, false);

  // Built-in layer cannot be written or deleted directly.
  const badLayer = await call({ layer: 'builtin', name: 'plan', delete: true });
  assert.equal(badLayer.isError, true);

  // Delete noggin override falls back to user layer; then delete user layer.
  const delNoggin = await call({ layer: 'noggin', name: 'weekly-exec', delete: true });
  assert.equal(delNoggin.isError, false, delNoggin.text);
  assert.match(delNoggin.text, /Deleted skill `weekly-exec` from this noggin/);

  const loadedAfter = await call({ name: 'weekly-exec' });
  assert.match(loadedAfter.text, /Layer: user/);

  const delUser = await call({ layer: 'user', name: 'weekly-exec', delete: true });
  assert.equal(delUser.isError, false, delUser.text);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).global['agent.skills'].length, 0);
});

test('releasePluginCwd drops the plugin install dir as cwd so it can be removed while running, without touching workspace cwds', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-mcp-cwd-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pluginDir = path.join(dir, 'plugin');
  const scriptPath = path.join(pluginDir, 'skills', 'noggin', 'noggin-mcp.bundle.mjs');
  const workspaceDir = path.join(dir, 'workspace');
  fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.writeFileSync(path.join(pluginDir, 'plugin.json'), '{}');

  const mcpUrl = pathToFileURL(MCP).href;
  const runChild = (cwd) => new Promise((resolve, reject) => {
    const code = `
      import { releasePluginCwd } from ${JSON.stringify(mcpUrl)};
      releasePluginCwd(${JSON.stringify(scriptPath)});
      process.stdout.write(process.cwd() + '\\n');
      process.stdin.resume();
      process.stdin.once('end', () => process.exit(0));
    `;
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.stdout.once('data', (chunk) => resolve({ child, cwdAfter: chunk.toString().trim(), getStderr: () => stderr }));
    child.once('exit', (c) => { if (c !== 0) reject(new Error(`child exited ${c}: ${stderr}`)); });
  });

  const stopChild = (child) => new Promise((resolve) => {
    if (child.exitCode !== null) { resolve(); return; }
    child.once('exit', () => resolve());
    child.stdin.end();
  });

  // Spawned with cwd inside the plugin dir: releases pluginDir so rmSync succeeds while alive.
  const inPlugin = await runChild(pluginDir);
  try {
    assert.equal(
      fs.realpathSync(inPlugin.cwdAfter).toLowerCase(),
      fs.realpathSync(os.homedir()).toLowerCase(),
    );
    fs.rmSync(pluginDir, { recursive: true, force: true });
    assert.equal(fs.existsSync(pluginDir), false);
  } finally {
    await stopChild(inPlugin.child);
  }

  // Recreate plugin dir and spawn from a separate workspace dir: cwd stays on workspaceDir.
  fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
  fs.writeFileSync(path.join(pluginDir, 'plugin.json'), '{}');
  const inWorkspace = await runChild(workspaceDir);
  try {
    assert.equal(
      fs.realpathSync(inWorkspace.cwdAfter).toLowerCase(),
      fs.realpathSync(workspaceDir).toLowerCase(),
    );
  } finally {
    await stopChild(inWorkspace.child);
  }
});
