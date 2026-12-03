// AUTO-SYNCED FROM engine/noggin-api.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// noggin-api — typed, in-process engine for the noggin working-memory tree.
//
// Three pillars:
//   1. `NogginDocument` and atomic ops (`AtomicOp`, `applyOps`) — the data
//      model and the only way to mutate it.
//   2. `verbs.*` — the user-facing verb behaviors (push, add, done, …)
//      implemented exactly once. Each verb reads state via a `Noggin`,
//      composes a list of `AtomicOp`s, and calls `noggin.apply(ops)`.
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

/**
 * Text of the system-generated note appended whenever an item transitions
 * from open to done. The note's timestamp records when the close happened
 * — there is no separate closedAt field on the item.
 */
export const CLOSE_NOTE_TEXT = 'closed';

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
  return { schemaVersion: SCHEMA_VERSION, active: null, items: [] };
}

/**
 * Normalize a single note object. Exported for the serializers, which
 * share this shape contract.
 */
export function normalizeNote(note) {
  if (note && typeof note === 'object' && note.text !== undefined) {
    return { timestamp: note.timestamp ? String(note.timestamp) : null, text: String(note.text) };
  }
  usage('invalid-note', 'invalid note object');
}

/**
 * Normalize a parsed document in place: stamp schemaVersion, normalize
 * notes, strip legacy fields. Used by serializers and by `applyOps`.
 */
