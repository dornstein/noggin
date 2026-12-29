// What goes under an item's title: its cards, and in the tree views its note.
//
// They belong to the item, so they share the title's left edge. An invisible
// copy of what comes before the title (the state icon, the item's number and any
// marker) takes the same space here. In a narrow panel the number is left out,
// so they start under it instead and stay wide enough to read.

import type { ReactNode } from 'react';
import type { Noggin } from '@noggin/engine';

import { cn } from '../cn';
import type { NogginStatusCard } from '../NogginNotificationsProvider';
import { NotificationCard } from './NotificationCard';
import { rowLabelText, type TreeRowLabel } from './TreeToolbar';

interface UnderTitleProps {
  /** The kind of row this is under, which sets its text and icon sizes. */
  rowKind: 'tree' | 'tree-context' | 'orient' | 'orient-heading' | 'orient-context' | 'pulse';
  item: { readonly key: string; readonly path: string };
  show: TreeRowLabel;
  labelWidth?: string;
  /** The row has a link or stream icon before its title. */
  hasMarker?: boolean;
}

/** Starts its children at the row's title. The parent must be a size container. */
export function UnderTitle({ rowKind, item, show, labelWidth, hasMarker = false, children }: UnderTitleProps & {
  children: ReactNode;
}) {
  const label = rowLabelText(item, show);
  return (
    <div className={cn('noggin-under-title', `is-${rowKind}`)}>
      <span className="noggin-under-title-icon" aria-hidden="true" />
      {label && (
        <span
          className={cn('noggin-under-title-label', show === 'key' && 'is-key')}
          style={{ minWidth: labelWidth }}
          data-label={label}
          aria-hidden="true"
        />
      )}
      {hasMarker && <span className="noggin-under-title-marker" aria-hidden="true" />}
      {children}
    </div>
  );
}

export function ItemCards({
  cards,
  noggin,
  indentPx,
  className,
  otherItemOf,
  onJumpToItem,
  children,
  ...title
}: UnderTitleProps & {
  cards: readonly NogginStatusCard[];
  noggin: Noggin | null;
  /** Where the row's state icon starts. Left out when `className` sets it. */
  indentPx?: number;
  className: string;
  /** The item a card is about, when that isn't this row's item: the card then names it. */
  otherItemOf?: (itemKey: string) => { readonly path: string; readonly title: string } | null;
  onJumpToItem?: (itemKey: string) => void;
  /** Tree lines to carry past the cards. */
  children?: ReactNode;
}) {
  return (
    <div className={cn('noggin-item-cards', className)} style={{ paddingLeft: indentPx }}>
      {children}
      <UnderTitle {...title}>
        <div className="noggin-item-cards-stack">
          {cards.map((card) => {
            const other = card.itemKey ? otherItemOf?.(card.itemKey) : null;
            return (
              <NotificationCard
                key={card.cardKey}
                notification={card}
                noggin={noggin}
                itemBadge={other ? `${other.path} ${other.title || '(untitled)'}` : undefined}
                onJumpToItem={other ? onJumpToItem : undefined}
              />
            );
          })}
        </div>
      </UnderTitle>
    </div>
  );
}