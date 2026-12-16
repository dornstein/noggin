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
} from '../activity';
import { useCollaboratorPresence } from '../collaboratorPresence';
import { CollaboratorChip } from './CollaboratorChip';
import { CollaboratorHoverCard } from './CollaboratorHoverCard';
import { ItemRowActions } from './ItemRowActions';
import { TreeRowContextMenu } from './TreeContextMenuView';
import { rowLabelText, type TreeRowLabel } from './TreeToolbar';
import { TimelineChangeMark } from './TimelineChangeMark';
import { buildItemCommands, isActionsReadOnly } from './itemCommands';
import { nodeMatchesSearch, timelineChangeMatchesCollaborators } from './collaboratorFilter';
import { activeStreamAnchorKeys } from './orientView';
import {
  formatPulseBurstTime,
  formatPulseBurstTooltip,
  formatPulseFoldedTooltip,
  projectPulseDays,
  type PulseFoldedItem,
  type TimelineChange,
} from './timelineView';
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
  selectedCollaborators?: ReadonlySet<string>;
  search?: string;
  onSelect: (id: string) => void;
  onOpenDetails?: (id: string) => void;
  onRevealInNatural?: (id: string) => void;
  skills?: readonly NogginSkillOption[];
  onRunSkill?: (skill: NogginSkillOption, target: NogginSkillItemTarget, mode?: NogginSkillRunMode) => void;
  workflowRuns?: readonly NogginWorkflowRun[];
  workflowActions?: NogginWorkflowActions;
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
  selectedCollaborators,
  search = '',
  onSelect,
  onOpenDetails,
  onRevealInNatural,
  skills,
  onRunSkill,
  workflowRuns,
  workflowActions,
  renderContextMenu,
  style,
}: NogginPulseProps) {
  const livePresence = useCollaboratorPresence();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [expandedNotes, setExpandedNotes] = useState<ReadonlySet<string>>(() => new Set());
  const usingHostMenu = Boolean(renderContextMenu);
  const [menuState, setMenuState] = useState<{
    position: { x: number; y: number };
    itemKey: string;
  } | null>(null);
  const closeMenu = useCallback(() => setMenuState(null), []);

  // Restore saved scroll offset when returning to Pulse.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const saved = getNogginViewStates(noggin, fileKey).timeline.scrollTop;
    if (saved > 0) el.scrollTop = saved;
  }, [noggin, fileKey]);

  const workflowRunsById = useMemo(() => {
    const map = new Map<string, NogginWorkflowRun>();
    for (const run of workflowRuns ?? []) map.set(run.collaboratorId, run);
    return map;
  }, [workflowRuns]);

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

  const streamAnchorKeys = useMemo(() => activeStreamAnchorKeys(nodes), [nodes]);

  const term = search.trim().toLowerCase();
  const hasSearch = term.length > 0;
  const hasCollaboratorFilter = Boolean(selectedCollaborators && selectedCollaborators.size > 0);

  const filteredEvents = useMemo(() => {
    const out: Array<TimelineChange & { id: string }> = [];
    for (const [id, change] of recent.entries()) {
      if (hasCollaboratorFilter && !timelineChangeMatchesCollaborators(change, selectedCollaborators!)) {
        continue;
      }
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
  }, [recent, hasCollaboratorFilter, selectedCollaborators, homeByKey, hasSearch, term]);

  const days = useMemo(
    () => projectPulseDays(nodes, filteredEvents),
    [nodes, filteredEvents],
  );

  const toggleNoteExpanded = useCallback((noteId: string) => {
    setExpandedNotes((prev) => {
      const next = new Set(prev);
      if (next.has(noteId)) next.delete(noteId);
      else next.add(noteId);
      return next;
    });
  }, []);

  const buildMenuEntries = useCallback((itemKey: string, onAfterClick: () => void): readonly TreeContextMenuEntry[] => (
    buildItemCommands({
      actions,
      key: itemKey,
      onOpenDetails: onOpenDetails ? () => onOpenDetails(itemKey) : undefined,
      onRevealInNatural: onRevealInNatural ? () => onRevealInNatural(itemKey) : undefined,
      onCopyAsLink: actions.copiedReference.set,
      linkSourceKey: actions.copiedReference.get(),
      itemSkills: skills,
      onRunSkill,
      onAfterMenuClick: onAfterClick,
    }).menuEntries
  ), [actions, onOpenDetails, onRevealInNatural, skills, onRunSkill]);

  const hostMenuEntries = useMemo<readonly TreeContextMenuEntry[] | null>(() => {
    if (!menuState) return null;
    return buildMenuEntries(menuState.itemKey, closeMenu);
  }, [menuState, buildMenuEntries, closeMenu]);

  const openHostMenu = (e: MouseEvent, itemKey: string) => {
    e.preventDefault();
    onSelect(itemKey);
    setMenuState({ position: { x: e.clientX, y: e.clientY }, itemKey });
  };

  const handleRowKeyDown = (e: KeyboardEvent, item: PulseFoldedItem) => {
    if (!item.node) return;
    if (e.key === 'Enter' || e.key === ' ') {
      if ((e.target as HTMLElement | null)?.closest('button, input, textarea')) return;
      e.preventDefault();
      onSelect(item.itemKey);
    }
  };

  const wrapItemMenu = (item: PulseFoldedItem, element: ReactElement): ReactElement => {
    if (!item.node || usingHostMenu) return element;
    return (
      <TreeRowContextMenu
        key={item.id}
        buildEntries={(onAfterClick) => buildMenuEntries(item.itemKey, onAfterClick)}
        onOpen={() => onSelect(item.itemKey)}
      >
        {element}
      </TreeRowContextMenu>
    );
  };

  const isEmpty = days.length === 0;
  const emptyMessage = hasSearch
    ? 'No items match this search.'
    : hasCollaboratorFilter
      ? 'No items match these filters.'
      : recent.size > 0
        ? 'No recent changes matching these filters.'
        : 'No recent changes.';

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
          <div className="noggin-timeline-empty" role="status">{emptyMessage}</div>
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
                const persisted = agent
                  ? noggin.collaborators?.find((c) => c.id === agent.by)
                  : undefined;
                const live = agent ? livePresence.get(agent.by) : undefined;
                const workflowRun = agent ? workflowRunsById.get(agent.by) : undefined;
                const presence = agent
                  ? effectivePresenceOf(agent.by, persisted?.lastSeenAt, live)
                  : 'inactive';
                const chipName = agent
                  ? (agent.name || collaboratorOf(noggin, agent.by)?.name || collaboratorDisplayName(agent.by))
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
                            workflowRun={workflowRun}
                            workflowActions={workflowActions}
                          >
                            <CollaboratorChip
                              className="noggin-timeline-agent"
                              size="compact"
                              showName
                              by={agent.by}
                              name={chipName}
                              icon={agent.icon}
                              color={agent.color}
                              presence={presence}
                              workflowStatus={workflowRun?.status}
                              workflowUnread={workflowRun?.unread}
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
                              isSelected && 'selected',
                              isDeleted && 'deleted',
                            )}
                            data-pulse-item={item.itemKey}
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
                              ? (e) => openHostMenu(e, item.itemKey)
                              : undefined}
                          >
                            <div className="noggin-pulse-row-layout">
                              <span className="noggin-pulse-leading">
                                <span
                                  className="noggin-pulse-mark"
                                  title={markTitle}
                                  aria-label={item.primary.verbLabel}
                                >
                                  <TimelineChangeMark kind={item.primary.kind} />
                                </span>
                                {label && (
                                  <span className={cn('row-label', `row-label-${show}`)}>
                                    {label}
                                  </span>
                                )}
                                {isStream && (
                                  <Icon name="stream" className="stream-icon" title="Active stream" />
                                )}
                              </span>
                              <div className="noggin-pulse-content">
                                <div className="noggin-pulse-row-main noggin-item-anchor">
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
                                  {isDeleted && !isActionsReadOnly(actions) && (
                                    <button
                                      type="button"
                                      className="noggin-timeline-restore-btn"
                                      title="Restore deleted item"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        void actions.restore(item.itemKey);
                                      }}
                                    >
                                      Restore
                                    </button>
                                  )}
                                  {!isDeleted && (
                                    <ItemRowActions
                                      actions={actions}
                                      itemKey={item.itemKey}
                                      onOpenDetails={onOpenDetails ? () => onOpenDetails(item.itemKey) : undefined}
                                      onRevealInNatural={onRevealInNatural ? () => onRevealInNatural(item.itemKey) : undefined}
                                      skills={skills}
                                      onRunSkill={onRunSkill}
                                      buildMenuEntries={() => buildMenuEntries(item.itemKey, () => {})}
                                      onOpenHostMenu={usingHostMenu ? (pos) => {
                                        onSelect(item.itemKey);
                                        setMenuState({ position: pos, itemKey: item.itemKey });
                                      } : undefined}
                                      tabIndex={-1}
                                    />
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

                        return (
                          <li key={item.id} className="noggin-pulse-list-item">
                            {wrapItemMenu(item, rowEl)}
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
