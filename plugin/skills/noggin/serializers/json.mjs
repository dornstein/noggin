// AUTO-SYNCED FROM engine/serializers/json.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// JSON serializer for a NogginDocument.
//
// Pure: strings in, NogginDocument out (and back). No I/O. Same shape
// of contract as the YAML serializer; the two are interchangeable
// encodings of the same data model.

import { NogginError, SCHEMA_VERSION, normalizeItemHistory } from '../noggin-api.mjs';

function invalid(message) {
  throw new NogginError(message, { code: 'invalid-document', exitCode: 2 });
}

function unsupported(message) {
  throw new NogginError(message, { code: 'unsupported-schema', exitCode: 2 });
}

/**
 * Parse a JSON noggin document. Throws `NogginError` with code
 * `'invalid-document'` for structural failures or `'unsupported-schema'`
 * when the document declares a schema version this build doesn't speak.
 *
 * Empty/whitespace input is treated as a fresh empty document.
 *
 * @param {string} text
 */
export function fromJson(text) {
  if (typeof text !== 'string') invalid('fromJson: expected a string');
  if (!text.trim()) {
    return { schemaVersion: SCHEMA_VERSION, items: [] };
  }
  let data;
  try { data = JSON.parse(text); }
  catch (e) { invalid(`failed to parse JSON: ${e.message}`); }
  return normalizeParsed(data);
}

/**
 * Serialize a NogginDocument to JSON. With `pretty: true` (the default)
 * the output is indented with two spaces and ends in a trailing newline
 * so diffs and content hashes are deterministic.
 *
 * @param {{schemaVersion: number, items: any[]}} doc
 * @param {{pretty?: boolean}} [opts]
 */
export function toJson(doc, opts = {}) {
  const pretty = opts.pretty !== false;
  const ordered = withInstructionsFirst(doc);
  const body = pretty ? JSON.stringify(ordered, null, 2) : JSON.stringify(ordered);
  return pretty ? body + '\n' : body;
}

/** Put `title`, `instructions`, `skills`, and `collaborators` ahead of `items` so metadata sits at the top of the file. */
function withInstructionsFirst(doc) {
  if (!doc || (doc.title === undefined && doc.instructions === undefined && doc.skills === undefined && doc.collaborators === undefined)) return doc;
  const { schemaVersion, title, instructions, skills, collaborators, ...rest } = doc;
  return {
    schemaVersion,
    ...(title !== undefined ? { title } : {}),
    ...(instructions !== undefined ? { instructions } : {}),
    ...(skills !== undefined && skills.length > 0 ? { skills } : {}),
    ...(collaborators !== undefined ? { collaborators } : {}),
    ...rest,
  };
}

function normalizeParsed(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    invalid('expected an object at the top level');
  }
  if (data.schemaVersion !== SCHEMA_VERSION) {
    unsupported(
      `schemaVersion ${data.schemaVersion} not supported by this build ` +
        `(expected ${SCHEMA_VERSION}).`,
    );
  }
  if (!Array.isArray(data.items)) invalid('expected items array');
  // `active` was removed before noggin shipped; drop it from older files.
  delete data.active;
  // Collaborator icons are derived from `id` at render time; strip legacy persisted `icon`.
  if (Array.isArray(data.collaborators)) {
    for (const c of data.collaborators) {
      if (c && typeof c === 'object' && 'icon' in c) delete c.icon;
    }
  }
  for (const f of data.items) {
    // Links carry no history; their shape is checked by normalizeDocument.
    if (f && typeof f.linkTo === 'string') continue;
    normalizeItemHistory(f, (msg) => invalid(msg));
    if ('closedAt' in f) delete f.closedAt;
    if ('pushedAt' in f) delete f.pushedAt;
  }
  if (data.deleted !== undefined) {
    if (!Array.isArray(data.deleted)) invalid('expected deleted array');
    for (const f of data.deleted) {
      if (!f || typeof f !== 'object') invalid('deleted entry must be an object');
      normalizeItemHistory(f, (msg) => invalid(msg));
    }
  }
  data.schemaVersion = SCHEMA_VERSION;
  return data;
}
