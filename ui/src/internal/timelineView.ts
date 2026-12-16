import { useEffect, useState } from 'react';
import type { HistoryEntry, Item, Noggin } from '@noggin/engine';
import type { NogginNode } from '../types';
import { collaboratorOf, collaboratorIcon, type AgentIdentity } from '../activity';
import type { ItemState } from './StateGlyph';

/** Kind of change shown by a Pulse / History / popover row's summary mark. */
export type TimelineChangeKind = ItemState | 'added' | 'moved' | 'linked' | 'unlinked' | 'note' | 'edited' | 'deleted';

export interface DeletedTimelineItem {
  key: string;
  title: string;
  status: Item['status'];
  paused?: boolean;
  archived?: boolean;
}

export interface TimelineChange {
  /** Key of the item this event belongs to. */
  itemKey: string;
  /** Title of the item at projection time. */
  itemTitle: string;
  /** Underlying persisted history entry. */
  entry: HistoryEntry;
  kind: TimelineChangeKind;
  /** Short ~1-word action cue for the left Pulse column (e.g. `Closed`, `Started`, `Noted`). */
  verbLabel: string;
  text: string;
  timestamp: string;
  agent?: AgentIdentity;
  /** Present when the item is currently deleted (a tombstone in `noggin.deleted`). */
  deletedItem?: DeletedTimelineItem;
}

/** True for synthetic Pulse rows representing currently-deleted tombstones. */
export function isDeletedTimelineNode(node: NogginNode): boolean {
  return node.id.startsWith('deleted:');
}

const EMPTY: ReadonlyMap<string, TimelineChange> = new Map();

/** Resolve display identity (icon, palette slot, name) for any `by` actor on a history entry. */
export function resolveHistoryAgent(
  noggin: Noggin | null | undefined,
  by: string | undefined,
): AgentIdentity | undefined {
  if (!by) return undefined;
  const persisted = collaboratorOf(noggin, by);
  if (persisted) return persisted;
  return { by, color: null, icon: collaboratorIcon(by) };
}

function titleForKey(noggin: Noggin | null | undefined, key: string | null): string {
  if (!key) return 'top level';
  const live = noggin?.findByKey(key);
  if (live && 'title' in live && live.title) return `"${live.title}"`;
  const tomb = noggin?.deleted?.find((d) => d.key === key);
  if (tomb?.title) return `"${tomb.title}"`;
  return key;
}

