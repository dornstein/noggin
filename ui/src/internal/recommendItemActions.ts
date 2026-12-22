// Which actions the item card recommends. Everything about the choice lives
// here, so new rules only need this file: it knows the item's status and
// flags, what the card can offer, and what was used recently, and nothing
// about how the card looks.

import type { NogginNode } from '../types';
import type { StateChoice } from './StateButtons';
import { stateOf, type ItemState } from './StateGlyph';

const MAX_RECOMMENDED = 5;

export interface RecommendItemActionsInput {
  readonly item: Pick<NogginNode, 'status' | 'waiting' | 'paused' | 'archived'>;
  /** False when the item is read-only, so no state change is recommended. */
  readonly canChangeState: boolean;
  /** Command ids this item can run now, in the card's order. */
  readonly available: readonly string[];
  /** Command ids used recently, newest first. */
  readonly recent: readonly string[];
  /** Command ids the place showing the item is mainly for; always recommended, on top of the limit. */
  readonly always?: readonly string[];
  /** How many states and commands to recommend. */
  readonly limit?: number;
}

export interface RecommendedItemActions {
  /** State changes, shown first. */
  readonly states: readonly StateChoice[];
  /** Command ids: the pinned ones, the suggested skill, then the others in the card's order. */
  readonly commands: readonly string[];
}

/** The state changes that usually come next. Choosing `archived` on an archived item unarchives it. */
const NEXT_STATES: Record<ItemState, (item: RecommendItemActionsInput['item']) => readonly StateChoice[]> = {
  draft: () => ['pending'],
  ready: () => ['in_progress'],
  waiting: () => [],
  in_progress: () => ['done', 'paused'],
  paused: (item) => [item.status],
  done: () => ['archived'],
  archived: () => ['archived'],
};

const SKILL_FOR_STATE: Partial<Record<ItemState, string>> = {
  draft: 'skill:plan',
  ready: 'skill:build',
  in_progress: 'skill:validate',
};

/** Only these can be recommended; the rest are always one click away in the expanded card. */
export function isRecommendableCommand(id: string): boolean {
  return id === 'rename' || id === 'start-new-session' || id.startsWith('skill:');
}

export function recommendItemActions({
  item,
  canChangeState,
  available,
  recent,
  always = [],
  limit = MAX_RECOMMENDED,
}: RecommendItemActionsInput): RecommendedItemActions {
  const state = stateOf(item);
  const states = canChangeState ? NEXT_STATES[state](item).slice(0, limit) : [];
  const candidates = available.filter(isRecommendableCommand);
  const suggested = candidates.filter((id) => id === SKILL_FOR_STATE[state]).slice(0, limit - states.length);

  // Recent use first, then skills in card order for anyone without history.
  const wanted = new Set([
    ...recent.filter((id) => candidates.includes(id)),
    ...candidates.filter((id) => id.startsWith('skill:')),
  ]);
  for (const id of suggested) wanted.delete(id);
  const picked = new Set([...wanted].slice(0, limit - states.length - suggested.length));

  // Recent use decides what appears; the card's order decides where.
  return {
    states,
    commands: [...available.filter((id) => always.includes(id)), ...suggested, ...candidates.filter((id) => picked.has(id))],
  };
}
