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
  type ItemActivity,
  type PlacedRowActivity,
} from '../activity';
import { useConnectedSession } from '../collaboratorPresence';
import { ConnectedPlugBadge } from './CollaboratorAvatar';
import { useCollaboratorNamer } from '../you';
import { CollaboratorChip } from './CollaboratorChip';
import { CollaboratorHoverCard } from './CollaboratorHoverCard';
import { ItemCardTools, ItemContextCard, type ItemCardOptions } from './ItemCard';
import { PhantomChildInput } from './QuickAddPill';
import { ItemCards } from './ItemCards';
import { ItemNote, shownNoteOf } from './ItemNote';
import { NotificationCard } from './NotificationCard';
import { useNotificationsForNoggin } from '../NogginNotificationsProvider';
import { buildItemCommands, isActionsReadOnly, type ItemContextCommand } from './itemCommands';
import { externalItemDragProps, type RowDragStartHandler } from './itemDrag';
import type { CollaboratorFilter, HiddenStateEntry } from './collaboratorFilter';
import { EmptyView, type FilterActions } from './EmptyView';
import { ItemStateIcon } from './ItemStateIcon';
import { StreamIcon } from './StreamsHelp';
import { toSliceItem } from '../sliceTree';
import { itemFor } from '../treeOps';
import { rowLabelText, type TreeRowLabel } from './TreeToolbar';
import type { TreeView } from './treeViews';
import {
  BACKLOG_STREAM_ID,
  ORIENT_RECENCIES,
  ORIENT_RECENCY_LABEL,
  ORIENT_ROLE_LABEL,
  buildOrientGutterRows,
  formatCompactAge,
  orientPlace,
  placeOrientActivity,
  projectOrientation,
  type OrientNextItem,
  type OrientGutterRow,
  type OrientNowItem,
  type OrientPausedItem,
  type OrientRecentItem,
  type OrientRole,
  type OrientShownStage,
  type OrientStream,
  type OrientStreamRecency,
  type OrientWaitingItem,
} from './orientView';
import { getNogginViewStates } from './viewStateStore';

const INITIAL_STREAMS_PER_GROUP = 6;
const SCROLLABLE_ROSTER_MIN_ITEMS = 12;
const INITIAL_NOW_LIMIT = 4;
const INITIAL_NEXT_LIMIT = 4;
const INITIAL_WAITING_LIMIT = 4;
const INITIAL_RECENT_LIMIT = 4;
const INITIAL_PAUSED_LIMIT = 4;

const ORIENT_ROLES = Object.keys(ORIENT_ROLE_LABEL) as OrientRole[];

/** The first `limit` entries, plus any with a card: a card is never behind "+N more". */
function shownFirst<T>(entries: readonly T[], limit: number, hasCard: (entry: T) => boolean): readonly T[] {
  return entries.length <= limit ? entries : entries.filter((entry, i) => i < limit || hasCard(entry));
}

interface OrientStage extends OrientShownStage {
  readonly headingKey: string | null;
  /** The top-level item a stream is in, which may not have a row of its own. */
  readonly rootKey: string | null;
  readonly folded: boolean;
}

/** What a waiting item is waiting on: its outline number, or how many when there are several. */
function waitingOnText({ waitingOn }: OrientWaitingItem): string {
  return waitingOn.length > 2 ? `${waitingOn.length} items` : waitingOn.map((p) => p.path).join(', ');
}

function roleGroupId(stageId: string, role: OrientRole): string {
  return `${stageId}:${role}`;
}

function collapsedRolesFor(collapsedRoleIds: ReadonlySet<string>, stageId: string): ReadonlySet<OrientRole> {
  return new Set(ORIENT_ROLES.filter((role) => collapsedRoleIds.has(roleGroupId(stageId, role))));
}

export interface NogginOrientProps {
  noggin: Noggin;
  fileKey?: string | null;
  actions: NogginActions;
  nodes: readonly NogginNode[];
  show: TreeRowLabel;
  selectedId?: string | null;
  hiddenStates?: readonly HiddenStateEntry[];
  collaborator?: CollaboratorFilter | null;
  search?: string;
  filterActions?: FilterActions;
  activity?: ItemActivity;
  onSelect: (id: string) => void;
  onOpenDetails?: (id: string) => void;
  onRevealInView: (id: string, target: TreeView) => void;
  onOpenPulse: () => void;
  onInlineNotificationKeysChange?: (keys: ReadonlySet<string>) => void;
  onRowDragStart?: RowDragStartHandler;
  skills?: readonly NogginSkillOption[];
  onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  onStartNewSession?: (target: NogginSkillItemTarget) => void | Promise<void>;
  renderContextMenu?: (props: TreeContextMenuRenderProps) => ReactNode;
  style?: CSSProperties;
}

