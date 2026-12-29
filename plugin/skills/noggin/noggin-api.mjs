// AUTO-SYNCED FROM engine/noggin-api.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// noggin-api — typed, in-process engine for the noggin working-memory tree.
//
// Three pillars:
//   1. `NogginDocument` and atomic ops (`AtomicOp`, `applyOps`) — the data
//      model and the only way to mutate it.
//   2. `verbs.*` — the user-facing verb behaviors (add, done, edit, …)
//      implemented exactly once. Each verb runs inside `noggin.transact(plan)`
//      so reads, invariant checks, and `AtomicOp[]` compilation execute
//      atomically inside the provider's lock.
//   3. Providers + `openNoggin(location)` — providers register a scheme
//      prefix and an `open(location)` function. The engine never touches
//      a file or any other storage; providers do.
//
// Providers only implement the `Noggin` interface (a handful of read
// accessors + `apply(ops)` + lifecycle + events). Verb semantics are
// not per-provider; they live in `verbs.*` and call the provider through
// the small `apply` primitive.
//
// Every failure throws a `NogginError` with a stable `code` and a
// CLI-style `exitCode`. Nothing in here writes to process.stderr or
// calls process.exit.

/// <reference path="./noggin-api.d.mts" />

import { normalizeSkill, skillsEqual, cloneSkills } from './skills.mjs';

// Random-bytes helper that works in both Node 20+ and browsers. Both
// runtimes expose Web Crypto's `getRandomValues` on `globalThis.crypto`,
// so the engine module is platform-neutral with no node:* imports.
// (Earlier revisions kept a `node:crypto` fallback for pre-Node-20;
// removed when the engine started running in Electron renderers and
// other contexts where importing `node:crypto` at module load is
// either impossible or forbidden by sandbox / context-isolation.)
function randomBytesHex(n) {
  const gc = globalThis.crypto;
  if (gc && typeof gc.getRandomValues === 'function') {
    const buf = new Uint8Array(n);
    gc.getRandomValues(buf);
    let s = '';
    for (let i = 0; i < n; i++) s += buf[i].toString(16).padStart(2, '0');
    return s;
  }
  throw new Error('randomBytesHex: globalThis.crypto.getRandomValues is unavailable. Node 20+ or a modern browser is required.');
}

export const SCHEMA_VERSION = 1;

/**
 * Version stamped onto every response envelope this module produces
 * (via `formatSuccess` / `formatError`). Distinct from the on-disk
 * document `SCHEMA_VERSION`; bump when the envelope shape, the
 * `CurrentTreeView` shape, or any per-verb payload changes in a
 * breaking way.
 */
export const RESPONSE_ENVELOPE_VERSION = 3;

/** @deprecated Renamed to `RESPONSE_ENVELOPE_VERSION`. */
export const JSON_SCHEMA_VERSION = RESPONSE_ENVELOPE_VERSION;

const STATUSES = ['draft', 'pending', 'in_progress', 'done'];
const ITEM_STATES = ['draft', 'ready', 'waiting', 'in_progress', 'paused', 'done', 'archived'];
const HISTORY_KINDS = new Set([
  'created',
  'note',
  'description',
  'status',
  'paused',
  'archived',
  'renamed',
  'moved',
  'prerequisites',
  'attachments',
  'linked',
  'unlinked',
  'deleted',
  'restored',
]);

function isDone(item) {
  return !!item && item.status === 'done';
}

function isArchived(item) {
  return !!item && item.archived === true;
}

// ── Errors ───────────────────────────────────────────────────────────────────

/**
 * @public
 * Engine errors. Three contract guarantees:
 *
 *   - `code` is the stable identifier hosts key off of. New codes
 *     are non-breaking additions; existing codes never change shape.
 *   - `data` is a structured payload of the facts that triggered the
 *     error (e.g. `{ path, openCount, title }` for `open-descendants`).
 *     Frozen on construction so listeners can stash it without
 *     defensive cloning.
 *   - `message` is a short host-neutral fact, useful for logs and as
 *     a last-resort fallback when a host doesn't know how to render
 *     this `code`. Hosts SHOULD NOT show `message` to users — they
 *     should look up `code` in their own catalog (see
 *     `cli/error-messages.mjs`, `@noggin/ui/errors`) and use `data`
 *     to fill in the blanks. The engine deliberately avoids any
 *     wire-vocabulary in `message`: no `--flag`, no "pass X", no
 *     verb prefixes like "delete:".
 */
export class NogginError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, exitCode?: number, data?: Record<string, unknown> }} [opts]
   */
  constructor(message, opts = {}) {
    super(message);
    this.name = 'NogginError';
    this.code = opts.code || 'noggin-error';
    this.exitCode = typeof opts.exitCode === 'number' ? opts.exitCode : 2;
    this.data = Object.freeze(opts.data ? { ...opts.data } : {});
  }
}

/** Throw a usage-style error (exit code 2). */
function usage(code, message, data) {
  throw new NogginError(message, { code, exitCode: 2, data });
}

/** Throw a runtime/state-style error (exit code 1). */
function runtime(code, message, data) {
  throw new NogginError(message, { code, exitCode: 1, data });
}

// ── Low-level helpers ────────────────────────────────────────────────────────

function nowIso(ctx) {
  const n = ctx && ctx.now;
  const d = typeof n === 'function' ? n() : (n || new Date());
  return d.toISOString();
}

function newKey(ctx) {
  if (ctx && typeof ctx.newKey === 'function') return ctx.newKey();
  const d = new Date();
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const slug =
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
  const hex = randomBytesHex(3);
  return `i-${slug}-${hex}`;
}

function emptyDocument() {
  return { schemaVersion: SCHEMA_VERSION, items: [] };
}

/** Palette size for permanently assigned collaborator colors (matches UI tokens). */
const COLLABORATOR_COLOR_COUNT = 6;

/**
 * @public
 * Curated, UI-library-agnostic semantic icon identifiers allowed on
 * {@link Collaborator.icon}. Renderers map these 40 IDs to their own icon set
 * (Codicons, Lucide, Fluent, etc.); omitting `icon` uses the harness default.
 */
export const COLLABORATOR_ICONS = Object.freeze([
  // Identity & AI
  'bot', 'person', 'team', 'sparkle', 'wand', 'bolt', 'chip', 'bulb',
  // Code, Debug & Quality
  'code', 'terminal', 'bug', 'flask', 'tools', 'gear', 'layers', 'package',
  // Research, Planning & Docs
  'telescope', 'compass', 'map', 'target', 'book', 'notebook', 'chat', 'search',
  // Systems, Data & Security
  'database', 'server', 'cloud', 'globe', 'shield', 'key', 'pulse', 'graph',
  // Ship, Design & Extras
  'rocket', 'flame', 'palette', 'browser', 'megaphone', 'star', 'heart', 'coffee',
]);

const COLLABORATOR_ICON_SET = new Set(COLLABORATOR_ICONS);

const EMPTY_COLLABORATORS = Object.freeze([]);
const EMPTY_DELETED = Object.freeze([]);

function nextCollaboratorColor(collaborators) {
  const active = collaborators.filter((c) => !c.archived && c.color !== null);
  const used = new Set(active.map((c) => c.color));
  for (let i = 0; i < COLLABORATOR_COLOR_COUNT; i++) {
    if (!used.has(i)) return i;
  }
  return active.length % COLLABORATOR_COLOR_COUNT;
}

function cleanCollaboratorName(value) {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/[\r\n]+/g, ' ').trim();
  return cleaned || undefined;
}

const ATTENTION_KINDS = new Set(['read', 'write']);

function normalizeCollaboratorAttention(raw, collaboratorId) {
  if (!raw || typeof raw !== 'object') {
    usage('invalid-document', 'collaborator attention must be an object', { id: collaboratorId });
  }
  if (typeof raw.key !== 'string' || !raw.key.trim()) {
    usage('invalid-document', 'collaborator attention key must be a non-empty string', { id: collaboratorId });
  }
  if (typeof raw.kind !== 'string' || !ATTENTION_KINDS.has(raw.kind)) {
    usage('invalid-document', 'collaborator attention kind must be read or write', { id: collaboratorId, kind: raw.kind });
  }
  const at = raw.at instanceof Date ? raw.at.toISOString() : raw.at;
  if (typeof at !== 'string' || !at) {
    usage('invalid-document', 'collaborator attention at must be a non-empty string', { id: collaboratorId });
  }
  return { key: raw.key.trim(), kind: raw.kind, at };
}

function normalizeCollaborator(entry) {
  if (!entry || typeof entry !== 'object') usage('invalid-document', 'collaborator entry must be an object');
  if (typeof entry.id !== 'string' || !entry.id.trim()) usage('invalid-document', 'collaborator id must be a non-empty string');
  if (entry.color !== null && (!Number.isInteger(entry.color) || entry.color < 0)) {
    usage('invalid-document', 'collaborator color must be a non-negative integer or null', { id: entry.id });
  }
  if (entry.icon !== undefined && typeof entry.icon !== 'string') {
    usage('invalid-document', 'collaborator icon must be a string when present', { id: entry.id });
  }
  const firstSeenAt = entry.firstSeenAt instanceof Date ? entry.firstSeenAt.toISOString() : entry.firstSeenAt;
  const lastSeenAt = entry.lastSeenAt instanceof Date ? entry.lastSeenAt.toISOString() : entry.lastSeenAt;
  if (typeof firstSeenAt !== 'string' || !firstSeenAt) usage('invalid-document', 'collaborator firstSeenAt must be a non-empty string', { id: entry.id });
  if (typeof lastSeenAt !== 'string' || !lastSeenAt) usage('invalid-document', 'collaborator lastSeenAt must be a non-empty string', { id: entry.id });
  if (entry.name !== undefined && typeof entry.name !== 'string') {
    usage('invalid-document', 'collaborator name must be a string when present', { id: entry.id });
  }
  if (entry.workspace !== undefined && typeof entry.workspace !== 'string') {
    usage('invalid-document', 'collaborator workspace must be a string when present', { id: entry.id });
  }
  if (entry.worktree !== undefined && typeof entry.worktree !== 'boolean') {
    usage('invalid-document', 'collaborator worktree must be a boolean when present', { id: entry.id });
  }
  if (entry.branch !== undefined && typeof entry.branch !== 'string') {
    usage('invalid-document', 'collaborator branch must be a string when present', { id: entry.id });
  }
  if (entry.archived !== undefined && typeof entry.archived !== 'boolean') {
    usage('invalid-document', 'collaborator archived must be a boolean when present', { id: entry.id });
  }
  const name = cleanCollaboratorName(entry.name);
  const icon = typeof entry.icon === 'string' && COLLABORATOR_ICON_SET.has(entry.icon) ? entry.icon : undefined;
  const workspace = cleanCollaboratorName(entry.workspace);
  const branch = cleanCollaboratorName(entry.branch);
  const attention = entry.attention !== undefined
    ? normalizeCollaboratorAttention(entry.attention, entry.id)
    : undefined;
  return {
    id: entry.id,
    ...(name ? { name } : {}),
    color: entry.color,
    ...(icon ? { icon } : {}),
    firstSeenAt,
    lastSeenAt,
    ...(workspace ? { workspace } : {}),
    ...(entry.worktree === true ? { worktree: true } : {}),
    ...(branch ? { branch } : {}),
    ...(attention ? { attention } : {}),
    ...(entry.archived === true ? { archived: true } : {}),
  };
}

/** An RFC 3339 date-time, e.g. `2026-12-05T14:52:57.123Z`. */
const RFC3339_DATE_TIME = /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/;

function normalizeTimestamp(raw, code, label) {
  // A YAML loader may hand back an unquoted timestamp as a Date.
  const timestamp = raw instanceof Date ? raw.toISOString() : raw;
  if (typeof timestamp !== 'string' || !RFC3339_DATE_TIME.test(timestamp)) {
    usage(code, `${label} timestamp must be an RFC 3339 date-time`, { timestamp: timestamp == null ? null : String(timestamp) });
  }
  return timestamp;
}

function normalizeKeyList(raw, field) {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || !raw.every((k) => typeof k === 'string' && k)) {
    usage('invalid-history', `history ${field} must be a list of item keys`);
  }
  return raw.length > 0 ? [...raw] : undefined;
}

function normalizeParentKey(raw, field) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'string' || !raw) {
    usage('invalid-history', `history ${field} must be an item key or null`);
  }
  return raw;
}

function normalizePosition(raw, field) {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1) {
    usage('invalid-history', `history ${field} must be a positive integer`);
  }
  return raw;
}

/**
 * Normalize a single history entry object. Exported for the serializers,
 * which share this shape contract. Every entry has an RFC 3339 timestamp
 * and a known `kind`; malformed entries are refused (`invalid-history`).
 */
export function normalizeHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') usage('invalid-history', 'invalid history entry');
  const timestamp = normalizeTimestamp(entry.timestamp, 'invalid-history', 'history entry');
  const kind = entry.kind;
  if (typeof kind !== 'string' || !HISTORY_KINDS.has(kind)) {
    usage('invalid-history', `unknown history kind: ${String(kind)}`, { kind: kind == null ? null : String(kind) });
  }
  const by = typeof entry.by === 'string' && entry.by.trim() ? entry.by.trim() : undefined;
  const base = { timestamp, ...(by ? { by } : {}), kind };

  switch (kind) {
    case 'created':
    case 'description':
    case 'deleted':
    case 'restored':
      return base;
    case 'note':
      if (entry.text === undefined) usage('invalid-history', 'note history entry requires text');
      return { ...base, text: String(entry.text) };
    case 'status': {
      if (!STATUSES.includes(entry.to)) usage('invalid-history', 'status history entry requires valid `to` status');
      if (entry.from !== undefined && !STATUSES.includes(entry.from)) {
        usage('invalid-history', 'status history entry has invalid `from` status');
      }
      return { ...base, ...(entry.from !== undefined ? { from: entry.from } : {}), to: entry.to };
    }
    case 'paused':
      if (typeof entry.paused !== 'boolean') usage('invalid-history', 'paused history entry requires boolean `paused`');
      return { ...base, paused: entry.paused };
    case 'archived':
      if (typeof entry.archived !== 'boolean') usage('invalid-history', 'archived history entry requires boolean `archived`');
      return { ...base, archived: entry.archived };
    case 'renamed':
      if (typeof entry.from !== 'string' || typeof entry.to !== 'string') {
        usage('invalid-history', 'renamed history entry requires string `from` and `to`');
      }
      return { ...base, from: entry.from, to: entry.to };
    case 'moved': {
      const fromParentKey = normalizeParentKey(entry.fromParentKey, 'fromParentKey');
      const toParentKey = normalizeParentKey(entry.toParentKey, 'toParentKey');
      const fromPosition = normalizePosition(entry.fromPosition, 'fromPosition');
      const toPosition = normalizePosition(entry.toPosition, 'toPosition');
      return {
        ...base,
        fromParentKey,
        toParentKey,
        ...(fromPosition !== undefined ? { fromPosition } : {}),
        ...(toPosition !== undefined ? { toPosition } : {}),
      };
    }
    case 'prerequisites': {
      const added = normalizeKeyList(entry.added, 'added');
      const removed = normalizeKeyList(entry.removed, 'removed');
      return {
        ...base,
        ...(added ? { added } : {}),
        ...(removed ? { removed } : {}),
      };
    }
    case 'attachments': {
      const added = normalizeKeyList(entry.added, 'added');
      const removed = normalizeKeyList(entry.removed, 'removed');
      return {
        ...base,
        ...(added ? { added } : {}),
        ...(removed ? { removed } : {}),
      };
    }
    case 'linked':
    case 'unlinked':
      return { ...base, parentKey: normalizeParentKey(entry.parentKey, 'parentKey') };
    default:
      usage('invalid-history', `unknown history kind: ${String(kind)}`);
  }
}

/** Lift a legacy `{ timestamp, text }` note into a structured `HistoryEntry`. */
function liftLegacyNote(note) {
  if (!note || typeof note !== 'object' || note.text === undefined) {
    usage('invalid-history', 'invalid legacy note object');
  }
  const timestamp = normalizeTimestamp(note.timestamp, 'invalid-history', 'legacy note');
  const text = String(note.text);
  switch (text.trim().toLowerCase()) {
    case 'closed':      return { timestamp, kind: 'status', to: 'done' };
    case 'started':     return { timestamp, kind: 'status', to: 'in_progress' };
    case 'not started': return { timestamp, kind: 'status', to: 'pending' };
    case 'reopened':    return { timestamp, kind: 'status', from: 'done', to: 'pending' };
    case 'paused':      return { timestamp, kind: 'paused', paused: true };
    case 'resumed':     return { timestamp, kind: 'paused', paused: false };
    case 'restored':    return { timestamp, kind: 'restored' };
    default:            return { timestamp, kind: 'note', text };
  }
}

/**
 * Normalize an item's `history` array (or transparently lift legacy
 * `notes` into `history` on read). Mutates `item` in place.
 */
export function normalizeItemHistory(item, fail = (msg, data) => usage('invalid-document', msg, data)) {
  if (Array.isArray(item.history)) {
    item.history = item.history.map(normalizeHistoryEntry);
    if ('notes' in item) delete item.notes;
    return item.history;
  }
  if (Array.isArray(item.notes)) {
    item.history = item.notes.map(liftLegacyNote);
    delete item.notes;
    return item.history;
  }
  fail('item history must be an array', { key: item?.key });
}

function normalizeAttachment(raw, code, data) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    usage(code, 'attachment must be an object with a target', data);
  }
  if (typeof raw.target !== 'string') {
    usage(code, 'attachment target must be a non-empty string', data);
  }
  const target = raw.target.trim();
  if (!target || LINE_BREAK.test(target)) {
    usage(code, 'attachment target must be a non-empty single-line string', data);
  }
  let label;
  if (raw.label !== undefined) {
    if (typeof raw.label !== 'string') {
      usage(code, 'attachment label must be a string when present', data);
    }
    const trimmed = raw.label.trim();
    if (LINE_BREAK.test(trimmed)) {
      usage(code, 'attachment label must be one line', data);
    }
    if (trimmed) label = trimmed;
  }
  return label !== undefined ? { target, label } : { target };
}

function normalizeDescription(raw, code = 'invalid-document', data = {}) {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') usage(code, 'item description must be a string', data);
  const cleaned = raw.replace(/\r\n?/g, '\n').trim();
  return cleaned || undefined;
}

function normalizeAttachmentsList(raw, key) {
  if (!Array.isArray(raw)) {
    usage('invalid-document', 'item attachments must be an array', { key });
  }
  const out = [];
  const seen = new Set();
  for (const entry of raw) {
    const normalized = normalizeAttachment(entry, 'invalid-document', { key });
    if (seen.has(normalized.target)) {
      usage('invalid-document', 'duplicate attachment target', { key, target: normalized.target });
    }
    seen.add(normalized.target);
    out.push(normalized);
  }
  return out;
}

function attachmentsOf(item) {
  return item && !isLinkEntry(item) && Array.isArray(item.attachments) ? item.attachments : [];
}

function cloneAttachments(list) {
  return (list || []).map((a) => (a.label !== undefined ? { target: a.target, label: a.label } : { target: a.target }));
}

function attachmentsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (al[i].target !== bl[i].target) return false;
    if ((al[i].label ?? undefined) !== (bl[i].label ?? undefined)) return false;
  }
  return true;
}

const EMPTY_SKILLS = Object.freeze([]);

function normalizeSkillEntry(raw, code, data, opts) {
  try {
    return normalizeSkill(raw, opts);
  } catch (err) {
    usage(code, err instanceof Error ? err.message : String(err), data);
  }
}

function normalizeSkillsList(raw) {
  if (!Array.isArray(raw)) {
    usage('invalid-document', 'document skills must be an array');
  }
  const out = [];
  const seen = new Set();
  for (const entry of raw) {
    const normalized = normalizeSkillEntry(entry, 'invalid-document');
    const key = normalized.name.toLowerCase();
    if (seen.has(key)) {
      usage('invalid-document', 'duplicate skill name', { name: normalized.name });
    }
    seen.add(key);
    out.push(normalized);
  }
  return out;
}

