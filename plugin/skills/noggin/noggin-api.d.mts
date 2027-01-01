// AUTO-SYNCED FROM engine/noggin-api.d.mts — DO NOT EDIT HERE.
// Edit the source and run: node scripts/sync-skill.mjs

// Type declarations for noggin-api.mjs.
//
// Hand-written to match the JS implementation; no build step. The .mjs uses
// /// <reference path="./noggin-api.d.mts" /> so editors and tsc --noEmit can
// check usages against this contract.
//
// API stability tiers (TSDoc release tags):
//   @public      — Stable contract. Breaking changes require a major bump.
//   @experimental — Public but the shape may still change.
//   @internal    — Implementation detail; do not depend on this.

// ── Core identifiers ─────────────────────────────────────────────────────────

import type { NogginSkill, SkillAppliesTo, SkillScope } from './skills.mjs';
export type { NogginSkill, SkillAppliesTo, SkillScope };

/** @public Opaque, stable item identifier. Lowercase kebab-case starting with a letter (`a-z`). Treat as an opaque string token; do not assume a generated prefix. */
export type ItemKey = string;

/**
 * @public
 * An outline-number path: 1-based positions from the top level, like
 * `1.2.21` (with an optional trailing dot on human input; emitted paths
 * never have one). Display-only and human-edge input (CLI); programmatic
 * verbs take {@link ItemKey}.
 */
export type ItemPath = string;

/** @public ISO-8601 / RFC 3339 date-time string. */
export type IsoTimestamp = string;

// ── Data model ───────────────────────────────────────────────────────────────

/** @public Discriminator for structured entries in an item's {@link Item.history} log. */
export type HistoryKind =
  | 'created'
  | 'note'
  | 'description'
  | 'status'
  | 'paused'
  | 'archived'
  | 'renamed'
  | 'moved'
  | 'prerequisites'
  | 'attachments'
  | 'linked'
  | 'unlinked'
  | 'deleted'
  | 'restored';

/** @public A file or URL attached to an {@link Item}. */
export interface Attachment {
  /** URL (`https://...`, `file:///...`, `vscode://...`), `~/...`, or POSIX path relative to the git root or noggin directory. */
  target: string;
  /** Optional single-line display label. When omitted, UIs derive the filename or host/path. */
  label?: string;
}

/** @public Common fields shared by every entry in an item's append-only history log. */
export interface HistoryEntryBase {
  timestamp: IsoTimestamp;
  /** Who made the change (e.g. `person:email/me@example.com`, `agent:copilot/<session>`). Omitted on legacy lifted entries. */
  by?: string;
}

/** @public A single structured entry in an item's append-only history log. */
export type HistoryEntry =
  | (HistoryEntryBase & { kind: 'created' })
  | (HistoryEntryBase & { kind: 'note'; text: string })
  | (HistoryEntryBase & { kind: 'description' })
  | (HistoryEntryBase & { kind: 'status'; from?: ItemStatus; to: ItemStatus })
  | (HistoryEntryBase & { kind: 'paused'; paused: boolean })
  | (HistoryEntryBase & { kind: 'archived'; archived: boolean })
  | (HistoryEntryBase & { kind: 'renamed'; from: string; to: string })
  | (HistoryEntryBase & {
      kind: 'moved';
      fromParentKey: ItemKey | null;
      toParentKey: ItemKey | null;
      fromPosition?: number;
      toPosition?: number;
    })
  | (HistoryEntryBase & { kind: 'prerequisites'; added?: ItemKey[]; removed?: ItemKey[] })
  | (HistoryEntryBase & { kind: 'attachments'; added?: string[]; removed?: string[] })
  | (HistoryEntryBase & { kind: 'linked'; parentKey: ItemKey | null })
  | (HistoryEntryBase & { kind: 'unlinked'; parentKey: ItemKey | null })
  | (HistoryEntryBase & { kind: 'deleted' })
  | (HistoryEntryBase & { kind: 'restored' });

/**
 * @public
 * Where an item's work stands. `draft` is pre-committed, `pending`
 * hasn't started, `in_progress` has, `done` is finished.
 */
export type ItemStatus = 'draft' | 'pending' | 'in_progress' | 'done';

/**
 * @public
 * Projected display state of an item, used by `STATE_MARKS`, `show`
 * state filters, and the UI. First match wins: `archived`, `done`,
 * `paused`, `in_progress`, `draft`, `waiting`, `ready`.
 */
export type ItemState = 'draft' | 'ready' | 'waiting' | 'in_progress' | 'paused' | 'done' | 'archived';

/** @public A single work item in the noggin tree. */
export interface Item {
  key: ItemKey;
  parentKey: ItemKey | null;
  title: string;
  /** Optional multi-line Markdown specification / prose body for the item. Omitted when empty. */
  description?: string;
  status: ItemStatus;
  /**
   * True while the item is paused: set aside on purpose, not to be
   * worked on until resumed. Separate from `status`, so resuming
   * restores where the work stood. Omitted when not paused; a done
   * item is never paused.
   */
  paused?: boolean;
  /**
   * True while the item is archived: shelved out of active working
   * memory while remaining in place in `items` and keeping its
   * underlying `status`. Omitted when not archived.
   */
  archived?: boolean;
  createdAt?: IsoTimestamp;
  /** Who created the item (`by` passed to `add`). Omitted on items created before `createdBy` existed. */
  createdBy?: string;
  /**
   * Who made the most recent change to the item: the `by` its verb
   * call passed (free-form, e.g. `person:email/me@example.com` or `agent:copilot/<id>`).
   * Only as accurate as the caller's claim. Omitted on items no verb
   * has stamped.
   */
  lastChangedBy?: string;
  /** When the most recent change was made, from the engine's clock. */
  lastChangedAt?: IsoTimestamp;
  history: HistoryEntry[];
  /**
   * Keys of the item's prerequisites: other items that must be done
   * before this one. Always items, never links; never the item
   * itself; no loops. Omitted when empty. Separate from the tree —
   * children don't inherit their parent's prerequisites.
   */
  after?: ItemKey[];
  /**
   * Files or URLs attached to this item, in insertion order, unique by
   * `target`. Omitted when empty.
   */
  attachments?: Attachment[];
}

/**
 * @public
 * A second placement of an existing item. A link sits in the ordered
 * `items` list like an item — its `parentKey` and sibling position say
 * where it appears, and that position orders it among its siblings —
 * but it is the same item, not a copy: it has no title, status,
 * notes, or children of its own. Verbs that act on the item (`done`,
 * `edit`, `note`, placing something `into` it) follow the link
 * to {@link Link.linkTo}; verbs that act on the placement (`move`,
 * `delete`, `before`/`after` anchors) act on the link itself.
 */
export interface Link {
  key: ItemKey;
  /** Where the link appears; `null` places it at the top level. Never a link. */
  parentKey: ItemKey | null;
  /** Key of the item this link stands for. Always an item, never a link. */
  linkTo: ItemKey;
  createdAt?: IsoTimestamp;
}

/** @public One entry in a noggin's ordered `items` list: an {@link Item} or a {@link Link} to one. */
export type Entry = Item | Link;

/**
 * @public
 * True when `entry` is a {@link Link} rather than an {@link Item}.
 */
export function isLink(entry: Entry | null | undefined): entry is Link;

/**
 * @public
 * True when the item's history shows `collaboratorId` did work on it:
 * added it, wrote a note on it, or started or finished it. Tidying
 * alone (renaming, moving, archiving, editing the description, and so
 * on) doesn't count.
 */
export function isAssociatedWith(item: Item, collaboratorId: string): boolean;

/**
 * @public
 * How many changes in a noggin's history were made by `collaboratorId`,
 * including in items that have since been deleted.
 */
