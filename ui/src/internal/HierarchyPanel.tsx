// Hierarchy card for NogginDetails: shows the focus item's full spine of
// ancestors back to the top level and its descendants all the way down.
// The focus item starts expanded while its children start collapsed; both
// the focus item and any descendant with children can be collapsed/expanded.
// Clicking any ancestor or descendant opens its details in a layered dialog.

import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import type { Noggin } from '@noggin/engine';
import type { NogginActions } from '../actions';
import type { NogginNode, TreeContextMenuEntry, TreeContextMenuRenderProps } from '../types';
import type { BuildItemCommandsOptions } from './itemCommands';
import { Icon } from '../Icon';
import { NogginSection } from '../NogginSection';
import { cn } from '../cn';
import { ItemContextCard, NARROW_TOOLS_LIMIT, type ItemCardOptions } from './ItemCard';
import { buildItemCommands } from './itemCommands';
import { externalItemDragProps, type RowDragStartHandler } from './itemDrag';
import { useStreamAnchorKeys } from './useStreamAnchorKeys';
import { ItemStateIcon } from './ItemStateIcon';
import { stateLabelOf, underlyingStateOf } from './StateGlyph';
import { StreamIcon } from './StreamsHelp';

export interface HierarchySpine {
  ancestors: NogginNode[];
  focusNode: NogginNode;
}

/** Locate the canonical home row of `focusKey` along with its ancestor chain from root down. */
export function findHierarchySpine(
  nodes: readonly NogginNode[],
  focusKey: string,
): HierarchySpine | null {
  const walk = (list: readonly NogginNode[], path: NogginNode[]): HierarchySpine | null => {
    for (const node of list) {
      if (typeof node.linkTo === 'string') continue;
      if (node.key === focusKey) {
        return { ancestors: path, focusNode: node };
      }
      const found = walk(node.children, [...path, node]);
      if (found) return found;
    }
    return null;
  };
  return walk(nodes, []);
}

export interface HierarchyPanelProps {
  noggin: Noggin;
  actions: NogginActions;
  nodes: readonly NogginNode[];
  focusKey: string;
  streamAnchorKeys?: ReadonlySet<string>;
  onOpenPopup: (itemKey: string) => void;
  onRowDragStart?: RowDragStartHandler;
  renderContextMenu?: (props: TreeContextMenuRenderProps) => ReactNode;
  skills?: BuildItemCommandsOptions['itemSkills'];
  onRunSkill?: BuildItemCommandsOptions['onRunSkill'];
  onStartNewSession?: BuildItemCommandsOptions['onStartNewSession'];
}

interface FlatRow {
  rowKey: string;
  targetKey: string;
  node: NogginNode;
  depth: number;
  role: 'ancestor' | 'focus' | 'descendant';
  hasChildren: boolean;
  expanded: boolean;
}

