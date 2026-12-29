// AUTO-SYNCED FROM mcp/tools.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// noggin MCP tool table — the tool names, JSON-Schema inputs, and handlers
// the MCP server exposes. Kept free of side effects (no transport, no
// server) so other hosts can reuse the same tool surface: the stdio server
// in noggin-mcp.mjs, the docs generator, and the Copilot SDK extension in
// ../copilot/.

import {
  providers, openNoggin as engineOpenNoggin, verbs,
  formatError, formatErrorText, formatTree, formatTarget, formatAddResult, formatDeleteResult,
} from '@noggin/engine';
import {
  resolveSkills, findSkill, formatSkillReach, formatSkillMarkdown,
  isBuiltinSkillName, normalizeSkill, cloneSkills,
} from '@noggin/engine/skills';
import '@noggin/engine/providers/file'; // side-effect: registers the file:// provider
import { openFileNoggin } from '@noggin/engine/providers/file';
import { mcpErrorMessage } from './error-messages.mjs';

// Per-process cache of opened noggins by canonical location string. Each
// noggin's mutator queue serializes its own writes, so the only sharing
// hazard is multiple cache entries for the same physical file under
// different location strings — that's fine because each FileNoggin holds
// its own cross-process lock at write time.
//
// `opts` is forwarded to the provider on first open only (e.g. the Copilot
// extension passes `{ watch: true }` so its canvas sees external edits);
// later calls for the same location share whatever was opened first.
const _noggins = new Map();
export async function openNogginByLocation(location, opts = {}) {
  let p = _noggins.get(location);
  if (!p) {
    // The engine's openNoggin requires a URI with a scheme; the MCP
    // tool's `noggin` parameter is documented as accepting a bare
    // path too (close-to-the-user UX). Route bare paths straight to
    // the file provider's direct factory so users can keep passing
    // `~/.noggin.yaml` or `./work.yaml` without learning URI syntax.
    p = /^[a-z][a-z0-9+.-]*:\/\//i.test(location)
      ? engineOpenNoggin(location, opts)
      : openFileNoggin(location, { ...opts, location });
    _noggins.set(location, p);
    // If open fails, drop the rejected promise so a retry can try again
    // (e.g. user fixes the path).
    p.catch(() => _noggins.delete(location));
  }
  return p;
}

export async function disposeCachedNoggins() {
  const pending = [..._noggins.values()];
  _noggins.clear();
  await Promise.all(pending.map(async (p) => {
    try {
      const noggin = await p;
      await noggin.dispose();
    } catch { /* ignore */ }
  }));
}

function placementFrom(input, { required }) {
  const kinds = ['before', 'after', 'into'];
  const present = kinds.filter((k) => input?.[k]);
  if (present.length === 0) {
    if (required) throw new Error('exactly one of before/after/into is required');
    return undefined;
  }
  if (present.length > 1) throw new Error('choose at most one of before/after/into');
  const kind = present[0];
  return { kind, anchor: String(input[kind]) };
}

const NOGGIN_PROP = {
  type: 'string',
  description: 'canonical location of the noggin to operate on — e.g. `~/.noggin.yaml`, `./.noggin.yaml`, `/abs/path.yaml`, or `file:///abs/path.yaml`. Required on every tool call.',
};
const KEY_PROP = { type: 'string', description: 'the item key (the stable identifier in brackets at the end of a row in noggin_show; keys never shift, outline paths like 1.2 are rejected)' };
const TITLE_PROP = { type: 'string', description: 'item title (one line)' };
const PLACEMENT_PROPS = {
  before: { type: 'string', description: 'place as sibling before this anchor key' },
  after: { type: 'string', description: 'place as sibling after this anchor key' },
  into: { type: 'string', description: 'place as last child of this anchor key' },
};
const CLOSE_FLAGS = {
  force: { type: 'boolean', description: 'close even if open descendants or open prerequisites exist (leaves them open)' },
  closeAll: { type: 'boolean', description: 'cascade-close all open descendants first (never closes prerequisites)' },
};

// Helper: build an inputSchema with `noggin` required first, plus any
// extra required keys. Avoids repeating the required/properties wiring
// in every tool definition.
function schemaWithNoggin({ properties = {}, required = [] } = {}) {
  return {
    type: 'object',
    required: ['noggin', ...required],
    properties: { noggin: NOGGIN_PROP, ...properties },
    additionalProperties: false,
  };
}

// Handlers read only the arguments they know, so a misnamed one (`at` for
// `path`) would otherwise be dropped silently and the verb would run on its
// default target. Nothing guarantees a host enforces the schemas'
// `additionalProperties: false`, so check here too.
function attributionOf(by, byName) {
  return { by, ...(byName ? { byName } : {}) };
}

function rejectUnknownArguments(tool) {
  const known = Object.keys(tool.inputSchema.properties ?? {});
  const { handler } = tool;
  return {
    ...tool,
    handler: (input, noggin, by, settings, byName, ctx, byMeta) => {
      const unknown = Object.keys(input ?? {}).filter((k) => !known.includes(k));
      if (unknown.length > 0) {
        const names = unknown.map((k) => `\`${k}\``).join(', ');
        throw new Error(`unknown argument${unknown.length > 1 ? 's' : ''} ${names} for ${tool.name}; valid arguments: ${known.join(', ') || '(none)'}`);
      }
      return handler(input, noggin, by, settings, byName, ctx, byMeta);
    },
  };
}

const USER_INSTRUCTIONS_SETTING = 'agent.instructions';
const USER_SKILLS_SETTING = 'agent.skills';