export function countChangesBy(noggin: Pick<Noggin, 'items' | 'deleted'>, collaboratorId: string): number;

/**
 * @public
 * What every person was saved as before noggin could tell people apart.
 * {@link Verbs.replaceCollaborator} turns it into someone in particular.
 */
export declare const LEGACY_PERSON_ID: 'user';

/**
 * @public
 * The two halves of a person's ID, `person:<kind>/<value>`, or null if it
 * isn't one. A kind this version doesn't know is still a person.
 */
export function parsePersonId(id: string | null | undefined): { kind: string; value: string } | null;

/** @public True for anyone who isn't an agent. */
export function isPersonId(id: string | null | undefined): boolean;

/**
 * @public
 * The ID of the person with this email address, or null if it isn't one.
 * Lowercase, so an address typed differently is still the same person.
 */
export function emailPersonId(email: string): string | null;

/**
 * @public
 * Curated, UI-library-agnostic semantic icon identifiers allowed on
 * {@link Collaborator.icon}. Renderers map these 40 IDs to their own icon set
 * (Codicons, Lucide, Fluent, etc.); omitting `icon` uses the harness default.
 */
export declare const COLLABORATOR_ICONS: readonly [
  'bot', 'person', 'team', 'sparkle', 'wand', 'bolt', 'chip', 'bulb',
  'code', 'terminal', 'bug', 'flask', 'tools', 'gear', 'layers', 'package',
  'telescope', 'compass', 'map', 'target', 'book', 'notebook', 'chat', 'search',
  'database', 'server', 'cloud', 'globe', 'shield', 'key', 'pulse', 'graph',
  'rocket', 'flame', 'palette', 'browser', 'megaphone', 'star', 'heart', 'coffee',
];

/** @public One of the 40 library-agnostic semantic collaborator icon identifiers. */
export type CollaboratorIcon = (typeof COLLABORATOR_ICONS)[number];

/**
 * @public
 * A participant recorded in a noggin's `collaborators` list. Created the
 * first time an identity appears in `by` (on a read or write) with an
 * assigned palette slot (`color`, or `null` for neutral). When `icon` is
 * omitted, renderers derive the harness default from `id`.
 */
export interface Collaborator {
  /** Identity string from `by` (e.g. `person:email/me@example.com`, `agent:copilot/<session>`). */
  id: string;
  /** Optional human-readable display name (e.g. chat title), updated when supplied via `byName`. */
  name?: string;
  /** Assigned 0-based palette slot (maps to `--noggin-agent-<color + 1>-fg`), or `null` for neutral. */
  color: number | null;
  /** Optional custom semantic icon identifier. Omitted when using the harness default. */
  icon?: CollaboratorIcon;
  /** Present (`true`) while archived: hidden from active surfaces while preserving name and color for history. */
  archived?: boolean;
}

/**
 * @public
 * The serialized form of a noggin: pure data. The JSON Schema validates
 * this shape; serializers convert it to/from YAML or JSON; providers
 * load and save it.
 */
export interface NogginDocument {
  schemaVersion: number;
  /** Optional single-line display title for this noggin. Omitted when empty. */
  title?: string;
  /**
   * Markdown guidance for agents working on this noggin: how this
   * noggin wants its items kept. Content, not a setting: it travels
   * with the file. Omitted when empty.
   */
  instructions?: string;
  /**
   * Custom on-demand skills scoped to this noggin, in declaration
   * order, unique by lowercase `name`. Omitted when empty.
   */
  skills?: NogginSkill[];
  /**
   * Participants that have read or changed this noggin, in the order
   * they joined. Omitted when empty.
   */
  collaborators?: Collaborator[];
  /**
   * Tombstones of deleted items (excluding links and empty-title drafts).
   * Omitted when empty. Used for undelete (`restore`) and Timeline history.
   */
  deleted?: Item[];
  items: Entry[];
}

/** @public An Item enriched with computed path and 1-based sibling position. */
export interface ItemView extends Item {
  path: ItemPath | null;
  position: number | null;
  /** True when the item isn't done and at least one prerequisite isn't done. */
  waiting: boolean;
  /** The item's prerequisites, in `after` order. */
  prerequisites: PrerequisiteView[];
}

/** @public One of an item's prerequisites, as it appears in an {@link ItemView}. */
export interface PrerequisiteView {
  key: ItemKey;
  path: ItemPath | null;
  title: string;
  status: ItemStatus;
  /** Present (true) while the prerequisite is paused. */
  paused?: boolean;
  /** Present (true) while the prerequisite is archived. */
  archived?: boolean;
  /** The prerequisite's own waiting state (see {@link ItemView.waiting}). */
  waiting: boolean;
}

/**
 * @public
 * A {@link Link} as it appears in a view: its own path and position,
 * plus the target item's path, title, and state for display.
 * Links are always leaves in a view.
 */
export interface LinkView extends Link {
  path: ItemPath | null;
  position: number | null;
  /** Canonical path of the item the link stands for. */
  linkPath: ItemPath | null;
  /** The linked item's title. */
  title: string;
  /** The linked item's status. */
  status: ItemStatus;
  /** Present (true) while the linked item is paused. */
  paused?: boolean;
  /** Present (true) while the linked item is archived. */
  archived?: boolean;
  /** The linked item's waiting state (see {@link ItemView.waiting}). */
  waiting: boolean;
}

/** @public A node in a CurrentTreeView's recursive tree. */
export type ViewNode = (ItemView & { children?: ViewNode[] }) | LinkView;

/**
 * @public
 * Shape returned by every mutating verb and by `verbs.show`.
 * `targetKey` is the item the view focuses on; it's `null` for the
 * whole-tree view `show` returns when called without a path.
 */
export interface CurrentTreeView {
  targetKey: ItemKey | null;
  items: ViewNode[];
}

/** @public Identifying tombstone for a deleted item or link. */
export interface DeletedItem {
  key: ItemKey;
  path: ItemPath | null;
  /** The item's title (for a link, the linked item's title). */
  title: string;
  /** Set when the deleted entry was a link: the item it pointed at. */
  linkTo?: ItemKey;
}

/** @public */
export type PlacementKind = 'before' | 'after' | 'into';

/** @public Placement spec for `add` / `move`. */
export interface Placement {
  kind: PlacementKind;
  /** Key of the anchor item (or link). */
  anchor: ItemKey;
}

/** @public Result of `verbs.delete`. */
/** @public Options for {@link Verbs.restore}. */
export interface RestoreOptions {
  /** Key of the deleted item to restore (along with any descendants deleted with it). */
  key: ItemKey;
  /** Who is restoring the item (e.g. `'person:email/me@example.com'`, `'agent:copilot/<session>'`). */
  by?: string;
  /** Optional display name for the collaborator record. */
  byName?: string;
}

/** @public Result of {@link Verbs.restore}. */
export interface RestoreResult {
  restoredKey: ItemKey;
  restoredCount: number;
  path: ItemPath;
  title: string;
}

export interface DeleteResult {
  deleted: DeletedItem;
  descendantCount: number;
  view: CurrentTreeView | null;
}

// ── Errors ───────────────────────────────────────────────────────────────────

/** @public Closed-ish union of error codes. New codes are non-breaking. */
export type NogginErrorCode =
  | 'noggin-error'
  | 'no-file'
  | 'no-location'
  | 'no-scheme'
  | 'no-provider'
  | 'key-required'
  | 'invalid-key'
  | 'item-not-found'
  | 'path-not-found'
  | 'path-required'
  | 'cycle'
  | 'placement-missing'
  | 'placement-invalid'
  | 'title-required'
  | 'invalid-title'
  | 'text-required'
  | 'nothing-to-edit'
  | 'option-misused'
  | 'has-descendants'
  | 'open-descendants'
  | 'unarchived-descendants'
  | 'open-prerequisites'
  | 'invalid-note'
  | 'invalid-op'
  | 'invalid-document'
  | 'unsupported-schema'
  | 'lock-timeout'
  | 'io'
  | 'source-required'
  | 'dest-required'
  | 'by-required'
  | 'id-required'
  | 'invalid-skill'
  | 'skill-not-found'
  | 'duplicate-skill';

