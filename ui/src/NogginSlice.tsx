// NogginSlice: renders a subset of a noggin in its true hierarchy with
// compacted scaffold-only ancestor chains (`A › B`) and pluggable per-row chrome.

import type { KeyboardEvent, MouseEvent, ReactElement, ReactNode } from 'react';
import { cn } from './cn';
import { ItemStateIcon } from './internal/ItemStateIcon';
import { rowLabelText, type TreeRowLabel } from './internal/TreeToolbar';
import type { NogginSliceItem, NogginSliceNode } from './sliceTree';

export interface NogginSliceProps {
  /** Pre-built slice forest from `buildNogginSlice`. */
  nodes: readonly NogginSliceNode[];
  /** Row label setting (path / position / key / none) shown before each title. */
  show: TreeRowLabel;
  /** Currently selected canonical row id. */
  selectedId?: string | null;
  /** Optional item key highlighted as the active scope filter. */
  scopedKey?: string | null;
  /** Called when a member row or scaffold ancestor segment is clicked / activated. */
  onSelect?: (id: string) => void;
  /** Called when a member row or scaffold ancestor segment is double-clicked. */
  onOpenDetails?: (id: string) => void;
  /** Right-aligned chrome for a member row (actions, badges, progress bar, avatar, age). */
  renderMemberRight?: (item: NogginSliceItem, depth: number) => ReactNode;
  /** Optional extra content below a member row's title line (e.g. note preview). */
  renderMemberBelow?: (item: NogginSliceItem, depth: number) => ReactNode;
  /** Optional right-aligned chrome for a single-item scaffold row. */
  renderScaffoldRight?: (
    deepest: NogginSliceItem,
    chain: readonly NogginSliceItem[],
    depth: number,
  ) => ReactNode;
  /**
   * Optional wrapper around each interactive item element (member row,
   * single-item scaffold row, or individual compacted-scaffold segment)
   * — e.g. to attach a Radix context menu.
   */
  wrapItem?: (item: NogginSliceItem, element: ReactElement) => ReactNode;
  /** Optional context-menu handler for imperative host menu overrides. */
  onItemContextMenu?: (event: MouseEvent<HTMLElement>, item: NogginSliceItem) => void;
  /** Visual title prominence for a member row (defaults to `'normal'`). */
  getMemberTitleWeight?: (item: NogginSliceItem, depth: number) => 'normal' | 'strong';
  className?: string;
}

function SliceRowLabel({ item, show }: { item: { key: string; path: string }; show: TreeRowLabel }) {
  const label = rowLabelText(item, show);
  if (!label) return null;
  return (
    <span className={cn('row-label', show === 'key' && 'row-label-key')}>
      {label}
    </span>
  );
}

function handleActivateKey(
  e: KeyboardEvent<HTMLElement>,
  id: string,
  onSelect?: (id: string) => void,
) {
  if (e.target !== e.currentTarget) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    onSelect?.(id);
  }
}

