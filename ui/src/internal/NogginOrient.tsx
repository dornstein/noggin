// Orientation view ("Orient"): separates parallel work into a compact stream
// roster on top (auto-hidden when <= 1 stream) and a calm Focus Stage below
// showing Now / Next / Recent / Paused for the selected stream only.
// Single-click selects an item; double-click opens details (when supported by
// the host); hover/focus actions and right-click menus share the unified
// per-item command system (plus Orient's item-filter slot).

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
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
  effectivePresenceOf,
  type ItemActivity,
  type LiveCollaboratorPresenceMap,
  type PresenceLevel,
  type RowActivityKind,
} from '../activity';
import { useCollaboratorPresence, useConnectedSession } from '../collaboratorPresence';
import { ConnectedPlugBadge } from './CollaboratorAvatar';
import { CollaboratorChip } from './CollaboratorChip';
import { CollaboratorHoverCard } from './CollaboratorHoverCard';
import { ItemRowActions } from './ItemRowActions';
import { buildItemCommands, type ItemContextCommand } from './itemCommands';
import type { HiddenStateEntry } from './collaboratorFilter';
import { StateGlyph } from './StateGlyph';
import { TreeRowContextMenu } from './TreeContextMenuView';
import { rowLabelText, type TreeRowLabel } from './TreeToolbar';
import {
  BACKLOG_STREAM_ID,
  ORIENT_RECENCY_LABEL,
  ORIENT_ROLE_LABEL,
  buildOrientGutterRows,
  formatCompactAge,
  projectOrientation,
  type OrientActor,
  type OrientNextItem,
  type OrientNowItem,
  type OrientPausedItem,
  type OrientRecentItem,
  type OrientStream,
  type OrientStreamRecency,
} from './orientView';
import { getNogginViewStates } from './viewStateStore';

const INITIAL_STREAMS_LIMIT = 6;
const SCROLLABLE_ROSTER_MIN_ITEMS = 12;
const INITIAL_NOW_LIMIT = 4;
const INITIAL_NEXT_LIMIT = 4;
const INITIAL_PAUSED_LIMIT = 4;

const PRESENCE_RANK: Record<PresenceLevel, number> = {
  active: 0,
  recent: 1,
  idle: 2,
  inactive: 3,
};

export interface NogginOrientProps {
  noggin: Noggin;
  fileKey?: string | null;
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

interface OrientChipInfo {
  readonly by: string;
  readonly name: string;
  readonly icon: string;
  readonly color: number | null;
  readonly presence: PresenceLevel;
  readonly busy?: boolean;
  readonly actionKind?: RowActivityKind;
  readonly workflowRun?: NogginWorkflowRun;
}

function collectOrientChips({
  noggin,
  itemKey,
  actor,
  activity,
  livePresence,
  workflowRunsById,
  nowMs,
}: {
  noggin: Noggin;
  itemKey: string;
  actor?: OrientActor;
  activity?: ItemActivity;
  livePresence?: LiveCollaboratorPresenceMap;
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
      const live = livePresence?.get(cursor.by);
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
        busy: Boolean(live?.busy || workflowRun?.status === 'running' || workflowRun?.status === 'pending'),
        actionKind: cursor.kind,
        workflowRun,
      });
    }
  }

  if (actor && !seen.has(actor.identity.by)) {
    const { identity, lastSeenAt } = actor;
    const workflowRun = workflowRunsById.get(identity.by);
    const live = livePresence?.get(identity.by);
    const isRunningWorkflow = workflowRun?.status === 'running' || workflowRun?.status === 'pending';
    const presence: PresenceLevel = isRunningWorkflow
      ? 'active'
      : effectivePresenceOf(lastSeenAt, live, nowMs);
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
      busy: Boolean(live?.busy || isRunningWorkflow),
      workflowRun,
    });
  }

  return chips;
}

