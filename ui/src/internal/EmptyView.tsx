// What a view shows when it has nothing to list: why, in plain words, and a
// button to undo each thing that's narrowing it. Shared by every view.

import { isPersonId, type Noggin } from '@noggin/engine';
import { cn } from '../cn';
import { useNotificationsForNoggin } from '../NogginNotificationsProvider';
import type { NogginNode } from '../types';
import { collaboratorSpot, useIsWaiting } from '../work.js';
import { useCollaboratorNamer, type CollaboratorNamer } from '../you';
import { useArchiveSession } from './ArchiveSession';
import {
  nodeMatchesSearch,
  parseHiddenStates,
  statesHiding,
  WAITING_GATED_STATES,
  type CollaboratorFilter,
  type HiddenStateEntry,
} from './collaboratorFilter';
import { useConnectedCollaboratorId } from './collaboratorScope';
import { STATE_NAME, stateOf, type ItemState } from './StateGlyph';

/** Undoes what narrows a view. */
export interface FilterActions {
  readonly clearSearch: () => void;
  readonly showEverything: () => void;
  readonly showStates: (states: readonly ItemState[]) => void;
}

export interface EmptyViewContext {
  readonly noggin: Noggin;
  readonly nodes: readonly NogginNode[];
  readonly collaborator?: CollaboratorFilter | null;
  readonly search?: string;
  readonly hiddenStates?: readonly HiddenStateEntry[];
  /** What the view lists. Pulse lists changes. */
  readonly lists?: 'items' | 'changes';
  /** Set when the view shows only one item and what's under it. */
  readonly itemFilter?: { readonly key: string; readonly onClear: () => void } | null;
}

export interface EmptyViewMessage {
  readonly title: string;
  readonly detail?: string;
  /** The hidden states keeping items out of sight. */
  readonly hiddenBy: readonly ItemState[];
}

const COUNT_ORDER: readonly ItemState[] = ['in_progress', 'ready', 'waiting', 'draft', 'paused', 'done', 'archived'];

interface Who {
  /** After "from". */
  readonly from: string;
  readonly hasNot: string;
  /** Before "worked on". */
  readonly pronoun: string;
}

function whoOf(noggin: Noggin, id: string, connectedId: string | null, nameOf: CollaboratorNamer): Who {
  if (id === connectedId) return { from: 'this chat', hasNot: "This chat hasn't", pronoun: 'it' };
  const name = nameOf(id, noggin.collaborators?.find((c) => c.id === id)?.name);
  if (name === 'you') return { from: 'you', hasNot: "You haven't", pronoun: 'you' };
  return { from: name, hasNot: `${name} hasn't`, pronoun: isPersonId(id) ? 'they' : 'it' };
}

function lineageOf(nodes: readonly NogginNode[], key: string): NogginNode[] | null {
  for (const node of nodes) {
    if (typeof node.linkTo === 'string') continue;
    if (node.key === key) return [node];
    const below = lineageOf(node.children, key);
    if (below) return [node, ...below];
  }
  return null;
}

/** The state that keeps an item out of sight: its own, or one it's under. */
function countedState(lineage: readonly NogginNode[]): ItemState {
  const states = lineage.map(stateOf);
  const own = states[states.length - 1]!;
  if (states.includes('archived')) return 'archived';
  if (states.includes('paused')) return 'paused';
  return states.includes('waiting') && WAITING_GATED_STATES.has(own) ? 'waiting' : own;
}

/** True when the collaborator's inherited branches contain work that is not done or archived. */
export function hasUnfinishedAssociatedWork(
  nodes: readonly NogginNode[],
  collaborator: CollaboratorFilter,
): boolean {
  const visit = (list: readonly NogginNode[], underArchived: boolean): boolean => {
    for (const node of list) {
      if (typeof node.linkTo === 'string') continue;
      const state = stateOf(node);
      const archived = underArchived || state === 'archived';
      if (collaborator.hasItem(node.key) && !archived && state !== 'done') return true;
      if (visit(node.children, archived)) return true;
    }
    return false;
  };
  return visit(nodes, false);
}

/** "Both items it worked on are archived." or "It worked on 3 items: 2 done, 1 archived." */
function countsSentence(counts: ReadonlyMap<ItemState, number>, term: string, who: Who | null): string {
  const present = COUNT_ORDER.filter((state) => counts.has(state));
  const total = present.reduce((sum, state) => sum + counts.get(state)!, 0);
  if (present.length === 1) {
    const state = STATE_NAME[present[0]!].toLowerCase();
    const noun = term ? (total === 1 ? 'match' : 'matches') : (total === 1 ? 'item' : 'items');
    const whose = !term && who ? ` ${who.pronoun} worked on` : '';
    if (total === 1) return `The only ${noun}${whose} is ${state}.`;
    return `${total === 2 ? 'Both' : `All ${total}`} ${noun}${whose} are ${state}.`;
  }
  const list = present.map((state) => `${counts.get(state)} ${STATE_NAME[state].toLowerCase()}`).join(', ');
  if (term) return `${total} items match: ${list}.`;
  if (!who) return `${total} items: ${list}.`;
  return `${who.pronoun[0]!.toUpperCase()}${who.pronoun.slice(1)} worked on ${total} items: ${list}.`;
}

