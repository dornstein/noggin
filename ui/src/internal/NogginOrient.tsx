// Orientation view ("Orient"): calm, gestalt-first summary of a large noggin
// across four bounded sections (Now, Up next, Recent, Paused). Single-click
// selects an item; double-click opens details (when supported by the host);
// hover/focus actions and right-click menus share the unified per-item
// command system (plus Orient's item-filter slot).

import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import * as HoverCard from '@radix-ui/react-hover-card';
import type { Noggin } from '@noggin/engine';
import type { NogginActions } from '../actions';
import type {
  NogginNode,
  NogginSkillItemTarget,
  NogginSkillOption,
  NogginSkillRunMode,
  NogginWorkflowActions,
  NogginWorkflowRun,
  TreeContextMenuEntry,
  TreeContextMenuRenderProps,
} from '../types';
import { Icon } from '../Icon';
import { cn } from '../cn';
import {
  collaboratorDisplayName,
  collaboratorOf,
  presenceLevelOf,
  type ItemActivity,
  type PresenceLevel,
  type RowActivityKind,
} from '../activity';
import { CollaboratorChip } from './CollaboratorChip';
import { CollaboratorHoverCard } from './CollaboratorHoverCard';
import { ItemRowActions } from './ItemRowActions';
import { buildItemCommands, type ItemContextCommand } from './itemCommands';
import type { HiddenStateEntry } from './collaboratorFilter';
import { StateGlyph } from './StateGlyph';
import { TreeRowContextMenu } from './TreeContextMenuView';
import { rowLabelText, type TreeRowLabel } from './TreeToolbar';
import { NogginSlice } from '../NogginSlice';
import { buildNogginSlice, type NogginSliceNode } from '../sliceTree';
import {
  formatAncestryEyebrow,
  formatCompactAge,
  projectOrientation,
  type OrientActor,
  type OrientNowBranch,
  type OrientPausedItem,
  type OrientUpNextItem,
} from './orientView';

const INITIAL_UP_NEXT_LIMIT = 4;
const INITIAL_PAUSED_LIMIT = 4;