/**
 * @public
 * Structured payload attached to `NogginError.data`. Each error
 * `code` carries a known set of fields (best-effort — additional
 * fields are non-breaking). Hosts that render user-facing strings
 * key off `code` and read fields from here.
 *
 * Engine `message` is a short host-neutral fact for logs and
 * fallback. Hosts SHOULD prefer their own catalog (see e.g.
 * `cli/error-messages.mjs`, `@noggin/ui/errors`) over showing
 * `message` directly.
 *
 * Common fields:
 *   - `verb`     — the verb name where the error originated (e.g. `'move'`).
 *   - `path`     — absolute path of the item involved.
 *   - `title`    — the item's title at the time of the error.
 *   - `detail`   — free-form supplementary text (e.g. underlying I/O message).
 *
 * Code-specific fields (illustrative; treat as additive):
 *   - `open-descendants`: `{ verb, path, title, openCount }`
 *   - `open-prerequisites`: `{ verb, path, title, openCount, prerequisites }`
 *                         — path/title name the item that is waiting (the
 *                         target, or with `closeAll` a descendant being
 *                         closed); `prerequisites` lists its open ones as
 *                         `{ key, path, title }`
 *   - `has-descendants`:  `{ verb, path, title, descendantCount }`
 *   - `cycle`:            `{ verb, path, title, placementKind }`; for a link
 *                         that would put an item inside itself (directly
 *                         or through other links),
 *                         `{ verb, path, title, link: true }` (path/title
 *                         name the linked item); for a prerequisite that
 *                         would make an item wait on itself,
 *                         `{ verb, path, title, prerequisite: true,
 *                         prerequisitePath, prerequisiteTitle }`
 *   - `path-not-found`:   `{ path, detail }`
 *   - `no-provider`:      `{ scheme?, location }`
 *   - `placement-invalid`: `{ verb, kind }`
 *   - `invalid-document`: `{ key?, parentKey?, prerequisite? }`
 *   - `invalid-title`:    `{ verb }` — the title spans more than one line
 *   - `invalid-note`:     `{ timestamp? }` — the note has no RFC 3339 timestamp
 */
export interface NogginErrorData {
  readonly verb?: string;
  readonly path?: string;
  readonly title?: string;
  readonly detail?: string;
  readonly openCount?: number;
  readonly unarchivedCount?: number;
  readonly descendantCount?: number;
  readonly placementKind?: 'before' | 'after' | 'into';
  readonly kind?: string;
  readonly scheme?: string;
  readonly location?: string;
  readonly key?: string;
  readonly parentKey?: string;
  readonly position?: unknown;
  readonly opType?: string;
  readonly prerequisites?: ReadonlyArray<{ key: ItemKey; path: ItemPath | null; title: string }>;
  readonly prerequisite?: unknown;
  readonly prerequisitePath?: string;
  readonly prerequisiteTitle?: string;
  readonly [extra: string]: unknown;
}

/** @public Thrown by every engine function on usage/state errors. */
export class NogginError extends Error {
  readonly code: NogginErrorCode | string;
  /** Mirrors the CLI exit code (1 = runtime/state, 2 = usage/parse/invalid). */
  readonly exitCode: number;
  /** Frozen, structured payload. See {@link NogginErrorData}. */
  readonly data: Readonly<NogginErrorData>;
  constructor(message: string, opts?: { code?: string; exitCode?: number; data?: NogginErrorData });
}

// ── Constants ────────────────────────────────────────────────────────────────

/** @public Current `schemaVersion` written into a `NogginDocument`. */
export const SCHEMA_VERSION: number;

/** @public Current `envelopeVersion` stamped onto every response envelope. */
export const RESPONSE_ENVELOPE_VERSION: number;

/** @public @deprecated Renamed to `RESPONSE_ENVELOPE_VERSION`. */
export const JSON_SCHEMA_VERSION: number;

// ── Eventing primitives ─────────────────────────────────────────────────────

/** @public Disposable returned by event subscriptions. */
export interface Disposable { dispose(): void }

/** @public vscode-style event subscribe function. */
export type Event<T> = (handler: (e: T) => void) => Disposable;

// ── Change events ───────────────────────────────────────────────────────────

/**
 * @public
 * One observable change to a Noggin. The vocabulary is deliberately
 * small and decoupled from `AtomicOp`: listeners observe *what
 * changed*, not *which op caused it*.
 *
 * `position` is the 0-based index among siblings of `parentKey`. For
 * `moved`, `from` describes the position in the document before the
 * change and `to` after.
 */
export type ItemChange =
  | { kind: 'added'; key: ItemKey; parentKey: ItemKey | null; position: number }
  | { kind: 'removed'; key: ItemKey }
  | {
      kind: 'moved';
      key: ItemKey;
      from: { parentKey: ItemKey | null; position: number };
      to: { parentKey: ItemKey | null; position: number };
    }
  | {
      kind: 'updated';
      key: ItemKey;
      fields: Array<'title' | 'description' | 'status' | 'paused' | 'archived' | 'history' | 'after' | 'attachments' | 'createdBy' | 'lastChangedBy' | 'lastChangedAt'>;
    };

/**
 * @public
 * A change to the document itself rather than to an item. `instructions`
 * means the noggin's {@link NogginDocument.instructions} changed; read
 * the new text from {@link Noggin.instructions}. `collaborators` means
 * the noggin's {@link NogginDocument.collaborators} list changed; read
 * the updated list from {@link Noggin.collaborators}.
 */
export type DocumentChange = { kind: 'title' } | { kind: 'instructions' } | { kind: 'skills' } | { kind: 'collaborators' } | { kind: 'deleted' };

/**
 * @public
 * Payload of `Noggin.onDidChange`. A flat list of every shift between
 * the previous document state and the current one.
 *
 * The shape is provider-agnostic: every provider fires `ChangeEvent`
 * (a list of {@link ItemChange}s and {@link DocumentChange}s) for both
 * in-process mutations and externally-observed reloads. Listeners
 * receive the same value regardless of which side caused the change.
 *
 * The list is empty only when a problem reported through
 * {@link Noggin.onDidError} is over and nothing is different from before
 * it. Any change event means an earlier problem no longer applies.
 */
export type ChangeEvent = readonly (ItemChange | DocumentChange)[];

// ── Noggin (interface) ──────────────────────────────────────────────────────

/**
 * @public
 * A live noggin. The handle every consumer uses to drive verbs and
 * read state — independent of whether the noggin lives in this
 * process or behind an RPC transport.
 *
 * Two implementations satisfy this shape today:
 *
 *   - In-process providers (`MemoryNoggin`, `FileNoggin` etc.). They
 *     also satisfy the wider {@link NogginStore} contract, which adds
 *     the atomic `apply()` primitive that verbs use internally.
 *   - `RemoteNoggin` from `@noggin/rpc`, which dispatches verbs over
 *     a JSON-RPC transport. Local accessors stay synchronous because
 *     `RemoteNoggin` mirrors the server's state into a memory noggin
 *     and reconciles on each `noggin.changed` notification.
 *
 * Storage-tracking contract:
 *   - Accessors always reflect the latest known state.
 *   - `onDidChange` fires after every mutation (in-process, externally
 *     observed, or remote). After it fires, accessors are up to date.
 *
 * Verb method semantics mirror the free `verbs.*(noggin, opts)`
 * namespace: same option shapes, same return types, same error codes.
 * They're convenience bindings — `noggin.add(opts)` is identical to
 * `verbs.add(noggin, opts)` for in-process callers. Hosts and UI
 * components should prefer the methods so the same code works against
 * any noggin.
 */