/**
 * Normalize a parsed document in place: stamp schemaVersion, normalize
 * history (lifting legacy `notes` on read), strip legacy fields. Used
 * by serializers and by `applyOps`.
 */
export function normalizeDocument(doc) {
  doc.schemaVersion = SCHEMA_VERSION;
  // The `active` cursor was removed before noggin shipped. Strip it on
  // load so the next save drops it from older files.
  if ('active' in doc) delete doc.active;
  if (doc.title !== undefined) {
    if (typeof doc.title !== 'string') usage('invalid-document', 'document title must be a string');
    const trimmed = doc.title.trim();
    if (!trimmed) delete doc.title;
    else {
      if (LINE_BREAK.test(trimmed)) usage('invalid-document', 'document title must be one line');
      doc.title = trimmed;
    }
  }
  if (doc.instructions !== undefined) {
    if (typeof doc.instructions !== 'string') usage('invalid-document', 'document instructions must be a string');
    if (!doc.instructions) delete doc.instructions;
  }
  if (doc.skills !== undefined) {
    const normalized = normalizeSkillsList(doc.skills);
    if (normalized.length === 0) delete doc.skills;
    else doc.skills = normalized;
  }
  if (doc.collaborators !== undefined) {
    if (!Array.isArray(doc.collaborators)) usage('invalid-document', 'document collaborators must be an array');
    if (doc.collaborators.length === 0) delete doc.collaborators;
    else doc.collaborators = doc.collaborators.map(normalizeCollaborator);
  }
  if (doc.deleted !== undefined) {
    if (!Array.isArray(doc.deleted)) usage('invalid-document', 'document deleted must be an array');
    if (doc.deleted.length === 0) delete doc.deleted;
    else {
      for (const f of doc.deleted) {
        if (!f || typeof f !== 'object' || isLinkEntry(f)) {
          usage('invalid-document', 'deleted entries must be items', { key: f?.key });
        }
        normalizeItemHistory(f);
        if (f.paused === false) delete f.paused;
        if (f.archived === false) delete f.archived;
        if (f.after !== undefined) {
          if (!Array.isArray(f.after) || !f.after.every((k) => typeof k === 'string' && k)) {
            usage('invalid-document', 'item after must be a list of item keys', { key: f.key });
          }
          if (f.after.length === 0) delete f.after;
        }
        if (f.attachments !== undefined) {
          const normalized = normalizeAttachmentsList(f.attachments, f.key);
          if (normalized.length === 0) delete f.attachments;
          else f.attachments = normalized;
        }
        if (f.description !== undefined) {
          const normalized = normalizeDescription(f.description, 'invalid-document', { key: f.key });
          if (normalized === undefined) delete f.description;
          else f.description = normalized;
        }
      }
    }
  }
  for (const f of doc.items) {
    if (isLinkEntry(f)) {
      assertLinkShape(f, (message, data) => usage('invalid-document', message, data));
      continue;
    }
    normalizeItemHistory(f);
    // `done: boolean` became `status` before noggin shipped. Read it as
    // a status so older files keep their finished items.
    if ('done' in f) {
      if (f.status === undefined) f.status = f.done === true ? 'done' : 'pending';
      delete f.done;
    }
    if (f.paused === false) delete f.paused;
    if (f.archived === false) delete f.archived;
    if (f.after !== undefined) {
      if (!Array.isArray(f.after) || !f.after.every((k) => typeof k === 'string' && k)) {
        usage('invalid-document', 'item after must be a list of item keys', { key: f.key });
      }
      if (f.after.length === 0) delete f.after;
    }
    if (f.attachments !== undefined) {
      const normalized = normalizeAttachmentsList(f.attachments, f.key);
      if (normalized.length === 0) delete f.attachments;
      else f.attachments = normalized;
    }
    if (f.description !== undefined) {
      const normalized = normalizeDescription(f.description, 'invalid-document', { key: f.key });
      if (normalized === undefined) delete f.description;
      else f.description = normalized;
    }
    // closedAt and pushedAt were both dropped before noggin shipped.
    // Strip them on load so a dev's pre-rename test file doesn't carry
    // dead fields forward into the new on-disk shape.
    if ('closedAt' in f) delete f.closedAt;
    if ('pushedAt' in f) delete f.pushedAt;
  }
  return doc;
}

/**
 * Check that a link entry carries only link fields. A link has no
 * title, status, or history of its own — those belong to the item it
 * points at. `fail(message, data)` must throw.
 */
function assertLinkShape(entry, fail) {
  if (!entry.linkTo) fail('link entry missing linkTo', { key: entry.key });
  for (const field of ['title', 'description', 'status', 'paused', 'archived', 'history', 'notes', 'after', 'attachments', 'createdBy', 'lastChangedBy', 'lastChangedAt']) {
    if (field in entry) fail(`link entries carry no ${field}`, { key: entry.key });
  }
}

/**
 * Validate a document's structural invariants. Throws `NogginError`
 * with code `'invalid-document'` if anything's wrong:
 *   - unique keys, each lowercase kebab-case (letters and digits in
 *     hyphen-separated runs) and none made only of digits (that's a path)
 *   - every item's title is one line
 *   - every item's status is pending, in_progress, or done; paused is
 *     true when present
 *   - parentKey references resolve, and never to a link
 *   - no cycles in the parent chain
 *   - every link's `linkTo` resolves to an item (not another link)
 *   - no link puts an item inside itself (following parents and links)
 *   - every `after` key names another item (not a link), once
 *   - no item waits on itself through a chain of `after` keys
 */
export function validateDocument(doc) {
  if (!doc || !Array.isArray(doc.items)) {
    usage('invalid-document', 'document items must be an array');
  }
  if (doc.title !== undefined) {
    if (typeof doc.title !== 'string') usage('invalid-document', 'document title must be a string');
    if (LINE_BREAK.test(doc.title)) usage('invalid-document', 'document title must be one line');
  }
  if (doc.instructions !== undefined && typeof doc.instructions !== 'string') {
    usage('invalid-document', 'document instructions must be a string');
  }
  if (doc.skills !== undefined) {
    normalizeSkillsList(doc.skills);
  }
  if (doc.collaborators !== undefined) {
    if (!Array.isArray(doc.collaborators)) {
      usage('invalid-document', 'document collaborators must be an array');
    }
    const seenIds = new Set();
    for (const c of doc.collaborators) {
      const normalized = normalizeCollaborator(c);
      if (seenIds.has(normalized.id)) {
        usage('invalid-document', 'duplicate collaborator id', { id: normalized.id });
      }
      seenIds.add(normalized.id);
    }
  }
  const byKey = new Map();
  for (const f of doc.items) {
    if (!f.key) usage('invalid-document', 'item missing key');
    if (!KEY_PATTERN.test(f.key)) usage('invalid-document', 'item key must start with a lowercase letter and use lowercase kebab-case', { key: f.key });
    if (byKey.has(f.key)) usage('invalid-document', 'duplicate item key', { key: f.key });
    byKey.set(f.key, f);
  }
  const keys = byKey;
  if (doc.deleted !== undefined) {
    if (!Array.isArray(doc.deleted)) {
      usage('invalid-document', 'document deleted must be an array');
    }
    const deletedKeys = new Set();
    for (const f of doc.deleted) {
      if (!f || typeof f !== 'object' || isLinkEntry(f)) {
        usage('invalid-document', 'deleted entries must be items', { key: f?.key });
      }
      if (!f.key) usage('invalid-document', 'deleted item missing key');
      if (!KEY_PATTERN.test(f.key)) usage('invalid-document', 'item key must start with a lowercase letter and use lowercase kebab-case', { key: f.key });
      if (deletedKeys.has(f.key) || byKey.has(f.key)) {
        usage('invalid-document', 'duplicate item key', { key: f.key });
      }
      deletedKeys.add(f.key);
    }
  }
  for (const f of doc.items) {
    if (f.parentKey != null && !keys.has(f.parentKey)) {
      usage('invalid-document', `item references unknown parent`, { key: f.key, parentKey: f.parentKey });
    }
    if (f.parentKey != null && isLinkEntry(byKey.get(f.parentKey))) {
      usage('invalid-document', 'entries cannot be placed under a link', { key: f.key, parentKey: f.parentKey });
    }
    if (isLinkEntry(f)) {
      const target = byKey.get(f.linkTo);
      if (!target) usage('invalid-document', 'link references unknown item', { key: f.key });
      if (isLinkEntry(target)) usage('invalid-document', 'link must point at an item, not another link', { key: f.key });
      continue;
    }
    if (typeof f.title === 'string' && LINE_BREAK.test(f.title)) {
      usage('invalid-document', 'item title must be one line', { key: f.key });
    }
    if (!STATUSES.includes(f.status)) {
      usage('invalid-document', 'item status must be draft, pending, in_progress, or done', { key: f.key });
    }
    if (f.paused !== undefined && f.paused !== true) {
      usage('invalid-document', 'item paused must be true when present', { key: f.key });
    }
    if (f.archived !== undefined && f.archived !== true) {
      usage('invalid-document', 'item archived must be true when present', { key: f.key });
    }
    for (const field of ['lastChangedBy', 'lastChangedAt']) {
      if (f[field] !== undefined && (typeof f[field] !== 'string' || !f[field])) {
        usage('invalid-document', `item ${field} must be a non-empty string when present`, { key: f.key });
      }
    }
    if (f.after !== undefined) {
      if (!Array.isArray(f.after)) usage('invalid-document', 'item after must be a list of item keys', { key: f.key });
      const seen = new Set();
      for (const k of f.after) {
        const pre = byKey.get(k);
        if (!pre) usage('invalid-document', 'prerequisite references unknown item', { key: f.key, prerequisite: k });
        if (isLinkEntry(pre)) usage('invalid-document', 'prerequisite must be an item, not a link', { key: f.key, prerequisite: k });
        if (k === f.key) usage('invalid-document', 'item cannot be its own prerequisite', { key: f.key });
        if (seen.has(k)) usage('invalid-document', 'duplicate prerequisite', { key: f.key, prerequisite: k });
        seen.add(k);
      }
    }
    if (f.attachments !== undefined) {
      normalizeAttachmentsList(f.attachments, f.key);
    }
    if (f.description !== undefined) {
      if (typeof f.description !== 'string' || !f.description.trim()) {
        usage('invalid-document', 'item description must be a non-empty string when present', { key: f.key });
      }
    }
  }
  // Cycle check: walk parent chain from each item, bound by item count.
  const limit = doc.items.length + 1;
  for (const f of doc.items) {
    let n = f;
    let steps = 0;
    while (n.parentKey != null) {
      if (++steps > limit) {
        usage('invalid-document', `parent chain cycle`, { key: f.key });
      }
      n = doc.items.find((x) => x.key === n.parentKey);
      if (!n) break; // already caught above; defensive
    }
  }
  const linkLoop = findLinkLoop(doc.items);
  if (linkLoop) {
    usage('invalid-document', 'link puts an item inside itself', { key: linkLoop.key });
  }
  const prerequisiteLoop = findPrerequisiteLoop(doc.items);
  if (prerequisiteLoop) {
    usage('invalid-document', 'item waits on itself through its prerequisites', { key: prerequisiteLoop });
  }
}

// ── Tree helpers ─────────────────────────────────────────────────────────────

function isLinkEntry(entry) {
  return !!entry && typeof entry.linkTo === 'string';
}

/**
 * @public
 * True when `entry` is a link (a second placement of an existing item)
 * rather than an item.
 */
export function isLink(entry) {
  return isLinkEntry(entry);
}

/** The item an entry stands for: a link's target, or the item itself. */
function itemOf(items, entry) {
  return isLinkEntry(entry) ? findByKey(items, entry.linkTo) : entry;
}

/**
 * Return the first link that would put an item inside itself, or null.
 * "Inside" follows links as well as parents: a link shows its item's
 * children under it, so a link to T placed under P loops when P is T or
 * P shows up anywhere inside T. `firstKey` (optional) is checked first so
 * a verb reports the link it just placed. Assumes parent references
 * resolve and are acyclic.
 */
function findLinkLoop(items, firstKey) {
  const kidsOf = new Map();
  for (const f of items) {
    const parentKey = f.parentKey ?? null;
    if (!kidsOf.has(parentKey)) kidsOf.set(parentKey, []);
    kidsOf.get(parentKey).push(f);
  }
  const shownInside = (startKey, goalKey) => {
    const seen = new Set();
    const stack = [startKey];
    while (stack.length) {
      const key = stack.pop();
      if (key === goalKey) return true;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const kid of kidsOf.get(key) ?? []) stack.push(isLinkEntry(kid) ? kid.linkTo : kid.key);
    }
    return false;
  };
  const links = items.filter((f) => isLinkEntry(f) && f.parentKey != null);
  if (firstKey) links.sort((a, b) => Number(b.key === firstKey) - Number(a.key === firstKey));
  return links.find((l) => shownInside(l.linkTo, l.parentKey)) ?? null;
}

function findByKey(items, key) {
  if (!key) return null;
  return items.find((f) => f.key === key) || null;
}

/** An item's `after` keys, or an empty list. */
function afterKeysOf(item) {
  return item && !isLinkEntry(item) && Array.isArray(item.after) ? item.after : [];
}

/**
 * Return the key of an item that waits on itself through a chain of
 * `after` keys, or null. Unknown keys are skipped (validateDocument
 * reports those separately).
 */
function findPrerequisiteLoop(items) {
  const afterOf = new Map();
  for (const f of items) {
    const after = afterKeysOf(f);
    if (after.length) afterOf.set(f.key, after);
  }
  const state = new Map(); // 1 = on the current chain, 2 = finished
  for (const start of afterOf.keys()) {
    if (state.has(start)) continue;
    state.set(start, 1);
    const stack = [{ key: start, next: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1];
      const k = (afterOf.get(top.key) ?? [])[top.next++];
      if (k === undefined) {
        state.set(top.key, 2);
        stack.pop();
        continue;
      }
      if (state.get(k) === 1) return k;
      if (!state.has(k)) {
        state.set(k, 1);
        stack.push({ key: k, next: 0 });
      }
    }
  }
  return null;
}

/** True when `fromKey` waits on `goalKey`, directly or through other prerequisites. */
function waitsOn(items, fromKey, goalKey) {
  const seen = new Set();
  const stack = [...afterKeysOf(findByKey(items, fromKey))];
  while (stack.length) {
    const k = stack.pop();
    if (k === goalKey) return true;
    if (seen.has(k)) continue;
    seen.add(k);
    stack.push(...afterKeysOf(findByKey(items, k)));
  }
  return false;
}

/** The items an item lists in `after`, in order. */
function prerequisitesOf(items, item) {
  return afterKeysOf(item).map((k) => findByKey(items, k)).filter(Boolean);
}

/** An open item is waiting while any of its prerequisites is open. */
function isWaiting(items, item) {
  return !!item && !isDone(item) && prerequisitesOf(items, item).some((p) => !isDone(p));
}

function _childrenOf(items, parentKey) {
  return items.filter((f) => f.parentKey === parentKey);
}

function positionOf(items, item) {
  if (!item) return null;
  const siblings = _childrenOf(items, item.parentKey);
  const index = siblings.findIndex((s) => s.key === item.key);
  return index >= 0 ? index + 1 : null;
}

/**
 * Compute the canonical path string for an item: an outline number
 * like `1.2.3` (1-based positions from the top level, dot-separated).
 * Every path the API emits — `ItemView.path`, `linkPath`, error data —
 * has this form, with no trailing dot.
 */
function _pathOf(items, item) {
  if (!item) return null;
  const parts = [];
  let f = item;
  while (f) {
    const position = positionOf(items, f);
    if (!position) return null;
    parts.unshift(String(position));
    f = f.parentKey ? findByKey(items, f.parentKey) : null;
  }
  return parts.join('.');
}

function ancestorsOf(items, item) {
  const chain = [];
  let f = item;
  while (f && f.parentKey) {
    const p = findByKey(items, f.parentKey);
    if (!p) break;
    chain.unshift(p);
    f = p;
  }
  return chain;
}

// ── Path & key resolution ────────────────────────────────────────────────────

/**
 * Keys are lowercase kebab-case starting with a lowercase letter (`a-z`),
 * never a digit — so keys and outline-number paths are lexically disjoint
 * from the first character.
 */
const KEY_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/**
 * Intra-batch ref handles for `add`: start with `%` so they are lexically
 * disjoint from both item keys (`[a-z]...`) and outline paths (`[0-9]...`).
 */
