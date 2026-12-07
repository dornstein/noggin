import { useEffect, useState } from 'react';
import type { ChangeEvent, Entry, Item, Noggin } from '@noggin/engine';
import type { NogginNode } from '../types';
import { retainAgentIdentity, type AgentIdentity } from '../activity';
import type { ItemState } from './StateGlyph';

/** Kind of change shown by a Timeline row's summary mark (aligned with chat summary marks). */
export type TimelineChangeKind = ItemState | 'added' | 'moved' | 'note' | 'edited' | 'deleted';

export interface DeletedTimelineItem {
  key: string;
  title: string;
  status: Item['status'];
  paused?: boolean;
}

export interface TimelineChange {
  kind: TimelineChangeKind;
  text: string;
  timestamp: string;
  agent?: AgentIdentity;
  /** Present when `kind === 'deleted'`, so Timeline can render and restore tombstones. */
  deletedItem?: DeletedTimelineItem;
}

/** True for synthetic Timeline rows representing deleted tombstones. */
export function isDeletedTimelineNode(node: NogginNode): boolean {
  return node.id.startsWith('deleted:');
}

const EMPTY: ReadonlyMap<string, TimelineChange> = new Map();

function itemStateOf(item: Item, noggin: Noggin): ItemState {
  if (item.status === 'done') return 'done';
  if (item.paused) return 'paused';
  if (item.status === 'in_progress') return 'in_progress';
  if (item.after?.some((depKey) => {
    const dep = noggin.findByKey(depKey);
    return dep && 'status' in dep && dep.status !== 'done';
  })) return 'waiting';
  return 'ready';
}

function classifyNoteKind(text: string, item: Item, noggin: Noggin): TimelineChangeKind {
  const normalized = text.trim().toLowerCase();
  if (normalized === 'closed') return 'done';
  if (normalized === 'started') return 'in_progress';
  if (normalized === 'paused') return 'paused';
  if (normalized === 'reopened' || normalized === 'resumed' || normalized === 'not started' || normalized === 'restored') {
    const current = itemStateOf(item, noggin);
    return current === 'done' || current === 'paused' ? 'ready' : current;
  }
  return 'note';
}

const LIFECYCLE_NOTES = new Set([
  'closed', 'started', 'paused', 'resumed', 'reopened', 'not started', 'restored',
]);

function summarizeAppendedNotes(addedNotes: readonly { text: string }[], item: Item, noggin: Noggin): {
  kind: TimelineChangeKind;
  texts: string[];
} {
  if (addedNotes.length > 1 && addedNotes.every((n) => LIFECYCLE_NOTES.has(n.text.trim().toLowerCase()))) {
    const state = itemStateOf(item, noggin);
    const label = state === 'paused' ? 'paused'
      : state === 'in_progress' ? 'started'
      : state === 'done' ? 'closed'
      : addedNotes[addedNotes.length - 1]!.text;
    return { kind: state, texts: [label] };
  }
  const lastText = addedNotes[addedNotes.length - 1]!.text;
  return {
    kind: classifyNoteKind(lastText, item, noggin),
    texts: addedNotes.map((n) => n.text),
  };
}

/**
 * Reconstruct the latest change preview for an item from its persisted
 * timestamps and notes (`lastChangedAt`, `createdAt`, `notes[]`).
 */
function inferSeedChange(item: Item, noggin: Noggin): { kind: TimelineChangeKind; text: string; timestamp: string } | null {
  const lastNote = item.notes[item.notes.length - 1];
  const timestamp = item.lastChangedAt ?? lastNote?.timestamp ?? item.createdAt;
  if (!timestamp) return null;
  if (lastNote) {
    if (!item.lastChangedAt) {
      return { kind: classifyNoteKind(lastNote.text, item, noggin), text: lastNote.text, timestamp };
    }
    const noteMs = Date.parse(lastNote.timestamp);
    const changedMs = Date.parse(item.lastChangedAt);
    if (
      lastNote.timestamp === item.lastChangedAt
      || (Number.isFinite(noteMs) && Number.isFinite(changedMs) && Math.abs(changedMs - noteMs) <= 2_000)
    ) {
      return { kind: classifyNoteKind(lastNote.text, item, noggin), text: lastNote.text, timestamp };
    }
  }
  if (!item.lastChangedAt || item.lastChangedAt === item.createdAt) {
    return { kind: 'added', text: 'Added', timestamp };
  }
  return { kind: 'edited', text: 'Updated', timestamp };
}

/**
 * Tracks the latest change per item for the Timeline view. Seeds on creation
 * from persisted document stamps (`lastChangedAt`, `lastChangedBy`, `notes`)
 * so the Timeline survives reloads and restarts, then layers richer live diff
 * descriptions (`Renamed from …`, `Prerequisites changed`, `Moved`) on top as
 * changes arrive.
 */