export function HierarchyPanel({
  noggin,
  actions,
  nodes,
  focusKey,
  streamAnchorKeys,
  onOpenPopup,
  onRowDragStart,
  renderContextMenu,
  skills,
  onRunSkill,
  onStartNewSession,
}: HierarchyPanelProps) {
  const headingId = useId();
  const spine = useMemo(() => findHierarchySpine(nodes, focusKey), [nodes, focusKey]);
  const ownStreamAnchorKeys = useStreamAnchorKeys(noggin.location, nodes);
  const resolvedStreamAnchorKeys = streamAnchorKeys ?? ownStreamAnchorKeys;

  // Default: focus item expanded, all descendants collapsed.
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(() => new Set([focusKey]));
  const usingHostMenu = Boolean(renderContextMenu);
  const [menuState, setMenuState] = useState<{
    position: { x: number; y: number };
    targetKey: string;
    isFocus: boolean;
  } | null>(null);
  const closeMenu = () => setMenuState(null);

  useEffect(() => {
    setExpandedKeys(new Set([focusKey]));
    setMenuState(null);
  }, [focusKey]);

  const cardOptionsFor = (targetKey: string, isFocus: boolean): ItemCardOptions => ({
    actions,
    key: targetKey,
    onOpenDetails: isFocus ? undefined : () => onOpenPopup(targetKey),
    itemSkills: skills,
    onRunSkill,
    onStartNewSession,
  });

  const buildEntriesFor = (
    targetKey: string,
    isFocus: boolean,
    onAfterClick: () => void,
  ): readonly TreeContextMenuEntry[] => buildItemCommands({
    ...cardOptionsFor(targetKey, isFocus),
    onCopyAsLink: actions.copiedReference.set,
    linkSourceKey: actions.copiedReference.get(),
    onAfterMenuClick: onAfterClick,
  }).menuEntries;

  const hostMenuEntries = useMemo<readonly TreeContextMenuEntry[] | null>(() => {
    if (!menuState) return null;
    return buildEntriesFor(menuState.targetKey, menuState.isFocus, closeMenu);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuState, actions, nodes]);

  if (!spine) return null;
  if (spine.ancestors.length === 0 && spine.focusNode.children.length === 0) return null;

  const toggle = (rowKey: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) next.delete(rowKey);
      else next.add(rowKey);
      return next;
    });
  };

  const rows: FlatRow[] = [];

  spine.ancestors.forEach((anc, idx) => {
    rows.push({
      rowKey: anc.key,
      targetKey: anc.key,
      node: anc,
      depth: idx,
      role: 'ancestor',
      hasChildren: false,
      expanded: true,
    });
  });

  const focusDepth = spine.ancestors.length;
  const focusHasChildren = spine.focusNode.children.length > 0;
  const focusExpanded = expandedKeys.has(focusKey);

  rows.push({
    rowKey: focusKey,
    targetKey: focusKey,
    node: spine.focusNode,
    depth: focusDepth,
    role: 'focus',
    hasChildren: focusHasChildren,
    expanded: focusExpanded,
  });

  const appendDescendants = (children: readonly NogginNode[], depth: number) => {
    for (const child of children) {
      const targetKey = child.linkTo ?? child.key;
      const rowKey = child.id;
      const hasChildren = child.children.length > 0;
      const expanded = expandedKeys.has(rowKey);
      rows.push({
        rowKey,
        targetKey,
        node: child,
        depth,
        role: 'descendant',
        hasChildren,
        expanded,
      });
      if (hasChildren && expanded) {
        appendDescendants(child.children, depth + 1);
      }
    }
  };

  if (focusHasChildren && focusExpanded) {
    appendDescendants(spine.focusNode.children, focusDepth + 1);
  }

  return (
    <NogginSection
      as="aside"
      title="Hierarchy"
      headingId={headingId}
      className="noggin-hierarchy"
    >
      <ul className="noggin-hierarchy-list" role="tree" aria-labelledby={headingId}>
        {rows.map((row) => {
          const displayState = underlyingStateOf(row.node);
          const isArchived = row.node.archived === true;
          const label = stateLabelOf(row.node);
          const title = row.node.title || '(untitled)';
          const isFocus = row.role === 'focus';
          const isDone = displayState === 'done';
          const isLink = typeof row.node.linkTo === 'string';
          const isStream = !isLink && resolvedStreamAnchorKeys.has(row.node.key);

          const entryEl = (
            <li
              key={row.rowKey}
              role="treeitem"
              aria-expanded={row.hasChildren ? row.expanded : undefined}
              aria-current={isFocus ? 'true' : undefined}
              className={cn(
                'noggin-hierarchy-entry',
                'noggin-item-row',
                `is-${row.role}`,
                isDone && 'is-done',
              )}
              style={{ ['--hierarchy-depth' as string]: row.depth }}
              onContextMenu={usingHostMenu ? (e) => {
                e.preventDefault();
                setMenuState({
                  position: { x: e.clientX, y: e.clientY },
                  targetKey: row.targetKey,
                  isFocus,
                });
              } : undefined}
              {...externalItemDragProps(row.node, onRowDragStart)}
            >
              {row.hasChildren ? (
                <button
                  type="button"
                  className="noggin-hierarchy-twisty"
                  aria-label={row.expanded ? `Collapse "${title}"` : `Expand "${title}"`}
                  title={row.expanded ? 'Collapse' : 'Expand'}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggle(row.rowKey);
                  }}
                >
                  <Icon name={row.expanded ? 'chevron-down' : 'chevron-right'} />
                </button>
              ) : (
                <span className="noggin-hierarchy-twisty-spacer" aria-hidden="true" />
              )}

              {isFocus ? (
                <span className="noggin-hierarchy-target is-focus" title={title}>
                  <ItemStateIcon item={row.node} state={displayState} archived={isArchived} size={13} className={cn('noggin-state', displayState, isArchived && 'is-archived')} role="img" aria-label={label} />
                  {isStream && <StreamIcon className="noggin-hierarchy-stream-icon" />}
                  <span className={cn('noggin-hierarchy-text', !row.node.title && 'quiet')}>
                    {title}
                  </span>
                  {row.node.path && <span className="noggin-hierarchy-path">{row.node.path}</span>}
                </span>
              ) : (
                <button
                  type="button"
                  className="noggin-hierarchy-target"
                  title={`Open details: ${title}`}
                  aria-label={`Open details for "${title}", ${label.toLowerCase()}${row.node.path ? `, ${row.node.path}` : ''}`}
                  onClick={() => onOpenPopup(row.targetKey)}
                >
                  <ItemStateIcon passive item={row.node} state={displayState} archived={isArchived} size={13} className={cn('noggin-state', displayState, isArchived && 'is-archived')} role="img" aria-label={label} />
                  {isLink && <Icon name="link" className="noggin-hierarchy-link-icon" />}
                  {isStream && <StreamIcon className="noggin-hierarchy-stream-icon" />}
                  <span className={cn('noggin-hierarchy-text', !row.node.title && 'quiet')}>
                    {title}
                  </span>
                  {row.node.path && <span className="noggin-hierarchy-path">{row.node.path}</span>}
                </button>
              )}

            </li>
          );

          if (usingHostMenu) return entryEl;
          return (
            <ItemContextCard
              key={row.rowKey}
              options={cardOptionsFor(row.targetKey, isFocus)}
              hoverTools={!isFocus /* the header above already shows this item's */}
              toolsLimit={NARROW_TOOLS_LIMIT}
            >
              {entryEl}
            </ItemContextCard>
          );
        })}
      </ul>
      {usingHostMenu && hostMenuEntries && menuState && renderContextMenu?.({
        position: menuState.position,
        entries: hostMenuEntries,
        onClose: closeMenu,
      })}
    </NogginSection>
  );
}
