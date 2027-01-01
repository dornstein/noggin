// Collaborator presence & row activity.
//
// Presence is defined once via `PRESENCE_THRESHOLDS` (active ≤ 5 s,
// recent ≤ 30 s, idle ≤ 10 min, inactive > 10 min) and drives both
// collaborator chips (from `lastActiveAt`) and live tree-row indicators
// (`ActivityTracker`, which steps through the same tiers and clears once a
// row becomes `inactive`).

import { useEffect, useState } from 'react';
import { LEGACY_PERSON_ID, isLink, isPersonId, parsePersonId, type ChangeEvent, type CollaboratorIcon, type Item, type Noggin } from '@noggin/engine';
import { nogginSettingsKey, type CollaboratorAttachment, type CollaboratorReading } from '@noggin/settings';
import type { NogginNode } from './types';

/** Formal collaborator presence tiers, ordered from most to least recent. */
export type PresenceLevel = 'active' | 'recent' | 'idle' | 'inactive';

export interface PresenceThreshold {
  readonly level: PresenceLevel;
  readonly label: string;
  /** Maximum elapsed age in ms for this tier (`Infinity` for `inactive`). */
  readonly maxAgeMs: number;
}

/** Single source of truth for collaborator presence thresholds. */
export const PRESENCE_THRESHOLDS: readonly PresenceThreshold[] = [
  { level: 'active',   label: 'Active',   maxAgeMs: 5_000 },
  { level: 'recent',   label: 'Recent',   maxAgeMs: 30_000 },
  { level: 'idle',     label: 'Idle',     maxAgeMs: 10 * 60_000 },
  { level: 'inactive', label: 'Inactive', maxAgeMs: Infinity },
] as const;

export const PRESENCE_LABEL: Readonly<Record<PresenceLevel, string>> = {
  active: 'Active',
  recent: 'Recent',
  idle: 'Idle',
  inactive: 'Inactive',
};

/** Classify an elapsed age in milliseconds into its {@link PresenceLevel}. */
export function presenceLevelForAge(ageMs: number): PresenceLevel {
  const clamped = Number.isFinite(ageMs) ? Math.max(0, ageMs) : Infinity;
  for (const tier of PRESENCE_THRESHOLDS) {
    if (clamped <= tier.maxAgeMs) return tier.level;
  }
  return 'inactive';
}