// The `noggin_skill` tool: list/load across all 3 layers (noggin > user > builtin),
// or save/delete custom skills in the `noggin` or `user` layers (built-ins are read-only).
async function skillHandler(input, noggin, _by, settings, _byName, ctx) {
  if (input.delete !== undefined && typeof input.delete !== 'boolean') {
    throw new Error('delete must be a boolean');
  }
  const isDelete = input.delete === true;
  const isSave = input.body !== undefined
    || input.description !== undefined
    || input.scope !== undefined
    || input.appliesTo !== undefined
    || input.renameFrom !== undefined;

  if (isDelete && isSave) {
    throw new Error('delete cannot be combined with body, description, scope, appliesTo, or renameFrom');
  }
  if (!isDelete && !isSave && input.layer !== undefined) {
    throw new Error('layer is only used when saving or deleting a skill');
  }

  if (isSave || isDelete) {
    if (input.layer === 'builtin') {
      throw new Error('built-in skills are read-only');
    }
    if (input.layer !== 'noggin' && input.layer !== 'user') {
      throw new Error(`layer is required when ${isDelete ? 'deleting' : 'saving'} a skill: "noggin" or "user"`);
    }
    const rawName = typeof input.name === 'string' ? input.name.trim() : '';
    if (!rawName) {
      throw new Error(`name is required when ${isDelete ? 'deleting' : 'saving'} a skill`);
    }

    if (isDelete) {
      if (input.layer === 'noggin') {
        const res = await verbs.deleteSkill(noggin, { name: rawName }, ctx);
        return { deleted: res.deleted, layer: 'noggin' };
      }
      if (!settings) throw new Error('user skills aren\'t available in this host');
      const current = cloneSkills(settings.get(USER_SKILLS_SETTING));
      const idx = current.findIndex((s) => s.name.toLowerCase() === rawName.toLowerCase());
      if (idx === -1) throw new Error(`no user skill named '${rawName}'`);
      const [removed] = current.splice(idx, 1);
      await settings.set(USER_SKILLS_SETTING, current);
      return { deleted: removed.name, layer: 'user' };
    }

    const normalized = normalizeSkill(
      { name: rawName, description: input.description, scope: input.scope, appliesTo: input.appliesTo, body: input.body },
      { defaultScope: 'noggin' },
    );
    let renameFrom;
    if (input.renameFrom !== undefined) {
      if (typeof input.renameFrom !== 'string' || !input.renameFrom.trim()) {
        throw new Error('renameFrom must be a non-empty string when provided');
      }
      renameFrom = input.renameFrom.trim();
    }
    const hidesBuiltin = isBuiltinSkillName(normalized.name);

    if (input.layer === 'noggin') {
      await verbs.setSkill(noggin, { ...normalized, ...(renameFrom ? { renameFrom } : {}) }, ctx);
      return { saved: normalized, layer: 'noggin', hidesBuiltin };
    }
    if (!settings) throw new Error('user skills aren\'t available in this host');
    const current = cloneSkills(settings.get(USER_SKILLS_SETTING));
    const nextKey = normalized.name.toLowerCase();
    if (renameFrom) {
      const fromIdx = current.findIndex((s) => s.name.toLowerCase() === renameFrom.toLowerCase());
      if (fromIdx === -1) throw new Error(`no user skill named '${renameFrom}'`);
      const collisionIdx = current.findIndex((s, i) => i !== fromIdx && s.name.toLowerCase() === nextKey);
      if (collisionIdx !== -1) throw new Error(`user skill '${normalized.name}' already exists`);
      current[fromIdx] = normalized;
    } else {
      const existingIdx = current.findIndex((s) => s.name.toLowerCase() === nextKey);
      if (existingIdx !== -1) current[existingIdx] = normalized;
      else current.push(normalized);
    }
    await settings.set(USER_SKILLS_SETTING, current);
    return { saved: normalized, layer: 'user', hidesBuiltin };
  }

  const userSkills = settings ? settings.get(USER_SKILLS_SETTING) : [];
  const skills = resolveSkills({
    nogginSkills: Array.isArray(noggin?.skills) ? noggin.skills : [],
    userSkills: Array.isArray(userSkills) ? userSkills : [],
  });
  const rawName = input.name;
  if (rawName === undefined) return { skills };
  if (typeof rawName !== 'string') throw new Error('name must be a string');
  const name = rawName.trim();
  if (!name) return { skills };
  const skill = findSkill(name, skills);
  if (!skill) {
    const available = skills.map((s) => s.name).join(', ') || '(none)';
    throw new Error(`unknown skill '${name}'; available skills: ${available}`);
  }
  return { skill };
}

// The `noggin_instructions` tool: read both layers, or replace / append to
// one. The noggin layer goes through the engine verb; the user layer through
// the host's settings store (absent in hosts that have none).
async function instructionsHandler(input, noggin, _by, settings, _byName, ctx) {
  const hasReplace = input.replace !== undefined;
  const hasAppend = input.append !== undefined;
  if (hasReplace && hasAppend) throw new Error('pass at most one of replace or append');
  if (hasReplace || hasAppend) {
    const text = hasReplace ? input.replace : input.append;
    if (typeof text !== 'string') throw new Error(`${hasReplace ? 'replace' : 'append'} must be a string`);
    if (input.layer === 'noggin') {
      await verbs.setInstructions(noggin, { text, append: hasAppend }, ctx);
    } else if (input.layer === 'user') {
      if (!settings) throw new Error('user instructions aren\'t available in this host');
      if (hasAppend && !text.trim()) throw new Error('append text is required');
      const current = settings.get(USER_INSTRUCTIONS_SETTING).replace(/\s+$/, '');
      const next = hasAppend ? (current ? `${current}\n\n${text}` : text) : (text.trim() ? text : '');
      await settings.set(USER_INSTRUCTIONS_SETTING, next);
    } else {
      throw new Error('layer is required with replace or append: "noggin" or "user"');
    }
  }
  return {
    noggin: noggin.instructions,
    ...(settings ? { user: settings.get(USER_INSTRUCTIONS_SETTING) } : {}),
  };
}