export function normalizeDocument(doc) {
  doc.schemaVersion = SCHEMA_VERSION;
  for (const f of doc.items) {
    if (isLinkEntry(f)) {
      assertLinkShape(f, (message, data) => usage('invalid-document', message, data));
      continue;
    }
    if (!Array.isArray(f.notes)) usage('invalid-document', 'item notes must be an array', { key: f.key });
    f.notes = f.notes.map(normalizeNote);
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
 * title, done state, or notes of its own — those belong to the item it
 * points at. `fail(message, data)` must throw.
 */
function assertLinkShape(entry, fail) {
  if (!entry.linkTo) fail('link entry missing linkTo', { key: entry.key });
  for (const field of ['title', 'done', 'notes']) {
    if (field in entry) fail(`link entries carry no ${field}`, { key: entry.key });
  }
}

/**
 * Validate a document's structural invariants. Throws `NogginError`
 * with code `'invalid-document'` if anything's wrong:
 *   - unique keys
 *   - parentKey references resolve, and never to a link
 *   - no cycles in the parent chain
 *   - every link's `linkTo` resolves to an item (not another link)
 *   - no link puts an item inside itself (following parents and links)
 *   - active references an existing item, not a link (or is null)
 */
export function validateDocument(doc) {
  if (!doc || !Array.isArray(doc.items)) {
    usage('invalid-document', 'document items must be an array');
  }
  const byKey = new Map();
  for (const f of doc.items) {
    if (!f.key) usage('invalid-document', 'item missing key');
    if (byKey.has(f.key)) usage('invalid-document', 'duplicate item key', { key: f.key });
    byKey.set(f.key, f);
  }
  const keys = byKey;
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
  if (doc.active != null && !keys.has(doc.active)) {
    usage('invalid-document', `active references unknown item`, { active: doc.active });
  }
  if (doc.active != null && isLinkEntry(byKey.get(doc.active))) {
    usage('invalid-document', 'active must be an item, not a link', { active: doc.active });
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
 * Compute the canonical absolute path string for an item: `/1/2/3`.
 *
 * The leading `/` is the contract marker that distinguishes an
 * absolute path from a relative one. Every absolute path emitted by
 * the API — `activePath`, `ItemView.path`, `parentPath`, error message
 * fragments — has this leading slash. (CLI input still accepts the
 * legacy bare-position form `1/2/3` for ergonomics.)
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
  return '/' + parts.join('/');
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

// ── Path resolution ──────────────────────────────────────────────────────────

function siblingRelative(items, item, delta, originalForError) {
  const peers = _childrenOf(items, item.parentKey || null);
  const index = peers.findIndex((p) => p.key === item.key);
  const target = peers[index + delta];
  if (!target) {
    const direction = delta < 0 ? 'previous' : 'next';
    return { ok: false, error: `path '${originalForError}': active item has no ${direction} sibling` };
  }
  return { ok: true, item: target };
}

function walkPath(items, base, segPath, originalForError) {
  const segments = segPath.split('/').filter(Boolean);
  if (segments.length === 0) {
    return base ? { ok: true, item: base } : { ok: false, error: `path '${originalForError}' is empty` };
  }
  let current = base;
  for (const seg of segments) {
    if (!/^\d+$/.test(seg) || Number(seg) < 1) {
      return { ok: false, error: `path '${originalForError}': segment '${seg}' is not a 1-based position` };
    }
    const parentKey = current ? itemOf(items, current).key : null;
    const position = Number(seg);
    const match = _childrenOf(items, parentKey)[position - 1];
    if (!match) {
      const where = current ? `under '${_pathOf(items, current)}'` : 'at root';
      return { ok: false, error: `path not found: ${originalForError} (no position ${position} ${where})` };
    }
    current = match;
  }
  return { ok: true, item: current };
}

/**
 * Resolve a path string against a store. Path grammar:
 *
 *   Absolute (always starts with `/`):
 *     '/1/2/3'
 *
 *   Relative (anything else; resolved against the active item):
 *     '.'             active item
 *     '..'            parent of active
 *     '-'  / '+'      previous / next sibling of active
 *     './X/Y'         descend from active
 *     '../X'          sibling of active (child X of parent)
 *     '-/X' / '+/X'   descend from previous / next sibling
 *     '../../X'       walk up two and then down
 *     'X' / 'X/Y'     bare positions are short for './X' / './X/Y'
 *
 * Returns `{ ok: true, item } | { ok: false, error }`.
 */
function tryResolveDetailed(store, p) {
  if (!p) return { ok: false, error: `path: empty path` };
  const s = String(p);
  const active = store.active ? findByKey(store.items, store.active) : null;

  // Absolute. The leading `/` is the unambiguous marker.
  if (s.startsWith('/')) {
    const rest = s.slice(1);
    if (rest === '') return { ok: false, error: `path '${s}': empty absolute path` };
    return walkPath(store.items, null, rest, s);
  }

  // Relative special tokens.
  if (s === '.') {
    if (!active) return { ok: false, error: `path '.': no active item` };
    return { ok: true, item: active };
  }
  if (s === '..') {
    if (!active) return { ok: false, error: `path '..': no active item` };
    if (!active.parentKey) return { ok: false, error: `path '..': active item has no parent` };
    return { ok: true, item: findByKey(store.items, active.parentKey) };
  }
  if (s === '-' || s === '+') {
    if (!active) return { ok: false, error: `path '${s}': no active item` };
    return siblingRelative(store.items, active, s === '-' ? -1 : 1, s);
  }

  if (s.startsWith('-/') || s.startsWith('+/')) {
    if (!active) return { ok: false, error: `path '${s}' is relative but no active item` };
    const direction = s[0] === '-' ? -1 : 1;
    const sibling = siblingRelative(store.items, active, direction, s);
    if (!sibling.ok) return sibling;
    const rest = s.slice(2);
    if (rest === '') return { ok: false, error: `path '${s}': trailing slash with no descendant` };
    return walkPath(store.items, sibling.item, rest, s);
  }

  // Everything else is relative to active: `./X`, `../X`, or bare `X/Y`
  // (which is implicit `./X/Y`). Walk up for any leading `../` segments,
  // then strip the optional `./` and descend.
  if (!active) return { ok: false, error: `path '${s}' is relative but no active item` };
  let base = active;
  let rest = s;
  while (rest === '..' || rest.startsWith('../')) {
    if (!base.parentKey) return { ok: false, error: `path '${s}': cannot go above root` };
    base = findByKey(store.items, base.parentKey);
    rest = rest === '..' ? '' : rest.slice(3);
  }
  if (rest.startsWith('./')) rest = rest.slice(2);
  if (rest === '') return { ok: true, item: base };
  return walkPath(store.items, base, rest, s);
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
// open — it's the same work, placed here too. Links have no children.
function countOpenDescendants(items, root) {
  let n = 0;
  const stack = _childrenOf(items, root.key);
  while (stack.length) {
    const f = stack.pop();
    if (!itemOf(items, f).done) n++;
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
      done: Boolean(target && target.done),
      createdAt: f.createdAt,
    };
  }
  return {
    key: f.key,
    parentKey: f.parentKey || null,
    path: _pathOf(items, f),
    position: positionOf(items, f),
    title: f.title,
    done: Boolean(f.done),
    createdAt: f.createdAt,
    notes: Array.isArray(f.notes) ? f.notes.map(normalizeNote) : [],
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
  const activeItem = store.active ? findByKey(store.items, store.active) : null;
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
    activePath: activeItem ? _pathOf(store.items, activeItem) : null,
    activeKey: activeItem ? activeItem.key : null,
    targetKey: target.key,
    items: level,
  };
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
  done: (v) => v === false,
  notes: (v) => Array.isArray(v) && v.length === 0,
  activePath: (v) => v === null,
  activeKey: (v) => v === null,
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
    out[key] = pruneDefaults(raw);
  }
  return out;
}

/**
 * Wrap a successful verb result in the canonical response envelope.
 * Used by both the CLI `--json` flag and the VS Code extension's
 * language-model tools so the two surfaces emit byte-identical shapes.
 *
 * The envelope itself (status, envelopeVersion, verb, data) is always
 * fully present. `data` is run through `pruneDefaults` so whitelisted
 * fields equal to their declared default are omitted.
 *
 * @param {object} opts
 * @param {string} [opts.verb]  Verb name (e.g. 'push', 'show').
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

function executeGotoOption(snapshot, base, goto, commandName) {
  if (goto === undefined) return base;
  if (!base) runtime('goto-base-missing', 'goto has no base item', { verb: commandName });
  const gotoPath = goto === true ? '.' : goto;
  if (!gotoPath) runtime('goto-path-required', 'goto requires a path', { verb: commandName });
  const scopedDoc = { ...snapshot, active: base.key };
  const resolved = tryResolveDetailed(scopedDoc, gotoPath);
  if (!resolved.ok) runtime('goto-unresolved', resolved.error, { verb: commandName, path: String(gotoPath), detail: resolved.error });
  return itemOf(snapshot.items, resolved.item);
}

function makeItem({ title, parentKey }, ctx) {
  return {
    key: newKey(ctx),
    parentKey: parentKey ?? null,
    title,
    done: false,
    createdAt: nowIso(ctx),
    notes: [],
  };
}

function resolvePlacement(snapshot, placement, commandName) {
  if (!placement) return null;
  const { kind, anchor } = placement;
  if (!kind || !anchor) {
    usage('placement-missing', 'placement requires both kind and anchor', { verb: commandName });
  }
  if (kind !== 'before' && kind !== 'after' && kind !== 'into') {
    usage('placement-invalid', 'unknown placement kind', { verb: commandName, kind });
  }
  const anchorItem = resolvePath(snapshot, anchor);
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

/** Snapshot the noggin's live state into a doc-shaped {items, active} object. */
function nogginSnapshot(noggin) {
  return {
    items: noggin.items,
    active: noggin.active ? noggin.active.key : null,
  };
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
 *   { type: 'set',       key, patch: { title?, done? } }
 *   { type: 'note',      key, note: { timestamp, text } }
 *   { type: 'move',      key, parentKey, position }
 *   { type: 'setActive', key }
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

function applyOp(doc, op) {
  if (!op || typeof op !== 'object') usage('invalid-op', 'op must be an object');
  switch (op.type) {
    case 'add':       return opAdd(doc, op);
    case 'remove':    return opRemove(doc, op);
    case 'set':       return opSet(doc, op);
    case 'note':      return opNote(doc, op);
    case 'move':      return opMove(doc, op);
    case 'setActive': return opSetActive(doc, op);
    default: usage('invalid-op', 'unknown op type', { opType: op && op.type });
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
  const item = isLinkEntry(op.item)
    ? {
      key: op.item.key,
      parentKey: op.parentKey ?? null,
      linkTo: op.item.linkTo,
      createdAt: op.item.createdAt,
    }
    : {
      key: op.item.key,
      parentKey: op.parentKey ?? null,
      title: op.item.title,
      done: Boolean(op.item.done),
      createdAt: op.item.createdAt,
      notes: Array.isArray(op.item.notes) ? op.item.notes.map(normalizeNote) : [],
    };
  insertAtPosition(doc.items, item, op.parentKey, op.position);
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
  if (op.patch.done !== undefined) item.done = Boolean(op.patch.done);
}

function opNote(doc, op) {
  if (!op.key) usage('invalid-op', 'note op requires key');
  const item = doc.items.find((i) => i.key === op.key);
  if (!item) usage('invalid-op', 'note op references unknown key', { key: op.key });
  if (isLinkEntry(item)) usage('invalid-op', 'note op cannot target a link', { key: op.key });
  if (!op.note || op.note.text === undefined) usage('invalid-op', 'note op requires note text');
  if (!Array.isArray(item.notes)) item.notes = [];
  item.notes.push(normalizeNote(op.note));
}

function opMove(doc, op) {
  if (!op.key) usage('invalid-op', 'move op requires key');
  const item = doc.items.find((i) => i.key === op.key);
  if (!item) usage('invalid-op', 'move op references unknown key', { key: op.key });
  const idx = doc.items.indexOf(item);
  doc.items.splice(idx, 1);
  item.parentKey = op.parentKey ?? null;
  insertAtPosition(doc.items, item, op.parentKey, op.position);
}

function opSetActive(doc, op) {
  doc.active = op.key ?? null;
}

/**
 * Apply ops to a clone of the current state without persisting, so a
 * verb can resolve a `--goto` path against the projected post-apply
 * state before submitting the real apply.
 */
function projectOps(noggin, ops) {
  const doc = {
    schemaVersion: SCHEMA_VERSION,
    active: noggin.active ? noggin.active.key : null,
    items: noggin.items.map(cloneEntry),
  };
  for (const op of ops) applyOp(doc, op);
  return doc;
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
    done: Boolean(i.done),
    createdAt: i.createdAt,
    notes: (i.notes || []).map((n) => ({ timestamp: n.timestamp, text: n.text })),
  };
}

// ── Verbs ────────────────────────────────────────────────────────────────────

/**
 * The single verb implementation, shared by every provider. Each verb
 * takes a `Noggin`, reads state via its accessors, composes the
 * appropriate `AtomicOp[]`, calls `noggin.apply(ops)` once, and returns
 * a `CurrentTreeView` (or a `DeleteResult` for delete).
 *
 * Verb behavior contracts — push moves active; add does not unless
 * --goto; done appends a close note and surfaces to parent; --force
 * vs --close-all close semantics; cycle protection on move; etc. —
 * live here. Providers do not implement verbs.
 */
export const verbs = {
  push: verbPush,
  add: verbAdd,
  move: verbMove,
  goto: verbGoto,
  done: verbDone,
  pop: verbPop,
  edit: verbEdit,
  show: verbShow,
  note: verbNote,
  delete: verbDelete,
  copy: verbCopy,
  link: verbLink,
};

/**
 * @public
 * Attach bound verb methods (`push`, `add`, `move`, ...) onto a
 * `NogginStore`-shaped object. Each method just forwards to the
 * matching `verbs.*(noggin, opts)` free function with `this` as the
 * noggin, so the resulting object satisfies the wider `Noggin`
 * interface.
 *
 * Providers call this from their constructors. It's idempotent — the
 * methods are own-properties, so re-attaching is safe.
 */
export function bindNogginVerbs(noggin) {
  noggin.push = (opts) => verbs.push(noggin, opts, noggin._verbCtx);
  noggin.add = (opts) => verbs.add(noggin, opts, noggin._verbCtx);
  noggin.move = (opts) => verbs.move(noggin, opts, noggin._verbCtx);
  noggin.goto = (opts) => verbs.goto(noggin, opts, noggin._verbCtx);
  noggin.done = (opts) => verbs.done(noggin, opts, noggin._verbCtx);
  noggin.pop = (opts) => verbs.pop(noggin, opts, noggin._verbCtx);
  noggin.edit = (opts) => verbs.edit(noggin, opts, noggin._verbCtx);
  noggin.show = (opts) => verbs.show(noggin, opts, noggin._verbCtx);
  noggin.note = (opts) => verbs.note(noggin, opts, noggin._verbCtx);
  noggin.delete = (opts) => verbs.delete(noggin, opts, noggin._verbCtx);
  noggin.link = (opts) => verbs.link(noggin, opts, noggin._verbCtx);
  return noggin;
}

/** push: create a child of active (or a root if none) and become active. */
async function verbPush(noggin, opts, ctx) {
  // Title is allowed to be empty — in-process callers commonly create
  // a placeholder item that gets renamed via subsequent edits (e.g.
  // an outliner UI showing an empty input). CLI dispatchers can
  // refuse empty titles for ergonomics; the engine doesn't.
  const title = (opts && opts.title || '').toString();
  const active = noggin.active;
  const item = makeItem({ title, parentKey: active ? active.key : null }, ctx);
  const ops = [
    { type: 'add', item, parentKey: active ? active.key : null, position: 'end' },
    { type: 'setActive', key: item.key },
  ];
  await noggin.apply(ops);
  return buildView(nogginSnapshot(noggin), noggin.findByKey(item.key), {});
}

/** add: capture an item without making it active (unless --goto). */
async function verbAdd(noggin, opts = {}, ctx) {
  // Empty titles are allowed; see verbPush comment.
  const title = (opts.title || '').toString();
  const snap = nogginSnapshot(noggin);
  const active = noggin.active;
  const placement = resolvePlacement(snap, opts.placement, 'add');

  let parentKey, position;
  if (placement) {
    ({ parentKey, position } = placementToTarget(snap, placement));
  } else {
    parentKey = active ? active.key : null;
    position = 'end';
  }

  const item = makeItem({ title, parentKey }, ctx);
  const ops = [{ type: 'add', item, parentKey, position }];

  let viewTargetKey = item.key;
  if (opts.goto !== undefined) {
    const projected = projectOps(noggin, ops);
    const projectedNew = findByKey(projected.items, item.key);
    const target = executeGotoOption(projected, projectedNew, opts.goto, 'add');
    ops.push({ type: 'setActive', key: target.key });
    viewTargetKey = target.key;
  }

  await noggin.apply(ops);
  return buildView(nogginSnapshot(noggin), noggin.findByKey(viewTargetKey), {});
}

/** move: relocate an item. Required placement; cycle-checked. */
async function verbMove(noggin, opts = {}) {
  const snap = nogginSnapshot(noggin);
  const placement = resolvePlacement(snap, opts.placement, 'move');
  if (!placement) usage('placement-missing', 'move requires a placement', { verb: 'move' });
  const { kind } = placement;
  // "Into" a link means into the item it stands for.
  const anchor = kind === 'into' ? itemOf(noggin.items, placement.anchor) : placement.anchor;

  let target;
  if (opts.path) target = noggin.resolvePath(opts.path);
  else {
    target = noggin.active;
    if (!target) runtime('no-active-item', 'no active item', { verb: 'move' });
  }

  // Cycle checks.
  if (kind === 'into') {
    if (target.key === anchor.key) {
      runtime('cycle', 'cannot move item into itself', { verb: 'move', path: noggin.pathOf(target), title: target.title, placementKind: kind });
    }
    if (isDescendant(noggin.items, anchor, target)) {
      runtime('cycle', 'cannot move item into its own subtree', { verb: 'move', path: noggin.pathOf(target), title: target.title, placementKind: kind });
    }
  } else {
    if (isDescendant(noggin.items, anchor, target)) {
      runtime('cycle', 'cannot move item next to its own descendant', { verb: 'move', path: noggin.pathOf(target), title: target.title, placementKind: kind });
    }
  }

  // Compute new parentKey + position. For before/after we exclude the
  // target itself from the sibling list so its current position doesn't
  // shift the anchor index.
  let parentKey, position;
  if (kind === 'into') {
    parentKey = anchor.key;
    position = 'end';
  } else if (anchor.key === target.key) {
    // before/after self → silent no-op. Submit a redundant move op
    // anyway so the verb still goes through the normal apply path
    // (keeps event semantics consistent).
    parentKey = target.parentKey ?? null;
    const siblings = _childrenOf(noggin.items, parentKey);
    position = siblings.findIndex((s) => s.key === target.key);
  } else {
    parentKey = anchor.parentKey ?? null;
    const siblings = _childrenOf(noggin.items, parentKey).filter((s) => s.key !== target.key);
    const anchorIdx = siblings.findIndex((s) => s.key === anchor.key);
    position = kind === 'before' ? anchorIdx : anchorIdx + 1;
  }

  const ops = [{ type: 'move', key: target.key, parentKey, position }];
  const projected = projectOps(noggin, ops);
  assertNoLinkLoop(projected.items, 'move');

  let viewTargetKey;
  if (opts.goto !== undefined) {
    const projectedTarget = findByKey(projected.items, target.key);
    const gotoTarget = executeGotoOption(projected, projectedTarget, opts.goto, 'move');
    ops.push({ type: 'setActive', key: gotoTarget.key });
    viewTargetKey = gotoTarget.key;
  } else {
    // Default view target: active (preserved by key) if still exists, else the moved target.
    viewTargetKey = noggin.active ? noggin.active.key : target.key;
  }

  await noggin.apply(ops);
  return buildView(nogginSnapshot(noggin), noggin.findByKey(viewTargetKey), {});
}

/**
 * Resolve a path to the item it names. A path that lands on a link
 * names the item the link stands for. Used by verbs that act on the
 * item itself (goto, done, edit, note) rather than on its placement.
 */
function resolveItemPath(noggin, path) {
  return itemOf(noggin.items, noggin.resolvePath(path));
}

/** goto: make `path` active. */
async function verbGoto(noggin, opts = {}) {
  if (!opts.path) usage('path-required', 'path required', { verb: 'goto' });
  const target = resolveItemPath(noggin, opts.path);
  const ops = [{ type: 'setActive', key: target.key }];
  await noggin.apply(ops);
  return buildView(nogginSnapshot(noggin), noggin.findByKey(target.key), {});
}

/** done: mark target done, then surface active to parent. Idempotent. */
async function verbDone(noggin, opts = {}, ctx) {
  if (opts.goto !== undefined) usage('goto-unsupported', 'goto option is not supported for this verb', { verb: 'done' });

  let target;
  if (opts.path) target = resolveItemPath(noggin, opts.path);
  else {
    target = noggin.active;
    if (!target) runtime('no-active-item', 'no active item', { verb: 'done' });
  }

  const closeOps = buildCloseOps(noggin, target, opts, 'done', ctx);
  const parentKey = target.parentKey ?? null;
  const ops = [...closeOps, { type: 'setActive', key: parentKey }];

  await noggin.apply(ops);
  const newActive = noggin.active;
  const viewTarget = newActive || noggin.findByKey(target.key);
  return buildView(nogginSnapshot(noggin), viewTarget, {});
}

/** pop: done on active, no path argument. */
async function verbPop(noggin, opts = {}, ctx) {
  if (opts && opts.path !== undefined) usage('pop-no-path', 'pop does not take a path; it always operates on the active item', { verb: 'pop' });
  if (opts && opts.goto !== undefined) usage('goto-unsupported', 'goto option is not supported for this verb', { verb: 'pop' });
  if (!noggin.active) runtime('no-active-item', 'no active item', { verb: 'pop' });
  return verbDone(noggin, {
    force: opts.force === true,
    closeAll: opts.closeAll === true,
  }, ctx);
}

/** edit: idempotent mutation of state and/or title. */
async function verbEdit(noggin, opts = {}, ctx) {
  const hasState = typeof opts.done === 'boolean';
  const rawTitle = opts.title;
  const hasTitle = typeof rawTitle === 'string' && rawTitle.trim() !== '';
  if (!hasState && !hasTitle) {
    usage('nothing-to-edit', 'edit requires at least one of done, open, title', { verb: 'edit' });
  }
  const closing = hasState && opts.done === true;
  if (!closing && opts.force === true) {
    usage('option-misused', 'force option only applies when closing an item', { verb: 'edit' });
  }
  if (!closing && opts.closeAll === true) {
    usage('option-misused', 'close-all option only applies when closing an item', { verb: 'edit' });
  }

  let target;
  if (opts.path) target = resolveItemPath(noggin, opts.path);
  else {
    target = noggin.active;
    if (!target) runtime('no-active-item', 'no active item', { verb: 'edit' });
  }

  const ops = [];

  if (hasState) {
    if (opts.done) {
      ops.push(...buildCloseOps(noggin, target, opts, 'edit', ctx));
    } else if (target.done) {
      ops.push({ type: 'set', key: target.key, patch: { done: false } });
    }
  }

  if (hasTitle) {
    const next = rawTitle.toString().trim();
    if (target.title !== next) {
      ops.push({ type: 'set', key: target.key, patch: { title: next } });
    }
  }

  let viewTargetKey = target.key;
  if (opts.goto !== undefined) {
    const projected = projectOps(noggin, ops);
    const projectedTarget = findByKey(projected.items, target.key);
    const gotoTarget = executeGotoOption(projected, projectedTarget, opts.goto, 'edit');
    ops.push({ type: 'setActive', key: gotoTarget.key });
    viewTargetKey = gotoTarget.key;
  }

  if (ops.length > 0) await noggin.apply(ops);
  return buildView(nogginSnapshot(noggin), noggin.findByKey(viewTargetKey), {});
}

/** show: read-only view; --goto activates after. */
async function verbShow(noggin, opts = {}) {
  const target = opts.path ? noggin.resolvePath(opts.path) : noggin.active;
  if (!target) return null;

  let viewTargetKey = target.key;
  if (opts.goto !== undefined) {
    const gotoTarget = executeGotoOption(nogginSnapshot(noggin), target, opts.goto, 'show');
    if (gotoTarget.key !== (noggin.active ? noggin.active.key : null)) {
      await noggin.apply([{ type: 'setActive', key: gotoTarget.key }]);
    }
    viewTargetKey = gotoTarget.key;
  }

  return buildView(nogginSnapshot(noggin), noggin.findByKey(viewTargetKey), {
    includeChildren: opts.includeChildren !== false,
    withSiblings: opts.withSiblings === true,
    withDescendants: opts.withDescendants === true,
  });
}

/** note: append a timestamped note. */
async function verbNote(noggin, opts = {}, ctx) {
  const text = (opts.text || '').toString().trim();
  if (!text) usage('text-required', 'note text required', { verb: 'note' });

  let target;
  if (opts.path) target = resolveItemPath(noggin, opts.path);
  else {
    target = noggin.active;
    if (!target) runtime('no-active-item', 'no active item', { verb: 'note' });
  }

  const ops = [{
    type: 'note',
    key: target.key,
    note: { timestamp: nowIso(ctx), text },
  }];

  let viewTargetKey = target.key;
  if (opts.goto !== undefined) {
    const projected = projectOps(noggin, ops);
    const projectedTarget = findByKey(projected.items, target.key);
    const gotoTarget = executeGotoOption(projected, projectedTarget, opts.goto, 'note');
    ops.push({ type: 'setActive', key: gotoTarget.key });
    viewTargetKey = gotoTarget.key;
  }

  await noggin.apply(ops);
  return buildView(nogginSnapshot(noggin), noggin.findByKey(viewTargetKey), {});
}

/** delete: remove item; --recursive for subtree. */
async function verbDelete(noggin, opts = {}) {
  if (opts.goto !== undefined) usage('goto-unsupported', 'goto option is not supported for this verb', { verb: 'delete' });
  if (!opts.path) usage('path-required', 'path required', { verb: 'delete' });
  const target = noggin.resolvePath(opts.path);
  const targetKey = target.key;
  const targetPath = noggin.pathOf(target);
  const linked = itemOf(noggin.items, target);
  const targetTitle = linked ? linked.title : '';
  const descendants = collectDescendants(noggin.items, target);

  if (descendants.length > 0 && opts.recursive !== true) {
    runtime(
      'has-descendants',
      'item has descendants',
      { verb: 'delete', path: targetPath, title: targetTitle, descendantCount: descendants.length },
    );
  }

  // Deleting a link removes only that placement. Deleting an item also
  // removes every link that points at it or at anything under it.
  const removeKeys = [target.key, ...descendants.map((d) => d.key)];
  const removed = new Set(removeKeys);
  for (const e of noggin.items) {
    if (isLinkEntry(e) && removed.has(e.linkTo) && !removed.has(e.key)) removeKeys.push(e.key);
  }
  const ops = [{ type: 'remove', keys: removeKeys }];

  const activeWasRemoved = noggin.active != null && removeKeys.includes(noggin.active.key);
  if (activeWasRemoved) {
    ops.push({ type: 'setActive', key: target.parentKey ?? null });
  }

  await noggin.apply(ops);

  const newActive = noggin.active;
  return {
    deleted: {
      key: targetKey,
      path: targetPath,
      title: targetTitle,
      ...(isLinkEntry(target) ? { linkTo: target.linkTo } : {}),
    },
    descendantCount: descendants.length,
    view: newActive ? buildView(nogginSnapshot(noggin), newActive, {}) : null,
  };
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
 *   - active is not transferred: dest's active pointer is unchanged
 *   - notes (including system "closed" notes), `done`, and `createdAt`
 *     are preserved verbatim — a copied item looks like the original
 *     work, just under a different location
 *   - same-noggin copy (source === dest) is supported: the entire
 *     tree gets duplicated at the root with fresh keys
 *
 * Returns `{ copied, mapping }` where `mapping` is a `{oldKey: newKey}`
 * dictionary the caller can use to find the dest counterpart of any
 * source item.
 */
async function verbCopy(source, dest, opts = {}, ctx) {
  if (!source || typeof source.apply !== 'function') usage('source-required', 'source noggin required', { verb: 'copy' });
  if (!dest || typeof dest.apply !== 'function') usage('dest-required', 'dest noggin required', { verb: 'copy' });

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
        done: it.done,
        createdAt: it.createdAt,
        notes: it.notes,
      };
    return { type: 'add', item, parentKey: newParentKey, position: 'end' };
  });

  await dest.apply(ops);

  return { copied: ordered.length, mapping };
}

/**
 * link: place a link to an existing item. The link is a second
 * placement of the same item — not a copy. Default placement is the
 * end of the active item's children (top level when nothing is
 * active), like `add`. A path that lands on a link links to that
 * link's item.
 */
async function verbLink(noggin, opts = {}, ctx) {
  if (opts.goto !== undefined) usage('goto-unsupported', 'goto option is not supported for this verb', { verb: 'link' });
  if (!opts.path) usage('path-required', 'path required', { verb: 'link' });
  const target = resolveItemPath(noggin, opts.path);
  const snap = nogginSnapshot(noggin);
  const placement = resolvePlacement(snap, opts.placement, 'link');

  let parentKey, position;
  if (placement) {
    ({ parentKey, position } = placementToTarget(snap, placement));
  } else {
    parentKey = noggin.active ? noggin.active.key : null;
    position = 'end';
  }

  const link = { key: newKey(ctx), parentKey, linkTo: target.key, createdAt: nowIso(ctx) };
  const ops = [{ type: 'add', item: link, parentKey, position }];
  assertNoLinkLoop(projectOps(noggin, ops).items, 'link', link.key);

  await noggin.apply(ops);
  return buildView(nogginSnapshot(noggin), noggin.findByKey(link.key), {});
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
 * Build the op list for closing `target`, enforcing the open-descendant
 * rule unless `force` or `closeAll` opts it out. Shared by `done`,
 * `pop` (via done), and `edit --done`. Does NOT include the setActive
 * op — callers add that if their verb surfaces active.
 */
function buildCloseOps(noggin, target, opts, verb, ctx) {
  const force = opts.force === true;
  const closeAll = opts.closeAll === true;
  const ops = [];
  const ts = nowIso(ctx);

  if (closeAll) {
    // Links are skipped: the item a link points at lives elsewhere, and
    // closing this subtree doesn't close it.
    for (const d of collectDescendants(noggin.items, target)) {
      if (!isLinkEntry(d) && !d.done) {
        ops.push({ type: 'set', key: d.key, patch: { done: true } });
        ops.push({ type: 'note', key: d.key, note: { timestamp: ts, text: CLOSE_NOTE_TEXT } });
      }
    }
  }
  if (!force && !closeAll) {
    const open = countOpenDescendants(noggin.items, target);
    if (open > 0) {
      runtime(
        'open-descendants',
        'item has open descendants',
        { verb, path: noggin.pathOf(target), title: target.title, openCount: open },
      );
    }
  }
  if (!target.done) {
    ops.push({ type: 'set', key: target.key, patch: { done: true } });
    ops.push({ type: 'note', key: target.key, note: { timestamp: ts, text: CLOSE_NOTE_TEXT } });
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
    get active() { return underlying.active; },
    get roots() { return underlying.roots; },
    /** Provider-set descriptor. Surface it on the handle so callers
     *  (UI code, recents lists, tests) don't have to drill through
     *  `describe()` to reach the canonical URL. */
    get location() { return underlying.location; },
    /** Optional provider flag: when truthy, the provider has declared
     *  the noggin read-only and every `apply()` will reject. Surfaced
     *  here so UIs can gate mutation affordances preemptively rather
     *  than catching errors after the fact. */
    get readOnly() { return underlying.readOnly === true; },
    findByKey: (k) => underlying.findByKey(k),
    childrenOf: (k) => underlying.childrenOf(k),
    pathOf: (i) => underlying.pathOf(i),
    resolvePath: (p) => underlying.resolvePath(p),
    tryResolvePath: (p) => underlying.tryResolvePath(p),
    describe: () => underlying.describe(),
    apply(ops) {
      if (disposed) {
        return Promise.reject(new NogginError('noggin: handle disposed', { code: 'disposed', exitCode: 2 }));
      }
      return underlying.apply(ops);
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
  if (a.active !== b.active) return false;
  if (a.items.length !== b.items.length) return false;
  for (let i = 0; i < a.items.length; i++) {
    if (!itemsEqual(a.items[i], b.items[i])) return false;
  }
  return true;
}

function itemsEqual(a, b) {
  if (a === b) return true;
  if (a.key !== b.key) return false;
  if (a.parentKey !== b.parentKey) return false;
  if (a.linkTo !== b.linkTo) return false;
  if (a.title !== b.title) return false;
  if (Boolean(a.done) !== Boolean(b.done)) return false;
  if (a.createdAt !== b.createdAt) return false;
  const an = a.notes || [];
  const bn = b.notes || [];
  if (an.length !== bn.length) return false;
  for (let i = 0; i < an.length; i++) {
    if (an[i].timestamp !== bn[i].timestamp) return false;
    if (an[i].text !== bn[i].text) return false;
  }
  return true;
}

/**
 * Deep-freeze a noggin document. Providers call this on the in-memory
 * cache that's exposed via accessors so consumers can't accidentally
 * mutate it.
 */
export function freezeDocument(doc) {
  for (const item of doc.items) {
    for (const note of item.notes || []) Object.freeze(note);
    Object.freeze(item.notes);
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
 * dependent on each other. `activeChanged` (if present) appears last
 * so listeners can update tree state before re-pointing the cursor.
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
    // Updated (title / done / notes).
    const fields = [];
    if (prevItem.title !== nextItem.title) fields.push('title');
    if (Boolean(prevItem.done) !== Boolean(nextItem.done)) fields.push('done');
    if (!notesEqual(prevItem.notes, nextItem.notes)) fields.push('notes');
    if (fields.length) changes.push({ kind: 'updated', key, fields });
  }

  // Active pointer.
  const prevActive = (prev && prev.active) || null;
  const nextActive = (next && next.active) || null;
  if (prevActive !== nextActive) {
    changes.push({ kind: 'activeChanged', from: prevActive, to: nextActive });
  }

  return changes;
}

function notesEqual(a, b) {
  const an = a || [];
  const bn = b || [];
  if (an.length !== bn.length) return false;
  for (let i = 0; i < an.length; i++) {
    if (an[i].timestamp !== bn[i].timestamp) return false;
    if (an[i].text !== bn[i].text) return false;
  }
  return true;
}