export interface NogginOrientProps {
  noggin: Noggin;
  actions: NogginActions;
  nodes: readonly NogginNode[];
  show: TreeRowLabel;
  selectedId?: string | null;
  hiddenStates?: readonly HiddenStateEntry[];
  selectedCollaborators?: ReadonlySet<string>;
  search?: string;
  activity?: ItemActivity;
  onSelect: (id: string) => void;
  onOpenDetails?: (id: string) => void;
  onRevealInView: (id: string, target: 'natural' | 'flow') => void;
  onOpenPulse: () => void;
  skills?: readonly NogginSkillOption[];
  onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  workflowRuns?: readonly NogginWorkflowRun[];
  workflowActions?: NogginWorkflowActions;
  renderContextMenu?: (props: TreeContextMenuRenderProps) => ReactNode;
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

interface OrientChipInfo {
  readonly by: string;
  readonly name: string;
  readonly icon: string;
  readonly color: number | null;
  readonly presence: PresenceLevel;
  readonly actionKind?: RowActivityKind;
  readonly workflowRun?: NogginWorkflowRun;
}

function collectOrientChips({
  noggin,
  itemKey,
  actor,
  activity,
  workflowRunsById,
  nowMs,
}: {
  noggin: Noggin;
  itemKey: string;
  actor?: OrientActor;
  activity?: ItemActivity;
  workflowRunsById: ReadonlyMap<string, NogginWorkflowRun>;
  nowMs: number;
}): OrientChipInfo[] {
  const chips: OrientChipInfo[] = [];
  const seen = new Set<string>();

  if (activity) {
    for (const cursor of activity.values()) {
      if (cursor.targetKey !== itemKey || seen.has(cursor.by)) continue;
      seen.add(cursor.by);
      const workflowRun = workflowRunsById.get(cursor.by);
      const name = cursor.name
        || collaboratorOf(noggin, cursor.by)?.name
        || workflowRun?.displayName
        || workflowRun?.skillName
        || collaboratorDisplayName(cursor.by);
      chips.push({
        by: cursor.by,
        name,
        icon: cursor.icon,
        color: cursor.color,
        presence: cursor.phase,
        actionKind: cursor.kind,
        workflowRun,
      });
    }
  }

  if (actor && !seen.has(actor.identity.by)) {
    const { identity, lastSeenAt } = actor;
    const workflowRun = workflowRunsById.get(identity.by);
    const isRunningWorkflow = workflowRun?.status === 'running' || workflowRun?.status === 'pending';
    const presence: PresenceLevel = isRunningWorkflow
      ? 'active'
      : presenceLevelOf(lastSeenAt, nowMs);
    const name = identity.name
      || workflowRun?.displayName
      || workflowRun?.skillName
      || collaboratorDisplayName(identity.by);
    chips.push({
      by: identity.by,
      name,
      icon: identity.icon,
      color: identity.color,
      presence,
      workflowRun,
    });
  }

  return chips;
}

function OrientActorChips({
  noggin,
  itemId,
  itemKey,
  chips,
  variant = 'inline',
  onOpenDetails,
  workflowActions,
  onCardOpenChange,
}: {
  noggin: Noggin;
  itemId: string;
  itemKey: string;
  chips: readonly OrientChipInfo[];
  variant?: 'inline' | 'hover-dock';
  onOpenDetails?: (id: string) => void;
  workflowActions?: NogginWorkflowActions;
  onCardOpenChange?: (by: string, open: boolean) => void;
}) {
  if (chips.length === 0) return null;
  const isDock = variant === 'hover-dock';
  const rendered = chips.map((chip) => (
    <CollaboratorHoverCard
      key={chip.by}
      noggin={noggin}
      by={chip.by}
      name={chip.name}
      icon={chip.icon}
      color={chip.color}
      presence={chip.presence}
      scope={{ kind: 'item', itemKey }}
      onOpenItemDetails={onOpenDetails ? () => onOpenDetails(itemId) : undefined}
      onOpenChange={onCardOpenChange ? (open) => onCardOpenChange(chip.by, open) : undefined}
      workflowRun={chip.workflowRun}
      workflowActions={workflowActions}
    >
      <CollaboratorChip
        className={isDock ? 'noggin-hover-collaborator-chip' : 'noggin-orient-actor'}
        size="compact"
        by={chip.by}
        name={chip.name}
        icon={chip.icon}
        color={chip.color}
        presence={chip.presence}
        actionKind={chip.actionKind}
        workflowStatus={chip.workflowRun?.status}
        workflowUnread={chip.workflowRun?.unread}
      />
    </CollaboratorHoverCard>
  ));
  if (isDock) return <>{rendered}</>;
  return <span className="noggin-orient-actors">{rendered}</span>;
}

interface OrientRowShellProps {
  id: string;
  isSelected: boolean;
  isScoped?: boolean;
  onSelect: (id: string) => void;
  onOpenDetails?: (id: string) => void;
  onContextMenu?: (e: MouseEvent<HTMLElement>) => void;
  children: ReactNode;
}

function OrientRowShell({
  id,
  isSelected,
  isScoped = false,
  onSelect,
  onOpenDetails,
  onContextMenu,
  children,
}: OrientRowShellProps) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(id);
    }
  };
  return (
    <div
      role="button"
      tabIndex={0}
      className={cn(
        'noggin-orient-row',
        'noggin-item-row',
        isScoped && 'is-scoped',
        isSelected && 'is-selected',
      )}
      onClick={() => onSelect(id)}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement | null)?.closest('button, input, textarea')) return;
        onOpenDetails?.(id);
      }}
      onKeyDown={onKeyDown}
      onContextMenu={onContextMenu}
    >
      {children}
    </div>
  );
}

