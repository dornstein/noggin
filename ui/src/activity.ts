// Collaborator presence & row activity.
//
// Presence is defined once via `PRESENCE_THRESHOLDS` (active ≤ 5 s,
// recent ≤ 30 s, idle ≤ 10 min, inactive > 10 min) and drives both
// collaborator chips (from persisted `lastSeenAt` timestamps) and live
// tree-row indicators (`ActivityTracker`, which steps through the same
// tiers and clears once a row becomes `inactive`).

import { useEffect, useState } from 'react';
import type { ChangeEvent, Noggin } from '@noggin/engine';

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

/** Classify a `lastSeenAt` timestamp (ISO string or epoch ms) into its {@link PresenceLevel}. */
export function presenceLevelOf(lastSeenAt: string | number | undefined, now = Date.now()): PresenceLevel {
  const seenMs = parseTimestampMs(lastSeenAt);
  if (seenMs === null) return 'inactive';
  return presenceLevelForAge(now - seenMs);
}

/**
 * Milliseconds until `lastSeenAt` crosses into the next presence tier, or
 * `null` when it is already `inactive` (or unparseable). Used to schedule
 * exact tier transitions without polling.
 */
export function nextPresenceChangeMs(lastSeenAt: string | number | undefined, now = Date.now()): number | null {
  const seenMs = parseTimestampMs(lastSeenAt);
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

/** Active row tiers (a row clears once its touch becomes `inactive`). */
export type ActivityPhase = Exclude<PresenceLevel, 'inactive'>;

/** One row's indicator: its phase, the collaborator that changed the item, and their color and icon. */
export interface RowActivity {
  phase: ActivityPhase;
  /** The changer's identity: the item's `lastChangedBy`, e.g. `agent:copilot/<session>`. */
  by: string;
  /** Optional display name (e.g. chat title) persisted on the collaborator record. */
  name?: string;
  /** 0-based palette slot (`--noggin-agent-<color + 1>-fg`), or `null` for neutral. */
  color: number | null;
  /** Codicon name for the collaborator (persisted on the noggin, or {@link AGENT_ICON}). */
  icon: string;
}

/** Each item with recent agent activity, by item key. */
export type ItemActivity = ReadonlyMap<string, RowActivity>;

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
    if (by?.startsWith('agent:')) found.push({ key: change.key, by });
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

/** Look up a persisted collaborator's color, icon, and display name on `noggin`. */
export function collaboratorOf(noggin: Noggin | null | undefined, by: string | undefined): AgentIdentity | undefined {
  if (!noggin || !by || !Array.isArray(noggin.collaborators)) return undefined;
  const found = noggin.collaborators.find((c) => c.id === by);
  if (!found) return undefined;
  return {
    by: found.id,
    ...(found.name ? { name: found.name } : {}),
    color: found.color % AGENT_COLOR_COUNT,
    icon: found.icon,
  };
}

/** CSS color for a collaborator's icon/accent: neutral for `user` or unrecognized historical IDs, palette slots for known agents. */
export function collaboratorColor(by: string | undefined, color: number | null): string {
  if (by === 'user' || color === null) return 'var(--noggin-canvas-fg-muted)';
  return `var(--noggin-agent-${(color % AGENT_COLOR_COUNT) + 1}-fg)`;
}

/** Format the standard multi-line tooltip for a collaborator avatar or chip. */
export function collaboratorTooltip(
  noggin: Noggin | null | undefined,
  by: string,
  presence: PresenceLevel,
  fallbackAt?: string,
): string {
  const persisted = Array.isArray(noggin?.collaborators)
    ? noggin.collaborators.find((c) => c.id === by)
    : undefined;
  const lastAt = persisted?.lastSeenAt ?? fallbackAt;
  const header = persisted?.name
    ? `${persisted.name} (${by})`
    : by;
  const lines = [header];
  if (lastAt) {
    lines.push(`${PRESENCE_LABEL[presence]} · last active ${formatRelativeTs(lastAt)} (${formatFullTs(lastAt)})`);
  } else {
    lines.push(PRESENCE_LABEL[presence]);
  }
  if (persisted?.firstSeenAt) {
    lines.push(`First seen: ${formatFullTs(persisted.firstSeenAt)}`);
  }
  return lines.join('\n');
}

function formatFullTs(ts: string): string {
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return ts;
  }
}