export interface Noggin {
  // ── Read accessors (sync) ──────────────────────────────────────────
  /** Every entry — items and links — in document order. */
  readonly items: readonly Entry[];
  readonly roots: readonly Entry[];
  /** The noggin's instructions (markdown), or `''` when it has none. */
  readonly title?: string;
  readonly instructions: string;
  /** Custom skills stored on this noggin. Empty when none. */
  readonly skills: readonly NogginSkill[];
  /** Participants recorded on this noggin, in the order they joined. */
  readonly collaborators: readonly Collaborator[];
  /** Deleted items available for restore. Empty when none. */
  readonly deleted?: readonly Item[];

  findByKey(k: ItemKey | null | undefined): Entry | null;
  childrenOf(k: ItemKey | null | undefined): readonly Entry[];
  pathOf(item: Entry | null | undefined): ItemPath | null;
  /** Resolve a path to the entry at that position (a path landing on a
   *  link returns the link; descending through a link continues into
   *  the linked item's children). */
  tryResolvePath(p: ItemPath): Entry | null;

  // ── Bound verb methods ─────────────────────────────────────────────
  // Each one that changes something can be stopped. See CancelOptions.

  /** Create one or more items (optionally nested subtrees): at the end of the top level, or at `placement`. */
  add(opts: AddOptions, cancel?: CancelOptions): Promise<AddResult>;
  /** Relocate an item under a new parent / among siblings. */
  move(opts: MoveOptions, cancel?: CancelOptions): Promise<CurrentTreeView>;
  /** Mark the target done (appends a close note). Idempotent. */
  done(opts: DoneOptions, cancel?: CancelOptions): Promise<CurrentTreeView>;
  /** Idempotent mutation of an item's status, pause, title, and/or prerequisites. */
  edit(opts: EditOptions, cancel?: CancelOptions): Promise<CurrentTreeView>;
  /** With a path, render that item in context (spine + peers + first-level children); without one, the whole tree. */
  show(opts?: ShowOptions): Promise<CurrentTreeView>;
  /** Append a timestamped note to an item. */
  note(opts: NoteOptions, cancel?: CancelOptions): Promise<CurrentTreeView>;
  /** Remove an item (and optionally its subtree), or remove a link. */
  delete(opts: DeleteOptions, cancel?: CancelOptions): Promise<DeleteResult>;
  restore(opts: RestoreOptions, cancel?: CancelOptions): Promise<RestoreResult>;
  /** Show an existing item in a second place (a {@link Link}). */
  link(opts: LinkOptions, cancel?: CancelOptions): Promise<CurrentTreeView>;
  /** Replace the noggin's instructions, or append a paragraph to them. */
  setTitle(opts: TitleOptions, cancel?: CancelOptions): Promise<TitleResult>;
  setInstructions(opts: InstructionsOptions, cancel?: CancelOptions): Promise<InstructionsResult>;
  /** Create, update, or rename a custom skill stored on this noggin. */
  setSkill(opts: SetSkillOptions, cancel?: CancelOptions): Promise<SetSkillResult>;
  /** Delete a custom skill stored on this noggin by name. */
  deleteSkill(opts: DeleteSkillOptions, cancel?: CancelOptions): Promise<DeleteSkillResult>;
  /** Archive (`archived: true`, default) or restore (`archived: false`) a collaborator record. */
  archiveCollaborator(opts: ArchiveCollaboratorOptions, cancel?: CancelOptions): Promise<ArchiveCollaboratorResult>;
  /** Customize or reset a collaborator's palette color and/or semantic icon. */
  setCollaboratorAppearance(opts: SetCollaboratorAppearanceOptions, cancel?: CancelOptions): Promise<SetCollaboratorAppearanceResult>;

  replaceCollaborator(opts: ReplaceCollaboratorOptions, cancel?: CancelOptions): Promise<ReplaceCollaboratorResult>;

  // ── Lifecycle + events ─────────────────────────────────────────────
  /** Release provider resources. After dispose the noggin is unusable. */
  dispose(): Promise<void>;

  /** Human-readable description of where this noggin lives. Not machine-parseable. */
  describe(): string;

  /**
   * The noggin's URI (e.g. `file:///work/today.yaml`, `memory://scratch`,
   * `localstorage://groceries`). The same noggin has the same one however
   * it was opened, so use it to identify the noggin.
   */
  readonly location: string;

  /**
   * When `true`, the provider has declared this noggin read-only.
   * Every `apply()` call will reject with
   * `NogginError({ code: 'read-only' })`. UIs read this to gate
   * mutation affordances preemptively rather than waiting for a
   * failed round-trip.
   *
   * A provider is responsible for keeping the noggin's in-memory
   * state in sync with its backing store on its own — via watchers
   * for the fast path plus polling as a safety net. There is no
   * `refresh()` verb because callers shouldn't need to know when a
   * provider might have missed an external change: they observe
   * `onDidChange` and trust the accessors.
   */
  readonly readOnly: boolean;

  /**
   * Address of what this noggin is stored in, for a person to look at: a
   * `file://` or `http(s)://` URI that a host can open. Set by the
   * provider, and absent when there is nothing to show (`memory://`,
   * `localstorage://`). UIs offer "View source" only when it's present.
   *
   * `location` identifies the noggin and isn't always something that can
   * be opened, so don't derive one from the other.
   */
  readonly sourceUri?: string;

  readonly onDidChange: Event<ChangeEvent>;
  readonly onDidError: Event<NogginError>;
}

/** @public Result of planning an atomic transaction inside {@link NogginStore.transact}. */
export interface TransactionPlan<R = void> {
  readonly ops: readonly AtomicOp[];
  /** Optional result builder, given the frozen post-apply document before it's saved. It can't be async. */
  readonly result?: (after: Readonly<NogginDocument>) => R;
}

/** @public Outcome of a committed {@link NogginStore.transact} call. */
export interface TransactionResult<R = void> {
  readonly value: R;
  /** Authoritative document snapshot as loaded inside the lock before this transaction's ops ran. */
  readonly before: Readonly<NogginDocument>;
  /** Frozen document snapshot after this transaction's ops ran and persisted. */
  readonly after: Readonly<NogginDocument>;
  /** Observable changes produced strictly by this transaction (`diffDocuments(before, after)`). */
  readonly changes: ChangeEvent;
}

/**
 * @public
 * The provider-side contract: a {@link Noggin} plus the atomic
 * `transact(plan)` primitive that verbs use to read, validate, and
 * compose state changes inside the provider's lock, and the
 * throwing-on-miss `resolvePath` companion to
 * {@link Noggin.tryResolvePath}.
 *
 * In-process providers (memory, file, localstorage) implement this.
 * `RemoteNoggin` does not — `transact` runs locally against the
 * backing store, which the wire protocol doesn't model.
 *
 * The `verbs.*(noggin, opts)` namespace consumes `NogginStore`. UI
 * code and gestures take a plain {@link Noggin} and call the bound
 * verb methods on it instead.
 */
export interface NogginStore extends Noggin {
  /**
   * Atomically load fresh state, run `plan(doc)`, apply its `ops`, and persist.
   * The only write primitive.
   *
   * - `plan` may be run more than once, each time on fresh state, and only its
   *   last run is saved. It must be safe to repeat.
   * - If `plan`, its `ops`, or its `result` fails, nothing is saved.
   * - If saving itself fails, nothing was saved, unless the provider can't be
   *   sure. Then its message says so.
   * - It can be stopped until it's saved. See {@link CancelOptions}.
   */
  transact<R = void>(
    plan: (doc: Readonly<NogginDocument>) => TransactionPlan<R>,
    cancel?: CancelOptions,
  ): Promise<TransactionResult<R>>;
  /** Resolve a path, throwing `NogginError('path-not-found')` on miss. */
  resolvePath(p: ItemPath): Entry;
}