/** Format a structured `HistoryEntry` into its summary mark kind, ~1-word verb cue, and human-readable text. */
export function describeHistoryEntry(
  entry: HistoryEntry,
  noggin?: Noggin | null,
): { kind: TimelineChangeKind; verbLabel: string; text: string } {
  switch (entry.kind) {
    case 'created':
      return { kind: 'added', verbLabel: 'Added', text: 'Added' };
    case 'note':
      return { kind: 'note', verbLabel: 'Note', text: entry.text };
    case 'status':
      if (entry.to === 'done') return { kind: 'done', verbLabel: 'Closed', text: 'Closed' };
      if (entry.to === 'in_progress') {
        return { kind: 'in_progress', verbLabel: 'Started', text: entry.from === 'done' ? 'Reopened · Started' : 'Started' };
      }
      if (entry.to === 'draft') {
        return { kind: 'draft', verbLabel: 'Drafted', text: 'Marked as draft' };
      }
      return entry.from === 'done'
        ? { kind: 'ready', verbLabel: 'Reopened', text: 'Reopened' }
        : { kind: 'ready', verbLabel: 'Unstarted', text: 'Not started' };
    case 'paused':
      return entry.paused
        ? { kind: 'paused', verbLabel: 'Paused', text: 'Paused' }
        : { kind: 'ready', verbLabel: 'Resumed', text: 'Resumed' };
    case 'archived':
      return entry.archived
        ? { kind: 'archived', verbLabel: 'Archived', text: 'Archived' }
        : { kind: 'ready', verbLabel: 'Unarchived', text: 'Unarchived' };
    case 'renamed':
      return { kind: 'edited', verbLabel: 'Renamed', text: `Renamed from "${entry.from}" to "${entry.to}"` };
    case 'moved': {
      if (entry.fromParentKey === entry.toParentKey) {
        const suffix = entry.fromPosition !== undefined && entry.toPosition !== undefined
          ? ` (#${entry.fromPosition} → #${entry.toPosition})`
          : '';
        return { kind: 'moved', verbLabel: 'Reordered', text: `Reordered${suffix}` };
      }
      return { kind: 'moved', verbLabel: 'Moved', text: `Moved to ${titleForKey(noggin, entry.toParentKey)}` };
    }
    case 'prerequisites': {
      const parts: string[] = [];
      if (entry.added?.length) {
        const names = entry.added.map((k) => titleForKey(noggin, k)).join(', ');
        parts.push(`Added prerequisite ${names}`);
      }
      if (entry.removed?.length) {
        const names = entry.removed.map((k) => titleForKey(noggin, k)).join(', ');
        parts.push(`Removed prerequisite ${names}`);
      }
      return { kind: 'edited', verbLabel: 'Prereqs', text: parts.join(' · ') || 'Prerequisites changed' };
    }
    case 'attachments': {
      const parts: string[] = [];
      if (entry.added?.length) {
        parts.push(entry.added.length === 1
          ? `Attached ${entry.added[0]}`
          : `Attached ${entry.added.length} items`);
      }
      if (entry.removed?.length) {
        parts.push(entry.removed.length === 1
          ? `Removed attachment ${entry.removed[0]}`
          : `Removed ${entry.removed.length} attachments`);
      }
      const verbLabel = entry.added?.length
        ? 'Attached'
        : entry.removed?.length
          ? 'Detached'
          : 'Attachments';
      return { kind: 'edited', verbLabel, text: parts.join(' · ') || 'Updated attachments' };
    }
    case 'linked':
      return { kind: 'linked', verbLabel: 'Linked', text: `Linked under ${titleForKey(noggin, entry.parentKey)}` };
    case 'unlinked':
      return { kind: 'unlinked', verbLabel: 'Unlinked', text: `Unlinked from ${titleForKey(noggin, entry.parentKey)}` };
    case 'deleted':
      return { kind: 'deleted', verbLabel: 'Deleted', text: 'Deleted' };
    case 'restored':
      return { kind: 'ready', verbLabel: 'Restored', text: 'Restored' };
  }
}

export interface HistoryEventRow extends TimelineChange {
  /** Stable unique row id (`timeline:<key>#<idx>` or `deleted:<key>#<idx>`). */
  id: string;
}

/**
 * Pure projection of persisted `history[]` entries across `noggin.items` and
 * `noggin.deleted`, sorted newest-first. Optionally filtered by actor `by`
 * and/or a specific `itemKey`.
 */
export function projectHistoryEvents(
  noggin: Noggin | null | undefined,
  filter?: { by?: string; itemKey?: string },
): HistoryEventRow[] {
  if (!noggin) return [];
  const raw: Array<HistoryEventRow & { tsMs: number; itemOrder: number; entryIndex: number }> = [];
  let itemOrder = 0;

  const collectItem = (item: Item, deletedItem?: DeletedTimelineItem) => {
    if (filter?.itemKey && item.key !== filter.itemKey) return;
    const order = itemOrder++;
    const history = Array.isArray(item.history) ? item.history : [];
    const prefix = deletedItem ? 'deleted' : 'timeline';
    for (let index = 0; index < history.length; index++) {
      const entry = history[index]!;
      const actorBy = entry.by ?? (item.lastChangedAt === entry.timestamp ? item.lastChangedBy : undefined);
      if (filter?.by && actorBy !== filter.by) continue;
      const { kind, verbLabel, text } = describeHistoryEntry(entry, noggin);
      const agent = resolveHistoryAgent(noggin, actorBy);
      const parsed = Date.parse(entry.timestamp);
      raw.push({
        id: `${prefix}:${item.key}#${index}`,
        itemKey: item.key,
        itemTitle: item.title,
        entry,
        kind,
        verbLabel,
        text,
        timestamp: entry.timestamp,
        ...(agent ? { agent } : {}),
        ...(deletedItem ? { deletedItem } : {}),
        tsMs: Number.isFinite(parsed) ? parsed : 0,
        itemOrder: order,
        entryIndex: index,
      });
    }
  };

  for (const entry of noggin.items) {
    if ('title' in entry) collectItem(entry);
  }
  for (const deleted of noggin.deleted ?? []) {
    collectItem(deleted, {
      key: deleted.key,
      title: deleted.title,
      status: deleted.status,
      ...(deleted.paused ? { paused: true } : {}),
      ...(deleted.archived ? { archived: true } : {}),
    });
  }

  // Newest first; within the same millisecond, later history entries appear first.
  raw.sort((a, b) => (b.tsMs - a.tsMs) || (b.entryIndex - a.entryIndex) || (b.itemOrder - a.itemOrder));
  return raw;
}