function OrientRowLabel({ item, show }: { item: { key: string; path: string }; show: TreeRowLabel }) {
  const label = rowLabelText(item, show);
  if (!label) return null;
  return (
    <span className={cn('row-label', show === 'key' && 'row-label-key')}>
      {label}
    </span>
  );
}

export function NogginOrient({
  noggin,
  actions,
  nodes,
  show,
  selectedId,
  hiddenStates,
  selectedCollaborators,
  search,
  activity,
  onSelect,
  onOpenDetails,
  onRevealInView,
  onOpenPulse,
  skills,
  onRunSkill,
  workflowRuns,
  workflowActions,
  renderContextMenu,
  style,
}: NogginOrientProps) {
  const [scopedKey, setScopedKey] = useState<string | null>(null);
  const [showAllUpNext, setShowAllUpNext] = useState(false);
  const [showAllPaused, setShowAllPaused] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [docTick, setDocTick] = useState(0);
  const [openCollabCard, setOpenCollabCard] = useState<{ itemKey: string; by: string } | null>(null);

  const workflowRunsById = useMemo(() => {
    const map = new Map<string, NogginWorkflowRun>();
    if (workflowRuns) {
      for (const run of workflowRuns) map.set(run.collaboratorId, run);
    }
    return map;
  }, [workflowRuns]);

  const usingHostMenu = Boolean(renderContextMenu);
  const [menuState, setMenuState] = useState<{
    position: { x: number; y: number };
    id: string;
    key: string;
  } | null>(null);
  const closeMenu = () => setMenuState(null);

  const orientActions = useMemo<NogginActions>(() => ({
    ...actions,
    delete: async (k, hasChildren) => {
      const result = await actions.delete(k, hasChildren);
      if (result.fallbackFocusKey) onSelect(result.fallbackFocusKey);
      return result;
    },
  }), [actions, onSelect]);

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
    setScopedKey(null);
    setShowAllUpNext(false);
    setShowAllPaused(false);
    setMenuState(null);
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
      scopedKey,
      search,
    }),
    // docTick ensures re-projection on in-place noggin mutations even if `nodes` ref didn't change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [noggin, nodes, nowMs, hiddenStates, selectedCollaborators, scopedKey, search, docTick],
  );

  // Clear stale scope if the scoped item was deleted.
  useEffect(() => {
    if (scopedKey && !projection.scopedTitle) {
      setScopedKey(null);
    }
  }, [scopedKey, projection.scopedTitle]);

  const toggleScope = (key: string) => {
    setScopedKey((prev) => (prev === key ? null : key));
  };

  const scopeCommand = (itemKey: string): ItemContextCommand => {
    const isScoped = scopedKey === itemKey;
    return {
      key: 'toggle-scope',
      label: isScoped ? 'Clear item filter' : 'Filter to this item',
      icon: isScoped ? 'filter-filled' : 'filter',
      active: isScoped,
      pinned: isScoped,
      onClick: () => toggleScope(itemKey),
    };
  };

  const buildEntriesFor = (
    id: string,
    itemKey: string,
    onAfterClick: () => void,
  ): readonly TreeContextMenuEntry[] => buildItemCommands({
    actions: orientActions,
    key: itemKey,
    onOpenDetails: onOpenDetails ? () => onOpenDetails(id) : undefined,
    onRevealInNatural: () => onRevealInView(id, 'natural'),
    onCopyAsLink: orientActions.copiedReference.set,
    linkSourceKey: orientActions.copiedReference.get(),
    allowStructuralMoves: false,
    contextCommands: [scopeCommand(itemKey)],
    itemSkills: skills,
    onRunSkill,
    onAfterMenuClick: onAfterClick,
  }).menuEntries;

  const openHostMenu = (e: MouseEvent<HTMLElement>, id: string, itemKey: string) => {
    e.preventDefault();
    if (id !== selectedId) onSelect(id);
    setMenuState({ position: { x: e.clientX, y: e.clientY }, id, key: itemKey });
  };

  const wrapItemMenu = (item: { id: string; key: string }, element: ReactElement): ReactNode => {
    if (usingHostMenu) return element;
    return (
      <TreeRowContextMenu
        buildEntries={() => buildEntriesFor(item.id, item.key, () => {})}
        onOpen={() => {}}
      >
        {element}
      </TreeRowContextMenu>
    );
  };

  const renderRowActions = (id: string, itemKey: string, chips?: readonly OrientChipInfo[]) => {
    const hasChips = Boolean(chips && chips.length > 0);
    return (
      <ItemRowActions
        actions={orientActions}
        itemKey={itemKey}
        onOpenDetails={onOpenDetails ? () => onOpenDetails(id) : undefined}
        onRevealInNatural={() => onRevealInView(id, 'natural')}
        contextCommands={[scopeCommand(itemKey)]}
        skills={skills}
        onRunSkill={onRunSkill}
        buildMenuEntries={() => buildEntriesFor(id, itemKey, () => {})}
        onOpenHostMenu={usingHostMenu ? (pos) => {
          if (id !== selectedId) onSelect(id);
          setMenuState({ position: pos, id, key: itemKey });
        } : undefined}
        leadingOverlay={hasChips ? (
          <OrientActorChips
            noggin={noggin}
            itemId={id}
            itemKey={itemKey}
            chips={chips!}
            variant="hover-dock"
            onOpenDetails={onOpenDetails}
            workflowActions={workflowActions}
            onCardOpenChange={(by, open) => {
              setOpenCollabCard((prev) => {
                if (open) return { itemKey, by };
                return prev && prev.itemKey === itemKey && prev.by === by ? null : prev;
              });
            }}
          />
        ) : undefined}
        leadingOverlayOpen={Boolean(openCollabCard && openCollabCard.itemKey === itemKey)}
      />
    );
  };

  const hostMenuEntries = useMemo<readonly TreeContextMenuEntry[] | null>(() => {
    if (!menuState) return null;
    return buildEntriesFor(menuState.id, menuState.key, closeMenu);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuState, nodes, orientActions, scopedKey, onOpenDetails, skills, onRunSkill]);

  const visibleUpNext = showAllUpNext
    ? projection.upNext
    : projection.upNext.slice(0, INITIAL_UP_NEXT_LIMIT);
  const hiddenUpNextCount = Math.max(0, projection.upNext.length - visibleUpNext.length);
  const visiblePaused = showAllPaused
    ? projection.paused
    : projection.paused.slice(0, INITIAL_PAUSED_LIMIT);
  const hiddenPausedCount = Math.max(0, projection.paused.length - visiblePaused.length);

  const nowBranchByKey = useMemo(() => {
    const map = new Map<string, OrientNowBranch>();
    for (const branch of projection.now) map.set(branch.key, branch);
    return map;
  }, [projection.now]);

  const nowChildByKey = useMemo(() => {
    const map = new Map<string, OrientNowBranch['children'][number]>();
    for (const branch of projection.now) {
      for (const child of branch.children) map.set(child.key, child);
    }
    return map;
  }, [projection.now]);

  const nowSlice = useMemo(() => {
    if (projection.now.length === 0) return [];
    const memberKeys = new Set<string>();
    const activityAt = new Map<string, number>();
    for (const branch of projection.now) {
      memberKeys.add(branch.key);
      activityAt.set(branch.key, branch.lastActivityAt);
      for (const child of branch.children) {
        memberKeys.add(child.key);
        activityAt.set(child.key, child.lastActivityAt);
      }
    }
    const maxActivity = (node: NogginSliceNode): number => {
      let best = node.kind === 'member' ? (activityAt.get(node.item.key) ?? 0) : 0;
      for (const ch of node.children) {
        const sub = maxActivity(ch);
        if (sub > best) best = sub;
      }
      return best;
    };
    return buildNogginSlice(nodes, memberKeys, {
      scopedKey,
      sortSiblings: (a, b) => maxActivity(b) - maxActivity(a),
    });
  }, [nodes, projection.now, scopedKey]);

  const upNextByKey = useMemo(() => {
    const map = new Map<string, OrientUpNextItem>();
    for (const item of visibleUpNext) map.set(item.key, item);
    return map;
  }, [visibleUpNext]);

  const upNextSlice = useMemo(
    () => buildNogginSlice(nodes, new Set(upNextByKey.keys()), { scopedKey }),
    [nodes, upNextByKey, scopedKey],
  );

  const pausedByKey = useMemo(() => {
    const map = new Map<string, OrientPausedItem>();
    for (const item of visiblePaused) map.set(item.key, item);
    return map;
  }, [visiblePaused]);

  const pausedSlice = useMemo(
    () => buildNogginSlice(nodes, new Set(pausedByKey.keys()), { scopedKey }),
    [nodes, pausedByKey, scopedKey],
  );

  const renderScaffoldActions = (deepest: { id: string; key: string }) =>
    renderRowActions(deepest.id, deepest.key);

  const isEmpty = projection.now.length === 0
    && projection.upNext.length === 0
    && projection.paused.length === 0
    && projection.recent.length === 0;

  return (
    <div className="noggin-tree-body noggin-orient-shell" style={style}>
      <div className="noggin-orient" role="region" aria-label="Orientation">
        {projection.scopedTitle && (
          <div className="noggin-orient-scope">
            <span className="noggin-orient-scope-pill">
              <Icon name="filter-filled" className="noggin-orient-scope-icon" />
              <span className="noggin-orient-scope-text">{projection.scopedTitle}</span>
              <button
                type="button"
                className="noggin-orient-scope-clear"
                aria-label="Clear item filter"
                title="Clear item filter"
                onClick={() => setScopedKey(null)}
              >
                <Icon name="close" />
              </button>
            </span>
          </div>
        )}

        <div className="noggin-orient-body">
        {nowSlice.length > 0 && (
          <section className="noggin-orient-section" aria-label="Now">
            <div className="noggin-orient-section-head">
              <span className="noggin-orient-section-title-group">
                <span className="noggin-orient-section-label">Now</span>
                <SectionInfoTip
                  label="Now"
                  text="In-progress top-level items, with any active child and its latest note."
                />
              </span>
            </div>

            <NogginSlice
              nodes={nowSlice}
              show={show}
              selectedId={selectedId}
              scopedKey={scopedKey}
              onSelect={onSelect}
              onOpenDetails={onOpenDetails}
              wrapItem={wrapItemMenu}
              onItemContextMenu={usingHostMenu ? (e, item) => openHostMenu(e, item.id, item.key) : undefined}
              getMemberTitleWeight={(item) => (nowBranchByKey.has(item.key) ? 'strong' : 'normal')}
              renderScaffoldRight={(deepest) => renderScaffoldActions(deepest)}
              renderMemberRight={(item) => {
                const branch = nowBranchByKey.get(item.key);
                if (!branch) {
                  const childChips = collectOrientChips({
                    noggin,
                    itemKey: item.key,
                    activity,
                    workflowRunsById,
                    nowMs,
                  });
                  return (
                    <>
                      {renderRowActions(item.id, item.key, childChips)}
                      {childChips.length > 0 && (
                        <OrientActorChips
                          noggin={noggin}
                          itemId={item.id}
                          itemKey={item.key}
                          chips={childChips}
                          onOpenDetails={onOpenDetails}
                          workflowActions={workflowActions}
                        />
                      )}
                    </>
                  );
                }
                const chips = collectOrientChips({
                  noggin,
                  itemKey: branch.key,
                  actor: branch.actor,
                  activity,
                  workflowRunsById,
                  nowMs,
                });
                const age = formatCompactAge(branch.lastActivityAt, nowMs);
                return (
                  <>
                    {renderRowActions(branch.id, branch.key, chips)}
                    {chips.length > 0 && (
                      <OrientActorChips
                        noggin={noggin}
                        itemId={branch.id}
                        itemKey={branch.key}
                        chips={chips}
                        onOpenDetails={onOpenDetails}
                        workflowActions={workflowActions}
                      />
                    )}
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
                    {age && (
                      <span className={branch.stale ? 'noggin-orient-age-stale' : 'noggin-orient-age'}>
                        {age}
                      </span>
                    )}
                  </>
                );
              }}
              renderMemberBelow={(item) => {
                const note = nowBranchByKey.get(item.key)?.notePreview
                  ?? nowChildByKey.get(item.key)?.notePreview
                  ?? null;
                return note ? <div className="noggin-orient-note">≡ {note}</div> : null;
              }}
            />
          </section>
        )}

        {upNextSlice.length > 0 && (
          <section className="noggin-orient-section" aria-label="Up next">
            <div className="noggin-orient-section-head">
              <span className="noggin-orient-section-title-group">
                <span className="noggin-orient-section-label">Up next</span>
                <SectionInfoTip
                  label="Up next"
                  text="Ready items that unblock waiting work, and open drafts."
                />
              </span>
            </div>

            <NogginSlice
              nodes={upNextSlice}
              show={show}
              selectedId={selectedId}
              scopedKey={scopedKey}
              onSelect={onSelect}
              onOpenDetails={onOpenDetails}
              wrapItem={wrapItemMenu}
              onItemContextMenu={usingHostMenu ? (e, item) => openHostMenu(e, item.id, item.key) : undefined}
              renderScaffoldRight={(deepest) => renderScaffoldActions(deepest)}
              renderMemberRight={(sliceItem) => {
                const item = upNextByKey.get(sliceItem.key);
                const liveChips = collectOrientChips({
                  noggin,
                  itemKey: sliceItem.key,
                  activity,
                  workflowRunsById,
                  nowMs,
                });
                return (
                  <>
                    {renderRowActions(sliceItem.id, sliceItem.key, liveChips)}
                    {liveChips.length > 0 && (
                      <OrientActorChips
                        noggin={noggin}
                        itemId={sliceItem.id}
                        itemKey={sliceItem.key}
                        chips={liveChips}
                        onOpenDetails={onOpenDetails}
                        workflowActions={workflowActions}
                      />
                    )}
                    {item && item.unblocks > 0 ? (
                      <span className="noggin-orient-unblocks">unblocks {item.unblocks}</span>
                    ) : null}
                  </>
                );
              }}
              renderMemberBelow={(sliceItem) => {
                const note = upNextByKey.get(sliceItem.key)?.notePreview ?? null;
                return note ? <div className="noggin-orient-note">≡ {note}</div> : null;
              }}
            />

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
              const eyebrow = formatAncestryEyebrow(item.ancestry);
              const age = formatCompactAge(item.timestampMs, nowMs);
              const itemScoped = scopedKey === item.key;
              const chips = collectOrientChips({
                noggin,
                itemKey: item.key,
                actor: item.actor,
                activity,
                workflowRunsById,
                nowMs,
              });
              const rowEl = (
                <OrientRowShell
                  key={item.key}
                  id={item.id}
                  isSelected={selectedId === item.id}
                  isScoped={itemScoped}
                  onSelect={onSelect}
                  onOpenDetails={onOpenDetails}
                  onContextMenu={usingHostMenu ? (e) => openHostMenu(e, item.id, item.key) : undefined}
                >
                  {eyebrow && <div className="noggin-orient-ancestry">{eyebrow}</div>}
                  <div className="noggin-orient-row-line noggin-item-anchor">
                    <span className="noggin-orient-row-left">
                      <span className={cn('noggin-state', item.state)} aria-hidden="true">
                        <StateGlyph state={item.state} size={14} />
                      </span>
                      <OrientRowLabel item={item} show={show} />
                      <span className="noggin-orient-title">{item.title}</span>
                    </span>
                    <span className="noggin-orient-row-right">
                      {renderRowActions(item.id, item.key, chips)}
                      {chips.length > 0 && (
                        <OrientActorChips
                          noggin={noggin}
                          itemId={item.id}
                          itemKey={item.key}
                          chips={chips}
                          onOpenDetails={onOpenDetails}
                          workflowActions={workflowActions}
                        />
                      )}
                      {age && <span className="noggin-orient-age">{age}</span>}
                    </span>
                  </div>
                  {item.notePreview && (
                    <div className="noggin-orient-note">≡ {item.notePreview}</div>
                  )}
                </OrientRowShell>
              );
              return usingHostMenu ? rowEl : (
                <TreeRowContextMenu
                  key={item.key}
                  buildEntries={() => buildEntriesFor(item.id, item.key, () => {})}
                  onOpen={() => {}}
                >
                  {rowEl}
                </TreeRowContextMenu>
              );
            })}
          </section>
        )}

        {pausedSlice.length > 0 && (
          <section className="noggin-orient-section" aria-label="Paused">
            <div className="noggin-orient-section-head">
              <span className="noggin-orient-section-title-group">
                <span className="noggin-orient-section-label">Paused</span>
                <SectionInfoTip
                  label="Paused"
                  text="Paused items set aside for later, shown at the top of each paused branch."
                />
              </span>
            </div>

            <NogginSlice
              nodes={pausedSlice}
              show={show}
              selectedId={selectedId}
              scopedKey={scopedKey}
              onSelect={onSelect}
              onOpenDetails={onOpenDetails}
              wrapItem={wrapItemMenu}
              onItemContextMenu={usingHostMenu ? (e, item) => openHostMenu(e, item.id, item.key) : undefined}
              renderScaffoldRight={(deepest) => renderScaffoldActions(deepest)}
              renderMemberRight={(sliceItem) => {
                const item = pausedByKey.get(sliceItem.key);
                const age = item ? formatCompactAge(item.lastActivityAt, nowMs) : '';
                const liveChips = collectOrientChips({
                  noggin,
                  itemKey: sliceItem.key,
                  activity,
                  workflowRunsById,
                  nowMs,
                });
                return (
                  <>
                    {renderRowActions(sliceItem.id, sliceItem.key, liveChips)}
                    {liveChips.length > 0 && (
                      <OrientActorChips
                        noggin={noggin}
                        itemId={sliceItem.id}
                        itemKey={sliceItem.key}
                        chips={liveChips}
                        onOpenDetails={onOpenDetails}
                        workflowActions={workflowActions}
                      />
                    )}
                    {age && (
                      <span className={item?.stale ? 'noggin-orient-age-stale' : 'noggin-orient-age'}>
                        {age}
                      </span>
                    )}
                  </>
                );
              }}
              renderMemberBelow={(sliceItem) => {
                const note = pausedByKey.get(sliceItem.key)?.notePreview ?? null;
                return note ? <div className="noggin-orient-note">≡ {note}</div> : null;
              }}
            />

            {(hiddenPausedCount > 0 || showAllPaused) && projection.paused.length > INITIAL_PAUSED_LIMIT && (
              <button
                type="button"
                className="noggin-orient-more"
                onClick={() => setShowAllPaused((prev) => !prev)}
              >
                {showAllPaused ? 'Show fewer' : `+${hiddenPausedCount} more`}
              </button>
            )}
          </section>
        )}

        {isEmpty && (
          <div className="noggin-orient-empty">
            Nothing matching the current filters.
          </div>
        )}
        </div>
      </div>
      {usingHostMenu && hostMenuEntries && menuState && renderContextMenu?.({
        position: menuState.position,
        entries: hostMenuEntries,
        onClose: closeMenu,
      })}
    </div>
  );
}