// ── Atomic ops ──────────────────────────────────────────────────────────────

/**
 * @public
 * Atomic state mutations. Every change to a noggin's state goes through
 * one of these. Verbs compose op lists; providers execute them
 * atomically via `NogginStore.transact(plan)`.
 *
 * `position` is the 0-based index among siblings of `parentKey`, or
 * the literal string `'end'` to append.
 */
export type AtomicOp =
  | { type: 'add'; item: Entry; parentKey?: ItemKey | null; position?: number | 'end'; placement?: Placement }
  | { type: 'remove'; keys: readonly ItemKey[] }
  | {
      type: 'set';
      key: ItemKey;
      patch: {
        title?: string;
        description?: string | null;
        status?: ItemStatus;
        paused?: boolean;
        archived?: boolean;
        after?: ItemKey[];
        attachments?: Attachment[];
        lastChangedBy?: string;
        lastChangedAt?: IsoTimestamp;
      };
    }
  | { type: 'history'; key: ItemKey; entry: HistoryEntry }
  | { type: 'move'; key: ItemKey; parentKey?: ItemKey | null; position?: number | 'end'; placement?: Placement }
  | { type: 'setTitle'; title: string }
  | { type: 'setInstructions'; text: string }
  | { type: 'setSkill'; skill: NogginSkill; renameFrom?: string }
  | { type: 'deleteSkill'; name: string }
  | { type: 'recordCollaborator'; id: string; name?: string }
  | { type: 'archiveCollaborator'; id: string; archived: boolean }
  | { type: 'setCollaboratorAppearance'; id: string; color?: number | null; icon?: CollaboratorIcon | null }
  | { type: 'replaceCollaborator'; from: string; to: string; name?: string }
  | { type: 'recordDeleted'; items: readonly Item[] }
  | { type: 'removeDeleted'; keys: readonly ItemKey[] };

/**
 * @public
 * Apply a list of `AtomicOp`s to a `NogginDocument` in-place, then
 * validate. Used by providers inside their `apply()`; also useful for
 * offline document manipulation. Throws `NogginError` if any op
 * references missing data or the resulting document is malformed.
 */
export function applyOps(doc: NogginDocument, ops: readonly AtomicOp[]): NogginDocument;

/**
 * @public
 * Validate a document's structural invariants. Throws `NogginError`
 * with code `'invalid-document'` on failure.
 */
export function validateDocument(doc: NogginDocument): void;

/**
 * @public
 * Normalize a parsed document in-place: stamp schemaVersion, normalize
 * notes, strip legacy fields.
 */
export function normalizeDocument(doc: NogginDocument): NogginDocument;

/**
 * @internal Used by serializers and `applyOps`. Throws `invalid-history`
 * unless the entry has a valid RFC 3339 timestamp and known `kind`.
 */
export function normalizeHistoryEntry(entry: Record<string, unknown>): HistoryEntry;

/**
 * @internal Used by serializers and `normalizeDocument`. Normalizes
 * `item.history` or transparently lifts legacy `item.notes` into `item.history`.
 */
export function normalizeItemHistory(
  item: Record<string, unknown>,
  fail?: (message: string, data?: Record<string, unknown>) => never,
): HistoryEntry[];

/**
 * @public
 * Structural equality between two documents. Used by providers to
 * decide whether an external change actually changed anything.
 */
export function documentsEqual(a: NogginDocument, b: NogginDocument): boolean;

/**
 * @public
 * Deep-freeze a document so accessors can return references without
 * worrying about consumer mutation.
 */
export function freezeDocument(doc: NogginDocument): NogginDocument;

/**
 * @public
 * Compute the changes between two document snapshots. Pure; doesn't
 * mutate either input. Used by providers to fire `onDidChange` with a
 * concrete payload.
 */
export function diffDocuments(prev: NogginDocument, next: NogginDocument): (ItemChange | DocumentChange)[];

/**
 * @public Make a key for a new item: `ctx.newKey`'s if it has one.
 */
export function newKey(ctx?: VerbContext): string;

/**
 * @internal For providers: run a `transact` plan on a frozen document, without saving.
 */
export function runTransactionPlan<R = void>(
  before: Readonly<NogginDocument>,
  plan: (doc: Readonly<NogginDocument>) => TransactionPlan<R>,
): TransactionResult<R>;

/**
 * @public
 * Runs tasks one at a time, in order: what a {@link NogginStore} needs to make
 * its `transact` calls wait for each other. A task whose `signal` is aborted
 * while it's still waiting never runs, and doesn't hold up the ones after it.
 */
export function createQueue(): {
  run<T>(task: () => T | Promise<T>, signal?: AbortSignal): Promise<T>;
  /** Resolves when nothing's left. */
  idle(): Promise<void>;
};

// ── Verbs ───────────────────────────────────────────────────────────────────

/**
 * @public
 * How to stop a change that's still being made, for example because another
 * process is saving the same file.
 *
 * Aborting `signal` either stops the change completely or comes too late, and
 * never leaves it half done. If it's stopped, nothing was saved, and the call
 * rejects with the signal's `reason`. If it was already saved, the call resolves
 * as usual.
 */
export interface CancelOptions {
  signal?: AbortSignal;
}

/** @public Optional context for a verb: stopping it, and observing or fixing what it does. */
export interface VerbContext extends CancelOptions {
  /** Determinism seam: fixed clock for reproducible timestamps in
   *  tests. A `Date` (fixed) or `() => Date` (advancing). Defaults to
   *  the wall clock. */
  now?: Date | (() => Date);
  /** Determinism seam: id generator for new item keys (`() => string`).
   *  Defaults to a timestamp+random key. */
  newKey?: () => string;
  /** Optional observer invoked after a verb's transaction commits,
   *  receiving the exact locked pre/post transaction snapshots and diff
   *  (excluding concurrent writes from other sessions). */
  onTransaction?: (tx: TransactionResult<unknown>) => void;
}

/**
 * @public
 * The `by` option every mutating verb takes: who is making the change.
 * Free-form; hosts fill it in so the human never types it (`user` for
 * UIs and the CLI, `agent:<host>` for agent tools). The verb stamps it
 * as {@link Item.lastChangedBy} on every item it changes.
 *
 * Required at runtime: a verb called without it throws
 * `NogginError('by-required')`. It's optional in the type only because
 * a calling layer can fill it in for every call — a noggin-rpc client
 * opened with `by`, for example — so code above that layer doesn't
 * pass it.
 */
export interface AttributionOptions {
  by?: string;
  /** Optional human-readable display name (e.g. chat title) stored on the collaborator record. */
  byName?: string;
}

/**
 * @public
 * One item node to create in an {@link Verbs.add} call (either as a
 * single root or inside `items` / `children`).
 */
export interface AddItemInput {
  /** Single-line item title. */
  title: string;
  /** Optional multi-line Markdown description for the item. */
  description?: string;
  /**
   * Optional local handle for intra-batch prerequisites. Must start with `%`
   * (matching `/^%[a-zA-Z0-9][a-zA-Z0-9_-]*$/`), unique within the batch, and
   * discarded once real keys are generated.
   */
  ref?: string;
  /** Initial status (defaults to `'pending'`). */
  status?: ItemStatus;
  /** Pause the item on creation (refused when `status` is `'done'`). */
  paused?: boolean;
  /** Initial prose notes to record on the item. */
  notes?: string[];
  /** Files or URLs to attach (bare target strings or `{ target, label? }`). */
  attachments?: Array<string | Attachment>;
  /** Keys of existing items (links resolve to their target item) or `%ref`s from this batch. */
  prerequisites?: string[];
  /** Nested child items to create under this item in order. */
  children?: AddItemInput[];
}

