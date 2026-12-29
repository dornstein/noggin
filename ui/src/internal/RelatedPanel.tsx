// The details pane's Related panel: what the shown item is connected
// to, grouped by relationship. An item shows as its state glyph, title,
// and path. A link pointing at the item shows as a link icon, the title
// of the item it sits under (where it appears), and its path.

import { useId, useMemo, useState, type ReactNode } from 'react';
import type {
  NogginDetailsItem,
  NogginNode,
  NogginRelatedItem,
  TreeContextMenuEntry,
  TreeContextMenuRenderProps,
} from '../types';
import type { NogginActions } from '../actions';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { findById } from '../treeOps';
import { ItemContextCard, NARROW_TOOLS_LIMIT, type ItemCardOptions } from './ItemCard';
import { buildItemCommands, type BuildItemCommandsOptions, type ItemContextCommand } from './itemCommands';
import { externalItemDragProps, type RowDragStartHandler } from './itemDrag';
import { ItemStateIcon } from './ItemStateIcon';
import { stateLabelOf, underlyingStateOf } from './StateGlyph';

const untitled = (title: string) => title || '(untitled)';

function fallbackNodeFromRelated(rel: NogginRelatedItem): NogginNode {
  return {
    id: rel.key,
    key: rel.key,
    path: rel.path ?? '',
    title: rel.title,
    status: rel.status,
    ...(rel.paused ? { paused: true } : {}),
    ...(rel.archived ? { archived: true } : {}),
    ...(rel.waiting ? { waiting: true } : {}),
    noteCount: 0,
    children: [],
  };
}

type CardOptionsFor = (targetId: string, contextCommands?: readonly ItemContextCommand[]) => ItemCardOptions;

/** True when the panel has anything to show for `item`. */
export function hasRelated(item: NogginDetailsItem): boolean {
  return !!(item.prerequisites?.length || item.prerequisiteFor?.length
    || item.linkTo || item.linkedFrom?.length);
}

