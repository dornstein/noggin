// Collaborators bar: lists everyone recorded in the noggin's `collaborators`
// list as wrapping chips with their permanently assigned icon and color, and
// last-activity details in the tooltip. Sits above the tree view inside the
// noggin pane.

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { Collaborator, Noggin } from '@noggin/engine';
import { cn } from './cn';
import { Icon } from './Icon';
import { CollaboratorAvatar } from './internal/CollaboratorAvatar';
import { CollaboratorChip } from './internal/CollaboratorChip';
import { CollaboratorHoverCard } from './internal/CollaboratorHoverCard';
import { NotificationCard } from './internal/NotificationCard';
import { isPointAimingAtRect, type Point2D, type SafeTriangleSide } from './internal/hoverSafeTriangle';
import {
  AGENT_COLOR_COUNT,
  collaboratorColor,
  collaboratorDisplayName,
  collaboratorIcon,
  effectiveLastSeenAt,
  effectiveNextPresenceChangeMs,
  effectivePresenceOf,
  type ItemActivity,
  type LiveCollaboratorPresenceMap,
  type PresenceLevel,
} from './activity';
import { useCollaboratorPresence } from './collaboratorPresence';
import { useArchiveSession } from './internal/ArchiveSession';
import { useNotificationsForNoggin, type NogginStatusCard } from './NogginNotificationsProvider';
import { projectTree } from './treeOps';
import type { NogginNode } from './types';

/** @public Props for {@link NogginCollaborators}. */
export interface NogginCollaboratorsProps {
  /** Live noggin whose persisted `collaborators` list to display. */
  noggin: Noggin | null;
  /** Optional live row activity, used to keep currently active agents fresh. */
  activity?: ItemActivity;
  /** Show only collaborator icons with presence badges (no name labels). */
  iconsOnly?: boolean;
  /**
   * Fine-grained label visibility mode (used by the responsive toolbar tab):
   * `'all'` shows every label, `'selected'` shows labels only on selected filter
   * chips, and `'none'` hides all labels. Overrides `iconsOnly` when provided.
   */
  labelMode?: 'all' | 'selected' | 'none';
  /** Optional pixel max-width applied to visible collaborator name labels. */
  maxLabelWidth?: number | null;
  /** Layout variant: `'bar'` (default standalone strip) or `'tab'` (inline tree toolbar tab). */
  variant?: 'bar' | 'tab';
  /** Preferred side for collaborator hover cards and the inactive overflow menu (defaults to `'bottom'`). */
  popoverSide?: 'top' | 'bottom';
  /** Collaborator IDs currently selected as active view filters (empty = show all). */
  selectedIds?: ReadonlySet<string>;
  /** Called when the user clicks a collaborator chip to toggle filtering by that collaborator. */
  onToggleCollaborator?: (id: string) => void;
  /** Called when the user archives a collaborator from the hover popover or overflow menu. */
  onArchiveCollaborator?: (id: string) => void;
  /** Called when the user clicks an item activity row inside a collaborator hover popover. */
  onSelectItem?: (itemKey: string) => void;
  /**
   * Item keys whose item-linked notifications are currently represented in the
   * active view (either rendered inline on a visible row or rolled up into a
   * collapsed-ancestor superscript badge). Any item-linked notification whose
   * `itemKey` is absent from this set (filtered out, Pulse, Markdown, or
   * deleted item) surfaces here in the elevated notification tray.
   */
  inlineNotificationItemKeys?: ReadonlySet<string>;
  /** Called when the user clicks an elevated item-linked notification's item badge to reveal it. */
  onJumpToNotificationItem?: (itemKey: string) => void;
  /** Extra class on the root element. */
  className?: string;
}

const PRESENCE_RANK: Record<PresenceLevel, number> = {
  active: 0,
  recent: 1,
  idle: 2,
  inactive: 3,
};

export interface RankedCollaborator {
  readonly collaborator: Collaborator;
  readonly presence: PresenceLevel;
}

/**
 * Partition collaborators into inline chips and overflow (inactive) entries.
 * Active, recent, and idle collaborators always stay inline, along with any
 * inactive collaborator currently selected as an active filter.
 */