/**
 * @public
 * Options for {@link Verbs.add}: pass either single-root item fields
 * (`title`, optional `children`, `status`, `paused`, `notes`, `attachments`,
 * `prerequisites`, `ref`) or a non-empty sibling list `items` (mutually
 * exclusive with top-level item fields).
 */
export type AddOptions =
  | (AttributionOptions & AddItemInput & { placement?: Placement; items?: never })
  | (AttributionOptions & {
      /** Sibling root items (each optionally with nested `children`) placed in order. */
      items: readonly AddItemInput[];
      placement?: Placement;
      title?: never;
      description?: never;
      ref?: never;
      status?: never;
      paused?: never;
      notes?: never;
      attachments?: never;
      prerequisites?: never;
      children?: never;
    });

/**
 * @public
 * Result of {@link Verbs.add}. Extends {@link CurrentTreeView}: `targetKey`
 * is the single or first created root and `items` expands every added root
 * and its newly created descendants.
 */
export interface AddResult extends CurrentTreeView {
  /** Keys of every item created by this call, in pre-order document sequence. */
  addedKeys: ItemKey[];
  /** Mapping of supplied `%ref` handles to their generated keys. Omitted when no refs were supplied. */
  refs?: Record<string, ItemKey>;
}
/** @public */
export interface MoveOptions extends AttributionOptions { key: ItemKey; placement: Placement }

/**
 * @public
 * Shared shape for closing (`done`, or `edit` with status `done`).
 * Closing an item with open descendants or open prerequisites is
 * refused unless one of these says otherwise.
 */
export interface CloseOptions {
  /** Close anyway, leaving open descendants and open prerequisites as they are. */
  force?: boolean;
  /** Close every open descendant too. Never closes prerequisites. */
  closeAll?: boolean;
}

/** @public */
export interface DoneOptions extends CloseOptions, AttributionOptions { key: ItemKey }

/** @public */
export interface EditOptions extends CloseOptions, AttributionOptions {
  key: ItemKey;
  /**
   * New status (`draft`, `pending`, `in_progress`, or `done`). `done`
   * closes the item like the `done` verb (same refusals, and it lifts
   * any pause).
   */
  status?: ItemStatus;
  /**
   * Pause (`true`) or resume (`false`) the item. A done item can't be
   * paused. Leaves `status` as it is.
   */
  paused?: boolean;
  /**
   * Archive (`true`) or unarchive (`false`) the item. Archiving an item
   * with unarchived descendants is refused with `unarchived-descendants`
   * unless `subtree` or `force` is true. Leaves `status` and `paused` as
   * they are.
   */
  archived?: boolean;
  /**
   * Apply `archived` to the item's descendants too (all unarchived
   * non-link descendants when archiving; all archived non-link
   * descendants when unarchiving). Only valid when `archived` is set.
   */
  subtree?: boolean;
  title?: string;
  /**
   * Set or replace the item's multi-line Markdown description.
   * Pass an empty/blank string or `null` to clear it.
   */
  description?: string | null;
  /**
   * Keys of items to add as prerequisites. A key naming a link adds
   * the linked item. Already-listed ones are skipped. A prerequisite
   * that would make the item wait on itself is refused with `cycle`.
   */
  addPrerequisites?: ItemKey[];
  /** Keys of prerequisites to remove (applied before adds). Unlisted ones are skipped. */
  removePrerequisites?: ItemKey[];
  /**
   * Files or URLs to attach to the item (bare target strings or `{ target, label? }`).
   * Deduplicated by `target`; re-adding an existing target with a label updates the label.
   */
  addAttachments?: Array<string | Attachment>;
  /** Attachment `target` strings to remove (applied before adds). Unlisted ones are skipped. */
  removeAttachments?: string[];
}

/** @public */
export interface ShowOptions {
  key?: ItemKey;
  includeChildren?: boolean;
  withDescriptions?: boolean;
  withNotes?: boolean;
  withHistory?: boolean;
  withSiblings?: boolean;
  withDescendants?: boolean;
  /** Keep only items whose projected {@link ItemState} is in this list (plus ancestors needed as path context). */
  includeStates?: readonly ItemState[];
  /** Omit items whose projected {@link ItemState} is in this list (unless needed as path context for a matching descendant). */
  excludeStates?: readonly ItemState[];
  /** Optional caller identity; when supplied on a writable noggin, records the collaborator. */
  by?: string;
  /** Optional human-readable display name (e.g. chat title) stored on the collaborator record. */
  byName?: string;
}
/** @public */
export interface NoteOptions extends AttributionOptions { key: ItemKey; text: string }
/** @public */
export interface DeleteOptions extends AttributionOptions { key: ItemKey; recursive?: boolean }

/**
 * @public
 * Options for {@link Verbs.link}. `key` names the item to link to (a
 * link key names that link's item). Without `placement` the link goes
 * at the end of the top level. An `into` anchor that is a link means
 * into the linked item.
 */
export interface LinkOptions extends AttributionOptions { key: ItemKey; placement?: Placement }

/**
 * @public
 * Options for {@link Verbs.setTitle}. Takes no `by`: document metadata
 * carries no attribution.
 */
export interface TitleOptions {
  /** Single-line display title for the noggin. Empty or whitespace-only clears it. */
  title: string;
}

/** @public Result of {@link Verbs.setTitle}. */
export interface TitleResult {
  /** The noggin's title after the change, or `''` when cleared. */
  title: string;
}

/**
 * @public
 * Options for {@link Verbs.setInstructions}. Takes no `by`: the
 * instructions carry no attribution.
 */
export interface InstructionsOptions {
  /**
   * The new instructions (markdown). Replacing with empty or
   * whitespace-only text removes them; appending requires text.
   */
  text: string;
  /** Add `text` as a new paragraph after the current instructions instead of replacing them. */
  append?: boolean;
}

/** @public Result of {@link Verbs.setInstructions}. */
export interface InstructionsResult {
  /** The noggin's instructions after the change, or `''` when it has none. */
  instructions: string;
}

/**
 * @public
 * Options for {@link Verbs.setSkill}. Takes no `by`: document-level skills
 * carry no attribution.
 */
export interface SetSkillOptions {
  /** Lowercase kebab-case skill name (1–64 chars). */
  name: string;
  /** Optional single-line summary shown in menus and agent catalogs. */
  description?: string;
  /** Where the skill can be invoked (`'noggin'`, `'item'`, or `'both'`). Defaults to `'noggin'`. */
  scope?: SkillScope;
  /** Which items the skill is offered on. Saving replaces the whole skill, so omitting this clears it. */
  appliesTo?: SkillAppliesTo;
  /** Non-empty Markdown instructions executed when the skill runs. */
  body: string;
  /** Existing skill name to rename in place (preserves declaration order). */
  renameFrom?: string;
}

/** @public Result of {@link Verbs.setSkill}. */
export interface SetSkillResult {
  /** The normalized skill record that was saved. */
  skill: NogginSkill;
  /** All custom skills on this noggin after the change. */
  skills: NogginSkill[];
}

/**
 * @public
 * Options for {@link Verbs.deleteSkill}. Takes no `by`.
 */
export interface DeleteSkillOptions {
  /** Name of the custom skill to delete (matched case-insensitively). */
  name: string;
}

/** @public Result of {@link Verbs.deleteSkill}. */
export interface DeleteSkillResult {
  /** Name of the skill that was deleted. */
  deleted: string;
  /** Remaining custom skills on this noggin after the change. */
  skills: NogginSkill[];
}

/**
 * @public
 * Options for {@link Verbs.archiveCollaborator}. Takes no `by`: archiving
 * or restoring a collaborator record does not record a collaborator.
 */