const BATCH_REF_PATTERN = /^%[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

/** Titles are one line: no line feed or carriage return. */
const LINE_BREAK = /[\r\n]/;

/** An outline-number path: `3`, `1.2`, `1.2.21`, with an optional trailing dot. */
const OUTLINE_PATH = /^\d+(?:\.\d+)*\.?$/;

function walkPath(items, segPath, originalForError) {
  const segments = segPath.split('.');
  let current = null;
  for (const seg of segments) {
    const position = Number(seg);
    if (position < 1) {
      return { ok: false, error: `path '${originalForError}': segment '${seg}' is not a 1-based position` };
    }
    const parentKey = current ? itemOf(items, current).key : null;
    const match = _childrenOf(items, parentKey)[position - 1];
    if (!match) {
      const where = current ? `under '${_pathOf(items, current)}'` : 'at the top level';
      return { ok: false, error: `path not found: ${originalForError} (no position ${position} ${where})` };
    }
    current = match;
  }
  return { ok: true, item: current };
}

/**
 * Resolve a reference string against a store. A reference is either:
 *
 *   - a path: an outline number of 1-based positions from the top
 *     level, e.g. '3', '1.2', '1.2.21'. A trailing dot ('1.2.') is
 *     tolerated on input; output never has one.
 *   - an item key, e.g. 'i-20261203-164700-a1b2c3'. Keys never consist
 *     only of digits and dots, so the two forms can't collide.
 *
 * Paths shift when earlier siblings are inserted, moved, or deleted;
 * keys never change.
 *
 * Returns `{ ok: true, item } | { ok: false, error }`.
 */
function tryResolveDetailed(store, p) {
  if (typeof p !== 'string') {
    return { ok: false, error: `path must be a string (got ${p === null ? 'null' : typeof p})` };
  }
  const s = p.trim();
  if (!s) return { ok: false, error: 'path: empty path' };

  if (OUTLINE_PATH.test(s)) {
    return walkPath(store.items, s.endsWith('.') ? s.slice(0, -1) : s, s);
  }
  if (/^[\d./+-]+$/.test(s)) {
    return { ok: false, error: `path '${s}' is not valid: paths are outline numbers like 1.2` };
  }
  const item = findByKey(store.items, s);
  if (!item) return { ok: false, error: `no item with key '${s}'` };
  return { ok: true, item };
}

/** Resolve a path or throw NogginError (exit 1). */
export function resolvePath(store, p) {
  const r = tryResolveDetailed(store, p);
  if (r.ok) return r.item;
  runtime('path-not-found', r.error, { path: String(p), detail: r.error });
}

/** Resolve a path or return null. */
export function tryResolvePath(store, p) {
  const r = tryResolveDetailed(store, p);
  return r.ok ? r.item : null;
}

/** Compute the absolute 1-based path for an item in the store. */
export function pathOf(store, item) {
  return _pathOf(store.items, item);
}

/** Children of a parent (null = roots), in stable on-disk order. */
export function childrenOf(store, parentKey) {
  return _childrenOf(store.items, parentKey || null);
}

// ── Subtree utilities ────────────────────────────────────────────────────────

function isDescendant(items, candidate, root) {
  if (!candidate || !root) return false;
  let node = candidate;
  while (node && node.parentKey) {
    if (node.parentKey === root.key) return true;
    node = findByKey(items, node.parentKey);
  }
  return false;
}

// A link under the item counts as open while the item it points at is
// open and unarchived — it's the same work, placed here too. Links have
// no children. Archived descendants do not block closing their parent.
function countOpenDescendants(items, root) {
  let n = 0;
  const stack = _childrenOf(items, root.key);
  while (stack.length) {
    const f = stack.pop();
    const target = itemOf(items, f);
    if (!isDone(target) && !isArchived(target)) n++;
    for (const c of _childrenOf(items, f.key)) stack.push(c);
  }
  return n;
}

function collectDescendants(items, root) {
  const out = [];
  const stack = [..._childrenOf(items, root.key)];
  while (stack.length) {
    const f = stack.pop();
    out.push(f);
    for (const c of _childrenOf(items, f.key)) stack.push(c);
  }
  return out;
}

// ── View builders ────────────────────────────────────────────────────────────

function toPublicItem(items, f) {
  if (isLinkEntry(f)) {
    const target = findByKey(items, f.linkTo);
    return {
      key: f.key,
      parentKey: f.parentKey || null,
      path: _pathOf(items, f),
      position: positionOf(items, f),
      linkTo: f.linkTo,
      linkPath: _pathOf(items, target),
      title: target ? target.title : '',
      status: target ? target.status : 'pending',
      ...(target && target.paused ? { paused: true } : {}),
      ...(target && target.archived ? { archived: true } : {}),
      waiting: isWaiting(items, target),
      createdAt: f.createdAt,
    };
  }
  const after = afterKeysOf(f);
  const attachments = attachmentsOf(f);
  return {
    key: f.key,
    parentKey: f.parentKey || null,
    path: _pathOf(items, f),
    position: positionOf(items, f),
    title: f.title,
    ...(typeof f.description === 'string' && f.description ? { description: f.description } : {}),
    status: f.status,
    ...(f.paused ? { paused: true } : {}),
    ...(f.archived ? { archived: true } : {}),
    waiting: isWaiting(items, f),
    ...createdOf(f),
    ...stampOf(f),
    history: Array.isArray(f.history) ? f.history.map(normalizeHistoryEntry) : [],
    ...(after.length ? { after: [...after] } : {}),
    ...(attachments.length ? { attachments: cloneAttachments(attachments) } : {}),
    prerequisites: prerequisitesOf(items, f).map((p) => ({
      key: p.key,
      path: _pathOf(items, p),
      title: p.title,
      status: p.status,
      ...(p.paused ? { paused: true } : {}),
      ...(p.archived ? { archived: true } : {}),
      waiting: isWaiting(items, p),
    })),
  };
}

/**
 * Build the CurrentTreeView shape — the unified payload returned by every
 * mutating verb and by `show`. Pure; does not mutate the store.
 *
 * Options (all default to "normal show" behavior):
 *   includeChildren  expand target.children; default true
 *                    (set false for --no-children)
 *   withSiblings     include the full sibling row at every ancestor
 *                    depth (default: ancestors are trimmed to the
 *                    single item on the spine)
 *   withDescendants  expand the target's subtree recursively instead
 *                    of just first-level kids (default: kids are leaves)
 *
 * Without options, the recursion walks the direct ancestor chain from
 * root to target. Each ancestor's `children` is a single-element array
 * (sibling-of-ancestors trimmed). The target's parent's `children` is
 * the full peer row. The target itself has `children` populated with
 * its first-level kids. Peers and grandkids are leaves — no `children`
 * field.
 *
 * With `withSiblings`, each intermediate ancestor's `children` is the full
 * sibling row at that depth, not just the spine item. Sibling subtrees
 * of those ancestors stay collapsed (leaves) so the spine is still
 * visible.
 *
 * With `withDescendants`, the target's subtree is fully expanded recursively;
 * every descendant has a `children` field describing its own subtree.
 *
 * If the target is itself a root, `items` is the target's full peer row
 * (the actual roots of the store).
 */
export function buildView(store, target, opts = {}) {
  if (!target) return null;
  const includeChildren = opts.includeChildren !== false;
  const withSiblings = opts.withSiblings === true;
  const withDescendants = opts.withDescendants === true;
  const lineage = [...ancestorsOf(store.items, target), target];

  // Render a single item as a leaf (no `children` field).
  const leaf = (item) => toPublicItem(store.items, item);

  // Render an item with its full subtree expanded recursively. Links
  // stay leaves: their target's subtree is rendered where it lives.
  function expanded(item) {
    if (isLinkEntry(item)) return leaf(item);
    return {
      ...toPublicItem(store.items, item),
      children: _childrenOf(store.items, item.key).map(expanded),
    };
  }

  // Target node. Carries `children` only when --no-children wasn't passed.
  // With withDescendants, expand the whole subtree; otherwise grandkids are
  // leaves (no `children` field).
  let targetNode;
  if (!includeChildren || isLinkEntry(target)) {
    targetNode = leaf(target);
  } else if (withDescendants) {
    targetNode = expanded(target);
  } else {
    targetNode = {
      ...toPublicItem(store.items, target),
      children: _childrenOf(store.items, target.key).map(leaf),
    };
  }

  // Target's full peer row. Peers other than the target are leaves.
  let level = _childrenOf(store.items, target.parentKey || null).map((it) =>
    it.key === target.key ? targetNode : leaf(it),
  );

  // Wrap each ancestor (root → target's parent) with a `children` slot
  // that descends into the level we just built.
  //
  // The lowest ancestor (target's parent) always gets the full peer row
  // as its children — that's the peer row of the target itself, which
  // we never trim. Higher ancestors get either just the single descent
  // path (default) or the full sibling row at that depth with sibling
  // subtrees collapsed (withSiblings).
  for (let i = lineage.length - 2; i >= 0; i--) {
    const ancestor = lineage[i];
    const isTargetParent = i === lineage.length - 2;
    let ancestorChildren;
    if (isTargetParent || !withSiblings) {
      ancestorChildren = level;
    } else {
      // Higher ancestor + withSiblings: include all of this ancestor's
      // children. The spine child (`level[0]`) keeps its expanded
      // subtree; the rest are leaves with no `children` field, so
      // sibling subtrees stay collapsed.
      const nextSpineKey = level[0].key;
      ancestorChildren = _childrenOf(store.items, ancestor.key).map((it) =>
        it.key === nextSpineKey ? level[0] : leaf(it),
      );
    }
    level = [{
      ...toPublicItem(store.items, ancestor),
      children: ancestorChildren,
    }];
  }

  // If the target is itself a root and withSiblings is on, the items array
  // is already the target's full peer row (= the actual store roots).
  // No further wrapping needed.

  return {
    targetKey: target.key,
    items: level,
  };
}

/**
 * Build a view of the whole tree: every top-level item with its
 * subtree fully expanded. Used by `show` with no path. `targetKey` is
 * null because no single item is in focus.
 */
function buildTreeView(store) {
  const expanded = (item) => (isLinkEntry(item)
    ? toPublicItem(store.items, item)
    : { ...toPublicItem(store.items, item), children: _childrenOf(store.items, item.key).map(expanded) });
  return {
    targetKey: null,
    items: _childrenOf(store.items, null).map(expanded),
  };
}

// ── Text format ──────────────────────────────────────────────────────────────
//
// The compact text tree agents read instead of JSON. One row per
// entry, two spaces of indent per level:
//
//   - 1 ◑ Ship text results [i-20261205-142652-5bbd21]
//     - prerequisites:
//       - 2 ✓ Lock the grammar [i-20261205-145257-00b122]
//     - notes:
//       - 2026-12-05T14:26:52.000Z
//         First line of the note
//         Second line
//     - 1.1 ○ Write the formatter [i-20261205-150102-0a1b2c]
//     - 1.2 ⊖ Docs page [i-20261205-150311-9f8e7d → i-20261205-145257-00b122]
//
// The full grammar is in docs/site/pages/text-format.md.

/** The one-character mark for each state, used in the text tree and the UI. */
export const STATE_MARKS = Object.freeze({
  archived: '⌹',
  done: '✓',
  paused: '⦷',
  in_progress: '◑',
  draft: '◌',
  waiting: '⊖',
  ready: '○',
});

function itemStateOf(node) {
  if (node.archived) return 'archived';
  if (node.status === 'done') return 'done';
  if (node.paused) return 'paused';
  if (node.status === 'in_progress') return 'in_progress';
  if (node.status === 'draft') return 'draft';
  return node.waiting ? 'waiting' : 'ready';
}

function stateMarkOf(node) {
  return STATE_MARKS[itemStateOf(node)];
}

function textRow(node, depth) {
  const path = node.path ? `${node.path} ` : '';
  const key = node.linkTo ? `${node.key} → ${node.linkTo}` : node.key;
  return `${'  '.repeat(depth)}- ${path}${stateMarkOf(node)} ${node.title ?? ''} [${key}]\n`;
}

function formatHistoryHeader(entry) {
  const actor = entry.by ? ` (${entry.by})` : '';
  switch (entry.kind) {
    case 'created':       return `${entry.timestamp}${actor} created`;
    case 'note':          return `${entry.timestamp}${actor} note`;
    case 'status':        return `${entry.timestamp}${actor} status: ${entry.from ? `${entry.from} → ` : ''}${entry.to}`;
    case 'paused':        return `${entry.timestamp}${actor} ${entry.paused ? 'paused' : 'resumed'}`;
    case 'archived':      return `${entry.timestamp}${actor} ${entry.archived ? 'archived' : 'unarchived'}`;
    case 'renamed':       return `${entry.timestamp}${actor} renamed: ${JSON.stringify(entry.from)} → ${JSON.stringify(entry.to)}`;
    case 'moved': {
      const from = `${entry.fromParentKey ?? 'root'}${entry.fromPosition !== undefined ? `#${entry.fromPosition}` : ''}`;
      const to = `${entry.toParentKey ?? 'root'}${entry.toPosition !== undefined ? `#${entry.toPosition}` : ''}`;
      return `${entry.timestamp}${actor} moved: ${from} → ${to}`;
    }
    case 'prerequisites': {
      const parts = [];
      if (entry.added?.length) parts.push(`+${entry.added.join(',')}`);
      if (entry.removed?.length) parts.push(`-${entry.removed.join(',')}`);
      return `${entry.timestamp}${actor} prerequisites${parts.length ? `: ${parts.join(' ')}` : ''}`;
    }
    case 'attachments': {
      const parts = [];
      if (entry.added?.length) parts.push(`+${entry.added.join(', ')}`);
      if (entry.removed?.length) parts.push(`-${entry.removed.join(', ')}`);
      return `${entry.timestamp}${actor} attachments${parts.length ? `: ${parts.join(' ')}` : ''}`;
    }
    case 'linked':        return `${entry.timestamp}${actor} linked: ${entry.parentKey ?? 'root'}`;
    case 'unlinked':      return `${entry.timestamp}${actor} unlinked: ${entry.parentKey ?? 'root'}`;
    case 'description':   return `${entry.timestamp}${actor} description`;
    case 'deleted':       return `${entry.timestamp}${actor} deleted`;
    case 'restored':      return `${entry.timestamp}${actor} restored`;
    default:              return `${entry.timestamp}${actor} ${entry.kind}`;
  }
}

function appendIndentedBody(text, linePad, out) {
  const cleaned = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (cleaned === '') return;
  for (const line of cleaned.split('\n')) out.push(line === '' ? '\n' : `${linePad}${line}\n`);
}

function textItem(node, depth, detailMode, showDescriptions, out) {
  out.push(textRow(node, depth));
  const pad = '  '.repeat(depth + 1);
  if (showDescriptions && typeof node.description === 'string' && node.description.trim()) {
    out.push(`${pad}- description:\n`);
    appendIndentedBody(node.description, '  '.repeat(depth + 2), out);
  }
  const prerequisites = Array.isArray(node.prerequisites) ? node.prerequisites : [];
  if (prerequisites.length > 0) {
    out.push(`${pad}- prerequisites:\n`);
    for (const p of prerequisites) out.push(textRow(p, depth + 2));
  }
  const attachments = Array.isArray(node.attachments) ? node.attachments : [];
  if (attachments.length > 0) {
    const attPad = '  '.repeat(depth + 2);
    out.push(`${pad}- attachments:\n`);
    for (const a of attachments) {
      const rendered = a.label ? `[${a.label}](${a.target})` : a.target;
      out.push(`${attPad}- ${rendered}\n`);
    }
  }
  if (!detailMode) return;
  const history = Array.isArray(node.history) ? node.history : [];
  const entryPad = '  '.repeat(depth + 2);
  const linePad = '  '.repeat(depth + 3);
  if (detailMode === 'history') {
    if (history.length > 0) {
      out.push(`${pad}- history:\n`);
      for (const entry of history) {
        out.push(`${entryPad}- ${formatHistoryHeader(entry)}\n`);
        if (entry.kind === 'note') appendIndentedBody(entry.text, linePad, out);
      }
    }
    return;
  }
  const notes = history.filter((e) => e.kind === 'note');
  if (notes.length > 0) {
    out.push(`${pad}- notes:\n`);
    for (const note of notes) {
      out.push(`${entryPad}- ${note.timestamp}${note.by ? ` (${note.by})` : ''}\n`);
      appendIndentedBody(note.text, linePad, out);
    }
  }
}

/**
 * Render a view, or a list of view nodes, as the text tree. Every row
 * ends in a newline; an empty tree is the empty string. Each item shows
 * its prerequisites. With `descriptions`, item descriptions show for the
 * view's target and everything rendered under it (or every item when
 * there's no target). With `notes`, prose notes (and descriptions) show;
 * with `history`, the full history (and descriptions) shows instead.
 */
export function formatTree(view, opts = {}) {
  const entries = Array.isArray(view) ? view : (view?.items ?? []);
  const targetKey = Array.isArray(view) ? null : (view?.targetKey ?? null);
  const mode = opts.history === true ? 'history' : opts.notes === true ? 'notes' : null;
  const showDescriptions = opts.descriptions === true || mode !== null;
  const anyDetail = mode !== null || showDescriptions;
  const out = [];
  const walk = (node, depth, on) => {
    const active = on || (anyDetail && node.key === targetKey);
    textItem(node, depth, active ? mode : null, active && showDescriptions, out);
    if (Array.isArray(node.children)) for (const child of node.children) walk(child, depth + 1, active);
  };
  for (const entry of entries) walk(entry, 0, anyDetail && targetKey === null);
  return out.join('');
}

function findViewNode(nodes, key) {
  for (const node of nodes ?? []) {
    if (node.key === key) return node;
    const found = findViewNode(node.children, key);
    if (found) return found;
  }
  return null;
}

/**
 * Build a view for `add`: ancestor spine down to the newly added root(s)'
 * peer row, with every added root expanded recursively (including all its
 * newly created descendants) while pre-existing peers stay leaves.
 */
function buildAddView(store, rootKeys) {
  const firstRoot = findByKey(store.items, rootKeys[0]);
  if (!firstRoot) return null;
  const rootSet = new Set(rootKeys);
  const lineage = [...ancestorsOf(store.items, firstRoot), firstRoot];
  const leaf = (item) => toPublicItem(store.items, item);
  function expanded(item) {
    if (isLinkEntry(item)) return leaf(item);
    return {
      ...toPublicItem(store.items, item),
      children: _childrenOf(store.items, item.key).map(expanded),
    };
  }
  let level = _childrenOf(store.items, firstRoot.parentKey || null).map((it) =>
    rootSet.has(it.key) ? expanded(it) : leaf(it),
  );
  for (let i = lineage.length - 2; i >= 0; i--) {
    const ancestor = lineage[i];
    level = [{
      ...toPublicItem(store.items, ancestor),
      children: level,
    }];
  }
  return {
    targetKey: firstRoot.key,
    items: level,
  };
}

/**
 * Render just a view's target as a one-entry text tree: its row and
 * prerequisites (and notes/history when requested), without children.
 * This is what a verb that changes an item reports. Empty string when
 * there's no target.
 */
export function formatTarget(view, opts = {}) {
  const node = view?.targetKey ? findViewNode(view.items, view.targetKey) : null;
  if (!node) return '';
  const mode = opts.history === true ? 'history' : opts.notes === true ? 'notes' : null;
  const showDescriptions = opts.descriptions === true || mode !== null;
  const out = [];
  textItem(node, 0, mode, showDescriptions, out);
  return out.join('');
}

/**
 * Render the result of `verbs.add` as a text tree: the newly added item(s)
 * and their entire added subtree(s), starting at depth 0 with real outline
 * paths and keys. For a single leaf item this matches {@link formatTarget}.
 */
export function formatAddResult(result, opts = {}) {
  if (!result) return '';
  if (!Array.isArray(result.addedKeys) || result.addedKeys.length === 0) {
    return formatTarget(result, opts);
  }
  const addedSet = new Set(result.addedKeys);
  const roots = [];
  const collect = (nodes) => {
    for (const node of nodes ?? []) {
      if (addedSet.has(node.key)) {
        roots.push(node);
        continue;
      }
      if (Array.isArray(node.children)) collect(node.children);
    }
  };
  collect(result.items);
  return roots.length > 0 ? formatTree(roots, opts) : formatTarget(result, opts);
}

/**
 * One sentence describing a `delete` result, e.g.
 * `Deleted 1.2 "Fix parser" and its 3 descendants.`
 */
export function formatDeleteResult(result) {
  const { deleted, descendantCount = 0 } = result ?? {};
  const where = deleted?.path ?? deleted?.key;
  const title = JSON.stringify(deleted?.title ?? '');
  if (deleted?.linkTo) return `Deleted the link at ${where} to ${title}.`;
  const tail = descendantCount > 0 ? ` and its ${descendantCount} descendant${descendantCount === 1 ? '' : 's'}` : '';
  return `Deleted ${where} ${title}${tail}.`;
}

/**
 * One line describing an error, e.g.
 * `Error (open-descendants): item has open descendants; path="1.2", openCount=3`.
 * Accepts a `NogginError` or an envelope's `error` object. `data.verb`
 * is left out; other data fields follow as `name=<JSON value>`.
 */
export function formatErrorText(error) {
  const code = error?.code ?? 'noggin-error';
  const message = error?.message ?? String(error ?? 'unknown error');
  const fields = Object.entries(error?.data ?? {})
    .filter(([name, value]) => name !== 'verb' && value !== undefined)
    .map(([name, value]) => `${name}=${JSON.stringify(value)}`);
  return `Error (${code}): ${message}${fields.length ? `; ${fields.join(', ')}` : ''}`;
}

// ── JSON envelope ─────────────────────────────────────────────────────────────────────

/**
 * Whitelist of fields whose default value is stripped from JSON output
 * to keep payloads focused. The predicate decides whether a given value
 * counts as "default" for that field name. Anything not listed here is
 * always emitted, even if null/false/empty — explicit beats implicit.
 *
 * Notable omissions:
 *   - `children`: encoded by presence rather than value (absent means
 *     "leaf of view"; present means "view renders this node's child
 *     level", possibly with `[]`). Pruning doesn't apply.
 *   - `path` / `position`: absent only when the item was just deleted;
 *     the absence is the signal, so don't suppress it.
 *   - envelope fields (`status`, `schemaVersion`, `verb`, `file`,
 *     `data`, `error`): always present; not data.
 */
const PRUNABLE_DEFAULTS = {
  parentKey: (v) => v === null,
  waiting: (v) => v === false,
  history: (v) => Array.isArray(v) && v.length === 0,
  prerequisites: (v) => Array.isArray(v) && v.length === 0,
  descendantCount: (v) => v === 0,
  exists: (v) => v === false,
  env: (v) => v === null,
  view: (v) => v === null,
};

/**
 * Recursively strip whitelisted default values from `data`. Arrays and
 * plain objects are walked; everything else is returned as-is.
 */
function pruneDefaults(value) {
  if (Array.isArray(value)) return value.map(pruneDefaults);
  if (value === null || typeof value !== 'object') return value;
  const out = {};
  for (const [key, raw] of Object.entries(value)) {
    const predicate = PRUNABLE_DEFAULTS[key];
    if (predicate && predicate(raw)) continue;
    // A `false` inside a skill's appliesTo is a condition, not a default.
    out[key] = key === 'appliesTo' ? raw : pruneDefaults(raw);
  }
  return out;
}

/**
 * Wrap a successful verb result in the canonical response envelope.
 * Used by the CLI `--json` flag and JSON-emitting callers so every
 * surface emits byte-identical shapes.
 *
 * The envelope itself (status, envelopeVersion, verb, data) is always
 * fully present. `data` is run through `pruneDefaults` so whitelisted
 * fields equal to their declared default are omitted.
 *
 * @param {object} opts
 * @param {string} [opts.verb]  Verb name (e.g. 'add', 'show').
 * @param {any} [opts.data]     Verb-specific payload (e.g. CurrentTreeView).
 */
export function formatSuccess({ verb, data } = {}) {
  return {
    status: 'ok',
    envelopeVersion: RESPONSE_ENVELOPE_VERSION,
    verb: verb || null,
    data: data === undefined ? null : pruneDefaults(data),
  };
}

/**
 * Wrap an error in the canonical response envelope. Accepts a
 * `NogginError` (preserves its `code` and `exitCode`) or any other
 * thrown value.
 *
 * @param {object} opts
 * @param {string} [opts.verb]
 * @param {unknown} [opts.error]
 */
export function formatError({ verb, error } = {}) {
  const isNoggin = error instanceof NogginError;
  const message = error instanceof Error ? error.message : String(error ?? 'unknown error');
  const code = isNoggin ? error.code : 'noggin-error';
  const exitCode = isNoggin ? error.exitCode : 1;
  const data = isNoggin ? error.data : undefined;
  return {
    status: 'error',
    envelopeVersion: RESPONSE_ENVELOPE_VERSION,
    verb: verb || null,
    error: { code, message, exitCode, ...(data && Object.keys(data).length > 0 ? { data } : {}) },
  };
}

// ── Internal verb helpers ────────────────────────────────────────────────────

function makeItem({ title, parentKey, status, by }, ctx) {
  const at = nowIso(ctx);
  return {
    key: newKey(ctx),
    parentKey: parentKey ?? null,
    title,
    status: status ?? 'pending',
    createdAt: at,
    createdBy: by,
    lastChangedBy: by,
    lastChangedAt: at,
    history: [{ timestamp: at, by, kind: 'created' }],
  };
}

/**
 * Read a mutating verb's required `by`: who is making the change.
 * Free-form; hosts fill it in (`user`, `agent:<host>`, ...).
 */
function requireBy(opts, verb) {
  const by = typeof opts.by === 'string' ? opts.by.trim() : '';
  if (!by) usage('by-required', 'by required: who is making the change', { verb });
  return by;
}

/**
 * Append a stamp op (`lastChangedBy`/`lastChangedAt`) for every item
 * the given ops change. Only for ops that all change the verb's own
 * items — not incidental bookkeeping on other items.
 */
function withStamps(ops, by, at) {
  const keys = [...new Set(ops.map((op) => op.key))];
  return [...ops, ...keys.map((key) => ({ type: 'set', key, patch: { lastChangedBy: by, lastChangedAt: at } }))];
}

function resolveKey(store, key, verb) {
  if (typeof key !== 'string') {
    usage('invalid-key', `key must be a string (got ${key === null ? 'null' : typeof key})`, { ...(verb ? { verb } : {}) });
  }
  const k = key.trim();
  if (!k) usage('key-required', 'key required', { ...(verb ? { verb } : {}) });
  if (OUTLINE_PATH.test(k)) {
    usage('invalid-key', `expected an item key, got outline path '${k}'`, { ...(verb ? { verb } : {}), key: k, path: k });
  }
  const item = findByKey(store.items, k);
  if (!item) runtime('item-not-found', `no item with key '${k}'`, { ...(verb ? { verb } : {}), key: k });
  return item;
}

function resolvePlacement(snapshot, placement, commandName) {
  if (!placement) return null;
  const { kind, anchor } = placement;
  if (!kind || anchor === undefined || anchor === null || anchor === '') {
    usage('placement-missing', 'placement requires both kind and anchor', { verb: commandName });
  }
  if (kind !== 'before' && kind !== 'after' && kind !== 'into') {
    usage('placement-invalid', 'unknown placement kind', { verb: commandName, kind });
  }
  const anchorItem = resolveKey(snapshot, anchor, commandName);
  return { kind, anchor: anchorItem };
}

/** Compute (parentKey, position) for a placement spec against the current snapshot. */
function placementToTarget(snapshot, placement) {
  const { kind, anchor } = placement;
  if (kind === 'into') {
    // "Into" a link means into the item it stands for.
    return { parentKey: itemOf(snapshot.items, anchor).key, position: 'end' };
  }
  const siblings = _childrenOf(snapshot.items, anchor.parentKey ?? null);
  const idx = siblings.findIndex((s) => s.key === anchor.key);
  return {
    parentKey: anchor.parentKey ?? null,
    position: kind === 'before' ? idx : idx + 1,
  };
}

/** Snapshot the noggin's live state into a doc-shaped {items} object. */
function nogginSnapshot(noggin) {
  return { items: noggin.items };
}

// ── Atomic ops ───────────────────────────────────────────────────────────────

/**
 * Apply a list of `AtomicOp`s to a NogginDocument in-place, then
 * validate the result. Throws `NogginError` if any op references a
 * missing item or the resulting document violates invariants.
 *
 * Op vocabulary:
 *   { type: 'add',       item, parentKey, position }
 *   { type: 'remove',    keys }
 *   { type: 'set',       key, patch: { title?, status?, paused?, after?, lastChangedBy?, lastChangedAt? } }
 *   { type: 'history',   key, entry: HistoryEntry }
 *   { type: 'move',      key, parentKey, position }
 *   { type: 'setInstructions', text }   (document-level; '' removes them)
 *
 * `position` is the 0-based index among siblings of `parentKey`, or
 * the string 'end' for append.
 *
 * This is the single mutation primitive every provider's `apply()`
 * delegates to. Verbs build the op list; providers execute it.
 */
export function applyOps(doc, ops) {
  if (!Array.isArray(ops)) usage('invalid-op', 'ops must be an array');
  for (const op of ops) applyOp(doc, op);
  validateDocument(doc);
  return doc;
}

function recordCollaboratorOp(by, at, meta, attention) {
  const name = cleanCollaboratorName(typeof meta === 'string' ? meta : meta?.byName);
  const workspace = typeof meta === 'object' && meta ? cleanCollaboratorName(meta.byWorkspace) : undefined;
  const worktree = typeof meta === 'object' && meta && typeof meta.byWorktree === 'boolean' ? meta.byWorktree : undefined;
  const branch = typeof meta === 'object' && meta ? cleanCollaboratorName(meta.byBranch) : undefined;
  return {
    type: 'recordCollaborator',
    id: by,
    at,
    ...(name ? { name } : {}),
    ...(workspace ? { workspace } : {}),
    ...(worktree !== undefined ? { worktree } : {}),
    ...(branch ? { branch } : {}),
    ...(attention ? { attention } : {}),
  };
}

function applyOp(doc, op) {
  if (!op || typeof op !== 'object') usage('invalid-op', 'op must be an object');
  switch (op.type) {
    case 'add':                return opAdd(doc, op);
    case 'remove':             return opRemove(doc, op);
    case 'set':                return opSet(doc, op);
    case 'history':            return opHistory(doc, op);
    case 'move':               return opMove(doc, op);
    case 'setTitle':           return opSetTitle(doc, op);
    case 'setInstructions':    return opSetInstructions(doc, op);
    case 'setSkill':           return opSetSkill(doc, op);
    case 'deleteSkill':        return opDeleteSkill(doc, op);
    case 'recordCollaborator': return opRecordCollaborator(doc, op);
    case 'archiveCollaborator': return opArchiveCollaborator(doc, op);
    case 'setCollaboratorAppearance': return opSetCollaboratorAppearance(doc, op);
    case 'recordDeleted':      return opRecordDeleted(doc, op);
    case 'removeDeleted':      return opRemoveDeleted(doc, op);
    default: usage('invalid-op', 'unknown op type', { opType: op && op.type });
  }
}

function opRecordDeleted(doc, op) {
  if (!Array.isArray(op.items)) usage('invalid-op', 'recordDeleted op requires items array');
  if (op.items.length === 0) return;
  if (!Array.isArray(doc.deleted)) doc.deleted = [];
  const incomingKeys = new Set(op.items.map((it) => it.key));
  doc.deleted = doc.deleted.filter((it) => !incomingKeys.has(it.key));
  for (const raw of op.items) {
    doc.deleted.push({
      key: raw.key,
      parentKey: raw.parentKey ?? null,
      title: raw.title,
      ...(typeof raw.description === 'string' && raw.description.trim() ? { description: normalizeDescription(raw.description, 'invalid-op', { key: raw.key }) } : {}),
      status: raw.status ?? 'pending',
      ...(raw.paused ? { paused: true } : {}),
      ...(raw.archived ? { archived: true } : {}),
      ...createdOf(raw),
      ...stampOf(raw),
      history: Array.isArray(raw.history) ? raw.history.map(normalizeHistoryEntry) : [],
      ...(Array.isArray(raw.after) && raw.after.length ? { after: [...raw.after] } : {}),
      ...(Array.isArray(raw.attachments) && raw.attachments.length ? { attachments: cloneAttachments(raw.attachments) } : {}),
    });
  }
}

function opRemoveDeleted(doc, op) {
  if (!Array.isArray(op.keys)) usage('invalid-op', 'removeDeleted op requires keys array');
  if (!Array.isArray(doc.deleted)) return;
  const removeSet = new Set(op.keys);
  doc.deleted = doc.deleted.filter((it) => !removeSet.has(it.key));
  if (doc.deleted.length === 0) delete doc.deleted;
}

function opSetTitle(doc, op) {
  if (typeof op.title !== 'string') usage('invalid-op', 'setTitle op requires title');
  const trimmed = op.title.trim();
  if (LINE_BREAK.test(trimmed)) usage('invalid-title', 'title must be one line', { verb: 'setTitle' });
  if (trimmed) doc.title = trimmed;
  else delete doc.title;
}

function opSetInstructions(doc, op) {
  if (typeof op.text !== 'string') usage('invalid-op', 'setInstructions op requires text');
  if (op.text) doc.instructions = op.text;
  else delete doc.instructions;
}

function opSetSkill(doc, op) {
  const skill = normalizeSkillEntry(op.skill, 'invalid-skill', { verb: 'setSkill' });
  const renameFrom = op.renameFrom !== undefined ? String(op.renameFrom).trim() : '';
  if (!Array.isArray(doc.skills)) doc.skills = [];
  const nextKey = skill.name.toLowerCase();
  if (renameFrom) {
    const fromKey = renameFrom.toLowerCase();
    const fromIdx = doc.skills.findIndex((s) => s.name.toLowerCase() === fromKey);
    if (fromIdx === -1) {
      runtime('skill-not-found', `no skill named '${renameFrom}'`, { verb: 'setSkill', name: renameFrom });
    }
    const collisionIdx = doc.skills.findIndex((s, i) => i !== fromIdx && s.name.toLowerCase() === nextKey);
    if (collisionIdx !== -1) {
      usage('duplicate-skill', `skill '${skill.name}' already exists`, { verb: 'setSkill', name: skill.name });
    }
    doc.skills[fromIdx] = skill;
    return;
  }
  const existingIdx = doc.skills.findIndex((s) => s.name.toLowerCase() === nextKey);
  if (existingIdx !== -1) doc.skills[existingIdx] = skill;
  else doc.skills.push(skill);
}

function opDeleteSkill(doc, op) {
  const name = typeof op.name === 'string' ? op.name.trim() : '';
  if (!name) usage('invalid-op', 'deleteSkill op requires name');
  const needle = name.toLowerCase();
  const list = Array.isArray(doc.skills) ? doc.skills : [];
  const idx = list.findIndex((s) => s.name.toLowerCase() === needle);
  if (idx === -1) {
    runtime('skill-not-found', `no skill named '${name}'`, { verb: 'deleteSkill', name });
  }
  doc.skills.splice(idx, 1);
  if (doc.skills.length === 0) delete doc.skills;
}

function opRecordCollaborator(doc, op) {
  const id = typeof op.id === 'string' ? op.id.trim() : '';
  if (!id) usage('invalid-op', 'recordCollaborator op requires id');
  const at = typeof op.at === 'string' && op.at ? op.at : '';
  if (!at) usage('invalid-op', 'recordCollaborator op requires at');
  const name = cleanCollaboratorName(op.name);
  const workspace = cleanCollaboratorName(op.workspace);
  const worktree = typeof op.worktree === 'boolean' ? op.worktree : undefined;
  const branch = cleanCollaboratorName(op.branch);
  const attention = op.attention !== undefined
    ? normalizeCollaboratorAttention(op.attention, id)
    : undefined;
  if (!Array.isArray(doc.collaborators)) doc.collaborators = [];
  const existing = doc.collaborators.find((c) => c.id === id);
  if (existing) {
    existing.lastSeenAt = at;
    if (name) existing.name = name;
    if (workspace) existing.workspace = workspace;
    if (worktree !== undefined) {
      if (worktree) existing.worktree = true;
      else delete existing.worktree;
    }
    if (branch) existing.branch = branch;
    if (attention) existing.attention = attention;
    if (existing.archived) delete existing.archived;
    return;
  }
  doc.collaborators.push({
    id,
    ...(name ? { name } : {}),
    color: id === 'user' ? null : nextCollaboratorColor(doc.collaborators),
    firstSeenAt: at,
    lastSeenAt: at,
    ...(workspace ? { workspace } : {}),
    ...(worktree === true ? { worktree: true } : {}),
    ...(branch ? { branch } : {}),
    ...(attention ? { attention } : {}),
  });
}

function opArchiveCollaborator(doc, op) {
  const id = typeof op.id === 'string' ? op.id.trim() : '';
  if (!id) usage('invalid-op', 'archiveCollaborator op requires id');
  if (typeof op.archived !== 'boolean') usage('invalid-op', 'archiveCollaborator op requires boolean archived');
  if (!Array.isArray(doc.collaborators)) return;
  const existing = doc.collaborators.find((c) => c.id === id);
  if (!existing) return;
  if (op.archived) existing.archived = true;
  else delete existing.archived;
}

function opSetCollaboratorAppearance(doc, op) {
  const id = typeof op.id === 'string' ? op.id.trim() : '';
  if (!id) usage('invalid-op', 'setCollaboratorAppearance op requires id');
  if (op.color !== undefined && op.color !== null && (!Number.isInteger(op.color) || op.color < 0)) {
    usage('invalid-op', 'setCollaboratorAppearance op color must be a non-negative integer or null');
  }
  if (op.icon !== undefined && op.icon !== null && (typeof op.icon !== 'string' || !COLLABORATOR_ICON_SET.has(op.icon))) {
    usage('invalid-op', 'setCollaboratorAppearance op icon must be a valid collaborator icon or null');
  }
  if (!Array.isArray(doc.collaborators)) return;
  const existing = doc.collaborators.find((c) => c.id === id);
  if (!existing) return;
  if (op.color !== undefined) existing.color = op.color;
  if (op.icon !== undefined) {
    if (op.icon === null) delete existing.icon;
    else existing.icon = op.icon;
  }
}

function insertAtPosition(items, item, parentKey, position) {
  const pkey = parentKey ?? null;
  if (position === 'end') {
    items.push(item);
    return;
  }
  if (typeof position !== 'number' || position < 0) {
    usage('invalid-op', 'invalid position', { position });
  }
  const siblings = items.filter((i) => (i.parentKey ?? null) === pkey);
  if (position >= siblings.length) {
    if (siblings.length === 0) { items.push(item); return; }
    const last = siblings[siblings.length - 1];
    items.splice(items.indexOf(last) + 1, 0, item);
    return;
  }
  const before = siblings[position];
  items.splice(items.indexOf(before), 0, item);
}

function opAdd(doc, op) {
  if (!op.item || !op.item.key) usage('invalid-op', 'add op requires item with key');
  if (doc.items.some((i) => i.key === op.item.key)) {
    usage('invalid-op', 'add op references existing key', { key: op.item.key });
  }
  let parentKey = op.parentKey ?? null;
  let position = op.position;
  if (op.placement) {
    const { kind, anchor } = op.placement;
    if (kind !== 'before' && kind !== 'after' && kind !== 'into') {
      usage('placement-invalid', 'unknown placement kind', { kind });
    }
    const anchorEntry = findByKey(doc.items, anchor);
    if (!anchorEntry) {
      runtime('item-not-found', `no item with key '${anchor}'`, { key: anchor });
    }
    ({ parentKey, position } = placementToTarget(doc, { kind, anchor: anchorEntry }));
  }
  const item = isLinkEntry(op.item)
    ? {
      key: op.item.key,
      parentKey,
      linkTo: op.item.linkTo,
      createdAt: op.item.createdAt,
    }
    : {
      key: op.item.key,
      parentKey,
      title: op.item.title,
      ...(op.item.description !== undefined && normalizeDescription(op.item.description, 'invalid-op', { key: op.item.key }) !== undefined
        ? { description: normalizeDescription(op.item.description, 'invalid-op', { key: op.item.key }) }
        : {}),
      status: op.item.status ?? 'pending',
      ...(op.item.paused ? { paused: true } : {}),
      ...(op.item.archived ? { archived: true } : {}),
      ...createdOf(op.item),
      ...stampOf(op.item),
      history: Array.isArray(op.item.history) ? op.item.history.map(normalizeHistoryEntry) : [],
      ...(Array.isArray(op.item.after) && op.item.after.length ? { after: [...op.item.after] } : {}),
      ...(Array.isArray(op.item.attachments) && op.item.attachments.length ? { attachments: normalizeAttachmentsList(op.item.attachments, op.item.key) } : {}),
    };
  insertAtPosition(doc.items, item, parentKey, position);
}

function opRemove(doc, op) {
  if (!Array.isArray(op.keys)) usage('invalid-op', 'remove op requires keys array');
  const removeSet = new Set(op.keys);
  doc.items = doc.items.filter((i) => !removeSet.has(i.key));
}

function opSet(doc, op) {
  if (!op.key) usage('invalid-op', 'set op requires key');
  const item = doc.items.find((i) => i.key === op.key);
  if (!item) usage('invalid-op', 'set op references unknown key', { key: op.key });
  if (isLinkEntry(item)) usage('invalid-op', 'set op cannot target a link', { key: op.key });
  if (!op.patch || typeof op.patch !== 'object') usage('invalid-op', 'set op requires patch object');
  if (op.patch.title !== undefined) item.title = op.patch.title;
  if (op.patch.description !== undefined) {
    if (op.patch.description !== null && typeof op.patch.description !== 'string') {
      usage('invalid-op', 'set op description must be a string or null', { key: op.key });
    }
    const cleaned = normalizeDescription(op.patch.description, 'invalid-op', { key: op.key });
    if (cleaned !== undefined) item.description = cleaned;
    else delete item.description;
  }
  if (op.patch.status !== undefined) {
    if (!STATUSES.includes(op.patch.status)) usage('invalid-op', 'set op status must be draft, pending, in_progress, or done', { key: op.key });
    item.status = op.patch.status;
  }
  if (op.patch.paused !== undefined) {
    if (op.patch.paused) item.paused = true;
    else delete item.paused;
  }
  if (op.patch.archived !== undefined) {
    if (op.patch.archived) item.archived = true;
    else delete item.archived;
  }
  if (op.patch.after !== undefined) {
    if (!Array.isArray(op.patch.after)) usage('invalid-op', 'set op after must be a list of keys', { key: op.key });
    if (op.patch.after.length) item.after = [...op.patch.after];
    else delete item.after;
  }
  if (op.patch.attachments !== undefined) {
    if (!Array.isArray(op.patch.attachments)) usage('invalid-op', 'set op attachments must be a list', { key: op.key });
    if (op.patch.attachments.length) item.attachments = normalizeAttachmentsList(op.patch.attachments, op.key);
    else delete item.attachments;
  }
  if (op.patch.lastChangedBy !== undefined) item.lastChangedBy = op.patch.lastChangedBy;
  if (op.patch.lastChangedAt !== undefined) item.lastChangedAt = op.patch.lastChangedAt;
}

/** The item's `createdAt`/`createdBy`, for copying field by field. */
function createdOf(item) {
  return {
    ...(item.createdAt !== undefined ? { createdAt: item.createdAt } : {}),
    ...(item.createdBy !== undefined ? { createdBy: item.createdBy } : {}),
  };
}

/** The item's `lastChangedBy`/`lastChangedAt`, for copying field by field. */
function stampOf(item) {
  return {
    ...(item.lastChangedBy !== undefined ? { lastChangedBy: item.lastChangedBy } : {}),
    ...(item.lastChangedAt !== undefined ? { lastChangedAt: item.lastChangedAt } : {}),
  };
}

function opHistory(doc, op) {
  if (!op.key) usage('invalid-op', 'history op requires key');
  const item = doc.items.find((i) => i.key === op.key);
  if (!item) usage('invalid-op', 'history op references unknown key', { key: op.key });
  if (isLinkEntry(item)) usage('invalid-op', 'history op cannot target a link', { key: op.key });
  if (!op.entry || typeof op.entry !== 'object') usage('invalid-op', 'history op requires entry');
  if (!Array.isArray(item.history)) item.history = [];
  item.history.push(normalizeHistoryEntry(op.entry));
}

function opMove(doc, op) {
  if (!op.key) usage('invalid-op', 'move op requires key');
  const item = doc.items.find((i) => i.key === op.key);
  if (!item) {
    if (op.placement) runtime('item-not-found', `no item with key '${op.key}'`, { key: op.key });
    usage('invalid-op', 'move op references unknown key', { key: op.key });
  }
  if (op.placement) {
    const { kind, anchor: anchorKey } = op.placement;
    if (kind !== 'before' && kind !== 'after' && kind !== 'into') {
      usage('placement-invalid', 'unknown placement kind', { verb: 'move', kind });
    }
    const anchorEntry = findByKey(doc.items, anchorKey);
    if (!anchorEntry) {
      runtime('item-not-found', `no item with key '${anchorKey}'`, { verb: 'move', key: anchorKey });
    }
    if (kind === 'into') {
      const anchor = itemOf(doc.items, anchorEntry);
      if (item.key === anchor.key) {
        runtime('cycle', 'cannot move item into itself', { verb: 'move', path: _pathOf(doc.items, item), title: item.title, placementKind: kind });
      }
      if (isDescendant(doc.items, anchor, item)) {
        runtime('cycle', 'cannot move item into its own subtree', { verb: 'move', path: _pathOf(doc.items, item), title: item.title, placementKind: kind });
      }
      const idx = doc.items.indexOf(item);
      doc.items.splice(idx, 1);
      item.parentKey = anchor.key;
      insertAtPosition(doc.items, item, anchor.key, 'end');
      return;
    }
    if (anchorEntry.key === item.key) return;
    if (isDescendant(doc.items, anchorEntry, item)) {
      runtime('cycle', 'cannot move item next to its own descendant', { verb: 'move', path: _pathOf(doc.items, item), title: item.title, placementKind: kind });
    }
    const idx = doc.items.indexOf(item);
    doc.items.splice(idx, 1);
    const parentKey = anchorEntry.parentKey ?? null;
    item.parentKey = parentKey;
    const siblings = _childrenOf(doc.items, parentKey);
    const anchorIdx = siblings.findIndex((s) => s.key === anchorEntry.key);
    const position = kind === 'before' ? anchorIdx : anchorIdx + 1;
    insertAtPosition(doc.items, item, parentKey, position);
    return;
  }
  const idx = doc.items.indexOf(item);
  doc.items.splice(idx, 1);
  item.parentKey = op.parentKey ?? null;
  insertAtPosition(doc.items, item, op.parentKey, op.position);
}

/**
 * Apply ops to a clone of the current state without persisting, so a
 * verb can check the projected post-apply state before submitting.
 */
function projectOps(noggin, ops) {
  const doc = { schemaVersion: SCHEMA_VERSION, items: noggin.items.map(cloneEntry) };
  for (const op of ops) applyOp(doc, op);
  return doc;
}

function cloneHistoryEntry(entry) {
  if (entry.kind === 'prerequisites' || entry.kind === 'attachments') {
    return {
      ...entry,
      ...(entry.added ? { added: [...entry.added] } : {}),
      ...(entry.removed ? { removed: [...entry.removed] } : {}),
    };
  }
  return { ...entry };
}

/** Plain mutable copy of an item or link entry. */
function cloneEntry(i) {
  if (isLinkEntry(i)) {
    return { key: i.key, parentKey: i.parentKey ?? null, linkTo: i.linkTo, createdAt: i.createdAt };
  }
  return {
    key: i.key,
    parentKey: i.parentKey ?? null,
    title: i.title,
    ...(typeof i.description === 'string' && i.description ? { description: i.description } : {}),
    status: i.status,
    ...(i.paused ? { paused: true } : {}),
    ...(i.archived ? { archived: true } : {}),
    ...createdOf(i),
    ...stampOf(i),
    history: (i.history || []).map(cloneHistoryEntry),
    ...(Array.isArray(i.after) && i.after.length ? { after: [...i.after] } : {}),
    ...(Array.isArray(i.attachments) && i.attachments.length ? { attachments: cloneAttachments(i.attachments) } : {}),
  };
}

// ── Verbs ────────────────────────────────────────────────────────────────────

/**
 * For providers: run a `transact` plan on a frozen document. Nothing here
 * saves, so whatever can fail in a plan has failed before the provider does.
 */
export function runTransactionPlan(before, plan) {
  const planned = plan(before);
  refusePromise(planned, 'plan');
  const ops = planned && Array.isArray(planned.ops) ? planned.ops : null;
  if (!ops) throw new NogginError('transact plan must return { ops }', { code: 'invalid-op', exitCode: 2 });
  let after = before;
  if (ops.length > 0) {
    const working = applyOps(structuredClone(before), ops);
    if (!documentsEqual(before, working)) after = freezeDocument(working);
  }
  const value = typeof planned.result === 'function' ? planned.result(after) : undefined;
  refusePromise(value, "plan's result");
  return { value, before, after, changes: diffDocuments(before, after) };
}

/** One could still fail after the change is saved. */
function refusePromise(value, what) {
  if (typeof value?.then !== 'function') return;
  Promise.resolve(value).catch(() => {});
  throw new NogginError(`a transact ${what} can't be a promise`, { code: 'invalid-op', exitCode: 2 });
}

/**
 * Runs tasks one at a time, in order. A task whose `signal` is aborted while
 * it's still waiting never runs: it fails at once with the signal's reason, and
 * doesn't hold up the ones after it. `idle()` resolves when nothing's left.
 */
export function createQueue() {
  let last = Promise.resolve();
  return {
    run(task, signal) {
      const before = last;
      const result = (async () => {
        await unlessAborted(before, signal);
        return task();
      })();
      last = before.then(() => result).then(() => {}, () => {});
      return result;
    },
    idle: () => last,
  };
}

function unlessAborted(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop);
    if (signal.aborted) stop();
    promise.then(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    });
  });
}