// Each tool: name, JSON-Schema inputSchema, a handler that returns the
// verb's result, and `format(data, input)`, which renders that result as
// the text the agent reads (see toolResultText). Throwing surfaces an error.
// Handlers take `(input, noggin, by, settings)`: `by` names who is making the
// change (e.g. `agent:<client>`), and the host fills it in once for every
// call; `settings` is the host's `@noggin/settings` store, if it has one.
//
// Exported so the docs site can render a generated tool reference without
// spawning the server. Anything importing this module gets the metadata
// for free; the stdio transport is only attached when this file is the
// entry point (see the main-guard at the bottom).
const ATTACHMENT_ITEM_SCHEMA = {
  type: 'object',
  required: ['target'],
  properties: {
    target: { type: 'string', description: 'URL (https://..., file:///...), ~/..., or repo-relative POSIX file path' },
    label: { type: 'string', description: 'optional single-line display label' },
  },
  additionalProperties: false,
};

const ADD_NODE_PROPERTIES = {
  title: TITLE_PROP,
  description: { type: 'string', description: 'Markdown description: a few plain sentences on why the item exists, what it covers, and where it came from. Give one for every item you add, children included' },
  ref: { type: 'string', description: 'optional local handle starting with % (e.g. %design) so other items in this add call can list it in prerequisites; discarded after keys are generated' },
  status: { type: 'string', enum: ['draft', 'pending', 'in_progress', 'done'], description: 'initial status (defaults to pending)' },
  paused: { type: 'boolean', description: 'create the item paused (refused when status is done)' },
  notes: { type: 'array', items: { type: 'string' }, description: 'initial prose notes to record on the item' },
  attachments: { type: 'array', items: ATTACHMENT_ITEM_SCHEMA, description: 'files or URLs to attach (deduplicated by target)' },
  prerequisites: { type: 'array', items: { type: 'string' }, description: 'existing item keys or %refs from this add call that must be done first' },
};

const ADD_NODE_SCHEMA = {
  type: 'object',
  required: ['title'],
  properties: {
    ...ADD_NODE_PROPERTIES,
    children: {
      type: 'array',
      items: { type: 'object' },
      description: 'nested child items (same shape: title, description, optional ref, status, paused, notes, attachments, prerequisites, children)',
    },
  },
  additionalProperties: false,
};

const KNOWN_ADD_NODE_KEYS = new Set([...Object.keys(ADD_NODE_PROPERTIES), 'children']);

function normalizeMcpAddNode(raw, pathLabel = 'item') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`${pathLabel} must be an object`);
  }
  const unknown = Object.keys(raw).filter((k) => !KNOWN_ADD_NODE_KEYS.has(k));
  if (unknown.length > 0) {
    const names = unknown.map((k) => `\`${k}\``).join(', ');
    throw new Error(`unknown field${unknown.length > 1 ? 's' : ''} ${names} on ${pathLabel}; valid fields: ${[...KNOWN_ADD_NODE_KEYS].join(', ')}`);
  }
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title) throw new Error(`${pathLabel}: title is required`);
  const out = { title };
  if (raw.description !== undefined) out.description = raw.description;
  if (raw.ref !== undefined) out.ref = raw.ref;
  if (raw.status !== undefined) out.status = raw.status;
  if (raw.paused !== undefined) out.paused = raw.paused;
  if (raw.notes !== undefined) out.notes = raw.notes;
  if (raw.attachments !== undefined) out.attachments = raw.attachments;
  if (raw.prerequisites !== undefined) out.prerequisites = raw.prerequisites;
  if (raw.children !== undefined) {
    if (!Array.isArray(raw.children)) throw new Error(`${pathLabel}.children must be an array`);
    out.children = raw.children.map((c, i) => normalizeMcpAddNode(c, `${pathLabel}.children[${i}]`));
  }
  return out;
}

const CHANGED_ITEM = 'Returns the changed item as a one-entry text tree (see noggin_show).';
const changedItem = (data) => formatTarget(data);

