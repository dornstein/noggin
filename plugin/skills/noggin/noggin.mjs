#!/usr/bin/env node
// AUTO-SYNCED FROM cli/noggin.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// Noggin CLI — thin wrapper over the engine.
//
// Responsibilities:
//   1. Parse argv into { verb, positional, flags }.
//   2. Resolve a noggin location (--noggin / $NOGGIN / default).
//   3. Translate flags into verb option objects.
//   4. Dispatch to `verbs.X(noggin, opts)` from the engine.
//   5. Format the result for a terminal.
//
// All noggin logic lives in the engine. This file owns nothing about
// the data model — only argv interpretation and terminal rendering.
//
// Embedding: I/O and noggin construction are injected. `runCommand(argv,
// { io, openNoggin, defaultLocationLabel })` returns a Promise<exitCode>
// and never touches `process` directly, so the same dispatcher powers
// the shebang entry below and the in-browser playground on the docs site.
//
// The Node file provider is imported lazily so the browser bundle can
// avoid pulling in `node:fs`/`node:os`/`node:path`.

import {
  NogginError,
  providers,
  formatSuccess, formatError,
  formatTree, formatTarget, formatAddResult, formatDeleteResult,
  verbs,
} from '@noggin/engine';
import {
  resolveSkills, findSkill, formatSkillReach, formatSkillMarkdown, isBuiltinSkillName,
} from '@noggin/engine/skills';
import { cliErrorMessage } from './error-messages.mjs';

// ── Argument parsing ─────────────────────────────────────────────────────────

const VALUE_FLAGS = new Set([
  'noggin', 'title', 'before', 'after', 'into', 'add-prerequisite', 'remove-prerequisite',
  'add-attachment', 'remove-attachment',
  'status', 'state', 'hide-state', 'by', 'replace', 'append',
  'note', 'from-json', 'from-file',
  'description', 'scope', 'applies-to', 'body', 'rename-from',
]);
// Value flags that may repeat; each use adds one more value to a list.
const LIST_FLAGS = new Set([
  'add-prerequisite', 'remove-prerequisite', 'add-attachment', 'remove-attachment',
  'state', 'hide-state', 'note',
]);
const BOOL_FLAGS = new Set([
  'json', 'with-json', 'help', 'no-children', 'with-descriptions', 'with-notes', 'with-history', 'done', 'open',
  'draft', 'pause', 'resume', 'archive', 'unarchive', 'subtree', 'clear',
  'recursive', 'with-siblings', 'with-descendants', 'with-all', 'force',
  'close-all',
]);

// Internal sentinel: fail() throws this so runCommand() can convert it
// into an exit code without unwinding into the embedder's stack.
class ExitSignal extends Error {
  constructor(code) { super(`exit:${code}`); this.code = code; this.name = 'ExitSignal'; }
}

function fail(ctx, msg, code = 2, errCode = 'noggin-error', data) {
  if (ctx.json) {
    const envelope = formatError({
      verb: ctx.verb,
      error: new NogginError(msg, { code: errCode, exitCode: code, data }),
    });
    ctx.io.stderr(JSON.stringify(envelope, null, 2) + '\n');
  } else {
    ctx.io.stderr(`noggin: ${msg}\n`);
  }
  throw new ExitSignal(code);
}

/** Render a NogginError into the CLI's user-facing form. */
function failWithNogginError(ctx, err) {
  const msg = cliErrorMessage({
    verb: ctx.verb,
    code: err.code,
    message: err.message,
    data: err.data,
  });
  if (ctx.json) {
    // The CLI's --json output represents the CLI, not the engine: the
    // message field carries the CLI-flavored string (with --flag
    // vocabulary). Structured `code` + `data` stay stable across
    // hosts; the catalog rendering is what differs.
    const cliErr = new NogginError(msg, { code: err.code, exitCode: err.exitCode, data: err.data });
    ctx.io.stderr(JSON.stringify(formatError({ verb: ctx.verb, error: cliErr }), null, 2) + '\n');
  } else {
    ctx.io.stderr(`noggin: ${msg}\n`);
  }
  throw new ExitSignal(err.exitCode);
}

function parseFlagToken(token) {
  const eq = token.indexOf('=');
  if (eq < 0) return { key: token.slice(2), value: undefined, hasInlineValue: false };
  return { key: token.slice(2, eq), value: token.slice(eq + 1), hasInlineValue: true };
}