export function RelatedPanel({
  item,
  actions,
  nodes = [],
  onSelect,
  onOpenDetails,
  onRowDragStart,
  renderContextMenu,
  skills,
  onRunSkill,
  onStartNewSession,
}: {
  item: NogginDetailsItem;
  actions: NogginActions;
  nodes?: readonly NogginNode[];
  onSelect?: (id: string) => void;
  onOpenDetails?: (id: string) => void;
  onRowDragStart?: RowDragStartHandler;
  renderContextMenu?: (props: TreeContextMenuRenderProps) => ReactNode;
  skills?: BuildItemCommandsOptions['itemSkills'];
  onRunSkill?: BuildItemCommandsOptions['onRunSkill'];
  onStartNewSession?: BuildItemCommandsOptions['onStartNewSession'];
}) {
  // Prerequisites belong to the item, not to a link showing it.
  const itemKey = item.linkTo?.key ?? item.key;
  const usingHostMenu = Boolean(renderContextMenu);
  const [menuState, setMenuState] = useState<{
    position: { x: number; y: number };
    targetId: string;
    contextCommands?: readonly ItemContextCommand[];
  } | null>(null);
  const closeMenu = () => setMenuState(null);

  const cardOptionsFor: CardOptionsFor = (targetId, contextCommands) => ({
    actions,
    key: targetId,
    onOpenDetails: onOpenDetails ? () => onOpenDetails(targetId) : undefined,
    contextCommands,
    itemSkills: skills,
    onRunSkill,
    onStartNewSession,
  });

  const hostMenuEntries = useMemo<readonly TreeContextMenuEntry[] | null>(() => {
    if (!menuState) return null;
    return buildItemCommands({
      ...cardOptionsFor(menuState.targetId, menuState.contextCommands),
      onCopyAsLink: actions.copiedReference.set,
      linkSourceKey: actions.copiedReference.get(),
      onAfterMenuClick: closeMenu,
    }).menuEntries;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuState, actions, item]);

  const openHostMenu = (
    x: number,
    y: number,
    targetId: string,
    contextCommands?: readonly ItemContextCommand[],
  ) => {
    setMenuState({ position: { x, y }, targetId, contextCommands });
  };

  return (
    <aside className="noggin-related noggin-details-card" aria-label="Related">
      {!!item.prerequisites?.length && (
        <Group label="Prerequisites">
          {item.prerequisites.map((p) => (
            <ItemEntry
              key={p.key}
              item={p}
              dragNode={findById(nodes, p.key) ?? fallbackNodeFromRelated(p)}
              onSelect={onSelect}
              onRowDragStart={onRowDragStart}
              usingHostMenu={usingHostMenu}
              onOpenHostMenu={openHostMenu}
              cardOptionsFor={cardOptionsFor}
              remove={{
                label: `Remove prerequisite "${untitled(p.title)}"`,
                run: () => void actions.removePrerequisite(itemKey, p.key),
              }}
            />
          ))}
        </Group>
      )}
      {!!item.prerequisiteFor?.length && (
        <Group label="Prerequisite for">
          {item.prerequisiteFor.map((p) => (
            <ItemEntry
              key={p.key}
              item={p}
              dragNode={findById(nodes, p.key) ?? fallbackNodeFromRelated(p)}
              onSelect={onSelect}
              onRowDragStart={onRowDragStart}
              usingHostMenu={usingHostMenu}
              onOpenHostMenu={openHostMenu}
              cardOptionsFor={cardOptionsFor}
              remove={{
                label: `Remove as prerequisite of "${untitled(p.title)}"`,
                run: () => void actions.removePrerequisite(p.key, itemKey),
              }}
            />
          ))}
        </Group>
      )}
      {item.linkTo && (() => {
        const linkedTarget: NogginRelatedItem = {
          key: item.linkTo.key,
          path: item.linkTo.path,
          title: item.title,
          status: item.status,
          ...(item.paused ? { paused: true } : {}),
          ...(item.archived ? { archived: true } : {}),
          waiting: item.waiting,
        };
        return (
          <Group label="Links to">
            <ItemEntry
              item={linkedTarget}
              dragNode={findById(nodes, item.linkTo.key) ?? fallbackNodeFromRelated(linkedTarget)}
              onSelect={onSelect}
              onRowDragStart={onRowDragStart}
              usingHostMenu={usingHostMenu}
              onOpenHostMenu={openHostMenu}
              cardOptionsFor={cardOptionsFor}
            />
          </Group>
        );
      })()}
      {!!item.linkedFrom?.length && (
        <Group label="Linked from">
          {item.linkedFrom.map((l) => {
            const where = l.parentTitle === undefined ? 'Top level' : `Under "${untitled(l.parentTitle)}"`;
            const linkDragNode: NogginNode = findById(nodes, l.key) ?? {
              id: l.key,
              key: l.key,
              path: l.path ?? '',
              title: item.title,
              status: item.status,
              ...(item.paused ? { paused: true } : {}),
              ...(item.archived ? { archived: true } : {}),
              ...(item.waiting ? { waiting: true } : {}),
              noteCount: item.history.filter((e) => e.kind === 'note').length,
              children: [],
              linkTo: itemKey,
            };
            return (
              <Entry
                key={l.key}
                targetId={l.key}
                path={l.path}
                dragNode={linkDragNode}
                onSelect={onSelect}
                  onRowDragStart={onRowDragStart}
                usingHostMenu={usingHostMenu}
                onOpenHostMenu={openHostMenu}
                cardOptionsFor={cardOptionsFor}
                tooltip={where}
                label={l.path ? `${where}, ${l.path}` : where}
                marker={<Icon name="link" className="noggin-related-link-icon" />}
                text={l.parentTitle === undefined ? 'Top level' : untitled(l.parentTitle)}
                quiet={!l.parentTitle}
              />
            );
          })}
        </Group>
      )}
      {usingHostMenu && hostMenuEntries && menuState && renderContextMenu?.({
        position: menuState.position,
        entries: hostMenuEntries,
        onClose: closeMenu,
      })}
    </aside>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="noggin-related-group" aria-labelledby={id}>
      <h3 id={id} className="noggin-details-card-label">{label}</h3>
      <ul className="noggin-related-list">{children}</ul>
    </section>
  );
}

