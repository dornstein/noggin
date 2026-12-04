// The state icon's dropdown (tree rows and the details header): pick
// Ready (shown as Waiting while prerequisites are open), In progress,
// Paused, or Done. Done goes through `toggleDone`, so callers that pass
// gated actions still get the close dialog.

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { Item } from '@noggin/engine';
import type { NogginActions, NogginItemKey } from '../actions';
import { itemFor, prerequisitesOf } from '../treeOps';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { StateGlyph, STATE_NAME, type ItemState } from './StateGlyph';

type Choice = 'pending' | 'in_progress' | 'paused' | 'done';

export function StateMenu({ actions, itemKey, state, className, size }: {
  actions: NogginActions;
  itemKey: NogginItemKey;
  /** The state the trigger shows. */
  state: ItemState;
  className: string;
  size?: number;
}) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger
        className={cn(className, state)}
        title={`${STATE_NAME[state]} \u2014 change state`}
        aria-label={`State: ${STATE_NAME[state]}`}
        // Keep the click from selecting the tree row underneath.
        onClick={(e) => e.stopPropagation()}
      >
        <StateGlyph state={state} size={size} />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="ctx-menu noggin-state-menu"
          align="start"
          sideOffset={2}
          collisionPadding={8}
          // React bubbles portal events to the row; keep keys and clicks
          // from reaching the tree (see TreeRowContextMenu).
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <StateChoices actions={actions} itemKey={itemKey} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function StateChoices({ actions, itemKey }: { actions: NogginActions; itemKey: NogginItemKey }) {
  const item = itemFor(actions.noggin, itemKey);
  if (!item) return null;
  const current: Choice = item.status === 'done' ? 'done' : item.paused ? 'paused' : item.status;
  const waiting = prerequisitesOf(actions.noggin, itemKey).some((p) => p.status !== 'done');
  const choices: Array<[Choice, ItemState]> = [
    ['pending', waiting ? 'waiting' : 'ready'],
    ['in_progress', 'in_progress'],
    ['paused', 'paused'],
    ['done', 'done'],
  ];
  return (
    <DropdownMenu.RadioGroup
      value={current}
      onValueChange={(v) => void setChoice(actions, itemKey, item, v as Choice)}
    >
      {choices.map(([value, shown]) => (
        <DropdownMenu.RadioItem key={value} value={value} className="ctx-item">
          <span className={cn('noggin-state', shown)}><StateGlyph state={shown} /></span>
          <span className="ctx-label">{STATE_NAME[shown]}</span>
          <DropdownMenu.ItemIndicator className="noggin-state-menu-tick">
            <Icon name="check" />
          </DropdownMenu.ItemIndicator>
        </DropdownMenu.RadioItem>
      ))}
    </DropdownMenu.RadioGroup>
  );
}

async function setChoice(actions: NogginActions, key: NogginItemKey, item: Item, choice: Choice): Promise<void> {
  const isDone = item.status === 'done';
  if (choice === 'done') {
    if (!isDone) await actions.toggleDone(key, false);
    return;
  }
  if (choice === 'paused') {
    // A done item can't be paused; reopen it first.
    if (isDone) await actions.setStatus(key, 'pending');
    if (!item.paused) await actions.setPaused(key, true);
    return;
  }
  if (item.paused) await actions.setPaused(key, false);
  if (item.status !== choice) await actions.setStatus(key, choice);
}
