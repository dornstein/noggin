// The details pane's Related panel: what the shown item is connected
// to, grouped by relationship. An item shows as its state glyph, title,
// and path. A link pointing at the item shows as a link icon, the title
// of the item it sits under (where it appears), and its path.

import { useId, useMemo, useState, type ReactNode } from 'react';
import type {
  NogginDetailsItem,
  NogginRelatedItem,
  TreeContextMenuEntry,
  TreeContextMenuRenderProps,
} from '../types';
import type { NogginActions } from '../actions';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { ItemRowActions } from './ItemRowActions';
import { buildItemCommands, type ItemContextCommand } from './itemCommands';
import { StateGlyph, stateLabelOf, underlyingStateOf } from './StateGlyph';
import { TreeRowContextMenu } from './TreeContextMenuView';

const untitled = (title: string) => title || '(untitled)';

/** True when the panel has anything to show for `item`. */
export function hasRelated(item: NogginDetailsItem): boolean {
  return !!(item.prerequisites?.length || item.prerequisiteFor?.length
    || item.linkTo || item.linkedFrom?.length);
}

export function RelatedPanel({
  item,
  actions,
  onSelect,
  onOpenDetails,
  renderContextMenu,
}: {
  item: NogginDetailsItem;
  actions: NogginActions;
  onSelect?: (id: string) => void;
  onOpenDetails?: (id: string) => void;
  renderContextMenu?: (props: TreeContextMenuRenderProps) => ReactNode;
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

  const buildEntriesFor = (
    targetId: string,
    contextCommands: readonly ItemContextCommand[] | undefined,
    onAfterClick: () => void,
  ): readonly TreeContextMenuEntry[] => buildItemCommands({
    actions,
    key: targetId,
    onOpenDetails: onOpenDetails ? () => onOpenDetails(targetId) : undefined,
    onCopyAsLink: actions.copiedReference.set,
    linkSourceKey: actions.copiedReference.get(),
    contextCommands,
    onAfterMenuClick: onAfterClick,
  }).menuEntries;

  const hostMenuEntries = useMemo<readonly TreeContextMenuEntry[] | null>(() => {
    if (!menuState) return null;
    return buildEntriesFor(menuState.targetId, menuState.contextCommands, closeMenu);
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
              actions={actions}
              onSelect={onSelect}
              onOpenDetails={onOpenDetails}
              usingHostMenu={usingHostMenu}
              onOpenHostMenu={openHostMenu}
              buildEntries={buildEntriesFor}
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
              actions={actions}
              onSelect={onSelect}
              onOpenDetails={onOpenDetails}
              usingHostMenu={usingHostMenu}
              onOpenHostMenu={openHostMenu}
              buildEntries={buildEntriesFor}
              remove={{
                label: `Remove as prerequisite of "${untitled(p.title)}"`,
                run: () => void actions.removePrerequisite(p.key, itemKey),
              }}
            />
          ))}
        </Group>
      )}
      {item.linkTo && (
        <Group label="Links to">
          <ItemEntry
            item={{
              key: item.linkTo.key,
              path: item.linkTo.path,
              title: item.title,
              status: item.status,
              ...(item.paused ? { paused: true } : {}),
              ...(item.archived ? { archived: true } : {}),
              waiting: item.waiting,
            }}
            actions={actions}
            onSelect={onSelect}
            onOpenDetails={onOpenDetails}
            usingHostMenu={usingHostMenu}
            onOpenHostMenu={openHostMenu}
            buildEntries={buildEntriesFor}
          />
        </Group>
      )}
      {!!item.linkedFrom?.length && (
        <Group label="Linked from">
          {item.linkedFrom.map((l) => {
            const where = l.parentTitle === undefined ? 'Top level' : `Under "${untitled(l.parentTitle)}"`;
            return (
              <Entry
                key={l.key}
                targetId={l.key}
                path={l.path}
                actions={actions}
                onSelect={onSelect}
                onOpenDetails={onOpenDetails}
                usingHostMenu={usingHostMenu}
                onOpenHostMenu={openHostMenu}
                buildEntries={buildEntriesFor}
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
  actions,
  onSelect,
  onOpenDetails,
  usingHostMenu,
  onOpenHostMenu,
  buildEntries,
  remove,
}: {
  item: NogginRelatedItem;
  actions: NogginActions;
  onSelect?: (id: string) => void;
  onOpenDetails?: (id: string) => void;
  usingHostMenu: boolean;
  onOpenHostMenu: (x: number, y: number, targetId: string, contextCommands?: readonly ItemContextCommand[]) => void;
  buildEntries: (
    targetId: string,
    contextCommands: readonly ItemContextCommand[] | undefined,
    onAfterClick: () => void,
  ) => readonly TreeContextMenuEntry[];
  remove?: { label: string; run: () => void };
}) {
  const displayState = underlyingStateOf(item);
  const isArchived = item.archived === true;
  const label = stateLabelOf(item);
  return (
    <Entry
      targetId={item.key}
      path={item.path}
      actions={actions}
      onSelect={onSelect}
      onOpenDetails={onOpenDetails}
      usingHostMenu={usingHostMenu}
      onOpenHostMenu={onOpenHostMenu}
      buildEntries={buildEntries}
      tooltip={untitled(item.title)}
      label={`${untitled(item.title)}, ${label.toLowerCase()}${item.path ? `, ${item.path}` : ''}`}
      marker={(
        <span className={cn('noggin-state', displayState, isArchived && 'is-archived')} role="img" aria-label={label}>
          <StateGlyph state={displayState} archived={isArchived} />
        </span>
      )}
      text={untitled(item.title)}
      quiet={!item.title}
      done={displayState === 'done'}
      remove={remove}
    />
  );
}

// One line: marker, text, display path, plus the unified hover-reveal action
// overlay and right-click context menu. Selecting passes the stable `targetId` (key).
function Entry({
  targetId,
  path,
  actions,
  onSelect,
  onOpenDetails,
  usingHostMenu,
  onOpenHostMenu,
  buildEntries,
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
  actions: NogginActions;
  onSelect?: (id: string) => void;
  onOpenDetails?: (id: string) => void;
  usingHostMenu: boolean;
  onOpenHostMenu: (x: number, y: number, targetId: string, contextCommands?: readonly ItemContextCommand[]) => void;
  buildEntries: (
    targetId: string,
    contextCommands: readonly ItemContextCommand[] | undefined,
    onAfterClick: () => void,
  ) => readonly TreeContextMenuEntry[];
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
    >
      {onSelect && targetId ? (
        <button type="button" className="noggin-related-target" title={tooltip} aria-label={label} onClick={() => onSelect(targetId)}>
          {body}
        </button>
      ) : (
        <span className="noggin-related-target" title={tooltip}>{body}</span>
      )}
      {targetId && (
        <ItemRowActions
          actions={actions}
          itemKey={targetId}
          showStateButtons={false}
          onOpenDetails={onOpenDetails ? () => onOpenDetails(targetId) : undefined}
          contextCommands={contextCommands}
          buildMenuEntries={() => buildEntries(targetId, contextCommands, () => {})}
          onOpenHostMenu={usingHostMenu ? (pos) => onOpenHostMenu(pos.x, pos.y, targetId, contextCommands) : undefined}
        />
      )}
    </li>
  );

  if (usingHostMenu || !targetId) return rowEl;
  return (
    <TreeRowContextMenu
      buildEntries={() => buildEntries(targetId, contextCommands, () => {})}
      onOpen={() => {}}
    >
      {rowEl}
    </TreeRowContextMenu>
  );
}
