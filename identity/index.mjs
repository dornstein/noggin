// Finds the IDs a person can work under on this computer, and picks the one to
// start with. Only this part of noggin looks accounts up; see
// docs/architecture-boundaries.md.
//
// IDs are `person:<kind>/<ID>`, and get saved in noggins:
//
//   person:email/me@example.com        from git, or typed
//   person:github/8538095              the number, because a login can change
//   person:entra/<tenant>/<object ID>
//   person:local/me@my-computer        when git has no email

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { findEntra, findGit, findGitHub, thisComputer } from './accounts.mjs';
import { runCommand } from './run-command.mjs';

const LOOKUPS = { git: findGit, github: findGitHub, entra: findEntra };

/** The places {@link createIdentity} can look. */
export const ACCOUNT_SOURCES = Object.freeze(Object.keys(LOOKUPS));

/** Which place an ID could be found in again; none for the ID of this computer. */
const SOURCE_OF_KIND = { email: 'git', github: 'github', entra: 'entra' };
const kindOf = (id) => /^person:([a-z]+)\/./.exec(id)?.[1];

/** The nearest folder that exists to a noggin's, or the home folder if it isn't a file. */
function folderOf(location) {
  let file;
  try {
    if (/^file:/i.test(location)) file = fileURLToPath(location);
    else if (path.isAbsolute(location)) file = location;
  } catch { /* not a usable address */ }
  if (!file) return os.homedir();
  let folder = path.dirname(file);
  while (!fs.existsSync(folder)) {
    const parent = path.dirname(folder);
    if (parent === folder) return os.homedir();
    folder = parent;
  }
  return folder;
}

export function createIdentity({ choices, run = runCommand, onError = () => {} }) {
  const picking = new Map();
  let saving = Promise.resolve();
  /** Sources already tried for IDs nobody recognized, so an unused tool runs once. */
  const tried = new Set();

  const mine = () => choices.get('identity.mine') ?? [];
  const recall = (id) => mine().find((person) => person.id === id) ?? { id };

  /** Not being able to save only means looking it up again next time. */
  async function save(...args) {
    try { await choices.set(...args); }
    catch (error) { onError(error); }
  }

  /** Adds people to the ones known to be this person, or updates what they're called. */
  function remember(people) {
    // One at a time, because each replaces the whole list.
    return saving = saving.then(async () => {
      const known = mine();
      const next = [...known];
      for (const person of people) {
        const at = next.findIndex((other) => other.id === person.id);
        if (at < 0) next.push(person);
        else next[at] = { ...next[at], ...person };
      }
      if (JSON.stringify(next) !== JSON.stringify(known)) await save('identity.mine', next);
    });
  }

  async function find(location, source, { signal } = {}) {
    const lookup = LOOKUPS[source];
    if (!lookup) throw new TypeError(`unknown account source: ${source}`);
    const people = await lookup({ folder: folderOf(location), run, signal });
    await remember(people);
    return people;
  }

  async function pick(location) {
    const [person = thisComputer()] = await find(location, 'git');
    await remember([person]);
    // Saved, so changing git's settings later doesn't change who you are here.
    await save('identity.current', person.id, location);
    return person;
  }

  return {
    find,

    async current(location) {
      const chosen = choices.get('identity.current', location);
      if (chosen) return recall(chosen);
      let picked = picking.get(location);
      if (!picked) {
        picked = pick(location).finally(() => picking.delete(location));
        picking.set(location, picked);
      }
      return picked;
    },

    async recognize(location, ids) {
      const known = new Set(mine().map((person) => kindOf(person.id)));
      const sources = new Set(ids.map(kindOf).filter((kind) => kind && !known.has(kind)).map((kind) => SOURCE_OF_KIND[kind]));
      await Promise.all([...sources].filter((source) => source && !tried.has(source)).map(async (source) => {
        tried.add(source);
        try { await find(location, source); }
        catch (error) { onError(error); }
      }));
    },
  };
}