export function partitionCollaborators(
  collaborators: readonly Collaborator[],
  activity: ItemActivity | undefined,
  selectedIds: ReadonlySet<string> | undefined,
  now: number,
  livePresence?: LiveCollaboratorPresenceMap,
  pinnedIds?: ReadonlySet<string>,
): {
  inline: RankedCollaborator[];
  overflow: RankedCollaborator[];
} {
  const liveByAgent = new Map<string, PresenceLevel>();
  if (activity) {
    for (const row of activity.values()) {
      const prev = liveByAgent.get(row.by);
      if (!prev || PRESENCE_RANK[row.phase] < PRESENCE_RANK[prev]) {
        liveByAgent.set(row.by, row.phase);
      }
    }
  }

  const inline: RankedCollaborator[] = [];
  const overflow: RankedCollaborator[] = [];
  for (const collaborator of collaborators) {
    if (collaborator.archived) continue;
    const live = livePresence?.get(collaborator.id);
    const fromStamp = effectivePresenceOf(collaborator.lastSeenAt, live, now);
    const fromLive = liveByAgent.get(collaborator.id);
    const presence: PresenceLevel = fromLive && PRESENCE_RANK[fromLive] < PRESENCE_RANK[fromStamp]
      ? fromLive
      : fromStamp;

    if (presence !== 'inactive' || selectedIds?.has(collaborator.id) || pinnedIds?.has(collaborator.id)) {
      inline.push({ collaborator, presence });
    } else {
      overflow.push({ collaborator, presence });
    }
  }

  overflow.sort((a, b) => {
    const aLast = effectiveLastSeenAt(a.collaborator.lastSeenAt, livePresence?.get(a.collaborator.id));
    const bLast = effectiveLastSeenAt(b.collaborator.lastSeenAt, livePresence?.get(b.collaborator.id));
    const ta = aLast ? Date.parse(aLast) : 0;
    const tb = bLast ? Date.parse(bLast) : 0;
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });

  return { inline, overflow };
}

export type CollaboratorGroupKind = 'people' | 'agents';

export const COLLABORATOR_GROUPS: readonly { readonly kind: CollaboratorGroupKind; readonly label: string }[] = [
  { kind: 'people', label: 'People' },
  { kind: 'agents', label: 'Agents' },
];

export function collaboratorGroupOf(id: string): CollaboratorGroupKind {
  if (id === 'agent' || id.startsWith('agent:')) return 'agents';
  return 'people';
}

