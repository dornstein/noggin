import { useEffect, useState } from 'react';
import type { ChangeEvent, Entry, Item, Noggin } from '@noggin/engine';
import type { NogginNode } from '../types';
import { retainAgentIdentity, type AgentIdentity } from '../activity';

export interface TimelineChange {
  text: string;
  timestamp: string;
  agent?: AgentIdentity;
}

const EMPTY: ReadonlyMap<string, TimelineChange> = new Map();

/** Keeps only the latest observed change per item, never historical document stamps. */
export class TimelineTracker {
  private before: Map<string, Entry>;
  private readonly recent = new Map<string, TimelineChange>();
  private readonly identities = new Map<string, NonNullable<ReturnType<typeof retainAgentIdentity>>>();

  constructor(private readonly noggin: Noggin) {
    this.before = new Map(noggin.items.map((item) => [item.key, item]));
  }

  observe(changes: ChangeEvent): ReadonlyMap<string, TimelineChange> {
    const next = new Map(this.noggin.items.map((item) => [item.key, item]));
    for (const key of new Set(changes.flatMap((change) => 'key' in change ? [change.key] : []))) {
      const item = next.get(key);
      if (!item || !('title' in item)) {
        this.recent.delete(key);
        this.identities.get(key)?.dispose();
        this.identities.delete(key);
        continue;
      }
      const previous = this.before.get(key);
      const old: Item | undefined = previous && 'title' in previous ? previous : undefined;
      const parts: string[] = [];
      if (!old) parts.push('Added');
      else {
        if (old.title !== item.title) parts.push(`Renamed from "${old.title}"`);
        if (old.status !== item.status) parts.push(
          item.status === 'done' ? 'Closed' : item.status === 'in_progress' ? 'Started' : 'Not started',
        );
        if (!!old.paused !== !!item.paused) parts.push(item.paused ? 'Paused' : 'Resumed');
        if (JSON.stringify(old.after ?? []) !== JSON.stringify(item.after ?? [])) parts.push('Prerequisites changed');
        const moved = changes.some((change) => change.kind === 'moved' && change.key === key);
        if (moved && (old.parentKey !== item.parentKey || old.lastChangedAt !== item.lastChangedAt)) {
          parts.push('Moved');
        }
      }
      const oldNotes = old?.notes ?? [];
      const appended = item.notes.length > oldNotes.length
        && oldNotes.every((note, index) => note.text === item.notes[index]?.text
          && note.timestamp === item.notes[index]?.timestamp);
      if (appended) {
        // Lifecycle notes already explain state changes without duplicate labels.
        if (old && old.title === item.title && JSON.stringify(old.after ?? []) === JSON.stringify(item.after ?? [])) {
          parts.length = 0;
        }
        parts.push(...item.notes.slice(oldNotes.length).map((note) => note.text));
      } else if (old && JSON.stringify(old.notes) !== JSON.stringify(item.notes)) {
        parts.push('Notes changed');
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
          text: parts.join('\n'),
          timestamp: new Date().toISOString(),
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
  return [...recent.keys()].reverse().flatMap((key) => {
    const node = home.get(key);
    return node ? [node] : [];
  });
}