/** Icons for the collaborators placed on a row or heading (see `placeOrientActivity`). */
function OrientIcons({
  noggin,
  cursors,
  showItemTitle = false,
  stopClicks = false,
  onOpenDetails,
}: {
  noggin: Noggin;
  cursors: readonly PlacedRowActivity[];
  /** Name the touched item in the hover card even when it's on this row. */
  showItemTitle?: boolean;
  /** Keep clicks from reaching a heading that opens and closes. */
  stopClicks?: boolean;
  onOpenDetails?: (id: string) => void;
}) {
  const nameOf = useCollaboratorNamer(noggin);
  if (cursors.length === 0) return null;
  const stop = stopClicks ? (e: MouseEvent<HTMLElement>) => e.stopPropagation() : undefined;
  return (
    <span className="noggin-orient-actors" onClick={stop} onMouseDown={stop}>
      {cursors.map((cursor) => {
        const name = nameOf(cursor.by, cursor.name);
        return (
          <CollaboratorHoverCard
            key={cursor.by}
            noggin={noggin}
            by={cursor.by}
            name={name}
            icon={cursor.icon}
            color={cursor.color}
            presence={cursor.presence ?? cursor.phase}
            scope={{
              kind: 'item',
              itemKey: cursor.targetKey,
              parkedOnAncestor: cursor.parkedOnAncestor || showItemTitle,
            }}
            onOpenItemDetails={onOpenDetails ? () => onOpenDetails(cursor.targetKey) : undefined}
          >
            <CollaboratorChip
              className="noggin-orient-actor"
              size="compact"
              showName={false}
              by={cursor.by}
              name={name}
              icon={cursor.icon}
              color={cursor.color}
              presence={cursor.phase}
              actionKind={cursor.kind}
              data-attention-by={cursor.by}
            />
          </CollaboratorHoverCard>
        );
      })}
    </span>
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

/** The item a row's cards belong to. Parents with cards never share a row. */
function cardItemOf(row: OrientGutterRow): { key: string; path: string; archived: boolean } | null {
  if (row.item) return row.item;
  return row.chain?.length === 1 ? row.chain[0]! : null;
}

/** Where cards go when the stage's heading is the only place their item is shown. */
const HEADING = 'heading';

const GUTTER_BASE_LEFT = 8;
const GUTTER_INDENT = 16;

function OrientTreeGuides({
  depth,
  continues,
  isLastChild,
  hasChildren,
  railsOnly = false,
}: {
  depth: number;
  continues: readonly boolean[];
  isLastChild: boolean;
  hasChildren: boolean;
  /** Carry the lines past a row that isn't itself in the tree. */
  railsOnly?: boolean;
}) {
  if (depth === 0 && !hasChildren) return null;
  const railX = (level: number) => GUTTER_BASE_LEFT + level * GUTTER_INDENT + 7;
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
    );
    if (!railsOnly) {
      lines.push(
        <span
          key="parent-stub"
          className="noggin-orient-guide-stub"
          style={{ left: px, width: GUTTER_INDENT - 8 }}
        />,
      );
    }
  }
  if (hasChildren) {
    lines.push(
      <span
        key="stem"
        className={railsOnly ? 'noggin-orient-guide-rail' : 'noggin-orient-guide-stem'}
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
  collaborator,
  search,
  filterActions,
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
  const connectedSession = useConnectedSession();
  const scopedNotifications = useNotificationsForNoggin(noggin.location);
  const connectedCollaboratorId = connectedSession?.collaboratorId?.trim() || null;
  const groupIdPrefix = useId();
  const savedOrient = getNogginViewStates(noggin, fileKey).orient;
  // `null` = initial default (expand first stream); Set = explicit user-controlled open streams.
  const [openStreamIds, setOpenStreamIds] = useState<ReadonlySet<string> | null>(() => savedOrient.openStreamIds);
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<OrientStreamRecency>>(() => savedOrient.collapsedGroups);
  // `null` = initial default (open while no stream is active).
  const [backlogOpenChoice, setBacklogOpenChoice] = useState<boolean | null>(() => savedOrient.backlogOpen);
  const [focusedRosterId, setFocusedRosterId] = useState<string | null>(() => savedOrient.focusedRosterId);
  const [showAllGroups, setShowAllGroups] = useState<ReadonlySet<OrientStreamRecency>>(() => savedOrient.showAllGroups);
  const [scopedKey, setScopedKey] = useState<string | null>(() => savedOrient.scopedKey);
  const [expandedNowIds, setExpandedNowIds] = useState<ReadonlySet<string>>(() => savedOrient.expandedNowIds);
  const [expandedNextIds, setExpandedNextIds] = useState<ReadonlySet<string>>(() => savedOrient.expandedNextIds);
  const [expandedWaitingIds, setExpandedWaitingIds] = useState<ReadonlySet<string>>(() => savedOrient.expandedWaitingIds);
  const [expandedRecentIds, setExpandedRecentIds] = useState<ReadonlySet<string>>(() => savedOrient.expandedRecentIds);
  const [expandedPausedIds, setExpandedPausedIds] = useState<ReadonlySet<string>>(() => savedOrient.expandedPausedIds);
  const [collapsedRoleIds, setCollapsedRoleIds] = useState<ReadonlySet<string>>(() => savedOrient.collapsedRoleIds);
  // Toggling a role group replaces the row its button is in, so focus moves to the new button.
  const refocusRoleIdRef = useRef<string | null>(null);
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
    setBacklogOpenChoice(cached.backlogOpen);
    setFocusedRosterId(cached.focusedRosterId);
    setShowAllGroups(cached.showAllGroups);
    setScopedKey(cached.scopedKey);
    setExpandedNowIds(cached.expandedNowIds);
    setExpandedNextIds(cached.expandedNextIds);
    setExpandedWaitingIds(cached.expandedWaitingIds);
    setExpandedRecentIds(cached.expandedRecentIds);
    setExpandedPausedIds(cached.expandedPausedIds);
    setCollapsedRoleIds(cached.collapsedRoleIds);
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
    cached.backlogOpen = backlogOpenChoice;
    cached.focusedRosterId = focusedRosterId;
    cached.showAllGroups = showAllGroups;
    cached.scopedKey = scopedKey;
    cached.expandedNowIds = expandedNowIds;
    cached.expandedNextIds = expandedNextIds;
    cached.expandedWaitingIds = expandedWaitingIds;
    cached.expandedRecentIds = expandedRecentIds;
    cached.expandedPausedIds = expandedPausedIds;
    cached.collapsedRoleIds = collapsedRoleIds;
  }, [
    noggin,
    fileKey,
    openStreamIds,
    collapsedGroups,
    backlogOpenChoice,
    focusedRosterId,
    showAllGroups,
    scopedKey,
    expandedNowIds,
    expandedNextIds,
    expandedWaitingIds,
    expandedRecentIds,
    expandedPausedIds,
    collapsedRoleIds,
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

  // When each item's newest card was posted. A running card's updates don't
  // count, or they'd keep reordering the streams.
  const cardTimes = useMemo(() => new Map(
    [...scopedNotifications.byItemKey].map(([key, cards]) => (
      [key, Math.max(...cards.map((card) => Date.parse(card.createdAt) || 0))] as const
    )),
  ), [scopedNotifications.byItemKey]);

  const projection = useMemo(
    () => projectOrientation(noggin, nodes, {
      now: nowMs,
      hiddenStates,
      collaborator,
      scopedKey,
      search,
      cardTimes,
    }),
    // docTick ensures re-projection on in-place noggin mutations even if `nodes` ref didn't change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [noggin, nodes, nowMs, hiddenStates, collaborator, scopedKey, search, cardTimes, docTick],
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

  const initialStreams = useMemo(
    () => ORIENT_RECENCIES.flatMap((recency) => shownFirst(
      projection.streams.filter((stream) => stream.recency === recency),
      INITIAL_STREAMS_PER_GROUP,
      (stream) => [...cardTimes.keys()].some((key) => stream.itemKeys.has(key)),
    )),
    [projection.streams, cardTimes],
  );
  const backlogOpen = backlogOpenChoice ?? projection.streams.every((stream) => stream.finished);
  const visibleStreams = useMemo(
    () => projection.streams.filter((stream) => initialStreams.includes(stream) || showAllGroups.has(stream.recency)),
    [projection.streams, initialStreams, showAllGroups],
  );
  const displayedRosterItems = visibleStreams.length + (projection.hasBacklog ? 1 : 0);
  const isRosterScrollable = visibleStreams.length > initialStreams.length
    && displayedRosterItems >= SCROLLABLE_ROSTER_MIN_ITEMS;

  const totalRosterCount = projection.streams.length + (projection.hasBacklog ? 1 : 0);
  const showRoster = !projection.scoped && totalRosterCount > 1;
  const totalStreamsByRecency = useMemo<Readonly<Record<OrientStreamRecency, number>>>(() => {
    const counts = { today: 0, yesterday: 0, recent: 0 };
    for (const s of projection.streams) counts[s.recency] += 1;
    return counts;
  }, [projection.streams]);

  const visibleStreamGroups = useMemo<Array<{
    recency: OrientStreamRecency;
    label: string;
    totalCount: number;
    streams: OrientStream[];
    /** Whether some of its streams start out behind "+N more". */
    hasMore: boolean;
  }>>(() => ORIENT_RECENCIES
    .filter((recency) => recency === 'today' || totalStreamsByRecency[recency] > 0)
    .map((recency) => ({
      recency,
      label: ORIENT_RECENCY_LABEL[recency],
      totalCount: totalStreamsByRecency[recency],
      streams: visibleStreams.filter((stream) => stream.recency === recency),
      hasMore: totalStreamsByRecency[recency]
        > initialStreams.filter((stream) => stream.recency === recency).length,
    })), [visibleStreams, initialStreams, totalStreamsByRecency]);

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

  // The streams with something to show besides their own heading.
  const openableIds = useMemo<ReadonlySet<string>>(() => new Set(
    visibleStreams
      .filter((stream) => ORIENT_ROLES.some((role) => stream[role].some((item) => item.key !== stream.anchorKey)))
      .map((stream) => stream.id),
  ), [visibleStreams]);

  // Default to the most recently active stream (top of roster) open; each
  // stream can then be opened or closed independently.
  const effectiveOpenIds = useMemo<ReadonlySet<string>>(() => {
    if (projection.scoped) return new Set();
    const chosen = openStreamIds ?? rosterIds.slice(0, 1);
    return new Set([...chosen].filter((id) => openableIds.has(id)));
  }, [projection.scoped, rosterIds, openableIds, openStreamIds]);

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

  const toggleExpandedId = <T extends string>(
    setter: (updater: (prev: ReadonlySet<T>) => ReadonlySet<T>) => void,
    stageId: T,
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
    waiting: readonly OrientWaitingItem[];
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
        waiting: projection.scoped.waiting,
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
        waiting: soloStream.waiting,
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
        waiting: projection.backlog.waiting,
        recent: projection.backlog.recent,
        paused: projection.backlog.paused,
      };
    }
    return { stageId: '__empty__', scopeKey: null, stream: null, now: [], next: [], waiting: [], recent: [], paused: [] };
  }, [projection.scoped, projection.streams, projection.backlog, projection.hasBacklog]);

  const cardItemKeys = useMemo(() => new Set(cardTimes.keys()), [cardTimes]);

  // Every group of rows, in reading order. A folded stream shows only its heading.
  const stages = useMemo<readonly OrientStage[]>(() => {
    const out: OrientStage[] = [];
    const addStage = (input: typeof standaloneStageInput) => {
      const showAllNow = expandedNowIds.has(input.stageId);
      const showAllNext = expandedNextIds.has(input.stageId);
      const showAllWaiting = expandedWaitingIds.has(input.stageId);
      const showAllRecent = expandedRecentIds.has(input.stageId);
      const showAllPaused = expandedPausedIds.has(input.stageId);
      const headingKey = projection.scoped
        ? input.scopeKey
        : input.stream?.anchorKey ?? null;
      const collapsedRoles = collapsedRolesFor(collapsedRoleIds, input.stageId);
      const collapsedRoleByKey = new Map<string, OrientRole>();
      for (const role of collapsedRoles) {
        for (const item of input[role]) {
          if (item.key !== input.stream?.anchorKey) collapsedRoleByKey.set(item.key, role);
        }
      }
      out.push({
        stageId: input.stageId,
        headingKey,
        rootKey: input.stream?.rootKey ?? null,
        folded: Boolean(input.stream) && !effectiveOpenIds.has(input.stageId),
        collapsedRoleByKey,
        rows: buildOrientGutterRows({
          nodes,
          now: showAllNow
            ? input.now
            : shownFirst(input.now, INITIAL_NOW_LIMIT, (item) => cardItemKeys.has(item.key)),
          next: showAllNext ? input.next : input.next.slice(0, INITIAL_NEXT_LIMIT),
          waiting: showAllWaiting ? input.waiting : input.waiting.slice(0, INITIAL_WAITING_LIMIT),
          recent: showAllRecent ? input.recent : input.recent.slice(0, INITIAL_RECENT_LIMIT),
          paused: showAllPaused ? input.paused : input.paused.slice(0, INITIAL_PAUSED_LIMIT),
          scopedKey: input.stream && input.stream.anchorKey !== input.stream.rootKey ? null : headingKey,
          streamAnchorKey: input.stream?.anchorKey,
          collapsedRoles,
          ownRowKeys: cardItemKeys,
        }),
      });
    };

    if (showRoster) {
      for (const group of visibleStreamGroups) {
        if (collapsedGroups.has(group.recency)) continue;
        for (const stream of group.streams) {
          addStage({
            stageId: stream.id,
            scopeKey: stream.anchorKey,
            stream,
            now: stream.now,
            next: stream.next,
            waiting: stream.waiting,
            recent: stream.recent,
            paused: stream.paused,
          });
        }
      }
      if (projection.hasBacklog && backlogOpen) {
        addStage({
          stageId: BACKLOG_STREAM_ID,
          scopeKey: null,
          stream: null,
          now: [],
          next: projection.backlog.next,
          waiting: projection.backlog.waiting,
          recent: projection.backlog.recent,
          paused: projection.backlog.paused,
        });
      }
    } else {
      addStage(standaloneStageInput);
    }
    return out;
  }, [
    cardItemKeys,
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
    expandedWaitingIds,
    expandedRecentIds,
    expandedPausedIds,
    collapsedRoleIds,
    nodes,
  ]);

  const shownStages = useMemo(() => stages.filter((stage) => !stage.folded), [stages]);

  // The one row that shows each item's cards: its own row, or else the first
  // place it's shown as context (a dimmed parent, or a stage's heading). A
  // stream's heading also shows the cards of its items that have no row.
  const cardPlaces = useMemo<ReadonlyMap<string, string>>(() => {
    const places = new Map<string, string>();
    if (cardItemKeys.size === 0) return places;
    for (const { stageId, headingKey, rootKey, folded, rows } of stages) {
      if (headingKey && cardItemKeys.has(headingKey) && !places.has(headingKey)
        && !nodeById.get(headingKey)?.archived) {
        places.set(headingKey, `${stageId}|${HEADING}`);
      }
      for (const row of rows) {
        const item = cardItemOf(row);
        if (!item || item.archived || !cardItemKeys.has(item.key)) continue;
        if (row.kind === 'member' || !places.has(item.key)) {
          places.set(item.key, `${stageId}|${folded ? HEADING : row.id}`);
        }
      }
      if (rootKey && cardItemKeys.has(rootKey) && !places.has(rootKey)) places.set(rootKey, `${stageId}|${HEADING}`);
    }
    return places;
  }, [cardItemKeys, nodeById, stages]);

  // The one row or heading that shows each collaborator's icon.
  const iconPlaces = useMemo(() => {
    const headingByItemKey = new Map<string, string>();
    if (projection.scoped) {
      headingByItemKey.set(projection.scoped.key, orientPlace.heading(projection.scoped.key));
    } else {
      for (const stream of projection.streams) {
        const isShown = !showRoster
          || (visibleStreams.includes(stream) && !collapsedGroups.has(stream.recency));
        headingByItemKey.set(
          stream.anchorKey,
          isShown ? orientPlace.heading(stream.anchorKey) : orientPlace.group(stream.recency),
        );
      }
    }
    return placeOrientActivity({
      activity,
      nodes,
      stages: shownStages,
      headingByItemKey,
      sectionHeadingOf: (key) => {
        const stream = projection.streams.find((s) => s.itemKeys.has(key));
        if (stream) return headingByItemKey.get(stream.anchorKey) ?? null;
        return showRoster && projection.hasBacklog ? orientPlace.group('backlog') : null;
      },
      isFilteredOut: projection.isFilteredOut,
    });
  }, [activity, nodes, shownStages, projection, showRoster, visibleStreams, collapsedGroups]);

  const iconsAt = (
    places: readonly string[],
    opts?: { showItemTitle?: boolean; stopClicks?: boolean },
  ): ReactNode => {
    const cursors = places.flatMap((place) => iconPlaces.get(place) ?? []);
    if (cursors.length === 0) return null;
    return <OrientIcons noggin={noggin} cursors={cursors} onOpenDetails={onOpenDetails} {...opts} />;
  };

  /** Whether this chat has worked on, or is now looking at, something in the stream. */
  const isConnectedTo = (stream: OrientStream): boolean => {
    if (!connectedCollaboratorId) return false;
    if (stream.actors.some((actor) => actor.identity.by === connectedCollaboratorId)) return true;
    const targetKey = activity?.get(connectedCollaboratorId)?.targetKey;
    return Boolean(targetKey && subtreeKeysByKey.get(stream.anchorKey)?.has(targetKey));
  };

  useLayoutEffect(() => {
    onInlineNotificationKeysChange?.(new Set(cardPlaces.keys()));
  }, [onInlineNotificationKeysChange, cardPlaces]);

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
      ? () => {
          if (addChildTarget.rowId === HEADING) setStreamOpen(addChildTarget.stageId, true);
          setPhantomChild({ stageId: addChildTarget.stageId, parentRowId: addChildTarget.rowId, parentKey: itemKey });
        }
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
        hoverTools={item.id !== selectedId}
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
    projection.backlog.waitingCount > 0 ? `${projection.backlog.waitingCount} waiting` : '',
    projection.backlog.pausedCount > 0 ? `${projection.backlog.pausedCount} paused` : '',
    projection.backlog.nextCount === 0
      && projection.backlog.waitingCount === 0
      && projection.backlog.pausedCount === 0
      && projection.backlog.recent.length > 0
      ? `${projection.backlog.recent.length} done`
      : '',
  ].filter(Boolean).join(' · ');

  const handleRosterKeyDown = (event: KeyboardEvent<HTMLDivElement>, currentId: string, itemId: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (openableIds.has(currentId)) toggleStream(currentId);
      else onSelect(itemId);
      return;
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (openableIds.has(currentId) && !effectiveOpenIds.has(currentId)) setStreamOpen(currentId, true);
      return;
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (effectiveOpenIds.has(currentId)) setStreamOpen(currentId, false);
      return;
    }
    const idx = navigableRosterIds.indexOf(currentId);
    if (idx < 0) return;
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
    stream,
    now,
    next,
    waiting,
    recent,
    paused,
  }: {
    stageId: string;
    scopeKey: string | null;
    stream: OrientStream | null;
    now: readonly OrientNowItem[];
    next: readonly OrientNextItem[];
    waiting: readonly OrientWaitingItem[];
    recent: readonly OrientRecentItem[];
    paused: readonly OrientPausedItem[];
  }) => {
    const showAllNow = expandedNowIds.has(stageId);
    const showAllNext = expandedNextIds.has(stageId);
    const showAllWaiting = expandedWaitingIds.has(stageId);
    const showAllRecent = expandedRecentIds.has(stageId);
    const showAllPaused = expandedPausedIds.has(stageId);

    const initialNow = shownFirst(now, INITIAL_NOW_LIMIT, (item) => cardItemKeys.has(item.key));
    const visibleNow = showAllNow ? now : initialNow;
    const hiddenNowCount = Math.max(0, now.length - visibleNow.length);

    const visibleNext = showAllNext ? next : next.slice(0, INITIAL_NEXT_LIMIT);
    const hiddenNextCount = Math.max(0, next.length - visibleNext.length);

    const visibleWaiting = showAllWaiting ? waiting : waiting.slice(0, INITIAL_WAITING_LIMIT);
    const hiddenWaitingCount = Math.max(0, waiting.length - visibleWaiting.length);

    const visibleRecent = showAllRecent ? recent : recent.slice(0, INITIAL_RECENT_LIMIT);
    const hiddenRecentCount = Math.max(0, recent.length - visibleRecent.length);

    const visiblePaused = showAllPaused ? paused : paused.slice(0, INITIAL_PAUSED_LIMIT);
    const hiddenPausedCount = Math.max(0, paused.length - visiblePaused.length);

    const nowByKey = new Map<string, OrientNowItem>();
    for (const item of visibleNow) nowByKey.set(item.key, item);
    const nextByKey = new Map<string, OrientNextItem>();
    for (const item of visibleNext) nextByKey.set(item.key, item);
    const waitingByKey = new Map<string, OrientWaitingItem>();
    for (const item of visibleWaiting) waitingByKey.set(item.key, item);
    const recentByKey = new Map<string, OrientRecentItem>();
    for (const item of visibleRecent) recentByKey.set(item.key, item);
    const pausedByKey = new Map<string, OrientPausedItem>();
    for (const item of visiblePaused) pausedByKey.set(item.key, item);

    const collapsedRoles = collapsedRolesFor(collapsedRoleIds, stageId);
    const roleCounts: Record<OrientRole, number> = {
      now: now.length,
      next: next.length,
      waiting: waiting.length,
      recent: recent.length,
      paused: paused.length,
    };
    const hasMoreNow = now.length > initialNow.length && !collapsedRoles.has('now');
    const hasMoreNext = next.length > INITIAL_NEXT_LIMIT && !collapsedRoles.has('next');
    const hasMoreWaiting = waiting.length > INITIAL_WAITING_LIMIT && !collapsedRoles.has('waiting');
    const hasMoreRecent = recent.length > INITIAL_RECENT_LIMIT && !collapsedRoles.has('recent');
    const hasMorePaused = paused.length > INITIAL_PAUSED_LIMIT && !collapsedRoles.has('paused');

    const { rows = [], headingKey = null } = shownStages.find((s) => s.stageId === stageId) ?? {};
    const isOpen = !stream || effectiveOpenIds.has(stageId);
    const gutterRows: OrientGutterRow[] = [];
    if (stream) {
      const anchor = nodeById.get(stream.anchorId)!;
      gutterRows.push({
        id: HEADING, kind: 'member', item: toSliceItem(anchor), role: stream.role, gutterRole: stream.role,
        depth: 0, continues: [], isLastChild: true, hasChildren: rows[0]?.depth === 1,
        gapTop: false, rootSep: false,
      });
    }
    gutterRows.push(...rows);
    const itemIcons = (items: readonly { key: string }[]) => iconsAt(
      items.map((item) => orientPlace.item(stageId, item.key)),
      { showItemTitle: items.length > 1 },
    );

    const renderRoleLabel = (role: OrientRole) => {
      const groupId = roleGroupId(stageId, role);
      const isCollapsed = collapsedRoles.has(role);
      return (
        <div className={cn('noggin-orient-gutter-label', `is-${role}`)}>
          <button
            type="button"
            className="noggin-orient-gutter-toggle"
            aria-expanded={!isCollapsed}
            ref={(el) => {
              if (!el || refocusRoleIdRef.current !== groupId) return;
              refocusRoleIdRef.current = null;
              el.focus({ preventScroll: true });
            }}
            onClick={() => {
              refocusRoleIdRef.current = groupId;
              toggleExpandedId(setCollapsedRoleIds, groupId);
            }}
          >
            <Icon
              name={isCollapsed ? 'chevron-right' : 'chevron-down'}
              className="noggin-orient-gutter-chevron"
            />
            {ORIENT_ROLE_LABEL[role]}
          </button>
        </div>
      );
    };

    const isEmpty = [now, next, waiting, recent, paused].every((items) => items.length === 0);

    const cardsAt = (itemKey: string | null | undefined, rowId: string) => (
      itemKey && cardPlaces.get(itemKey) === `${stageId}|${rowId}`
        ? scopedNotifications.byItemKey.get(itemKey) ?? []
        : []
    );
    const renderCards = (
      item: { key: string; path: string } | null | undefined,
      rowId: string,
      rowKind: 'orient' | 'orient-heading' | 'orient-context',
      indentPx: number,
      otherKeys: readonly string[] = [],
    ) => {
      const cards = [item?.key, ...otherKeys].flatMap((key) => cardsAt(key, rowId));
      return item && cards.length > 0 && (
        <ItemCards
          className="noggin-orient-notifications"
          cards={cards}
          noggin={noggin}
          rowKind={rowKind}
          item={item}
          show={show}
          indentPx={indentPx}
          otherItemOf={(key) => (key === item.key ? null : nodeById.get(key) ?? null)}
          onJumpToItem={(key) => {
            setStreamOpen(stageId, true);
            onRevealInView(key, 'orient');
          }}
        />
      );
    };
    // A scoped view's own item has no row, so its cards have no title to line up with.
    const unplacedCards = stream ? [] : cardsAt(headingKey, HEADING);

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
                onCommit={orientActions.quickAdd}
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
          {unplacedCards.length > 0 && (
            <div className="noggin-orient-notifications">
              {unplacedCards.map((n) => <NotificationCard key={n.cardKey} notification={n} noggin={noggin} />)}
            </div>
          )}
          {gutterRows.length > 0 && (
            <div className="noggin-orient-gutter-list" role="list" aria-label={isOpen || !openableIds.has(stageId) ? 'Stream items' : 'Collapsed stream'}>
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

                if (row.kind === 'collapsed') {
                  const role = row.role!;
                  return (
                    <Fragment key={row.id}>
                      <div
                        role="listitem"
                        data-orient-role={role}
                        className={cn(
                          'noggin-orient-gutter-row',
                          'is-collapsed',
                          row.gapTop && 'has-gap-top',
                        )}
                      >
                        {renderRoleLabel(role)}
                        <div className="noggin-orient-gutter-cell">
                          <OrientTreeGuides
                            depth={row.depth}
                            continues={effectiveContinues}
                            isLastChild={false}
                            hasChildren={false}
                            railsOnly
                          />
                          <span className="noggin-orient-gutter-count" style={{ paddingLeft: rowIndentPx }}>
                            {roleCounts[role]}
                            {iconsAt([orientPlace.role(stageId, role)])}
                          </span>
                        </div>
                      </div>
                      {idx === phantomInsertAfterIdx && renderOrientPhantomRow()}
                    </Fragment>
                  );
                }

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
                              <ItemStateIcon
                                item={deepest}
                                state={deepest.state}
                                archived={deepest.archived}
                                size={11}
                                className={cn('noggin-state', deepest.archived ? 'archived' : deepest.state)}
                                aria-hidden="true"
                              />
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
                          {itemIcons(chain)}
                          {rowSelected && (
                            <ItemCardTools options={cardOptionsFor(deepest.id, deepest.key, { stageId, rowId: row.id })} />
                          )}
                        </div>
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
                                <ItemStateIcon
                                  item={seg}
                                  state={seg.state}
                                  archived={seg.archived}
                                  size={11}
                                  className={cn('noggin-state', seg.archived ? 'archived' : seg.state)}
                                  aria-hidden="true"
                                />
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
                        {itemIcons(chain)}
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
                          {renderCards(cardItemOf(row), row.id, 'orient-context', rowIndentPx)}
                        </div>
                      </div>
                      {idx === phantomInsertAfterIdx && renderOrientPhantomRow()}
                    </Fragment>
                  );
                }

                const item = row.item!;
                const header = row.id === HEADING ? stream : null;
                const connected = header && isConnectedTo(header);
                const role = row.role;
                const isSelected = selectedId === item.id;
                const isScoped = scopedKey === item.key;

                const nowMeta = role === 'now' ? nowByKey.get(item.key) : undefined;
                const nextMeta = role === 'next' ? nextByKey.get(item.key) : undefined;
                const waitingMeta = role === 'waiting' ? waitingByKey.get(item.key) : undefined;
                const recentMeta = role === 'recent' ? recentByKey.get(item.key) : undefined;
                const pausedMeta = role === 'paused' ? pausedByKey.get(item.key) : undefined;

                const streamAge = header && formatCompactAge(header.lastActivityAt, nowMs);
                const nowStaleAge = nowMeta?.stale && !header
                  ? formatCompactAge(nowMeta.lastActivityAt, nowMs)
                  : '';
                const recentAge = recentMeta ? formatCompactAge(recentMeta.timestampMs, nowMs) : '';
                const pausedAge = pausedMeta ? formatCompactAge(pausedMeta.lastActivityAt, nowMs) : '';
                const note = shownNoteOf(itemFor(noggin, item.key));

                const cardOptions = isSelected
                  ? cardOptionsFor(item.id, item.key, { stageId, rowId: row.id })
                  : null;
                const rowRight = (
                  <span className="noggin-slice-row-right">
                    {nextMeta && nextMeta.unblocks > 0 && (
                      <span className="noggin-orient-unblocks">unblocks {nextMeta.unblocks}</span>
                    )}
                    {waitingMeta && (
                      <span
                        className="noggin-orient-waiting-on"
                        title={`Waiting on ${waitingMeta.waitingOn.map((p) => `${p.path} ${p.title}`).join(', ')}`}
                      >
                        waiting on {waitingOnText(waitingMeta)}
                      </span>
                    )}
                    {nowStaleAge && <span className="noggin-orient-age-stale">{nowStaleAge}</span>}
                    {streamAge && (
                      <span
                        className={header.stale ? 'noggin-orient-age-stale' : 'noggin-orient-age'}
                        title={header.finished ? 'Finished' : 'Last activity in stream'}
                      >
                        {streamAge}
                      </span>
                    )}
                    {!header && recentAge && <span className="noggin-orient-age">{recentAge}</span>}
                    {pausedAge && (
                      <span className={pausedMeta?.stale ? 'noggin-orient-age-stale' : 'noggin-orient-age'}>
                        {pausedAge}
                      </span>
                    )}
                    {header ? iconsAt([orientPlace.heading(item.key)], { stopClicks: true }) : itemIcons([item])}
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
                      role && `is-role-${role}`,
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
                        <ItemStateIcon
                          item={item}
                          state={item.state}
                          archived={item.archived}
                          size={13}
                          className={cn('noggin-state', item.archived ? 'archived' : item.state)}
                          aria-hidden="true"
                        />
                        <OrientRowLabel item={item} show={show} />
                      </span>
                      <div className="noggin-orient-row-content">
                        <div className="noggin-slice-row-line">
                          <span className={cn('noggin-slice-row-left', 'noggin-item-title-anchor', cardOptions && 'noggin-card-line')}>
                            {cardOptions && <ItemCardTools options={cardOptions} />}
                            <span
                              className={cn(
                                header || role === 'now' ? 'noggin-slice-title-strong' : 'noggin-slice-title',
                                (role === 'waiting' || role === 'recent' || role === 'paused') && 'is-role-muted',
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
                        {note && <ItemNote note={note} />}
                      </div>
                    </div>
                  </div>
                );

                const memberRow = (
                    <div
                      role={header ? undefined : 'listitem'}
                      data-orient-role={role}
                      className={cn(
                        'noggin-orient-gutter-row',
                        header && 'noggin-orient-roster-row',
                        header && !showRoster && 'noggin-orient-solo-header',
                        header && isOpen && 'is-open',
                        row.gapTop && 'has-gap-top',
                        row.rootSep && 'has-root-sep',
                      )}
                    >
                      {header && (
                        <div
                          ref={(el) => {
                            if (el) rosterRowRefs.current.set(stageId, el);
                            else rosterRowRefs.current.delete(stageId);
                          }}
                          role={showRoster ? 'option' : 'button'}
                          aria-label={header.title}
                          tabIndex={!showRoster || effectiveFocusedRosterId === stageId ? 0 : -1}
                          aria-selected={showRoster ? isSelected : undefined}
                          aria-expanded={openableIds.has(stageId) ? isOpen : undefined}
                          className="noggin-orient-roster-icon"
                          data-connected={connected || undefined}
                          onClick={() => {
                            setFocusedRosterId(stageId);
                            onSelect(item.id);
                          }}
                          onDoubleClick={() => onOpenDetails?.(item.id)}
                          onKeyDown={(e) => handleRosterKeyDown(e, stageId, item.id)}
                        >
                          {openableIds.has(stageId) && (
                            <span
                              className="noggin-orient-roster-arrow"
                              title={isOpen ? 'Collapse' : 'Expand'}
                              aria-hidden="true"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleStream(stageId);
                              }}
                              onDoubleClick={(e) => e.stopPropagation()}
                            >
                              <Icon name={isOpen ? 'chevron-down' : 'chevron-right'} />
                            </span>
                          )}
                          <span className="noggin-orient-roster-wave">
                            <StreamIcon />
                            {connected && <ConnectedPlugBadge />}
                          </span>
                        </div>
                      )}
                      {header ? (
                        <div className={cn('noggin-orient-gutter-label', role && `is-${role}`)}>
                          {role && ORIENT_ROLE_LABEL[role]}
                        </div>
                      ) : row.gutterRole
                        ? renderRoleLabel(row.gutterRole)
                        : <div className="noggin-orient-gutter-label" aria-hidden="true" />}
                      <div className="noggin-orient-gutter-cell">
                        <OrientTreeGuides
                          depth={row.depth}
                          continues={effectiveContinues}
                          isLastChild={effectiveIsLastChild}
                          hasChildren={effectiveHasChildren}
                        />
                        {header ? memberEl : wrapItemMenu(item, memberEl, { stageId, rowId: row.id })}
                        {!header && renderCards(item, row.id, 'orient', rowIndentPx)}
                      </div>
                    </div>
                );
                const headingCards = header && renderCards(
                  item,
                  row.id,
                  'orient-heading',
                  rowIndentPx,
                  [...cardPlaces.keys()].filter((key) => key !== item.key),
                );
                return (
                  <Fragment key={row.id}>
                    {header ? (
                      <div role="listitem" className="noggin-orient-stream-heading">
                        {/* The whole band is one target, so its tools and right-click are too. */}
                        {wrapItemMenu(item, memberRow, { stageId, rowId: row.id })}
                        {headingCards && (
                          <div className="noggin-orient-gutter-row">
                            <div className="noggin-orient-gutter-label" aria-hidden="true" />
                            <div className="noggin-orient-gutter-cell">
                              <OrientTreeGuides
                                depth={row.depth}
                                continues={effectiveContinues}
                                isLastChild={effectiveIsLastChild}
                                hasChildren={effectiveHasChildren}
                                railsOnly
                              />
                              {headingCards}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : memberRow}
                    {idx === phantomInsertAfterIdx && renderOrientPhantomRow()}
                  </Fragment>
                );
              })}
            </div>
          )}

          {isOpen && (hasMoreNow || hasMoreNext || hasMoreWaiting || hasMorePaused || recent.length > 0) && (
            <div className="noggin-orient-stage-footer">
              <div className="noggin-orient-stage-footer-more">
                {hasMoreNow && (
                  <button
                    type="button"
                    className="noggin-orient-more"
                    onClick={() => toggleExpandedId(setExpandedNowIds, stageId)}
                  >
                    {showAllNow ? 'Fewer active' : `+${hiddenNowCount} more active`}
                  </button>
                )}
                {hasMoreNext && (
                  <button
                    type="button"
                    className="noggin-orient-more"
                    onClick={() => toggleExpandedId(setExpandedNextIds, stageId)}
                  >
                    {showAllNext ? 'Fewer next' : `+${hiddenNextCount} more next`}
                  </button>
                )}
                {hasMoreWaiting && (
                  <button
                    type="button"
                    className="noggin-orient-more"
                    onClick={() => toggleExpandedId(setExpandedWaitingIds, stageId)}
                  >
                    {showAllWaiting ? 'Fewer waiting' : `+${hiddenWaitingCount} more waiting`}
                  </button>
                )}
                {hasMoreRecent && (
                  <button
                    type="button"
                    className="noggin-orient-more"
                    onClick={() => toggleExpandedId(setExpandedRecentIds, stageId)}
                  >
                    {showAllRecent ? 'Fewer done' : `+${hiddenRecentCount} more done`}
                  </button>
                )}
                {hasMorePaused && (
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
            <EmptyView
              noggin={noggin}
              nodes={nodes}
              collaborator={collaborator}
              search={search}
              hiddenStates={hiddenStates}
              itemFilter={projection.scoped && { key: projection.scoped.key, onClear: () => setScopedKey(null) }}
              filterActions={filterActions}
            />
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
              {iconsAt([orientPlace.heading(projection.scoped.key)])}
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
            aria-label="Streams"
            onScroll={(event) => {
              getNogginViewStates(noggin, fileKey).orient.rosterScrollTop = event.currentTarget.scrollTop;
            }}
          >
            {visibleStreamGroups.map((group) => {
              const isGroupOpen = !collapsedGroups.has(group.recency);
              const isEmptyGroup = group.totalCount === 0;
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
                    {iconsAt([orientPlace.group(group.recency)], { stopClicks: true })}
                  </button>
                  {isGroupOpen && (
                    <div id={contentId} className="noggin-orient-group-content">
                      {isEmptyGroup && (
                        <div className="noggin-orient-group-empty">No active streams today</div>
                      )}
                      {group.streams.map((stream) => {
                        const isOpen = effectiveOpenIds.has(stream.id);
                        return (
                          <div
                            key={stream.id}
                            className={cn('noggin-orient-accordion-item', isOpen && 'is-open')}
                          >
                            {renderStage({
                              stageId: stream.id,
                              scopeKey: stream.anchorKey,
                              stream,
                              now: stream.now,
                              next: stream.next,
                              waiting: stream.waiting,
                              recent: stream.recent,
                              paused: stream.paused,
                            })}
                          </div>
                        );
                      })}
                      {group.hasMore && (
                        <div className="noggin-orient-roster-more-row">
                          <button
                            type="button"
                            className="noggin-orient-more noggin-orient-roster-more"
                            onClick={() => toggleExpandedId(setShowAllGroups, group.recency)}
                          >
                            {showAllGroups.has(group.recency)
                              ? 'Show fewer'
                              : `+${group.totalCount - group.streams.length} more`}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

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
                    onClick={() => setBacklogOpenChoice(!backlogOpen)}
                  >
                    <Icon
                      name={backlogOpen ? 'chevron-down' : 'chevron-right'}
                      className="noggin-orient-group-chevron"
                    />
                    <span id={backlogHeadingId} className="noggin-orient-group-label">Other &amp; backlog</span>
                    {backlogSummary && (
                      <span className="noggin-orient-group-count">{backlogSummary}</span>
                    )}
                    {iconsAt([orientPlace.group('backlog')], { stopClicks: true })}
                  </button>
                  {backlogOpen && (
                    <div id={backlogContentId} className="noggin-orient-group-content is-backlog-content">
                      {renderStage({
                        stageId: BACKLOG_STREAM_ID,
                        scopeKey: null,
                        stream: null,
                        now: [],
                        next: projection.backlog.next,
                        waiting: projection.backlog.waiting,
                        recent: projection.backlog.recent,
                        paused: projection.backlog.paused,
                      })}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        ) : renderStage(standaloneStageInput)}
      </div>
      {usingHostMenu && hostMenuEntries && menuState && renderContextMenu?.({
        position: menuState.position,
        entries: hostMenuEntries,
        onClose: closeMenu,
      })}
    </div>
  );
}

