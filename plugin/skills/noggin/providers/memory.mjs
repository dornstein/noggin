// AUTO-SYNCED FROM engine/providers/memory.mjs — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// Memory provider for noggin.
//
// Registers a provider under the `memory://` scheme. Useful for
// browser-based dev iteration (renderer can load the real engine and
// hit verbs.* with zero divergence from the Electron path) and for
// tests that want a fast, disposable noggin without touching the
// filesystem.
//
// The provider implements the same `Noggin` interface the file provider
// does: deep-frozen in-memory document, a single `apply(ops)` that
// delegates to the engine's shared `applyOps()`, and fan-out
// `onDidChange` / `onDidError`.

import {
  applyOps,
  bindNogginVerbs,
  providers,
  freezeDocument,
  documentsEqual,
  diffDocuments,
  normalizeDocument,
  NogginError,
  SCHEMA_VERSION,
  // Path / tree helpers exported by the engine. We reuse them so the
  // memory provider supports the exact same path grammar as the file
  // provider (`/1/2`, `.`, `..`, `-`, `+`, `-/X`, etc.) with zero
  // duplicated logic.
  resolvePath,
  tryResolvePath,
  pathOf,
  childrenOf,
} from '../noggin-api.mjs';

/** @public Registered for the `memory://` scheme. */
export const memoryProvider = {
  scheme: 'memory',
  async open(location, opts) {
    const label = String(location || '') || 'in-memory';
    const noggin = new MemoryNoggin(label, opts);
    await noggin._init();
    return noggin;
  },
};

providers.register(memoryProvider);

/**
 * @public
 * Convenience: open an in-memory noggin without going through the
 * provider + URL scheme dance. Equivalent to
 * `openNoggin('memory://' + label, opts)`.
 *
 * `opts.initialDocument` (optional) seeds the noggin with an existing
 * `NogginDocument`; otherwise it starts empty.
 */
export async function openMemoryNoggin(opts = {}) {
  const noggin = new MemoryNoggin(opts.label || 'in-memory', opts);
  await noggin._init();
  return noggin;
}

class MemoryNoggin {
  constructor(label, opts = {}) {
    this.location = `memory://${label}`;
    this.readOnly = false;
    this._label = label;
    this._initial = opts.initialDocument || null;
    // Determinism seam: tests can inject a fixed clock (`now`, a Date or
    // a `() => Date`) and id generator (`newKey`, a `() => string`) so
    // timestamps and item keys are reproducible. Threaded to the verbs
    // via `bindNogginVerbs`. Undefined → production wall-clock + random.
    this._verbCtx = (opts.now || opts.newKey)
      ? { now: opts.now, newKey: opts.newKey }
      : undefined;
    /** @type {any} */
    this._doc = { schemaVersion: SCHEMA_VERSION, items: [] };
    /** @type {Set<() => void>} */
    this._changeListeners = new Set();
    /** @type {Set<(err: any) => void>} */
    this._errorListeners = new Set();
    this._disposed = false;
    this._tail = Promise.resolve();

    this.onDidChange = (handler) => {
      this._changeListeners.add(handler);
      return { dispose: () => this._changeListeners.delete(handler) };
    };
    this.onDidError = (handler) => {
      this._errorListeners.add(handler);
      return { dispose: () => this._errorListeners.delete(handler) };
    };

    // Attach bound verb methods (push/add/move/…) so consumers can
    // call `noggin.add(opts)` instead of `verbs.add(noggin, opts)`.
    bindNogginVerbs(this);
  }

  async _init() {
    const seed = this._initial
      ? normalizeDocument(structuredClone(this._initial))
      : { schemaVersion: SCHEMA_VERSION, items: [] };
    this._doc = freezeDocument(seed);
  }

  // ── Read accessors ──────────────────────────────────────────────────
  get items() { return this._doc.items; }
  get roots() { return childrenOf({ items: this._doc.items }, null); }
  get title() { return this._doc.title ?? ''; }
  get instructions() { return this._doc.instructions ?? ''; }
  get skills() { return this._doc.skills ?? []; }
  get collaborators() { return this._doc.collaborators ?? []; }
  get deleted() { return this._doc.deleted ?? []; }

  findByKey(k) { return k ? findByKey(this._doc.items, k) : null; }
  childrenOf(k) { return childrenOf({ items: this._doc.items }, k ?? null); }
  pathOf(item) { return pathOf({ items: this._doc.items }, item); }
  resolvePath(p) {
    return resolvePath({ items: this._doc.items }, p);
  }
  tryResolvePath(p) {
    return tryResolvePath({ items: this._doc.items }, p);
  }

  // ── The only mutator ────────────────────────────────────────────────
  /**
   * Execute an atomic read-plan-apply transaction. Serialized through
   * the tail-promise so concurrent callers never interleave.
   */
  transact(plan) {
    if (this._disposed) {
      return Promise.reject(new NogginError('memory: noggin disposed', { code: 'disposed', exitCode: 2 }));
    }
    if (typeof plan !== 'function') {
      return Promise.reject(new NogginError('transact requires a plan function', { code: 'invalid-op', exitCode: 2 }));
    }
    const run = async () => {
      const preTx = this._doc;
      const planned = plan(preTx);
      const ops = planned && Array.isArray(planned.ops) ? planned.ops : null;
      if (!ops) throw new NogginError('transact plan must return { ops }', { code: 'invalid-op', exitCode: 2 });

      let next = preTx;
      if (ops.length > 0) {
        const working = applyOps(structuredClone(preTx), ops);
        if (!documentsEqual(preTx, working)) {
          next = freezeDocument(working);
        }
      }

      const changes = diffDocuments(preTx, next);
      this._doc = next;
      if (changes.length > 0) this._fireChange(changes);
      const value = typeof planned.result === 'function' ? planned.result(next) : undefined;
      return { value, before: preTx, after: next, changes };
    };
    const next = this._tail.then(run);
    this._tail = next.catch(() => {});
    return next;
  }

  async dispose() {
    if (this._disposed) return;
    this._disposed = true;
    // Settle any in-flight apply before tearing down so callers that
    // raced apply + dispose observe the apply's effects.
    try { await this._tail; } catch { /* swallow */ }
    this._changeListeners.clear();
    this._errorListeners.clear();
  }

  describe() { return this.location; }

  _fireChange(event) {
    for (const h of [...this._changeListeners]) {
      try { h(event); } catch (err) { this._fireError(err); }
    }
  }
  _fireError(err) {
    for (const h of [...this._errorListeners]) {
      try { h(err); } catch { /* ignore */ }
    }
  }
}

function findByKey(items, key) {
  for (const it of items) if (it.key === key) return it;
  return null;
}
