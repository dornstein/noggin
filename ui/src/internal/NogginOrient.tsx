// Orientation view ("Orient"): separates parallel work into a compact stream
// roster on top (auto-hidden when <= 1 stream) and a calm Focus Stage below
// showing Now / Next / Recent / Paused for the selected stream only.
// Single-click selects an item; double-click opens details (when supported by
// the host); hover/focus actions and right-click menus share the unified
// per-item command system (plus Orient's item-filter slot).

import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type HTMLAttributes,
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
import { ItemCardActions, ItemCardTools, ItemContextCard, type ItemCardOptions } from './ItemCard';
import { PhantomChildInput, commitQuickAdd } from './QuickAddPill';
import { NotificationCard } from './NotificationCard';
import { useNotificationsForNoggin } from '../NogginNotificationsProvider';
import { buildItemCommands, isActionsReadOnly, type ItemContextCommand } from './itemCommands';
import { externalItemDragProps, type RowDragStartHandler } from './itemDrag';
import type { HiddenStateEntry } from './collaboratorFilter';
import { StateGlyph } from './StateGlyph';
import { rowLabelText, type TreeRowLabel } from './TreeToolbar';
import type { TreeView } from './treeViews';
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
  onRevealInView: (id: string, target: TreeView) => void;
  onOpenPulse: () => void;
  onInlineNotificationKeysChange?: (keys: ReadonlySet<string>) => void;
  onRowDragStart?: RowDragStartHandler;
  skills?: readonly NogginSkillOption[];
  onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  onStartNewSession?: (target: NogginSkillItemTarget) => void;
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
}