export interface ArchiveCollaboratorOptions {
  /** Collaborator `id` to archive or restore (e.g. `'agent:copilot/<session>'`, `'person:email/me@example.com'`). */
  id: string;
  /** Set `true` (default) to archive, or `false` to restore. */
  archived?: boolean;
}

/** @public Result of {@link Verbs.archiveCollaborator}. */
export interface ArchiveCollaboratorResult {
  /** Collaborator `id` that was targeted. */
  id: string;
  /** Target archived state requested (`true` for archive, `false` for restore). */
  archived: boolean;
  /** True when a matching collaborator changed state, false when absent or already in that state. */
  changed: boolean;
}

/**
 * @public
 * Options for {@link Verbs.setCollaboratorAppearance}. Takes no `by`:
 * appearance customization does not record a collaborator.
 */
export interface SetCollaboratorAppearanceOptions {
  /** Collaborator `id` to update (e.g. `'agent:copilot/<session>'`, `'person:email/me@example.com'`). */
  id: string;
  /** Palette slot (`0..5`), `null` for neutral, `'default'` to restore automatic assignment, or omit to leave unchanged. */
  color?: number | null | 'default';
  /** Semantic icon identifier from {@link COLLABORATOR_ICONS}, `null` to clear back to the harness default, or omit to leave unchanged. */
  icon?: CollaboratorIcon | null;
}

/** @public Result of {@link Verbs.setCollaboratorAppearance}. */
export interface SetCollaboratorAppearanceResult {
  /** Collaborator `id` that was targeted. */
  id: string;
  /** Resulting palette slot, or `null` for neutral. */
  color: number | null;
  /** Resulting custom semantic icon, omitted when using the harness default. */
  icon?: CollaboratorIcon;
  /** True when the collaborator changed, false when absent or already matching. */
  changed: boolean;
}

/**
 * @public
 * Options for {@link Verbs.replaceCollaborator}. Takes no `by`: it says who
 * made the old changes, and isn't one itself.
 */
export interface ReplaceCollaboratorOptions {
  /** Collaborator `id` to replace, such as {@link LEGACY_PERSON_ID}. */
  from: string;
  /** Collaborator `id` to give its changes to. If they're already a collaborator, they keep their color and icon. */
  to: string;
  /** Display name for `to`. */
  name?: string;
}

/** @public Result of {@link Verbs.replaceCollaborator}. */
export interface ReplaceCollaboratorResult {
  from: string;
  to: string;
  /** False when nothing was saved under `from`. */
  changed: boolean;
}

/**
 * @public
 * The single verb implementation, shared by every provider. Each verb
 * runs inside `noggin.transact(plan)` so reads, invariant checks, and
 * `AtomicOp[]` compilation execute atomically on the locked document,
 * returning the resulting view (or a `DeleteResult` for delete).
 *
 * Verb behavior contracts (done appends a close note, close
 * refusals, cycle checks, etc.) live here.
 * Providers do not implement verbs.
 *
 * The `noggin` parameter is typed as {@link NogginStore} because
 * verbs need the atomic `apply()` primitive only providers expose.
 * UI/host code typically calls the bound verb methods on
 * {@link Noggin} instead (which delegate here for in-process nogins,
 * and dispatch over RPC for `RemoteNoggin`).
 */
export interface Verbs {
  /** Create one or more items (optionally nested subtrees): at the end of the top level, or at `placement`. */
  add(noggin: NogginStore, opts: AddOptions, ctx?: VerbContext): Promise<AddResult>;
  /** Relocate an item under a new parent / among siblings. */
  move(noggin: NogginStore, opts: MoveOptions, ctx?: VerbContext): Promise<CurrentTreeView>;
  /** Mark the target done (appends a close note). Idempotent. */
  done(noggin: NogginStore, opts: DoneOptions, ctx?: VerbContext): Promise<CurrentTreeView>;
  /** Idempotent mutation of an item's status, pause, title, and/or prerequisites. */
  edit(noggin: NogginStore, opts: EditOptions, ctx?: VerbContext): Promise<CurrentTreeView>;
  /** With a path, render that item in context (spine + peers + first-level children); without one, the whole tree. */
  show(noggin: NogginStore, opts?: ShowOptions, ctx?: VerbContext): Promise<CurrentTreeView>;
  /** Append a timestamped note to an item. */
  note(noggin: NogginStore, opts: NoteOptions, ctx?: VerbContext): Promise<CurrentTreeView>;
  /** Remove an item (and optionally its subtree), or remove a link.
   *  Deleting an item also removes every link to it or to anything
   *  under it. */
  delete(noggin: NogginStore, opts: DeleteOptions, ctx?: VerbContext): Promise<DeleteResult>;
  restore(noggin: NogginStore, opts: RestoreOptions, ctx?: VerbContext): Promise<RestoreResult>;
  /**
   * Place a {@link Link} to an existing item. Rejects with `cycle` if
   * the link would put an item inside itself (directly, or through
   * other links). Returns the view targeted at the new link.
   */
  link(noggin: NogginStore, opts: LinkOptions, ctx?: VerbContext): Promise<CurrentTreeView>;
  /**
   * Append every item from `source` into `dest` (whole-noggin,
   * append-only). New keys are generated; notes (including system
   * notes like "closed"), status, paused, and `createdAt` are preserved
   * verbatim. The copies are stamped as changed by `opts.by`.
   * Source is read-only. Same-noggin copy is supported.
   */
  copy(source: NogginStore, dest: NogginStore, opts: CopyOptions, ctx?: VerbContext): Promise<CopyResult>;
  /**
   * Replace the noggin's {@link NogginDocument.instructions}, or append
   * a paragraph to them. Read them with {@link Noggin.instructions}.
   */
  setTitle(noggin: NogginStore, opts: TitleOptions, ctx?: VerbContext): Promise<TitleResult>;
  setInstructions(noggin: NogginStore, opts: InstructionsOptions, ctx?: VerbContext): Promise<InstructionsResult>;
  /** Create, update, or rename a custom skill in {@link NogginDocument.skills}. */
  setSkill(noggin: NogginStore, opts: SetSkillOptions, ctx?: VerbContext): Promise<SetSkillResult>;
  /** Delete a custom skill from {@link NogginDocument.skills} by name. */
  deleteSkill(noggin: NogginStore, opts: DeleteSkillOptions, ctx?: VerbContext): Promise<DeleteSkillResult>;
  /**
   * Archive (`archived: true`, default) or restore (`archived: false`) a
   * collaborator record in {@link NogginDocument.collaborators} by `id`.
   * Idempotent: targeting an absent id or one already in the requested state
   * is a no-op returning `{ id, archived, changed: false }`.
   */
  archiveCollaborator(noggin: NogginStore, opts: ArchiveCollaboratorOptions, ctx?: VerbContext): Promise<ArchiveCollaboratorResult>;
  /**
   * Customize or reset a collaborator's palette color and/or semantic icon in
   * {@link NogginDocument.collaborators} by `id`. Idempotent: targeting an
   * absent id or one already matching the requested appearance is a no-op.
   */
  setCollaboratorAppearance(noggin: NogginStore, opts: SetCollaboratorAppearanceOptions, ctx?: VerbContext): Promise<SetCollaboratorAppearanceResult>;

  replaceCollaborator(noggin: NogginStore, opts: ReplaceCollaboratorOptions, ctx?: VerbContext): Promise<ReplaceCollaboratorResult>;
}

/** @public Options for {@link Verbs.copy}. */
export interface CopyOptions extends AttributionOptions {}

/** @public Result of {@link Verbs.copy}. */
export interface CopyResult {
  /** Number of items appended to dest. */
  copied: number;
  /** Map from source item key → new key in dest. */
  mapping: Record<string, string>;
}