function ItemEntry({
  item,
  dragNode,
  onSelect,
  onRowDragStart,
  usingHostMenu,
  onOpenHostMenu,
  cardOptionsFor,
  remove,
}: {
  item: NogginRelatedItem;
  dragNode: NogginNode;
  onSelect?: (id: string) => void;
  onRowDragStart?: RowDragStartHandler;
  usingHostMenu: boolean;
  onOpenHostMenu: (x: number, y: number, targetId: string, contextCommands?: readonly ItemContextCommand[]) => void;
  cardOptionsFor: CardOptionsFor;
  remove?: { label: string; run: () => void };
}) {
  const displayState = underlyingStateOf(item);
  const isArchived = item.archived === true;
  const label = stateLabelOf(item);
  return (
    <Entry
      targetId={item.key}
      path={item.path}
      dragNode={dragNode}
      onSelect={onSelect}
      onRowDragStart={onRowDragStart}
      usingHostMenu={usingHostMenu}
      onOpenHostMenu={onOpenHostMenu}
      cardOptionsFor={cardOptionsFor}
      tooltip={untitled(item.title)}
      label={`${untitled(item.title)}, ${label.toLowerCase()}${item.path ? `, ${item.path}` : ''}`}
      marker={(
        <ItemStateIcon passive item={item} state={displayState} archived={isArchived} className={cn('noggin-state', displayState, isArchived && 'is-archived')} role="img" aria-label={label} />
      )}
      text={untitled(item.title)}
      quiet={!item.title}
      done={displayState === 'done'}
      remove={remove}
    />
  );
}

// One line: marker, text, display path. Hovering shows the item card's
// recommended actions; right-clicking opens the whole card. Selecting passes the stable `targetId` (key).
function Entry({
  targetId,
  path,
  dragNode,
  onSelect,
  onRowDragStart,
  usingHostMenu,
  onOpenHostMenu,
  cardOptionsFor,
  tooltip,
  label,
  marker,
  text,
  quiet,
  done,
  remove,
}: {
  targetId: string;
  path: string | null;
  dragNode?: NogginNode;
  onSelect?: (id: string) => void;
  onRowDragStart?: RowDragStartHandler;
  usingHostMenu: boolean;
  onOpenHostMenu: (x: number, y: number, targetId: string, contextCommands?: readonly ItemContextCommand[]) => void;
  cardOptionsFor: CardOptionsFor;
  tooltip: string;
  label: string;
  marker: ReactNode;
  text: string;
  quiet?: boolean;
  done?: boolean;
  remove?: { label: string; run: () => void };
}) {
  const contextCommands: readonly ItemContextCommand[] | undefined = remove
    ? [{
        key: 'remove-relation',
        label: remove.label,
        icon: 'close',
        mutates: true,
        recommended: true,
        onClick: remove.run,
      }]
    : undefined;

  const body = (
    <>
      {marker}
      <span className={cn('noggin-related-text', quiet && 'quiet')}>{text}</span>
      {path && <span className="noggin-related-path">{path}</span>}
    </>
  );

  const rowEl = (
    <li
      className={cn('noggin-related-entry', 'noggin-item-row', done && 'done')}
      onContextMenu={usingHostMenu && targetId ? (e) => {
        e.preventDefault();
        onOpenHostMenu(e.clientX, e.clientY, targetId, contextCommands);
      } : undefined}
      {...externalItemDragProps(dragNode, onRowDragStart)}
    >
      {onSelect && targetId ? (
        <button type="button" className="noggin-related-target" title={tooltip} aria-label={label} onClick={() => onSelect(targetId)}>
          {body}
        </button>
      ) : (
        <span className="noggin-related-target" title={tooltip}>{body}</span>
      )}
    </li>
  );

  if (usingHostMenu || !targetId) return rowEl;
  return (
    <ItemContextCard
      options={cardOptionsFor(targetId, contextCommands)}
      hoverTools
      toolsLimit={NARROW_TOOLS_LIMIT}
    >
      {rowEl}
    </ItemContextCard>
  );
}
