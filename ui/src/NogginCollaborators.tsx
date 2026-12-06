// Collaborators bar: lists everyone recorded in the noggin's `collaborators`
// list, one line each, with their permanently assigned icon and color plus
// when they were last seen. Sits above the tree view inside the noggin pane.

import { useEffect, useState } from 'react';
import type { Collaborator, Noggin } from '@noggin/engine';
import { Icon } from './Icon';
import { cn } from './cn';
import {
  AGENT_COLOR_COUNT,
  collaboratorDisplayName,
  type ItemActivity,
} from './activity';

/** @public Props for {@link NogginCollaborators}. */
export interface NogginCollaboratorsProps {
  /** Live noggin whose persisted `collaborators` list to display. */
  noggin: Noggin | null;
  /** Optional live row activity, used to highlight currently active agents. */
  activity?: ItemActivity;
  /** Extra class on the root element. */
  className?: string;
}

/**
 * @public
 * Shows every collaborator recorded in `noggin.collaborators`, one line
 * each, in the order stored in the noggin. Hidden when the list is empty.
 */
export function NogginCollaborators({ noggin, activity, className }: NogginCollaboratorsProps) {
  const [collaborators, setCollaborators] = useState<readonly Collaborator[]>(
    () => noggin?.collaborators ?? [],
  );

  useEffect(() => {
    if (!noggin) {
      setCollaborators([]);
      return;
    }
    setCollaborators(noggin.collaborators ?? []);
    const sub = noggin.onDidChange(() => {
      setCollaborators(noggin.collaborators ?? []);
    });
    return () => sub.dispose();
  }, [noggin]);

  if (collaborators.length === 0) return null;

  const activeIds = new Set<string>();
  if (activity) {
    for (const row of activity.values()) {
      if (row.phase === 'active') activeIds.add(row.by);
    }
  }

  return (
    <section className={cn('noggin-collaborators', className)} aria-label="Collaborators">
      <ul className="noggin-collaborators-list">
        {collaborators.map((c) => {
          const isActive = activeIds.has(c.id);
          const colorSlot = (c.color % AGENT_COLOR_COUNT) + 1;
          const tooltip = [
            c.id,
            `First seen: ${formatFullTs(c.firstSeenAt)}`,
            `Last seen: ${formatFullTs(c.lastSeenAt)}`,
          ].join('\n');
          return (
            <li
              key={c.id}
              className={cn('noggin-collaborator-row', isActive && 'active')}
              title={tooltip}
            >
              <span
                className={cn('noggin-collaborator-icon', isActive && 'active')}
                style={{ color: `var(--noggin-agent-${colorSlot}-fg)` }}
                aria-hidden="true"
              >
                <Icon name={c.icon} />
              </span>
              <span className="noggin-collaborator-name">{c.name || collaboratorDisplayName(c.id)}</span>
              <time
                className="noggin-collaborator-seen"
                dateTime={c.lastSeenAt}
                title={formatFullTs(c.lastSeenAt)}
              >
                {formatRelativeTs(c.lastSeenAt)}
              </time>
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