function parseArgs(ctx, argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') { flags.help = true; continue; }
    if (a.startsWith('--')) {
      const { key, value, hasInlineValue } = parseFlagToken(a);
      if (BOOL_FLAGS.has(key)) { flags[key] = true; continue; }
      if (VALUE_FLAGS.has(key)) {
        const val = hasInlineValue ? value : argv[i + 1];
        if (val === undefined || val.startsWith('--')) {
          fail(ctx, `flag --${key} requires a value`);
        }
        flags[key] = LIST_FLAGS.has(key) ? [...(flags[key] ?? []), val] : val;
        if (!hasInlineValue) i++;
        continue;
      }
      fail(ctx, `unknown flag: --${key}`);
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function splitCommand(ctx, argv) {
  const leading = [];
  let i = 0;
  while (i < argv.length && (argv[i].startsWith('--') || argv[i] === '-h')) {
    const a = argv[i];
    leading.push(a);
    const parsedFlag = a.startsWith('--') ? parseFlagToken(a) : null;
    const key = a === '--help' || a === '-h' ? 'help' : parsedFlag ? parsedFlag.key : null;
    if (key && VALUE_FLAGS.has(key)) {
      if (parsedFlag?.hasInlineValue) {
        i++;
      } else if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) {
        fail(ctx, `flag --${key} requires a value`);
      } else {
        leading.push(argv[i + 1]);
        i += 2;
      }
    } else {
      i++;
    }
  }
  return {
    verb: argv[i],
    args: [...leading, ...argv.slice(i + 1)],
  };
}

// ── Output formatting (terminal-only helpers) ────────────────────────────────
//
// Trees print in the engine's text tree format (docs/site/pages/text-format.md),
// the same text the MCP and Copilot tools return.

function printJson(ctx, envelope) {
  ctx.io.stdout(JSON.stringify(envelope, null, 2) + '\n');
}

function emitOutput(ctx, flags, human, data) {
  if (flags.json) {
    printJson(ctx, formatSuccess({ verb: ctx.verb, data }));
    return;
  }
  human();
  if (flags['with-json']) {
    ctx.io.stdout('\n');
    printJson(ctx, formatSuccess({ verb: ctx.verb, data }));
  }
}

/** A change verb's result: the changed item as a one-entry tree. */
function emitChanged(ctx, view, flags) {
  emitOutput(ctx, flags, () => ctx.io.stdout(formatTarget(view)), view ?? null);
}

// ── Flag → verb opts translators ─────────────────────────────────────────────

/**
 * Edge translator for human CLI input: accepts an outline-number path
 * (`1.2`) or an item key and returns the resolved stable `ItemKey`.
 * Programmatic engine verbs take keys only; the CLI translates once here.
 */
function resolveToKey(noggin, raw) {
  return noggin.resolvePath(raw).key;
}

function parsePlacement(ctx, noggin, flags, commandName) {
  const present = ['before', 'after', 'into'].filter((k) => flags[k] !== undefined);
  if (present.length === 0) return undefined;
  if (present.length > 1) fail(ctx, `${commandName}: --before, --after, and --into are mutually exclusive`);
  const kind = present[0];
  return { kind, anchor: resolveToKey(noggin, flags[kind]) };
}

function closeFlags(flags) {
  return {
    force: flags.force === true,
    closeAll: flags['close-all'] === true,
  };
}

/**
 * Who is making the change, as verb options: --by, then $NOGGIN_BY, then
 * whichever of the person's IDs noggin's apps use for this noggin.
 */
async function resolveBy(ctx, flags, noggin) {
  if (flags.by) return { by: flags.by };
  if (typeof process !== 'undefined' && process.env && process.env.NOGGIN_BY) return { by: process.env.NOGGIN_BY };
  const person = await ctx.getPerson?.(noggin.location);
  return person ? { by: person.id, ...(person.name ? { byName: person.name } : {}) } : {};
}

// ── Command dispatch ─────────────────────────────────────────────────────────

async function readFromFileOrStdin(ctx, filePath) {
  if (filePath === '-') {
    if (ctx.io && typeof ctx.io.stdin === 'function') return await ctx.io.stdin();
    if (typeof process === 'undefined' || !process.stdin) {
      fail(ctx, 'add: stdin is not available in this host');
    }
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return Buffer.concat(chunks.map((c) => (typeof c === 'string' ? Buffer.from(c) : c))).toString('utf8');
  }
  const { readFileSync } = await import('node:fs');
  try {
    return readFileSync(filePath, 'utf8');
  } catch (e) {
    fail(ctx, `add: cannot read '${filePath}': ${e && e.message ? e.message : e}`, 1, 'io');
  }
}

const CLI_ADD_NODE_KEYS = new Set(['title', 'description', 'ref', 'status', 'paused', 'notes', 'attachments', 'prerequisites', 'children']);

function normalizeCliAddNode(ctx, noggin, raw, label = 'item') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    fail(ctx, `add: ${label} must be a JSON object`, 2, 'option-misused');
  }
  const unknown = Object.keys(raw).filter((k) => !CLI_ADD_NODE_KEYS.has(k));
  if (unknown.length > 0) {
    fail(ctx, `add: unknown field '${unknown[0]}' on ${label}`, 2, 'option-misused');
  }
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title) fail(ctx, `add: ${label}: title required`, 2, 'title-required');
  const out = { title };
  if (raw.description !== undefined) out.description = raw.description;
  if (raw.ref !== undefined) out.ref = raw.ref;
  if (raw.status !== undefined) {
    const mapped = typeof raw.status === 'string' ? STATUS_ARGS[raw.status] : undefined;
    if (!mapped) fail(ctx, `add: ${label}: status must be draft, pending, in-progress, or done`, 2, 'option-misused');
    out.status = mapped;
  }
  if (raw.paused !== undefined) out.paused = raw.paused;
  if (raw.notes !== undefined) out.notes = raw.notes;
  if (raw.attachments !== undefined) out.attachments = raw.attachments;
  if (raw.prerequisites !== undefined) {
    if (!Array.isArray(raw.prerequisites) || !raw.prerequisites.every((p) => typeof p === 'string' && p)) {
      fail(ctx, `add: ${label}: prerequisites must be a list of paths, keys, or %refs`, 2, 'option-misused');
    }
    out.prerequisites = raw.prerequisites.map((p) => (p.startsWith('%') ? p : resolveToKey(noggin, p)));
  }
  if (raw.children !== undefined) {
    if (!Array.isArray(raw.children)) fail(ctx, `add: ${label}: children must be an array`, 2, 'option-misused');
    out.children = raw.children.map((c, i) => normalizeCliAddNode(ctx, noggin, c, `${label}.children[${i}]`));
  }
  return out;
}

