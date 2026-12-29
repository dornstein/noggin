// Everything | This chat ▾: shows every item, or just those associated with
// one collaborator. Sits beside the view's name, in every view.

import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { Collaborator, Noggin } from '@noggin/engine';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { collaboratorDisplayName, collaboratorIcon, type ItemActivity } from '../activity';
import { useCollaboratorPresence } from '../collaboratorPresence';
import { cardOnlyCollaborators, partitionCollaborators } from '../NogginCollaborators';
import { useNotificationsForNoggin } from '../NogginNotificationsProvider';
import { CollaboratorAvatar, ConnectedPlugIcon } from './CollaboratorAvatar';
import { EVERYTHING, scopedCollaboratorId, useConnectedCollaboratorId, type CollaboratorScope } from './collaboratorScope';

const THIS_CHAT = 'This chat';

function CollaboratorLabel({ collaborator }: { collaborator: Collaborator }) {
  const { id, name, icon, color } = collaborator;
  return (
    <>
      <CollaboratorAvatar by={id} icon={collaboratorIcon(id, icon)} color={color} presence="inactive" connected={false} />
      <span className="noggin-scope-name">{name || collaboratorDisplayName(id)}</span>
    </>
  );
}

function ConnectedLabel() {
  return (
    <>
      <ConnectedPlugIcon className="noggin-scope-plug" />
      <span className="noggin-scope-name">{THIS_CHAT}</span>
    </>
  );
}

const Tick = () => <span className="ctx-icon"><span className="ctx-icon-tick" /></span>;

export function CollaboratorScopeSwitch({ noggin, activity, scope, onScopeChange }: {
  noggin: Noggin;
  activity?: ItemActivity;
  scope: CollaboratorScope;
  onScopeChange: (scope: CollaboratorScope) => void;
}) {
  const connectedId = useConnectedCollaboratorId();
  const livePresence = useCollaboratorPresence();
  const { byCollaboratorId } = useNotificationsForNoggin(noggin.location);
  const saved = noggin.collaborators ?? [];
  const all = [...saved, ...cardOnlyCollaborators(noggin, saved, byCollaboratorId)];
  const others = all.filter((c) => !c.archived && c.id !== connectedId);

  const shownId = scopedCollaboratorId(scope, connectedId);
  const showsConnected = shownId !== null && shownId === connectedId;
  const other = shownId === null || showsConnected
    ? null
    : all.find((c) => c.id === shownId) ?? { id: shownId, color: null };
  if (!connectedId && others.length === 0 && !other) return null;

  const { inline, overflow } = partitionCollaborators(noggin, others, activity, Date.now(), livePresence);
  const pick = (id: string) => onScopeChange(id === connectedId ? { kind: 'connected' } : { kind: 'collaborator', id });

  return (
    <div className="noggin-scope" role="group" aria-label="Whose items to show">
      <button
        type="button"
        className="noggin-scope-btn noggin-scope-half"
        aria-pressed={shownId === null}
        title="Show every item"
        onClick={() => onScopeChange(EVERYTHING)}
      >
        Everything
      </button>
      <span className="noggin-scope-half noggin-scope-who" data-selected={shownId !== null || undefined}>
        {connectedId && !other && (
          <button
            type="button"
            className="noggin-scope-btn"
            aria-pressed={showsConnected}
            title="Show only what this chat has worked on"
            onClick={() => pick(connectedId)}
          >
            <ConnectedLabel />
          </button>
        )}
        {(others.length > 0 || other) && (
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                className={cn('noggin-scope-btn', connectedId && !other && 'noggin-scope-btn--chevron')}
                aria-label={other ? undefined : 'Choose a person or chat'}
                title="Show only what one person or chat has worked on"
              >
                {other
                  ? <CollaboratorLabel collaborator={other} />
                  : !connectedId && <span className="noggin-scope-name">Choose…</span>}
                <Icon name="chevron-down" className="noggin-scope-chevron" />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                className="ctx-menu noggin-scope-menu"
                align="end"
                sideOffset={4}
                collisionPadding={8}
                onKeyDown={(event) => event.stopPropagation()}
              >
                <DropdownMenu.RadioGroup value={shownId ?? ''} onValueChange={pick}>
                  {connectedId && (
                    <>
                      <DropdownMenu.RadioItem className="ctx-item ctx-item-toggle" value={connectedId}>
                        <Tick /><ConnectedLabel />
                      </DropdownMenu.RadioItem>
                      {others.length > 0 && <DropdownMenu.Separator className="ctx-sep" />}
                    </>
                  )}
                  {[...inline, ...overflow].map(({ collaborator }) => (
                    <DropdownMenu.RadioItem key={collaborator.id} className="ctx-item ctx-item-toggle" value={collaborator.id}>
                      <Tick /><CollaboratorLabel collaborator={collaborator} />
                    </DropdownMenu.RadioItem>
                  ))}
                </DropdownMenu.RadioGroup>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        )}
      </span>
    </div>
  );
}