/**
 * The single verb implementation, shared by every provider. Each verb
 * runs inside `noggin.transact(plan)` so reads, invariant checks, and
 * `AtomicOp[]` compilation execute atomically on the locked document,
 * returning a `CurrentTreeView` (or a `DeleteResult` for delete).
 *
 * Verb behavior contracts — done appends a close note; --force vs
 * --close-all close semantics; cycle protection on move; etc. —
 * live here. Providers do not implement verbs.
 */
export const verbs = {
  add: verbAdd,
  move: verbMove,
  done: verbDone,
  edit: verbEdit,
  show: verbShow,
  note: verbNote,
  delete: verbDelete,
  restore: verbRestore,
  copy: verbCopy,
  link: verbLink,
  setTitle: verbSetTitle,
  setInstructions: verbSetInstructions,
  setSkill: verbSetSkill,
  deleteSkill: verbDeleteSkill,
  archiveCollaborator: verbArchiveCollaborator,
  setCollaboratorAppearance: verbSetCollaboratorAppearance,
};

/**
 * @public
 * Attach bound verb methods (`add`, `move`, `done`, ...) onto a
 * `NogginStore`-shaped object. Each method just forwards to the
 * matching `verbs.*(noggin, opts)` free function with `this` as the
 * noggin, so the resulting object satisfies the wider `Noggin`
 * interface. Their second argument, `{ signal }`, can stop the change.
 *
 * Providers call this from their constructors. It's idempotent — the
 * methods are own-properties, so re-attaching is safe.
 */
