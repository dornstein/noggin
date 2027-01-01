// Each place a person's IDs can come from. Every lookup returns an empty list
// when its tool isn't installed or nobody is signed in to it.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const HOST = 'github.com';

function parseJson(text) {
  try { return JSON.parse(text); }
  catch { return undefined; }
}

const lines = (text) => (text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

/** Without its developer tools, a Mac answers any use of git by offering to install them. */
async function hasGit(run, options, platform) {
  if (platform !== 'darwin') return true;
  return (await run('xcode-select', ['-p'], options)) !== undefined;
}

/** Every email git has for this folder, with the one it would commit under first. */
export async function findGit({ folder, run, signal, platform = process.platform }) {
  if (!await hasGit(run, { signal }, platform)) return [];
  const get = (...args) => run('git', ['-C', folder, 'config', ...args], { signal });
  const [emails, name] = await Promise.all([get('--get-all', 'user.email'), get('user.name')]);
  const label = name?.trim();
  const unique = new Map();
  for (const email of lines(emails).reverse()) {
    if (/^[^\s@]+@[^\s@]+$/.test(email)) unique.set(email.toLowerCase(), email);
  }
  return [...unique].map(([key, email]) => ({ id: `person:email/${key}`, label: email, ...(label && { name: label }) }));
}

function githubPerson(user) {
  if (!Number.isInteger(user?.id) || typeof user.login !== 'string') return undefined;
  return { id: `person:github/${user.id}`, label: user.login, name: user.name?.trim() || user.login };
}

/**
 * Asks GitHub who an account is, as that account. GitHub hides the accounts a
 * company manages from everyone outside it, so asking as another one fails.
 *
 * Noggin never sees the account's secret: this gives GitHub's own tool a folder
 * that names the account, and it finds the secret where it keeps them.
 */
async function askAsAccount(login, { run, signal }) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'noggin-gh-'));
  try {
    await fs.writeFile(path.join(folder, 'config.yml'), 'version: "1"\n');
    await fs.writeFile(path.join(folder, 'hosts.yml'), [
      `${HOST}:`,
      '    git_protocol: https',
      '    users:',
      `        ${login}:`,
      `    user: ${login}`,
      '',
    ].join('\n'));
    const user = parseJson(await run('gh', ['api', '--hostname', HOST, 'user'], {
      signal,
      // Either of these would make it answer for a different account.
      env: { GH_CONFIG_DIR: folder, GH_TOKEN: undefined, GITHUB_TOKEN: undefined },
    }));
    return user?.login?.toLowerCase() === login.toLowerCase() ? githubPerson(user) : undefined;
  } finally {
    await fs.rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

/** Every github.com account GitHub's command-line tool is signed in to. */
export async function findGitHub({ run, signal }) {
  const status = parseJson(await run('gh', ['auth', 'status', '--json', 'hosts'], { signal }));
  if (!status) {
    // Older versions can't list their accounts, but can say which is in use.
    const person = githubPerson(parseJson(await run('gh', ['api', '--hostname', HOST, 'user'], { signal })));
    return person ? [person] : [];
  }
  const logins = [...new Set((status.hosts?.[HOST] ?? []).map((account) => account.login))]
    .filter((login) => typeof login === 'string' && /^[\w-]+$/.test(login));
  const people = await Promise.all(logins.map(async (login) =>
    githubPerson(parseJson(await run('gh', ['api', '--hostname', HOST, `users/${login}`], { signal })))
      ?? askAsAccount(login, { run, signal })));
  return people.filter(Boolean);
}

/** The person signed in to Microsoft Entra's command-line tool. */
export async function findEntra({ run, signal }) {
  // Quick, and says whether anyone is signed in; the other takes seconds.
  const account = parseJson(await run('az', ['account', 'show', '--output', 'json'], { signal }));
  if (!account?.tenantId || account.user?.type !== 'user') return [];
  const user = parseJson(await run('az', ['ad', 'signed-in-user', 'show', '--output', 'json'], { signal }));
  if (!user?.id) return [];
  const label = user.userPrincipalName ?? account.user.name;
  return [{
    id: `person:entra/${account.tenantId}/${user.id}`.toLowerCase(),
    label,
    name: user.displayName?.trim() || label,
  }];
}

/** Whoever is signed in to this computer: always there, but means nothing on another one. */
export function thisComputer() {
  let name;
  try { name = os.userInfo().username; }
  catch { name = process.env.USERNAME ?? process.env.USER; }
  name ||= 'person';
  const label = `${name}@${os.hostname()}`;
  return { id: `person:local/${label.toLowerCase().replace(/\s+/g, '-')}`, label, name };
}
