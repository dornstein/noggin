// Orientation view ("Orient"): calm, gestalt-first summary of a large noggin
// across three bounded sections (Now, Up next, Recent). Clicking a top-level
// item in Now selects it and scopes the view to that branch; clicking any row
// selects it in the host's details pane; double-clicking opens details when
// supported (Canvas modal).

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import * as HoverCard from '@radix-ui/react-hover-card';
import type { Noggin } from '@noggin/engine';
import type { NogginNode } from '../types';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { collaboratorDisplayName, presenceLevelOf, type ItemActivity } from '../activity';
import { CollaboratorAvatar } from './CollaboratorAvatar';
import { StateGlyph, type ItemState } from './StateGlyph';
import {
  formatAncestryEyebrow,
  formatCompactAge,
  projectOrientation,
  type OrientActor,
} from './orientView';

const INITIAL_UP_NEXT_LIMIT = 4;

export interface NogginOrientProps {
  noggin: Noggin;
  nodes: readonly NogginNode[];
  selectedId?: string | null;
  hiddenStates?: readonly ItemState[];
  selectedCollaborators?: ReadonlySet<string>;
  search?: string;
  activity?: ItemActivity;
  onSelect: (id: string) => void;
  onOpenDetails?: (id: string) => void;
  onOpenPulse: () => void;
  style?: CSSProperties;
}

function SectionInfoTip({ label, text }: { label: string; text: string }) {
  return (
    <HoverCard.Root openDelay={150} closeDelay={100}>
      <HoverCard.Trigger asChild>
        <button
          type="button"
          className="noggin-orient-info"
          aria-label={`About ${label}: ${text}`}
        >
          <Icon name="info" />
        </button>
      </HoverCard.Trigger>
      <HoverCard.Portal>
        <HoverCard.Content
          className="noggin-orient-tip"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={10}
        >
          {text}
        </HoverCard.Content>
      </HoverCard.Portal>
    </HoverCard.Root>
  );
}

function OrientActorAvatar({ actor, nowMs }: { actor: OrientActor; nowMs: number }) {
  const { identity, lastSeenAt } = actor;
  const presence = presenceLevelOf(lastSeenAt, nowMs);
  const name = identity.name || collaboratorDisplayName(identity.by);
  return (
    <CollaboratorAvatar
      by={identity.by}
      icon={identity.icon}
      color={identity.color}
      presence={presence}
      className="noggin-orient-avatar"
      title={name}
    />
  );
}