/** @public The singleton verbs object. See {@link Verbs}. */
export const verbs: Verbs;

/**
 * @public
 * Attach bound verb methods (`add`, `move`, `done`, ...) onto a
 * noggin instance, returning it with the wider {@link Noggin}
 * surface added. Each method forwards to the matching
 * `verbs.*(noggin, opts)` free function with the noggin pre-bound.
 *
 * The input only needs to satisfy the parts the verbs use at runtime
 * — accessors + `apply(ops)` (i.e. the non-verb parts of
 * {@link NogginStore}). Providers call this in their constructors so
 * consumers can use the convenient `noggin.add(opts)` form without
 * an explicit adapter. Idempotent — methods are own-properties, so
 * re-attaching is safe.
 */
export function bindNogginVerbs<T>(noggin: T): T & Noggin;

// ── Provider registry ──────────────────────────────────────────────────────

/** @public A noggin provider: claims a scheme prefix, opens a {@link NogginStore}. */
export interface NogginProvider {
  readonly scheme: string;
  open(location: string, opts?: object): Promise<NogginStore>;
}

/** @public Registry interface. The exported `providers` is the singleton. */
export interface NogginProviderRegistry {
  register(provider: NogginProvider): void;
  unregister(scheme: string): boolean;
  get(scheme: string): NogginProvider | null;
  list(): readonly { scheme: string }[];
}

/** @public The process-wide noggin provider registry. */
export const providers: NogginProviderRegistry;

/**
 * @public
 * Open a noggin by URI. The scheme prefix (e.g. `file://`,
 * `localstorage://`, `memory://`) selects the provider. There is no
 * default provider — a URI without a scheme throws `code: 'no-scheme'`.
 *
 * Hosts that take user input as a bare filesystem path (file
 * dialogs, drop targets, CLI flags) must convert it to a `file://`
 * URI (or use `openFileNoggin` from `@noggin/engine/providers/file`
 * directly) before calling this.
 *
 * Repeated calls with the same location return distinct handles that
 * share the same underlying provider instance: a mutation through one
 * handle is observed by the other (including its `onDidChange`), and
 * the underlying provider is torn down only after every handle has
 * been disposed. Pass `opts.shared = false` to bypass this dedupe and
 * get an independent provider instance.
 */
export function openNoggin(
  location: string,
  opts?: { readonly shared?: boolean } & Record<string, unknown>,
): Promise<NogginStore>;

// ── Public utilities ────────────────────────────────────────────────────────

/**
 * @public
 * Resolve a path or key against a doc-shaped `{items}` snapshot.
 * Throws `NogginError('path-not-found')` if the path doesn't resolve.
 */
export function resolvePath(snapshot: { items: readonly Entry[] }, p: ItemPath): Entry;

/** @public Like `resolvePath` but returns `null` instead of throwing. */
export function tryResolvePath(snapshot: { items: readonly Entry[] }, p: ItemPath): Entry | null;

/** @public Compute the outline-number path (e.g. `1.2.3`) for an item or link. */
export function pathOf(snapshot: { items: readonly Entry[] }, item: Entry | null | undefined): ItemPath | null;

/** @public Direct children of `parentKey` (null = roots), in tree order. */
export function childrenOf(snapshot: { items: readonly Entry[] }, parentKey: ItemKey | null | undefined): Entry[];

/**
 * @public
 * Build a CurrentTreeView for `target`. Pure; does not mutate.
 * Accepts a noggin or a `{items}` doc-shape.
 */
export function buildView(
  snapshot: { items: readonly Entry[] },
  target: Entry,
  opts?: { includeChildren?: boolean; withSiblings?: boolean; withDescendants?: boolean }
): CurrentTreeView;

// ── Response envelope ───────────────────────────────────────────────────────

/** @public */
export interface SuccessEnvelope<T = unknown> {
  status: 'ok';
  envelopeVersion: number;
  verb: string | null;
  data: T;
}

/** @public */
export interface ErrorEnvelope {
  status: 'error';
  envelopeVersion: number;
  verb: string | null;
  error: {
    code: NogginErrorCode | string;
    message: string;
    exitCode: number;
    /** Structured payload mirroring {@link NogginError.data}. Omitted
     *  when the underlying error carries no data fields. */
    data?: NogginErrorData;
  };
}

/** @public */
export type JsonEnvelope<T = unknown> = SuccessEnvelope<T> | ErrorEnvelope;

/** @public */
export function formatSuccess<T>(opts: { verb?: string; data?: T }): SuccessEnvelope<T>;

/** @public */
export function formatError(opts: { verb?: string; error: unknown }): ErrorEnvelope;

// ── Text format ──────────────────────────────────────────────────────────────

/**
 * @public
 * The one-character mark for each item state, used in the text tree
 * and the UI. The state shown is the first that applies: archived,
 * done, paused, in progress, draft, waiting, ready.
 */
export const STATE_MARKS: Readonly<{
  archived: '⌹';
  done: '✓';
  paused: '⦷';
  in_progress: '◑';
  draft: '◌';
  waiting: '⊖';
  ready: '○';
}>;

/** @public Options for {@link formatTree} and {@link formatTarget}. */
export interface FormatTreeOptions {
  /**
   * Show item descriptions (`- description:`) for the view's target and
   * everything rendered under it, or for every item when the view has no target.
   * Automatically included when `notes` or `history` is true.
   */
  descriptions?: boolean;
  /**
   * Show prose note entries (`kind === 'note'`). {@link formatTree} shows them
   * for the view's target and everything rendered under it, or for every item
   * when the view has no target.
   */
  notes?: boolean;
  /**
   * Show the full structured history (`- history:`) for the view's target and
   * everything rendered under it, or for every item when the view has no target.
   * Supersedes `notes` when both are true.
   */
  history?: boolean;
}

/**
 * @public
 * Render a view, or a list of view nodes, as the text tree agents read.
 * One row per entry, two spaces of indent per level; every row ends in
 * a newline and an empty tree is the empty string. Each item shows its
 * prerequisites; notes show only with `opts.notes`.
 *
 * ```text
 * - 1 ◑ Ship text results [i-20261205-142652-5bbd21]
 *   - prerequisites:
 *     - 2 ✓ Lock the grammar [i-20261205-145257-00b122]
 *   - 1.1 ○ Write the formatter [i-20261205-150102-0a1b2c]
 * ```
 */
export function formatTree(view: CurrentTreeView | readonly ViewNode[], opts?: FormatTreeOptions): string;

/**
 * @public
 * Render only a view's target, without children: its row and
 * prerequisites, plus notes with `opts.notes`. This is what a verb
 * that changes an item reports. Empty string when there's no target.
 */
export function formatTarget(view: CurrentTreeView | null, opts?: FormatTreeOptions): string;

/**
 * @public
 * Render the result of {@link Verbs.add} as a text tree: every newly created
 * root and its full added subtree, starting at depth 0 with real outline
 * paths and keys. For a single leaf item this matches {@link formatTarget}.
 */
export function formatAddResult(result: AddResult | CurrentTreeView | null, opts?: FormatTreeOptions): string;

/**
 * @public
 * One sentence describing a `delete` result, e.g.
 * `Deleted 1.2 "Fix parser" and its 3 descendants.` or
 * `Deleted the link at 2.3 to "Fix parser".`
 */
export function formatDeleteResult(result: DeleteResult): string;

/**
 * @public
 * One line describing an error, e.g.
 * `Error (open-descendants): item has open descendants; path="1.2", openCount=3`.
 * Accepts a {@link NogginError} or an {@link ErrorEnvelope}'s `error`.
 * `data.verb` is left out; other data fields follow as `name=<JSON value>`.
 */
export function formatErrorText(error: { code: string; message: string; data?: NogginErrorData }): string;
