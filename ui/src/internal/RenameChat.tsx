// Renaming a chat in place, by double-clicking its name on a pill or card. There's
// one field, over the name, instead of one in each pill and card: they can move, or
// be redrawn, while the user is typing.

import {
  createContext, useCallback, useContext, useMemo, useRef, useState,
  type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode,
} from 'react';
import * as Popover from '@radix-ui/react-popover';
import type { Noggin } from '@noggin/engine';
import type { ConnectedSessionInfo } from '../collaboratorPresence';
import { collaboratorSpot, startWork, useIsWaiting, type WorkOptions } from '../work.js';
import { useMayFinish } from '../WorkIndicator';

/** Renames the chat behind a collaborator. */
export type RenameChatHandler = (
  collaboratorId: string,
  name: string,
  noggin: Noggin,
  opts: WorkOptions,
) => Promise<void>;

/** The longest a chat's name may be. */
const MAX_NAME_LENGTH = 200;
const FIELD_HEIGHT = 22;
/** The field's own padding and border, so its text starts where the name did. */
const FIELD_INSET = 6;
const MIN_FIELD_WIDTH = 120;

interface Editing {
  readonly by: string;
  readonly name: string;
  readonly noggin: Noggin;
  readonly nameEl: HTMLElement;
}

interface RenameChatContextValue {
  readonly canRename: (noggin: Noggin, by: string) => boolean;
  readonly edit: (editing: Editing) => void;
  readonly editing: Editing | null;
  /** Collaborator id -> the name its chat is being given. */
  readonly newNames: ReadonlyMap<string, string>;
  /** True just while focus goes back to where it was, which isn't the user asking for a card. */
  readonly isReturningFocus: () => boolean;
}

const RenameChatContext = createContext<RenameChatContextValue>({
  canRename: () => false,
  edit: () => {},
  editing: null,
  newNames: new Map(),
  isReturningFocus: () => false,
});

export interface ChatRenaming {
  /** The name to show, which is the new one from the moment it's entered. */
  readonly name: string;
  readonly canRename: boolean;
  /** For the name, or a pill around it. The name needs `data-chat-name`. */
  readonly triggerProps: Pick<HTMLAttributes<HTMLElement>, 'onDoubleClick' | 'onKeyDown'>;
}

/** What a pill or card needs for its chat to be renamed there. Without a noggin, it can't be. */
export function useChatRenaming(noggin: Noggin | null | undefined, by: string | undefined, name: string): ChatRenaming {
  const { canRename, edit, newNames } = useContext(RenameChatContext);
  const isWaiting = useIsWaiting(collaboratorSpot(by ?? ''), 'rename');
  const shownName = (by && newNames.get(by)) ?? name;
  if (!noggin || !by || !canRename(noggin, by)) return { name: shownName, canRename: false, triggerProps: {} };

  const start = (e: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const within = e.currentTarget;
    const nameEl = within.matches('[data-chat-name]') ? within : within.querySelector<HTMLElement>('[data-chat-name]');
    if (nameEl && !isWaiting) edit({ by, name: shownName, noggin, nameEl });
  };
  return {
    name: shownName,
    canRename: true,
    triggerProps: {
      onDoubleClick: start,
      onKeyDown: (e) => { if (e.key === 'F2') start(e); },
    },
  };
}

/** For a hover card: `renamingEl` is the name being changed, on that card or anywhere else. */
export function useRenamingGuard(): { renamingEl: HTMLElement | null; isReturningFocus: () => boolean } {
  const { editing, isReturningFocus } = useContext(RenameChatContext);
  return { renamingEl: editing?.nameEl ?? null, isReturningFocus };
}

