import { useEffect, useState } from 'react';
import type { HistoryEntry, Item, Noggin } from '@noggin/engine';
import type { NogginNode } from '../types';
import { collaboratorOf, AGENT_ICON, type AgentIdentity } from '../activity';
import type { ItemState } from './StateGlyph';

/** Kind of change shown by a Pulse / History / popover row's summary mark. */
export type TimelineChangeKind = ItemState | 'added' | 'moved' | 'note' | 'edited' | 'deleted';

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

function fallbackIcon(by: string): string {
  if (by === 'user') return 'account';
  if (by === 'agent:copilot' || by.startsWith('agent:copilot/')) return AGENT_ICON;
  if (by.startsWith('agent:')) return 'robot';
  return 'gear';
}

/** Resolve display identity (icon, palette slot, name) for any `by` actor on a history entry. */
export function resolveHistoryAgent(
  noggin: Noggin | null | undefined,
  by: string | undefined,
): AgentIdentity | undefined {
  if (!by) return undefined;
  const persisted = collaboratorOf(noggin, by);
  if (persisted) return persisted;
  return { by, color: null, icon: fallbackIcon(by) };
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
      return { kind: 'moved', verbLabel: 'Linked', text: `Linked under ${titleForKey(noggin, entry.parentKey)}` };
    case 'unlinked':
      return { kind: 'moved', verbLabel: 'Unlinked', text: `Unlinked from ${titleForKey(noggin, entry.parentKey)}` };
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