function collectStreamCollaborators({
  noggin,
  stream,
  subtreeKeys,
  activity,
  livePresence,
  workflowRunsById,
  nowMs,
}: {
  noggin: Noggin;
  stream: OrientStream;
  subtreeKeys: ReadonlySet<string>;
  activity?: ItemActivity;
  livePresence?: LiveCollaboratorPresenceMap;
  workflowRunsById: ReadonlyMap<string, NogginWorkflowRun>;
  nowMs: number;
}): OrientChipInfo[] {
  const byId = new Map<string, OrientChipInfo & { sortAt: number }>();

  const upsert = (entry: OrientChipInfo & { sortAt: number }) => {
    const prev = byId.get(entry.by);
    if (!prev) {
      byId.set(entry.by, entry);
      return;
    }
    const betterPresence = PRESENCE_RANK[entry.presence] < PRESENCE_RANK[prev.presence]
      ? entry.presence
      : prev.presence;
    byId.set(entry.by, {
      ...prev,
      ...entry,
      presence: betterPresence,
      busy: Boolean(prev.busy || entry.busy),
      sortAt: Math.max(prev.sortAt, entry.sortAt),
    });
  };

  if (activity) {
    for (const cursor of activity.values()) {
      if (!cursor.targetKey || !subtreeKeys.has(cursor.targetKey)) continue;
      const persisted = noggin.collaborators?.find((c) => c.id === cursor.by);
      if (persisted?.archived) continue;
      const workflowRun = workflowRunsById.get(cursor.by);
      if (workflowRun?.archived) continue;
      const live = livePresence?.get(cursor.by);
      const isRunningWorkflow = workflowRun?.status === 'running' || workflowRun?.status === 'pending';
      upsert({
        by: cursor.by,
        name: cursor.name || persisted?.name || workflowRun?.displayName || workflowRun?.skillName || collaboratorDisplayName(cursor.by),
        icon: cursor.icon,
        color: cursor.color,
        presence: isRunningWorkflow ? 'active' : cursor.phase,
        busy: Boolean(live?.busy || isRunningWorkflow),
        workflowRun,
        sortAt: cursor.at ? (Date.parse(cursor.at) || nowMs) : nowMs,
      });
    }
  }

  for (const actor of stream.actors) {
    const { identity, lastSeenAt, lastActivityAt } = actor;
    const workflowRun = workflowRunsById.get(identity.by);
    if (workflowRun?.archived) continue;
    const live = livePresence?.get(identity.by);
    const isRunningWorkflow = workflowRun?.status === 'running' || workflowRun?.status === 'pending';
    const presence: PresenceLevel = isRunningWorkflow
      ? 'active'
      : effectivePresenceOf(lastSeenAt, live, nowMs);
    upsert({
      by: identity.by,
      name: identity.name || workflowRun?.displayName || workflowRun?.skillName || collaboratorDisplayName(identity.by),
      icon: identity.icon,
      color: identity.color,
      presence,
      busy: Boolean(live?.busy || isRunningWorkflow),
      workflowRun,
      sortAt: lastActivityAt,
    });
  }

  const ranked = Array.from(byId.values()).sort((a, b) => {
    if (Boolean(a.busy) !== Boolean(b.busy)) return a.busy ? -1 : 1;
    const pDiff = PRESENCE_RANK[a.presence] - PRESENCE_RANK[b.presence];
    if (pDiff !== 0) return pDiff;
    return b.sortAt - a.sortAt;
  });

  return ranked;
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
        showName={false}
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

function OrientRowLabel({ item, show }: { item: { key: string; path: string }; show: TreeRowLabel }) {
  const label = rowLabelText(item, show);
  if (!label) return null;
  return (
    <span className={cn('row-label', show === 'key' && 'row-label-key')}>
      {label}
    </span>
  );
}

const GUTTER_BASE_LEFT = 8;
const GUTTER_INDENT = 16;

function OrientTreeGuides({
  depth,
  continues,
  isLastChild,
  hasChildren,
}: {
  depth: number;
  continues: readonly boolean[];
  isLastChild: boolean;
  hasChildren: boolean;
}) {
  if (depth === 0 && !hasChildren) return null;
  const railX = (level: number) => GUTTER_BASE_LEFT + level * GUTTER_INDENT + 6;
  const lines: ReactElement[] = [];

  for (let k = 0; k < depth - 1; k++) {
    if (continues[k]) {
      lines.push(
        <span
          key={`anc-${k}`}
          className="noggin-orient-guide-rail"
          style={{ left: railX(k) }}
        />,
      );
    }
  }
  if (depth > 0) {
    const px = railX(depth - 1);
    lines.push(
      <span
        key="parent-rail"
        className={cn('noggin-orient-guide-rail', isLastChild && 'is-last')}
        style={{ left: px }}
      />,
      <span
        key="parent-stub"
        className="noggin-orient-guide-stub"
        style={{ left: px, width: GUTTER_INDENT - 8 }}
      />,
    );
  }
  if (hasChildren) {
    lines.push(
      <span
        key="stem"
        className="noggin-orient-guide-stem"
        style={{ left: railX(depth) }}
      />,
    );
  }

  return <span className="noggin-orient-guides" aria-hidden="true">{lines}</span>;
}

export function NogginOrient({
  noggin,
  fileKey,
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
  const livePresence = useCollaboratorPresence();
  const connectedSession = useConnectedSession();
  const connectedCollaboratorId = connectedSession?.collaboratorId?.trim() || null;
  const groupIdPrefix = useId();
  const savedOrient = getNogginViewStates(noggin, fileKey).orient;
  // `null` = initial default (expand first stream); Set = explicit user-controlled open streams.
  const [openStreamIds, setOpenStreamIds] = useState<ReadonlySet<string> | null>(() => savedOrient.openStreamIds);
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<OrientStreamRecency>>(() => savedOrient.collapsedGroups);
  const [backlogOpen, setBacklogOpen] = useState<boolean>(() => savedOrient.backlogOpen);
  const [focusedRosterId, setFocusedRosterId] = useState<string | null>(() => savedOrient.focusedRosterId);
  const [showAllStreams, setShowAllStreams] = useState<boolean>(() => savedOrient.showAllStreams);
  const [scopedKey, setScopedKey] = useState<string | null>(() => savedOrient.scopedKey);
  const [expandedNowIds, setExpandedNowIds] = useState<ReadonlySet<string>>(() => savedOrient.expandedNowIds);
  const [expandedNextIds, setExpandedNextIds] = useState<ReadonlySet<string>>(() => savedOrient.expandedNextIds);
  const [expandedPausedIds, setExpandedPausedIds] = useState<ReadonlySet<string>>(() => savedOrient.expandedPausedIds);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [docTick, setDocTick] = useState(0);
  const [openCollabCard, setOpenCollabCard] = useState<{ itemKey: string; by: string } | null>(null);
  const rosterRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const orientScrollRef = useRef<HTMLDivElement | null>(null);
  const rosterScrollRef = useRef<HTMLDivElement | null>(null);
  const lastLoadedTargetRef = useRef<{ noggin: Noggin; fileKey: string | null | undefined }>({ noggin, fileKey });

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

  // Reload persisted view state if `noggin` or `fileKey` swaps without remounting.
  useLayoutEffect(() => {
    const prev = lastLoadedTargetRef.current;
    if (prev.noggin === noggin && prev.fileKey === fileKey) return;
    lastLoadedTargetRef.current = { noggin, fileKey };
    const cached = getNogginViewStates(noggin, fileKey).orient;
    setOpenStreamIds(cached.openStreamIds);
    setCollapsedGroups(cached.collapsedGroups);
    setBacklogOpen(cached.backlogOpen);
    setFocusedRosterId(cached.focusedRosterId);
    setShowAllStreams(cached.showAllStreams);
    setScopedKey(cached.scopedKey);
    setExpandedNowIds(cached.expandedNowIds);
    setExpandedNextIds(cached.expandedNextIds);
    setExpandedPausedIds(cached.expandedPausedIds);
    setMenuState(null);
  }, [noggin, fileKey]);

  // Persist view-local disclosures into the per-noggin view-state cache so
  // switching views (or active noggins) never resets collapse/expand state.
  useLayoutEffect(() => {
    const prev = lastLoadedTargetRef.current;
    if (prev.noggin !== noggin || prev.fileKey !== fileKey) return;
    const cached = getNogginViewStates(noggin, fileKey).orient;
    cached.openStreamIds = openStreamIds;
    cached.collapsedGroups = collapsedGroups;
    cached.backlogOpen = backlogOpen;
    cached.focusedRosterId = focusedRosterId;
    cached.showAllStreams = showAllStreams;
    cached.scopedKey = scopedKey;
    cached.expandedNowIds = expandedNowIds;
    cached.expandedNextIds = expandedNextIds;
    cached.expandedPausedIds = expandedPausedIds;
  }, [
    noggin,
    fileKey,
    openStreamIds,
    collapsedGroups,
    backlogOpen,
    focusedRosterId,
    showAllStreams,
    scopedKey,
    expandedNowIds,
    expandedNextIds,
    expandedPausedIds,
  ]);

  // Restore scroll positions when returning to Orient.
  useLayoutEffect(() => {
    const cached = getNogginViewStates(noggin, fileKey).orient;
    if (orientScrollRef.current && cached.scrollTop > 0) {
      orientScrollRef.current.scrollTop = cached.scrollTop;
    }
    if (rosterScrollRef.current && cached.rosterScrollTop > 0) {
      rosterScrollRef.current.scrollTop = cached.rosterScrollTop;
    }
  }, [noggin, fileKey]);

  // Gentle 60s refresh for relative timestamps and presence dots.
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

  // Clear stale explicit item scope if the scoped item was deleted.
  useEffect(() => {
    if (scopedKey && !projection.scoped) {
      setScopedKey(null);
    }
  }, [scopedKey, projection.scoped]);

  // Index subtree key sets for matching live attention cursors onto roster streams.
  const subtreeKeysByKey = useMemo(() => {
    const map = new Map<string, Set<string>>();
    const walk = (list: readonly NogginNode[]): string[] => {
      const acc: string[] = [];
      for (const n of list) {
        if (typeof n.linkTo === 'string') continue;
        const desc = walk(n.children);
        map.set(n.key, new Set([n.key, ...desc]));
        acc.push(n.key, ...desc);
      }
      return acc;
    };
    walk(nodes);
    return map;
  }, [nodes]);

  const visibleStreams = useMemo(
    () => (showAllStreams ? projection.streams : projection.streams.slice(0, INITIAL_STREAMS_LIMIT)),
    [showAllStreams, projection.streams],
  );
  const hiddenStreamsCount = Math.max(0, projection.streams.length - visibleStreams.length);
  const displayedRosterItems = visibleStreams.length + (projection.hasBacklog ? 1 : 0);
  const isRosterScrollable = showAllStreams && displayedRosterItems >= SCROLLABLE_ROSTER_MIN_ITEMS;

  const totalRosterCount = projection.streams.length + (projection.hasBacklog ? 1 : 0);
  const showRoster = !projection.scoped && totalRosterCount > 1;
  const totalStreamsByRecency = useMemo<Readonly<Record<OrientStreamRecency, number>>>(() => {
    let today = 0;
    let recent = 0;
    for (const s of projection.streams) {
      if (s.recency === 'today') today += 1;
      else recent += 1;
    }
    return { today, recent };
  }, [projection.streams]);

  const visibleStreamGroups = useMemo<Array<{
    recency: OrientStreamRecency;
    label: string;
    totalCount: number;
    streams: OrientStream[];
  }>>(() => {
    const byRecency: Record<OrientStreamRecency, OrientStream[]> = { today: [], recent: [] };
    for (const stream of visibleStreams) {
      byRecency[stream.recency].push(stream);
    }
    const groups: Array<{
      recency: OrientStreamRecency;
      label: string;
      totalCount: number;
      streams: OrientStream[];
    }> = [];
    for (const recency of ['today', 'recent'] as const) {
      if (recency === 'recent' && byRecency.recent.length === 0) continue;
      groups.push({
        recency,
        label: ORIENT_RECENCY_LABEL[recency],
        totalCount: totalStreamsByRecency[recency],
        streams: byRecency[recency],
      });
    }
    return groups;
  }, [visibleStreams, totalStreamsByRecency]);

  const showStreamsMoreToggle = (hiddenStreamsCount > 0 || showAllStreams)
    && projection.streams.length > INITIAL_STREAMS_LIMIT;
  const moreTogglePlacement: OrientStreamRecency | 'footer' | null = !showStreamsMoreToggle
    ? null
    : (totalStreamsByRecency.today > INITIAL_STREAMS_LIMIT && totalStreamsByRecency.recent > 0)
      ? 'footer'
      : (visibleStreamGroups[visibleStreamGroups.length - 1]?.recency ?? 'footer');

  const rosterIds = useMemo<string[]>(
    () => visibleStreams.map((s) => s.id),
    [visibleStreams],
  );

  const navigableRosterIds = useMemo<string[]>(() => {
    const ids: string[] = [];
    for (const group of visibleStreamGroups) {
      if (collapsedGroups.has(group.recency)) continue;
      for (const stream of group.streams) ids.push(stream.id);
    }
    return ids;
  }, [visibleStreamGroups, collapsedGroups]);

  // Default to the most recently active stream (top of roster) open; each
  // stream can then be opened or closed independently.
  const effectiveOpenIds = useMemo<ReadonlySet<string>>(() => {
    if (projection.scoped || rosterIds.length === 0) return new Set();
    if (!showRoster || openStreamIds === null) return new Set([rosterIds[0]!]);
    const next = new Set<string>();
    for (const id of openStreamIds) {
      if (rosterIds.includes(id)) next.add(id);
    }
    return next;
  }, [projection.scoped, rosterIds, showRoster, openStreamIds]);

  const effectiveFocusedRosterId = useMemo<string | null>(() => {
    if (navigableRosterIds.length === 0) return null;
    if (focusedRosterId && navigableRosterIds.includes(focusedRosterId)) return focusedRosterId;
    for (const id of navigableRosterIds) {
      if (effectiveOpenIds.has(id)) return id;
    }
    return navigableRosterIds[0] ?? null;
  }, [navigableRosterIds, focusedRosterId, effectiveOpenIds]);

  const toggleRecencyGroup = (recency: OrientStreamRecency) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(recency)) next.delete(recency);
      else next.add(recency);
      return next;
    });
  };

  const setStreamOpen = (id: string, open: boolean) => {
    setFocusedRosterId(id);
    setOpenStreamIds((prev) => {
      const base = prev === null
        ? new Set(rosterIds[0] ? [rosterIds[0]] : [])
        : new Set(prev);
      if (open) base.add(id);
      else base.delete(id);
      return base;
    });
  };

  const toggleStream = (id: string) => {
    setStreamOpen(id, !effectiveOpenIds.has(id));
  };

  const toggleExpandedId = (
    setter: (updater: (prev: ReadonlySet<string>) => ReadonlySet<string>) => void,
    stageId: string,
  ) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(stageId)) next.delete(stageId);
      else next.add(stageId);
      return next;
    });
  };

  const standaloneStageInput = useMemo<{
    stageId: string;
    scopeKey: string | null;
    stream: OrientStream | null;
    now: readonly OrientNowItem[];
    next: readonly OrientNextItem[];
    recent: readonly OrientRecentItem[];
    paused: readonly OrientPausedItem[];
  }>(() => {
    if (projection.scoped) {
      return {
        stageId: `__scoped__:${projection.scoped.key}`,
        scopeKey: projection.scoped.key,
        stream: null,
        now: projection.scoped.now,
        next: projection.scoped.next,
        recent: projection.scoped.recent,
        paused: projection.scoped.paused,
      };
    }
    const soloStream = projection.streams[0] ?? null;
    if (soloStream) {
      return {
        stageId: soloStream.id,
        scopeKey: soloStream.anchorKey,
        stream: soloStream,
        now: soloStream.now,
        next: soloStream.next,
        recent: soloStream.recent,
        paused: soloStream.paused,
      };
    }
    if (projection.hasBacklog) {
      return {
        stageId: BACKLOG_STREAM_ID,
        scopeKey: null,
        stream: null,
        now: [],
        next: projection.backlog.next,
        recent: projection.backlog.recent,
        paused: projection.backlog.paused,
      };
    }
    return { stageId: '__empty__', scopeKey: null, stream: null, now: [], next: [], recent: [], paused: [] };
  }, [projection.scoped, projection.streams, projection.backlog, projection.hasBacklog]);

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

  const handleActivateKey = (e: KeyboardEvent<HTMLElement>, id: string) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(id);
    }
  };

  const backlogSummary = [
    projection.backlog.nextCount > 0 ? `${projection.backlog.nextCount} next` : '',
    projection.backlog.pausedCount > 0 ? `${projection.backlog.pausedCount} paused` : '',
    projection.backlog.nextCount === 0
      && projection.backlog.pausedCount === 0
      && projection.backlog.recent.length > 0
      ? `${projection.backlog.recent.length} done`
      : '',
  ].filter(Boolean).join(' · ');

  const handleRosterKeyDown = (event: KeyboardEvent<HTMLDivElement>, currentId: string) => {
    const idx = navigableRosterIds.indexOf(currentId);
    if (idx < 0) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      toggleStream(currentId);
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (!effectiveOpenIds.has(currentId)) setStreamOpen(currentId, true);
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (effectiveOpenIds.has(currentId)) setStreamOpen(currentId, false);
      return;
    }
    let nextIdx: number | null = null;
    if (event.key === 'ArrowDown') nextIdx = (idx + 1) % navigableRosterIds.length;
    else if (event.key === 'ArrowUp') nextIdx = (idx - 1 + navigableRosterIds.length) % navigableRosterIds.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = navigableRosterIds.length - 1;
    if (nextIdx === null) return;
    event.preventDefault();
    const targetId = navigableRosterIds[nextIdx]!;
    setFocusedRosterId(targetId);
    rosterRowRefs.current.get(targetId)?.focus();
  };

  const renderStage = ({
    stageId,
    scopeKey,
    stream,
    now,
    next,
    recent,
    paused,
  }: {
    stageId: string;
    scopeKey: string | null;
    stream: OrientStream | null;
    now: readonly OrientNowItem[];
    next: readonly OrientNextItem[];
    recent: readonly OrientRecentItem[];
    paused: readonly OrientPausedItem[];
  }) => {
    const showAllNow = expandedNowIds.has(stageId);
    const showAllNext = expandedNextIds.has(stageId);
    const showAllPaused = expandedPausedIds.has(stageId);

    const visibleNow = showAllNow ? now : now.slice(0, INITIAL_NOW_LIMIT);
    const hiddenNowCount = Math.max(0, now.length - visibleNow.length);

    const visibleNext = showAllNext ? next : next.slice(0, INITIAL_NEXT_LIMIT);
    const hiddenNextCount = Math.max(0, next.length - visibleNext.length);

    const visiblePaused = showAllPaused ? paused : paused.slice(0, INITIAL_PAUSED_LIMIT);
    const hiddenPausedCount = Math.max(0, paused.length - visiblePaused.length);

    const nowByKey = new Map<string, OrientNowItem>();
    for (const item of visibleNow) nowByKey.set(item.key, item);
    const nextByKey = new Map<string, OrientNextItem>();
    for (const item of visibleNext) nextByKey.set(item.key, item);
    const recentByKey = new Map<string, OrientRecentItem>();
    for (const item of recent) recentByKey.set(item.key, item);
    const pausedByKey = new Map<string, OrientPausedItem>();
    for (const item of visiblePaused) pausedByKey.set(item.key, item);

    const unifiedScopeKey = projection.scoped
      ? scopeKey
      : (stream && stream.anchorKey === stream.rootKey ? stream.anchorKey : null);

    const gutterRows = buildOrientGutterRows({
      nodes,
      now: visibleNow,
      next: visibleNext,
      recent,
      paused: visiblePaused,
      scopedKey: unifiedScopeKey,
    });

    const isEmpty = now.length === 0
      && next.length === 0
      && recent.length === 0
      && paused.length === 0;

    const streamCollaborators = stream
      ? collectStreamCollaborators({
          noggin,
          stream,
          subtreeKeys: subtreeKeysByKey.get(stream.anchorKey) ?? new Set([stream.anchorKey]),
          activity,
          livePresence,
          workflowRunsById,
          nowMs,
        })
      : [];

    return (
      <div className="noggin-orient-stage">
        {streamCollaborators.length > 0 && (
          <div className="noggin-orient-stream-collaborators" aria-label="Stream collaborators">
            {streamCollaborators.map((collab) => {
              const effectivePresence: PresenceLevel = collab.busy ? 'active' : collab.presence;
              return (
                <CollaboratorHoverCard
                  key={collab.by}
                  noggin={noggin}
                  by={collab.by}
                  name={collab.name}
                  icon={collab.icon}
                  color={collab.color}
                  presence={effectivePresence}
                  scope={{ kind: 'all' }}
                  onSelectItem={onSelect}
                  workflowRun={collab.workflowRun}
                  workflowActions={workflowActions}
                >
                  <CollaboratorChip
                    className="noggin-orient-stream-collaborator"
                    size="compact"
                    showName
                    by={collab.by}
                    name={collab.name}
                    icon={collab.icon}
                    color={collab.color}
                    presence={effectivePresence}
                    workflowStatus={collab.workflowRun?.status}
                    workflowUnread={collab.workflowRun?.unread}
                  />
                </CollaboratorHoverCard>
              );
            })}
          </div>
        )}
        <div className="noggin-orient-body">
          {gutterRows.length > 0 && (
            <div className="noggin-orient-gutter-list" role="list" aria-label="Stream items">
              {gutterRows.map((row) => {
                const rowIndentPx = GUTTER_BASE_LEFT + row.depth * GUTTER_INDENT;

                if (row.kind === 'scaffold' && row.chain && row.chain.length > 0) {
                  const chain = row.chain;
                  const deepest = chain[chain.length - 1]!;
                  const single = chain.length === 1;
                  const rowSelected = single && selectedId === deepest.id;
                  const rowScoped = single && scopedKey === deepest.key;

                  const treeEl = single ? (() => {
                    const el = (
                      <div
                        role="button"
                        tabIndex={0}
                        className={cn(
                          'noggin-slice-row',
                          'noggin-item-row',
                          'is-scaffold',
                          rowScoped && 'is-scoped',
                          rowSelected && 'is-selected',
                        )}
                        style={{ paddingLeft: rowIndentPx }}
                        onClick={() => onSelect(deepest.id)}
                        onDoubleClick={() => onOpenDetails?.(deepest.id)}
                        onKeyDown={(e) => handleActivateKey(e, deepest.id)}
                        onContextMenu={usingHostMenu ? (e) => openHostMenu(e, deepest.id, deepest.key) : undefined}
                      >
                        <div className="noggin-slice-row-line noggin-item-anchor">
                          <span className="noggin-slice-scaffold-chain">
                            <span className="noggin-slice-scaffold-seg">
                              <span
                                className={cn('noggin-state', deepest.archived ? 'archived' : deepest.state)}
                                aria-hidden="true"
                              >
                                <StateGlyph state={deepest.state} archived={deepest.archived} size={11} />
                              </span>
                              <OrientRowLabel item={deepest} show={show} />
                              <span className="noggin-slice-title">{deepest.title}</span>
                            </span>
                          </span>
                          <span className="noggin-slice-row-right">
                            {renderRowActions(deepest.id, deepest.key)}
                          </span>
                        </div>
                      </div>
                    );
                    return wrapItemMenu(deepest, el);
                  })() : (
                    <div
                      className="noggin-slice-row is-scaffold is-compacted"
                      style={{ paddingLeft: rowIndentPx }}
                    >
                      <div className="noggin-slice-row-line">
                        <span className="noggin-slice-scaffold-chain">
                          {chain.map((seg, segIdx) => {
                            const segSelected = selectedId === seg.id;
                            const segScoped = scopedKey === seg.key;
                            const segEl = (
                              <span
                                role="button"
                                tabIndex={0}
                                className={cn(
                                  'noggin-slice-scaffold-seg',
                                  'is-interactive',
                                  segScoped && 'is-scoped',
                                  segSelected && 'is-selected',
                                )}
                                title={seg.title}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelect(seg.id);
                                }}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  onOpenDetails?.(seg.id);
                                }}
                                onKeyDown={(e) => handleActivateKey(e, seg.id)}
                                onContextMenu={usingHostMenu ? (e) => {
                                  e.stopPropagation();
                                  openHostMenu(e, seg.id, seg.key);
                                } : undefined}
                              >
                                <span
                                  className={cn('noggin-state', seg.archived ? 'archived' : seg.state)}
                                  aria-hidden="true"
                                >
                                  <StateGlyph state={seg.state} archived={seg.archived} size={11} />
                                </span>
                                <OrientRowLabel item={seg} show={show} />
                                <span className="noggin-slice-title">{seg.title}</span>
                              </span>
                            );
                            return (
                              <span key={seg.key} className="noggin-slice-scaffold-part">
                                {segIdx > 0 && (
                                  <span className="noggin-slice-scaffold-sep" aria-hidden="true">›</span>
                                )}
                                {wrapItemMenu(seg, segEl)}
                              </span>
                            );
                          })}
                        </span>
                      </div>
                    </div>
                  );

                  return (
                    <div
                      key={row.id}
                      role="listitem"
                      className={cn(
                        'noggin-orient-gutter-row',
                        'is-scaffold',
                        row.gapTop && 'has-gap-top',
                        row.rootSep && 'has-root-sep',
                      )}
                    >
                      <div className="noggin-orient-gutter-label" aria-hidden="true" />
                      <div className="noggin-orient-gutter-cell">
                        <OrientTreeGuides
                          depth={row.depth}
                          continues={row.continues}
                          isLastChild={row.isLastChild}
                          hasChildren={row.hasChildren}
                        />
                        {treeEl}
                      </div>
                    </div>
                  );
                }

                const item = row.item!;
                const role = row.role!;
                const isSelected = selectedId === item.id;
                const isScoped = scopedKey === item.key;

                const nowMeta = role === 'now' ? nowByKey.get(item.key) : undefined;
                const nextMeta = role === 'next' ? nextByKey.get(item.key) : undefined;
                const recentMeta = role === 'recent' ? recentByKey.get(item.key) : undefined;
                const pausedMeta = role === 'paused' ? pausedByKey.get(item.key) : undefined;

                const actor = nowMeta?.actor ?? recentMeta?.actor;
                const chips = collectOrientChips({
                  noggin,
                  itemKey: item.key,
                  actor,
                  activity,
                  livePresence,
                  workflowRunsById,
                  nowMs,
                });

                const redundantRosterAge = role === 'now' && Boolean(stream) && stream.anchorKey === item.key;
                const nowStaleAge = nowMeta?.stale && !redundantRosterAge
                  ? formatCompactAge(nowMeta.lastActivityAt, nowMs)
                  : '';
                const recentAge = recentMeta ? formatCompactAge(recentMeta.timestampMs, nowMs) : '';
                const pausedAge = pausedMeta ? formatCompactAge(pausedMeta.lastActivityAt, nowMs) : '';
                const cue = role === 'now' && visibleNow.length <= 2 ? nowMeta?.cue : null;

                const memberEl = (
                  <div
                    role="button"
                    tabIndex={0}
                    data-orient-role={role}
                    className={cn(
                      'noggin-slice-row',
                      'noggin-item-row',
                      `is-role-${role}`,
                      isScoped && 'is-scoped',
                      isSelected && 'is-selected',
                    )}
                    style={{ paddingLeft: rowIndentPx }}
                    onClick={() => onSelect(item.id)}
                    onDoubleClick={(e) => {
                      if ((e.target as HTMLElement | null)?.closest('button, input, textarea')) return;
                      onOpenDetails?.(item.id);
                    }}
                    onKeyDown={(e) => handleActivateKey(e, item.id)}
                    onContextMenu={usingHostMenu ? (e) => openHostMenu(e, item.id, item.key) : undefined}
                  >
                    <div className="noggin-orient-row-layout">
                      <span className="noggin-orient-row-leading">
                        <span
                          className={cn('noggin-state', item.archived ? 'archived' : item.state)}
                          aria-hidden="true"
                        >
                          <StateGlyph state={item.state} archived={item.archived} size={13} />
                        </span>
                        <OrientRowLabel item={item} show={show} />
                      </span>
                      <div className="noggin-orient-row-content">
                        <div className="noggin-slice-row-line noggin-item-anchor">
                          <span className="noggin-slice-row-left">
                            <span
                              className={cn(
                                role === 'now' ? 'noggin-slice-title-strong' : 'noggin-slice-title',
                                (role === 'recent' || role === 'paused') && 'is-role-muted',
                              )}
                            >
                              {item.title}
                            </span>
                          </span>
                          <span className="noggin-slice-row-right">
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
                            {nextMeta && nextMeta.unblocks > 0 && (
                              <span className="noggin-orient-unblocks">unblocks {nextMeta.unblocks}</span>
                            )}
                            {nowStaleAge && <span className="noggin-orient-age-stale">{nowStaleAge}</span>}
                            {recentAge && <span className="noggin-orient-age">{recentAge}</span>}
                            {pausedAge && (
                              <span className={pausedMeta?.stale ? 'noggin-orient-age-stale' : 'noggin-orient-age'}>
                                {pausedAge}
                              </span>
                            )}
                          </span>
                        </div>
                        {cue && <div className="noggin-orient-cue" title={cue}>{cue}</div>}
                      </div>
                    </div>
                  </div>
                );

                return (
                  <div
                    key={row.id}
                    role="listitem"
                    data-orient-role={role}
                    className={cn(
                      'noggin-orient-gutter-row',
                      row.gapTop && 'has-gap-top',
                      row.rootSep && 'has-root-sep',
                    )}
                  >
                    <div
                      className={cn(
                        'noggin-orient-gutter-label',
                        row.gutterRole && `is-${row.gutterRole}`,
                      )}
                    >
                      {row.gutterRole ? ORIENT_ROLE_LABEL[row.gutterRole] : ''}
                    </div>
                    <div className="noggin-orient-gutter-cell">
                      <OrientTreeGuides
                        depth={row.depth}
                        continues={row.continues}
                        isLastChild={row.isLastChild}
                        hasChildren={row.hasChildren}
                      />
                      {wrapItemMenu(item, memberEl)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {(
            hiddenNowCount > 0 || showAllNow
            || hiddenNextCount > 0 || showAllNext
            || hiddenPausedCount > 0 || showAllPaused
            || recent.length > 0
          ) && (
            <div className="noggin-orient-stage-footer">
              <div className="noggin-orient-stage-footer-more">
                {(hiddenNowCount > 0 || showAllNow) && now.length > INITIAL_NOW_LIMIT && (
                  <button
                    type="button"
                    className="noggin-orient-more"
                    onClick={() => toggleExpandedId(setExpandedNowIds, stageId)}
                  >
                    {showAllNow ? 'Fewer active' : `+${hiddenNowCount} more active`}
                  </button>
                )}
                {(hiddenNextCount > 0 || showAllNext) && next.length > INITIAL_NEXT_LIMIT && (
                  <button
                    type="button"
                    className="noggin-orient-more"
                    onClick={() => toggleExpandedId(setExpandedNextIds, stageId)}
                  >
                    {showAllNext ? 'Fewer next' : `+${hiddenNextCount} more next`}
                  </button>
                )}
                {(hiddenPausedCount > 0 || showAllPaused) && paused.length > INITIAL_PAUSED_LIMIT && (
                  <button
                    type="button"
                    className="noggin-orient-more"
                    onClick={() => toggleExpandedId(setExpandedPausedIds, stageId)}
                  >
                    {showAllPaused ? 'Fewer paused' : `+${hiddenPausedCount} more paused`}
                  </button>
                )}
              </div>
              {recent.length > 0 && (
                <button
                  type="button"
                  className="noggin-orient-link"
                  onClick={onOpenPulse}
                >
                  Pulse →
                </button>
              )}
            </div>
          )}

          {isEmpty && (
            <div className="noggin-orient-empty">
              Nothing matching the current filters.
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="noggin-tree-body noggin-orient-shell" style={style}>
      <div
        ref={orientScrollRef}
        className="noggin-orient"
        role="region"
        aria-label="Orientation"
        onScroll={(event) => {
          getNogginViewStates(noggin, fileKey).orient.scrollTop = event.currentTarget.scrollTop;
        }}
      >
        {projection.scoped && (
          <div className="noggin-orient-scope">
            <span className="noggin-orient-scope-pill">
              <Icon name="filter-filled" className="noggin-orient-scope-icon" />
              <span className="noggin-orient-scope-text">{projection.scoped.title}</span>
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

        {showRoster ? (
          <div
            ref={rosterScrollRef}
            className={cn('noggin-orient-roster', isRosterScrollable && 'is-scrollable')}
            role="listbox"
            aria-label="Work streams"
            aria-multiselectable="true"
            onScroll={(event) => {
              getNogginViewStates(noggin, fileKey).orient.rosterScrollTop = event.currentTarget.scrollTop;
            }}
          >
            {visibleStreamGroups.map((group) => {
              const isGroupOpen = !collapsedGroups.has(group.recency);
              const isEmptyGroup = group.streams.length === 0;
              const headingId = `${groupIdPrefix}-group-${group.recency}`;
              const contentId = `${groupIdPrefix}-group-content-${group.recency}`;
              return (
                <div
                  key={group.recency}
                  role="group"
                  aria-labelledby={headingId}
                  data-orient-recency={group.recency}
                  className={cn(
                    'noggin-orient-group',
                    !isGroupOpen && 'is-collapsed',
                    isEmptyGroup && 'is-empty',
                  )}
                >
                  <button
                    type="button"
                    className="noggin-orient-group-header"
                    aria-expanded={isGroupOpen}
                    aria-controls={contentId}
                    onClick={() => toggleRecencyGroup(group.recency)}
                  >
                    <Icon
                      name={isGroupOpen ? 'chevron-down' : 'chevron-right'}
                      className="noggin-orient-group-chevron"
                    />
                    <span id={headingId} className="noggin-orient-group-label">{group.label}</span>
                    <span className="noggin-orient-group-count">{group.totalCount}</span>
                  </button>
                  {isGroupOpen && (
                    <div id={contentId} className="noggin-orient-group-content">
                      {isEmptyGroup && (
                        <div className="noggin-orient-group-empty">No active streams today</div>
                      )}
                      {group.streams.map((stream) => {
                        const isOpen = effectiveOpenIds.has(stream.id);
                        const isFocusable = effectiveFocusedRosterId === stream.id;
                        const age = formatCompactAge(stream.lastActivityAt, nowMs);
                        const subKeys = subtreeKeysByKey.get(stream.anchorKey) ?? new Set([stream.anchorKey]);
                        const streamCollaborators = connectedCollaboratorId
                          ? collectStreamCollaborators({
                              noggin,
                              stream,
                              subtreeKeys: subKeys,
                              activity,
                              livePresence,
                              workflowRunsById,
                              nowMs,
                            })
                          : [];
                        const isConnectedStream = Boolean(
                          connectedCollaboratorId
                          && streamCollaborators.some((c) => c.by === connectedCollaboratorId),
                        );
                        return (
                          <div
                            key={stream.id}
                            className={cn('noggin-orient-accordion-item', isOpen && 'is-open')}
                          >
                            <div
                              ref={(el) => {
                                if (el) rosterRowRefs.current.set(stream.id, el);
                                else rosterRowRefs.current.delete(stream.id);
                              }}
                              role="option"
                              tabIndex={isFocusable ? 0 : -1}
                              aria-selected={isOpen}
                              aria-expanded={isOpen}
                              className={cn('noggin-orient-roster-row', isOpen && 'is-selected')}
                              onClick={(e) => {
                                toggleStream(stream.id);
                                if (e.detail > 0) e.currentTarget.blur();
                              }}
                              onKeyDown={(e) => handleRosterKeyDown(e, stream.id)}
                            >
                              <span className="noggin-orient-roster-left">
                                <span
                                  className="noggin-orient-roster-icon"
                                  data-connected={isConnectedStream ? 'true' : undefined}
                                  aria-hidden="true"
                                >
                                  <span className="noggin-orient-roster-icon-rest">
                                    <Icon name="stream" />
                                    {isConnectedStream && <ConnectedPlugBadge />}
                                  </span>
                                  <span className="noggin-orient-roster-icon-hover">
                                    <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} />
                                  </span>
                                </span>
                                <span className="noggin-orient-roster-title">{stream.title}</span>
                              </span>
                              {age && (
                                <span className="noggin-orient-roster-right">
                                  <span className={stream.stale ? 'noggin-orient-age-stale' : 'noggin-orient-age'}>
                                    {age}
                                  </span>
                                </span>
                              )}
                            </div>
                            {isOpen && renderStage({
                              stageId: stream.id,
                              scopeKey: stream.anchorKey,
                              stream,
                              now: stream.now,
                              next: stream.next,
                              recent: stream.recent,
                              paused: stream.paused,
                            })}
                          </div>
                        );
                      })}
                      {moreTogglePlacement === group.recency && (
                        <div className="noggin-orient-roster-more-row">
                          <button
                            type="button"
                            className="noggin-orient-more noggin-orient-roster-more"
                            onClick={() => setShowAllStreams((prev) => !prev)}
                          >
                            {showAllStreams ? 'Show fewer' : `+${hiddenStreamsCount} more`}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {moreTogglePlacement === 'footer' && (
              <div className="noggin-orient-roster-more-row is-footer">
                <button
                  type="button"
                  className="noggin-orient-more noggin-orient-roster-more"
                  onClick={() => setShowAllStreams((prev) => !prev)}
                >
                  {showAllStreams ? 'Show fewer' : `+${hiddenStreamsCount} more`}
                </button>
              </div>
            )}

            {projection.hasBacklog && (() => {
              const backlogHeadingId = `${groupIdPrefix}-group-backlog`;
              const backlogContentId = `${groupIdPrefix}-group-content-backlog`;
              return (
                <div
                  role="group"
                  aria-labelledby={backlogHeadingId}
                  data-orient-recency="backlog"
                  className={cn('noggin-orient-group', 'is-backlog-group', !backlogOpen && 'is-collapsed')}
                >
                  <button
                    type="button"
                    className="noggin-orient-group-header"
                    aria-expanded={backlogOpen}
                    aria-controls={backlogContentId}
                    onClick={() => setBacklogOpen((prev) => !prev)}
                  >
                    <Icon
                      name={backlogOpen ? 'chevron-down' : 'chevron-right'}
                      className="noggin-orient-group-chevron"
                    />
                    <span id={backlogHeadingId} className="noggin-orient-group-label">Other &amp; backlog</span>
                    {backlogSummary && (
                      <span className="noggin-orient-group-count">{backlogSummary}</span>
                    )}
                  </button>
                  {backlogOpen && (
                    <div id={backlogContentId} className="noggin-orient-group-content is-backlog-content">
                      {renderStage({
                        stageId: BACKLOG_STREAM_ID,
                        scopeKey: null,
                        stream: null,
                        now: [],
                        next: projection.backlog.next,
                        recent: projection.backlog.recent,
                        paused: projection.backlog.paused,
                      })}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        ) : standaloneStageInput.stream ? (() => {
          const soloStream = standaloneStageInput.stream;
          const soloAge = formatCompactAge(soloStream.lastActivityAt, nowMs);
          const soloSubKeys = subtreeKeysByKey.get(soloStream.anchorKey) ?? new Set([soloStream.anchorKey]);
          const soloCollabs = connectedCollaboratorId
            ? collectStreamCollaborators({
                noggin,
                stream: soloStream,
                subtreeKeys: soloSubKeys,
                activity,
                livePresence,
                workflowRunsById,
                nowMs,
              })
            : [];
          const isConnectedSolo = Boolean(
            connectedCollaboratorId
            && soloCollabs.some((c) => c.by === connectedCollaboratorId),
          );
          return (
            <div className="noggin-orient-solo-stream">
              <div className="noggin-orient-solo-header">
                <span className="noggin-orient-roster-left">
                  <span
                    className="noggin-orient-roster-icon"
                    data-connected={isConnectedSolo ? 'true' : undefined}
                    aria-hidden="true"
                  >
                    <span className="noggin-orient-roster-icon-rest">
                      <Icon name="stream" />
                      {isConnectedSolo && <ConnectedPlugBadge />}
                    </span>
                  </span>
                  <span className="noggin-orient-solo-title">{soloStream.title}</span>
                </span>
                {soloAge && (
                  <span className="noggin-orient-roster-right">
                    <span className={soloStream.stale ? 'noggin-orient-age-stale' : 'noggin-orient-age'}>
                      {soloAge}
                    </span>
                  </span>
                )}
              </div>
              {renderStage(standaloneStageInput)}
            </div>
          );
        })() : renderStage(standaloneStageInput)}
      </div>
      {usingHostMenu && hostMenuEntries && menuState && renderContextMenu?.({
        position: menuState.position,
        entries: hostMenuEntries,
        onClose: closeMenu,
      })}
    </div>
  );
}