export function bindNogginVerbs(noggin) {
  for (const verb of Object.keys(verbs)) {
    if (verb === 'copy') continue; // It takes two noggins.
    noggin[verb] = (opts, { signal } = {}) =>
      verbs[verb](noggin, opts, signal ? { ...noggin._verbCtx, signal } : noggin._verbCtx);
  }
  return noggin;
}

/**
 * Execute an atomic read-plan-apply transaction on `noggin` and notify
 * `ctx.onTransaction` (when supplied) with the exact locked pre/post
 * transaction snapshots and diff.
 */
async function runTransaction(noggin, ctx, plan) {
  const tx = await noggin.transact(plan, { signal: ctx?.signal });
  if (ctx && typeof ctx.onTransaction === 'function') {
    try { ctx.onTransaction(tx); } catch { /* observer error doesn't fail committed verb */ }
  }
  return tx.value;
}

/** Resolve a verb's required `key` option against a document snapshot. */
function requiredTarget(doc, opts, verb) {
  if (opts.key === undefined || opts.key === null || opts.key === '') {
    usage('key-required', 'key required', { verb });
  }
  return resolveKey(doc, opts.key, verb);
}

/** Refuse a title that spans lines (`invalid-title`). */
function requireOneLineTitle(title, verb) {
  if (LINE_BREAK.test(title)) usage('invalid-title', 'title must be one line', { verb });
}

const ADD_ITEM_FIELDS = ['title', 'description', 'ref', 'status', 'paused', 'notes', 'attachments', 'prerequisites', 'children'];

function dedupeAddedAttachments(parsed) {
  const out = [];
  for (const incoming of parsed) {
    const idx = out.findIndex((a) => a.target === incoming.target);
    const entry = incoming.label !== undefined ? { target: incoming.target, label: incoming.label } : { target: incoming.target };
    if (idx === -1) out.push(entry);
    else if (incoming.hasLabel) out[idx] = entry;
  }
  return out;
}

function normalizeAddNode(raw, { allowUndefinedTitle, seenRefs }) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    usage('option-misused', 'each item in add must be an object', { verb: 'add', option: 'items' });
  }
  if (raw.title === undefined) {
    if (!allowUndefinedTitle) usage('title-required', 'title required', { verb: 'add' });
  } else if (typeof raw.title !== 'string') {
    usage('option-misused', 'title must be a string', { verb: 'add', option: 'title' });
  }
  const title = raw.title === undefined ? '' : raw.title;
  requireOneLineTitle(title, 'add');

  const description = raw.description !== undefined
    ? normalizeDescription(raw.description, 'option-misused', { verb: 'add', option: 'description' })
    : undefined;

  let ref;
  if (raw.ref !== undefined) {
    if (typeof raw.ref !== 'string' || !BATCH_REF_PATTERN.test(raw.ref)) {
      usage('option-misused', "ref must start with '%' followed by letters, digits, '-' or '_'", { verb: 'add', option: 'ref' });
    }
    if (seenRefs.has(raw.ref)) {
      usage('option-misused', `duplicate ref '${raw.ref}' in add batch`, { verb: 'add', option: 'ref' });
    }
    seenRefs.add(raw.ref);
    ref = raw.ref;
  }

  const status = raw.status ?? 'pending';
  if (!STATUSES.includes(status)) {
    usage('option-misused', 'status must be draft, pending, in_progress, or done', { verb: 'add', option: 'status' });
  }

  let paused = false;
  if (raw.paused !== undefined) {
    if (typeof raw.paused !== 'boolean') {
      usage('option-misused', 'paused must be a boolean', { verb: 'add', option: 'paused' });
    }
    if (raw.paused && status === 'done') {
      usage('option-misused', 'a done item cannot be paused', { verb: 'add', option: 'paused' });
    }
    paused = raw.paused;
  }

  const notes = [];
  if (raw.notes !== undefined) {
    if (!Array.isArray(raw.notes) || !raw.notes.every((t) => typeof t === 'string')) {
      usage('option-misused', 'notes must be a list of strings', { verb: 'add', option: 'notes' });
    }
    for (const text of raw.notes) {
      if (!text.trim()) usage('text-required', 'note text required', { verb: 'add' });
      notes.push(text);
    }
  }

  const attachments = raw.attachments !== undefined
    ? dedupeAddedAttachments(addAttachmentsOption(raw.attachments, 'add', 'attachments'))
    : [];

  const prerequisites = [];
  if (raw.prerequisites !== undefined) {
    if (!Array.isArray(raw.prerequisites) || !raw.prerequisites.every((k) => typeof k === 'string' && k)) {
      usage('option-misused', 'prerequisites must be a list of keys or %refs', { verb: 'add', option: 'prerequisites' });
    }
    for (const k of raw.prerequisites) {
      if (k.startsWith('%') && !BATCH_REF_PATTERN.test(k)) {
        usage('option-misused', "batch ref must start with '%' followed by letters, digits, '-' or '_'", { verb: 'add', option: 'prerequisites' });
      }
      prerequisites.push(k);
    }
  }

  let children = [];
  if (raw.children !== undefined) {
    if (!Array.isArray(raw.children)) {
      usage('option-misused', 'children must be an array of items', { verb: 'add', option: 'children' });
    }
    children = raw.children.map((c) => normalizeAddNode(c, { allowUndefinedTitle: false, seenRefs }));
  }

  return { title, description, ref, status, paused, notes, attachments, prerequisites, children };
}

function countOpenSpecDescendants(spec) {
  let count = 0;
  for (const child of spec.children) {
    if (child.status !== 'done') count++;
    count += countOpenSpecDescendants(child);
  }
  return count;
}

/** add: capture one or more items (optionally nested subtrees with rich fields); by default at the end of the top level. */
async function verbAdd(noggin, opts = {}, ctx) {
  const by = requireBy(opts, 'add');
  const seenRefs = new Set();
  let rootSpecs;
  if (opts.items !== undefined) {
    for (const field of ADD_ITEM_FIELDS) {
      if (opts[field] !== undefined) {
        usage('option-misused', 'items cannot be combined with top-level item fields', { verb: 'add', option: 'items' });
      }
    }
    if (!Array.isArray(opts.items) || opts.items.length === 0) {
      usage('option-misused', 'items must be a non-empty array of items', { verb: 'add', option: 'items' });
    }
    rootSpecs = opts.items.map((item) => normalizeAddNode(item, { allowUndefinedTitle: false, seenRefs }));
  } else {
    // Title is allowed to be empty on a single placeholder item — in-process
    // callers commonly create a placeholder item that gets renamed via
    // subsequent edits (e.g. an outliner UI showing an empty input). CLI and
    // MCP dispatchers refuse empty titles for ergonomics; the engine doesn't.
    rootSpecs = [normalizeAddNode({
      title: opts.title,
      description: opts.description,
      ref: opts.ref,
      status: opts.status,
      paused: opts.paused,
      notes: opts.notes,
      attachments: opts.attachments,
      prerequisites: opts.prerequisites,
      children: opts.children,
    }, { allowUndefinedTitle: true, seenRefs })];
  }

  return runTransaction(noggin, ctx, (doc) => {
    const placement = resolvePlacement(doc, opts.placement, 'add');
    const rootParentKey = placement ? placementToTarget(doc, placement).parentKey : null;
    const at = nowIso(ctx);

    // Pass 1: allocate keys in pre-order and map %refs -> keys.
    const entries = [];
    const rootEntries = [];
    const addedKeys = [];
    const refToKey = new Map();
    const refs = {};

    const allocate = (spec, parentKey, isRoot, rootIndex) => {
      const key = newKey(ctx);
      addedKeys.push(key);
      if (spec.ref) {
        refToKey.set(spec.ref, key);
        refs[spec.ref] = key;
      }
      const entry = { spec, key, parentKey, isRoot, rootIndex, after: [] };
      entries.push(entry);
      if (isRoot) rootEntries.push(entry);
      for (const child of spec.children) allocate(child, key, false, -1);
    };
    rootSpecs.forEach((spec, idx) => allocate(spec, rootParentKey, true, idx));

    // Pass 2: resolve prerequisites (existing keys or batch %refs).
    for (const entry of entries) {
      const seen = new Set();
      for (const rawPre of entry.spec.prerequisites) {
        let preKey;
        if (rawPre.startsWith('%')) {
          preKey = refToKey.get(rawPre);
          if (!preKey) {
            runtime('item-not-found', `no item with ref '${rawPre}' in add batch`, { verb: 'add', key: rawPre });
          }
        } else {
          preKey = resolveItemKey(doc, rawPre, 'add').key;
        }
        if (preKey === entry.key) {
          runtime('cycle', 'prerequisites cannot form a loop', {
            verb: 'add',
            title: entry.spec.title,
            prerequisite: true,
            prerequisiteTitle: entry.spec.title,
          });
        }
        if (!seen.has(preKey)) {
          seen.add(preKey);
          entry.after.push(preKey);
        }
      }
    }

    // Pass 3: prerequisite cycle check across existing doc + batch.
    const afterMap = new Map();
    const metaByKey = new Map();
    for (const it of doc.items) {
      if (!isLinkEntry(it)) {
        afterMap.set(it.key, afterKeysOf(it));
        metaByKey.set(it.key, { key: it.key, title: it.title, status: it.status, existing: it });
      }
    }
    for (const entry of entries) {
      afterMap.set(entry.key, entry.after);
      metaByKey.set(entry.key, { key: entry.key, title: entry.spec.title, status: entry.spec.status, existing: null });
    }
    const reaches = (startKey, targetKey) => {
      const visited = new Set();
      const stack = [...(afterMap.get(startKey) ?? [])];
      while (stack.length > 0) {
        const k = stack.pop();
        if (k === targetKey) return true;
        if (visited.has(k)) continue;
        visited.add(k);
        const next = afterMap.get(k);
        if (next) for (const n of next) stack.push(n);
      }
      return false;
    };
    for (const entry of entries) {
      for (const preKey of entry.after) {
        if (reaches(preKey, entry.key)) {
          runtime('cycle', 'prerequisites cannot form a loop', {
            verb: 'add',
            title: entry.spec.title,
            prerequisite: true,
            prerequisiteTitle: metaByKey.get(preKey)?.title,
          });
        }
      }
    }

    // Pass 4: done-item invariants (no open descendants or open prerequisites).
    for (const entry of entries) {
      if (entry.spec.status !== 'done') continue;
      const openDesc = countOpenSpecDescendants(entry.spec);
      if (openDesc > 0) {
        runtime('open-descendants', 'item has open descendants', {
          verb: 'add',
          title: entry.spec.title,
          openCount: openDesc,
        });
      }
      const openPres = entry.after
        .map((k) => metaByKey.get(k))
        .filter((p) => p && p.status !== 'done');
      if (openPres.length > 0) {
        runtime('open-prerequisites', 'item has open prerequisites', {
          verb: 'add',
          title: entry.spec.title,
          openCount: openPres.length,
          prerequisites: openPres.map((p) => ({
            key: p.key,
            path: p.existing ? _pathOf(doc.items, p.existing) : null,
            title: p.title,
          })),
        });
      }
    }

    // Pass 5: compile AtomicOp[] in pre-order.
    const ops = [];
    for (const entry of entries) {
      const { spec } = entry;
      const history = [{ timestamp: at, by, kind: 'created' }];
      if (spec.status === 'in_progress' || spec.status === 'done') {
        history.push({ timestamp: at, by, kind: 'status', to: spec.status });
      }
      if (spec.paused) {
        history.push({ timestamp: at, by, kind: 'paused', paused: true });
      }
      for (const text of spec.notes) {
        history.push({ timestamp: at, by, kind: 'note', text });
      }
      const item = {
        key: entry.key,
        parentKey: entry.parentKey,
        title: spec.title,
        ...(spec.description !== undefined ? { description: spec.description } : {}),
        status: spec.status,
        ...(spec.paused ? { paused: true } : {}),
        createdAt: at,
        createdBy: by,
        lastChangedBy: by,
        lastChangedAt: at,
        history,
        ...(entry.after.length ? { after: entry.after } : {}),
        ...(spec.attachments.length ? { attachments: spec.attachments } : {}),
      };
      if (entry.isRoot) {
        if (entry.rootIndex === 0) {
          ops.push(placement
            ? { type: 'add', item, placement: { kind: placement.kind, anchor: placement.anchor.key } }
            : { type: 'add', item, parentKey: null, position: 'end' });
        } else {
          ops.push({ type: 'add', item, placement: { kind: 'after', anchor: rootEntries[entry.rootIndex - 1].key } });
        }
      } else {
        ops.push({ type: 'add', item, parentKey: entry.parentKey, position: 'end' });
      }
    }
    ops.push(recordCollaboratorOp(by, at, opts, { key: rootEntries[0].key, kind: 'write', at }));

    const hasRefs = refToKey.size > 0;
    const rootKeys = rootEntries.map((r) => r.key);
    return {
      ops,
      result: (after) => ({
        ...buildAddView(after, rootKeys),
        addedKeys,
        ...(hasRefs ? { refs } : {}),
      }),
    };
  });
}

