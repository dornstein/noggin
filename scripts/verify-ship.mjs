#!/usr/bin/env node
// Fast local pre-ship verification across every package in the repo.
//
// Syncs plugin/skills + plugin/extensions first, then runs all unit tests,
// typechecks, bundle smoke tests, and the docs API-drift build in parallel so
// every failure across every package surfaces in one ~25s pass before pushing.
//
// Usage:
//   node scripts/verify-ship.mjs          # sync + all fast package checks
//   node scripts/verify-ship.mjs --ct     # also run ui Playwright CT tests
//   node scripts/verify-ship.mjs --no-sync

import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const args = new Set(argv);

const concurrencyArgIdx = argv.indexOf('--concurrency');
const defaultConcurrency = 2;
const concurrency = concurrencyArgIdx >= 0
  ? Math.max(1, Number.parseInt(argv[concurrencyArgIdx + 1], 10) || defaultConcurrency)
  : defaultConcurrency;

if (args.has('--help') || args.has('-h')) {
  console.log([
    'Usage: node scripts/verify-ship.mjs [--ct] [--no-sync] [--concurrency N]',
    '',
    'Runs sync-skill.mjs followed by every fast package check in a bounded worker pool:',
    '  the architecture map, engine, settings, identity, rpc, cli, mcp, bundle smoke tests,',
    '  ui (+ copilot), desktop, and docs site build (API drift audit).',
    '',
    'Options:',
    '  --ct             Also run ui Playwright component tests (npm run test:ct)',
    '  --no-sync        Skip running scripts/sync-skill.mjs first',
    `  --concurrency N  Max checks to run in parallel (default: ${defaultConcurrency})`,
  ].join('\n'));
  process.exit(0);
}

const COMSPEC = process.env.ComSpec || 'cmd.exe';

function runStep({ name, cmd, cmdArgs, cwd = ROOT }) {
  const started = Date.now();
  const isWinNpm = process.platform === 'win32' && cmd === 'npm';
  const spawnCmd = isWinNpm ? COMSPEC : cmd;
  const spawnArgs = isWinNpm ? ['/d', '/s', '/c', `npm ${cmdArgs.join(' ')}`] : cmdArgs;
  return new Promise((resolve) => {
    const child = spawn(spawnCmd, spawnArgs, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    const chunks = [];
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => chunks.push(d));
    child.on('error', (err) => {
      resolve({
        name,
        ok: false,
        code: 1,
        ms: Date.now() - started,
        output: `${Buffer.concat(chunks).toString('utf8')}\n${err.message}`,
      });
    });
    child.on('close', (code) => {
      resolve({
        name,
        ok: code === 0,
        code: code ?? 1,
        ms: Date.now() - started,
        output: Buffer.concat(chunks).toString('utf8'),
      });
    });
  });
}

async function runSequence(name, steps) {
  const started = Date.now();
  const outputs = [];
  for (const step of steps) {
    const r = await runStep({ ...step, name });
    if (r.output.trim()) outputs.push(r.output.trimEnd());
    if (!r.ok) {
      return { name, ok: false, code: r.code, ms: Date.now() - started, output: outputs.join('\n\n') };
    }
  }
  return { name, ok: true, code: 0, ms: Date.now() - started, output: outputs.join('\n\n') };
}

const fmtSec = (ms) => `${(ms / 1000).toFixed(1)}s`;
const totalStart = Date.now();

if (!args.has('--no-sync')) {
  const syncRes = await runStep({
    name: 'sync-skill',
    cmd: process.execPath,
    cmdArgs: [path.join(ROOT, 'scripts', 'sync-skill.mjs')],
  });
  console.log(`${syncRes.ok ? 'PASS' : 'FAIL'}  sync-skill (${fmtSec(syncRes.ms)})`);
  if (!syncRes.ok) {
    console.error('\n--- sync-skill ---\n' + syncRes.output);
    process.exit(syncRes.code || 1);
  }
}

const NPM = 'npm';

const checks = [
  {
    name: 'boundaries',
    steps: [{ cmd: process.execPath, cmdArgs: [path.join(ROOT, 'scripts', 'check-boundaries.mjs')] }],
  },
  {
    name: 'engine',
    steps: [{ cmd: NPM, cmdArgs: ['test'], cwd: path.join(ROOT, 'engine') }],
  },
  {
    name: 'ui+copilot',
    steps: [
      { cmd: NPM, cmdArgs: ['run', 'typecheck'], cwd: path.join(ROOT, 'ui') },
      { cmd: NPM, cmdArgs: ['test'], cwd: path.join(ROOT, 'ui') },
    ],
  },
  {
    name: 'docs:build',
    steps: [
      {
        cmd: process.execPath,
        cmdArgs: [path.join(ROOT, 'docs', 'site', 'build.mjs'), '--out', path.join(ROOT, 'docs', 'site', '_dist')],
      },
    ],
  },
  {
    name: 'desktop',
    steps: [
      { cmd: NPM, cmdArgs: ['run', 'typecheck'], cwd: path.join(ROOT, 'desktop') },
      { cmd: NPM, cmdArgs: ['test'], cwd: path.join(ROOT, 'desktop') },
    ],
  },
  {
    name: 'rpc',
    steps: [
      { cmd: NPM, cmdArgs: ['run', 'typecheck'], cwd: path.join(ROOT, 'rpc') },
      { cmd: NPM, cmdArgs: ['test'], cwd: path.join(ROOT, 'rpc') },
    ],
  },
  {
    name: 'settings',
    steps: [
      { cmd: NPM, cmdArgs: ['run', 'typecheck'], cwd: path.join(ROOT, 'settings') },
      { cmd: NPM, cmdArgs: ['test'], cwd: path.join(ROOT, 'settings') },
    ],
  },
  {
    name: 'identity',
    steps: [{ cmd: NPM, cmdArgs: ['test'], cwd: path.join(ROOT, 'identity') }],
  },
  {
    name: 'cli',
    steps: [{ cmd: NPM, cmdArgs: ['test'], cwd: path.join(ROOT, 'cli') }],
  },
  {
    name: 'mcp',
    steps: [{ cmd: NPM, cmdArgs: ['test'], cwd: path.join(ROOT, 'mcp') }],
  },
  {
    name: 'bundles:smoke',
    steps: [
      { cmd: process.execPath, cmdArgs: [path.join(ROOT, 'scripts', 'smoke-test-cli.mjs')] },
      { cmd: process.execPath, cmdArgs: [path.join(ROOT, 'scripts', 'smoke-test-mcp.mjs')] },
    ],
  },
];

if (args.has('--ct')) {
  checks.push({
    name: 'ui:ct',
    steps: [{ cmd: NPM, cmdArgs: ['run', 'test:ct'], cwd: path.join(ROOT, 'ui') }],
  });
}

const results = new Array(checks.length);
let nextIndex = 0;

async function worker() {
  while (true) {
    const idx = nextIndex++;
    if (idx >= checks.length) return;
    const check = checks[idx];
    const res = await runSequence(check.name, check.steps);
    results[idx] = res;
    console.log(`${res.ok ? 'PASS' : 'FAIL'}  ${res.name.padEnd(14)} (${fmtSec(res.ms)})`);
  }
}

await Promise.all(Array.from({ length: Math.min(concurrency, checks.length) }, () => worker()));

const failed = results.filter((r) => !r.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed in ${fmtSec(Date.now() - totalStart)}.`,
);

if (failed.length > 0) {
  for (const res of failed) {
    console.error(`\n================ FAIL: ${res.name} ================\n${res.output}`);
  }
  process.exit(1);
}
