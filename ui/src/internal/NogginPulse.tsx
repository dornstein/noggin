// Pulse view ("Recent activity and changes"): groups persisted history into
// local calendar days, actor + time bursts (using standard collaborator badges),
// and same-item folded rows with 2-line expandable note previews and stream /
// link indicators.

import {
  useCallback,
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
import { cn } from '../cn';
import { WorkIndicator } from '../WorkIndicator';
import { itemSpot } from '../work.js';
import {
  collaboratorOf,
  presenceOf,
} from '../activity';
import { useCollaboratorPresence } from '../collaboratorPresence';
import { CollaboratorChip } from './CollaboratorChip';
import { CollaboratorHoverCard } from './CollaboratorHoverCard';
import { ItemCardTools, ItemContextCard, type ItemCardOptions } from './ItemCard';
import { ItemCards } from './ItemCards';
import { useNotificationsForNoggin } from '../NogginNotificationsProvider';
import { PhantomChildInput, scrollToPhantom, type AddPlace } from './QuickAddPill';
import { rowLabelText, type TreeRowLabel } from './TreeToolbar';
import type { TreeView } from './treeViews';
import { TimelineChangeMark } from './TimelineChangeMark';
import { buildItemCommands, isActionsReadOnly } from './itemCommands';
import { externalItemDragProps, type RowDragStartHandler } from './itemDrag';
import { nodeMatchesSearch, timelineChangeIsBy, type CollaboratorFilter } from './collaboratorFilter';
import { EmptyView, type FilterActions } from './EmptyView';
import { StreamIcon } from './StreamsHelp';
import { useStreamAnchorKeys } from './useStreamAnchorKeys';
import {
  formatPulseBurstTime,
  formatPulseBurstTooltip,
  formatPulseFoldedTooltip,
  projectPulseDays,
  type PulseFoldedItem,
  type TimelineChange,
} from './timelineView';
import { useCollaboratorNamer } from '../you';
import { useHeld } from './useHeld';
import { getNogginViewStates } from './viewStateStore';

const NOTE_EXPAND_THRESHOLD = 130;

export interface NogginPulseProps {
  noggin: Noggin;
  fileKey?: string;
  actions: NogginActions;
  nodes: readonly NogginNode[];
  recent: ReadonlyMap<string, TimelineChange>;
  show: TreeRowLabel;
  selectedId?: string | null;
  /** Shows only the changes this collaborator made. */
  collaborator?: CollaboratorFilter | null;
  search?: string;
  filterActions?: FilterActions;
  onSelect: (id: string) => void;
  onOpenDetails?: (id: string) => void;
  onRevealInView?: (id: string, view: TreeView) => void;
  /** Told which items' cards are shown here, so the rest go in the bottom bar. */
  onInlineNotificationKeysChange?: (keys: ReadonlySet<string>) => void;
  onRowDragStart?: RowDragStartHandler;
  skills?: readonly NogginSkillOption[];
  onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  onStartNewSession?: (target: NogginSkillItemTarget) => void | Promise<void>;
  renderContextMenu?: (props: TreeContextMenuRenderProps) => ReactNode;
  style?: CSSProperties;
}

export function NogginPulse({
  noggin,
  fileKey,
  actions,
  nodes,
  recent,
  show,
  selectedId,
  collaborator,
  search = '',
  filterActions,
  onSelect,
  onOpenDetails,
  onRevealInView,
  onInlineNotificationKeysChange,
  onRowDragStart,
  skills,
  onRunSkill,
  onStartNewSession,
  renderContextMenu,
  style,
}: NogginPulseProps) {
  const livePresence = useCollaboratorPresence();
  const nameOf = useCollaboratorNamer(noggin);
  const cardsByItemKey = useNotificationsForNoggin(noggin.location).byItemKey;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [expandedNotes, setExpandedNotes] = useState<ReadonlySet<string>>(() => new Set());
  const usingHostMenu = Boolean(renderContextMenu);
  const [menuState, setMenuState] = useState<{
    position: { x: number; y: number };
    itemKey: string;
    burstId: string;
  } | null>(null);
  const closeMenu = useCallback(() => setMenuState(null), []);

  // Restore saved scroll offset when returning to Pulse.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const saved = getNogginViewStates(noggin, fileKey).timeline.scrollTop;
    if (saved > 0) el.scrollTop = saved;
  }, [noggin, fileKey]);

  const homeByKey = useMemo(() => {
    const map = new Map<string, NogginNode>();
    const visit = (list: readonly NogginNode[]) => {
      for (const n of list) {
        if (n.linkTo) continue;
        map.set(n.key, n);
        visit(n.children);
      }
    };
    visit(nodes);
    return map;
  }, [nodes]);

  const streamAnchorKeys = useStreamAnchorKeys(noggin.location, nodes);

  const term = search.trim().toLowerCase();
  const hasSearch = term.length > 0;
  const collaboratorId = collaborator?.id ?? null;

  const filteredEvents = useMemo(() => {
    const out: Array<TimelineChange & { id: string }> = [];
    for (const [id, change] of recent.entries()) {
      if (collaboratorId && !timelineChangeIsBy(change, collaboratorId)) continue;
      const live = homeByKey.get(change.itemKey) ?? null;
      if (!live && !change.deletedItem) continue;
      if (hasSearch) {
        const matchesItem = live
          ? nodeMatchesSearch(live, term)
          : (change.itemTitle.toLowerCase().includes(term) || change.itemKey.toLowerCase().includes(term));
        const matchesNote = change.entry.kind === 'note' && change.text.toLowerCase().includes(term);
        if (!matchesItem && !matchesNote) continue;
      }
      out.push({ ...change, id });
    }
    return out;
  }, [recent, collaboratorId, homeByKey, hasSearch, term]);

  /** The item the user is typing in, and the row they added it from. */
  const [adding, setAdding] = useState<{ burstId: string; itemKey: string; place: AddPlace } | null>(null);

  useLayoutEffect(() => {
    setAdding(null);
  }, [fileKey, noggin]);

  const liveDays = useMemo(
    () => projectPulseDays(nodes, filteredEvents),
    [nodes, filteredEvents],
  );
  // Each change can regroup the rows.
  const days = useHeld(liveDays, JSON.stringify([fileKey, collaboratorId, term]), () => adding !== null);

  // An item can have a row in several groups. Its cards go on the newest only.
  const cardRowIds = useMemo<ReadonlyMap<string, string>>(() => {
    const rowIds = new Map<string, string>();
    if (cardsByItemKey.size === 0) return rowIds;
    for (const day of days) {
      for (const burst of day.bursts) {
        for (const item of burst.items) {
          if (item.node && cardsByItemKey.has(item.itemKey) && !rowIds.has(item.itemKey)) {
            rowIds.set(item.itemKey, item.id);
          }
        }
      }
    }
    return rowIds;
  }, [days, cardsByItemKey]);

  useLayoutEffect(() => {
    onInlineNotificationKeysChange?.(new Set(cardRowIds.keys()));
  }, [onInlineNotificationKeysChange, cardRowIds]);


  const toggleNoteExpanded = useCallback((noteId: string) => {
    setExpandedNotes((prev) => {
      const next = new Set(prev);
      if (next.has(noteId)) next.delete(noteId);
      else next.add(noteId);
      return next;
    });
  }, []);

  const cardOptionsFor = useCallback((itemKey: string, burstId: string): ItemCardOptions => ({
    actions,
    key: itemKey,
    ...(isActionsReadOnly(actions) ? {} : {
      onAddChild: () => setAdding({ burstId, itemKey, place: { parentKey: itemKey } }),
      onAddSibling: (place) => setAdding({ burstId, itemKey, place }),
    }),
    onOpenDetails: onOpenDetails ? () => onOpenDetails(itemKey) : undefined,
    reveal: onRevealInView
      ? { view: 'timeline', onReveal: (target) => onRevealInView(itemKey, target) }
      : undefined,
    itemSkills: skills,
    onRunSkill,
    onStartNewSession,
  }), [actions, onOpenDetails, onRevealInView, skills, onRunSkill, onStartNewSession]);

  const buildMenuEntries = useCallback((itemKey: string, burstId: string, onAfterClick: () => void): readonly TreeContextMenuEntry[] => (
    buildItemCommands({
      ...cardOptionsFor(itemKey, burstId),
      onCopyAsLink: actions.copiedReference.set,
      linkSourceKey: actions.copiedReference.get(),
      onAfterMenuClick: onAfterClick,
    }).menuEntries
  ), [actions, cardOptionsFor]);

  const hostMenuEntries = useMemo<readonly TreeContextMenuEntry[] | null>(() => {
    if (!menuState) return null;
    return buildMenuEntries(menuState.itemKey, menuState.burstId, closeMenu);
  }, [menuState, buildMenuEntries, closeMenu]);

  const openHostMenu = (e: MouseEvent, itemKey: string, burstId: string) => {
    e.preventDefault();
    onSelect(itemKey);
    setMenuState({ position: { x: e.clientX, y: e.clientY }, itemKey, burstId });
  };

  const handleRowKeyDown = (e: KeyboardEvent, item: PulseFoldedItem) => {
    if (!item.node) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if ((e.target as HTMLElement | null)?.closest('button, input, textarea')) return;
      e.preventDefault();
      onSelect(item.itemKey);
    }
  };

  const wrapItemMenu = (item: PulseFoldedItem, element: ReactElement<HTMLAttributes<HTMLElement>>, burstId: string): ReactElement => {
    if (!item.node || usingHostMenu) return element;
    return (
      <ItemContextCard
        key={item.id}
        options={cardOptionsFor(item.itemKey, burstId)}
        onOpen={() => onSelect(item.itemKey)}
        hoverTools={selectedId !== item.itemKey}
        toolsTabIndex={-1}
      >
        {element}
      </ItemContextCard>
    );
  };

  const isEmpty = days.length === 0;

  return (
    <div className="noggin-tree-body noggin-pulse-shell" style={style}>
      <div
        ref={scrollRef}
        className="noggin-pulse"
        role="region"
        aria-label="Pulse"
        onScroll={(event) => {
          getNogginViewStates(noggin, fileKey).timeline.scrollTop = event.currentTarget.scrollTop;
        }}
      >
        {isEmpty ? (
          <EmptyView
            noggin={noggin}
            nodes={nodes}
            collaborator={collaborator}
            search={search}
            lists="changes"
            filterActions={filterActions}
          />
        ) : (
          days.map((day) => (
            <section
              key={day.dayKey}
              className="noggin-pulse-day"
              aria-label={day.label}
              data-pulse-day={day.dayKey}
            >
              <h2 className="noggin-pulse-day-label">{day.label}</h2>
              {day.bursts.map((burst) => {
                const agent = burst.agent;
                const presence = agent ? presenceOf(noggin, agent.by, livePresence.get(agent.by)) : 'inactive';
                const chipName = agent
                  ? nameOf(agent.by, agent.name || collaboratorOf(noggin, agent.by)?.name)
                  : null;
                const burstTimeText = formatPulseBurstTime(burst);
                const burstTimeTitle = formatPulseBurstTooltip(burst);

                return (
                  <article key={burst.id} className="noggin-pulse-burst" data-pulse-burst={burst.id}>
                    <div className="noggin-pulse-burst-head">
                      <div className="noggin-pulse-burst-actor">
                        {agent && chipName ? (
                          <CollaboratorHoverCard
                            noggin={noggin}
                            by={agent.by}
                            name={chipName}
                            icon={agent.icon}
                            color={agent.color}
                            presence={presence}
                            scope={{ kind: 'all' }}
                            onSelectItem={onSelect}
                          >
                            <CollaboratorChip
                              className="noggin-timeline-agent"
                              size="compact"
                              showName
                              by={agent.by}
                              name={chipName}
                              noggin={noggin}
                              icon={agent.icon}
                              color={agent.color}
                              presence={presence}
                              data-changes-by={agent.by}
                            />
                          </CollaboratorHoverCard>
                        ) : (
                          <span className="noggin-pulse-unknown-actor">Unknown</span>
                        )}
                      </div>
                      <time
                        className="noggin-pulse-burst-time"
                        dateTime={burst.latestTimestamp}
                        title={burstTimeTitle}
                      >
                        {burstTimeText}
                      </time>
                    </div>

                    <ul className="noggin-pulse-rows" role="list">
                      {burst.items.map((item) => {
                        const isDeleted = !item.node;
                        const isSelected = !isDeleted && selectedId === item.itemKey;
                        const isStream = !isDeleted && streamAnchorKeys.has(item.itemKey);
                        const label = !isDeleted && show !== 'none' ? rowLabelText(item.node!, show) : '';
                        const markTitle = formatPulseFoldedTooltip(item);

                        const rowEl = (
                          <div
                            role="button"
                            tabIndex={isDeleted ? -1 : 0}
                            className={cn(
                              'noggin-row',
                              'noggin-pulse-row',
                              'noggin-item-row',
                              isSelected && 'selected has-card',
                              isDeleted && 'deleted',
                            )}
                            data-pulse-item={item.itemKey}
                            data-item-key={item.itemKey}
                            onClick={(e) => {
                              if (isDeleted) return;
                              if ((e.target as HTMLElement | null)?.closest('button, input, textarea')) return;
                              onSelect(item.itemKey);
                            }}
                            onDoubleClick={onOpenDetails && !isDeleted ? (e) => {
                              if ((e.target as HTMLElement | null)?.closest('button, input, textarea')) return;
                              onOpenDetails(item.itemKey);
                            } : undefined}
                            onKeyDown={(e) => handleRowKeyDown(e, item)}
                            onContextMenu={usingHostMenu && !isDeleted
                              ? (e) => openHostMenu(e, item.itemKey, burst.id)
                              : undefined}
                            {...externalItemDragProps(isDeleted ? null : item.node, onRowDragStart)}
                          >
                            <div className="noggin-pulse-row-layout">
                              <span className="noggin-pulse-leading">
                                <WorkIndicator spots={[itemSpot(item.itemKey)]} tabIndex={-1} className="noggin-pulse-mark">
                                  <span
                                    className="noggin-pulse-mark"
                                    title={markTitle}
                                    aria-label={item.primary.verbLabel}
                                  >
                                    <TimelineChangeMark kind={item.primary.kind} />
                                  </span>
                                </WorkIndicator>
                                {label && (
                                  <span className={cn('row-label', `row-label-${show}`)}>
                                    {label}
                                  </span>
                                )}
                                {isStream && (
                                  <StreamIcon className="stream-icon" />
                                )}
                              </span>
                              <div className="noggin-pulse-content">
                                <div className={cn('noggin-pulse-row-main', 'noggin-item-anchor', isSelected && 'noggin-card-line')}>
                                  {isSelected && <ItemCardTools options={cardOptionsFor(item.itemKey, burst.id)} tabIndex={-1} />}
                                  <span
                                    className={cn('title', 'noggin-pulse-title', isDeleted && 'deleted')}
                                    title={item.itemTitle || '(untitled)'}
                                  >
                                    {item.itemTitle || '(untitled)'}
                                  </span>
                                  {item.cue && (
                                    <span className="noggin-pulse-cue" title={item.primary.text}>
                                      {item.cue}
                                    </span>
                                  )}
                                  {isDeleted && actions.restore && !isActionsReadOnly(actions) && (
                                    <button
                                      type="button"
                                      className="noggin-timeline-restore-btn"
                                      title="Restore deleted item"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void actions.restore?.(item.itemKey);
                                      }}
                                    >
                                      Restore
                                    </button>
                                  )}
                                </div>

                                {item.notes.length > 0 && (
                                  <div className="noggin-pulse-notes">
                                    {item.notes.map((note) => {
                                      const isExpandable = note.text.length > NOTE_EXPAND_THRESHOLD || note.text.includes('\n');
                                      const isExpanded = expandedNotes.has(note.id);
                                      return (
                                        <div
                                          key={note.id}
                                          className={cn(
                                            'noggin-pulse-note',
                                            isExpandable && 'is-expandable',
                                            isExpanded && 'is-expanded',
                                          )}
                                        >
                                          <div className="noggin-pulse-note-text">{note.text}</div>
                                          {isExpandable && (
                                            <button
                                              type="button"
                                              className="noggin-pulse-note-toggle"
                                              aria-expanded={isExpanded}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                toggleNoteExpanded(note.id);
                                              }}
                                            >
                                              {isExpanded ? 'Show less' : 'Show more'}
                                            </button>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        );

                        const addingHere = adding?.burstId === burst.id && adding.itemKey === item.itemKey;
                        const addingRow = addingHere && (
                          <div
                            ref={scrollToPhantom}
                            className={cn('noggin-phantom-pulse-row', adding.place.parentKey && 'is-inside')}
                          >
                            <PhantomChildInput
                              {...adding.place}
                              onCommit={actions.quickAdd}
                              onCancel={() => setAdding(null)}
                            />
                          </div>
                        );
                        const addingAbove = addingHere && Boolean(adding.place.beforeKey);

                        return (
                          <li key={item.id} className="noggin-pulse-list-item">
                            {addingAbove && addingRow}
                            {wrapItemMenu(item, rowEl, burst.id)}
                            {item.node && cardRowIds.get(item.itemKey) === item.id && (
                              <ItemCards
                                className="noggin-pulse-notifications"
                                cards={cardsByItemKey.get(item.itemKey) ?? []}
                                noggin={noggin}
                                rowKind="pulse"
                                item={item.node}
                                show={show}
                                hasMarker={isStream}
                              />
                            )}
                            {!addingAbove && addingRow}
                          </li>
                        );
                      })}
                    </ul>
                  </article>
                );
              })}
            </section>
          ))
        )}
      </div>

      {usingHostMenu && hostMenuEntries && menuState && renderContextMenu?.({
        position: menuState.position,
        entries: hostMenuEntries,
        onClose: closeMenu,
      })}
    </div>
  );
}
