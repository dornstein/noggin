// Collaborators bar: lists everyone recorded in the noggin's `collaborators`
// list as wrapping chips with their permanently assigned icon and color, and
// last-activity details in the tooltip. Sits above the tree view inside the
// noggin pane.

import { useEffect, useState } from 'react';
import type { Collaborator, Noggin } from '@noggin/engine';
import { cn } from './cn';
import { CollaboratorAvatar } from './internal/CollaboratorAvatar';
import {
  PRESENCE_LABEL,
  collaboratorDisplayName,
  nextPresenceChangeMs,
  presenceLevelOf,
  type ItemActivity,
  type PresenceLevel,
} from './activity';

/** @public Props for {@link NogginCollaborators}. */
export interface NogginCollaboratorsProps {
  /** Live noggin whose persisted `collaborators` list to display. */
  noggin: Noggin | null;
  /** Optional live row activity, used to keep currently active agents fresh. */
  activity?: ItemActivity;
  /** Extra class on the root element. */
  className?: string;
}

const PRESENCE_RANK: Record<PresenceLevel, number> = {
  active: 0,
  recent: 1,
  idle: 2,
  inactive: 3,
};

/**
 * @public
 * Shows every collaborator recorded in `noggin.collaborators` as wrapping
 * chips in the order stored in the noggin, with Teams-style presence overlays
 * derived from `lastSeenAt` and last-activity timestamps in each chip's tooltip.
 * Hidden when the list is empty.
 */
export function NogginCollaborators({ noggin, activity, className }: NogginCollaboratorsProps) {
  const [collaborators, setCollaborators] = useState<readonly Collaborator[]>(
    () => noggin?.collaborators ?? [],
  );
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!noggin) {
      setCollaborators([]);
      return;
    }
    setCollaborators(noggin.collaborators ?? []);
    setNow(Date.now());
    const sub = noggin.onDidChange(() => {
      setCollaborators(noggin.collaborators ?? []);
      setNow(Date.now());
    });
    return () => sub.dispose();
  }, [noggin]);

  // Schedule a single timer for the earliest upcoming presence tier transition.
  useEffect(() => {
    let soonest: number | null = null;
    for (const c of collaborators) {
      const wait = nextPresenceChangeMs(c.lastSeenAt, now);
      if (wait !== null && (soonest === null || wait < soonest)) soonest = wait;
    }
    if (soonest === null) return;
    const timer = setTimeout(() => setNow(Date.now()), soonest);
    return () => clearTimeout(timer);
  }, [collaborators, now]);

  if (collaborators.length === 0) return null;

  const liveByAgent = new Map<string, PresenceLevel>();
  if (activity) {
    for (const row of activity.values()) {
      const prev = liveByAgent.get(row.by);
      if (!prev || PRESENCE_RANK[row.phase] < PRESENCE_RANK[prev]) {
        liveByAgent.set(row.by, row.phase);
      }
    }
  }

  return (
    <section className={cn('noggin-collaborators', className)} aria-label="Collaborators">
      <ul className="noggin-collaborators-list">
        {collaborators.map((c) => {
          const fromStamp = presenceLevelOf(c.lastSeenAt, now);
          const fromLive = liveByAgent.get(c.id);
          const presence = fromLive && PRESENCE_RANK[fromLive] < PRESENCE_RANK[fromStamp]
            ? fromLive
            : fromStamp;
          const tooltip = [
            c.id,
            `${PRESENCE_LABEL[presence]} · last active ${formatRelativeTs(c.lastSeenAt)} (${formatFullTs(c.lastSeenAt)})`,
            `First seen: ${formatFullTs(c.firstSeenAt)}`,
          ].join('\n');
          return (
            <li
              key={c.id}
              className="noggin-collaborator-row"
              data-presence={presence}
              title={tooltip}
            >
              <CollaboratorAvatar
                by={c.id}
                icon={c.icon}
                color={c.color}
                presence={presence}
                className="noggin-collaborator-avatar"
              />
              <span className="noggin-collaborator-name">{c.name || collaboratorDisplayName(c.id)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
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