function SliceNodeView({
  node,
  depth,
  props,
}: {
  node: NogginSliceNode;
  depth: number;
  props: NogginSliceProps;
}) {
  const {
    show,
    selectedId,
    scopedKey,
    onSelect,
    onOpenDetails,
    renderMemberRight,
    renderMemberBelow,
    renderScaffoldRight,
    wrapItem,
    onItemContextMenu,
    getMemberTitleWeight,
  } = props;

  if (node.kind === 'member') {
    const { item } = node;
    const isSelected = selectedId === item.id;
    const isScoped = scopedKey === item.key;
    const weight = getMemberTitleWeight?.(item, depth) ?? 'normal';
    const right = renderMemberRight?.(item, depth);
    const below = renderMemberBelow?.(item, depth);

    const rowEl = (
      <div
        role="button"
        tabIndex={0}
        className={cn(
          'noggin-slice-row',
          'noggin-item-row',
          isScoped && 'is-scoped',
          isSelected && 'is-selected',
        )}
        onClick={() => onSelect?.(item.id)}
        onDoubleClick={() => onOpenDetails?.(item.id)}
        onKeyDown={(e) => handleActivateKey(e, item.id, onSelect)}
        onContextMenu={onItemContextMenu ? (e) => onItemContextMenu(e, item) : undefined}
      >
        <div className="noggin-slice-row-line noggin-item-anchor">
          <span className="noggin-slice-row-left">
            <ItemStateIcon
              item={item}
              state={item.state}
              archived={item.archived}
              size={14}
              className={cn('noggin-state', item.archived ? 'archived' : item.state)}
              aria-hidden="true"
            />
            <SliceRowLabel item={item} show={show} />
            <span
              className={weight === 'strong' ? 'noggin-slice-title-strong' : 'noggin-slice-title'}
            >
              {item.title}
            </span>
          </span>
          {right != null && <span className="noggin-slice-row-right">{right}</span>}
        </div>
        {below}
      </div>
    );

    return (
      <div className={cn('noggin-slice-branch', depth === 0 && 'is-root')}>
        {wrapItem ? wrapItem(item, rowEl) : rowEl}
        {node.children.length > 0 && (
          <div className="noggin-slice-children">
            {node.children.map((child) => (
              <SliceNodeView
                key={child.kind === 'member' ? child.item.key : child.items.map((s) => s.key).join('>')}
                node={child}
                depth={depth + 1}
                props={props}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // Scaffold row: 1 or more compacted non-member ancestors on a single dimmed line.
  const chain = node.items;
  const deepest = chain[chain.length - 1]!;
  const single = chain.length === 1;
  const right = single ? renderScaffoldRight?.(deepest, chain, depth) : null;
  const rowSelected = single && selectedId === deepest.id;
  const rowScoped = single && scopedKey === deepest.key;

  const singleRowEl = single ? (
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
      onClick={() => onSelect?.(deepest.id)}
      onDoubleClick={() => onOpenDetails?.(deepest.id)}
      onKeyDown={(e) => handleActivateKey(e, deepest.id, onSelect)}
      onContextMenu={onItemContextMenu ? (e) => onItemContextMenu(e, deepest) : undefined}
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
            <SliceRowLabel item={deepest} show={show} />
            <span className="noggin-slice-title">{deepest.title}</span>
          </span>
        </span>
        {right != null && <span className="noggin-slice-row-right">{right}</span>}
      </div>
    </div>
  ) : null;

  return (
    <div className={cn('noggin-slice-branch', depth === 0 && 'is-root')}>
      {singleRowEl ? (
        wrapItem ? wrapItem(deepest, singleRowEl) : singleRowEl
      ) : (
        <div className="noggin-slice-row is-scaffold is-compacted">
          <div className="noggin-slice-row-line">
            <span className="noggin-slice-scaffold-chain">
              {chain.map((seg, i) => {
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
                      onSelect?.(seg.id);
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onOpenDetails?.(seg.id);
                    }}
                    onKeyDown={(e) => handleActivateKey(e, seg.id, onSelect)}
                    onContextMenu={onItemContextMenu ? (e) => {
                      e.stopPropagation();
                      onItemContextMenu(e, seg);
                    } : undefined}
                  >
                    <ItemStateIcon
                      item={seg}
                      state={seg.state}
                      archived={seg.archived}
                      size={11}
                      className={cn('noggin-state', seg.archived ? 'archived' : seg.state)}
                      aria-hidden="true"
                    />
                    <SliceRowLabel item={seg} show={show} />
                    <span className="noggin-slice-title">{seg.title}</span>
                  </span>
                );
                return (
                  <span key={seg.key} className="noggin-slice-scaffold-part">
                    {i > 0 && (
                      <span className="noggin-slice-scaffold-sep" aria-hidden="true">›</span>
                    )}
                    {wrapItem ? wrapItem(seg, segEl) : segEl}
                  </span>
                );
              })}
            </span>
          </div>
        </div>
      )}

      {node.children.length > 0 && (
        <div className="noggin-slice-children">
          {node.children.map((child) => (
            <SliceNodeView
              key={child.kind === 'member' ? child.item.key : child.items.map((s) => s.key).join('>')}
              node={child}
              depth={depth + 1}
              props={props}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function NogginSlice(props: NogginSliceProps) {
  const { nodes, className } = props;
  if (nodes.length === 0) return null;
  return (
    <div className={cn('noggin-slice', className)}>
      {nodes.map((node) => (
        <SliceNodeView
          key={node.kind === 'member' ? node.item.key : node.items.map((s) => s.key).join('>')}
          node={node}
          depth={0}
          props={props}
        />
      ))}
    </div>
  );
}