function formatRelativeTs(ts: string): string {
  try {
    const d = new Date(ts);
    const diff = Date.now() - d.getTime();
    const m = Math.floor(diff / 60_000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    const days = Math.floor(h / 24);
    if (days < 7) return `${days}d ago`;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch {
    return ts;
  }
}

/** Human-friendly label for a collaborator `by` id. */
export function collaboratorDisplayName(by: string): string {
  if (by === 'user') return 'you';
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

function fallbackIconFor(by: string): string {
  if (by === 'user') return 'account';
  if (by === 'agent:copilot' || by.startsWith('agent:copilot/')) return AGENT_ICON;
  if (by.startsWith('agent:')) return 'robot';
  return 'gear';
}

/**
 * Look up a collaborator's presentation. Known collaborators in
 * `noggin.collaborators` keep their persisted palette color; unrecognized
 * historical agent IDs render in neutral gray (`color: null`) rather than
 * claiming rainbow palette slots with no matching chip.
 */
export function retainAgentIdentity(noggin: Noggin, by: string | undefined): {
  identity: AgentIdentity;
  dispose(): void;
} | undefined {
  const persisted = collaboratorOf(noggin, by);
  if (persisted) return { identity: persisted, dispose: () => {} };
  if (!by?.startsWith('agent:')) return undefined;
  return {
    identity: { by, color: null, icon: fallbackIconFor(by) },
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
        icon: persisted ? persisted.icon : AGENT_ICON,
      });
    }
    this.onChange(out);
  }
}

/**
 * Derive current collaborator row activity directly from the persisted
 * `lastChangedBy` / `lastChangedAt` stamps on `noggin.items`, along with the
 * delay in ms until the earliest item steps into its next presence tier.
 */
export function projectItemActivity(
  noggin: Noggin | null | undefined,
  now = Date.now(),
): { activity: ItemActivity; nextChangeMs: number | null } {
  if (!noggin) return { activity: EMPTY, nextChangeMs: null };
  const out = new Map<string, RowActivity>();
  let soonest: number | null = null;
  for (const entry of noggin.items) {
    if (!('lastChangedBy' in entry)) continue;
    const by = entry.lastChangedBy;
    const at = entry.lastChangedAt;
    if (!by || !at) continue;
    const level = presenceLevelOf(at, now);
    if (level === 'inactive') continue;
    const persisted = collaboratorOf(noggin, by);
    out.set(entry.key, {
      phase: level,
      by,
      ...(persisted?.name ? { name: persisted.name } : {}),
      color: persisted ? persisted.color : null,
      icon: persisted ? persisted.icon : fallbackIconFor(by),
    });
    const wait = nextPresenceChangeMs(at, now);
    if (wait !== null && (soonest === null || wait < soonest)) soonest = wait;
  }
  return { activity: out.size > 0 ? out : EMPTY, nextChangeMs: soonest };
}

/**
 * The items agents recently changed in `noggin`, for `NogginTree`'s `activity`
 * prop. Derived from persisted `lastChangedBy` / `lastChangedAt` stamps via
 * {@link PRESENCE_THRESHOLDS}, so every mounted view agrees immediately —
 * even after reload or opening in a new chat — and steps down on a single
 * timer without polling.
 */
export function useAgentActivity(noggin: Noggin | null): ItemActivity {
  const [activity, setActivity] = useState<ItemActivity>(() => projectItemActivity(noggin).activity);
  useEffect(() => {
    if (!noggin) {
      setActivity(EMPTY);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      const { activity: next, nextChangeMs } = projectItemActivity(noggin);
      setActivity(next);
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
  }, [noggin]);
  return activity;
}