function projectTimelineMap(noggin: Noggin): ReadonlyMap<string, TimelineChange> {
  const events = projectHistoryEvents(noggin);
  if (events.length === 0) return EMPTY;
  const map = new Map<string, TimelineChange>();
  for (const event of events) {
    map.set(event.id, event);
  }
  return map;
}

/**
 * Unrolled Pulse event map for `noggin`, projecting directly from persisted
 * `item.history[]` and `noggin.deleted[].history[]` so every event survives
 * reloads and multiple actions on the same item appear in reverse-chronological
 * order.
 */
export function useTimeline(noggin: Noggin, fileId: string | null | undefined): ReadonlyMap<string, TimelineChange> {
  const [state, setState] = useState<{
    noggin: Noggin;
    fileId: string | null | undefined;
    changes: ReadonlyMap<string, TimelineChange>;
  }>(() => ({ noggin, fileId, changes: projectTimelineMap(noggin) }));

  useEffect(() => {
    const refresh = () => setState({ noggin, fileId, changes: projectTimelineMap(noggin) });
    refresh();
    const sub = noggin.onDidChange(refresh);
    return () => sub.dispose();
  }, [noggin, fileId]);

  return state.noggin === noggin && state.fileId === fileId ? state.changes : EMPTY;
}

export function buildTimeline(
  nodes: readonly NogginNode[],
  recent: ReadonlyMap<string, TimelineChange>,
): NogginNode[] {
  const home = new Map<string, NogginNode>();
  const visit = (list: readonly NogginNode[]) => {
    for (const node of list) {
      if (node.linkTo) continue;
      home.set(node.key, node);
      visit(node.children);
    }
  };
  visit(nodes);

  const out: NogginNode[] = [];
  for (const [id, change] of recent.entries()) {
    const live = home.get(change.itemKey);
    if (live && !change.deletedItem) {
      out.push({ ...live, id, children: [] });
    } else if (change.deletedItem) {
      out.push({
        id,
        key: change.deletedItem.key,
        path: '',
        title: change.deletedItem.title,
        status: change.deletedItem.status,
        ...(change.deletedItem.paused ? { paused: true } : {}),
        ...(change.deletedItem.archived ? { archived: true } : {}),
        noteCount: 0,
        children: [],
      });
    }
  }
  return out;
}

/** Maximum number of raw events grouped into a single Pulse burst before splitting. */
export const PULSE_BURST_MAX_EVENTS = 5;

export interface PulseFoldedNote {
  readonly id: string;
  readonly text: string;
  readonly timestamp: string;
}

export interface PulseFoldedItem {
  readonly id: string;
  readonly itemKey: string;
  readonly itemTitle: string;
  /** Canonical live node when the item still exists in the tree. */
  readonly node: NogginNode | null;
  /** Present when the item is currently a deleted tombstone. */
  readonly deletedItem?: DeletedTimelineItem;
  /** Headline change driving the left mark (latest non-note change, or latest note if notes-only). */
  readonly primary: TimelineChange & { id: string };
  /** All raw events folded onto this item within this burst, newest first. */
  readonly events: ReadonlyArray<TimelineChange & { id: string }>;
  /** Non-empty note entries folded onto this item within this burst, newest first. */
  readonly notes: readonly PulseFoldedNote[];
  /** Compact muted trailing cue for non-state actions (e.g. `unlinked`, `renamed`, `moved`). */
  readonly cue: string | null;
  readonly latestMs: number;
}

export interface PulseBurst {
  readonly id: string;
  readonly actorKey: string;
  readonly agent?: AgentIdentity;
  readonly latestTimestamp: string;
  readonly earliestTimestamp: string;
  readonly latestMs: number;
  readonly items: readonly PulseFoldedItem[];
}

export interface PulseDayGroup {
  readonly dayKey: string;
  readonly label: string;
  readonly bursts: readonly PulseBurst[];
}

function localDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function dayLabelFor(date: Date, now: Date): string {
  const key = localDayKey(date);
  if (key === localDayKey(now)) return 'Today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (key === localDayKey(yesterday)) return 'Yesterday';
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Compact clock time without seconds (e.g. `5:20 PM`). */
export function formatPulseClockTime(timestamp: string): string {
  const ms = Date.parse(timestamp);
  if (!Number.isFinite(ms)) return timestamp;
  return new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/**
 * Compact time or range for a burst header: single time (`5:20 PM`) when all
 * events fall in the same minute, or a compact range (`12:54 – 1:24 PM`,
 * dropping a redundant AM/PM on the start time when both share it).
 */
export function formatPulseBurstTime(burst: Pick<PulseBurst, 'earliestTimestamp' | 'latestTimestamp'>): string {
  const end = formatPulseClockTime(burst.latestTimestamp);
  const start = formatPulseClockTime(burst.earliestTimestamp);
  if (start === end) return end;
  const startMatch = start.match(/^(.+?)\s+([AP]M)$/i);
  const endMatch = end.match(/^(.+?)\s+([AP]M)$/i);
  if (startMatch && endMatch && startMatch[2]!.toUpperCase() === endMatch[2]!.toUpperCase()) {
    return `${startMatch[1]} – ${end}`;
  }
  return `${start} – ${end}`;
}

/** Full timestamp (or time range) tooltip for a burst header. */
export function formatPulseBurstTooltip(burst: Pick<PulseBurst, 'earliestTimestamp' | 'latestTimestamp'>): string {
  const latestMs = Date.parse(burst.latestTimestamp);
  const earliestMs = Date.parse(burst.earliestTimestamp);
  if (!Number.isFinite(latestMs)) return burst.latestTimestamp;
  const latestFull = new Date(latestMs).toLocaleString();
  if (!Number.isFinite(earliestMs) || Math.abs(latestMs - earliestMs) < 1000) {
    return latestFull;
  }
  const earliestTime = new Date(earliestMs).toLocaleTimeString();
  const latestTime = new Date(latestMs).toLocaleTimeString();
  const datePart = new Date(latestMs).toLocaleDateString();
  return `${datePart}, ${earliestTime} – ${latestTime}`;
}

/** Multi-line audit tooltip listing every folded event on a Pulse item row. */
export function formatPulseFoldedTooltip(item: Pick<PulseFoldedItem, 'events'>): string {
  return item.events.map((ev) => {
    const ms = Date.parse(ev.timestamp);
    const time = Number.isFinite(ms) ? new Date(ms).toLocaleTimeString() : ev.timestamp;
    const summary = ev.entry.kind === 'note' ? 'Note' : (ev.text || ev.verbLabel);
    return `${summary} · ${time}`;
  }).join('\n');
}

function foldedCueFor(
  primary: TimelineChange,
  events: readonly TimelineChange[],
): string | null {
  switch (primary.entry.kind) {
    case 'linked':
      return 'linked';
    case 'unlinked': {
      const alsoLinked = events.some((ev) => ev.entry.kind === 'linked');
      return alsoLinked ? 'linked → unlinked' : 'unlinked';
    }
    case 'moved':
      return primary.verbLabel.toLowerCase();
    case 'renamed':
      return 'renamed';
    case 'prerequisites':
      return 'prereqs';
    case 'attachments':
      return primary.verbLabel.toLowerCase();
    case 'restored':
      return 'restored';
    case 'deleted':
      return 'deleted';
    case 'status':
      return primary.verbLabel === 'Reopened' ? 'reopened' : null;
    default:
      return null;
  }
}

export interface ProjectPulseOptions {
  readonly now?: number;
  readonly maxEventsPerBurst?: number;
}

/**
 * Group an ordered (newest-first) list of Pulse events into local calendar day
 * sections, consecutive same-actor bursts (capped at `maxEventsPerBurst` events
 * with no within-day time cutoff), and per-item folded rows.
 */
export function projectPulseDays(
  nodes: readonly NogginNode[],
  events: ReadonlyArray<TimelineChange & { id: string }>,
  options: ProjectPulseOptions = {},
): PulseDayGroup[] {
  if (events.length === 0) return [];
  const nowDate = new Date(options.now ?? Date.now());
  const maxEventsPerBurst = Math.max(1, options.maxEventsPerBurst ?? PULSE_BURST_MAX_EVENTS);

  const homeByKey = new Map<string, NogginNode>();
  const indexHome = (list: readonly NogginNode[]) => {
    for (const node of list) {
      if (node.linkTo) continue;
      homeByKey.set(node.key, node);
      indexHome(node.children);
    }
  };
  indexHome(nodes);

  interface RawBurst {
    dayKey: string;
    dayLabel: string;
    actorKey: string;
    agent?: AgentIdentity;
    latestTimestamp: string;
    earliestTimestamp: string;
    latestMs: number;
    earliestMs: number;
    events: Array<TimelineChange & { id: string; tsMs: number }>;
  }

  const rawBursts: RawBurst[] = [];

  for (const ev of events) {
    const live = homeByKey.get(ev.itemKey) ?? null;
    if (!live && !ev.deletedItem) continue;
    const parsed = Date.parse(ev.timestamp);
    const tsMs = Number.isFinite(parsed) ? parsed : 0;
    const date = new Date(tsMs);
    const dayKey = localDayKey(date);
    const actorKey = ev.agent?.by ?? ev.entry.by ?? '';

    const prev = rawBursts[rawBursts.length - 1];
    const canJoin = prev !== undefined
      && prev.dayKey === dayKey
      && prev.actorKey === actorKey
      && prev.events.length < maxEventsPerBurst;

    if (canJoin) {
      prev.events.push({ ...ev, tsMs });
      if (tsMs < prev.earliestMs) {
        prev.earliestMs = tsMs;
        prev.earliestTimestamp = ev.timestamp;
      }
      if (!prev.agent && ev.agent) prev.agent = ev.agent;
    } else {
      rawBursts.push({
        dayKey,
        dayLabel: dayLabelFor(date, nowDate),
        actorKey,
        agent: ev.agent,
        latestTimestamp: ev.timestamp,
        earliestTimestamp: ev.timestamp,
        latestMs: tsMs,
        earliestMs: tsMs,
        events: [{ ...ev, tsMs }],
      });
    }
  }

  const daysByKey = new Map<string, { label: string; bursts: PulseBurst[] }>();
  const dayOrder: string[] = [];

  for (const rb of rawBursts) {
    const burstId = `burst:${rb.events[0]!.id}`;

    // Fold consecutive/multiple events on the same item inside this burst onto one row.
    const itemOrder: string[] = [];
    const byItem = new Map<string, Array<TimelineChange & { id: string; tsMs: number }>>();
    for (const ev of rb.events) {
      let bucket = byItem.get(ev.itemKey);
      if (!bucket) {
        bucket = [];
        byItem.set(ev.itemKey, bucket);
        itemOrder.push(ev.itemKey);
      }
      bucket.push(ev);
    }

    const items: PulseFoldedItem[] = itemOrder.map((itemKey) => {
      const bucket = byItem.get(itemKey)!;
      const primary = bucket.find((e) => e.entry.kind !== 'note') ?? bucket[0]!;
      const notes: PulseFoldedNote[] = [];
      for (const ev of bucket) {
        if (ev.entry.kind === 'note' && ev.text.trim()) {
          notes.push({ id: ev.id, text: ev.text, timestamp: ev.timestamp });
        }
      }
      const liveNode = homeByKey.get(itemKey) ?? null;
      const deletedItem = !liveNode ? bucket.find((e) => e.deletedItem)?.deletedItem : undefined;
      return {
        id: `${burstId}|${itemKey}`,
        itemKey,
        itemTitle: liveNode?.title ?? primary.itemTitle,
        node: liveNode,
        ...(deletedItem ? { deletedItem } : {}),
        primary,
        events: bucket,
        notes,
        cue: foldedCueFor(primary, bucket),
        latestMs: bucket[0]!.tsMs,
      };
    });

    const burst: PulseBurst = {
      id: burstId,
      actorKey: rb.actorKey,
      ...(rb.agent ? { agent: rb.agent } : {}),
      latestTimestamp: rb.latestTimestamp,
      earliestTimestamp: rb.earliestTimestamp,
      latestMs: rb.latestMs,
      items,
    };

    let day = daysByKey.get(rb.dayKey);
    if (!day) {
      day = { label: rb.dayLabel, bursts: [] };
      daysByKey.set(rb.dayKey, day);
      dayOrder.push(rb.dayKey);
    }
    day.bursts.push(burst);
  }

  return dayOrder.map((dayKey) => {
    const day = daysByKey.get(dayKey)!;
    return { dayKey, label: day.label, bursts: day.bursts };
  });
}