/** move: relocate an item. Required placement; cycle-checked. */
async function verbMove(noggin, opts = {}, ctx) {
  const by = requireBy(opts, 'move');
  if (!opts.placement) usage('placement-missing', 'move requires a placement', { verb: 'move' });
  return runTransaction(noggin, ctx, (doc) => {
    const target = requiredTarget(doc, opts, 'move');
    const placement = resolvePlacement(doc, opts.placement, 'move');
    const { kind } = placement;

    const ops = [{ type: 'move', key: target.key, placement: { kind, anchor: placement.anchor.key } }];
    const projected = projectOps(doc, ops).items;
    assertNoLinkLoop(projected, 'move');

    // Stamp the moved item if it actually moved. Links aren't stamped,
    // and siblings whose position shifts aren't either.
    const fromParent = target.parentKey ?? null;
    const fromIndex = _childrenOf(doc.items, fromParent).findIndex((s) => s.key === target.key);
    const movedEntry = findByKey(projected, target.key);
    const toParent = movedEntry ? (movedEntry.parentKey ?? null) : fromParent;
    const toIndex = _childrenOf(projected, toParent).findIndex((s) => s.key === target.key);
    const moved = toParent !== fromParent || toIndex !== fromIndex;
    const at = nowIso(ctx);
    const moveOps = moved && !isLinkEntry(target)
      ? withStamps([
        ...ops,
        {
          type: 'history',
          key: target.key,
          entry: {
            timestamp: at,
            by,
            kind: 'moved',
            fromParentKey: fromParent,
            toParentKey: toParent,
            fromPosition: fromIndex + 1,
            toPosition: toIndex + 1,
          },
        },
      ], by, at)
      : ops;
    const attentionItem = isLinkEntry(target) ? itemOf(doc.items, target) : target;
    return {
      ops: [...moveOps, recordCollaboratorOp(by, at, opts, { key: attentionItem.key, kind: 'write', at })],
      result: (after) => buildView(after, findByKey(after.items, target.key), {}),
    };
  });
}

/**
 * Resolve a key to the item it names. A key that names a link resolves
 * to the item the link stands for. Used by verbs that act on the item
 * itself (done, edit, note, link, prerequisites) rather than on its placement.
 */
function resolveItemKey(doc, key, verb) {
  return itemOf(doc.items, resolveKey(doc, key, verb));
}

/** Read an `edit` prerequisites option: absent, or a list of keys. */
function prerequisiteKeysOption(value, name) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((k) => typeof k === 'string' && k)) {
    usage('option-misused', `${name} must be a list of keys`, { verb: 'edit', option: name });
  }
  return value;
}

/** done: close the target (appends a status history entry). Idempotent. */
async function verbDone(noggin, opts = {}, ctx) {
  const by = requireBy(opts, 'done');
  return runTransaction(noggin, ctx, (doc) => {
    const target = itemOf(doc.items, requiredTarget(doc, opts, 'done'));
    const at = nowIso(ctx);
    return {
      ops: [
        ...withStamps(buildCloseOps(doc, target, opts, 'done', at, by), by, at),
        recordCollaboratorOp(by, at, opts, { key: target.key, kind: 'write', at }),
      ],
      result: (after) => buildView(after, findByKey(after.items, target.key), {}),
    };
  });
}

/** Read an attachments option (`addAttachments` on `edit`, or `attachments` on `add`). */
function addAttachmentsOption(value, verb = 'edit', option = 'addAttachments') {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    usage('option-misused', `${option} must be a list of targets or attachments`, { verb, option });
  }
  return value.map((entry) => {
    if (typeof entry === 'string') {
      const normalized = normalizeAttachment({ target: entry }, 'option-misused', { verb, option });
      return { ...normalized, hasLabel: false };
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      usage('option-misused', `${option} entries must be strings or { target, label? } objects`, { verb, option });
    }
    const normalized = normalizeAttachment(entry, 'option-misused', { verb, option });
    return { ...normalized, hasLabel: Object.prototype.hasOwnProperty.call(entry, 'label') && entry.label !== undefined };
  });
}

/** Read an `edit` `removeAttachments` option: absent, or a list of target strings. */
function removeAttachmentsOption(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((t) => typeof t === 'string' && t.trim() !== '')) {
    usage('option-misused', 'removeAttachments must be a list of non-empty target strings', { verb: 'edit', option: 'removeAttachments' });
  }
  return value.map((t) => t.trim());
}

/** edit: idempotent mutation of status, pause, archive, title, description, prerequisites, and/or attachments. */
async function verbEdit(noggin, opts = {}, ctx) {
  const by = requireBy(opts, 'edit');
  const hasStatus = opts.status !== undefined;
  if (hasStatus && !STATUSES.includes(opts.status)) {
    usage('option-misused', 'status must be draft, pending, in_progress, or done', { verb: 'edit', option: 'status' });
  }
  const hasPaused = typeof opts.paused === 'boolean';
  const hasArchived = typeof opts.archived === 'boolean';
  const rawTitle = opts.title;
  const hasTitle = typeof rawTitle === 'string' && rawTitle.trim() !== '';
  if (hasTitle) requireOneLineTitle(rawTitle.trim(), 'edit');
  const hasDescription = opts.description !== undefined;
  const nextDescription = hasDescription
    ? normalizeDescription(opts.description, 'option-misused', { verb: 'edit', option: 'description' })
    : undefined;
  const addKeys = prerequisiteKeysOption(opts.addPrerequisites, 'addPrerequisites');
  const removeKeysOpt = prerequisiteKeysOption(opts.removePrerequisites, 'removePrerequisites');
  const hasPrerequisites = addKeys.length > 0 || removeKeysOpt.length > 0;
  const addAttsOpt = addAttachmentsOption(opts.addAttachments);
  const removeAttsOpt = removeAttachmentsOption(opts.removeAttachments);
  const hasAttachments = addAttsOpt.length > 0 || removeAttsOpt.length > 0;
  if (!hasStatus && !hasPaused && !hasArchived && !hasTitle && !hasDescription && !hasPrerequisites && !hasAttachments) {
    usage('nothing-to-edit', 'edit requires at least one of status, paused, archived, title, description, prerequisites, attachments', { verb: 'edit' });
  }
  const closing = opts.status === 'done';
  const archiving = opts.archived === true;
  if (!closing && !archiving && opts.force === true) {
    usage('option-misused', 'force option only applies when closing or archiving an item', { verb: 'edit' });
  }
  if (!closing && opts.closeAll === true) {
    usage('option-misused', 'close-all option only applies when closing an item', { verb: 'edit' });
  }
  if (!hasArchived && opts.subtree === true) {
    usage('option-misused', 'subtree option only applies when archiving or unarchiving an item', { verb: 'edit' });
  }
  if (closing && opts.paused === true) {
    usage('option-misused', 'a done item cannot be paused', { verb: 'edit', option: 'paused' });
  }

  return runTransaction(noggin, ctx, (doc) => {
    const target = itemOf(doc.items, requiredTarget(doc, opts, 'edit'));
    const ops = [];
    const at = nowIso(ctx);
    const pushHistory = (entry) => ops.push({ type: 'history', key: target.key, entry: { timestamp: at, by, ...entry } });

    // Prerequisite changes go first so a close in the same edit checks
    // the new list.
    let afterKeys = afterKeysOf(target);
    if (hasPrerequisites) {
      const removeKeys = new Set(removeKeysOpt.map((k) => resolveItemKey(doc, k, 'edit').key));
      const next = afterKeys.filter((k) => !removeKeys.has(k));
      for (const k of addKeys) {
        const pre = resolveItemKey(doc, k, 'edit');
        if (pre.key === target.key || waitsOn(doc.items, pre.key, target.key)) {
          runtime('cycle', 'prerequisites cannot form a loop', {
            verb: 'edit',
            path: _pathOf(doc.items, target),
            title: target.title,
            prerequisite: true,
            prerequisitePath: _pathOf(doc.items, pre),
            prerequisiteTitle: pre.title,
          });
        }
        if (!next.includes(pre.key)) next.push(pre.key);
      }
      if (next.length !== afterKeys.length || next.some((k, i) => k !== afterKeys[i])) {
        const prevSet = new Set(afterKeys);
        const nextSet = new Set(next);
        const added = next.filter((k) => !prevSet.has(k));
        const removed = afterKeys.filter((k) => !nextSet.has(k));
        ops.push({ type: 'set', key: target.key, patch: { after: next } });
        pushHistory({
          kind: 'prerequisites',
          ...(added.length ? { added } : {}),
          ...(removed.length ? { removed } : {}),
        });
      }
      afterKeys = next;
    }

    if (hasAttachments) {
      const prev = attachmentsOf(target);
      const removeSet = new Set(removeAttsOpt);
      const next = cloneAttachments(prev).filter((a) => !removeSet.has(a.target));
      for (const incoming of addAttsOpt) {
        const idx = next.findIndex((a) => a.target === incoming.target);
        if (idx === -1) {
          next.push(incoming.label !== undefined ? { target: incoming.target, label: incoming.label } : { target: incoming.target });
        } else if (incoming.hasLabel) {
          next[idx] = incoming.label !== undefined ? { target: incoming.target, label: incoming.label } : { target: incoming.target };
        }
      }
      if (!attachmentsEqual(prev, next)) {
        const prevTargets = new Set(prev.map((a) => a.target));
        const nextTargets = new Set(next.map((a) => a.target));
        const added = next.filter((a) => !prevTargets.has(a.target)).map((a) => a.target);
        const removed = prev.filter((a) => !nextTargets.has(a.target)).map((a) => a.target);
        ops.push({ type: 'set', key: target.key, patch: { attachments: next } });
        pushHistory({
          kind: 'attachments',
          ...(added.length ? { added } : {}),
          ...(removed.length ? { removed } : {}),
        });
      }
    }

    // Status, pause, and title changes each append structured history entries.
    if (closing) {
      ops.push(...buildCloseOps(doc, target, opts, 'edit', at, by, afterKeys));
    } else if (hasStatus && opts.status !== target.status) {
      ops.push({ type: 'set', key: target.key, patch: { status: opts.status } });
      pushHistory({ kind: 'status', from: target.status, to: opts.status });
    }

    if (hasPaused && !closing) {
      if (opts.paused && !target.paused) {
        if (!hasStatus && isDone(target)) {
          usage('option-misused', 'a done item cannot be paused', { verb: 'edit', option: 'paused', path: _pathOf(doc.items, target), title: target.title });
        }
        ops.push({ type: 'set', key: target.key, patch: { paused: true } });
        pushHistory({ kind: 'paused', paused: true });
      } else if (!opts.paused && target.paused) {
        ops.push({ type: 'set', key: target.key, patch: { paused: false } });
        pushHistory({ kind: 'paused', paused: false });
      }
    }

    if (hasArchived) {
      if (opts.archived) {
        const unarchived = collectDescendants(doc.items, target).filter((d) => !isLinkEntry(d) && !isArchived(d));
        if (unarchived.length > 0 && opts.subtree !== true && opts.force !== true) {
          runtime('unarchived-descendants', 'item has unarchived descendants', {
            verb: 'edit',
            path: _pathOf(doc.items, target),
            title: target.title,
            unarchivedCount: unarchived.length,
          });
        }
        if (opts.subtree === true) {
          for (const d of unarchived) {
            ops.push({ type: 'set', key: d.key, patch: { archived: true } });
            ops.push({ type: 'history', key: d.key, entry: { timestamp: at, by, kind: 'archived', archived: true } });
          }
        }
        if (!target.archived) {
          ops.push({ type: 'set', key: target.key, patch: { archived: true } });
          pushHistory({ kind: 'archived', archived: true });
        }
      } else {
        if (opts.subtree === true) {
          const archivedKids = collectDescendants(doc.items, target).filter((d) => !isLinkEntry(d) && isArchived(d));
          for (const d of archivedKids) {
            ops.push({ type: 'set', key: d.key, patch: { archived: false } });
            ops.push({ type: 'history', key: d.key, entry: { timestamp: at, by, kind: 'archived', archived: false } });
          }
        }
        if (target.archived) {
          ops.push({ type: 'set', key: target.key, patch: { archived: false } });
          pushHistory({ kind: 'archived', archived: false });
        }
      }
    }

    if (hasTitle) {
      const next = rawTitle.toString().trim();
      if (target.title !== next) {
        ops.push({ type: 'set', key: target.key, patch: { title: next } });
        pushHistory({ kind: 'renamed', from: target.title, to: next });
      }
    }

    if (hasDescription) {
      const prevDesc = target.description ?? undefined;
      if (prevDesc !== nextDescription) {
        ops.push({ type: 'set', key: target.key, patch: { description: nextDescription ?? '' } });
        pushHistory({ kind: 'description' });
      }
    }

    const finalOps = ops.length > 0 ? withStamps(ops, by, at) : [];
    return {
      ops: [...finalOps, recordCollaboratorOp(by, at, opts, { key: target.key, kind: 'write', at })],
      result: (after) => buildView(after, findByKey(after.items, target.key), {}),
    };
  });
}

/** Minimum interval between collaborator `lastSeenAt` writes on read-only `show` calls.
 *  Strictly below the UI's 5 s `active` presence tier so continuous reading stays green
 *  while rapid read bursts don't rewrite the file or storm peer watchers. */
const SHOW_PRESENCE_THROTTLE_MS = 3_000;

function stateFilterOption(value, name) {
  if (value === undefined) return null;
  if (!Array.isArray(value) || !value.every((s) => typeof s === 'string' && ITEM_STATES.includes(s))) {
    usage('option-misused', `${name} must be a list of states (${ITEM_STATES.join(', ')})`, { verb: 'show', option: name });
  }
  return new Set(value);
}

function filterViewByState(view, includeSet, excludeSet) {
  if (!view || (!includeSet && (!excludeSet || excludeSet.size === 0))) return view;
  const matches = (node) => {
    const s = itemStateOf(node);
    if (includeSet && !includeSet.has(s)) return false;
    if (excludeSet && excludeSet.has(s)) return false;
    return true;
  };
  const walk = (nodes) => {
    const out = [];
    for (const node of nodes) {
      const hasChildren = Array.isArray(node.children);
      const children = hasChildren ? walk(node.children) : undefined;
      const keepSelf = (view.targetKey !== null && node.key === view.targetKey) || matches(node);
      if (keepSelf || (children && children.length > 0)) {
        out.push(hasChildren ? { ...node, children } : node);
      }
    }
    return out;
  };
  return { ...view, items: walk(view.items) };
}

/** show: view of one item in context, or of the whole tree.
 *  Reads fresh locked state on writable stores (without rewriting the file unless
 *  collaborator presence needs registration, rename, attention change, or a throttled heartbeat). */
async function verbShow(noggin, opts = {}, ctx) {
  const by = typeof opts.by === 'string' ? opts.by.trim() : '';
  const hasKey = opts.key !== undefined && opts.key !== null && opts.key !== '';
  const includeStates = stateFilterOption(opts.includeStates, 'includeStates');
  const excludeStates = stateFilterOption(opts.excludeStates, 'excludeStates');
  const viewOpts = {
    includeChildren: opts.includeChildren !== false,
    withSiblings: opts.withSiblings === true,
    withDescendants: opts.withDescendants === true,
  };
  const shape = (view) => filterViewByState(view, includeStates, excludeStates);
  if (noggin.readOnly) {
    const snap = nogginSnapshot(noggin);
    if (!hasKey) return shape(buildTreeView(snap));
    return shape(buildView(snap, resolveKey(snap, opts.key, 'show'), viewOpts));
  }
  return runTransaction(noggin, ctx, (doc) => {
    const resolvedEntry = hasKey ? resolveKey(doc, opts.key, 'show') : null;
    const resolvedKey = resolvedEntry ? resolvedEntry.key : null;
    const targetItemKey = resolvedEntry ? itemOf(doc.items, resolvedEntry).key : null;
    const ops = [];
    if (by) {
      const at = nowIso(ctx);
      const existing = Array.isArray(doc.collaborators)
        ? doc.collaborators.find((c) => c.id === by)
        : undefined;
      const cleanedName = cleanCollaboratorName(opts.byName);
      const cleanedWorkspace = cleanCollaboratorName(opts.byWorkspace);
      const cleanedBranch = cleanCollaboratorName(opts.byBranch);
      const hasWorktree = typeof opts.byWorktree === 'boolean';
      const nextAttention = targetItemKey ? { key: targetItemKey, kind: 'read', at } : undefined;
      const attentionChanged = Boolean(nextAttention)
        && (existing?.attention?.key !== nextAttention.key || existing?.attention?.kind !== nextAttention.kind);
      const envChanged = (Boolean(cleanedWorkspace) && existing?.workspace !== cleanedWorkspace)
        || (hasWorktree && Boolean(existing?.worktree) !== opts.byWorktree)
        || (Boolean(cleanedBranch) && existing?.branch !== cleanedBranch);
      const lastSeenMs = existing ? Date.parse(existing.lastSeenAt) : NaN;
      const nowMs = Date.parse(at);
      const needsWrite = !existing
        || Boolean(existing.archived)
        || (Boolean(cleanedName) && existing.name !== cleanedName)
        || envChanged
        || attentionChanged
        || !Number.isFinite(lastSeenMs)
        || (nowMs - lastSeenMs) >= SHOW_PRESENCE_THROTTLE_MS;
      if (needsWrite) ops.push(recordCollaboratorOp(by, at, opts, nextAttention));
    }
    return {
      ops,
      result: (after) => shape(
        resolvedKey === null
          ? buildTreeView(after)
          : buildView(after, findByKey(after.items, resolvedKey), viewOpts),
      ),
    };
  });
}

/** note: append a timestamped note entry to an item's history. */
async function verbNote(noggin, opts = {}, ctx) {
  const by = requireBy(opts, 'note');
  const text = (opts.text || '').toString().trim();
  if (!text) usage('text-required', 'note text required', { verb: 'note' });
  return runTransaction(noggin, ctx, (doc) => {
    const target = itemOf(doc.items, requiredTarget(doc, opts, 'note'));
    const at = nowIso(ctx);
    return {
      ops: [
        ...withStamps([{
          type: 'history',
          key: target.key,
          entry: { timestamp: at, by, kind: 'note', text },
        }], by, at),
        recordCollaboratorOp(by, at, opts, { key: target.key, kind: 'write', at }),
      ],
      result: (after) => buildView(after, findByKey(after.items, target.key), {}),
    };
  });
}

/**
 * setTitle: set or clear this noggin's optional single-line title.
 * Takes no `by`: document metadata carries no attribution.
 * Empty or whitespace-only text removes the title.
 */
async function verbSetTitle(noggin, opts = {}, ctx) {
  if (typeof opts.title !== 'string') usage('title-required', 'title text required', { verb: 'setTitle' });
  const trimmed = opts.title.trim();
  requireOneLineTitle(trimmed, 'setTitle');
  return runTransaction(noggin, ctx, () => ({
    ops: [{ type: 'setTitle', title: trimmed }],
    result: (after) => ({ title: after.title || '' }),
  }));
}

/**
 * setInstructions: replace the noggin's instructions, or append a
 * paragraph to them. Takes no `by`: instructions carry no attribution.
 * Replacing with empty text removes them.
 */