export const TOOLS = [
  {
    name: 'noggin_show',
    description: 'Show the tree as text, one row per item: `- <path> <state> <title> [<key>]`, children indented two spaces under their parent. States: ◌ draft, ○ ready, ⊖ waiting on a prerequisite, ◑ in progress, ⦷ paused, ✓ done, ⌹ archived. A link row ends `[<link key> → <item key>]`. An item\'s prerequisites, attachments, prose notes (with withNotes), or full structured history (with withHistory) are listed under it. An empty result means the noggin has no items. Without a key: the whole tree, fully expanded. With a key: that item in context (spine + peers + first-level children). Use includeStates / excludeStates to filter by state. Look before your first change in a session (or when a user names an outline path like 1.2), so you have the stable item keys.',
    inputSchema: schemaWithNoggin({
      properties: {
        key: KEY_PROP,
        noChildren: { type: 'boolean', description: 'omit first-level children of the target' },
        withSiblings: { type: 'boolean', description: 'also include ancestor sibling rows at every depth' },
        withDescendants: { type: 'boolean', description: 'expand the target subtree recursively' },
        withAll: { type: 'boolean', description: 'shorthand for withSiblings + withDescendants' },
        withDescriptions: { type: 'boolean', description: 'include item descriptions: for the target and everything under it, or for every item without a key (also included with withNotes / withHistory)' },
        withNotes: { type: 'boolean', description: 'include prose notes (and descriptions): for the target and everything under it, or for every item without a key' },
        withHistory: { type: 'boolean', description: 'include full structured history (notes + audit events + descriptions): for the target and everything under it, or for every item without a key; supersedes withNotes' },
        includeStates: {
          type: 'array',
          items: { type: 'string', enum: ['draft', 'ready', 'waiting', 'in_progress', 'paused', 'done', 'archived'] },
          description: 'keep only items in these projected states (plus ancestors needed as path context)',
        },
        excludeStates: {
          type: 'array',
          items: { type: 'string', enum: ['draft', 'ready', 'waiting', 'in_progress', 'paused', 'done', 'archived'] },
          description: 'omit items in these projected states (unless needed as path context for a matching descendant)',
        },
      },
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => verbs.show(noggin, {
      key: input.key,
      includeChildren: input.noChildren === true ? false : undefined,
      withSiblings: input.withSiblings === true || input.withAll === true,
      withDescendants: input.withDescendants === true || input.withAll === true,
      withDescriptions: input.withDescriptions === true,
      withNotes: input.withNotes === true,
      withHistory: input.withHistory === true,
      ...(input.includeStates !== undefined ? { includeStates: input.includeStates } : {}),
      ...(input.excludeStates !== undefined ? { excludeStates: input.excludeStates } : {}),
      ...attributionOf(by, byName),
    }, ctx),
    format: (data, input) => formatTree(data, {
      descriptions: input.withDescriptions === true,
      notes: input.withNotes === true,
      history: input.withHistory === true,
    }),
  },
  {
    name: 'noggin_add',
    description: 'Add one or more items (optionally nested subtrees with rich initial fields) in a single atomic call. Give every item, children included, a `description` saying why it exists, what it covers, and where it came from; a title alone means little once this chat is gone. Pass top-level `title` and `description` (plus optional `children`, `status`, `paused`, `notes`, `attachments`, `prerequisites`, `ref`) for a single item or subtree, OR pass `items` (mutually exclusive with top-level item fields) to insert multiple sibling items/subtrees in order. Without before/after/into it goes at the end of the top level; pass into=<key> to add under an existing item. Use `%ref` handles (starting with `%`, e.g. `%step1`) to wire prerequisites between items created in the same call. Prefer one bulk call over repeated single adds when creating a subtree or multiple siblings. Use without being asked for work that outlives the session, needs a human (a decision, input, or review), changes the shape of the work, or blocks or is blocked by something; put it under the most closely related item. Execution steps stay in your own todo list; when unsure, add a note instead. Returns the added item(s) and their full added subtree(s) as a text tree (see noggin_show).',
    inputSchema: schemaWithNoggin({
      properties: {
        ...ADD_NODE_PROPERTIES,
        children: {
          type: 'array',
          items: ADD_NODE_SCHEMA,
          description: 'nested child items to create under this item in order',
        },
        items: {
          type: 'array',
          items: ADD_NODE_SCHEMA,
          description: 'sibling items (each optionally with nested children) to create in order at the placement; mutually exclusive with top-level item fields',
        },
        ...PLACEMENT_PROPS,
      },
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const placement = placementFrom(input, { required: false });
      const attr = attributionOf(by, byName);
      if (input.items !== undefined) {
        for (const k of KNOWN_ADD_NODE_KEYS) {
          if (input[k] !== undefined) {
            throw new Error('items cannot be combined with top-level item fields');
          }
        }
        if (!Array.isArray(input.items) || input.items.length === 0) {
          throw new Error('items must be a non-empty array');
        }
        const items = input.items.map((node, i) => normalizeMcpAddNode(node, `items[${i}]`));
        return verbs.add(noggin, { items, placement, ...attr }, ctx);
      }
      const title = typeof input.title === 'string' ? input.title.trim() : '';
      if (!title) throw new Error('title is required');
      const node = { title };
      if (input.description !== undefined) node.description = input.description;
      if (input.ref !== undefined) node.ref = input.ref;
      if (input.status !== undefined) node.status = input.status;
      if (input.paused !== undefined) node.paused = input.paused;
      if (input.notes !== undefined) node.notes = input.notes;
      if (input.attachments !== undefined) node.attachments = input.attachments;
      if (input.prerequisites !== undefined) node.prerequisites = input.prerequisites;
      if (input.children !== undefined) {
        if (!Array.isArray(input.children)) throw new Error('children must be an array');
        node.children = input.children.map((c, i) => normalizeMcpAddNode(c, `children[${i}]`));
      }
      return verbs.add(noggin, { ...node, placement, ...attr }, ctx);
    },
    format: (data) => formatAddResult(data),
  },
  {
    name: 'noggin_done',
    description: `Mark an item done (appends a "closed" note). Idempotent. Use when you finish the work an item tracks; add a closing note only if the outcome isn't obvious from the title. ${CHANGED_ITEM}`,
    inputSchema: schemaWithNoggin({
      required: ['key'],
      properties: { key: KEY_PROP, ...CLOSE_FLAGS },
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => verbs.done(noggin, {
      key: input.key,
      force: input.force === true,
      closeAll: input.closeAll === true,
      ...attributionOf(by, byName),
    }, ctx),
    format: changedItem,
  },
  {
    name: 'noggin_edit',
    description: `Idempotent mutation of an item's status, pause, archive, title, description, prerequisites (items that must be done before it), and/or attachments (files or URLs). status: draft, pending (not started), in_progress, or done (closes like noggin_done). paused: true sets the item aside until resumed (false), keeping its status. archived: true shelves the item in place until unarchived (false), keeping its status; pass subtree=true to apply to descendants too, or force=true to archive a parent alone despite unarchived descendants. Pass at least one of status, paused, archived, title, description, addPrerequisites, removePrerequisites, addAttachments, or removeAttachments. Set in_progress when you start work on an item. When you're stuck on the user or something external, add that as an item and make it a prerequisite here. ${CHANGED_ITEM}`,
    inputSchema: schemaWithNoggin({
      required: ['key'],
      properties: {
        key: KEY_PROP,
        status: { type: 'string', enum: ['draft', 'pending', 'in_progress', 'done'], description: 'new status' },
        paused: { type: 'boolean', description: 'true pauses the item, false resumes it; a done item can\'t be paused' },
        archived: { type: 'boolean', description: 'true archives the item, false unarchives it; leaves status and pause intact' },
        subtree: { type: 'boolean', description: 'apply archived to descendants too (only valid with archived)' },
        title: { type: 'string', description: 'new title (rename)' },
        description: { type: 'string', description: 'multi-line Markdown description for the item (pass empty string to clear)' },
        addPrerequisites: {
          type: 'array',
          items: { type: 'string' },
          description: 'keys of items that must be done before this one (a link key adds the linked item); loops are refused',
        },
        removePrerequisites: {
          type: 'array',
          items: { type: 'string' },
          description: 'keys of prerequisites to remove (applied before adds)',
        },
        addAttachments: {
          type: 'array',
          items: {
            type: 'object',
            required: ['target'],
            properties: {
              target: { type: 'string', description: 'URL (https://..., file:///...), ~/..., or repo-relative POSIX file path' },
              label: { type: 'string', description: 'optional single-line display label' },
            },
            additionalProperties: false,
          },
          description: 'files or URLs to attach (deduplicated by target; re-adding with a label updates it)',
        },
        removeAttachments: {
          type: 'array',
          items: { type: 'string' },
          description: 'attachment target strings to remove (applied before adds)',
        },
        ...CLOSE_FLAGS,
      },
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const hasStatus = input.status !== undefined;
      const hasPaused = typeof input.paused === 'boolean';
      const hasArchived = typeof input.archived === 'boolean';
      const rawTitle = typeof input.title === 'string' ? input.title : undefined;
      const hasTitle = typeof rawTitle === 'string' && rawTitle.trim() !== '';
      const hasDescription = typeof input.description === 'string';
      const hasPrerequisites = (input.addPrerequisites?.length ?? 0) > 0 || (input.removePrerequisites?.length ?? 0) > 0;
      const hasAttachments = (input.addAttachments?.length ?? 0) > 0 || (input.removeAttachments?.length ?? 0) > 0;
      if (!hasStatus && !hasPaused && !hasArchived && !hasTitle && !hasDescription && !hasPrerequisites && !hasAttachments) {
        throw new Error('pass at least one of status, paused, archived, title, description, addPrerequisites, removePrerequisites, addAttachments, or removeAttachments');
      }
      return verbs.edit(noggin, {
        key: input.key,
        status: input.status,
        paused: hasPaused ? input.paused : undefined,
        archived: hasArchived ? input.archived : undefined,
        subtree: input.subtree === true,
        title: hasTitle ? rawTitle : undefined,
        description: hasDescription ? input.description : undefined,
        addPrerequisites: input.addPrerequisites,
        removePrerequisites: input.removePrerequisites,
        addAttachments: input.addAttachments,
        removeAttachments: input.removeAttachments,
        force: input.force === true,
        closeAll: input.closeAll === true,
        ...attributionOf(by, byName),
      }, ctx);
    },
    format: changedItem,
  },
  {
    name: 'noggin_note',
    description: `Append a timestamped note to an item. Use when you learn something about it (a decision, a finding, an approach ruled out), and for a handoff note when you leave it partway through. ${CHANGED_ITEM}`,
    inputSchema: schemaWithNoggin({
      required: ['key', 'text'],
      properties: {
        key: KEY_PROP,
        text: { type: 'string', description: 'note body (free-form)' },
      },
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const text = String(input.text ?? '');
      if (!text.trim()) throw new Error('text is required');
      return verbs.note(noggin, { key: input.key, text, ...attributionOf(by, byName) }, ctx);
    },
    format: changedItem,
  },
  {
    name: 'noggin_move',
    description: `Relocate an item. Exactly one of before/after/into is required. ${CHANGED_ITEM}`,
    inputSchema: schemaWithNoggin({
      required: ['key'],
      properties: { key: KEY_PROP, ...PLACEMENT_PROPS },
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => verbs.move(noggin, {
      key: input.key,
      placement: placementFrom(input, { required: true }),
      ...attributionOf(by, byName),
    }, ctx),
    format: changedItem,
  },
  {
    name: 'noggin_delete',
    description: 'Remove an item, or remove a link (deleting a link removes only that placement). Pass recursive=true if the item has descendants. Deleting an item also removes every link to it or to anything under it. Ask the user first before deleting an item that has notes or children. Returns one sentence saying what was deleted.',
    inputSchema: schemaWithNoggin({
      required: ['key'],
      properties: {
        key: KEY_PROP,
        recursive: { type: 'boolean', description: 'also delete descendants' },
      },
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const k = String(input.key ?? '').trim();
      if (!k) throw new Error('key is required');
      return verbs.delete(noggin, { key: k, recursive: input.recursive === true, ...attributionOf(by, byName) }, ctx);
    },
    format: (data) => formatDeleteResult(data),
  },
  {
    name: 'noggin_link',
    description: `Show an existing item in a second place: a link is the same item, not a copy. Default placement is the end of the top level. Remove a link with noggin_delete on the link's key. Returns the new link as a one-entry text tree.`,
    inputSchema: schemaWithNoggin({
      required: ['key'],
      properties: {
        key: { type: 'string', description: 'key of the item to link to (a link key links to its target item)' },
        ...PLACEMENT_PROPS,
      },
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const k = String(input.key ?? '').trim();
      if (!k) throw new Error('key is required');
      return verbs.link(noggin, { key: k, placement: placementFrom(input, { required: false }), ...attributionOf(by, byName) }, ctx);
    },
    format: changedItem,
  },
  {
    name: 'noggin_title',
    description: 'Read, set, or clear this noggin\'s optional single-line display title. Omit `set` to read the current title; pass `set` to update it (an empty string clears it).',
    inputSchema: schemaWithNoggin({
      properties: {
        set: { type: 'string', description: 'new single-line title for the noggin; an empty string clears it' },
      },
    }),
    handler: async (input, noggin, _by, _settings, _byName, ctx) => {
      if (input.set !== undefined) {
        if (typeof input.set !== 'string') throw new Error('set must be a string');
        return verbs.setTitle(noggin, { title: input.set }, ctx);
      }
      return { title: noggin.title || '' };
    },
    format: (data) => data.title || '(no title)',
  },
  {
    name: 'noggin_instructions',
    description: 'Read or change the instructions (markdown) for how agents keep noggins up to date. Two layers: `noggin` (this noggin\'s own, stored in the noggin file) and `user` (the user\'s, for all their noggins). With neither replace nor append, returns both layers. With one of them, changes the named layer and returns both. When the user corrects how you keep the noggin, append the lesson to the `noggin` layer; use `user` only when they say it applies everywhere.',
    inputSchema: schemaWithNoggin({
      properties: {
        layer: { type: 'string', enum: ['noggin', 'user'], description: 'which layer to change; required with replace or append' },
        replace: { type: 'string', description: 'replace the layer\'s instructions with this markdown; an empty string clears them' },
        append: { type: 'string', description: 'add this markdown to the layer as a new paragraph' },
      },
    }),
    handler: instructionsHandler,
    format: (data) => JSON.stringify(data, null, 2),
  },
  {
    name: 'noggin_skill',
    description: 'List available noggin skills, load one skill\'s full instructions, or (only when the user explicitly asks) save or delete custom skills in the `noggin` or `user` layer. Omit `name` to list all skills resolved across This noggin > All my noggins > Built-in. Pass `name` alone to load a skill\'s recipe. Pass `layer`, `name`, and `body` (plus optional `description`, `scope`, `appliesTo`, `renameFrom`) to create/update a custom skill, or `layer`, `name`, and `delete: true` to remove one. Built-in skills are read-only.',
    inputSchema: schemaWithNoggin({
      properties: {
        name: { type: 'string', description: 'skill name (lowercase kebab-case, e.g. `status`, `plan`, `build`, `validate`, `close`, `explain`, or a custom name); omit to list available skills' },
        layer: { type: 'string', enum: ['noggin', 'user'], description: 'target layer when saving or deleting a custom skill (`noggin` for this noggin, `user` for all your noggins); omit when reading' },
        description: { type: 'string', description: 'single-line summary shown in menus and skill catalogs (when saving)' },
        scope: { type: 'string', enum: ['noggin', 'item', 'both'], description: 'where the skill can be invoked when saving (defaults to `noggin`)' },
        appliesTo: {
          type: 'object',
          additionalProperties: false,
          description: 'which items the skill is offered on (when saving; needs scope `item` or `both`). Leave out a condition that doesn\'t matter; every condition given must match. Saving replaces the whole skill, so pass this again to keep it',
          properties: {
            status: { type: 'array', items: { type: 'string', enum: ['draft', 'pending', 'in_progress', 'done'] }, description: 'the item has one of these statuses' },
            waiting: { type: 'boolean', description: 'whether the item has a prerequisite that isn\'t done, whatever its status' },
            paused: { type: 'boolean', description: 'whether the item is paused' },
            archived: { type: 'boolean', description: 'whether the item is archived' },
          },
        },
        body: { type: 'string', description: 'markdown instructions for the skill (required when saving)' },
        renameFrom: { type: 'string', description: 'existing skill name in `layer` to rename in place while preserving order (when saving)' },
        delete: { type: 'boolean', description: 'set true (with `layer` and `name`) to delete a custom skill' },
      },
    }),
    handler: skillHandler,
    format: (data) => {
      if (data.saved) {
        const where = data.layer === 'user' ? 'all my noggins' : 'this noggin';
        const base = `Saved skill \`${data.saved.name}\` (${where}, scope: ${formatSkillReach(data.saved)}).`;
        return data.hidesBuiltin
          ? `${base}\nWarning: \`${data.saved.name}\` has the same name as a built-in skill and hides it until deleted or renamed.`
          : base;
      }
      if (data.deleted) {
        const where = data.layer === 'user' ? 'all my noggins' : 'this noggin';
        return `Deleted skill \`${data.deleted}\` from ${where}.`;
      }
      if (data.skill) return formatSkillMarkdown(data.skill);
      if (!data.skills?.length) return '(no skills available)';
      return data.skills
        .map((s) => `- ${s.name} (${s.layer}, scope: ${formatSkillReach(s)}) — ${s.description}`)
        .join('\n');
    },
  },
  {
    name: 'noggin_where',
    description: 'Return the canonical location string of the given noggin (echoes back the `noggin` parameter, useful for confirming the value the server interpreted).',
    inputSchema: schemaWithNoggin(),
    handler: (_input, noggin) => noggin.describe(),
    format: (data) => String(data),
  },
  {
    name: 'noggin_copy',
    description: 'Append every item from `from` into `to` (whole-noggin, append-only). New keys are generated; notes, status, pause, and createdAt timestamps are preserved verbatim. Use to migrate a noggin between locations or duplicate a tree under one root.',
    inputSchema: {
      type: 'object',
      required: ['from', 'to'],
      properties: {
        from: { type: 'string', description: 'canonical location of the SOURCE noggin (read-only)' },
        to: { type: 'string', description: 'canonical location of the DESTINATION noggin (mutated)' },
      },
      additionalProperties: false,
    },
    // Two noggins, neither of them the standard `noggin` arg, so we
    // bypass the single-noggin dispatch path and open both ourselves.
    skipNoggin: true,
    handler: async (input, _noggin, by, _settings, byName) => {
      const fromLoc = typeof input.from === 'string' ? input.from.trim() : '';
      const toLoc = typeof input.to === 'string' ? input.to.trim() : '';
      if (!fromLoc) throw new Error('`from` is required: the source noggin location');
      if (!toLoc) throw new Error('`to` is required: the destination noggin location');
      const source = await openNogginByLocation(fromLoc);
      const dest = await openNogginByLocation(toLoc);
      return verbs.copy(source, dest, attributionOf(by, byName));
    },
    format: (data) => `Copied ${data.copied} item${data.copied === 1 ? '' : 's'}.`,
  },
  {
    name: 'noggin_notify',
    description: 'Post (or dismiss) an asynchronous collaborator-linked notification shown in the noggin canvas — attached directly under an item (when `itemKey` is given) or at the noggin level (when omitted). Use whenever a skill or task finishes for user review/wrap-up, surfaces an actionable result, or hits a decision fork — regardless of session type (current, nested, or top-level); post the notification and end your turn cleanly. Reserve it for real outcomes and checkpoints; progress goes on the running card instead. Pass `choices` for quick-reply buttons or direct wrap-up actions (`reply`, `close_item`, `archive_session`, `close_and_archive`), and `fields` to ask several questions, let the user pick several answers, or offer more than 6. The answer arrives as the user\'s next message, or pass `wait: true` to get it as this call\'s result. It stays up until the user answers or dismisses it, or you replace or clear it. Pass `dismiss: true` to clear prior pending notifications from this session. Pass `running: true` instead to show that you\'re working: it puts up or updates a quiet running card that clears by itself when your work ends. Use it when the user typed a request about an item and you start on it, and to post a one-line status (`summary`) with your first tool call and then about every two minutes during any work that has a running card, including skills and replies sent from the noggin.',
    inputSchema: schemaWithNoggin({
      properties: {
        itemKey: { type: 'string', description: 'optional item key to anchor this notification under; omit for a noggin-level notification' },
        summary: { type: 'string', description: 'single-line headline shown on the collapsed notification bar (required unless `dismiss` or `running`). With `running: true`, one line on what\'s done and what you\'re doing now; it replaces the last one. Always pass it, from the first call on: until you do, the card says only "Working". At the start, say what you\'re looking into or about to do, specific to the request' },
        body: { type: 'string', description: 'optional short Markdown detail shown when the user expands the notification card' },
        choices: {
          type: 'array',
          maxItems: 6,
          description: 'optional quick action/reply buttons (up to 6; with more, nothing is posted and you get an error)',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string', description: 'short button label. Required for `reply`. Leave it out for the other actions, whose labels are fixed: "Done" (`close_item`), "Archive" (`archive_session`), "Done & Archive" (`close_and_archive`)' },
              description: { type: 'string', description: 'what will happen if the user clicks this, shown as the button\'s tooltip. Give one for every `reply` whose label doesn\'t fully say what you\'ll do. The other actions have a default one' },
              action: {
                type: 'string',
                enum: ['reply', 'close_item', 'archive_session', 'close_and_archive'],
                description: 'what clicking this button does (defaults to `reply` — sends `reply ?? label` back to this session; `close_item` marks `itemKey` done; `archive_session` archives this chat, or the whole session with its nested chats when this is its main chat; `close_and_archive` does both)',
              },
              reply: { type: 'string', description: 'optional custom message sent back to this session when `action` is `reply` (defaults to `label`)' },
              primary: { type: 'boolean', description: 'mark the single recommended button to surface on the collapsed 1-row bar' },
            },
            additionalProperties: false,
          },
        },
        fields: {
          type: 'array',
          description: 'optional questions, in order, with no limit. The user can leave any unanswered, and answer all but `text` in their own words. One `select` with up to 6 options, or one `boolean`, shows as buttons; anything else shows as a form. Can be combined with `choices`',
          items: {
            type: 'object',
            required: ['name', 'type'],
            properties: {
              name: { type: 'string', description: 'names the answer; unique within `fields`' },
              type: { type: 'string', enum: ['select', 'multiselect', 'boolean', 'text', 'number'], description: '`select`: pick one of `options`. `multiselect`: pick any number of them. `boolean`: yes or no' },
              label: { type: 'string', description: 'the question, shown instead of `name`' },
              description: { type: 'string', description: 'help text shown with it' },
              options: {
                type: 'array',
                description: 'suggested answers. Required for `select` and `multiselect`',
                items: {
                  type: 'object',
                  required: ['value'],
                  properties: {
                    value: { type: 'string', description: 'the answer you get if the user picks this' },
                    label: { type: 'string', description: 'shown instead of `value`' },
                    description: { type: 'string', description: 'what picking it means, when the label doesn\'t fully say' },
                  },
                  additionalProperties: false,
                },
              },
              default: { description: 'answer filled in to begin with: an option\'s `value`, a list of them for `multiselect`, true or false, text, or a number. With buttons, it\'s the highlighted one' },
            },
            additionalProperties: false,
          },
        },
        wait: { type: 'boolean', description: 'set true to wait for the user, and get the answer as this call\'s result instead of as their next message. Only when you can\'t usefully end your turn. Never replaces another notification' },
        allowReply: { type: 'boolean', description: 'show a freeform "Reply to session…" input inside the expanded card (defaults to true; set false for pure FYI notifications)' },
        replace: { type: 'boolean', description: 'replace any earlier pending notification from this collaborator for the same `(noggin, itemKey)` (defaults to true)' },
        dismiss: { type: 'boolean', description: 'set true to dismiss this collaborator\'s pending notification(s) instead of posting' },
        id: { type: 'string', description: 'optional specific notification id to dismiss (only with `dismiss: true`)' },
        running: { type: 'boolean', description: 'set true to show that you\'re working on `itemKey` (or on the noggin as a whole, without one) instead of posting a notification, or to update the `summary` shown there. Skills and replies sent from the noggin show their card by themselves, but still need progress updates. Combine with `dismiss: true` when the user has just answered your notification there' },
        skill: { type: 'string', description: 'with `running: true`: the noggin skill you\'re running, if any; it names the card' },
      },
    }),
    handler: async (input, noggin, by, _settings, byName, ctx, byMeta) => {
      const store = ctx?.notifications;
      if (!store) throw new Error('notifications are not available in this host');
      const itemKey = typeof input.itemKey === 'string' && input.itemKey.trim()
        ? input.itemKey.trim()
        : undefined;
      if (input.dismiss === true) {
        const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : undefined;
        const result = await store.dismiss({
          ...(id ? { id } : {}),
          kind: 'notification',
          nogginUri: noggin.location,
          collaboratorId: by,
          ...('itemKey' in input ? { itemKey: itemKey ?? null } : {}),
          ...(id ? {} : { keepWaiting: true }),
        });
        if (input.running !== true) return { kind: 'dismissed', ...result };
      }
      const summary = typeof input.summary === 'string' ? input.summary.replace(/[\r\n]+/g, ' ').trim() : '';
      if (input.running === true) {
        if (itemKey && !noggin.findByKey(itemKey)) throw new Error(`item '${itemKey}' not found in ${noggin.location}`);
        // Without a way to tell when the work ends, the card would stay up forever.
        if (typeof ctx.declareRunning !== 'function') return { kind: 'running-unsupported' };
        await ctx.declareRunning({
          nogginUri: noggin.location,
          ...(itemKey ? { itemKey } : {}),
          chat: {
            collaboratorId: by,
            ...(byName ? { collaboratorName: byName } : {}),
            ...(byMeta?.sessionLink ? { sessionLink: byMeta.sessionLink } : {}),
            ...(typeof byMeta?.isNestedSession === 'boolean' ? { isNestedSession: byMeta.isNestedSession } : {}),
          },
          summary,
          skillName: typeof input.skill === 'string' ? input.skill : undefined,
        });
        return { kind: 'running', ...(itemKey ? { itemKey } : {}) };
      }
      if (!summary) throw new Error('`summary` is required when posting a notification (or pass `dismiss: true`)');
      if (itemKey && !noggin.findByKey(itemKey)) {
        throw new Error(`item '${itemKey}' not found in ${noggin.location}`);
      }
      if (input.wait === true && input.allowReply === false && !input.choices?.length && !input.fields?.length) {
        throw new Error('`wait` needs something the user can answer: `fields`, `choices`, or a reply');
      }
      // Set by hosts that can wait: the conversation this call belongs to.
      const wait = input.wait === true ? ctx.waitAs : undefined;
      const notification = await store.post({
        nogginUri: noggin.location,
        ...(itemKey ? { itemKey } : {}),
        collaboratorId: by,
        ...(byName ? { collaboratorName: byName } : {}),
        ...(byMeta?.sessionLink ? { sessionLink: byMeta.sessionLink } : {}),
        ...(typeof byMeta?.isNestedSession === 'boolean' ? { isNestedSession: byMeta.isNestedSession } : {}),
        summary,
        ...(typeof input.body === 'string' && input.body.trim() ? { body: input.body.trim() } : {}),
        ...(Array.isArray(input.choices) ? { choices: input.choices } : {}),
        ...(input.fields !== undefined ? { fields: input.fields } : {}),
        ...(wait ? { wait } : {}),
        ...(typeof input.allowReply === 'boolean' ? { allowReply: input.allowReply } : {}),
        ...(typeof input.replace === 'boolean' ? { replace: input.replace } : {}),
      });
      if (!wait) ctx.onPosted?.({ nogginUri: noggin.location, ...(itemKey ? { itemKey } : {}), within: ancestorKeys(noggin, itemKey) });
      return { kind: 'posted', notification, ...(input.wait === true ? { waiting: Boolean(wait) } : {}) };
    },
    format: (data) => {
      if (data.kind === 'dismissed') {
        const n = data.dismissedIds?.length ?? 0;
        return n === 0
          ? 'No matching pending notifications to dismiss.'
          : `Dismissed ${n} notification${n === 1 ? '' : 's'}.`;
      }
      if (data.kind === 'running') return `Showing ${data.itemKey ? `item ${data.itemKey}` : 'the noggin'} as running until your work ends.`;
      if (data.kind === 'running-unsupported') return 'This host can\'t show running cards. Carry on without one, and don\'t post progress.';
      const ntf = data.notification;
      const scope = ntf.itemKey ? `item ${ntf.itemKey}` : 'noggin';
      const posted = `Posted notification ${ntf.id} on ${scope}: "${ntf.summary}"`;
      return data.waiting === false ? `${posted}\n\nThis host can't wait for the answer, so don't expect one from this call.` : posted;
    },
  },
  {
    name: 'noggin_providers',
    description: 'List providers registered in this MCP server (e.g. file://). Useful for discovering what location forms the server accepts.',
    // No `noggin` param: this verb introspects the server itself, not a noggin.
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    handler: () => providers.list(),
    format: (data) => data.map((p) => `${p.scheme}://`).join('\n'),
    skipNoggin: true,
  },
].map(rejectUnknownArguments);

function ancestorKeys(noggin, key) {
  const keys = [];
  for (let at = key && noggin.findByKey(key)?.parentKey; at; at = noggin.findByKey(at)?.parentKey) keys.push(at);
  return keys;
}

const verbOf = (name) => name.replace(/^noggin_/, '').replace(/_/g, '-');

/**
 * What a successful tool call says its agent is doing, to save with
 * `StateDb.collaborators`. Showing the whole tree isn't reading an item.
 */
export function activityOf(tool, input, noggin) {
  const seenAt = new Date().toISOString();
  const entry = tool.name === 'noggin_show' && typeof input?.key === 'string' ? noggin?.findByKey(input.key.trim()) : null;
  return {
    seenAt,
    ...(entry ? { reading: { nogginUri: noggin.location, key: entry.linkTo ?? entry.key, at: seenAt } } : {}),
  };
}

/** The text an agent reads for a tool's successful result. */
export function toolResultText(tool, data, input = {}) {
  return tool.format ? tool.format(data, input) : JSON.stringify(data, null, 2);
}

/** The one-line text an agent reads when a tool call fails. */
export function toolErrorText(name, error) {
  const verb = verbOf(name);
  const { error: e } = formatError({ verb, error });
  return formatErrorText({ ...e, message: mcpErrorMessage({ verb, ...e }) });
}