function parseTimestampMs(ts: string | number | undefined): number | null {
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : null;
  if (!ts) return null;
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Classify when someone was last active (ISO string or epoch ms) into its {@link PresenceLevel}. */
export function presenceLevelOf(lastActive: string | number | undefined, now = Date.now()): PresenceLevel {
  const seenMs = parseTimestampMs(lastActive);
  if (seenMs === null) return 'inactive';
  return presenceLevelForAge(now - seenMs);
}

/**
 * Milliseconds until `lastActive` crosses into the next presence tier, or
 * `null` when it is already `inactive` (or unparseable). Used to schedule
 * exact tier transitions without polling.
 */
export function nextPresenceChangeMs(lastActive: string | number | undefined, now = Date.now()): number | null {
  const seenMs = parseTimestampMs(lastActive);
  if (seenMs === null) return null;
  const age = Math.max(0, now - seenMs);
  for (const tier of PRESENCE_THRESHOLDS) {
    if (age <= tier.maxAgeMs) {
      if (!Number.isFinite(tier.maxAgeMs)) return null;
      return Math.max(1, tier.maxAgeMs - age + 1);
    }
  }
  return null;
}

/**
 * What the app showing the noggin knows about a collaborator, besides what
 * the noggin says. None of it is in the noggin.
 */
export interface LiveCollaboratorActivity {
  /** True while the collaborator is actively executing (pins presence to `'active'`). */
  readonly busy?: boolean;
  /** ISO timestamp of the collaborator's latest activity, in this noggin or not. */
  readonly lastActivityAt?: string;
  /** The item it read last, in any noggin. */
  readonly reading?: CollaboratorReading;
  /**
   * Where its session last worked, for when {@link ConnectedSessionInfo} doesn't
   * say. Given only for sessions of this app.
   */
  readonly workspace?: string;
  readonly worktree?: boolean;
  readonly branch?: string;
  /** What its session made or looked at, newest first. Given only for sessions of this app. */
  readonly attachments?: readonly CollaboratorAttachment[];
}

/** Collaborator ID -> in-memory live activity state. */
export type LiveCollaboratorPresenceMap = ReadonlyMap<string, LiveCollaboratorActivity>;

interface LastChanges {
  /** The latest change of any item, including ones since deleted. */
  at: string;
  /** The latest changed item that still exists. */
  item?: { key: string; at: string };
}

const lastChangesByItems = new WeakMap<object, ReadonlyMap<string, LastChanges>>();

/** Each collaborator's latest changes, from what the noggin's items say. */
function lastChangesIn(noggin: Noggin): ReadonlyMap<string, LastChanges> {
  // A noggin replaces `items` whenever it changes.
  const known = lastChangesByItems.get(noggin.items);
  if (known) return known;
  const byCollaborator = new Map<string, LastChanges>();
  const record = (by: string | undefined, at: string | undefined, key: string | null) => {
    if (!by || !at || parseTimestampMs(at) === null) return;
    const last = byCollaborator.get(by);
    if (!last) {
      byCollaborator.set(by, { at, ...(key ? { item: { key, at } } : {}) });
      return;
    }
    if (isNewer(at, last.at)) last.at = at;
    if (key && (!last.item || isNewer(at, last.item.at))) last.item = { key, at };
  };
  const recordItem = (item: Item, isDeleted: boolean) => {
    const key = isDeleted ? null : item.key;
    record(item.lastChangedBy, item.lastChangedAt, key);
    for (const entry of item.history ?? []) record(entry.by, entry.timestamp, key);
  };
  for (const entry of noggin.items) {
    if (!isLink(entry)) recordItem(entry as Item, false);
  }
  for (const item of noggin.deleted ?? []) recordItem(item, true);
  lastChangesByItems.set(noggin.items, byCollaborator);
  return byCollaborator;
}

function isNewer(at: string, than: string | undefined): boolean {
  return (parseTimestampMs(at) ?? -Infinity) > (parseTimestampMs(than) ?? -Infinity);
}

/** The newer of two timestamps, either of which may be missing or unreadable. */
export function newerTimestamp(a: string | undefined, b: string | undefined): string | undefined {
  return b && isNewer(b, a) ? b : a;
}

/**
 * When a collaborator was last active: its latest change in this noggin, or
 * something newer the app knows of. The only answer to this in the UI.
 */
export function lastActiveAt(noggin: Noggin | null | undefined, by: string, live?: LiveCollaboratorActivity): string | undefined {
  return newerTimestamp(noggin ? lastChangesIn(noggin).get(by)?.at : undefined, live?.lastActivityAt);
}

/** A collaborator's {@link PresenceLevel}, from {@link lastActiveAt} and whether it's busy. */
export function presenceOf(
  noggin: Noggin | null | undefined,
  by: string,
  live?: LiveCollaboratorActivity,
  now = Date.now(),
): PresenceLevel {
  if (live?.busy) return 'active';
  return presenceLevelOf(lastActiveAt(noggin, by, live), now);
}

/** Milliseconds until {@link presenceOf} changes, or `null` when it won't by itself. */
export function presenceOfChangesInMs(
  noggin: Noggin | null | undefined,
  by: string,
  live?: LiveCollaboratorActivity,
  now = Date.now(),
): number | null {
  if (live?.busy) return null;
  return nextPresenceChangeMs(lastActiveAt(noggin, by, live), now);
}

function isSameNoggin(a: string, b: string): boolean {
  if (a === b) return true;
  try {
    return nogginSettingsKey(a) === nogginSettingsKey(b);
  } catch {
    return false;
  }
}

/** The item a collaborator read last, if that was in this noggin and it still exists. */
export function readingIn(noggin: Noggin, live: LiveCollaboratorActivity | undefined): { item: Item; at: string } | undefined {
  const reading = live?.reading;
  if (!reading || !isSameNoggin(reading.nogginUri, noggin.location)) return undefined;
  const entry = noggin.findByKey(reading.key);
  return entry && !isLink(entry) ? { item: entry as Item, at: reading.at } : undefined;
}

/** Active row tiers (a row clears once its touch becomes `inactive`). */
export type ActivityPhase = Exclude<PresenceLevel, 'inactive'>;

/** Whether a collaborator's attention came from a read or a mutation. */
export type RowActivityKind = 'read' | 'write';

/** One collaborator's attention cursor: phase, identity, color, icon, action kind, and target item key. */
export interface RowActivity {
  /** How recently the item was touched. Stays `'idle'` while an older touch still shows. */
  phase: ActivityPhase;
  /** The collaborator's own presence, which can be fresher than its last touch of an item. */
  presence?: PresenceLevel;
  /** The collaborator's identity (`user`, `agent:copilot/<session>`, etc.). */
  by: string;
  /** Optional display name (e.g. chat title) persisted on the collaborator record. */
  name?: string;
  /** 0-based palette slot (`--noggin-agent-<color + 1>-fg`), or `null` for neutral. */
  color: number | null;
  /** Codicon name for the collaborator (persisted on the noggin, or {@link AGENT_ICON}). */
  icon: string;
  /** Whether this attention is from a targeted read (`show(key)`) or a write (default `'write'`). */
  kind?: RowActivityKind;
  /** Target item key being attended to (present on collaborator-keyed attention maps). */
  targetKey?: string;
  /** Timestamp of this attention action (ISO-8601). */
  at?: string;
}

/**
 * Current collaborator attention map.
 * `projectItemActivity` / `useAgentActivity` returns one entry per active
 * collaborator (keyed by collaborator `by`, with `targetKey` naming the item).
 */
export type ItemActivity = ReadonlyMap<string, RowActivity>;

/** A collaborator attention cursor placed onto a concrete visible tree row. */
export interface PlacedRowActivity extends RowActivity {
  kind: RowActivityKind;
  targetKey: string;
  /** Visible tree row id where the chip renders (either the item row or its nearest collapsed ancestor). */
  renderedRowId: string;
  /** True when the target item is inside a collapsed branch and the chip is parked on an ancestor row. */
  parkedOnAncestor: boolean;
}

/** Palette size: tokens.css defines `--noggin-agent-1-fg` through `--noggin-agent-6-fg`. */
export const AGENT_COLOR_COUNT = 6;
export const AGENT_ICON = 'copilot';

export interface AgentIdentity {
  by: string;
  name?: string;
  /** 0-based palette slot when persisted in `noggin.collaborators`, or `null` for neutral. */
  color: number | null;
  icon: string;
}

const EMPTY: ItemActivity = new Map();

export interface AgentChange {
  key: string;
  by: string;
}

/**
 * The items in `changes` that an agent changed, with who changed each. An
 * item counts when the change stamped it (it was added, or its
 * `lastChangedAt` moved) and the stamp is an agent's (`agent:…`). Items
 * that only shifted because a sibling was added, moved, or deleted aren't
 * stamped, so they don't count.
 */
export function agentChanges(noggin: Pick<Noggin, 'findByKey'>, changes: ChangeEvent): AgentChange[] {
  const found: AgentChange[] = [];
  for (const change of changes) {
    const stamped = change.kind === 'added'
      || (change.kind === 'updated' && (change.fields.includes('lastChangedAt') || change.fields.includes('lastChangedBy')));
    if (!stamped) continue;
    const entry = noggin.findByKey(change.key);
    const by = entry && 'lastChangedBy' in entry ? entry.lastChangedBy : undefined;
    if (by && by.startsWith('agent:')) found.push({ key: change.key, by });
  }
  return found;
}

/**
 * Hands out palette colors to identities. A released color goes to the
 * back of the free queue, and an identity that comes back gets its old
 * color if it's still free. With every color taken, identities share.
 */
class ColorPool {
  private readonly free: number[];
  private readonly held = new Map<string, number>();
  private readonly lastHeld = new Map<string, number>();
  private readonly references = new Map<string, number>();
  private shared = 0;

  constructor(private readonly size: number) {
    this.free = Array.from({ length: size }, (_, i) => i);
  }

  acquire(id: string): number {
    this.references.set(id, (this.references.get(id) ?? 0) + 1);
    const have = this.held.get(id);
    if (have !== undefined) return have;
    const prev = this.lastHeld.get(id);
    const at = prev === undefined ? -1 : this.free.indexOf(prev);
    const color = at >= 0 ? this.free.splice(at, 1)[0]
      : this.free.length > 0 ? this.free.shift()!
      : this.shared++ % this.size;
    this.held.set(id, color);
    this.lastHeld.set(id, color);
    return color;
  }

  release(id: string): void {
    const count = this.references.get(id) ?? 0;
    if (count > 1) {
      this.references.set(id, count - 1);
      return;
    }
    this.references.delete(id);
    const color = this.held.get(id);
    if (color === undefined) return;
    this.held.delete(id);
    if (![...this.held.values()].includes(color)) this.free.push(color);
  }

  colorOf(id: string): number {
    return this.held.get(id) ?? 0;
  }

}

const pools = new WeakMap<Noggin, ColorPool>();

function poolFor(noggin: Noggin): ColorPool {
  let pool = pools.get(noggin);
  if (!pool) {
    pool = new ColorPool(AGENT_COLOR_COUNT);
    pools.set(noggin, pool);
  }
  return pool;
}

/** Metadata for one selectable semantic collaborator icon. */
export interface CollaboratorIconOption {
  readonly id: CollaboratorIcon;
  readonly codicon: string;
  readonly role: string;
  readonly group: string;
}

/** 40 library-agnostic semantic icons offered in the collaborator appearance picker (5 rows × 8 cols). */
export const COLLABORATOR_ICON_OPTIONS: readonly CollaboratorIconOption[] = [
  // Row 1 — Identity & AI
  { id: 'bot',       codicon: 'robot',              role: 'Bot / Agent',     group: 'Identity & AI' },
  { id: 'person',    codicon: 'account',            role: 'Person',          group: 'Identity & AI' },
  { id: 'team',      codicon: 'organization',       role: 'Team',            group: 'Identity & AI' },
  { id: 'sparkle',   codicon: 'sparkle',            role: 'AI / Creative',   group: 'Identity & AI' },
  { id: 'wand',      codicon: 'wand',               role: 'Magic / Auto',    group: 'Identity & AI' },
  { id: 'bolt',      codicon: 'zap',                role: 'Automation',      group: 'Identity & AI' },
  { id: 'chip',      codicon: 'chip',               role: 'Compute',         group: 'Identity & AI' },
  { id: 'bulb',      codicon: 'lightbulb',          role: 'Ideas / Arch',    group: 'Identity & AI' },
  // Row 2 — Code & Quality
  { id: 'code',      codicon: 'code',               role: 'Code',            group: 'Code & Quality' },
  { id: 'terminal',  codicon: 'terminal',           role: 'CLI / Ops',       group: 'Code & Quality' },
  { id: 'bug',       codicon: 'bug',                role: 'Bug fix',         group: 'Code & Quality' },
  { id: 'flask',     codicon: 'beaker',             role: 'Testing / QA',    group: 'Code & Quality' },
  { id: 'tools',     codicon: 'tools',              role: 'Refactor',        group: 'Code & Quality' },
  { id: 'gear',      codicon: 'gear',               role: 'Config / Core',   group: 'Code & Quality' },
  { id: 'layers',    codicon: 'layers',             role: 'Architecture',    group: 'Code & Quality' },
  { id: 'package',   codicon: 'package',            role: 'Package / Build', group: 'Code & Quality' },
  // Row 3 — Research & Docs
  { id: 'telescope', codicon: 'telescope',          role: 'Research',        group: 'Research & Docs' },
  { id: 'compass',   codicon: 'compass',            role: 'Planning',        group: 'Research & Docs' },
  { id: 'map',       codicon: 'map',                role: 'Roadmap',         group: 'Research & Docs' },
  { id: 'target',    codicon: 'target',             role: 'Goal / Focus',    group: 'Research & Docs' },
  { id: 'book',      codicon: 'book',               role: 'Docs',            group: 'Research & Docs' },
  { id: 'notebook',  codicon: 'notebook',           role: 'Notes',           group: 'Research & Docs' },
  { id: 'chat',      codicon: 'comment-discussion', role: 'Discussion',      group: 'Research & Docs' },
  { id: 'search',    codicon: 'search',             role: 'Investigate',     group: 'Research & Docs' },
  // Row 4 — Systems & Security
  { id: 'database',  codicon: 'database',           role: 'Data / DB',       group: 'Systems & Security' },
  { id: 'server',    codicon: 'server',             role: 'Server',          group: 'Systems & Security' },
  { id: 'cloud',     codicon: 'cloud',              role: 'Cloud / Infra',   group: 'Systems & Security' },
  { id: 'globe',     codicon: 'globe',              role: 'Web / Net',       group: 'Systems & Security' },
  { id: 'shield',    codicon: 'shield',             role: 'Security',        group: 'Systems & Security' },
  { id: 'key',       codicon: 'key',                role: 'Auth / Keys',     group: 'Systems & Security' },
  { id: 'pulse',     codicon: 'pulse',              role: 'Perf / Health',   group: 'Systems & Security' },
  { id: 'graph',     codicon: 'graph',              role: 'Analytics',       group: 'Systems & Security' },
  // Row 5 — Ship & Design
  { id: 'rocket',    codicon: 'rocket',             role: 'Release / Ship',  group: 'Ship & Design' },
  { id: 'flame',     codicon: 'flame',              role: 'Hotfix / Urgent', group: 'Ship & Design' },
  { id: 'palette',   codicon: 'paintcan',           role: 'UI / Styling',    group: 'Ship & Design' },
  { id: 'browser',   codicon: 'browser',            role: 'Frontend',        group: 'Ship & Design' },
  { id: 'megaphone', codicon: 'megaphone',          role: 'Comms / Launch',  group: 'Ship & Design' },
  { id: 'star',      codicon: 'star-full',          role: 'Priority',        group: 'Ship & Design' },
  { id: 'heart',     codicon: 'heart',              role: 'Polish',          group: 'Ship & Design' },
  { id: 'coffee',    codicon: 'coffee',             role: 'Side-quest',      group: 'Ship & Design' },
] as const;

const SEMANTIC_ICON_TO_CODICON: Readonly<Record<string, string>> = Object.fromEntries(
  COLLABORATOR_ICON_OPTIONS.map((opt) => [opt.id, opt.codicon]),
);

/** Metadata for one selectable collaborator color swatch. */
export interface CollaboratorColorOption {
  readonly slot: number | null;
  readonly name: string;
  readonly cssVar: string | null;
}

/** Noggin's 6 contrast-safe agent palette colors plus Neutral (`null`). */
export const COLLABORATOR_COLOR_OPTIONS: readonly CollaboratorColorOption[] = [
  { slot: 0,    name: 'Teal',    cssVar: 'var(--noggin-agent-1-fg)' },
  { slot: 1,    name: 'Magenta', cssVar: 'var(--noggin-agent-2-fg)' },
  { slot: 2,    name: 'Blue',    cssVar: 'var(--noggin-agent-3-fg)' },
  { slot: 3,    name: 'Orange',  cssVar: 'var(--noggin-agent-4-fg)' },
  { slot: 4,    name: 'Green',   cssVar: 'var(--noggin-agent-5-fg)' },
  { slot: 5,    name: 'Purple',  cssVar: 'var(--noggin-agent-6-fg)' },
  { slot: null, name: 'Neutral', cssVar: null },
] as const;

/** Up to two letters for a name or an email address, like "PS" for Priya Shah. */
function initialsOf(name: string): string {
  const words = name.replace(/@.*/, '').split(/[\s._-]+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  const letters = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words;
  return letters.map((word) => [...word].find((c) => /[\p{L}\p{N}]/u.test(c))!.toLocaleUpperCase()).join('');
}

/**
 * What `Icon` draws for a collaborator: a codicon, or `initials:PS` for a
 * person. The icon someone chose for them wins.
 */
export function collaboratorIcon(by: string, customIcon?: CollaboratorIcon | string, name?: string): string {
  if (customIcon && customIcon in SEMANTIC_ICON_TO_CODICON) {
    return SEMANTIC_ICON_TO_CODICON[customIcon]!;
  }
  if (by === LEGACY_PERSON_ID) return 'account';
  if (isPersonId(by)) {
    const { kind, value } = parsePersonId(by)!;
    const initials = initialsOf(name || (kind === 'email' || kind === 'local' ? value : ''));
    return initials ? `initials:${initials}` : 'account';
  }
  if (by === 'agent:copilot' || by.startsWith('agent:copilot/')) return AGENT_ICON;
  if (by.startsWith('agent:')) return 'robot';
  return 'gear';
}

/** Look up a persisted collaborator's color, resolved icon, and display name on `noggin`. */
export function collaboratorOf(noggin: Noggin | null | undefined, by: string | undefined): AgentIdentity | undefined {
  if (!noggin || !by || !Array.isArray(noggin.collaborators)) return undefined;
  const found = noggin.collaborators.find((c) => c.id === by);
  if (!found) return undefined;
  return {
    by: found.id,
    ...(found.name ? { name: found.name } : {}),
    color: found.color === null ? null : found.color % AGENT_COLOR_COUNT,
    icon: collaboratorIcon(found.id, found.icon, found.name),
  };
}

/** CSS color for a collaborator's icon/accent: muted when `color` is `null` (neutral), otherwise palette slot. */
export function collaboratorColor(_by: string | undefined, color: number | null): string {
  if (color === null) return 'var(--noggin-canvas-fg-muted)';
  return `var(--noggin-agent-${(color % AGENT_COLOR_COUNT) + 1}-fg)`;
}

/** Human-friendly label for a collaborator `by` id, for when they have no name. */
export function collaboratorDisplayName(by: string): string {
  if (by === LEGACY_PERSON_ID) return 'you';
  const person = parsePersonId(by);
  if (person) {
    return person.kind === 'email' || person.kind === 'local'
      ? person.value
      : `${person.kind} · ${person.value.split('/').pop()!.slice(0, 8)}`;
  }
  if (by.startsWith('agent:')) {
    const rest = by.slice('agent:'.length);
    const slash = rest.indexOf('/');
    if (slash < 0) return rest || by;
    const host = rest.slice(0, slash) || 'agent';
    const session = rest.slice(slash + 1);
    if (!session || session === 'unknown') return host;
    return `${host} · ${session.slice(0, 8)}`;
  }
  return by;
}

/**
 * Look up a collaborator's presentation. Known collaborators in
 * `noggin.collaborators` keep their persisted palette color; unrecognized
 * historical agent IDs render in neutral gray (`color: null`) rather
 * than claiming rainbow palette slots with no matching chip.
 */
export function retainAgentIdentity(noggin: Noggin, by: string | undefined): {
  identity: AgentIdentity;
  dispose(): void;
} | undefined {
  const persisted = collaboratorOf(noggin, by);
  if (persisted) return { identity: persisted, dispose: () => {} };
  if (!by || (!by.startsWith('agent:') && !parsePersonId(by))) return undefined;
  return {
    identity: { by, color: null, icon: collaboratorIcon(by) },
    dispose: () => {},
  };
}

export interface ActivityTrackerOptions {
  /** Override max age for `active` (ms). Defaults to `PRESENCE_THRESHOLDS[0].maxAgeMs` (5 s). */
  activeMs?: number;
  /** Override max age for `recent` (ms). Defaults to `PRESENCE_THRESHOLDS[1].maxAgeMs` (30 s). */
  recentMs?: number;
  /** Override max age for `idle` (ms). Defaults to `PRESENCE_THRESHOLDS[2].maxAgeMs` (10 min). */
  idleMs?: number;
  /** Palette size. Default {@link AGENT_COLOR_COUNT}. */
  colors?: number;
  /** Share identity colors with other views of this live noggin. */
  noggin?: Noggin;
  onChange: (activity: ItemActivity) => void;
}

/**
 * Runs each row's presence timing (`active` → `recent` → `idle` → cleared)
 * from the shared {@link PRESENCE_THRESHOLDS} and tracks each agent's color.
 */
export class ActivityTracker {
  private readonly activeMs: number;
  private readonly recentMs: number;
  private readonly idleMs: number;
  private readonly onChange: (activity: ItemActivity) => void;
  private readonly noggin: Noggin | undefined;
  private readonly pool: ColorPool;
  private readonly rows = new Map<string, { phase: ActivityPhase; by: string }>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly agents = new Set<string>();

  constructor(opts: ActivityTrackerOptions) {
    this.activeMs = opts.activeMs ?? PRESENCE_THRESHOLDS[0].maxAgeMs;
    this.recentMs = opts.recentMs ?? PRESENCE_THRESHOLDS[1].maxAgeMs;
    this.idleMs = opts.idleMs ?? PRESENCE_THRESHOLDS[2].maxAgeMs;
    this.noggin = opts.noggin;
    this.pool = opts.noggin ? poolFor(opts.noggin) : new ColorPool(opts.colors ?? AGENT_COLOR_COUNT);
    this.onChange = opts.onChange;
  }

  /** Light these rows now, or keep them lit, and restart their wait. */
  touch(changes: Iterable<AgentChange>): void {
    let changed = false;
    for (const { key, by } of changes) {
      const row = this.rows.get(key);
      if (row?.phase !== 'active' || row.by !== by) changed = true;
      if (!this.agents.has(by)) {
        this.pool.acquire(by);
        this.agents.add(by);
      }
      this.enter(key, by, 'active');
    }
    if (changed) {
      this.releaseIdle();
      this.emit();
    }
  }

  dispose(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.rows.clear();
    this.releaseIdle();
  }

  /** Puts a row in `phase` and schedules its transition to the next presence tier. */
  private enter(key: string, by: string, phase: ActivityPhase): void {
    this.rows.set(key, { phase, by });
    const [ms, next]: [number, ActivityPhase | undefined] =
      phase === 'active' ? [this.activeMs, 'recent']
      : phase === 'recent' ? [Math.max(1, this.recentMs - this.activeMs), 'idle']
      : [Math.max(1, this.idleMs - this.recentMs), undefined];
    clearTimeout(this.timers.get(key));
    this.timers.set(key, setTimeout(() => {
      if (next) {
        this.enter(key, by, next);
      } else {
        this.rows.delete(key);
        this.timers.delete(key);
        this.releaseIdle();
      }
      this.emit();
    }, ms));
  }

  /** Frees the color of every agent no row shows any more. */
  private releaseIdle(): void {
    const showing = new Set([...this.rows.values()].map((r) => r.by));
    for (const id of this.agents) {
      if (!showing.has(id)) {
        this.pool.release(id);
        this.agents.delete(id);
      }
    }
  }

  private emit(): void {
    const out = new Map<string, RowActivity>();
    for (const [key, row] of this.rows) {
      const persisted = collaboratorOf(this.noggin, row.by);
      out.set(key, {
        ...row,
        ...(persisted?.name ? { name: persisted.name } : {}),
        color: persisted ? persisted.color : this.pool.colorOf(row.by),
        icon: persisted ? persisted.icon : collaboratorIcon(row.by),
      });
    }
    this.onChange(out);
  }
}

export interface ProjectItemActivityOptions {
  /**
   * Host-provided live activity. A collaborator whose chat is busy keeps its
   * place even when it hasn't touched an item for a while.
   */
  livePresence?: LiveCollaboratorPresenceMap;
}

/**
 * Derive each collaborator's single current attention cursor from the item it
 * last changed and the one it's reading, whichever is newer, along with the
 * delay in ms until the earliest cursor changes.
 *
 * - For people: writes only move attention.
 * - For agents: both mutations and reads of an item move attention.
 * - Collaborators who are `inactive` (> 10 min, as shown in the toolbar) or archived are omitted.
 */
export function projectItemActivity(
  noggin: Noggin | null | undefined,
  now = Date.now(),
  opts: ProjectItemActivityOptions = {},
): { activity: ItemActivity; nextChangeMs: number | null } {
  if (!noggin) return { activity: EMPTY, nextChangeMs: null };
  const lastChanges = lastChangesIn(noggin);

  // Keep collaborator ordering stable (persisted order first, then any
  // unpersisted writers encountered in item stamps/history).
  const orderedIds: string[] = [];
  const seenIds = new Set<string>();
  if (Array.isArray(noggin.collaborators)) {
    for (const c of noggin.collaborators) {
      if (!seenIds.has(c.id)) {
        seenIds.add(c.id);
        orderedIds.push(c.id);
      }
    }
  }
  for (const id of lastChanges.keys()) {
    if (!seenIds.has(id)) {
      seenIds.add(id);
      orderedIds.push(id);
    }
  }

  const out = new Map<string, RowActivity>();
  let soonest: number | null = null;

  for (const id of orderedIds) {
    const persisted = Array.isArray(noggin.collaborators)
      ? noggin.collaborators.find((c) => c.id === id)
      : undefined;
    if (persisted?.archived) continue;
    const live = opts.livePresence?.get(id);
    const written = lastChanges.get(id)?.item;
    const read = isPersonId(id) ? undefined : readingIn(noggin, live);

    let chosen: { key: string; kind: RowActivityKind; at: string } | undefined;
    if (read && isNewer(read.at, written?.at)) chosen = { key: read.item.key, kind: 'read', at: read.at };
    else if (written) chosen = { ...written, kind: 'write' };
    if (!chosen) continue;

    const presence = presenceOf(noggin, id, live, now);
    if (presence === 'inactive') continue;
    const touched = presenceLevelOf(chosen.at, now);

    out.set(id, {
      phase: touched === 'inactive' ? 'idle' : touched,
      presence,
      by: id,
      ...(persisted?.name ? { name: persisted.name } : {}),
      color: persisted && persisted.color !== null ? persisted.color % AGENT_COLOR_COUNT : null,
      icon: collaboratorIcon(id, persisted?.icon, persisted?.name),
      kind: chosen.kind,
      targetKey: chosen.key,
      at: chosen.at,
    });

    for (const wait of [
      nextPresenceChangeMs(chosen.at, now),
      presenceOfChangesInMs(noggin, id, live, now),
    ]) {
      if (wait !== null && (soonest === null || wait < soonest)) soonest = wait;
    }
  }

  return { activity: out.size > 0 ? out : EMPTY, nextChangeMs: soonest };
}

const PHASE_PRIORITY: Record<ActivityPhase, number> = {
  active: 0,
  recent: 1,
  idle: 2,
};

/**
 * Place each collaborator's single attention cursor onto at most one visible
 * row in `nodes`:
 * - Exact visible item row when expanded and unfiltered.
 * - Nearest visible collapsed ancestor when inside a collapsed branch (unless
 *   `exactOnly` is set, e.g. during search filtering).
 * - Hidden when filtered out or deleted.
 *
 * Also returns `visibleIndexById` (0-based visual order of all visible rows)
 * so the flight overlay knows whether an off-screen row is above or below the
 * viewport.
 */
export function resolveRowAttention(
  activity: ItemActivity | undefined,
  nodes: readonly NogginNode[],
  opts: {
    isOpen: (rowId: string) => boolean;
    /** When true (active search), require an exact visible row match in `visibleRowIds`. */
    exactOnly?: boolean;
    /** Explicit visible row ids when filtered by search (in visual order). */
    visibleRowIds?: readonly string[];
  },
): {
  byRowId: ReadonlyMap<string, readonly PlacedRowActivity[]>;
  byCollaborator: ReadonlyMap<string, PlacedRowActivity>;
  visibleIndexById: ReadonlyMap<string, number>;
} {
  const emptyByRow = new Map<string, PlacedRowActivity[]>();
  const emptyByCollab = new Map<string, PlacedRowActivity>();
  const visibleIndexById = new Map<string, number>();

  if (!activity || activity.size === 0 || nodes.length === 0) {
    return { byRowId: emptyByRow, byCollaborator: emptyByCollab, visibleIndexById };
  }

  // Deduplicate to at most one cursor per collaborator (handles both new
  // collaborator-keyed maps and legacy item-keyed maps from ActivityTracker).
  const cursors = new Map<string, RowActivity & { targetKey: string; kind: RowActivityKind }>();
  for (const [mapKey, row] of activity) {
    const targetKey = row.targetKey ?? mapKey;
    const kind: RowActivityKind = row.kind ?? 'write';
    const prev = cursors.get(row.by);
    if (!prev) {
      cursors.set(row.by, { ...row, targetKey, kind });
      continue;
    }
    const prevMs = parseTimestampMs(prev.at);
    const nextMs = parseTimestampMs(row.at);
    const newer = nextMs !== null && (prevMs === null || nextMs > prevMs);
    const higherPhase = prevMs === null && nextMs === null
      && PHASE_PRIORITY[row.phase] < PHASE_PRIORITY[prev.phase];
    if (newer || higherPhase) {
      cursors.set(row.by, { ...row, targetKey, kind });
    }
  }

  const visibleSet = opts.visibleRowIds ? new Set(opts.visibleRowIds) : null;
  if (opts.visibleRowIds) {
    opts.visibleRowIds.forEach((id, idx) => visibleIndexById.set(id, idx));
  }

  // Walk `nodes` depth-first to compute visible indices and the best
  // placement row for every item key present in the tree.
  interface Candidate {
    renderedRowId: string;
    parkedOnAncestor: boolean;
    priority: number;
  }
  const bestByItemKey = new Map<string, Candidate>();

  const consider = (itemKey: string, candidate: Candidate) => {
    const prev = bestByItemKey.get(itemKey);
    if (!prev || candidate.priority < prev.priority) {
      bestByItemKey.set(itemKey, candidate);
    }
  };

  let visibleIdx = 0;
  const walk = (list: readonly NogginNode[], collapsedAncestorId: string | null) => {
    for (const node of list) {
      const isVisible = collapsedAncestorId === null && (!visibleSet || visibleSet.has(node.id));
      if (isVisible && !opts.visibleRowIds) {
        visibleIndexById.set(node.id, visibleIdx++);
      }

      const isFlowGroup = node.id.startsWith('flow:group:');
      const isFlowContext = node.id.startsWith('flow:ctx:');
      const isLinkNode = typeof node.linkTo === 'string';
      const isInsideLink = !node.id.startsWith('flow:') && node.id !== node.key;

      if (!isFlowGroup && !isLinkNode) {
        const priority = isFlowContext ? 1 : isInsideLink ? 2 : 0;
        if (opts.exactOnly) {
          if (isVisible) {
            consider(node.key, { renderedRowId: node.id, parkedOnAncestor: false, priority });
          }
        } else if (collapsedAncestorId !== null) {
          consider(node.key, { renderedRowId: collapsedAncestorId, parkedOnAncestor: true, priority });
        } else if (isVisible) {
          consider(node.key, { renderedRowId: node.id, parkedOnAncestor: false, priority });
        }
      }

      if (node.children.length > 0) {
        const nextCollapsed = collapsedAncestorId !== null
          ? collapsedAncestorId
          : (isVisible && !opts.exactOnly && !opts.isOpen(node.id) ? node.id : null);
        walk(node.children, nextCollapsed);
      }
    }
  };
  walk(nodes, null);

  for (const cursor of cursors.values()) {
    const match = bestByItemKey.get(cursor.targetKey);
    if (!match) continue;
    const placed: PlacedRowActivity = {
      ...cursor,
      renderedRowId: match.renderedRowId,
      parkedOnAncestor: match.parkedOnAncestor,
    };
    emptyByCollab.set(cursor.by, placed);
    const bucket = emptyByRow.get(match.renderedRowId);
    if (bucket) bucket.push(placed);
    else emptyByRow.set(match.renderedRowId, [placed]);
  }

  return { byRowId: emptyByRow, byCollaborator: emptyByCollab, visibleIndexById };
}

function sameActivity(a: ItemActivity, b: ItemActivity): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const [id, x] of a) {
    const y = b.get(id);
    if (
      !y || x.phase !== y.phase || x.presence !== y.presence || x.targetKey !== y.targetKey
      || x.kind !== y.kind || x.at !== y.at || x.name !== y.name || x.color !== y.color || x.icon !== y.icon
    ) return false;
  }
  return true;
}

/**
 * Each collaborator's current attention cursor in `noggin`, which `NogginTree`
 * uses to place collaborator icons. Steps down through
 * {@link PRESENCE_THRESHOLDS} on a single timer without polling.
 */
export function useAgentActivity(
  noggin: Noggin | null,
  opts?: ProjectItemActivityOptions,
): ItemActivity {
  const livePresence = opts?.livePresence;
  const [activity, setActivity] = useState<ItemActivity>(
    () => projectItemActivity(noggin, Date.now(), { livePresence }).activity,
  );
  useEffect(() => {
    if (!noggin) {
      setActivity(EMPTY);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      const { activity: next, nextChangeMs } = projectItemActivity(
        noggin,
        Date.now(),
        { livePresence },
      );
      setActivity((prev) => (sameActivity(prev, next) ? prev : next));
      if (nextChangeMs !== null) {
        timer = setTimeout(refresh, nextChangeMs);
      }
    };
    refresh();
    const sub = noggin.onDidChange(refresh);
    return () => {
      clearTimeout(timer);
      sub.dispose();
    };
  }, [noggin, livePresence]);
  return activity;
}