async function cmdAdd(ctx, { positional, flags }) {
  const hasFromJson = flags['from-json'] !== undefined;
  const hasFromFile = flags['from-file'] !== undefined;
  if (hasFromJson && hasFromFile) {
    fail(ctx, 'add: --from-json and --from-file are mutually exclusive');
  }

  if (hasFromJson || hasFromFile) {
    const conflicts = [
      positional.length > 0,
      flags.title !== undefined,
      flags.description !== undefined,
      flags.draft === true,
      flags.status !== undefined,
      flags.pause === true,
      flags.note !== undefined,
      flags['add-prerequisite'] !== undefined,
      flags['add-attachment'] !== undefined,
    ];
    if (conflicts.some(Boolean)) {
      fail(ctx, 'add: --from-json/--from-file cannot be combined with positional title or single-item flags');
    }
    const rawText = hasFromJson ? flags['from-json'] : await readFromFileOrStdin(ctx, flags['from-file']);
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (e) {
      fail(ctx, `add: invalid JSON: ${e && e.message ? e.message : e}`);
    }
    const noggin = await ctx.openNoggin(flags);
    const placement = parsePlacement(ctx, noggin, flags, 'add');
    const by = await resolveBy(ctx, flags, noggin);
    let addOpts;
    if (Array.isArray(parsed)) {
      if (parsed.length === 0) fail(ctx, 'add: JSON array must not be empty', 2, 'option-misused');
      addOpts = { items: parsed.map((n, i) => normalizeCliAddNode(ctx, noggin, n, `items[${i}]`)), placement, ...by };
    } else if (parsed && typeof parsed === 'object') {
      addOpts = { ...normalizeCliAddNode(ctx, noggin, parsed, 'root'), placement, ...by };
    } else {
      fail(ctx, 'add: JSON must be an item object or an array of item objects', 2, 'option-misused');
    }
    const result = await verbs.add(noggin, addOpts);
    emitOutput(ctx, flags, () => ctx.io.stdout(formatAddResult(result)), result);
    return;
  }

  if (flags.draft === true && flags.status !== undefined) {
    fail(ctx, 'add: --draft and --status are mutually exclusive');
  }
  let status;
  if (flags.draft === true) {
    status = 'draft';
  } else if (flags.status !== undefined) {
    status = STATUS_ARGS[flags.status];
    if (!status) fail(ctx, 'add: --status must be draft, pending, in-progress, or done');
  }

  const title = (flags.title || positional.join(' ')).trim();
  if (!title) fail(ctx, 'add: title required (--title, positional, --from-json, or --from-file)', 2, 'title-required');
  const noggin = await ctx.openNoggin(flags);
  const addOpts = {
    title,
    ...(flags.description !== undefined ? { description: flags.description } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(flags.pause === true ? { paused: true } : {}),
    ...(flags.note ? { notes: flags.note } : {}),
    ...(flags['add-prerequisite'] ? { prerequisites: flags['add-prerequisite'].map((p) => resolveToKey(noggin, p)) } : {}),
    ...(flags['add-attachment'] ? { attachments: flags['add-attachment'] } : {}),
    placement: parsePlacement(ctx, noggin, flags, 'add'),
    ...await resolveBy(ctx, flags, noggin),
  };
  const result = await verbs.add(noggin, addOpts);
  emitOutput(ctx, flags, () => ctx.io.stdout(formatAddResult(result)), result);
}

async function cmdMove(ctx, { positional, flags }) {
  if (positional.length > 1) fail(ctx, 'move: accepts at most one path');
  const noggin = await ctx.openNoggin(flags);
  const key = positional[0] !== undefined ? resolveToKey(noggin, positional[0]) : undefined;
  emitChanged(ctx, await verbs.move(noggin, {
    key,
    placement: parsePlacement(ctx, noggin, flags, 'move'),
    ...await resolveBy(ctx, flags, noggin),
  }), flags);
}

async function cmdDone(ctx, { positional, flags }) {
  if (positional.length > 1) fail(ctx, 'done: accepts at most one path');
  const noggin = await ctx.openNoggin(flags);
  const key = positional[0] !== undefined ? resolveToKey(noggin, positional[0]) : undefined;
  emitChanged(ctx, await verbs.done(noggin, {
    key,
    ...closeFlags(flags),
    ...await resolveBy(ctx, flags, noggin),
  }), flags);
}

const STATUS_ARGS = {
  draft: 'draft',
  pending: 'pending',
  'in-progress': 'in_progress',
  in_progress: 'in_progress',
  done: 'done',
};

const STATE_FILTER_ARGS = {
  draft: 'draft',
  ready: 'ready',
  waiting: 'waiting',
  'in-progress': 'in_progress',
  in_progress: 'in_progress',
  paused: 'paused',
  done: 'done',
  archived: 'archived',
};

function parseStateFlags(ctx, values, flagName) {
  if (!values || values.length === 0) return undefined;
  const out = [];
  for (const raw of values) {
    for (const part of String(raw).split(',')) {
      const token = part.trim().toLowerCase();
      if (!token) continue;
      const mapped = STATE_FILTER_ARGS[token];
      if (!mapped) {
        fail(ctx, `show: --${flagName} unknown state '${part.trim()}' (expected draft, ready, waiting, in-progress, paused, done, or archived)`);
      }
      if (!out.includes(mapped)) out.push(mapped);
    }
  }
  return out;
}

async function cmdEdit(ctx, { positional, flags }) {
  const statusFlags = [flags.done === true, flags.open === true, flags.draft === true, flags.status !== undefined];
  if (statusFlags.filter(Boolean).length > 1) {
    fail(ctx, 'edit: --done, --open, --draft, and --status are mutually exclusive');
  }
  if (flags.pause === true && flags.resume === true) {
    fail(ctx, 'edit: --pause and --resume are mutually exclusive');
  }
  if (flags.archive === true && flags.unarchive === true) {
    fail(ctx, 'edit: --archive and --unarchive are mutually exclusive');
  }
  let status;
  if (flags.status !== undefined) {
    status = STATUS_ARGS[flags.status];
    if (!status) fail(ctx, 'edit: --status must be draft, pending, in-progress, or done');
  }
  if (positional.length > 1) fail(ctx, 'edit: accepts at most one path');
  const noggin = await ctx.openNoggin(flags);
  const opts = {
    key: positional[0] !== undefined ? resolveToKey(noggin, positional[0]) : undefined,
    ...closeFlags(flags),
    ...await resolveBy(ctx, flags, noggin),
  };
  if (flags.done === true) opts.status = 'done';
  else if (flags.open === true) opts.status = 'pending';
  else if (flags.draft === true) opts.status = 'draft';
  else if (status) opts.status = status;
  if (flags.pause === true) opts.paused = true;
  else if (flags.resume === true) opts.paused = false;
  if (flags.archive === true) opts.archived = true;
  else if (flags.unarchive === true) opts.archived = false;
  if (flags.subtree === true) opts.subtree = true;
  if (flags.title !== undefined) opts.title = flags.title;
  if (flags.description !== undefined) opts.description = flags.description;
  if (flags['add-prerequisite']) opts.addPrerequisites = flags['add-prerequisite'].map((p) => resolveToKey(noggin, p));
  if (flags['remove-prerequisite']) opts.removePrerequisites = flags['remove-prerequisite'].map((p) => resolveToKey(noggin, p));
  if (flags['add-attachment']) opts.addAttachments = flags['add-attachment'];
  if (flags['remove-attachment']) opts.removeAttachments = flags['remove-attachment'];
  emitChanged(ctx, await verbs.edit(noggin, opts), flags);
}

async function cmdShow(ctx, { positional, flags }) {
  if (positional.length > 1) fail(ctx, 'show: accepts at most one path');
  const noggin = await ctx.openNoggin(flags);
  const withSiblings = flags['with-siblings'] === true || flags['with-all'] === true;
  const withDescendants = flags['with-descendants'] === true || flags['with-all'] === true;
  const noChildren = flags['no-children'] === true;
  if (withDescendants && noChildren) {
    fail(ctx, 'show: --with-descendants and --no-children are mutually exclusive');
  }
  const includeStates = parseStateFlags(ctx, flags.state, 'state');
  const excludeStates = parseStateFlags(ctx, flags['hide-state'], 'hide-state');
  const key = positional[0] !== undefined ? resolveToKey(noggin, positional[0]) : undefined;
  const view = await verbs.show(noggin, {
    key,
    includeChildren: !noChildren,
    withDescriptions: flags['with-descriptions'] === true,
    withNotes: flags['with-notes'] === true,
    withHistory: flags['with-history'] === true,
    withSiblings,
    withDescendants,
    ...(includeStates ? { includeStates } : {}),
    ...(excludeStates ? { excludeStates } : {}),
    ...await resolveBy(ctx, flags, noggin),
  });
  emitOutput(ctx, flags, () => ctx.io.stdout(formatTree(view, {
    descriptions: flags['with-descriptions'] === true,
    notes: flags['with-notes'] === true,
    history: flags['with-history'] === true,
  })), view);
}

async function cmdNote(ctx, { positional, flags }) {
  if (positional.length === 0) fail(ctx, 'note: path required; usage: noggin note <path> <text…>', 2, 'path-required');
  if (positional.length === 1) fail(ctx, 'note: text required; usage: noggin note <path> <text…>', 2, 'text-required');
  const noggin = await ctx.openNoggin(flags);
  emitChanged(ctx, await verbs.note(noggin, {
    key: resolveToKey(noggin, positional[0]),
    text: positional.slice(1).join(' ').trim(),
    ...await resolveBy(ctx, flags, noggin),
  }), flags);
}

async function cmdDelete(ctx, { positional, flags }) {
  if (positional.length > 1) fail(ctx, 'delete: accepts at most one path');
  const noggin = await ctx.openNoggin(flags);
  const key = positional[0] !== undefined ? resolveToKey(noggin, positional[0]) : undefined;
  const result = await verbs.delete(noggin, {
    key,
    recursive: flags.recursive === true,
    ...await resolveBy(ctx, flags, noggin),
  });
  emitOutput(ctx, flags, () => ctx.io.stdout(`${formatDeleteResult(result)}\n`), result);
}

async function cmdLink(ctx, { positional, flags }) {
  if (positional.length > 1) fail(ctx, 'link: accepts at most one path');
  const noggin = await ctx.openNoggin(flags);
  const key = positional[0] !== undefined ? resolveToKey(noggin, positional[0]) : undefined;
  emitChanged(ctx, await verbs.link(noggin, {
    key,
    placement: parsePlacement(ctx, noggin, flags, 'link'),
    ...await resolveBy(ctx, flags, noggin),
  }), flags);
}

async function cmdTitle(ctx, { positional, flags }) {
  if (flags.clear && positional.length > 0) {
    fail(ctx, 'title: --clear cannot be combined with a title argument');
  }
  const noggin = await ctx.openNoggin(flags);
  let result;
  if (flags.clear) {
    result = await verbs.setTitle(noggin, { title: '' });
  } else if (positional.length > 0) {
    result = await verbs.setTitle(noggin, { title: positional.join(' ') });
  } else {
    result = { title: noggin.title || '' };
  }
  emitOutput(
    ctx,
    flags,
    () => {
      ctx.io.stdout(result.title ? `${result.title}\n` : '(no title)\n');
    },
    result,
  );
}

async function cmdInstructions(ctx, { positional, flags }) {
  if (positional.length > 0) fail(ctx, 'instructions: takes no positional arguments; use --replace <text> or --append <text>');
  if (flags.replace !== undefined && flags.append !== undefined) {
    fail(ctx, 'instructions: --replace and --append are mutually exclusive');
  }
  const noggin = await ctx.openNoggin(flags);
  let result;
  if (flags.replace !== undefined) result = await verbs.setInstructions(noggin, { text: flags.replace });
  else if (flags.append !== undefined) result = await verbs.setInstructions(noggin, { text: flags.append, append: true });
  else result = { instructions: noggin.instructions };
  emitOutput(
    ctx,
    flags,
    () => {
      const text = result.instructions;
      ctx.io.stdout(text ? (text.endsWith('\n') ? text : text + '\n') : '(no instructions)\n');
    },
    result,
  );
}

// `pending,in_progress,not-waiting` -> { status: ['pending', 'in_progress'], waiting: false }
function parseAppliesTo(ctx, text) {
  const appliesTo = {};
  for (const term of text.split(',').map((s) => s.trim()).filter(Boolean)) {
    const flag = /^(not-)?(waiting|paused|archived)$/.exec(term);
    if (flag) {
      const value = !flag[1];
      if (appliesTo[flag[2]] === !value) fail(ctx, `skill set: --applies-to has both '${flag[2]}' and 'not-${flag[2]}'`);
      appliesTo[flag[2]] = value;
    } else if (['draft', 'pending', 'in_progress', 'done'].includes(term)) {
      (appliesTo.status ??= []).push(term);
    } else {
      fail(ctx, `skill set: unknown --applies-to condition '${term}'; use draft, pending, in_progress, done, or [not-]waiting, [not-]paused, [not-]archived`);
    }
  }
  return appliesTo;
}

async function cmdSkill(ctx, { positional, flags }) {
  const noggin = await ctx.openNoggin(flags);
  const sub = positional[0];

  if (sub === 'set') {
    const name = positional[1];
    if (!name || positional.length > 2) {
      fail(ctx, 'skill set: usage: skill set <name> [--description <text>] [--scope noggin|item|both] [--applies-to <conditions>] (--body <text>|--from-file <path|->) [--rename-from <old>]');
    }
    if (flags.body !== undefined && flags['from-file'] !== undefined) {
      fail(ctx, 'skill set: --body and --from-file are mutually exclusive');
    }
    const body = flags['from-file'] !== undefined
      ? await readFromFileOrStdin(ctx, flags['from-file'])
      : flags.body;
    const result = await verbs.setSkill(noggin, {
      name,
      ...(flags.description !== undefined ? { description: flags.description } : {}),
      ...(flags.scope !== undefined ? { scope: flags.scope } : {}),
      ...(flags['applies-to'] !== undefined ? { appliesTo: parseAppliesTo(ctx, flags['applies-to']) } : {}),
      body,
      ...(flags['rename-from'] !== undefined ? { renameFrom: flags['rename-from'] } : {}),
    });
    const hidesBuiltin = isBuiltinSkillName(result.skill.name);
    emitOutput(
      ctx,
      flags,
      () => {
        ctx.io.stdout(`Saved skill '${result.skill.name}' (${formatSkillReach(result.skill)}).\n`);
        if (hidesBuiltin) {
          ctx.io.stdout(`Warning: '${result.skill.name}' has the same name as a built-in skill and hides it until deleted or renamed.\n`);
        }
      },
      { ...result, hidesBuiltin },
    );
    return;
  }

  if (sub === 'delete') {
    const name = positional[1];
    if (!name || positional.length > 2) {
      fail(ctx, 'skill delete: usage: skill delete <name>');
    }
    const result = await verbs.deleteSkill(noggin, { name });
    emitOutput(
      ctx,
      flags,
      () => { ctx.io.stdout(`Deleted skill '${result.deleted}'.\n`); },
      result,
    );
    return;
  }

  if (positional.length > 1) {
    fail(ctx, 'skill: usage: skill [<name>] | skill set <name> … | skill delete <name>');
  }

  const skills = resolveSkills({
    nogginSkills: Array.isArray(noggin.skills) ? noggin.skills : [],
  });

  if (!sub) {
    emitOutput(
      ctx,
      flags,
      () => {
        if (!skills.length) {
          ctx.io.stdout('(no skills)\n');
          return;
        }
        for (const s of skills) {
          const desc = s.description ? ` — ${s.description}` : '';
          ctx.io.stdout(`- ${s.name} (${s.layer}, scope: ${formatSkillReach(s)})${desc}\n`);
        }
      },
      { skills },
    );
    return;
  }

  const skill = findSkill(sub, skills);
  if (!skill) {
    fail(ctx, `unknown skill '${sub}'`, 1, 'skill-not-found', { name: sub });
  }
  emitOutput(
    ctx,
    flags,
    () => { ctx.io.stdout(`${formatSkillMarkdown(skill)}\n`); },
    { skill },
  );
}

async function cmdWhere(ctx, { flags }) {
  const noggin = await ctx.openNoggin(flags);
  const location = noggin.describe();
  emitOutput(
    ctx,
    flags,
    () => { ctx.io.stdout(`${location}\n`); },
    location,
  );
}

async function cmdCopy(ctx, { positional, flags }) {
  // `noggin copy <from> <to>` — open both via the engine (separate from
  // ctx.openNoggin which is tied to --noggin/$NOGGIN/default) and call
  // verbs.copy. v1 is a whole-noggin append-only copy; see SKILL.md.
  if (positional.length < 2) {
    fail(ctx, 'copy: usage: noggin copy <from> <to>', 2, 'usage');
  }
  const [fromLoc, toLoc] = positional;
  const source = await ctx.openNogginAt(fromLoc);
  const dest = await ctx.openNogginAt(toLoc);
  const result = await verbs.copy(source, dest, await resolveBy(ctx, flags, dest));
  emitOutput(
    ctx,
    flags,
    () => {
      ctx.io.stdout(`copied ${result.copied} item(s) from ${source.describe()} to ${dest.describe()}\n`);
    },
    result,
  );
}

async function cmdProviders(ctx, { flags }) {
  const list = providers.list();
  emitOutput(
    ctx,
    flags,
    () => {
      if (list.length === 0) { ctx.io.stdout('(no providers registered)\n'); return; }
      const w = Math.max(...list.map((f) => f.scheme.length), 6);
      ctx.io.stdout(`${'scheme'.padEnd(w)}\n`);
      ctx.io.stdout(`${'-'.repeat(w)}\n`);
      for (const f of list) {
        ctx.io.stdout(`${f.scheme.padEnd(w)}\n`);
      }
    },
    list,
  );
}

async function cmdHelp(ctx) {
  ctx.io.stdout([
    'noggin — working-memory tree CLI',
    '',
    'An item has: title, status (pending, in progress, done), a paused flag, timestamps,',
    'and an append-only history log (structured audit events + free-form notes).',
    '',
    'Addressing:',
    '  path   an outline number like 1.2.3 (1-based positions from the top level),',
    '         or an item key (the [key] at the end of each row); paths shift as items',
    '         are added, moved, or deleted, keys never change',
    '  tree   "- <path> <state> <title> [<key>]", indented two spaces per level;',
    '         state: ⌹ archived, ✓ done, ⦷ paused, ◑ in progress, ◌ draft, ⊖ waiting on a prerequisite, ○ ready;',
    '         a link row ends "[<key> → <linked key>]"; a target\'s prerequisites',
    '         appear under "- prerequisites:", attachments under "- attachments:",',
    '         prose notes under "- notes:" (--with-notes),',
    '         and full structured history under "- history:" (--with-history);',
    '         an empty tree prints nothing',
    '',
    'Verbs:',
    '  add  <title> [--description D] [--draft|--status S] [--pause] [--note T]…',
    '       [--add-prerequisite P]… [--add-attachment T]… [--before|--after|--into <path>]',
    '  add  (--from-json <json>|--from-file <path|->) [--before|--after|--into <path>]',
    '                                  add one item or a bulk JSON object/array (supports nested children, notes,',
    '                                  attachments, prerequisites, and intra-batch %ref handles); end of top level by default',
    '  move <path> (--before|--after|--into <path>)',
    '                                  relocate an item; required placement flag picks the destination',
    '  done <path> [--force|--close-all]',
    '                                  mark done (idempotent);',
    '                                  --close-all closes any open descendants first;',
    '                                  --force closes the target anyway, leaving kids open',
    '                                  and ignoring open prerequisites',
    '  edit <path> [--done|--open|--draft|--status S] [--pause|--resume] [--archive|--unarchive [--subtree]] [--title T] [--description D]',
    '       [--add-prerequisite P]… [--remove-prerequisite P]…',
    '       [--add-attachment T]… [--remove-attachment T]… [--force|--close-all]',
    '                                  edit an item\'s state, title, description, prerequisites, and/or attachments (idempotent);',
    '                                  --status S sets draft, pending, in-progress, or done',
    '                                  (--done = --status done, --open = --status pending, --draft = --status draft);',
    '                                  --pause/--resume set the item aside or bring it back, keeping its status;',
    '                                  --archive/--unarchive shelve or restore an item (--subtree applies to descendants too);',
    '                                  --title T renames the item; --description D sets or clears (with "") the Markdown description;',
    '                                  --add-prerequisite/--remove-prerequisite P (repeatable) change',
    '                                  which items must be done first;',
    '                                  --add-attachment/--remove-attachment T (repeatable) attach or',
    '                                  remove file paths or URLs; pass at least one of these',
    '  show [<path>] [--no-children|--with-descendants] [--with-siblings] [--with-all] [--with-descriptions] [--with-notes|--with-history]',
    '       [--state S]… [--hide-state S]…',
    '                                  no path: the whole tree; with a path: that item in context',
    '                                  (its ancestors, their children, and its own children);',
    '                                  --state/--hide-state S filter by projected state (draft, ready, waiting, in-progress, paused, done, archived);',
    '                                  --with-descriptions adds item descriptions (also shown with --with-notes/--with-history);',
    '                                  --with-notes adds prose note bodies;',
    '                                  --with-history adds full structured history (audit events + notes);',
    '                                  --with-siblings includes all sibling rows along the spine;',
    '                                  --with-descendants expands the target subtree recursively;',
    '                                  --with-all = --with-siblings --with-descendants',
    '  note <path> <text…>             append a timestamped note',
    '  delete <path> [--recursive]     remove an item; --recursive also removes its subtree;',
    '                                  on a link, removes only the link',
    '  link <path> [--before|--after|--into <path>]',
    '                                  show an existing item in a second place (same item, not a copy);',
    '                                  end of the top level by default; remove it with `delete <link path>`',
    '  title [<text>|--clear]          show, set, or clear this noggin\'s display title',
    '  instructions [--replace <text>|--append <text>]',
    '                                  this noggin\'s instructions for agents (markdown);',
    '                                  no flag prints them; --replace replaces them (--replace "" clears);',
    '                                  --append adds a paragraph',
    '  skill [<name>]                  list skills or print one skill\'s full instructions',
    '  skill set <name> [--description D] [--scope noggin|item|both] [--applies-to C] (--body B|--from-file F) [--rename-from R]',
    '                                  create, update, or rename a custom skill in this noggin;',
    '                                  --applies-to limits which items offer it, e.g. pending,in_progress,not-waiting',
    '                                  (statuses, plus [not-]waiting, [not-]paused, [not-]archived)',
    '  skill delete <name>             delete a custom skill from this noggin',
    '  where                           print which noggin would be used and why',
    '  copy <from> <to>                append every item from <from> into <to> (whole-noggin, append-only, fresh keys; notes and timestamps preserved)',
    '  providers                       list registered providers (file://, etc.)',
    '  help',
    '',
    'Item creation flags (add):',
    '  --title T                       title (alternative to positional)',
    '',
    'Common:',
    '  --noggin <location>             override the noggin location (highest priority)',
    '  --by <who>                      who is making the change, recorded on the items it changes;',
    '                                  default: $NOGGIN_BY, then the ID you use in noggin\'s apps',
    '                                  (your git email, unless you picked another);',
    '                                  agents pass --by agent:<host>',
    '  --json                          structured output',
    '  --with-json                     human output followed by structured output',
    '',
    'Noggin location (highest first):',
    '  1. --noggin <location>',
    '  2. $NOGGIN env var',
    `  3. ${ctx.defaultLocationLabel}`,
    '',
    'Locations may be a bare filesystem path (handled by the file',
    'provider directly) or a URI like `file:///abs/path.yaml` or',
    '`memory://demo`. Run `noggin providers` to see all registered',
    'providers. A URI without a scheme (e.g. just `myfile`) is treated',
    'as a filesystem path.',
    '',
  ].join('\n'));
}

// ── Embedding entry point ───────────────────────────────────────────────────
//
// `runCommand(argv, opts)` is the engine of the CLI. It accepts an array
// of argv tokens (no program name; just what would come after `noggin`)
// and a bundle of injected dependencies, and returns the exit code.
//
//   opts.io.stdout(str)        — write a chunk of stdout text
//   opts.io.stderr(str)        — write a chunk of stderr text
//   opts.io.exit(code)         — optional; called with the final exit code
//   opts.openNoggin(flags)     — async (flags) => Noggin; resolves the provider
//   opts.openNogginAt(location)— optional; async (location) => Noggin; opens an arbitrary
//                                location (used by `copy` which needs two noggins at once)
//   opts.getPerson(location)   — optional; async (location) => { id, name? }; who
//                                makes changes there when argv doesn't say
//   opts.defaultLocationLabel  — optional; string shown in help text as
//                                the default noggin location
//
// When `openNoggin`/`openNogginAt`/`defaultLocationLabel` are omitted
// the node file provider is loaded lazily (so a browser bundle that
// supplies its own openNoggin never pulls in `node:fs` et al.). With its
// own openNoggin and no getPerson, changes need --by.

export async function runCommand(argv, opts = {}) {
  const io = opts.io || defaultNodeIo();
  const openNogginFn = opts.openNoggin || await defaultNodeOpenNoggin();
  const openNogginAtFn = opts.openNogginAt || await defaultNodeOpenNogginAt();
  const defaultLocationLabel = opts.defaultLocationLabel
    || (opts.openNoggin ? '(injected)' : await defaultNodeLocationLabel());
  const ctx = {
    verb: null,
    json: false,
    io,
    openNoggin: openNogginFn,
    openNogginAt: openNogginAtFn,
    getPerson: opts.getPerson || (opts.openNoggin ? undefined : defaultNodeGetPerson),
    defaultLocationLabel,
  };

  let exitCode = 0;
  try {
    if (!argv || argv.length === 0) { await cmdHelp(ctx); return finish(io, 0); }
    const { verb, args } = splitCommand(ctx, argv);
    const parsed = parseArgs(ctx, args);
    ctx.verb = verb || null;
    ctx.json = Boolean(parsed.flags.json);
    if (parsed.flags.help) { await cmdHelp(ctx); return finish(io, 0); }
    try {
      await dispatch(ctx, verb, parsed);
    } catch (e) {
      if (e instanceof NogginError) {
        failWithNogginError(ctx, e);
      }
      throw e;
    }
  } catch (e) {
    if (e instanceof ExitSignal) {
      exitCode = e.code;
    } else {
      io.stderr(`noggin: ${e && e.message ? e.message : e}\n`);
      exitCode = 1;
    }
  }
  return finish(io, exitCode);
}

function finish(io, code) {
  if (typeof io.exit === 'function') io.exit(code);
  return code;
}

async function dispatch(ctx, verb, parsed) {
  switch (verb) {
    case 'add':       return await cmdAdd(ctx, parsed);
    case 'move':      return await cmdMove(ctx, parsed);
    case 'done':      return await cmdDone(ctx, parsed);
    case 'edit':      return await cmdEdit(ctx, parsed);
    case 'show':      return await cmdShow(ctx, parsed);
    case 'note':      return await cmdNote(ctx, parsed);
    case 'delete':    return await cmdDelete(ctx, parsed);
    case 'link':      return await cmdLink(ctx, parsed);
    case 'title':        return await cmdTitle(ctx, parsed);
    case 'instructions': return await cmdInstructions(ctx, parsed);
    case 'skill':        return await cmdSkill(ctx, parsed);
    case 'where':     return await cmdWhere(ctx, parsed);
    case 'copy':      return await cmdCopy(ctx, parsed);
    case 'providers': return await cmdProviders(ctx, parsed);
    case 'help':
    case '--help':
    case '-h':        await cmdHelp(ctx); return;
    default:          fail(ctx, `unknown command: ${verb} (try 'help')`);
  }
}

// ── Lazy node defaults ──────────────────────────────────────────────────────
//
// These helpers are only invoked when the caller leaves the matching
// opt unset. The dynamic import of `@noggin/engine/providers/file` means a
// browser bundle that always passes its own io/openNoggin never pulls in
// `node:fs`/`node:os`/`node:path`.

function defaultNodeIo() {
  return {
    stdout: (s) => process.stdout.write(s),
    stderr: (s) => process.stderr.write(s),
    exit: (code) => process.exit(code),
  };
}

/**
 * Default openNoggin(flags): resolves the location by the standard
 * priority and opens it. URI locations route through the registry;
 * bare paths go straight to {@link openFileNoggin}. Imports the file
 * provider for side-effect (registers the file:// provider).
 */
async function defaultNodeOpenNoggin() {
  const { openFileNoggin } = await import('@noggin/engine/providers/file');
  const { openNoggin } = await import('@noggin/engine');
  const defaultLoc = await defaultNodeLocationLabel();
  return (flags) => openByLocation(openNoggin, openFileNoggin, resolveLocation(flags, defaultLoc));
}

/**
 * Default openNogginAt(location): opens an explicit location string.
 * Used by `copy` and any other verb that takes a noggin location as
 * a positional. Same routing as defaultNodeOpenNoggin.
 */
async function defaultNodeOpenNogginAt() {
  const { openFileNoggin } = await import('@noggin/engine/providers/file');
  const { openNoggin } = await import('@noggin/engine');
  return (location) => openByLocation(openNoggin, openFileNoggin, location);
}

/**
 * Default getPerson(location): the ID the person picked for this noggin in
 * any of noggin's apps, or the one those apps would start with.
 */
async function defaultNodeGetPerson(location) {
  const { openFileSettingsStore } = await import('@noggin/settings/file');
  const { createIdentity } = await import('@noggin/identity');
  const onError = (error) => process.stderr.write(`noggin: settings: ${error?.message ?? error}\n`);
  const settings = openFileSettingsStore({ watch: false, onError });
  try {
    return await createIdentity({ choices: settings, onError }).current(location);
  } finally {
    settings.dispose();
  }
}

/**
 * Dispatch a location string to the right opener. URIs (anything with
 * `<scheme>://`) go through the engine registry; bare paths are
 * delegated to the file provider's direct factory — the CLI doesn't
 * try to URI-encode user-typed paths.
 */
function openByLocation(openNoggin, openFileNoggin, location) {
  if (typeof location === 'string' && /^[a-z][a-z0-9+.-]*:\/\//i.test(location)) {
    return openNoggin(location);
  }
  return openFileNoggin(location, { location });
}

async function defaultNodeLocationLabel() {
  // The default noggin location is `~/.noggin.yaml` in canonical form.
  // The file provider's expandHome() turns this into the actual home dir
  // at open time, but the *location string* stays symbolic so `where`
  // shows the human-readable form.
  return '~/.noggin.yaml';
}

function resolveLocation(flags, defaultLocation) {
  if (flags && flags.noggin) return flags.noggin;
  if (typeof process !== 'undefined' && process.env && process.env.NOGGIN) return process.env.NOGGIN;
  return defaultLocation;
}

// ── Shebang main ────────────────────────────────────────────────────────────

if (typeof process !== 'undefined' && Array.isArray(process.argv)) {
  runCommand(process.argv.slice(2)).catch((e) => {
    process.stderr.write(`noggin: ${e && e.message ? e.message : e}\n`);
    process.exit(1);
  });
}
