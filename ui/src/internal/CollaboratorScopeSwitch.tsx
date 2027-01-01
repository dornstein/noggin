// Everything | This chat ▾: shows every item, or one collaborator's items and
// everything under them. Sits beside the view's name, in every view.

import { useRef, useState, type CSSProperties } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { Collaborator, Noggin } from '@noggin/engine';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { collaboratorColor, collaboratorIcon, presenceOf, type ItemActivity } from '../activity';
import { useCollaboratorPresence, useConnectedSession } from '../collaboratorPresence';
import { cardOnlyCollaborators, partitionCollaborators } from '../NogginCollaborators';
import { useNotificationsForNoggin } from '../NogginNotificationsProvider';
import { CollaboratorAvatar, ConnectedPlugIcon } from './CollaboratorAvatar';
import { CollaboratorHoverCard } from './CollaboratorHoverCard';
import { useChatRenaming } from './RenameChat';
import { useCollaboratorNamer } from '../you';
import { EVERYTHING, scopedCollaboratorId, useConnectedCollaboratorId, type CollaboratorScope } from './collaboratorScope';

const THIS_CHAT = 'This chat';
const ALL_ACTIVITY = { kind: 'all' } as const;

function CollaboratorLabel({ collaborator, label, eyebrow, canRename }: {
  collaborator: Collaborator;
  label: string;
  eyebrow?: string;
  canRename?: boolean;
}) {
  const { id, name, icon, color } = collaborator;
  return (
    <>
      <CollaboratorAvatar by={id} icon={collaboratorIcon(id, icon, name)} color={color} presence="inactive" connected={false} />
      <span className="noggin-scope-text">
        {eyebrow && <span className="noggin-scope-eyebrow">{eyebrow}</span>}
        <span className="noggin-scope-name" data-chat-name={canRename || undefined}>{label}</span>
      </span>
    </>
  );
}

/** "This chat", with which chat that is below it once it has a name. */
function ConnectedLabel({ chat }: { chat: Collaborator | null }) {
  return (
    <>
      <ConnectedPlugIcon className="noggin-scope-plug" />
      <span className="noggin-scope-text">
        <span className="noggin-scope-name">{THIS_CHAT}</span>
        {chat && <span className="noggin-scope-detail"><CollaboratorLabel collaborator={chat} label={chat.name!} /></span>}
      </span>
    </>
  );
}

const Tick = () => <span className="ctx-icon"><span className="ctx-icon-tick" /></span>;

