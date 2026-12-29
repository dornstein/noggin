// An item's state symbol, everywhere an item shows. Work on the item that's
// waiting or that failed shows in its place (see WorkIndicator).

import type { ComponentPropsWithoutRef } from 'react';
import { WorkIndicator } from '../WorkIndicator';
import { spotsOf } from '../work.js';
import { StateGlyph, type ItemState } from './StateGlyph';

export interface ItemStateIconProps extends ComponentPropsWithoutRef<'span'> {
  /** The item, or the link to it, that this row shows. */
  item: Parameters<typeof spotsOf>[0];
  state: ItemState;
  archived?: boolean;
  size?: number;
  /** -1 inside the tree, which handles the keyboard itself. */
  tabIndex?: number;
  /** Inside a link or button to the item: clicking it goes there. */
  passive?: boolean;
}

export function ItemStateIcon({ item, state, archived, size = 14, tabIndex, passive, className, children, ...rest }: ItemStateIconProps) {
  return (
    <WorkIndicator spots={spotsOf(item)} size={size} tabIndex={tabIndex} passive={passive} className={className}>
      <span className={className} {...rest}>
        {children}
        <StateGlyph state={state} archived={archived} size={size} />
      </span>
    </WorkIndicator>
  );
}