export class TimelineTracker {
  private before: Map<string, Entry>;
  private readonly recent = new Map<string, TimelineChange>();
  private readonly identities = new Map<string, NonNullable<ReturnType<typeof retainAgentIdentity>>>();

  constructor(private readonly noggin: Noggin) {
    this.before = new Map(noggin.items.map((item) => [item.key, item]));
    this.seedFromDocument();
  }

  /** Current timeline map (oldest → newest; `buildTimeline` reverses it). */
  snapshot(): ReadonlyMap<string, TimelineChange> {
    return new Map(this.recent);
  }

  private seedFromDocument(): void {
    const entries: Array<{
      item: Item;
      kind: TimelineChangeKind;
      text: string;
      timestamp: string;
      tsMs: number;
      order: number;
      deletedItem?: DeletedTimelineItem;
    }> = [];
    let order = 0;
    for (const entry of this.noggin.items) {
      if (!('title' in entry)) continue;
      const inferred = inferSeedChange(entry, this.noggin);
      if (!inferred) continue;
      const parsed = Date.parse(inferred.timestamp);
      entries.push({
        item: entry,
        kind: inferred.kind,
        text: inferred.text,
        timestamp: inferred.timestamp,
        tsMs: Number.isFinite(parsed) ? parsed : 0,
        order: order++,
      });
    }
    for (const deleted of this.noggin.deleted ?? []) {
      const timestamp = deleted.lastChangedAt ?? deleted.createdAt;
      if (!timestamp) continue;
      const parsed = Date.parse(timestamp);
      entries.push({
        item: deleted,
        kind: 'deleted',
        text: 'deleted',
        timestamp,
        tsMs: Number.isFinite(parsed) ? parsed : 0,
        order: order++,
        deletedItem: {
          key: deleted.key,
          title: deleted.title,
          status: deleted.status,
          ...(deleted.paused ? { paused: true } : {}),
        },
      });
    }
    // Insert oldest-first so `buildTimeline` (which reverses `recent`) places newest at top.
    entries.sort((a, b) => (a.tsMs - b.tsMs) || (a.order - b.order));
    for (const { item, kind, text, timestamp, deletedItem } of entries) {
      const held = retainAgentIdentity(this.noggin, item.lastChangedBy);
      if (held) this.identities.set(item.key, held);
      this.recent.set(item.key, {
        kind,
        text,
        timestamp,
        ...(held ? { agent: held.identity } : {}),
        ...(deletedItem ? { deletedItem } : {}),
      });
    }
  }

