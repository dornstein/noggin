// The state switcher: one small button per state, Ready (shown as
// Waiting while prerequisites are open), In progress, Paused, and Done.
// Tree rows show it on hover; the details header shows it in its tools.
// Done goes through `toggleDone`, so callers that pass gated actions
// still get the close dialog.

import type { Item } from '@noggin/engine';
import type { NogginActions, NogginItemKey } from '../actions';
import { itemFor, prerequisitesOf } from '../treeOps';
import { cn } from '../cn';
import { StateGlyph, STATE_NAME, type ItemState } from './StateGlyph';

export type StateChoice = 'pending' | 'in_progress' | 'paused' | 'done';

export interface StateButtonsProps {
  actions: NogginActions;
  itemKey: NogginItemKey;
  /** -1 inside the tree, which handles the keyboard itself. */
  tabIndex?: number;
  className?: string;
}

/** Sets `key`'s item to a state the way clicking its button does. */
export async function changeState(actions: NogginActions, key: NogginItemKey, choice: StateChoice): Promise<void> {
  const item = itemFor(actions.noggin, key);
  if (item) await setChoice(actions, key, item, choice);
}

/** One small button per state; the current one is pressed. */
export function StateButtons({ actions, itemKey, tabIndex, className }: StateButtonsProps) {
  const c = choicesFor(actions, itemKey);
  if (!c) return null;
  return (
    <span className={cn('noggin-state-buttons', className)} role="group" aria-label="Set state">
      {c.choices.map(([value, shown]) => (
        <button
          key={value}
          type="button"
          tabIndex={tabIndex}
          className={cn('noggin-state-button', shown)}
          title={STATE_NAME[shown]}
          aria-label={STATE_NAME[shown]}
          aria-pressed={value === c.current}
          // Keep focus where it is, and the click from selecting a tree row.
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => { e.stopPropagation(); void changeState(actions, itemKey, value); }}
        >
          <StateGlyph state={shown} size={12} />
        </button>
      ))}
    </span>
  );
}

function choicesFor(actions: NogginActions, itemKey: NogginItemKey) {
  const item = itemFor(actions.noggin, itemKey);
  if (!item) return null;
  const current: StateChoice = item.status === 'done' ? 'done' : item.paused ? 'paused' : item.status;
  const waiting = prerequisitesOf(actions.noggin, itemKey).some((p) => p.status !== 'done');
  const choices: Array<[StateChoice, ItemState]> = [
    ['pending', waiting ? 'waiting' : 'ready'],
    ['in_progress', 'in_progress'],
    ['paused', 'paused'],
    ['done', 'done'],
  ];
  return { current, choices };
}

async function setChoice(actions: NogginActions, key: NogginItemKey, item: Item, choice: StateChoice): Promise<void> {
  const isDone = item.status === 'done';
  if (choice === 'done') {
    if (!isDone) await actions.toggleDone(key, false);
    return;
  }
  if (choice === 'paused') {
    // A done item can't be paused without reopening; do both in one atomic edit.
    if (isDone) await actions.setStatus(key, 'pending', { paused: true });
    else if (!item.paused) await actions.setPaused(key, true);
    return;
  }
  if (item.status !== choice) {
    await actions.setStatus(key, choice, item.paused ? { paused: false } : undefined);
  } else if (item.paused) {
    await actions.setPaused(key, false);
  }
}
