// The details pane's Related panel: what the shown item is connected
// to, grouped by relationship. An item shows as its state glyph, title,
// and path. A link pointing at the item shows as a link icon, the title
// of the item it sits under (where it appears), and its path.

import { useId } from 'react';
import type { ReactNode } from 'react';
import type { NogginDetailsItem, NogginRelatedItem } from '../types';
import type { NogginActions } from '../actions';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { StateGlyph, STATE_NAME, stateOf } from './StateGlyph';

const untitled = (title: string) => title || '(untitled)';

/** True when the panel has anything to show for `item`. */
export function hasRelated(item: NogginDetailsItem): boolean {
  return !!(item.prerequisites?.length || item.prerequisiteFor?.length
    || item.linkTo || item.linkedFrom?.length);
}

export function RelatedPanel({ item, actions, onSelect }: {
  item: NogginDetailsItem;
  actions: NogginActions;
  onSelect?: (id: string) => void;
}) {
  // Prerequisites belong to the item, not to a link showing it.
  const itemKey = item.linkTo?.key ?? item.key;
  return (
    <aside className="noggin-related noggin-details-card" aria-label="Related">
      {!!item.prerequisites?.length && (
        <Group label="Prerequisites">
          {item.prerequisites.map((p) => (
            <ItemEntry
              key={p.key}
              item={p}
              onSelect={onSelect}
              remove={{
                label: `Remove prerequisite "${untitled(p.title)}"`,
                run: () => void actions.removePrerequisite(itemKey, p.key),
              }}
            />
          ))}
        </Group>
      )}
      {!!item.prerequisiteFor?.length && (
        <Group label="Prerequisite for">
          {item.prerequisiteFor.map((p) => (
            <ItemEntry
              key={p.key}
              item={p}
              onSelect={onSelect}
              remove={{
                label: `Remove as prerequisite of "${untitled(p.title)}"`,
                run: () => void actions.removePrerequisite(p.key, itemKey),
              }}
            />
          ))}
        </Group>
      )}
      {item.linkTo && (
        <Group label="Links to">
          <ItemEntry
            item={{
              key: item.linkTo.key,
              path: item.linkTo.path,
              title: item.title,
              status: item.status,
              ...(item.paused ? { paused: true } : {}),
              ...(item.archived ? { archived: true } : {}),
              waiting: item.waiting,
            }}
            onSelect={onSelect}
          />
        </Group>
      )}
      {!!item.linkedFrom?.length && (
        <Group label="Linked from">
          {item.linkedFrom.map((l) => {
            const where = l.parentTitle === undefined ? 'Top level' : `Under "${untitled(l.parentTitle)}"`;
            return (
              <Entry
                key={l.key}
                targetId={l.key}
                path={l.path}
                onSelect={onSelect}
                tooltip={where}
                label={l.path ? `${where}, ${l.path}` : where}
                marker={<Icon name="link" className="noggin-related-link-icon" />}
                text={l.parentTitle === undefined ? 'Top level' : untitled(l.parentTitle)}
                quiet={!l.parentTitle}
              />
            );
          })}
        </Group>
      )}
    </aside>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="noggin-related-group" aria-labelledby={id}>
      <h3 id={id} className="noggin-details-card-label">{label}</h3>
      <ul className="noggin-related-list">{children}</ul>
    </section>
  );
}

function ItemEntry({ item, onSelect, remove }: {
  item: NogginRelatedItem;
  onSelect?: (id: string) => void;
  remove?: { label: string; run: () => void };
}) {
  const state = stateOf(item);
  return (
    <Entry
      targetId={item.key}
      path={item.path}
      onSelect={onSelect}
      tooltip={untitled(item.title)}
      label={`${untitled(item.title)}, ${STATE_NAME[state].toLowerCase()}${item.path ? `, ${item.path}` : ''}`}
      marker={(
        <span className={cn('noggin-state', state)} role="img" aria-label={STATE_NAME[state]}>
          <StateGlyph state={state} />
        </span>
      )}
      text={untitled(item.title)}
      quiet={!item.title}
      done={state === 'done'}
      remove={remove}
    />
  );
}

// One line: marker, text, display path, and a slot for the remove button so
// paths line up across groups. Selecting passes the stable `targetId` (key).
function Entry({ targetId, path, onSelect, tooltip, label, marker, text, quiet, done, remove }: {
  targetId: string;
  path: string | null;
  onSelect?: (id: string) => void;
  tooltip: string;
  label: string;
  marker: ReactNode;
  text: string;
  quiet?: boolean;
  done?: boolean;
  remove?: { label: string; run: () => void };
}) {
  const body = (
    <>
      {marker}
      <span className={cn('noggin-related-text', quiet && 'quiet')}>{text}</span>
      {path && <span className="noggin-related-path">{path}</span>}
    </>
  );
  return (
    <li className={cn('noggin-related-entry', done && 'done')}>
      {onSelect && targetId ? (
        <button type="button" className="noggin-related-target" title={tooltip} aria-label={label} onClick={() => onSelect(targetId)}>
          {body}
        </button>
      ) : (
        <span className="noggin-related-target" title={tooltip}>{body}</span>
      )}
      {remove ? (
        <button
          type="button"
          className="noggin-details-iconbtn noggin-related-remove"
          onClick={remove.run}
          title={remove.label}
          aria-label={remove.label}
        >
          <Icon name="close" />
        </button>
      ) : (
        <span className="noggin-related-remove" aria-hidden="true" />
      )}
    </li>
  );
}