export function NogginOrient({
  noggin,
  nodes,
  selectedId,
  hiddenStates,
  selectedCollaborators,
  search,
  onSelect,
  onOpenDetails,
  onOpenPulse,
  style,
}: NogginOrientProps) {
  const [scopedRootKey, setScopedRootKey] = useState<string | null>(null);
  const [showAllUpNext, setShowAllUpNext] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [docTick, setDocTick] = useState(0);

  // Re-project whenever the noggin mutates.
  useEffect(() => {
    const sub = noggin.onDidChange(() => {
      setDocTick((t) => t + 1);
      setNowMs(Date.now());
    });
    return () => sub.dispose();
  }, [noggin]);

  // Reset local scope/disclosure when switching noggins.
  useEffect(() => {
    setScopedRootKey(null);
    setShowAllUpNext(false);
  }, [noggin]);

  // Gentle 60s refresh for relative timestamps and presence badges.
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const projection = useMemo(
    () => projectOrientation(noggin, nodes, {
      now: nowMs,
      hiddenStates,
      selectedCollaborators,
      scopedRootKey,
      search,
    }),
    // docTick ensures re-projection on in-place noggin mutations even if `nodes` ref didn't change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [noggin, nodes, nowMs, hiddenStates, selectedCollaborators, scopedRootKey, search, docTick],
  );

  // Clear stale scope if the scoped root item was closed or deleted.
  useEffect(() => {
    if (scopedRootKey && !projection.scopedRootTitle) {
      setScopedRootKey(null);
    }
  }, [scopedRootKey, projection.scopedRootTitle]);

  const visibleUpNext = showAllUpNext
    ? projection.upNext
    : projection.upNext.slice(0, INITIAL_UP_NEXT_LIMIT);
  const hiddenUpNextCount = Math.max(0, projection.upNext.length - visibleUpNext.length);
  const isEmpty = projection.now.length === 0
    && projection.upNext.length === 0
    && projection.recent.length === 0;

  return (
    <div className="noggin-orient" style={style} role="region" aria-label="Orientation">
      {projection.scopedRootTitle && (
        <div className="noggin-orient-scope">
          <span className="noggin-orient-scope-pill">
            <span className="noggin-orient-scope-text">{projection.scopedRootTitle}</span>
            <button
              type="button"
              className="noggin-orient-scope-clear"
              aria-label="Clear branch scope"
              title="Clear branch scope"
              onClick={() => setScopedRootKey(null)}
            >
              <Icon name="close" />
            </button>
          </span>
        </div>
      )}

      <div className="noggin-orient-body">
        {projection.now.length > 0 && (
          <section className="noggin-orient-section" aria-label="Now">
            <div className="noggin-orient-section-head">
              <span className="noggin-orient-section-title-group">
                <span className="noggin-orient-section-label">Now</span>
                <SectionInfoTip
                  label="Now"
                  text="Open top-level items, with any in-progress child and its latest note."
                />
              </span>
            </div>

            {projection.now.map((branch) => {
              const isScoped = scopedRootKey === branch.key;
              const isSelected = selectedId === branch.id;
              const age = formatCompactAge(branch.lastActivityAt, nowMs);
              return (
                <div key={branch.key} className="noggin-orient-branch">
                  <button
                    type="button"
                    className={cn(
                      'noggin-orient-row',
                      isScoped && 'is-scoped',
                      isSelected && 'is-selected',
                    )}
                    onClick={() => {
                      onSelect(branch.id);
                      setScopedRootKey((prev) => (prev === branch.key ? null : branch.key));
                    }}
                    onDoubleClick={() => onOpenDetails?.(branch.id)}
                  >
                    <div className="noggin-orient-row-line">
                      <span className="noggin-orient-row-left">
                        <span className={cn('noggin-state', branch.state)} aria-hidden="true">
                          <StateGlyph state={branch.state} size={14} />
                        </span>
                        <span className="noggin-orient-title-top">{branch.title}</span>
                      </span>
                      <span className="noggin-orient-row-right">
                        {branch.pctDone !== null && (
                          <span
                            className="noggin-orient-bar"
                            title={`${branch.pctDone}% done`}
                            aria-label={`${branch.pctDone}% done`}
                          >
                            <span
                              className="noggin-orient-bar-fill"
                              style={{ width: `${branch.pctDone}%` }}
                            />
                          </span>
                        )}
                        {branch.actor && <OrientActorAvatar actor={branch.actor} nowMs={nowMs} />}
                        {age && (
                          <span className={branch.stale ? 'noggin-orient-age-stale' : 'noggin-orient-age'}>
                            {age}
                          </span>
                        )}
                      </span>
                    </div>
                    {branch.notePreview && (
                      <div className="noggin-orient-note">≡ {branch.notePreview}</div>
                    )}
                  </button>

                  {branch.children.length > 0 && (
                    <div className="noggin-orient-branch-children">
                      {branch.children.map((child) => (
                        <button
                          key={child.key}
                          type="button"
                          className={cn(
                            'noggin-orient-row',
                            selectedId === child.id && 'is-selected',
                          )}
                          onClick={() => onSelect(child.id)}
                          onDoubleClick={() => onOpenDetails?.(child.id)}
                        >
                          <div className="noggin-orient-row-line">
                            <span className="noggin-orient-row-left">
                              <span className={cn('noggin-state', child.state)} aria-hidden="true">
                                <StateGlyph state={child.state} size={14} />
                              </span>
                              <span className="noggin-orient-title">{child.title}</span>
                            </span>
                          </div>
                          {child.notePreview && (
                            <div className="noggin-orient-note">≡ {child.notePreview}</div>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}

        {visibleUpNext.length > 0 && (
          <section className="noggin-orient-section" aria-label="Up next">
            <div className="noggin-orient-section-head">
              <span className="noggin-orient-section-title-group">
                <span className="noggin-orient-section-label">Up next</span>
                <SectionInfoTip
                  label="Up next"
                  text="Ready items that unblock waiting work, open drafts, and long-paused items."
                />
              </span>
            </div>

            {visibleUpNext.map((item) => {
              const eyebrow = formatAncestryEyebrow(item.ancestry, scopedRootKey);
              const age = formatCompactAge(item.lastActivityAt, nowMs);
              return (
                <button
                  key={item.key}
                  type="button"
                  className={cn(
                    'noggin-orient-row',
                    selectedId === item.id && 'is-selected',
                  )}
                  onClick={() => onSelect(item.id)}
                  onDoubleClick={() => onOpenDetails?.(item.id)}
                >
                  {eyebrow && <div className="noggin-orient-ancestry">{eyebrow}</div>}
                  <div className="noggin-orient-row-line">
                    <span className="noggin-orient-row-left">
                      <span className={cn('noggin-state', item.state)} aria-hidden="true">
                        <StateGlyph state={item.state} size={14} />
                      </span>
                      <span className="noggin-orient-title">{item.title}</span>
                    </span>
                    <span className="noggin-orient-row-right">
                      {item.unblocks > 0 ? (
                        <span className="noggin-orient-unblocks">unblocks {item.unblocks}</span>
                      ) : item.stale && age ? (
                        <span className="noggin-orient-age-stale">{age}</span>
                      ) : null}
                    </span>
                  </div>
                  {item.notePreview && (
                    <div className="noggin-orient-note">≡ {item.notePreview}</div>
                  )}
                </button>
              );
            })}

            {(hiddenUpNextCount > 0 || showAllUpNext) && projection.upNext.length > INITIAL_UP_NEXT_LIMIT && (
              <button
                type="button"
                className="noggin-orient-more"
                onClick={() => setShowAllUpNext((prev) => !prev)}
              >
                {showAllUpNext ? 'Show fewer' : `+${hiddenUpNextCount} more`}
              </button>
            )}
          </section>
        )}

        {projection.recent.length > 0 && (
          <section className="noggin-orient-section" aria-label="Recent">
            <div className="noggin-orient-section-head">
              <span className="noggin-orient-section-title-group">
                <span className="noggin-orient-section-label">Recent</span>
                <SectionInfoTip
                  label="Recent"
                  text="Most recently changed items, one row per item. Open Pulse for every event."
                />
              </span>
              <button
                type="button"
                className="noggin-orient-link"
                onClick={onOpenPulse}
              >
                Pulse →
              </button>
            </div>

            {projection.recent.map((item) => {
              const eyebrow = formatAncestryEyebrow(item.ancestry, scopedRootKey);
              const age = formatCompactAge(item.timestampMs, nowMs);
              return (
                <button
                  key={item.key}
                  type="button"
                  className={cn(
                    'noggin-orient-row',
                    selectedId === item.id && 'is-selected',
                  )}
                  onClick={() => onSelect(item.id)}
                  onDoubleClick={() => onOpenDetails?.(item.id)}
                >
                  {eyebrow && <div className="noggin-orient-ancestry">{eyebrow}</div>}
                  <div className="noggin-orient-row-line">
                    <span className="noggin-orient-row-left">
                      <span className={cn('noggin-state', item.state)} aria-hidden="true">
                        <StateGlyph state={item.state} size={14} />
                      </span>
                      <span className="noggin-orient-title">{item.title}</span>
                    </span>
                    <span className="noggin-orient-row-right">
                      {item.actor && <OrientActorAvatar actor={item.actor} nowMs={nowMs} />}
                      {age && <span className="noggin-orient-age">{age}</span>}
                    </span>
                  </div>
                  {item.notePreview && (
                    <div className="noggin-orient-note">≡ {item.notePreview}</div>
                  )}
                </button>
              );
            })}
          </section>
        )}

        {isEmpty && (
          <div className="noggin-orient-empty">
            Nothing matching the current filters.
          </div>
        )}
      </div>
    </div>
  );
}