function formatInactiveAge(lastSeenAt: string, now: number): string {
  const ms = Date.parse(lastSeenAt);
  if (!Number.isFinite(ms)) return '';
  const diffMin = Math.max(1, Math.floor((now - ms) / 60_000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 14) return `${diffDay}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * @public
 * Shows active, recent, idle, and selected collaborators recorded in
 * `noggin.collaborators` as chips with Teams-style presence overlays derived
 * from `lastSeenAt` and rich hover cards, tucking unselected inactive
 * collaborators into a `+N inactive` overflow menu at the end of the strip.
 * Hidden when the list is empty.
 */
export function NogginCollaborators({
  noggin,
  activity,
  iconsOnly = false,
  labelMode,
  maxLabelWidth = null,
  variant = 'bar',
  popoverSide = 'bottom',
  selectedIds,
  onToggleCollaborator,
  onArchiveCollaborator,
  onSelectItem,
  inlineNotificationItemKeys,
  onJumpToNotificationItem,
  className,
}: NogginCollaboratorsProps) {
  const [collaborators, setCollaborators] = useState<readonly Collaborator[]>(
    () => noggin?.collaborators ?? [],
  );
  const [docRev, setDocRev] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [activeOverflowCardId, setActiveOverflowCardId] = useState<string | null>(null);
  const [overflowCardSide, setOverflowCardSide] = useState<'left' | 'right' | 'bottom'>('left');
  const overflowMenuRef = useRef<HTMLDivElement | null>(null);
  const activeCardElRef = useRef<HTMLDivElement | null>(null);
  const aimOriginRef = useRef<Point2D | null>(null);
  const lastMenuPointerRef = useRef<Point2D | null>(null);
  const pendingHoverRowIdRef = useRef<string | null>(null);
  const pointerInCardRef = useRef(false);
  const aimBreakTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAimBreakTimer = () => {
    if (aimBreakTimerRef.current !== null) {
      clearTimeout(aimBreakTimerRef.current);
      aimBreakTimerRef.current = null;
    }
  };

  const resetOverflowAim = () => {
    clearAimBreakTimer();
    aimOriginRef.current = null;
    lastMenuPointerRef.current = null;
    pendingHoverRowIdRef.current = null;
    pointerInCardRef.current = false;
  };

  useEffect(() => clearAimBreakTimer, []);

  const isAimingAtActiveCard = (pt?: Point2D): boolean => {
    if (!activeOverflowCardId) return false;
    if (pointerInCardRef.current) return true;
    const cardEl = activeCardElRef.current;
    const origin = aimOriginRef.current;
    const point = pt ?? lastMenuPointerRef.current;
    if (!cardEl || !origin || !point) return false;
    const rect = cardEl.getBoundingClientRect();
    const attrSide = cardEl.getAttribute('data-side');
    const side: SafeTriangleSide = attrSide === 'left' || attrSide === 'right' || attrSide === 'top' || attrSide === 'bottom'
      ? attrSide
      : overflowCardSide;
    return isPointAimingAtRect(point, origin, rect, side);
  };

  const scheduleAimBreak = () => {
    clearAimBreakTimer();
    aimBreakTimerRef.current = setTimeout(() => {
      aimBreakTimerRef.current = null;
      if (pointerInCardRef.current) return;
      const nextRowId = pendingHoverRowIdRef.current;
      aimOriginRef.current = null;
      pendingHoverRowIdRef.current = null;
      setActiveOverflowCardId(nextRowId ?? null);
    }, 350);
  };

  const pickOverflowCardSide = () => {
    const rect = overflowMenuRef.current?.getBoundingClientRect();
    if (!rect || typeof window === 'undefined' || window.innerWidth <= 0) {
      setOverflowCardSide('left');
      return;
    }
    const spaceLeft = rect.left - 16;
    const spaceRight = window.innerWidth - rect.right - 16;
    if (spaceLeft >= 240) setOverflowCardSide('left');
    else if (spaceRight >= 240) setOverflowCardSide('right');
    else setOverflowCardSide('bottom');
  };

  useEffect(() => {
    if (!noggin) {
      setCollaborators([]);
      return;
    }
    setCollaborators(noggin.collaborators ?? []);
    setDocRev((v) => v + 1);
    setNow(Date.now());
    const sub = noggin.onDidChange(() => {
      setCollaborators(noggin.collaborators ?? []);
      setDocRev((v) => v + 1);
      setNow(Date.now());
    });
    return () => sub.dispose();
  }, [noggin]);

  const livePresence = useCollaboratorPresence();
  const { archiveActionFor, restoreActionFor } = useArchiveSession();
  const scopedNotifications = useNotificationsForNoggin(noggin?.location);

  // Group noggin-level notifications — plus any item-linked notifications not
  // currently rendered inline by the active view (collapsed branches, filtered
  // items, Pulse, Markdown, or deleted/stranded items) — by collaborator so
  // each notifying collaborator elevates to the top of the bottom rail.
  const elevatedByCollabId = useMemo(() => {
    const map = new Map<string, NogginStatusCard[]>();
    for (const n of scopedNotifications.all) {
      if (n.itemKey && (!inlineNotificationItemKeys || inlineNotificationItemKeys.has(n.itemKey))) {
        continue;
      }
      const list = map.get(n.collaboratorId) ?? [];
      list.push(n);
      map.set(n.collaboratorId, list);
    }
    return map;
  }, [scopedNotifications.all, inlineNotificationItemKeys]);

  // Resolve outline path + title for any elevated item-linked notifications so
  // each card shows a jumpable item pill (or a muted "Deleted item" pill if stranded).
  const elevatedItemInfo = useMemo(() => {
    let needsLookup = false;
    for (const list of elevatedByCollabId.values()) {
      if (list.some((n) => Boolean(n.itemKey))) {
        needsLookup = true;
        break;
      }
    }
    const map = new Map<string, { readonly path: string; readonly title: string }>();
    if (!needsLookup || !noggin) return map;
    const visit = (nodes: readonly NogginNode[]) => {
      for (const node of nodes) {
        if (node.linkTo) continue;
        map.set(node.key, { path: node.path, title: node.title });
        if (node.children.length > 0) visit(node.children);
      }
    };
    visit(projectTree(noggin));
    return map;
    // `docRev` invalidates when item titles, paths, or deletions change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elevatedByCollabId, noggin, docRev]);

  const visibleCollaborators = useMemo(() => {
    const visible: Collaborator[] = [];
    for (const c of collaborators) {
      if (!c.archived) {
        visible.push(c);
      } else if (elevatedByCollabId.has(c.id)) {
        // Keep archived collaborators visible while they still own an active
        // elevated notification so the notification is never silently hidden.
        visible.push({ ...c, archived: false });
      }
    }
    if (scopedNotifications.byCollaboratorId.size === 0) return visible;
    const seen = new Set(visible.map((c) => c.id));
    for (const c of collaborators) {
      if (c.archived && !elevatedByCollabId.has(c.id)) seen.add(c.id);
    }
    const synthetic: Collaborator[] = [];
    for (const [cid, list] of scopedNotifications.byCollaboratorId) {
      if (seen.has(cid) || list.length === 0) continue;
      seen.add(cid);
      const latest = list[list.length - 1]!;
      let h = 0;
      for (let i = 0; i < cid.length; i += 1) h = (h * 31 + cid.charCodeAt(i)) | 0;
      synthetic.push({
        id: cid,
        ...(latest.collaboratorName ? { name: latest.collaboratorName } : {}),
        color: Math.abs(h) % AGENT_COLOR_COUNT,
        firstSeenAt: latest.createdAt,
        lastSeenAt: latest.updatedAt,
      });
    }
    return synthetic.length > 0 ? [...visible, ...synthetic] : visible;
  }, [collaborators, scopedNotifications.byCollaboratorId, elevatedByCollabId]);

  const notifyingCollabIds = useMemo(() => {
    if (scopedNotifications.byCollaboratorId.size === 0) return undefined;
    return new Set(scopedNotifications.byCollaboratorId.keys());
  }, [scopedNotifications.byCollaboratorId]);

  useEffect(() => {
    setNow(Date.now());
  }, [livePresence]);

  // Schedule a single timer for the earliest upcoming presence tier transition.
  useEffect(() => {
    let soonest: number | null = null;
    for (const c of visibleCollaborators) {
      const wait = effectiveNextPresenceChangeMs(c.lastSeenAt, livePresence.get(c.id), now);
      if (wait !== null && (soonest === null || wait < soonest)) soonest = wait;
    }
    if (soonest === null) return;
    const timer = setTimeout(() => setNow(Date.now()), soonest);
    return () => clearTimeout(timer);
  }, [visibleCollaborators, livePresence, now]);

  const archivedRows = useMemo(() => {
    const rows: Array<{
      readonly id: string;
      readonly name: string;
      readonly color: number | null;
      readonly icon: string;
      readonly lastSeenAt: string;
    }> = [];
    for (const c of collaborators) {
      if (!c.archived) continue;
      rows.push({
        id: c.id,
        name: c.name || collaboratorDisplayName(c.id),
        color: c.color,
        icon: collaboratorIcon(c.id, c.icon),
        lastSeenAt: c.lastSeenAt,
      });
    }
    rows.sort((a, b) => {
      const ta = Date.parse(a.lastSeenAt);
      const tb = Date.parse(b.lastSeenAt);
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
    return rows;
  }, [collaborators]);

  const handleRestoreArchived = async (row: (typeof archivedRows)[number]) => {
    setRestoreError(null);
    setRestoringId(row.id);
    try {
      if (noggin && !noggin.readOnly) await restoreActionFor(noggin, row.id).run();
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : String(err));
    } finally {
      setRestoringId((cur) => (cur === row.id ? null : cur));
    }
  };

  if (visibleCollaborators.length === 0 && archivedRows.length === 0) return null;

  const { inline, overflow } = partitionCollaborators(
    visibleCollaborators,
    activity,
    selectedIds,
    now,
    livePresence,
    notifyingCollabIds,
  );
  const hasFilter = Boolean(selectedIds && selectedIds.size > 0);
  const interactive = Boolean(onToggleCollaborator);
  const effectiveLabelMode = labelMode ?? (iconsOnly ? 'none' : 'all');
  const allIconsOnly = effectiveLabelMode === 'none';
  const compactOverflow = allIconsOnly;
  const canArchivePersisted = Boolean(noggin && !noggin.readOnly);
  const hasArchived = archivedRows.length > 0;
  const showOverflowMenu = overflow.length > 0 || hasArchived;
  const overflowGroups = COLLABORATOR_GROUPS
    .map((group) => ({
      ...group,
      entries: overflow.filter(
        (entry) => collaboratorGroupOf(entry.collaborator.id) === group.kind,
      ),
      showArchivedSubmenu: group.kind === 'agents' && hasArchived,
    }))
    .filter((group) => group.entries.length > 0 || group.showArchivedSubmenu);

  const elevated: Array<RankedCollaborator & { readonly notifs: readonly NogginStatusCard[] }> = [];
  const regularInline: RankedCollaborator[] = [];
  for (const entry of inline) {
    const notifs = elevatedByCollabId.get(entry.collaborator.id);
    if (notifs && notifs.length > 0) {
      elevated.push({ ...entry, notifs });
    } else {
      regularInline.push(entry);
    }
  }
  const jumpToItem = onJumpToNotificationItem ?? onSelectItem;

  return (
    <section
      className={cn(
        'noggin-collaborators',
        variant === 'tab' && 'noggin-collaborators--tab',
        allIconsOnly && 'noggin-collaborators--icons-only',
        elevated.length > 0 && 'has-elevated-notifications',
        className,
      )}
      aria-label="Collaborators"
    >
      {elevated.length > 0 && (
        <div className="noggin-collab-elevated-list" role="region" aria-label="Noggin notifications">
          {elevated.map(({ collaborator: c, presence, notifs }) => {
            const displayName = c.name || collaboratorDisplayName(c.id);
            const icon = collaboratorIcon(c.id, c.icon);
            const isSelected = Boolean(selectedIds?.has(c.id));
            const filterState = isSelected ? 'selected' : hasFilter ? 'dimmed' : undefined;
            return (
              <div key={c.id} className="noggin-collab-elevated-group" data-presence={presence}>
                <div className="noggin-collab-elevated-actor">
                  <CollaboratorHoverCard
                    noggin={noggin}
                    by={c.id}
                    name={displayName}
                    icon={icon}
                    color={c.color}
                    presence={presence}
                    scope={{ kind: 'all' }}
                    side={popoverSide}
                    onSelectItem={onSelectItem}
                    onArchiveCollaborator={onArchiveCollaborator}
                  >
                    <CollaboratorChip
                      as={interactive ? 'button' : 'span'}
                      className="noggin-collaborator-row"
                      size={variant === 'tab' ? 'compact' : 'default'}
                      by={c.id}
                      name={displayName}
                      icon={icon}
                      color={c.color}
                      presence={presence}
                      showPresence
                      showName
                      maxLabelWidth={null}
                      filterState={filterState}
                      data-collaborator-tab-id={c.id}
                      aria-pressed={interactive ? isSelected : undefined}
                      onClick={interactive ? () => onToggleCollaborator!(c.id) : undefined}
                    />
                  </CollaboratorHoverCard>
                </div>
                <div className="noggin-collab-elevated-notifs">
                  {notifs.map((n) => {
                    const itemInfo = n.itemKey ? elevatedItemInfo.get(n.itemKey) : undefined;
                    const itemBadge = n.itemKey
                      ? (itemInfo
                          ? [itemInfo.path, itemInfo.title || '(untitled)'].filter(Boolean).join(' ')
                          : 'Deleted item')
                      : undefined;
                    const itemBadgeTitle = n.itemKey
                      ? (itemInfo ? `Jump to ${itemBadge}` : 'This item no longer exists in the noggin')
                      : undefined;
                    return (
                      <NotificationCard
                        key={n.cardKey}
                        notification={n}
                        noggin={noggin}
                        placement="item"
                        hideActor
                        itemBadge={itemBadge}
                        itemBadgeTitle={itemBadgeTitle}
                        onJumpToItem={itemInfo ? jumpToItem : undefined}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {(regularInline.length > 0 || showOverflowMenu) && (
      <ul className="noggin-collaborators-list">
        {regularInline.map(({ collaborator: c, presence }) => {
          const displayName = c.name || collaboratorDisplayName(c.id);
          const icon = collaboratorIcon(c.id, c.icon);
          const isSelected = Boolean(selectedIds?.has(c.id));
          const filterState = isSelected ? 'selected' : hasFilter ? 'dimmed' : undefined;
          const showChipName = effectiveLabelMode === 'all'
            || (effectiveLabelMode === 'selected' && isSelected);
          return (
            <li
              key={c.id}
              className="noggin-collaborator-item"
              data-presence={presence}
            >
              <CollaboratorHoverCard
                noggin={noggin}
                by={c.id}
                name={displayName}
                icon={icon}
                color={c.color}
                presence={presence}
                scope={{ kind: 'all' }}
                side={popoverSide}
                onSelectItem={onSelectItem}
                onArchiveCollaborator={onArchiveCollaborator}
              >
                <CollaboratorChip
                  as={interactive ? 'button' : 'span'}
                  className="noggin-collaborator-row"
                  size={variant === 'tab' ? 'compact' : 'default'}
                  by={c.id}
                  name={displayName}
                  icon={icon}
                  color={c.color}
                  presence={presence}
                  showPresence
                  showName={showChipName}
                  maxLabelWidth={showChipName ? maxLabelWidth : null}
                  filterState={filterState}
                  data-collaborator-tab-id={c.id}
                  aria-pressed={interactive ? isSelected : undefined}
                  onClick={interactive ? () => onToggleCollaborator!(c.id) : undefined}
                />
              </CollaboratorHoverCard>
            </li>
          );
        })}
        {showOverflowMenu && (
          <li className="noggin-collaborator-item noggin-collaborator-overflow-item" data-presence="inactive">
            <DropdownMenu.Root
              modal={false}
              open={overflowOpen}
              onOpenChange={(next) => {
                setOverflowOpen(next);
                if (!next) {
                  setRestoreError(null);
                  resetOverflowAim();
                  activeCardElRef.current = null;
                  setActiveOverflowCardId(null);
                }
              }}
            >
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className={cn(
                    'noggin-collaborator-overflow-btn',
                    variant === 'tab' && 'noggin-collaborator-overflow-btn--compact',
                  )}
                  data-collaborator-overflow="true"
                  aria-label={overflow.length > 0
                    ? `+${overflow.length} inactive`
                    : `${archivedRows.length} archived`}
                  title={overflow.length > 0
                    ? `${overflow.length} inactive collaborator${overflow.length === 1 ? '' : 's'}${hasArchived ? ` · ${archivedRows.length} archived` : ''}`
                    : `${archivedRows.length} archived collaborator${archivedRows.length === 1 ? '' : 's'}`}
                >
                  {overflow.length > 0 ? (
                    <span>{compactOverflow ? `+${overflow.length}` : `+${overflow.length} inactive`}</span>
                  ) : (
                    <>
                      <Icon name="archive" />
                      <span>{compactOverflow ? archivedRows.length : 'Archived'}</span>
                    </>
                  )}
                  <Icon
                    name={popoverSide === 'top' ? 'chevron-up' : 'chevron-down'}
                    className="noggin-collaborator-overflow-chevron"
                  />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  ref={overflowMenuRef}
                  className="ctx-menu noggin-collaborator-overflow-menu"
                  side={popoverSide}
                  align="end"
                  sideOffset={4}
                  collisionPadding={8}
                  onKeyDown={(event) => { event.stopPropagation(); }}
                  onPointerMove={(event) => {
                    const pt = { x: event.clientX, y: event.clientY };
                    lastMenuPointerRef.current = pt;
                    if (!activeOverflowCardId || !aimOriginRef.current || !pendingHoverRowIdRef.current) return;
                    if (isAimingAtActiveCard(pt)) {
                      scheduleAimBreak();
                    } else {
                      clearAimBreakTimer();
                      aimOriginRef.current = null;
                      pendingHoverRowIdRef.current = null;
                      setActiveOverflowCardId(null);
                    }
                  }}
                  onPointerDownOutside={(event) => {
                    const target = event.target as HTMLElement | null;
                    if (target?.closest?.('.noggin-collab-card, .noggin-collab-appearance-popover, .noggin-archived-collab-submenu')) {
                      event.preventDefault();
                    }
                  }}
                  onInteractOutside={(event) => {
                    const target = event.target as HTMLElement | null;
                    if (target?.closest?.('.noggin-collab-card, .noggin-collab-appearance-popover, .noggin-archived-collab-submenu')) {
                      event.preventDefault();
                    }
                  }}
                >
                  {overflowGroups.map((group, groupIndex) => (
                    <Fragment key={group.kind}>
                      {groupIndex > 0 && <DropdownMenu.Separator className="ctx-sep" />}
                      <DropdownMenu.Group>
                        <DropdownMenu.Label className="ctx-header">{group.label}</DropdownMenu.Label>
                        {group.entries.map(({ collaborator: c }) => {
                    const displayName = c.name || collaboratorDisplayName(c.id);
                    const icon = collaboratorIcon(c.id, c.icon);
                    const age = formatInactiveAge(c.lastSeenAt, now);
                    const archiveAction = canArchivePersisted ? archiveActionFor(noggin!, c.id) : null;
                    const isCardOpen = activeOverflowCardId === c.id;
                    return (
                      <CollaboratorHoverCard
                        key={c.id}
                        noggin={noggin}
                        by={c.id}
                        name={displayName}
                        icon={icon}
                        color={c.color}
                        presence="inactive"
                        scope={{ kind: 'all' }}
                        side={overflowCardSide}
                        align={overflowCardSide === 'bottom' ? 'end' : 'start'}
                        suppressBlurClose
                        contentRef={isCardOpen ? (el) => { activeCardElRef.current = el; } : undefined}
                        onContentPointerEnter={() => {
                          pointerInCardRef.current = true;
                          clearAimBreakTimer();
                          pendingHoverRowIdRef.current = null;
                        }}
                        onContentPointerLeave={() => {
                          pointerInCardRef.current = false;
                          aimOriginRef.current = null;
                        }}
                        open={isCardOpen}
                        onOpenChange={(next) => {
                          if (next) {
                            if (activeOverflowCardId && activeOverflowCardId !== c.id && isAimingAtActiveCard()) {
                              return;
                            }
                            pickOverflowCardSide();
                            clearAimBreakTimer();
                            pendingHoverRowIdRef.current = null;
                            if (lastMenuPointerRef.current) {
                              aimOriginRef.current = lastMenuPointerRef.current;
                            }
                            setActiveOverflowCardId(c.id);
                          } else {
                            if (activeOverflowCardId === c.id && isAimingAtActiveCard()) {
                              scheduleAimBreak();
                              return;
                            }
                            clearAimBreakTimer();
                            aimOriginRef.current = null;
                            pendingHoverRowIdRef.current = null;
                            pointerInCardRef.current = false;
                            setActiveOverflowCardId((prev) => (prev === c.id ? null : prev));
                          }
                        }}
                        onSelectItem={onSelectItem ? (itemKey) => {
                          onSelectItem(itemKey);
                          resetOverflowAim();
                          setActiveOverflowCardId(null);
                          setOverflowOpen(false);
                        } : undefined}
                        onArchiveCollaborator={onArchiveCollaborator}
                      >
                        <div
                          className="noggin-collab-overflow-row"
                          onPointerEnter={(event) => {
                            const pt = { x: event.clientX, y: event.clientY };
                            lastMenuPointerRef.current = pt;
                            pickOverflowCardSide();
                            if (activeOverflowCardId === c.id) {
                              aimOriginRef.current = pt;
                              pendingHoverRowIdRef.current = null;
                              clearAimBreakTimer();
                              return;
                            }
                            if (activeOverflowCardId) {
                              if (isAimingAtActiveCard(pt)) {
                                pendingHoverRowIdRef.current = c.id;
                                scheduleAimBreak();
                              } else {
                                clearAimBreakTimer();
                                aimOriginRef.current = null;
                                pendingHoverRowIdRef.current = null;
                                setActiveOverflowCardId(null);
                              }
                            }
                          }}
                          onPointerMove={(event) => {
                            const pt = { x: event.clientX, y: event.clientY };
                            lastMenuPointerRef.current = pt;
                            if (activeOverflowCardId === c.id) {
                              aimOriginRef.current = pt;
                              pendingHoverRowIdRef.current = null;
                              clearAimBreakTimer();
                            }
                          }}
                        >
                          <DropdownMenu.Item
                            className="ctx-item noggin-collab-overflow-item"
                            disabled={!interactive}
                            onSelect={() => {
                              setActiveOverflowCardId(null);
                              onToggleCollaborator?.(c.id);
                            }}
                          >
                            <CollaboratorAvatar
                              by={c.id}
                              icon={icon}
                              color={c.color}
                              presence="inactive"
                              className="noggin-collaborator-avatar"
                            />
                            <span className="noggin-collab-overflow-name">{displayName}</span>
                            {age && <span className="noggin-collab-overflow-age">{age}</span>}
                          </DropdownMenu.Item>
                          {archiveAction && (
                            <button
                              type="button"
                              className="noggin-collab-overflow-archive"
                              aria-label={`Archive ${displayName}`}
                              title={archiveAction.disabledReason ?? archiveAction.label}
                              disabled={Boolean(archiveAction.disabledReason)}
                              onClick={(event) => {
                                event.stopPropagation();
                                setActiveOverflowCardId((prev) => (prev === c.id ? null : prev));
                                void archiveAction.run();
                                onArchiveCollaborator?.(c.id);
                              }}
                            >
                              <Icon name="archive" />
                            </button>
                          )}
                        </div>
                      </CollaboratorHoverCard>
                    );
                  })}
                        {group.showArchivedSubmenu && (
                          <DropdownMenu.Sub>
                            <DropdownMenu.SubTrigger
                              className="ctx-item noggin-collab-archived-trigger"
                              onPointerEnter={() => {
                                clearAimBreakTimer();
                                aimOriginRef.current = null;
                                pendingHoverRowIdRef.current = null;
                                setActiveOverflowCardId(null);
                              }}
                            >
                              <span className="ctx-icon" aria-hidden="true">
                                <Icon name="archive" />
                              </span>
                              <span className="ctx-label">Archived</span>
                              <span className="noggin-collab-archived-count">{archivedRows.length}</span>
                              <Icon name="chevron-right" className="ctx-item-chev" />
                            </DropdownMenu.SubTrigger>
                            <DropdownMenu.Portal>
                              <DropdownMenu.SubContent
                                className="ctx-menu noggin-archived-collab-submenu"
                                sideOffset={4}
                                alignOffset={-4}
                                collisionPadding={8}
                                onKeyDown={(event) => { event.stopPropagation(); }}
                              >
                                <DropdownMenu.Label className="ctx-header">Archived collaborators</DropdownMenu.Label>
                                {restoreError && (
                                  <div className="noggin-archived-collab-error" role="alert">
                                    Could not restore: {restoreError}
                                  </div>
                                )}
                                <div className="noggin-archived-collab-list">
                                  {archivedRows.map((row) => {
                                    const restoreAction = canArchivePersisted ? restoreActionFor(noggin!, row.id) : null;
                                    const canRestore = Boolean(restoreAction && !restoreAction.disabledReason);
                                    const lastActive = formatInactiveAge(row.lastSeenAt, now);
                                    return (
                                      <DropdownMenu.Item
                                        key={row.id}
                                        className="ctx-item noggin-archived-collab-row"
                                        disabled={!canRestore || restoringId === row.id}
                                        aria-label={restoreAction ? `${restoreAction.label} ${row.name}` : row.name}
                                        title={restoreAction?.disabledReason}
                                        onSelect={(event) => {
                                          event.preventDefault();
                                          if (canRestore) void handleRestoreArchived(row);
                                        }}
                                      >
                                        <span
                                          className="noggin-settings-archived-icon"
                                          style={{ color: collaboratorColor(row.id, row.color) }}
                                          aria-hidden="true"
                                        >
                                          <Icon name={row.icon} />
                                        </span>
                                        <div className="noggin-settings-archived-info" title={row.id}>
                                          <span className="noggin-settings-archived-name">{row.name}</span>
                                          {lastActive && (
                                            <span className="noggin-settings-archived-meta">Last active {lastActive}</span>
                                          )}
                                        </div>
                                        {restoreAction && canRestore && (
                                          <span className="noggin-dialog-btn small noggin-archived-restore-pill" aria-hidden="true">
                                            {restoreAction.label}
                                          </span>
                                        )}
                                      </DropdownMenu.Item>
                                    );
                                  })}
                                </div>
                              </DropdownMenu.SubContent>
                            </DropdownMenu.Portal>
                          </DropdownMenu.Sub>
                        )}
                      </DropdownMenu.Group>
                    </Fragment>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </li>
        )}
      </ul>
      )}
    </section>
  );
}