export function CollaboratorScopeSwitch({ noggin, activity, scope, onScopeChange, onSelectItem }: {
  noggin: Noggin;
  activity?: ItemActivity;
  scope: CollaboratorScope;
  onScopeChange: (scope: CollaboratorScope) => void;
  onSelectItem?: (itemKey: string) => void;
}) {
  const nameOf = useCollaboratorNamer(noggin);
  const [cardOpen, setCardOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const isMenuReturningFocus = useRef(false);
  const connectedId = useConnectedCollaboratorId();
  const connectedTitle = useConnectedSession()?.title?.trim();
  const livePresence = useCollaboratorPresence();
  const { byCollaboratorId } = useNotificationsForNoggin(noggin.location);
  const saved = noggin.collaborators ?? [];
  const all = [...saved, ...cardOnlyCollaborators(noggin, saved, byCollaboratorId)];
  const others = all.filter((c) => !c.archived && c.id !== connectedId);
  const savedConnected = all.find((c) => c.id === connectedId);
  const connectedName = savedConnected?.name || connectedTitle;
  const connectedChat: Collaborator | null = connectedId && connectedName
    ? { color: null, ...savedConnected, id: connectedId, name: connectedName }
    : null;
  const connectedLabel = connectedChat ? `${THIS_CHAT}: ${connectedName}` : undefined;

  const shownId = scopedCollaboratorId(scope, connectedId);
  const showsConnected = shownId !== null && shownId === connectedId;
  const other = shownId === null || showsConnected
    ? null
    : all.find((c) => c.id === shownId) ?? { id: shownId, color: null };
  const named = other ?? connectedChat;
  const renaming = useChatRenaming(noggin, named?.id, named ? nameOf(named.id, named.name) : '');
  if (!connectedId && others.length === 0 && !other) return null;
  // A double-click can't rename from a button that opens a menu, so then only the arrow opens it.
  const nameButtonId = other ? (renaming.canRename ? other.id : null) : connectedId;
  const pillLabel = named && (
    <CollaboratorLabel
      collaborator={named}
      label={renaming.name}
      eyebrow={other ? undefined : THIS_CHAT}
      canRename={renaming.canRename}
    />
  );
  const pillColor = named?.color ?? null;
  const hasMenu = others.length > 0 || other !== null;

  const { inline, overflow } = partitionCollaborators(noggin, others, activity, Date.now(), livePresence);
  const pick = (id: string) => onScopeChange(id === connectedId ? { kind: 'connected' } : { kind: 'collaborator', id });

  // The card says more than a native tooltip would, and both would show.
  const pill = (
    <span
      className="noggin-scope-pill noggin-scope-who"
      data-selected={shownId !== null || undefined}
      data-has-color={pillColor !== null || undefined}
      style={pillColor !== null
        ? { '--noggin-chip-color': collaboratorColor(undefined, pillColor) } as CSSProperties
        : undefined}
      onFocus={(event) => {
        // Keeps the card from opening just because the menu closed.
        if (isMenuReturningFocus.current) event.preventDefault();
      }}
    >
      {nameButtonId && (
        <button
          type="button"
          className="noggin-scope-btn"
          aria-pressed={shownId === nameButtonId}
          aria-label={named && !other ? `${THIS_CHAT}: ${renaming.name}` : undefined}
          title={named ? undefined : 'Show what this chat worked on and everything under it'}
          onClick={() => pick(nameButtonId)}
          {...renaming.triggerProps}
        >
          {pillLabel ?? <ConnectedLabel chat={null} />}
        </button>
      )}
      {hasMenu && (
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className={cn('noggin-scope-btn', nameButtonId && 'noggin-scope-btn--chevron')}
            aria-label={other && !nameButtonId ? undefined : 'Choose a person or chat'}
            title={named ? undefined : 'Show what one person or chat worked on and everything under it'}
          >
            {!nameButtonId && (pillLabel ?? <span className="noggin-scope-name">Choose…</span>)}
            <Icon name="chevron-down" className="noggin-scope-chevron" />
          </button>
        </DropdownMenu.Trigger>
      )}
    </span>
  );

  return (
    <div className="noggin-scope" role="group" aria-label="Whose items to show" data-tall={connectedChat ? true : undefined}>
      <button
        type="button"
        className="noggin-scope-btn noggin-scope-pill"
        aria-pressed={shownId === null}
        data-selected={shownId === null || undefined}
        title="Show every item"
        onClick={() => onScopeChange(EVERYTHING)}
      >
        Everything
      </button>
      <DropdownMenu.Root
        modal={false}
        open={menuOpen}
        onOpenChange={(open) => {
          setMenuOpen(open);
          setCardOpen(false);
        }}
      >
        {named ? (
          <CollaboratorHoverCard
            noggin={noggin}
            by={named.id}
            name={renaming.name}
            icon={collaboratorIcon(named.id, named.icon, named.name)}
            color={named.color}
            presence={presenceOf(noggin, named.id, livePresence.get(named.id))}
            scope={ALL_ACTIVITY}
            open={cardOpen && !menuOpen}
            onOpenChange={setCardOpen}
            onSelectItem={onSelectItem}
          >
            {pill}
          </CollaboratorHoverCard>
        ) : pill}
        {/* Outside the pill, so pointing at the menu doesn't count as pointing at the pill. */}
        {hasMenu && (
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className="ctx-menu noggin-scope-menu"
              align="end"
              sideOffset={4}
              collisionPadding={8}
              onKeyDown={(event) => event.stopPropagation()}
              onCloseAutoFocus={() => {
                isMenuReturningFocus.current = true;
                queueMicrotask(() => { isMenuReturningFocus.current = false; });
              }}
            >
              <DropdownMenu.RadioGroup value={shownId ?? ''} onValueChange={pick}>
                {connectedId && (
                  <>
                    <DropdownMenu.RadioItem
                      className="ctx-item ctx-item-toggle noggin-scope-connected"
                      value={connectedId}
                      aria-label={connectedLabel}
                    >
                      <Tick /><ConnectedLabel chat={connectedChat} />
                    </DropdownMenu.RadioItem>
                    {others.length > 0 && <DropdownMenu.Separator className="ctx-sep" />}
                  </>
                )}
                {[...inline, ...overflow].map(({ collaborator }) => (
                  <DropdownMenu.RadioItem key={collaborator.id} className="ctx-item ctx-item-toggle" value={collaborator.id}>
                    <Tick /><CollaboratorLabel collaborator={collaborator} label={nameOf(collaborator.id, collaborator.name)} />
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        )}
      </DropdownMenu.Root>
    </div>
  );
}