/** Why a view that came up empty is empty. Only call it when it did. */
export function emptyViewMessage(
  { noggin, nodes, collaborator, search = '', hiddenStates, lists = 'items', itemFilter }: EmptyViewContext,
  connectedId: string | null,
  nameOf: CollaboratorNamer,
): EmptyViewMessage {
  const text = search.trim();
  const term = text.toLowerCase();
  const who = collaborator ? whoOf(noggin, collaborator.id, connectedId, nameOf) : null;
  const from = who ? ` from ${who.from}` : '';

  if (lists === 'changes') {
    const matching = text ? ` match “${text}”` : '';
    return { title: `No recent changes${from}${matching}`, hiddenBy: [] };
  }
  if (nodes.length === 0) return { title: 'This noggin has no items', hiddenBy: [] };

  const parsed = parseHiddenStates(hiddenStates);
  const counts = new Map<ItemState, number>();
  const hiddenBy = new Set<ItemState>();
  const visit = (list: readonly NogginNode[], above: readonly NogginNode[]) => {
    for (const node of list) {
      if (typeof node.linkTo === 'string') continue;
      const lineage = [...above, node];
      if (nodeMatchesSearch(node, term) && (!collaborator || collaborator.hasDirectItem(node.key))) {
        const state = countedState(lineage);
        counts.set(state, (counts.get(state) ?? 0) + 1);
        for (const hiding of statesHiding(lineage, parsed)) hiddenBy.add(hiding);
      }
      visit(node.children, lineage);
    }
  };
  const filtered = itemFilter ? lineageOf(nodes, itemFilter.key) : null;
  if (filtered) visit(filtered.slice(-1), filtered.slice(0, -1));
  else visit(nodes, []);

  const under = filtered ? ' under this item' : '';
  if (counts.size === 0) {
    if (text) return { title: `Nothing${from}${under} matches “${text}”`, hiddenBy: [] };
    if (who && !filtered) return { title: `${who.hasNot} worked on anything yet`, hiddenBy: [] };
    return { title: `Nothing${from}${under}`, hiddenBy: [] };
  }

  const reason = { detail: countsSentence(counts, term, who), hiddenBy: [...hiddenBy] };
  if (text) return { title: `Nothing to show${from}${under} for “${text}”`, ...reason };
  if (filtered) return { title: `Nothing to show${from}${under}`, hiddenBy: reason.hiddenBy };
  if (counts.size === 1 && counts.has('archived')) return { title: who ? `Nothing left${from}` : 'Nothing left here', ...reason };
  if (who) return { title: `Nothing to show${from}`, ...reason };
  return { title: hiddenBy.size > 0 ? 'Every item is hidden' : 'Nothing to show here', ...reason };
}

export function EmptyView({ filterActions, className, ...context }: EmptyViewContext & {
  filterActions?: FilterActions;
  className?: string;
}) {
  const { archiveActionFor } = useArchiveSession();
  const scopedNotifications = useNotificationsForNoggin(context.noggin.location);
  const collaboratorId = context.collaborator?.id;
  const archiveAction = collaboratorId ? archiveActionFor(context.noggin, collaboratorId) : null;
  const isArchiving = useIsWaiting(collaboratorSpot(collaboratorId ?? ''), 'archive');
  const canOfferArchive = Boolean(
    context.collaborator
    && archiveAction
    && archiveAction.label !== 'Archive'
    && !context.search?.trim()
    && !context.itemFilter
    && !hasUnfinishedAssociatedWork(context.nodes, context.collaborator)
    && (scopedNotifications.byCollaboratorId.get(context.collaborator.id)?.length ?? 0) === 0,
  );
  const message = emptyViewMessage(context, useConnectedCollaboratorId(), useCollaboratorNamer(context.noggin));
  const detail = message.detail ?? (canOfferArchive && context.lists === 'changes' ? 'It has no unfinished work.' : undefined);
  const { title, hiddenBy } = message;
  const { itemFilter } = context;
  const buttons: Array<{
    label: string;
    onClick: () => void;
    primary?: boolean;
    disabled?: boolean;
    title?: string;
  }> = [];
  if (canOfferArchive && archiveAction) {
    buttons.push({
      label: archiveAction.label,
      onClick: archiveAction.run,
      primary: true,
      disabled: isArchiving || Boolean(archiveAction.disabledReason),
      title: archiveAction.disabledReason,
    });
  }
  if (context.search?.trim() && filterActions) buttons.push({ label: 'Clear search', onClick: filterActions.clearSearch });
  if (itemFilter) buttons.push({ label: 'Clear item filter', onClick: itemFilter.onClear });
  if (hiddenBy.length > 0 && filterActions) {
    buttons.push({ label: 'Show hidden items', onClick: () => filterActions.showStates(hiddenBy) });
  }
  if (context.collaborator && filterActions) buttons.push({ label: 'Show everything', onClick: filterActions.showEverything });
  return (
    <div className={cn('noggin-empty-view', className)}>
      <div role="status">
        <div className="noggin-empty-view-title">{title}</div>
        {detail && <div className="noggin-empty-view-detail">{detail}</div>}
      </div>
      {buttons.length > 0 && (
        <div className="noggin-empty-view-actions">
          {buttons.map(({ label, onClick, primary, disabled, title: buttonTitle }) => (
            <button
              key={label}
              type="button"
              className={cn('noggin-dialog-btn', primary && 'primary')}
              title={buttonTitle}
              disabled={disabled}
              onClick={onClick}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
