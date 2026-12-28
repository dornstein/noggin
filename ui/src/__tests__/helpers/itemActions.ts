import { fireEvent, screen, within } from '@testing-library/react';

/** Opens the "..." popover of an item and returns queries for what's in it. */
export function openItemActions(row?: HTMLElement) {
  fireEvent.click((row ? within(row) : screen).getByRole('button', { name: 'More actions' }), { detail: 1 });
  return within(screen.getByRole('dialog', { name: 'Item actions' }));
}
