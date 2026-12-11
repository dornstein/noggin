// AUTO-SYNCED FROM engine/serializers/yaml.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// YAML serializer for a NogginDocument.
//
// Pure: strings in, NogginDocument out (and back). No I/O. The file
// backend (or any other byte-shoveling code) is responsible for
// actually touching disks or sockets.

import yaml from 'js-yaml';
import { NogginError, SCHEMA_VERSION, normalizeItemHistory } from '../noggin-api.mjs';

function invalid(message) {
  throw new NogginError(message, { code: 'invalid-document', exitCode: 2 });
}

function unsupported(message) {
  throw new NogginError(message, { code: 'unsupported-schema', exitCode: 2 });
}

/**
 * Parse a YAML noggin document. Throws `NogginError` with code
 * `'invalid-document'` for structural failures or `'unsupported-schema'`
 * when the document declares a schema version this build doesn't speak.
 *
 * Empty/whitespace input is treated as a fresh empty document.
 *
 * @param {string} text
 * @returns {{schemaVersion: number, items: any[]}}
 */
export function fromYaml(text) {
  if (typeof text !== 'string') invalid('fromYaml: expected a string');
  if (!text.trim()) {
    return { schemaVersion: SCHEMA_VERSION, items: [] };
  }
  let data;
  try { data = yaml.load(text); }
  catch (e) { invalid(`failed to parse YAML: ${e.message}`); }
  return normalizeParsed(data);
}

/**
 * Serialize a NogginDocument to YAML. The resulting bytes round-trip
 * cleanly back through `fromYaml`.
 *
 * @param {{schemaVersion: number, items: any[]}} doc
 * @returns {string}
 */
export function toYaml(doc) {
  return yaml.dump(withInstructionsFirst(doc), { noRefs: true, lineWidth: 100, sortKeys: false });
}

/** Put `title`, `instructions`, `skills`, and `collaborators` ahead of `items`, and `deleted` at the end. */
function withInstructionsFirst(doc) {
  if (!doc || (doc.title === undefined && doc.instructions === undefined && doc.skills === undefined && doc.collaborators === undefined && doc.deleted === undefined)) return doc;
  const { schemaVersion, title, instructions, skills, collaborators, items, deleted, ...rest } = doc;
  return {
    schemaVersion,
    ...(title !== undefined ? { title } : {}),
    ...(instructions !== undefined ? { instructions } : {}),
    ...(skills !== undefined && skills.length > 0 ? { skills } : {}),
    ...(collaborators !== undefined ? { collaborators } : {}),
    items,
    ...rest,
    ...(deleted !== undefined && deleted.length > 0 ? { deleted } : {}),
  };
}

// ── Internal validation ──────────────────────────────────────────────────────

/**
 * Validate the structural shape of a parsed document and return a
 * normalized copy. Does *not* check referential integrity (unique keys,
 * parentKey resolves) — that's the engine's job, done
 * after the serializer hands the doc off.
 */
function normalizeParsed(data) {
  if (!data || typeof data !== 'object') invalid('expected a mapping at the top level');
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
  // Normalize each item's history (lifting legacy `notes` on read); strip
  // legacy fields. Links carry no history; their shape is checked by
  // normalizeDocument.
  for (const f of data.items) {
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