async function verbSetInstructions(noggin, opts = {}, ctx) {
  if (typeof opts.text !== 'string') usage('text-required', 'instructions text required', { verb: 'setInstructions' });
  if (opts.append && !opts.text.trim()) {
    usage('text-required', 'instructions text required', { verb: 'setInstructions' });
  }
  return runTransaction(noggin, ctx, (doc) => {
    let text = opts.text;
    if (opts.append) {
      const current = (doc.instructions || '').replace(/\s+$/, '');
      text = current ? `${current}\n\n${text}` : text;
    } else if (!text.trim()) {
      text = '';
    }
    return {
      ops: [{ type: 'setInstructions', text }],
      result: (after) => ({ instructions: after.instructions || '' }),
    };
  });
}

/**
 * setSkill: create, update, or rename a custom skill in `doc.skills`.
 * Takes no `by`: document-level skills carry no attribution.
 */
async function verbSetSkill(noggin, opts = {}, ctx) {
  const skill = normalizeSkillEntry(
    { name: opts.name, description: opts.description, scope: opts.scope, appliesTo: opts.appliesTo, body: opts.body },
    'invalid-skill',
    { verb: 'setSkill' },
    { defaultScope: 'noggin' },
  );
  let renameFrom;
  if (opts.renameFrom !== undefined) {
    if (typeof opts.renameFrom !== 'string' || !opts.renameFrom.trim()) {
      usage('invalid-skill', 'renameFrom must be a non-empty string when provided', { verb: 'setSkill' });
    }
    renameFrom = opts.renameFrom.trim();
  }
  return runTransaction(noggin, ctx, () => ({
    ops: [{ type: 'setSkill', skill, ...(renameFrom ? { renameFrom } : {}) }],
    result: (after) => ({ skill, skills: cloneSkills(after.skills) }),
  }));
}

/**
 * deleteSkill: remove a custom skill from `doc.skills` by name (case-insensitive).
 * Takes no `by`: document-level skills carry no attribution.
 */
async function verbDeleteSkill(noggin, opts = {}, ctx) {
  const name = typeof opts.name === 'string' ? opts.name.trim() : '';
  if (!name) usage('invalid-skill', 'skill name required', { verb: 'deleteSkill' });
  return runTransaction(noggin, ctx, (doc) => {
    const needle = name.toLowerCase();
    const existing = (doc.skills || []).find((s) => s.name.toLowerCase() === needle);
    if (!existing) {
      runtime('skill-not-found', `no skill named '${name}'`, { verb: 'deleteSkill', name });
    }
    return {
      ops: [{ type: 'deleteSkill', name: existing.name }],
      result: (after) => ({ deleted: existing.name, skills: cloneSkills(after.skills) }),
    };
  });
}

/**
 * archiveCollaborator: set or clear `archived` on a collaborator record in
 * `doc.collaborators` by id. Defaults to `archived: true`; pass `archived: false`
 * to restore. Takes no `by`: housekeeping does not record a collaborator.
 * Idempotent: targeting an absent id or one already in the requested state is a
 * no-op returning `{ id, archived, changed: false }`.
 */
async function verbArchiveCollaborator(noggin, opts = {}, ctx) {
  const id = typeof opts.id === 'string' ? opts.id.trim() : '';
  if (!id) usage('id-required', 'collaborator id required', { verb: 'archiveCollaborator' });
  if (opts.archived !== undefined && typeof opts.archived !== 'boolean') {
    usage('invalid-option', 'archived must be a boolean', { verb: 'archiveCollaborator' });
  }
  const archived = opts.archived ?? true;
  return runTransaction(noggin, ctx, (doc) => {
    const existing = Array.isArray(doc.collaborators)
      ? doc.collaborators.find((c) => c.id === id)
      : undefined;
    if (!existing || Boolean(existing.archived) === archived) {
      return { ops: [], result: () => ({ id, archived, changed: false }) };
    }
    return {
      ops: [{ type: 'archiveCollaborator', id, archived }],
      result: () => ({ id, archived, changed: true }),
    };
  });
}

/**
 * setCollaboratorAppearance: set or reset a collaborator's palette `color`
 * slot (`0..5`, `null` for neutral, or `'default'` for automatic assignment)
 * and/or semantic `icon` (`COLLABORATOR_ICONS` entry, or `null` to restore
 * the harness default). Takes no `by`: appearance customization does not
 * record a collaborator or bump `lastSeenAt`.
 */
async function verbSetCollaboratorAppearance(noggin, opts = {}, ctx) {
  const id = typeof opts.id === 'string' ? opts.id.trim() : '';
  if (!id) usage('id-required', 'collaborator id required', { verb: 'setCollaboratorAppearance' });
  const hasColor = opts.color !== undefined;
  const hasIcon = opts.icon !== undefined;
  if (!hasColor && !hasIcon) {
    usage('invalid-option', 'color or icon is required', { verb: 'setCollaboratorAppearance' });
  }
  if (hasColor && opts.color !== null && opts.color !== 'default' && (!Number.isInteger(opts.color) || opts.color < 0)) {
    usage('invalid-option', 'color must be a non-negative integer, null, or "default"', { verb: 'setCollaboratorAppearance' });
  }
  if (hasIcon && opts.icon !== null && (typeof opts.icon !== 'string' || !COLLABORATOR_ICON_SET.has(opts.icon))) {
    usage('invalid-option', 'icon must be a valid collaborator icon or null', { verb: 'setCollaboratorAppearance', icon: opts.icon });
  }
  return runTransaction(noggin, ctx, (doc) => {
    const existing = Array.isArray(doc.collaborators)
      ? doc.collaborators.find((c) => c.id === id)
      : undefined;
    if (!existing) {
      return { ops: [], result: () => ({ id, color: null, changed: false }) };
    }
    const nextColor = !hasColor
      ? existing.color
      : opts.color === 'default'
        ? (id === 'user' ? null : nextCollaboratorColor(doc.collaborators.filter((c) => c.id !== id)))
        : opts.color;
    const nextIcon = !hasIcon
      ? existing.icon
      : (opts.icon === null ? undefined : opts.icon);
    if (nextColor === existing.color && nextIcon === existing.icon) {
      return {
        ops: [],
        result: () => ({
          id,
          color: existing.color,
          ...(existing.icon ? { icon: existing.icon } : {}),
          changed: false,
        }),
      };
    }
    const op = {
      type: 'setCollaboratorAppearance',
      id,
      ...(hasColor ? { color: nextColor } : {}),
      ...(hasIcon ? { icon: opts.icon } : {}),
    };
    return {
      ops: [op],
      result: () => ({
        id,
        color: nextColor,
        ...(nextIcon ? { icon: nextIcon } : {}),
        changed: true,
      }),
    };
  });
}

/** delete: remove item; --recursive for subtree. Stamps nothing. */
async function verbDelete(noggin, opts = {}, ctx) {
  const by = requireBy(opts, 'delete');
  return runTransaction(noggin, ctx, (doc) => {
    const target = requiredTarget(doc, opts, 'delete');
    const targetKey = target.key;
    const targetPath = _pathOf(doc.items, target);
    const linked = itemOf(doc.items, target);
    const targetTitle = linked ? linked.title : '';
    const descendants = collectDescendants(doc.items, target);

    if (descendants.length > 0 && opts.recursive !== true) {
      runtime(
        'has-descendants',
        'item has descendants',
        { verb: 'delete', path: targetPath, title: targetTitle, descendantCount: descendants.length },
      );
    }

    // Deleting a link removes only that placement and logs `unlinked` on
    // its target item. Deleting an item removes its subtree and every
    // link pointing at it or at anything under it.
    const at = nowIso(ctx);
    const removeKeys = [target.key, ...descendants.map((d) => d.key)];
    const removed = new Set(removeKeys);
    for (const e of doc.items) {
      if (isLinkEntry(e) && removed.has(e.linkTo) && !removed.has(e.key)) removeKeys.push(e.key);
    }
    const ops = [{ type: 'remove', keys: removeKeys }];
    if (isLinkEntry(target)) {
      if (linked && !removed.has(linked.key)) {
        ops.push(...withStamps([{
          type: 'history',
          key: linked.key,
          entry: { timestamp: at, by, kind: 'unlinked', parentKey: target.parentKey ?? null },
        }], by, at));
      }
    } else if (targetTitle.trim()) {
      // Record tombstones for every deleted item in the subtree with its own `deleted` entry.
      const tombstones = [target, ...descendants.filter((d) => !isLinkEntry(d))].map((item) => ({
        ...item,
        lastChangedBy: by,
        lastChangedAt: at,
        history: [...(item.history || []), { timestamp: at, by, kind: 'deleted' }],
      }));
      ops.push({ type: 'recordDeleted', items: tombstones });
    }
    // Items that list a removed item as a prerequisite stop listing it
    // and record the removed prerequisites in their history.
    for (const e of doc.items) {
      const after = afterKeysOf(e);
      if (removed.has(e.key) || !after.some((k) => removed.has(k))) continue;
      const dropped = after.filter((k) => removed.has(k));
      const kept = after.filter((k) => !removed.has(k));
      ops.push(...withStamps([
        { type: 'set', key: e.key, patch: { after: kept } },
        { type: 'history', key: e.key, entry: { timestamp: at, by, kind: 'prerequisites', removed: dropped } },
      ], by, at));
    }

    const attentionKey = isLinkEntry(target) && linked ? linked.key : targetKey;
    return {
      ops: [...ops, recordCollaboratorOp(by, at, opts, { key: attentionKey, kind: 'write', at })],
      result: (after) => {
        const parent = target.parentKey ? findByKey(after.items, target.parentKey) : null;
        return {
          deleted: {
            key: targetKey,
            path: targetPath,
            title: targetTitle,
            ...(isLinkEntry(target) ? { linkTo: target.linkTo } : {}),
          },
          descendantCount: descendants.length,
          view: parent ? buildView(after, parent, {}) : null,
        };
      },
    };
  });
}

/**
 * restore: bring back a deleted item (and any descendants deleted with it)
 * from `doc.deleted` into `doc.items`, under its original parent if
 * that parent still exists (else at the top level).
 */
async function verbRestore(noggin, opts = {}, ctx) {
  const by = requireBy(opts, 'restore');
  const key = typeof opts.key === 'string' ? opts.key.trim() : '';
  if (!key) usage('key-required', 'key required', { verb: 'restore' });
  return runTransaction(noggin, ctx, (doc) => {
    const deletedList = doc.deleted ?? EMPTY_DELETED;
    const target = deletedList.find((it) => it.key === key);
    if (!target) runtime('not-found', `deleted item not found: ${key}`, { verb: 'restore', key });

    // Collect target + any deleted descendants in parent-before-child order.
    const ordered = [target];
    const restoredKeys = new Set([target.key]);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const candidate of deletedList) {
        if (restoredKeys.has(candidate.key)) continue;
        if (candidate.parentKey && restoredKeys.has(candidate.parentKey)) {
          ordered.push(candidate);
          restoredKeys.add(candidate.key);
          expanded = true;
        }
      }
    }

    const at = nowIso(ctx);
    const liveParent = target.parentKey ? findByKey(doc.items, target.parentKey) : null;
    const rootParentKey = liveParent && !isLinkEntry(liveParent) ? liveParent.key : null;
    const validKeys = new Set([
      ...doc.items.filter((e) => !isLinkEntry(e)).map((e) => e.key),
      ...restoredKeys,
    ]);

    const ops = [{ type: 'removeDeleted', keys: [...restoredKeys] }];
    for (const item of ordered) {
      const parentKey = item.key === target.key ? rootParentKey : item.parentKey;
      const after = afterKeysOf(item).filter((k) => validKeys.has(k) && k !== item.key);
      const history = [...(item.history || []), { timestamp: at, by, kind: 'restored' }];
      ops.push({
        type: 'add',
        parentKey,
        position: 'end',
        item: {
          key: item.key,
          parentKey,
          title: item.title,
          ...(typeof item.description === 'string' && item.description ? { description: item.description } : {}),
          status: item.status,
          ...(item.paused ? { paused: true } : {}),
          ...(item.archived ? { archived: true } : {}),
          ...createdOf(item),
          lastChangedBy: by,
          lastChangedAt: at,
          history,
          ...(after.length ? { after } : {}),
          ...(attachmentsOf(item).length ? { attachments: cloneAttachments(attachmentsOf(item)) } : {}),
        },
      });
    }

    return {
      ops: [...ops, recordCollaboratorOp(by, at, opts, { key: target.key, kind: 'write', at })],
      result: (after) => {
        const live = findByKey(after.items, target.key);
        return {
          restoredKey: target.key,
          restoredCount: ordered.length,
          path: live ? _pathOf(after.items, live) : '',
          title: target.title,
        };
      },
    };
  });
}

/**
 * copy: append every item from `source` into `dest`, preserving tree
 * structure but generating fresh keys.
 *
 * v1 semantics (intentionally narrow; extension points reserved for
 * future versions):
 *   - whole-noggin copy: every source item is copied; source paths/keys
 *     are not selectable
 *   - append-only: source roots become new roots at the end of dest's
 *     root list, never overwriting existing dest content
 *   - notes (including system notes like "closed"), status, paused,
 *     and `createdAt` are preserved verbatim — a copied item looks like
 *     the original work, just under a different location
 *   - the copies are stamped as changed by the copier (`opts.by`), not
 *     with the source's `lastChangedBy`/`lastChangedAt`
 *   - prerequisites (`after`) point at the copies of the items they
 *     named, like links do
 *   - same-noggin copy (source === dest) is supported: the entire
 *     tree gets duplicated at the root with fresh keys
 *
 * Returns `{ copied, mapping }` where `mapping` is a `{oldKey: newKey}`
 * dictionary the caller can use to find the dest counterpart of any
 * source item.
 */
async function verbCopy(source, dest, opts = {}, ctx) {
  const by = requireBy(opts, 'copy');
  if (!source || typeof source.transact !== 'function') usage('source-required', 'source noggin required', { verb: 'copy' });
  if (!dest || typeof dest.transact !== 'function') usage('dest-required', 'dest noggin required', { verb: 'copy' });

  // Snapshot the source up-front. If source === dest, this freezes the
  // view we're copying from before any add ops mutate dest.
  const srcItems = source.items.map(cloneEntry);

  if (srcItems.length === 0) {
    return { copied: 0, mapping: {} };
  }

  // Walk source as a tree (roots first, depth-first) so every parent
  // appears in the op list before its children. The flat items array
  // isn't guaranteed to be in topo order; the recursive walk is.
  const childrenByParent = new Map();
  for (const it of srcItems) {
    const parent = it.parentKey ?? null;
    if (!childrenByParent.has(parent)) childrenByParent.set(parent, []);
    childrenByParent.get(parent).push(it);
  }
  const ordered = [];
  function walk(parentKey) {
    const kids = childrenByParent.get(parentKey) || [];
    for (const kid of kids) {
      ordered.push(kid);
      walk(kid.key);
    }
  }
  walk(null);

  // Allocate new keys for every source item.
  const mapping = Object.create(null);
  for (const it of ordered) mapping[it.key] = newKey(ctx);
  const at = nowIso(ctx);

  const remapKey = (k) => (k && k in mapping ? mapping[k] : k);
  const remapHistory = (entry) => {
    switch (entry.kind) {
      case 'moved':
        return {
          ...entry,
          fromParentKey: entry.fromParentKey ? remapKey(entry.fromParentKey) : null,
          toParentKey: entry.toParentKey ? remapKey(entry.toParentKey) : null,
        };
      case 'prerequisites':
        return {
          ...entry,
          ...(entry.added ? { added: entry.added.map(remapKey) } : {}),
          ...(entry.removed ? { removed: entry.removed.map(remapKey) } : {}),
        };
      case 'attachments':
        return {
          ...entry,
          ...(entry.added ? { added: [...entry.added] } : {}),
          ...(entry.removed ? { removed: [...entry.removed] } : {}),
        };
      case 'linked':
      case 'unlinked':
        return {
          ...entry,
          parentKey: entry.parentKey ? remapKey(entry.parentKey) : null,
        };
      default:
        return { ...entry };
    }
  };

  // Build add ops in topo order. Source roots (parentKey === null)
  // become new roots in dest at position 'end' — appended after any
  // existing dest content. Every other item lands under its (already
  // added) parent.
  const ops = ordered.map((it) => {
    const newParentKey = it.parentKey ? mapping[it.parentKey] : null;
    const item = isLinkEntry(it)
      ? { key: mapping[it.key], parentKey: newParentKey, linkTo: mapping[it.linkTo], createdAt: it.createdAt }
      : {
        key: mapping[it.key],
        parentKey: newParentKey,
        title: it.title,
        ...(typeof it.description === 'string' && it.description ? { description: it.description } : {}),
        status: it.status,
        ...(it.paused ? { paused: true } : {}),
        ...(it.archived ? { archived: true } : {}),
        ...createdOf(it),
        lastChangedBy: by,
        lastChangedAt: at,
        history: (it.history || []).map(remapHistory),
        ...(afterKeysOf(it).length ? { after: afterKeysOf(it).map((k) => mapping[k]) } : {}),
        ...(attachmentsOf(it).length ? { attachments: cloneAttachments(attachmentsOf(it)) } : {}),
      };
    return { type: 'add', item, parentKey: newParentKey, position: 'end' };
  });

  const firstCopiedItem = ordered.find((it) => !isLinkEntry(it));
  const copiedAttention = firstCopiedItem
    ? { key: mapping[firstCopiedItem.key], kind: 'write', at }
    : undefined;
  return runTransaction(dest, ctx, () => ({
    ops: [...ops, recordCollaboratorOp(by, at, opts, copiedAttention)],
    result: () => ({ copied: ordered.length, mapping }),
  }));
}

/**
 * link: place a link to an existing item. The link is a second
 * placement of the same item — not a copy. Default placement is the
 * end of the top level, like `add`. A link key names that link's item.
 * Records `linked` in the target item's history and stamps it.
 */
async function verbLink(noggin, opts = {}, ctx) {
  const by = requireBy(opts, 'link');
  return runTransaction(noggin, ctx, (doc) => {
    const target = itemOf(doc.items, requiredTarget(doc, opts, 'link'));
    const placement = resolvePlacement(doc, opts.placement, 'link');

    const parentKey = placement ? placementToTarget(doc, placement).parentKey : null;
    const at = nowIso(ctx);
    const link = { key: newKey(ctx), parentKey, linkTo: target.key, createdAt: at };
    const ops = [
      placement
        ? { type: 'add', item: link, placement: { kind: placement.kind, anchor: placement.anchor.key } }
        : { type: 'add', item: link, parentKey: null, position: 'end' },
    ];
    assertNoLinkLoop(projectOps(doc, ops).items, 'link', link.key);

    const historyOps = withStamps([{
      type: 'history',
      key: target.key,
      entry: { timestamp: at, by, kind: 'linked', parentKey },
    }], by, at);

    return {
      ops: [...ops, ...historyOps, recordCollaboratorOp(by, at, opts, { key: target.key, kind: 'write', at })],
      result: (after) => buildView(after, findByKey(after.items, link.key), {}),
    };
  });
}

/** Throw a `cycle` error if any link would put an item inside itself. */
function assertNoLinkLoop(items, verb, firstKey) {
  const bad = findLinkLoop(items, firstKey);
  if (!bad) return;
  const target = findByKey(items, bad.linkTo);
  runtime(
    'cycle',
    'a link cannot put an item inside itself',
    { verb, path: _pathOf(items, target), title: target ? target.title : '', link: true },
  );
}

/**
 * Build the op list for closing `target` against `doc`. Two rules:
 *   - open descendants: refused (`open-descendants`) unless `force`
 *     (close anyway, leave them open) or `closeAll` (close them too).
 *   - open prerequisites: refused (`open-prerequisites`) unless
 *     `force`. Checked for the target and, with `closeAll`, for every
 *     descendant being closed. A prerequisite that this close also
 *     closes doesn't count. `closeAll` never closes prerequisites.
 * `afterKeys` overrides the target's prerequisites (edit passes the
 * list it's about to store). `at` is the close notes' timestamp.
 * Shared by `done` and `edit --done`.
 */
