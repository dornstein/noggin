// Which states of items are hidden, for demos about that.

import type { ItemState } from '@noggin/engine';
import type { Stage } from '../framework.js';
import type { Sample } from './sample';
import { scrollTo } from './screen.js';

/** The button that shows or hides items in this state. */
export const stateButton = (state: ItemState): HTMLElement | null =>
  document.querySelector<HTMLElement>(`button[data-state-filter="${state}"]`);

/** Shows or hides items in this state, and leaves the other states as they are. */
export async function showState(stage: Stage<unknown>, { settings, uri }: Sample, state: ItemState, shown: boolean): Promise<void> {
  if (!stateButton(state)) stage.cannotPlay("This view doesn't hide items by their state. Try Natural.");
  const hidden = settings.get('tree.hiddenStates', uri);
  if (hidden.includes(state) === shown) {
    await settings.set('tree.hiddenStates', shown ? hidden.filter((each) => each !== state) : [...hidden, state], uri);
  }
  if (!shown || settings.get('tree.view', uri) !== 'flow') return;
  // Flow lists them under a heading, which can be folded.
  const heading = await scrollTo(stage, () => document.querySelector<HTMLElement>(`.noggin-flow-group:has(.noggin-state.${state})`));
  if (heading?.closest('[role="treeitem"]')?.ariaExpanded === 'false') heading.click();
}
