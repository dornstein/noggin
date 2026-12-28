// The state switcher: one small button per state, Draft, Ready (shown as
// Waiting while prerequisites are open), In progress, Paused, Done, and
// Archived, for the popover with every item action. Done goes through
// `toggleDone` / `markDone` and Archived goes through `setArchived`, so
// callers that pass gated actions still get the close / archive dialogs.

import type { Item } from '@noggin/engine';
import type { NogginActions, NogginItemKey } from '../actions';
import { itemFor, prerequisitesOf } from '../treeOps';
import { cn } from '../cn';
import { isActionsReadOnly } from './itemCommands';
import { StateGlyph, STATE_NAME, type ItemState } from './StateGlyph';

export type StateChoice = 'draft' | 'pending' | 'in_progress' | 'paused' | 'done' | 'archived';

export interface StateButtonsProps {
  actions: NogginActions;
  itemKey: NogginItemKey;
  /** -1 inside the tree, which handles the keyboard itself. */
  tabIndex?: number;
  /** Optional callback fired after a state button is clicked (e.g. closing a context card). */
  onAfterChange?: () => void;
  /** Symbol size in pixels. */
  glyphSize?: number;
  /** Show each state's name under its symbol. */
  showNames?: boolean;
  className?: string;
}

/** Sets `key`'s item to a state the way clicking its button does. */
export async function changeState(actions: NogginActions, key: NogginItemKey, choice: StateChoice): Promise<void> {
  if (isActionsReadOnly(actions)) return;
  const item = itemFor(actions.noggin, key);
  if (item) await setChoice(actions, key, item, choice);
}

/** One small button per state; the current one is pressed. */
export function StateButtons({ actions, itemKey, tabIndex, onAfterChange, glyphSize = 12, showNames, className }: StateButtonsProps) {
  if (isActionsReadOnly(actions)) return null;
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
          title={value === 'archived' && c.current === 'archived' ? 'Unarchive' : STATE_NAME[shown]}
          aria-label={value === 'archived' && c.current === 'archived' ? 'Unarchive' : STATE_NAME[shown]}
          aria-pressed={value === c.current}
          // Keep focus where it is, and the click from selecting a tree row.
          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onClick={(e) => {
            e.stopPropagation();
            void changeState(actions, itemKey, value);
            onAfterChange?.();
          }}
          onDoubleClick={(e) => { e.stopPropagation(); }}
        >
          <StateGlyph state={shown} size={glyphSize} />
          {showNames && <span className="noggin-state-button-name">{STATE_NAME[shown]}</span>}
        </button>
      ))}
    </span>
  );
}

function choicesFor(actions: NogginActions, itemKey: NogginItemKey) {
  const item = itemFor(actions.noggin, itemKey);
  if (!item) return null;
  const current: StateChoice = item.archived
    ? 'archived'
    : item.status === 'done'
      ? 'done'
      : item.paused
        ? 'paused'
        : item.status;
  const waiting = prerequisitesOf(actions.noggin, itemKey).some((p) => p.status !== 'done');
  const choices: Array<[StateChoice, ItemState]> = [
    ['draft', 'draft'],
    ['pending', waiting ? 'waiting' : 'ready'],
    ['in_progress', 'in_progress'],
    ['paused', 'paused'],
    ['done', 'done'],
    ['archived', 'archived'],
  ];
  return { current, choices };
}

async function setChoice(actions: NogginActions, key: NogginItemKey, item: Item, choice: StateChoice): Promise<void> {
  const isDone = item.status === 'done';
  const isArchived = item.archived === true;

  if (choice === 'archived') {
    await actions.setArchived(key, !isArchived);
    return;
  }
  if (choice === 'done') {
    if (!isDone) {
      if (isArchived) await actions.markDone(key, { archived: false });
      else await actions.toggleDone(key, false);
    } else if (isArchived) {
      await actions.setArchived(key, false);
    }
    return;
  }
  if (choice === 'paused') {
    // A done item can't be paused without reopening; do both in one atomic edit.
    if (isDone) await actions.setStatus(key, 'pending', { paused: true, ...(isArchived ? { archived: false } : {}) });
    else if (isArchived) await actions.setPaused(key, true, { archived: false });
    else if (!item.paused) await actions.setPaused(key, true);
    return;
  }
  if (item.status !== choice) {
    const opts = {
      ...(item.paused ? { paused: false } : {}),
      ...(isArchived ? { archived: false } : {}),
    };
    if (Object.keys(opts).length > 0) await actions.setStatus(key, choice, opts);
    else await actions.setStatus(key, choice);
  } else if (item.paused || isArchived) {
    if (item.paused) {
      if (isArchived) await actions.setPaused(key, false, { archived: false });
      else await actions.setPaused(key, false);
    } else if (isArchived) {
      await actions.setArchived(key, false);
    }
  }
}
