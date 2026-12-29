#!/usr/bin/env node
// Checks that the code keeps to the map in docs/architecture-boundaries.md:
// that each part refers only to the parts, and the things outside noggin, on
// its line. Also that an app's UI reaches its backend only through $shared-rpc,
// and that a backend uses its UI only for the list of what it can ask for.
//
//   node scripts/check-boundaries.mjs
//
// It reads imports, so it can't see a part being used some other way.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC = 'docs/architecture-boundaries.md';
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** Where each part is. The first match wins. */
const PARTS = [
  ['$safe-file-access', /^engine\/providers\/(safe-file|sqlite)\./],
  ['$noggin-storage', /^engine\/providers\//],
  ['$engine', /^engine\//],
  ['$chat-state', /^settings\/src\/(notifications|questions|requests|state-db)\./],
  ['$settings', /^settings\//],
  ['$shared-rpc', /^rpc\//],
  ['$shared-ui', /^ui\//],
  ['$plugin-ui', /^copilot\/canvas\//],
  ['$copilot-bridge', /^copilot\/copilot-bridge\//],
  ['$vscode-bridge', /^copilot\/vscode-bridge\//],
  ['$plugin-backend', /^copilot\//],
  ['$desktop-ui', /^desktop\/src\/renderer\//],
  ['$desktop-backend', /^desktop\//],
  ['$cli', /^cli\//],
  ['$agent-tools', /^mcp\//],
];
const partOf = (file) => PARTS.find(([, where]) => where.test(file))?.[0];

/** The way in to both $settings and $chat-state, and not part of either. */
const SETTINGS_INDEX = 'settings/src/index.ts';

const OUTSIDE = [
  ['@files', /^(node:)?fs(\/promises)?$/],
  ['@electron', /^electron(-updater)?$/],
  ['@vscode', /^@vscode\//],
  ['@copilot', /^@github\/copilot/],
];
const OUTSIDE_GLOBALS = [
  ['@web', /\bfetch\(|\bnew (EventSource|WebSocket|XMLHttpRequest)\b/],
  ['@page-storage', /\bwindow\.(local|session)Storage\b|\b(localStorage|sessionStorage|indexedDB)(\.|\?\.|\[)/],
];

/** The code that carries $shared-rpc between the panel and its backend. */
const CARRIES_RPC = 'copilot/canvas/http-transport.ts';

/** All that a backend may use of its UI: the list of what that UI can ask for. */
const UI_REQUESTS = {
  '$plugin-backend': 'copilot/canvas/panel-requests',
  '$desktop-backend': 'desktop/src/renderer/src/desktop-requests',
};

const EXCEPTIONS = [
  // In the doc's known exceptions.
  { file: 'rpc/src/server-adapter.ts', uses: '$chat-state' },
  // Not settled: David hasn't said whether these are exceptions or belong on the map.
  { file: 'settings/src/notifications.ts', uses: '$settings', isUnsettled: true },
  { file: 'settings/src/state-db.ts', uses: '$settings', isUnsettled: true },
];

const problems = [];

function readMap() {
  const block = read(DOC).match(/## The map[\s\S]*?```\r?\n([\s\S]*?)```/)?.[1];
  if (!block) throw new Error(`No map found in ${DOC}.`);
  const map = new Map();
  let uses;
  for (const line of block.split(/\r?\n/)) {
    const [left, right] = line.includes('->') ? line.split('->') : [null, line];
    if (left) map.set(left.trim(), uses = new Set());
    for (const name of right.match(/[$@][a-z-]+/g) ?? []) uses.add(name);
  }
  return map;
}

/** Which of the two parts behind settings/src/index.ts each name comes from. */
function readSettingsNames() {
  const names = new Map();
  for (const [, list, from] of read(SETTINGS_INDEX).matchAll(/export (?:type )?\{([^}]*)\} from '\.\/([^']+)'/g)) {
    for (const name of namesIn(list)) names.set(name, partOf(`settings/src/${from}`));
  }
  return names;
}

const namesIn = (list) => list.split(',')
  .map((name) => name.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0])
  .filter((name) => /^\w+$/.test(name));

const map = readMap();
const settingsNames = readSettingsNames();

/** What an import refers to: `[part or @name, file]` pairs. */
function targetsOf(file, specifier, list) {
  if (specifier.startsWith('.')) {
    const target = path.posix.join(path.posix.dirname(file), specifier);
    const part = partOf(target);
    return part ? [[part, target]] : [];
  }
  if (specifier === '@noggin/settings') {
    const parts = list ? namesIn(list).map((name) => settingsNames.get(name)) : ['$settings', '$chat-state'];
    return parts.map((part) => [part, specifier]);
  }
  const own = specifier.match(/^@noggin\/(engine|settings|rpc|ui)(?:[-/](.*))?$/);
  if (own) {
    const [, folder, inside = ''] = own;
    return [[partOf(folder === 'settings' ? `settings/src/${inside}.` : `${folder}/${inside}.`), specifier]];
  }
  return OUTSIDE.filter(([, is]) => is.test(specifier)).map(([name]) => [name, specifier]);
}

function check(file) {
  const part = partOf(file);
  const lines = read(file).split(/\r?\n/).filter((line) => !/^\s*\/\//.test(line));
  const found = [];
  // Doc comments count here, because they refer to types.
  for (const m of lines.join('\n').matchAll(/(?:\{([^{}]*)\}\s*from\s*|\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\(\s*)(['"])([^'"\n]+)\2/g)) {
    found.push(...targetsOf(file, m[3], m[1]));
  }
  const code = lines.filter((line) => !/^\s*\/?\*/.test(line)).map((line) => line.replace(/\s\/\/ .*$/, '')).join('\n');
  if (file !== CARRIES_RPC) {
    for (const [name, isUsed] of OUTSIDE_GLOBALS) if (isUsed.test(code)) found.push([name, name]);
  }
  for (const [uses, target] of found) {
    if (uses === part) continue;
    if (!map.get(part)?.has(uses)) {
      const exception = EXCEPTIONS.find((e) => e.file === file && e.uses === uses);
      if (exception) exception.isFound = true;
      else problems.push(`${file}: ${part} may not use ${uses} (${target})`);
    } else if (UI_REQUESTS[part] && partOf(target) === uses && /-ui$/.test(uses) && target.replace(/\.\w+$/, '') !== UI_REQUESTS[part]) {
      problems.push(`${file}: ${part} may use only ${UI_REQUESTS[part]} from ${uses} (${target})`);
    }
  }
}

const described = new Set([...read(DOC).matchAll(/^\| `(\$[a-z-]+)` \|/gm)].map(([, name]) => name));
for (const [name] of PARTS) {
  if (!described.has(name)) problems.push(`${DOC}: ${name} isn't in the table of parts`);
  if (!map.has(name)) problems.push(`${DOC}: ${name} isn't on the map`);
}
for (const name of new Set([...described, ...map.keys()])) {
  if (!PARTS.some(([part]) => part === name)) problems.push(`scripts/check-boundaries.mjs: doesn't know where ${name} is`);
}

const isTest = (file) => /(^|\/)(test|__tests__)\/|\.test\.|^copilot\/test-/.test(file);
const SOURCES = ['engine', 'settings/src', 'rpc/src', 'ui/src', 'copilot', 'desktop/src', 'cli', 'mcp'];
const files = [...new Set(execFileSync('git', ['ls-files', '-co', '--exclude-standard', ...SOURCES], { cwd: ROOT, encoding: 'utf8' }).split('\n'))]
  .filter((file) => /\.(m?[jt]s|[jt]sx)$/.test(file) && !isTest(file) && file !== SETTINGS_INDEX && fs.existsSync(path.join(ROOT, file)));
for (const file of files) check(file);

for (const { file, uses, isFound } of EXCEPTIONS) {
  if (!isFound) problems.push(`scripts/check-boundaries.mjs: ${file} no longer uses ${uses}, so remove its exception`);
}

if (problems.length > 0) {
  console.error(`${problems.join('\n')}\n\nSee ${DOC}. Only David can change the map or make an exception.`);
  process.exit(1);
}
const unsettled = EXCEPTIONS.filter((e) => e.isUnsettled);
console.log(`${files.length} files keep to the map in ${DOC}.`);
if (unsettled.length > 0) {
  console.log(`Waiting for David to settle:\n${unsettled.map((e) => `  ${e.file} uses ${e.uses}`).join('\n')}`);
}