function collectOrientChips({
  noggin,
  itemKey,
  actor,
  activity,
  livePresence,
  nowMs,
}: {
  noggin: Noggin;
  itemKey: string;
  actor?: OrientActor;
  activity?: ItemActivity;
  livePresence?: LiveCollaboratorPresenceMap;
  nowMs: number;
}): OrientChipInfo[] {
  const chips: OrientChipInfo[] = [];
  const seen = new Set<string>();

  if (activity) {
    for (const cursor of activity.values()) {
      if (cursor.targetKey !== itemKey || seen.has(cursor.by)) continue;
      seen.add(cursor.by);
      const live = livePresence?.get(cursor.by);
      const name = cursor.name
        || collaboratorOf(noggin, cursor.by)?.name
        || collaboratorDisplayName(cursor.by);
      chips.push({
        by: cursor.by,
        name,
        icon: cursor.icon,
        color: cursor.color,
        presence: cursor.phase,
        busy: Boolean(live?.busy),
        actionKind: cursor.kind,
      });
    }
  }

  if (actor && !seen.has(actor.identity.by)) {
    const { identity, lastSeenAt } = actor;
    const live = livePresence?.get(identity.by);
    const presence: PresenceLevel = effectivePresenceOf(lastSeenAt, live, nowMs);
    const name = identity.name || collaboratorDisplayName(identity.by);
    chips.push({
      by: identity.by,
      name,
      icon: identity.icon,
      color: identity.color,
      presence,
      busy: Boolean(live?.busy),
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
  nowMs,
}: {
  noggin: Noggin;
  stream: OrientStream;
  subtreeKeys: ReadonlySet<string>;
  activity?: ItemActivity;
  livePresence?: LiveCollaboratorPresenceMap;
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
      const live = livePresence?.get(cursor.by);
      upsert({
        by: cursor.by,
        name: cursor.name || persisted?.name || collaboratorDisplayName(cursor.by),
        icon: cursor.icon,
        color: cursor.color,
        presence: cursor.phase,
        busy: Boolean(live?.busy),
        sortAt: cursor.at ? (Date.parse(cursor.at) || nowMs) : nowMs,
      });
    }
  }

  for (const actor of stream.actors) {
    const { identity, lastSeenAt, lastActivityAt } = actor;
    const live = livePresence?.get(identity.by);
    const presence: PresenceLevel = effectivePresenceOf(lastSeenAt, live, nowMs);
    upsert({
      by: identity.by,
      name: identity.name || collaboratorDisplayName(identity.by),
      icon: identity.icon,
      color: identity.color,
      presence,
      busy: Boolean(live?.busy),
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
  onCardOpenChange,
}: {
  noggin: Noggin;
  itemId: string;
  itemKey: string;
  chips: readonly OrientChipInfo[];
  variant?: 'inline' | 'hover-dock';
  onOpenDetails?: (id: string) => void;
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
  onInlineNotificationKeysChange,
  onRowDragStart,
  skills,
  onRunSkill,
  onStartNewSession,
  renderContextMenu,
  style,
}: NogginOrientProps) {
  const livePresence = useCollaboratorPresence();
  const connectedSession = useConnectedSession();
  const scopedNotifications = useNotificationsForNoggin(noggin.location);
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
  const rosterRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const orientScrollRef = useRef<HTMLDivElement | null>(null);
  const rosterScrollRef = useRef<HTMLDivElement | null>(null);
  const lastLoadedTargetRef = useRef<{ noggin: Noggin; fileKey: string | null | undefined }>({ noggin, fileKey });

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

  // Index live NogginNodes by canonical id and key for external drag-out.
  const nodeById = useMemo(() => {
    const map = new Map<string, NogginNode>();
    const walk = (list: readonly NogginNode[]) => {
      for (const n of list) {
        map.set(n.id, n);
        if (!map.has(n.key)) map.set(n.key, n);
        walk(n.children);
      }
    };
    walk(nodes);
    return map;
  }, [nodes]);
  const dragPropsFor = (id: string, key: string) =>
    externalItemDragProps(nodeById.get(id) ?? nodeById.get(key), onRowDragStart);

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

  const inlineNotificationKeys = useMemo<ReadonlySet<string>>(() => {
    if (scopedNotifications.byItemKey.size === 0) return new Set<string>();
    const rendered = new Set<string>();
    const collectStage = (input: typeof standaloneStageInput) => {
      const showAllNow = expandedNowIds.has(input.stageId);
      const showAllNext = expandedNextIds.has(input.stageId);
      const showAllPaused = expandedPausedIds.has(input.stageId);
      const visibleNow = showAllNow ? input.now : input.now.slice(0, INITIAL_NOW_LIMIT);
      const visibleNext = showAllNext ? input.next : input.next.slice(0, INITIAL_NEXT_LIMIT);
      const visiblePaused = showAllPaused ? input.paused : input.paused.slice(0, INITIAL_PAUSED_LIMIT);
      const unifiedScopeKey = projection.scoped
        ? input.scopeKey
        : (input.stream && input.stream.anchorKey === input.stream.rootKey ? input.stream.anchorKey : null);
      const gutterRows = buildOrientGutterRows({
        nodes,
        now: visibleNow,
        next: visibleNext,
        recent: input.recent,
        paused: visiblePaused,
        scopedKey: unifiedScopeKey,
      });
      for (const row of gutterRows) {
        if (row.item && !row.item.archived && scopedNotifications.byItemKey.has(row.item.key)) {
          rendered.add(row.item.key);
        }
      }
    };

    if (showRoster) {
      for (const group of visibleStreamGroups) {
        if (collapsedGroups.has(group.recency)) continue;
        for (const stream of group.streams) {
          if (!effectiveOpenIds.has(stream.id)) continue;
          collectStage({
            stageId: stream.id,
            scopeKey: stream.anchorKey,
            stream,
            now: stream.now,
            next: stream.next,
            recent: stream.recent,
            paused: stream.paused,
          });
        }
      }
      if (projection.hasBacklog && backlogOpen) {
        collectStage({
          stageId: BACKLOG_STREAM_ID,
          scopeKey: null,
          stream: null,
          now: [],
          next: projection.backlog.next,
          recent: projection.backlog.recent,
          paused: projection.backlog.paused,
        });
      }
    } else {
      collectStage(standaloneStageInput);
    }
    return rendered;
  }, [
    scopedNotifications.byItemKey,
    showRoster,
    visibleStreamGroups,
    collapsedGroups,
    effectiveOpenIds,
    projection.hasBacklog,
    projection.backlog,
    projection.scoped,
    backlogOpen,
    standaloneStageInput,
    expandedNowIds,
    expandedNextIds,
    expandedPausedIds,
    nodes,
  ]);

  useLayoutEffect(() => {
    onInlineNotificationKeysChange?.(inlineNotificationKeys);
  }, [onInlineNotificationKeysChange, inlineNotificationKeys]);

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
      onClick: () => toggleScope(itemKey),
    };
  };

  const cardOptionsFor = (
    id: string,
    itemKey: string,
    addChildTarget?: { stageId: string; rowId: string },
  ): ItemCardOptions => ({
    actions: orientActions,
    key: itemKey,
    onAddChild: addChildTarget && !isActionsReadOnly(orientActions)
      ? () => setPhantomChild({ stageId: addChildTarget.stageId, parentRowId: addChildTarget.rowId, parentKey: itemKey })
      : undefined,
    onOpenDetails: onOpenDetails ? () => onOpenDetails(id) : undefined,
    reveal: { view: 'orient', onReveal: (target) => onRevealInView(id, target) },
    allowStructuralMoves: false,
    contextCommands: [scopeCommand(itemKey)],
    itemSkills: skills,
    onRunSkill,
    onStartNewSession,
  });

  const buildEntriesFor = (
    id: string,
    itemKey: string,
    onAfterClick: () => void,
  ): readonly TreeContextMenuEntry[] => buildItemCommands({
    ...cardOptionsFor(id, itemKey),
    onCopyAsLink: orientActions.copiedReference.set,
    linkSourceKey: orientActions.copiedReference.get(),
    onAfterMenuClick: onAfterClick,
  }).menuEntries;

  const openHostMenu = (e: MouseEvent<HTMLElement>, id: string, itemKey: string) => {
    e.preventDefault();
    if (id !== selectedId) onSelect(id);
    setMenuState({ position: { x: e.clientX, y: e.clientY }, id, key: itemKey });
  };

  const wrapItemMenu = (
    item: { id: string; key: string },
    element: ReactElement<HTMLAttributes<HTMLElement>>,
    addChildTarget?: { stageId: string; rowId: string },
  ): ReactNode => {
    if (usingHostMenu) return element;
    return (
      <ItemContextCard
        options={cardOptionsFor(item.id, item.key, addChildTarget)}
      >
        {element}
      </ItemContextCard>
    );
  };

  const [phantomChild, setPhantomChild] = useState<{
    stageId: string;
    parentRowId: string;
    parentKey: string;
  } | null>(null);
  useEffect(() => {
    setPhantomChild(null);
  }, [fileKey, noggin]);

  const renderStreamCollaboratorBadges = (collabs: readonly OrientChipInfo[]) => {
    if (collabs.length === 0) return null;
    return (
      <span
        className="noggin-orient-stream-actors"
        aria-label="Stream collaborators"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {collabs.map((collab) => {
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
            >
              <CollaboratorChip
                className="noggin-orient-actor"
                size="compact"
                showName={false}
                by={collab.by}
                name={collab.name}
                icon={collab.icon}
                color={collab.color}
                presence={effectivePresence}
              />
            </CollaboratorHoverCard>
          );
        })}
      </span>
    );
  };

  const hostMenuEntries = useMemo<readonly TreeContextMenuEntry[] | null>(() => {
    if (!menuState) return null;
    return buildEntriesFor(menuState.id, menuState.key, closeMenu);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuState, nodes, orientActions, scopedKey, onOpenDetails, skills, onRunSkill, onStartNewSession]);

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

    const activePhantom = phantomChild && phantomChild.stageId === stageId ? phantomChild : null;
    const phantomParentIdx = activePhantom
      ? gutterRows.findIndex((r) => r.id === activePhantom.parentRowId)
      : -1;
    let phantomEndIdx = phantomParentIdx >= 0 ? phantomParentIdx + 1 : -1;
    if (phantomParentIdx >= 0) {
      const parentDepth = gutterRows[phantomParentIdx]!.depth;
      while (phantomEndIdx < gutterRows.length && gutterRows[phantomEndIdx]!.depth > parentDepth) {
        phantomEndIdx += 1;
      }
    }
    const phantomInsertAfterIdx = phantomEndIdx > 0 ? phantomEndIdx - 1 : -1;

    const renderOrientPhantomRow = () => {
      if (!activePhantom || phantomParentIdx < 0) return null;
      const parentRow = gutterRows[phantomParentIdx]!;
      const phantomDepth = parentRow.depth + 1;
      const phantomContinues = parentRow.depth === 0
        ? []
        : [...parentRow.continues.slice(0, parentRow.depth - 1), !parentRow.isLastChild];
      const phantomIndentPx = GUTTER_BASE_LEFT + phantomDepth * GUTTER_INDENT;
      return (
        <div
          key={`phantom:${activePhantom.parentRowId}`}
          role="listitem"
          className="noggin-orient-gutter-row is-phantom"
        >
          <div className="noggin-orient-gutter-label" aria-hidden="true" />
          <div className="noggin-orient-gutter-cell">
            <OrientTreeGuides
              depth={phantomDepth}
              continues={phantomContinues}
              isLastChild
              hasChildren={false}
            />
            <div
              className="noggin-slice-row noggin-phantom-orient-row"
              style={{ paddingLeft: phantomIndentPx }}
            >
              <PhantomChildInput
                parentKey={activePhantom.parentKey}
                onCommit={(opts) => commitQuickAdd(orientActions, opts)}
                onCancel={() => setPhantomChild(null)}
              />
            </div>
          </div>
        </div>
      );
    };

    return (
      <div className="noggin-orient-stage">
        <div className="noggin-orient-body">
          {gutterRows.length > 0 && (
            <div className="noggin-orient-gutter-list" role="list" aria-label="Stream items">
              {gutterRows.map((row, idx) => {
                const rowIndentPx = GUTTER_BASE_LEFT + row.depth * GUTTER_INDENT;
                const parentDepth = phantomParentIdx >= 0 ? gutterRows[phantomParentIdx]!.depth : -1;
                const inPhantomSubtree = phantomParentIdx >= 0 && idx > phantomParentIdx && idx < phantomEndIdx;
                const effectiveHasChildren = row.hasChildren || idx === phantomParentIdx;
                const effectiveIsLastChild = inPhantomSubtree && row.depth === parentDepth + 1 && row.isLastChild
                  ? false
                  : row.isLastChild;
                const effectiveContinues = inPhantomSubtree && row.depth > parentDepth + 1
                  ? row.continues.map((c, k) => (k === parentDepth ? true : c))
                  : row.continues;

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
                          rowSelected && 'is-selected has-card',
                        )}
                        style={{ paddingLeft: rowIndentPx }}
                        data-item-key={deepest.key}
                        onClick={() => onSelect(deepest.id)}
                        onDoubleClick={() => onOpenDetails?.(deepest.id)}
                        onKeyDown={(e) => handleActivateKey(e, deepest.id)}
                        onContextMenu={usingHostMenu ? (e) => openHostMenu(e, deepest.id, deepest.key) : undefined}
                        {...dragPropsFor(deepest.id, deepest.key)}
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
                              <span className="noggin-item-title-anchor">
                                <span className="noggin-slice-title">{deepest.title}</span>
                                {rowScoped && !rowSelected && (
                                  <span className="noggin-item-pin is-active" title="Filtered to this item" aria-hidden="true">
                                    <Icon name="filter-filled" />
                                  </span>
                                )}
                              </span>
                            </span>
                          </span>
                          {rowSelected && (
                            <ItemCardTools options={cardOptionsFor(deepest.id, deepest.key, { stageId, rowId: row.id })} />
                          )}
                        </div>
                        {rowSelected && (
                          <ItemCardActions
                            options={cardOptionsFor(deepest.id, deepest.key, { stageId, rowId: row.id })}
                            className="noggin-row-card"
                          />
                        )}
                      </div>
                    );
                    return wrapItemMenu(deepest, el, { stageId, rowId: row.id });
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
                                data-item-key={seg.key}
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
                                {...dragPropsFor(seg.id, seg.key)}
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
                    <Fragment key={row.id}>
                      <div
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
                            continues={effectiveContinues}
                            isLastChild={effectiveIsLastChild}
                            hasChildren={effectiveHasChildren}
                          />
                          {treeEl}
                        </div>
                      </div>
                      {idx === phantomInsertAfterIdx && renderOrientPhantomRow()}
                    </Fragment>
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
                  nowMs,
                });

                const redundantRosterAge = role === 'now' && stream?.anchorKey === item.key;
                const nowStaleAge = nowMeta?.stale && !redundantRosterAge
                  ? formatCompactAge(nowMeta.lastActivityAt, nowMs)
                  : '';
                const recentAge = recentMeta ? formatCompactAge(recentMeta.timestampMs, nowMs) : '';
                const pausedAge = pausedMeta ? formatCompactAge(pausedMeta.lastActivityAt, nowMs) : '';
                const cue = role === 'now' && visibleNow.length <= 2 ? nowMeta?.cue : null;

                const cardOptions = isSelected
                  ? cardOptionsFor(item.id, item.key, { stageId, rowId: row.id })
                  : null;
                const rowRight = (
                  <span className="noggin-slice-row-right">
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
                    {chips.length > 0 && (
                      <OrientActorChips
                        noggin={noggin}
                        itemId={item.id}
                        itemKey={item.key}
                        chips={chips}
                        onOpenDetails={onOpenDetails}
                      />
                    )}
                  </span>
                );

                const memberEl = (
                  <div
                    role="button"
                    tabIndex={0}
                    data-orient-role={role}
                    data-item-key={item.key}
                    className={cn(
                      'noggin-slice-row',
                      'noggin-item-row',
                      `is-role-${role}`,
                      isScoped && 'is-scoped',
                      isSelected && 'is-selected has-card',
                    )}
                    style={{ paddingLeft: rowIndentPx }}
                    onClick={() => onSelect(item.id)}
                    onDoubleClick={(e) => {
                      if ((e.target as HTMLElement | null)?.closest('button, input, textarea')) return;
                      onOpenDetails?.(item.id);
                    }}
                    onKeyDown={(e) => handleActivateKey(e, item.id)}
                    onContextMenu={usingHostMenu ? (e) => openHostMenu(e, item.id, item.key) : undefined}
                    {...dragPropsFor(item.id, item.key)}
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
                        <div className="noggin-slice-row-line">
                          <span className={cn('noggin-slice-row-left', 'noggin-item-title-anchor', cardOptions && 'noggin-card-line')}>
                            {cardOptions && <ItemCardTools options={cardOptions} />}
                            <span
                              className={cn(
                                role === 'now' ? 'noggin-slice-title-strong' : 'noggin-slice-title',
                                (role === 'recent' || role === 'paused') && 'is-role-muted',
                              )}
                            >
                              {item.title}
                            </span>
                            {isScoped && !isSelected && (
                              <span className="noggin-item-pin is-active" title="Filtered to this item" aria-hidden="true">
                                <Icon name="filter-filled" />
                              </span>
                            )}
                            {cardOptions && rowRight}
                          </span>
                          {!cardOptions && rowRight}
                        </div>
                        {cue && <div className="noggin-orient-cue" title={cue}>{cue}</div>}
                        {cardOptions && <ItemCardActions options={cardOptions} className="noggin-row-card" />}
                      </div>
                    </div>
                  </div>
                );

                return (
                  <Fragment key={row.id}>
                    <div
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
                          continues={effectiveContinues}
                          isLastChild={effectiveIsLastChild}
                          hasChildren={effectiveHasChildren}
                        />
                        {wrapItemMenu(item, memberEl, { stageId, rowId: row.id })}
                        {!item.archived && (scopedNotifications.byItemKey.get(item.key)?.length ?? 0) > 0 && (
                          <div className="noggin-orient-notifications" style={{ paddingLeft: rowIndentPx + 6 }}>
                            {scopedNotifications.byItemKey.get(item.key)!.map((n) => (
                              <NotificationCard
                                key={n.cardKey}
                                notification={n}
                                noggin={noggin}
                                placement="item"
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    {idx === phantomInsertAfterIdx && renderOrientPhantomRow()}
                  </Fragment>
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
                        const streamCollaborators = collectStreamCollaborators({
                          noggin,
                          stream,
                          subtreeKeys: subKeys,
                          activity,
                          livePresence,
                          nowMs,
                        });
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
                              data-item-key={stream.anchorKey}
                              onClick={(e) => {
                                toggleStream(stream.id);
                                if (e.detail > 0) e.currentTarget.blur();
                              }}
                              onKeyDown={(e) => handleRosterKeyDown(e, stream.id)}
                              {...dragPropsFor(stream.anchorId, stream.anchorKey)}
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
                              {(age || streamCollaborators.length > 0) && (
                                <span className="noggin-orient-roster-right">
                                  {age && (
                                    <span className={stream.stale ? 'noggin-orient-age-stale' : 'noggin-orient-age'}>
                                      {age}
                                    </span>
                                  )}
                                  {renderStreamCollaboratorBadges(streamCollaborators)}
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
          const soloCollabs = collectStreamCollaborators({
            noggin,
            stream: soloStream,
            subtreeKeys: soloSubKeys,
            activity,
            livePresence,
            nowMs,
          });
          const isConnectedSolo = Boolean(
            connectedCollaboratorId
            && soloCollabs.some((c) => c.by === connectedCollaboratorId),
          );
          return (
            <div className="noggin-orient-solo-stream">
              <div
                className="noggin-orient-solo-header"
                data-item-key={soloStream.anchorKey}
                {...dragPropsFor(soloStream.anchorId, soloStream.anchorKey)}
              >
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
                {(soloAge || soloCollabs.length > 0) && (
                  <span className="noggin-orient-roster-right">
                    {soloAge && (
                      <span className={soloStream.stale ? 'noggin-orient-age-stale' : 'noggin-orient-age'}>
                        {soloAge}
                      </span>
                    )}
                    {renderStreamCollaboratorBadges(soloCollabs)}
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