export function RenameChatProvider({ sessions, connectedSession, onRenameChat, children }: {
  sessions: ReadonlyMap<string, ConnectedSessionInfo>;
  connectedSession: ConnectedSessionInfo | null;
  onRenameChat?: RenameChatHandler;
  children: ReactNode;
}) {
  const mayFinish = useMayFinish();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [newNames, setNewNames] = useState<ReadonlyMap<string, string>>(new Map());
  const returningFocus = useRef(false);
  const isReturningFocus = useCallback(() => returningFocus.current, []);

  const canRename = useCallback((noggin: Noggin, by: string) => {
    if (!onRenameChat || noggin.readOnly) return false;
    const session = sessions.get(by) ?? (connectedSession?.collaboratorId?.trim() === by ? connectedSession : undefined);
    return Boolean(session && !session.isArchived);
  }, [sessions, connectedSession, onRenameChat]);

  const save = ({ by, noggin }: Editing, name: string) => {
    if (!onRenameChat) return;
    void startWork({ spot: collaboratorSpot(by), name: 'rename', doing: 'Renaming chat', mayFinish }, async (signal) => {
      setNewNames((names) => new Map(names).set(by, name));
      try {
        await onRenameChat(by, name, noggin, { signal });
      } finally {
        setNewNames((names) => new Map([...names].filter(([id]) => id !== by)));
      }
    });
  };

  const value = useMemo(
    () => ({ canRename, edit: setEditing, editing, newNames, isReturningFocus }),
    [canRename, editing, newNames, isReturningFocus],
  );

  return (
    <RenameChatContext.Provider value={value}>
      {children}
      {editing && (
        <ChatNameField
          editing={editing}
          onEnd={(name) => {
            setEditing(null);
            if (name && name !== editing.name) save(editing, name);
          }}
          returnFocusTo={(el) => {
            returningFocus.current = true;
            el.focus({ preventScroll: true });
            returningFocus.current = false;
          }}
        />
      )}
    </RenameChatContext.Provider>
  );
}

/** Where the name is, or was when its pill or card went away. */
function useNameAnchor(nameEl: HTMLElement) {
  const rect = useRef(nameEl.getBoundingClientRect());
  return useRef({
    contextElement: nameEl,
    getBoundingClientRect: () => {
      if (nameEl.isConnected) rect.current = nameEl.getBoundingClientRect();
      return rect.current;
    },
  });
}

function ChatNameField({ editing, onEnd, returnFocusTo }: {
  editing: Editing;
  /** Given what was entered, or nothing when the user backs out. */
  onEnd: (name?: string) => void;
  returnFocusTo: (el: HTMLElement) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const hasEnded = useRef(false);
  const focusedBefore = useRef(document.activeElement);
  const endedByKey = useRef(false);
  const anchorRef = useNameAnchor(editing.nameEl);
  const { width, height } = anchorRef.current.getBoundingClientRect();
  const [{ fontSize, fontWeight }] = useState(() => getComputedStyle(editing.nameEl));

  const end = (name?: string) => {
    if (hasEnded.current) return;
    hasEnded.current = true;
    onEnd(name);
  };
  const enter = () => end(inputRef.current?.value.trim());

  return (
    <Popover.Root open>
      <Popover.Anchor virtualRef={anchorRef} />
      <Popover.Portal>
        <Popover.Content
          className="noggin-chat-rename"
          aria-label="Rename chat"
          side="bottom"
          align="start"
          // Over the name, not below it.
          sideOffset={-(height + FIELD_HEIGHT) / 2}
          alignOffset={-FIELD_INSET}
          collisionPadding={4}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus({ preventScroll: true });
            inputRef.current?.select();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const el = focusedBefore.current;
            if (endedByKey.current && el instanceof HTMLElement && el.isConnected) returnFocusTo(el);
          }}
          onEscapeKeyDown={(e) => {
            e.preventDefault();
            endedByKey.current = true;
            end();
          }}
          onPointerDownOutside={enter}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            endedByKey.current = true;
            enter();
          }}
        >
          <input
            ref={inputRef}
            type="text"
            aria-label="Chat name"
            defaultValue={editing.name}
            maxLength={MAX_NAME_LENGTH}
            spellCheck={false}
            autoComplete="off"
            style={{ height: FIELD_HEIGHT, minWidth: Math.max(MIN_FIELD_WIDTH, width + 2 * FIELD_INSET), fontSize, fontWeight }}
            onBlur={(e) => {
              // A menu the card came from takes focus when the pointer crosses it.
              const isPassingMenu = !hasEnded.current && e.relatedTarget?.closest('[role="menu"]');
              if (isPassingMenu) e.currentTarget.focus({ preventScroll: true });
              else enter();
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
