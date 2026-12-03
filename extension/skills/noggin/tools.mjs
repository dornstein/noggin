// AUTO-SYNCED FROM mcp/tools.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// noggin MCP tool table — the tool names, JSON-Schema inputs, and handlers
// the MCP server exposes. Kept free of side effects (no transport, no
// server) so other hosts can reuse the same tool surface: the stdio server
// in noggin-mcp.mjs, the docs generator, and the Copilot SDK extension in
// ../copilot/.

import {
  providers, openNoggin as engineOpenNoggin, verbs,
} from '@noggin/engine';
import '@noggin/engine/providers/file'; // side-effect: registers the file:// provider
import { openFileNoggin } from '@noggin/engine/providers/file';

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
const PATH_PROP = { type: 'string', description: 'noggin path (absolute /1/2 or relative — see SKILL.md)' };
const TITLE_PROP = { type: 'string', description: 'item title (one line)' };
const GOTO_PROP = { type: ['string', 'boolean'], description: 'true = goto the target; string = goto this path after the verb' };
const PLACEMENT_PROPS = {
  before: { type: 'string', description: 'place as sibling before this anchor path' },
  after: { type: 'string', description: 'place as sibling after this anchor path' },
  into: { type: 'string', description: 'place as last child of this anchor path' },
};
const CLOSE_FLAGS = {
  force: { type: 'boolean', description: 'close even if open descendants exist (leaves them open)' },
  closeAll: { type: 'boolean', description: 'cascade-close all open descendants first' },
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
function rejectUnknownArguments(tool) {
  const known = Object.keys(tool.inputSchema.properties ?? {});
  const { handler } = tool;
  return {
    ...tool,
    handler: (input, noggin) => {
      const unknown = Object.keys(input ?? {}).filter((k) => !known.includes(k));
      if (unknown.length > 0) {
        const names = unknown.map((k) => `\`${k}\``).join(', ');
        throw new Error(`unknown argument${unknown.length > 1 ? 's' : ''} ${names} for ${tool.name}; valid arguments: ${known.join(', ') || '(none)'}`);
      }
      return handler(input, noggin);
    },
  };
}

// Each tool: name, JSON-Schema inputSchema, and a handler that returns a
// value to embed in the envelope's `data` field. Throwing surfaces an error.
//
// Exported so the docs site can render a generated tool reference without
// spawning the server. Anything importing this module gets the metadata
// for free; the stdio transport is only attached when this file is the
// entry point (see the main-guard at the bottom).
export const TOOLS = [
  {
    name: 'noggin_show',
    description: 'Show the current-position view (spine + peers + first-level children). Default target is active.',
    inputSchema: schemaWithNoggin({
      properties: {
        path: PATH_PROP,
        noChildren: { type: 'boolean', description: 'omit first-level children of the target' },
        withSiblings: { type: 'boolean', description: 'also include ancestor sibling rows at every depth' },
        withDescendants: { type: 'boolean', description: 'expand the target subtree recursively' },
        withAll: { type: 'boolean', description: 'shorthand for withSiblings + withDescendants' },
        withNotes: { type: 'boolean', description: 'include note bodies after the tree (human-readable)' },
      },
    }),
    handler: (input, noggin) => verbs.show(noggin, {
      path: input.path,
      includeChildren: input.noChildren === true ? false : undefined,
      withSiblings: input.withSiblings === true || input.withAll === true,
      withDescendants: input.withDescendants === true || input.withAll === true,
      withNotes: input.withNotes === true,
    }),
  },
  {
    name: 'noggin_push',
    description: 'Create a child of active and immediately become it (going on a side-quest).',
    inputSchema: schemaWithNoggin({
      required: ['title'],
      properties: { title: TITLE_PROP },
    }),
    handler: (input, noggin) => {
      const title = String(input.title ?? '').trim();
      if (!title) throw new Error('title is required');
      return verbs.push(noggin, { title });
    },
  },
  {
    name: 'noggin_add',
    description: 'Add a child without making it active (capture a deferred todo).',
    inputSchema: schemaWithNoggin({
      required: ['title'],
      properties: {
        title: TITLE_PROP,
        ...PLACEMENT_PROPS,
        goto: GOTO_PROP,
      },
    }),
    handler: (input, noggin) => {
      const title = String(input.title ?? '').trim();
      if (!title) throw new Error('title is required');
      return verbs.add(noggin, {
        title,
        placement: placementFrom(input, { required: false }),
        goto: input.goto,
      });
    },
  },
  {
    name: 'noggin_goto',
    description: 'Make the item at the given path active.',
    inputSchema: schemaWithNoggin({
      required: ['path'],
      properties: { path: PATH_PROP },
    }),
    handler: (input, noggin) => {
      const p = String(input.path ?? '').trim();
      if (!p) throw new Error('path is required');
      return verbs.goto(noggin, { path: p });
    },
  },
  {
    name: 'noggin_done',
    description: 'Mark target done and surface to its parent. Idempotent.',
    inputSchema: schemaWithNoggin({
      properties: { path: PATH_PROP, ...CLOSE_FLAGS },
    }),
    handler: (input, noggin) => verbs.done(noggin, {
      path: input.path,
      force: input.force === true,
      closeAll: input.closeAll === true,
    }),
  },
  {
    name: 'noggin_pop',
    description: 'Shorthand for done on the active item.',
    inputSchema: schemaWithNoggin({
      properties: CLOSE_FLAGS,
    }),
    handler: (input, noggin) => verbs.pop(noggin, {
      force: input.force === true,
      closeAll: input.closeAll === true,
    }),
  },
  {
    name: 'noggin_edit',
    description: 'Idempotent mutation of an item\'s state and/or title. Pass at least one of state or title.',
    inputSchema: schemaWithNoggin({
      properties: {
        path: PATH_PROP,
        state: { type: 'string', enum: ['done', 'open'], description: 'set done/open state' },
        title: { type: 'string', description: 'new title (rename)' },
        ...CLOSE_FLAGS,
        goto: GOTO_PROP,
      },
    }),
    handler: (input, noggin) => {
      const state = input.state;
      const hasState = state === 'done' || state === 'open';
      const rawTitle = typeof input.title === 'string' ? input.title : undefined;
      const hasTitle = typeof rawTitle === 'string' && rawTitle.trim() !== '';
      if (!hasState && !hasTitle) throw new Error('pass at least one of state ("done"/"open") or title');
      if (state !== undefined && !hasState) throw new Error('state must be "done" or "open"');
      return verbs.edit(noggin, {
        path: input.path,
        done: hasState ? state === 'done' : undefined,
        title: hasTitle ? rawTitle : undefined,
        force: input.force === true,
        closeAll: input.closeAll === true,
        goto: input.goto,
      });
    },
  },
  {
    name: 'noggin_note',
    description: 'Append a timestamped note to an item (default: active).',
    inputSchema: schemaWithNoggin({
      required: ['text'],
      properties: {
        path: PATH_PROP,
        text: { type: 'string', description: 'note body (free-form)' },
      },
    }),
    handler: (input, noggin) => {
      const text = String(input.text ?? '');
      if (!text.trim()) throw new Error('text is required');
      return verbs.note(noggin, { path: input.path, text });
    },
  },
  {
    name: 'noggin_move',
    description: 'Relocate an item. Exactly one of before/after/into is required.',
    inputSchema: schemaWithNoggin({
      properties: { path: PATH_PROP, ...PLACEMENT_PROPS },
    }),
    handler: (input, noggin) => verbs.move(noggin, {
      path: input.path,
      placement: placementFrom(input, { required: true }),
    }),
  },
  {
    name: 'noggin_delete',
    description: 'Remove an item, or remove a link (deleting a link removes only that placement). Pass recursive=true if the item has descendants. Deleting an item also removes every link to it or to anything under it.',
    inputSchema: schemaWithNoggin({
      required: ['path'],
      properties: {
        path: PATH_PROP,
        recursive: { type: 'boolean', description: 'also delete descendants' },
      },
    }),
    handler: (input, noggin) => {
      const p = String(input.path ?? '').trim();
      if (!p) throw new Error('path is required');
      return verbs.delete(noggin, { path: p, recursive: input.recursive === true });
    },
  },
  {
    name: 'noggin_link',
    description: 'Show an existing item in a second place: a link is the same item, not a copy. Default placement is the end of active\'s children (top level when nothing is active). Remove a link with noggin_delete on the link\'s path.',
    inputSchema: schemaWithNoggin({
      required: ['path'],
      properties: {
        path: { type: 'string', description: 'path of the item to link to' },
        ...PLACEMENT_PROPS,
      },
    }),
    handler: (input, noggin) => {
      const p = String(input.path ?? '').trim();
      if (!p) throw new Error('path is required');
      return verbs.link(noggin, { path: p, placement: placementFrom(input, { required: false }) });
    },
  },
  {
    name: 'noggin_where',
    description: 'Return the canonical location string of the given noggin (echoes back the `noggin` parameter, useful for confirming the value the server interpreted).',
    inputSchema: schemaWithNoggin(),
    handler: (_input, noggin) => noggin.describe(),
  },
  {
    name: 'noggin_copy',
    description: 'Append every item from `from` into `to` (whole-noggin, append-only). New keys are generated; notes, done state, and createdAt timestamps are preserved verbatim. Use to migrate a noggin between locations or duplicate a tree under one root.',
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
    handler: async (input) => {
      const fromLoc = typeof input.from === 'string' ? input.from.trim() : '';
      const toLoc = typeof input.to === 'string' ? input.to.trim() : '';
      if (!fromLoc) throw new Error('`from` is required: the source noggin location');
      if (!toLoc) throw new Error('`to` is required: the destination noggin location');
      const source = await openNogginByLocation(fromLoc);
      const dest = await openNogginByLocation(toLoc);
      return verbs.copy(source, dest, {});
    },
  },
  {
    name: 'noggin_providers',
    description: 'List providers registered in this MCP server (e.g. file://). Useful for discovering what location forms the server accepts.',
    // No `noggin` param: this verb introspects the server itself, not a noggin.
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    handler: () => providers.list(),
    skipNoggin: true,
  },
].map(rejectUnknownArguments);