function buildCloseOps(doc, target, opts, verb, at, by, afterKeys = afterKeysOf(target)) {
  const force = opts.force === true;
  const closeAll = opts.closeAll === true;
  const ops = [];
  const ts = at;

  // Links and archived descendants are skipped: a link's item lives
  // elsewhere, and archived descendants are already shelved.
  const closing = closeAll
    ? collectDescendants(doc.items, target).filter((d) => !isLinkEntry(d) && !isDone(d) && !isArchived(d))
    : [];
  if (!force && !closeAll) {
    const open = countOpenDescendants(doc.items, target);
    if (open > 0) {
      runtime(
        'open-descendants',
        'item has open descendants',
        { verb, path: _pathOf(doc.items, target), title: target.title, openCount: open },
      );
    }
  }
  if (!force) {
    const closingKeys = new Set([target.key, ...closing.map((d) => d.key)]);
    const checks = [...(isDone(target) ? [] : [[target, afterKeys]]), ...closing.map((d) => [d, afterKeysOf(d)])];
    for (const [item, keys] of checks) {
      const open = keys
        .map((k) => findByKey(doc.items, k))
        .filter((p) => p && !isDone(p) && !closingKeys.has(p.key));
      if (open.length > 0) {
        runtime('open-prerequisites', 'item has open prerequisites', {
          verb,
          path: _pathOf(doc.items, item),
          title: item.title,
          openCount: open.length,
          prerequisites: open.map((p) => ({ key: p.key, path: _pathOf(doc.items, p), title: p.title })),
        });
      }
    }
  }
  // Closing lifts any pause and records a single status transition to done.
  const closePatch = (item) => ({ status: 'done', ...(item.paused ? { paused: false } : {}) });
  for (const d of closing) {
    ops.push({ type: 'set', key: d.key, patch: closePatch(d) });
    ops.push({ type: 'history', key: d.key, entry: { timestamp: ts, by, kind: 'status', from: d.status, to: 'done' } });
  }
  if (!isDone(target)) {
    ops.push({ type: 'set', key: target.key, patch: closePatch(target) });
    ops.push({ type: 'history', key: target.key, entry: { timestamp: ts, by, kind: 'status', from: target.status, to: 'done' } });
  }
  return ops;
}

// ── Provider registry ────────────────────────────────────────────────────────

function createRegistry() {
  /** @type {Map<string, any>} */
  const byScheme = new Map();
  return {
    register(provider) {
      if (!provider || typeof provider.scheme !== 'string' || !provider.scheme) {
        throw new TypeError('providers.register: provider.scheme (non-empty string) required');
      }
      if (typeof provider.open !== 'function') {
        throw new TypeError('providers.register: provider.open function required');
      }
      byScheme.set(provider.scheme, provider);
    },
    unregister(scheme) {
      return byScheme.delete(scheme);
    },
    get(scheme) { return byScheme.get(scheme) || null; },
    list() {
      return Array.from(byScheme.values()).map((p) => ({ scheme: p.scheme }));
    },
  };
}

/**
 * The process-wide noggin provider registry. Providers call
 * `providers.register({scheme, open})` (typically on import side-effect).
 * `openNoggin(uri)` consults this registry to pick a provider by
 * scheme prefix; the URI MUST include a scheme — there is no default
 * provider. Hosts that take user input as a bare filesystem path
 * (file dialogs, drop targets, CLI flags) must convert it to a
 * `file://` URI before calling `openNoggin`, or use the provider's
 * own direct factory (e.g. `openFileNoggin(path)`).
 */
export const providers = createRegistry();

function parseLocation(s) {
  const m = String(s == null ? '' : s).match(/^([a-z][a-z0-9+.-]*):\/\/(.*)$/i);
  return m ? { scheme: m[1].toLowerCase(), rest: m[2] } : { scheme: null, rest: String(s == null ? '' : s) };
}

// ── Per-process shared-handle registry ─────────────────────────────────────
//
// Two `openNoggin(sameLocation)` calls within one process return
// distinct *handles* (each with its own dispose lifecycle and its own
// onDidChange subscriptions), but the handles share the underlying
// provider instance. Mutations through one handle are observed by the
// other, including its change events. The underlying provider is torn
// down only after every handle has been disposed.
//
// Pass `{ shared: false }` to opt out of dedupe — callers get a fresh
// independent provider instance even for the same URL. This matters
// for tests that simulate two browser windows in one Node process by
// passing different `storage` shims for the same `localstorage://`
// URL, and for any future case where sharing-by-URL is not desired.

/** @type {Map<string, { handle: any, refCount: number, openPromise: Promise<any> }>} */
const sharedHandles = new Map();

/**
 * Open a noggin by URI. The scheme prefix (e.g. `file://`,
 * `localstorage://`, `memory://`) selects the provider. There is no
 * default provider — a URI without a scheme is a hard error. Hosts
 * that handle bare filesystem paths must convert them to `file://`
 * URIs (or use `openFileNoggin(path)`) before calling this.
 *
 * Repeated calls with the same URL return handles that share state
 * (see the shared-handle note above). Pass `opts.shared = false` to
 * disable dedupe and get an independent provider instance.
 *
 * @param {string} location
 * @param {object} [opts]  Forwarded to the provider.
 * @returns {Promise<any>}
 */
export async function openNoggin(location, opts) {
  if (!location) {
    throw new NogginError('location required', { code: 'no-location', exitCode: 2 });
  }
  const { scheme, rest } = parseLocation(location);
  if (!scheme) {
    usage(
      'no-scheme',
      'openNoggin requires a URI with an explicit scheme (e.g. "file:///path.yaml")',
      { location },
    );
  }
  const provider = providers.get(scheme);
  if (!provider) {
    usage('no-provider', 'no provider registered for scheme', { scheme, location });
  }
  // Forward the original location so providers can preserve it for
  // round-trippable `where` output. Providers still receive `rest` (the
  // post-scheme portion) as the resolution input.
  const providerOpts = { ...opts, location };

  // Opt-out path: create a fresh underlying and wrap it in a handle
  // with no entry in the registry. The handle's dispose tears down
  // the underlying immediately on its first dispose call.
  if (opts && opts.shared === false) {
    const underlying = await provider.open(rest, providerOpts);
    return createSharedHandle(underlying, null, null);
  }

  // Dedupe key is the canonical URL: scheme + rest. The post-scheme
  // `rest` is left exactly as the caller supplied it (e.g. `~/x.yaml`
  // and `/home/u/x.yaml` are NOT collapsed). Callers who want identity
  // for resolved paths must canonicalize first.
  const canonicalKey = `${scheme}://${rest}`;

  let entry = sharedHandles.get(canonicalKey);
  if (entry) {
    // In-flight open or settled — either way, wait then claim a ref.
    let underlying;
    try { underlying = await entry.openPromise; }
    catch (err) {
      // Open failed; entry already removed by the originator. Retry
      // is the caller's responsibility.
      throw err;
    }
    entry.refCount++;
    return createSharedHandle(underlying, entry, canonicalKey);
  }

  // First open. Register the entry with the pending promise so
  // concurrent callers dedupe even before the open settles.
  const openPromise = provider.open(rest, providerOpts);
  entry = { handle: null, refCount: 1, openPromise };
  sharedHandles.set(canonicalKey, entry);
  let underlying;
  try {
    underlying = await openPromise;
    entry.handle = underlying;
  } catch (err) {
    sharedHandles.delete(canonicalKey);
    throw err;
  }
  return createSharedHandle(underlying, entry, canonicalKey);
}

/**
 * Wrap an underlying Noggin so that each handle owns its own dispose
 * lifecycle and its own onDidChange / onDidError subscriptions, while
 * sharing the same backing state with sibling handles.
 *
 * When `entry` is null the handle is unshared (opts.shared === false)
 * and disposes the underlying directly on its own first dispose.
 */
function createSharedHandle(underlying, entry, key) {
  let disposed = false;
  /** @type {Set<{dispose: () => void}>} */
  const subs = new Set();

  function track(sub) {
    subs.add(sub);
    return {
      dispose: () => {
        try { sub.dispose(); } catch { /* listener disposal errors don't propagate */ }
        subs.delete(sub);
      },
    };
  }

  return {
    get items() { return underlying.items; },
    get roots() { return underlying.roots; },
    get title() { return underlying.title ?? ''; },
    get instructions() { return underlying.instructions; },
    get skills() { return underlying.skills ?? EMPTY_SKILLS; },
    get collaborators() { return underlying.collaborators ?? EMPTY_COLLABORATORS; },
    get deleted() { return underlying.deleted ?? EMPTY_DELETED; },
    /** Provider-set descriptor. Surface it on the handle so callers
     *  (UI code, recents lists, tests) don't have to drill through
     *  `describe()` to reach the canonical URL. */
    get location() { return underlying.location; },
    /** Optional provider flag: when truthy, the provider has declared
     *  the noggin read-only and every `apply()` will reject. Surfaced
     *  here so UIs can gate mutation affordances preemptively rather
     *  than catching errors after the fact. */
    get readOnly() { return underlying.readOnly === true; },
    /** Optional: where a person can look at what's stored. */
    get sourceUri() { return underlying.sourceUri; },
    findByKey: (k) => underlying.findByKey(k),
    childrenOf: (k) => underlying.childrenOf(k),
    pathOf: (i) => underlying.pathOf(i),
    resolvePath: (p) => underlying.resolvePath(p),
    tryResolvePath: (p) => underlying.tryResolvePath(p),
    describe: () => underlying.describe(),
    transact(plan, options) {
      if (disposed) {
        return Promise.reject(new NogginError('noggin: handle disposed', { code: 'disposed', exitCode: 2 }));
      }
      return underlying.transact(plan, options);
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      for (const s of [...subs]) {
        try { s.dispose(); } catch { /* swallow */ }
      }
      subs.clear();
      if (entry) {
        entry.refCount--;
        if (entry.refCount <= 0) {
          sharedHandles.delete(key);
          await underlying.dispose();
        }
      } else {
        await underlying.dispose();
      }
    },
    onDidChange(fn) {
      if (disposed) return { dispose: () => {} };
      return track(underlying.onDidChange(fn));
    },
    onDidError(fn) {
      if (disposed) return { dispose: () => {} };
      return track(underlying.onDidError(fn));
    },
  };
}

// ── Snapshot helpers (used by providers) ─────────────────────────────────────

/** Structural equality between two NogginDocuments. */
export function documentsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if ((a.title ?? '') !== (b.title ?? '')) return false;
  if ((a.instructions ?? '') !== (b.instructions ?? '')) return false;
  if (!skillsEqual(a.skills, b.skills)) return false;
  if (!collaboratorsEqual(a.collaborators, b.collaborators)) return false;
  if (!itemListsEqual(a.deleted, b.deleted)) return false;
  if (a.items.length !== b.items.length) return false;
  for (let i = 0; i < a.items.length; i++) {
    if (!itemsEqual(a.items[i], b.items[i])) return false;
  }
  return true;
}

function itemListsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (!itemsEqual(al[i], bl[i])) return false;
  }
  return true;
}

function collaboratorsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (al[i].id !== bl[i].id) return false;
    if ((al[i].name ?? '') !== (bl[i].name ?? '')) return false;
    if (al[i].color !== bl[i].color) return false;
    if ((al[i].icon ?? '') !== (bl[i].icon ?? '')) return false;
    if (al[i].firstSeenAt !== bl[i].firstSeenAt) return false;
    if (al[i].lastSeenAt !== bl[i].lastSeenAt) return false;
    if ((al[i].workspace ?? '') !== (bl[i].workspace ?? '')) return false;
    if (Boolean(al[i].worktree) !== Boolean(bl[i].worktree)) return false;
    if ((al[i].branch ?? '') !== (bl[i].branch ?? '')) return false;
    if (Boolean(al[i].archived) !== Boolean(bl[i].archived)) return false;
    const aa = al[i].attention;
    const ba = bl[i].attention;
    if (Boolean(aa) !== Boolean(ba)) return false;
    if (aa && ba && (aa.key !== ba.key || aa.kind !== ba.kind || aa.at !== ba.at)) return false;
  }
  return true;
}

function itemsEqual(a, b) {
  if (a === b) return true;
  if (a.key !== b.key) return false;
  if (a.parentKey !== b.parentKey) return false;
  if (a.linkTo !== b.linkTo) return false;
  if (a.title !== b.title) return false;
  if ((a.description ?? '') !== (b.description ?? '')) return false;
  if (a.status !== b.status) return false;
  if (Boolean(a.paused) !== Boolean(b.paused)) return false;
  if (Boolean(a.archived) !== Boolean(b.archived)) return false;
  if (a.createdAt !== b.createdAt) return false;
  if (a.createdBy !== b.createdBy) return false;
  if (a.lastChangedBy !== b.lastChangedBy) return false;
  if (a.lastChangedAt !== b.lastChangedAt) return false;
  if (!keyListsEqual(a.after, b.after)) return false;
  if (!attachmentsEqual(a.attachments, b.attachments)) return false;
  if (!historyEqual(a.history, b.history)) return false;
  return true;
}

function keyListsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  return al.length === bl.length && al.every((k, i) => k === bl[i]);
}

function freezeHistoryEntry(entry) {
  if (entry.kind === 'prerequisites' || entry.kind === 'attachments') {
    if (entry.added) Object.freeze(entry.added);
    if (entry.removed) Object.freeze(entry.removed);
  }
  Object.freeze(entry);
}

function freezeAttachments(attachments) {
  if (!Array.isArray(attachments)) return;
  for (const a of attachments) Object.freeze(a);
  Object.freeze(attachments);
}

/**
 * Deep-freeze a noggin document. Providers call this on the in-memory
 * cache that's exposed via accessors so consumers can't accidentally
 * mutate it.
 */
export function freezeDocument(doc) {
  if (Array.isArray(doc.skills)) {
    for (const s of doc.skills) Object.freeze(s);
    Object.freeze(doc.skills);
  }
  if (Array.isArray(doc.collaborators)) {
    for (const c of doc.collaborators) {
      if (c.attention) Object.freeze(c.attention);
      Object.freeze(c);
    }
    Object.freeze(doc.collaborators);
  }
  if (Array.isArray(doc.deleted)) {
    for (const item of doc.deleted) {
      for (const entry of item.history || []) freezeHistoryEntry(entry);
      if (item.history) Object.freeze(item.history);
      if (item.after) Object.freeze(item.after);
      freezeAttachments(item.attachments);
      Object.freeze(item);
    }
    Object.freeze(doc.deleted);
  }
  for (const item of doc.items) {
    for (const entry of item.history || []) freezeHistoryEntry(entry);
    if (item.history) Object.freeze(item.history);
    if (item.after) Object.freeze(item.after);
    freezeAttachments(item.attachments);
    Object.freeze(item);
  }
  Object.freeze(doc.items);
  Object.freeze(doc);
  return doc;
}

// ── Change events ────────────────────────────────────────────────────────────
//
// `Noggin.onDidChange` fires a `ChangeEvent` after every mutation (local
// or external). Listeners receive a flat array of `ItemChange`s describing
// what shifted, plus a `cause` discriminator.
//
// The vocabulary is intentionally small and decoupled from `AtomicOp`:
// listeners care about *what changed*, not *which op encoded it*. Both
// the file and memory providers translate their internal mutations
// (whether local apply() or external file-watcher diff) into this same
// shape via `diffDocuments`.

/**
 * @public
 * Compute the `ItemChange[]` between two document snapshots. Pure;
 * doesn't mutate. Used by providers to emit change events and by tests.
 *
 * Output is stable but unordered — events for distinct items aren't
 * dependent on each other.
 */
export function diffDocuments(prev, next) {
  const changes = [];
  const prevItems = (prev && prev.items) || [];
  const nextItems = (next && next.items) || [];
  const prevByKey = new Map(prevItems.map((it) => [it.key, it]));
  const nextByKey = new Map(nextItems.map((it) => [it.key, it]));

  // Helper: 0-based position of `item` among its siblings in `items`.
  function positionIn(items, item) {
    let pos = 0;
    for (const it of items) {
      if ((it.parentKey ?? null) !== (item.parentKey ?? null)) continue;
      if (it.key === item.key) return pos;
      pos++;
    }
    return -1;
  }

  // Removed.
  for (const [key] of prevByKey) {
    if (!nextByKey.has(key)) changes.push({ kind: 'removed', key });
  }

  // Added, moved, updated.
  for (const [key, nextItem] of nextByKey) {
    const prevItem = prevByKey.get(key);
    if (!prevItem) {
      changes.push({
        kind: 'added',
        key,
        parentKey: nextItem.parentKey ?? null,
        position: positionIn(nextItems, nextItem),
      });
      continue;
    }
    // Moved (different parent or different position in sibling list).
    const prevParent = prevItem.parentKey ?? null;
    const nextParent = nextItem.parentKey ?? null;
    const prevPos = positionIn(prevItems, prevItem);
    const nextPos = positionIn(nextItems, nextItem);
    if (prevParent !== nextParent || prevPos !== nextPos) {
      changes.push({
        kind: 'moved',
        key,
        from: { parentKey: prevParent, position: prevPos },
        to:   { parentKey: nextParent, position: nextPos },
      });
    }
    // Updated (title / description / status / paused / history / after / attribution).
    const fields = [];
    if (prevItem.title !== nextItem.title) fields.push('title');
    if ((prevItem.description ?? '') !== (nextItem.description ?? '')) fields.push('description');
    if (prevItem.status !== nextItem.status) fields.push('status');
    if (Boolean(prevItem.paused) !== Boolean(nextItem.paused)) fields.push('paused');
    if (Boolean(prevItem.archived) !== Boolean(nextItem.archived)) fields.push('archived');
    if (!historyEqual(prevItem.history, nextItem.history)) fields.push('history');
    if (!keyListsEqual(prevItem.after, nextItem.after)) fields.push('after');
    if (!attachmentsEqual(prevItem.attachments, nextItem.attachments)) fields.push('attachments');
    if (prevItem.lastChangedBy !== nextItem.lastChangedBy) fields.push('lastChangedBy');
    if (prevItem.lastChangedAt !== nextItem.lastChangedAt) fields.push('lastChangedAt');
    if (fields.length) changes.push({ kind: 'updated', key, fields });
  }

  if (((prev && prev.title) ?? '') !== ((next && next.title) ?? '')) {
    changes.push({ kind: 'title' });
  }
  if (((prev && prev.instructions) ?? '') !== ((next && next.instructions) ?? '')) {
    changes.push({ kind: 'instructions' });
  }
  if (!skillsEqual(prev && prev.skills, next && next.skills)) {
    changes.push({ kind: 'skills' });
  }
  if (!collaboratorsEqual(prev && prev.collaborators, next && next.collaborators)) {
    changes.push({ kind: 'collaborators' });
  }
  if (!itemListsEqual(prev && prev.deleted, next && next.deleted)) {
    changes.push({ kind: 'deleted' });
  }

  return changes;
}

function historyEntryEqual(a, b) {
  if (a === b) return true;
  if (a.timestamp !== b.timestamp || a.by !== b.by || a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'created':
    case 'description':
    case 'deleted':
    case 'restored':
      return true;
    case 'note':
      return a.text === b.text;
    case 'status':
      return a.from === b.from && a.to === b.to;
    case 'paused':
      return a.paused === b.paused;
    case 'archived':
      return a.archived === b.archived;
    case 'renamed':
      return a.from === b.from && a.to === b.to;
    case 'moved':
      return a.fromParentKey === b.fromParentKey
        && a.toParentKey === b.toParentKey
        && a.fromPosition === b.fromPosition
        && a.toPosition === b.toPosition;
    case 'prerequisites':
    case 'attachments':
      return keyListsEqual(a.added, b.added) && keyListsEqual(a.removed, b.removed);
    case 'linked':
    case 'unlinked':
      return a.parentKey === b.parentKey;
    default:
      return false;
  }
}

function historyEqual(a, b) {
  const ah = a || [];
  const bh = b || [];
  if (ah.length !== bh.length) return false;
  for (let i = 0; i < ah.length; i++) {
    if (!historyEntryEqual(ah[i], bh[i])) return false;
  }
  return true;
}
