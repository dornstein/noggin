// Row activity: which items agents just changed, and how each row's
// indicator behaves. A row lights up as soon as an agent's change lands,
// stays fully lit until it has been quiet for `holdMs`, stays dimmed for
// `dimMs`, then fades out for `fadeMs`; a new change at any point relights
// it and restarts the wait. Each agent showing on any row holds one
// palette color, so its rows match.

import { useEffect, useState } from 'react';
import type { ChangeEvent, Noggin } from '@noggin/engine';

/** `active` shows the row's indicator fully, `dimmed` faintly; `fading` is its fade-out. */
export type ActivityPhase = 'active' | 'dimmed' | 'fading';

/** One row's indicator: its phase, the agent that changed the item, and that agent's color and icon. */
export interface RowActivity {
  phase: ActivityPhase;
  /** The changer's identity: the item's `lastChangedBy`, e.g. `agent:copilot/<session>`. */
  by: string;
  /** Optional display name (e.g. chat title) persisted on the collaborator record. */
  name?: string;
  /** 0-based palette slot; the color is `--noggin-agent-<color + 1>-fg`. */
  color: number;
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
  color: number;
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

/** Retains the same presentation used by live row activity until disposed. */
export function retainAgentIdentity(noggin: Noggin, by: string | undefined): {
  identity: AgentIdentity;
  dispose(): void;
} | undefined {
  const persisted = collaboratorOf(noggin, by);
  if (persisted) return { identity: persisted, dispose: () => {} };
  if (!by?.startsWith('agent:')) return undefined;
  const pool = poolFor(noggin);
  const identity = { by, color: pool.acquire(by), icon: AGENT_ICON };
  return { identity, dispose: () => pool.release(by) };
}

export interface ActivityTrackerOptions {
  /** Quiet time before a fully lit row dims. Default 5000 ms. */
  holdMs?: number;
  /** How long a row stays dimmed before fading out. Default 120000 ms. */
  dimMs?: number;
  /** Length of the fade-out; match the indicator's CSS transition. Default 600 ms. */
  fadeMs?: number;
  /** Palette size. Default {@link AGENT_COLOR_COUNT}. */
  colors?: number;
  /** Share identity colors with other views of this live noggin. */
  noggin?: Noggin;
  onChange: (activity: ItemActivity) => void;
}

/**
 * Runs each row's show / dim / fade timing and each agent's color, and
 * reports every change. An agent holds its color while any row shows it.
 */
export class ActivityTracker {
  private readonly holdMs: number;
  private readonly dimMs: number;
  private readonly fadeMs: number;
  private readonly onChange: (activity: ItemActivity) => void;
  private readonly noggin: Noggin | undefined;
  private readonly pool: ColorPool;
  private readonly rows = new Map<string, { phase: ActivityPhase; by: string }>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly agents = new Set<string>();

  constructor(opts: ActivityTrackerOptions) {
    this.holdMs = opts.holdMs ?? 5000;
    this.dimMs = opts.dimMs ?? 120_000;
    this.fadeMs = opts.fadeMs ?? 600;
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

  /** Puts a row in `phase` and schedules its next step. */
  private enter(key: string, by: string, phase: ActivityPhase): void {
    this.rows.set(key, { phase, by });
    const [ms, next]: [number, ActivityPhase | undefined] =
      phase === 'active' ? [this.holdMs, 'dimmed']
      : phase === 'dimmed' ? [this.dimMs, 'fading']
      : [this.fadeMs, undefined];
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
 * The items agents are changing in `noggin`, for `NogginTree`'s `activity`
 * prop. Only changes that arrive while mounted count; the stamps already
 * in the noggin don't. Empty while `noggin` is missing.
 */
export function useAgentActivity(noggin: Noggin | null): ItemActivity {
  const [activity, setActivity] = useState<ItemActivity>(EMPTY);
  useEffect(() => {
    if (!noggin) return;
    const tracker = new ActivityTracker({ onChange: setActivity, noggin });
    const sub = noggin.onDidChange((changes) => {
      const found = agentChanges(noggin, changes);
      if (found.length > 0) tracker.touch(found);
    });
    return () => {
      sub.dispose();
      tracker.dispose();
      setActivity(EMPTY);
    };
  }, [noggin]);
  return activity;
}