  observe(changes: ChangeEvent): ReadonlyMap<string, TimelineChange> {
    const next = new Map(this.noggin.items.map((item) => [item.key, item]));
    const deletedByKey = new Map((this.noggin.deleted ?? []).map((item) => [item.key, item]));

    // Drop any tombstone entry that was purged without being restored.
    for (const [key, entry] of [...this.recent]) {
      if (entry.kind === 'deleted' && !deletedByKey.has(key) && !next.has(key)) {
        this.recent.delete(key);
        this.identities.get(key)?.dispose();
        this.identities.delete(key);
      }
    }

    for (const key of new Set(changes.flatMap((change) => 'key' in change ? [change.key] : []))) {
      const item = next.get(key);
      if (!item || !('title' in item)) {
        const tomb = deletedByKey.get(key);
        if (tomb) {
          let held = this.identities.get(key);
          if (held?.identity.by !== tomb.lastChangedBy) {
            const nextIdentity = retainAgentIdentity(this.noggin, tomb.lastChangedBy);
            held?.dispose();
            held = nextIdentity;
            if (held) this.identities.set(key, held);
            else this.identities.delete(key);
          }
          this.recent.delete(key);
          this.recent.set(key, {
            kind: 'deleted',
            text: 'deleted',
            timestamp: tomb.lastChangedAt ?? new Date().toISOString(),
            ...(held ? { agent: held.identity } : {}),
            deletedItem: {
              key: tomb.key,
              title: tomb.title,
              status: tomb.status,
              ...(tomb.paused ? { paused: true } : {}),
            },
          });
        } else {
          this.recent.delete(key);
          this.identities.get(key)?.dispose();
          this.identities.delete(key);
        }
        continue;
      }
      const previous = this.before.get(key);
      const old: Item | undefined = previous && 'title' in previous ? previous : undefined;
      const wasDeleted = this.recent.get(key)?.kind === 'deleted';
      const parts: string[] = [];
      let kind: TimelineChangeKind = 'edited';
      if (!old) {
        const lastNote = item.notes[item.notes.length - 1];
        if (wasDeleted || lastNote?.text.trim().toLowerCase() === 'restored') {
          parts.push('restored');
          kind = classifyNoteKind('restored', item, this.noggin);
        } else {
          parts.push('Added');
          kind = 'added';
        }
      } else {
        if (old.title !== item.title) parts.push(`Renamed from "${old.title}"`);
        if (old.status !== item.status) {
          parts.push(item.status === 'done' ? 'Closed' : item.status === 'in_progress' ? 'Started' : 'Not started');
          kind = itemStateOf(item, this.noggin);
        }
        if (!!old.paused !== !!item.paused) {
          parts.push(item.paused ? 'Paused' : 'Resumed');
          kind = itemStateOf(item, this.noggin);
        }
        if (JSON.stringify(old.after ?? []) !== JSON.stringify(item.after ?? [])) parts.push('Prerequisites changed');
        const moved = changes.some((change) => change.kind === 'moved' && change.key === key);
        if (moved && (old.parentKey !== item.parentKey || old.lastChangedAt !== item.lastChangedAt)) {
          parts.push('Moved');
          if (parts.length === 1) kind = 'moved';
        }
      }
      const oldNotes = old?.notes ?? [];
      // Compare prior notes by text (not timestamp): RemoteNoggin silently
      // updates predicted timestamps to server timestamps on confirmation.
      const appended = !!old && item.notes.length > oldNotes.length
        && oldNotes.every((note, index) => note.text === item.notes[index]?.text);
      const noteTextsDiffer = !!old && (
        item.notes.length !== oldNotes.length
        || oldNotes.some((note, index) => note.text !== item.notes[index]?.text)
      );
      if (appended) {
        const addedNotes = item.notes.slice(oldNotes.length);
        const summarized = summarizeAppendedNotes(addedNotes, item, this.noggin);
        // Lifecycle notes already explain state changes without duplicate labels.
        if (old && old.title === item.title && JSON.stringify(old.after ?? []) === JSON.stringify(item.after ?? [])) {
          parts.length = 0;
        }
        parts.push(...summarized.texts);
        kind = summarized.kind;
      } else if (noteTextsDiffer) {
        parts.push('Notes changed');
        if (parts.length === 1) kind = 'note';
      }
      // RPC confirmation can change only the predicted timestamp. It isn't a new edit.
      if (parts.length) {
        let held = this.identities.get(key);
        if (held?.identity.by !== item.lastChangedBy) {
          const nextIdentity = retainAgentIdentity(this.noggin, item.lastChangedBy);
          held?.dispose();
          held = nextIdentity;
          if (held) this.identities.set(key, held);
          else this.identities.delete(key);
        }
        this.recent.delete(key);
        this.recent.set(key, {
          kind,
          text: parts.join('\n'),
          timestamp: item.lastChangedAt ?? new Date().toISOString(),
          ...(held ? { agent: held.identity } : {}),
        });
      }
    }
    this.before = next;
    return new Map(this.recent);
  }

  dispose(): void {
    for (const held of this.identities.values()) held.dispose();
    this.identities.clear();
    this.recent.clear();
  }
}

export function useTimeline(noggin: Noggin, fileId: string | null | undefined): ReadonlyMap<string, TimelineChange> {
  const [state, setState] = useState<{
    noggin: Noggin;
    fileId: string | null | undefined;
    changes: ReadonlyMap<string, TimelineChange>;
  } | null>(null);
  useEffect(() => {
    const tracker = new TimelineTracker(noggin);
    setState({ noggin, fileId, changes: tracker.snapshot() });
    const sub = noggin.onDidChange((changes) => {
      setState({ noggin, fileId, changes: tracker.observe(changes) });
    });
    return () => {
      sub.dispose();
      tracker.dispose();
    };
  }, [noggin, fileId]);
  return state?.noggin === noggin && state.fileId === fileId ? state.changes : EMPTY;
}

export function buildTimeline(
  nodes: readonly NogginNode[],
  recent: ReadonlyMap<string, TimelineChange>,
): NogginNode[] {
  const home = new Map<string, NogginNode>();
  const visit = (list: readonly NogginNode[]) => {
    for (const node of list) {
      if (node.linkTo) continue;
      home.set(node.key, { ...node, children: [] });
      visit(node.children);
    }
  };
  visit(nodes);
  return [...recent.entries()].reverse().flatMap(([key, change]) => {
    const node = home.get(key);
    if (node) return [node];
    if (change.deletedItem) {
      return [{
        id: `deleted:${change.deletedItem.key}`,
        key: change.deletedItem.key,
        path: '',
        title: change.deletedItem.title,
        status: change.deletedItem.status,
        ...(change.deletedItem.paused ? { paused: true } : {}),
        noteCount: 0,
        children: [],
      }];
    }
    return [];
  });
}
