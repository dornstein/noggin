// The item card: the actions for one item, the same everywhere they appear.
//
//   <ItemCardTools>    recommended actions and the expand chevron, in one
//                      tinted bubble on the selected row's title line
//   <ItemCardActions>  every action, in Item / State / Agent zones; shown
//                      under the title while the card is expanded
//   <ItemContextCard>  both, floating at the pointer on right-click
//
// Commands come from `buildItemCommands`, so labels, handlers, and disabled
// rules match the host menus. What's recommended is decided in
// recommendItemActions.ts.

import {
  cloneElement,
  Fragment,
  useCallback,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type HTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { useSkillExecution } from '../NogginSkillsProvider';
import { useSetting } from '../settings';
import type { TreeContextMenuEntry } from '../types';
import {
  buildItemCommands,
  isActionsReadOnly,
  type BuildItemCommandsOptions,
} from './itemCommands';
import { isRecommendableCommand, recommendItemActions } from './recommendItemActions';
import { resolveEffectiveSkillMode, SKILL_MODE_META } from './skillMenu';
import { SkillName } from './SkillName';
import { changeState, StateButtons, type StateChoice } from './StateButtons';
import { useIsStartingSession } from './startingSessions';
import { StateGlyph, STATE_NAME, type ItemState } from './StateGlyph';
import { renderRadixDropdownItem } from './TreeContextMenuView';

const MAX_RECENT_COMMANDS = 20;

type ItemEntry = Extract<TreeContextMenuEntry, { kind: 'item' }>;

/** What a row passes to its card: the same options its host menu is built from. */
export type ItemCardOptions = Omit<
  BuildItemCommandsOptions,
  'copyKey' | 'onCopyAsLink' | 'linkSourceKey' | 'onAfterMenuClick'
>;

export interface ItemCardProps {
  options: ItemCardOptions;
  /** -1 inside the tree, which handles the keyboard itself. */
  tabIndex?: number;
  /** Fired after any action runs (e.g. closing the floating card). */
  onAfterAction?: () => void;
  /** Fired when one of the card's dropdowns opens or closes. */
  onMenuOpenChange?: (open: boolean) => void;
}

interface ItemCardToolsProps extends ItemCardProps {
  /** How many states and commands to recommend (the usual number when omitted). */
  limit?: number;
  /** Where "all actions" opens when it isn't right below the title line. */
  popover?: { open: boolean; onToggle: (chevron: HTMLElement) => void };
  className?: string;
}

interface CardCommand {
  readonly id: string;
  readonly isSkill?: boolean;
  readonly label: string;
  readonly title: string;
  readonly icon?: string;
  /** Still running from an earlier click. */
  readonly busy?: boolean;
  readonly onClick: () => void;
}

const REVEAL = ['reveal-orient', 'reveal-natural', 'reveal-flow', 'reveal-timeline', 'reveal-markdown'];
const ADD = ['add-child', 'add-before', 'add-after'];
const MOVE = ['move-up', 'move-down', 'move-first', 'move-last', '-', 'demote', 'promote'];
const COPY = ['copy-link', 'copy-key'];
const PASTE = ['paste-link-after', 'paste-link-inside', 'add-prerequisite'];

/** Shorter names for entries whose dropdown button already says the verb. */
const CARD_LABELS: Record<string, string> = {
  'open-details': 'Details',
  'start-new-session': 'New session',
  'add-before': 'Sibling above',
  'add-after': 'Sibling below',
  demote: 'Indent',
  promote: 'Outdent',
  'copy-link': 'Reference',
  'copy-key': 'Item key',
  'paste-link-after': 'Link after',
  'paste-link-inside': 'Link inside',
  'add-prerequisite': 'As prerequisite',
};

function collectEntries(entries: readonly TreeContextMenuEntry[], out = new Map<string, ItemEntry>()) {
  for (const entry of entries) {
    if (entry.kind === 'item') out.set(entry.key, entry);
    else if (entry.kind === 'submenu') collectEntries(entry.entries, out);
  }
  return out;
}

function useItemCard({ options, onAfterAction }: ItemCardProps) {
  const { actions, key } = options;
  const [recent, setRecent] = useSetting('item.recentCommands');
  const { canRunInNestedSession, canRunInCurrentSession, runIn } = useSkillExecution();
  const mode = resolveEffectiveSkillMode(runIn, { canRunInNestedSession, canRunInCurrentSession });

  const { node, menuEntries, skillMenu, startNewSession } = buildItemCommands({
    ...options,
    onCopyAsLink: actions.copiedReference.set,
    linkSourceKey: actions.copiedReference.get(),
    onAfterMenuClick: onAfterAction,
  });
  const entries = collectEntries(menuEntries);
  const startingSession = useIsStartingSession(node?.linkTo ?? key);

  const record = (id: string) => {
    if (!isRecommendableCommand(id) || recent[0] === id) return;
    setRecent([id, ...recent.filter((other) => other !== id)].slice(0, MAX_RECENT_COMMANDS));
  };
  const command = (id: string): CardCommand | null => {
    const entry = entries.get(id);
    if (!entry || entry.disabled) return null;
    const label = CARD_LABELS[id] ?? entry.label;
    if (id === 'start-new-session' && startNewSession) {
      return {
        id,
        label,
        title: startingSession ? 'Starting new session…' : entry.label,
        icon: entry.icon,
        busy: startingSession,
        onClick: () => {
          record(id);
          options.onBeforeMenuClick?.();
          // A floating card stays open until then, so its button can show progress.
          void startNewSession().then(() => onAfterAction?.());
        },
      };
    }
    return { id, label, title: entry.label, icon: entry.icon, onClick: () => { record(id); entry.onClick(); } };
  };
  const skills: CardCommand[] = (skillMenu?.skills ?? []).map((skill) => {
    const id = `skill:${skill.name}`;
    const where = SKILL_MODE_META[mode].actionLabel;
    return {
      id,
      isSkill: true,
      label: skill.name,
      title: skill.description ? `${skill.description} (${where})` : where,
      onClick: () => {
        record(id);
        options.onBeforeMenuClick?.();
        skillMenu!.onRunSkill(skill, skillMenu!.target, mode);
        onAfterAction?.();
      },
    };
  });

  return { key, actions, node, entries, recent, command, skills, readOnly: isActionsReadOnly(actions) };
}

/** Clicks inside the card never select, open, or drag the row around it. */
const cardEvents: HTMLAttributes<HTMLElement> = {
  onClick: (e) => e.stopPropagation(),
  onDoubleClick: (e) => e.stopPropagation(),
  onKeyDown: (e) => e.stopPropagation(),
};
const keepFocus = (e: ReactMouseEvent) => {
  e.preventDefault();
  e.stopPropagation();
};

function CommandButton({ command, face, tabIndex, className }: {
  command: CardCommand;
  /** `icon` falls back to the label for commands that have no icon. */
  face: 'icon' | 'label' | 'both';
  tabIndex?: number;
  className?: string;
}) {
  const showIcon = face !== 'label' && Boolean(command.icon);
  return (
    <button
      type="button"
      className={cn('noggin-card-btn', className)}
      title={command.title}
      aria-label={command.isSkill ? `Run skill ${command.label}` : command.title}
      // Not `disabled`, which would drop keyboard focus and dim the spinner.
      aria-busy={command.busy || undefined}
      aria-disabled={command.busy || undefined}
      tabIndex={tabIndex}
      onMouseDown={keepFocus}
      onClick={command.busy ? undefined : command.onClick}
    >
      {showIcon && (command.busy
        ? <Icon name="loading" className="codicon-modifier-spin" />
        : <Icon name={command.icon!} />)}
      {(face !== 'icon' || !showIcon) && (
        command.isSkill ? <SkillName name={command.label} /> : <span>{command.label}</span>
      )}
    </button>
  );
}

/** Full-height line between groups inside a tinted zone. */
const Separator = () => <span className="noggin-card-sep" role="separator" />;
/** Slash between names inside one group. */
const MinorSeparator = () => <span className="noggin-card-minor" aria-hidden="true" />;

/**
 * Buttons that don't fit wrap out of sight, but their box keeps the width it
 * wrapped at, which leaves a gap. This narrows it to the buttons that show.
 */
function useHugFirstLine(contents: string) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    const row = box?.parentElement?.parentElement;
    if (!box || !row) return;
    const fit = () => {
      box.style.width = '';
      const rects = Array.from(box.children, (child) => child.getBoundingClientRect());
      const first = rects[0];
      // Nothing has a size while the card is in a hidden container.
      if (!first?.height) return;
      const shown = rects.filter((rect) => rect.top < first.bottom);
      if (shown.length < rects.length) box.style.width = `${Math.ceil(shown.at(-1)!.right - first.left)}px`;
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(row);
    return () => observer.disconnect();
  }, [contents]);
  return ref;
}

/** Recommended actions and the expand chevron, for the title line of a selected row. */
export function ItemCardTools(props: ItemCardToolsProps) {
  const { popover, limit, className } = props;
  const { key, actions, node, recent, command, skills, readOnly } = useItemCard(props);
  const [cardExpanded, setCardExpanded] = useSetting('item.cardExpanded');
  const expanded = popover ? popover.open : cardExpanded;
  // Fixed while the card stays up, so buttons don't move under the pointer.
  const [shownRecent] = useState(recent);
  const always = (props.options.contextCommands ?? []).filter((c) => c.recommended).map((c) => c.key);
  const commands = [...always.map(command), command('rename'), ...skills, command('start-new-session')]
    .filter((c): c is CardCommand => c !== null);
  const recommended = node && recommendItemActions({
    item: node,
    canChangeState: !readOnly,
    available: commands.map((c) => c.id),
    recent: shownRecent,
    always,
    limit,
  });
  const recommendedRef = useHugFirstLine([...recommended?.states ?? [], ...recommended?.commands ?? []].join());
  if (!node || !recommended) return null;
  const isSkill = (id: string | undefined) => id?.startsWith('skill:') === true;
  const shownState = (choice: StateChoice): ItemState => (
    choice === 'pending' ? (node.waiting ? 'waiting' : 'ready') : choice
  );
  const toggleLabel = expanded ? 'Show less' : 'Show all actions';

  return (
    <span className={cn('noggin-card-tools', className)} role="group" aria-label="Recommended actions" {...cardEvents}>
      <span ref={recommendedRef} className="noggin-card-recommended">
        {recommended.states.map((choice) => {
          const name = choice === 'archived' && node.archived ? 'Unarchive' : STATE_NAME[shownState(choice)];
          return (
            <button
              key={choice}
              type="button"
              className={cn('noggin-card-btn', 'noggin-state-button', shownState(choice))}
              title={name}
              aria-label={name}
              tabIndex={props.tabIndex}
              onMouseDown={keepFocus}
              onClick={() => {
                void changeState(actions, key, choice);
                props.onAfterAction?.();
              }}
            >
              <StateGlyph state={shownState(choice)} size={14} />
            </button>
          );
        })}
        {recommended.commands.map((id, i) => {
          const before = recommended.commands[i - 1];
          const mark = before === undefined
            ? (recommended.states.length > 0 ? <Separator /> : null)
            : (isSkill(before) && isSkill(id) ? <MinorSeparator /> : null);
          return (
            // The separator wraps out of sight together with the button after it.
            <span key={id} className="noggin-card-keep">
              {mark}
              <CommandButton command={commands.find((c) => c.id === id)!} face="icon" tabIndex={props.tabIndex} />
            </span>
          );
        })}
      </span>
      {recommended.states.length + recommended.commands.length > 0 && <Separator />}
      <button
        type="button"
        className="noggin-card-toggle"
        title={toggleLabel}
        aria-label={toggleLabel}
        aria-expanded={expanded}
        aria-haspopup={popover ? 'dialog' : undefined}
        tabIndex={props.tabIndex}
        onMouseDown={keepFocus}
        onClick={(e) => (popover ? popover.onToggle(e.currentTarget) : setCardExpanded(!expanded))}
      >
        <Icon name="chevron-down" />
      </button>
    </span>
  );
}

/** Every action, in Item / State / Agent zones. Renders nothing while the card is compact. */
export function ItemCardActions(props: ItemCardProps & { className?: string }) {
  const [expanded] = useSetting('item.cardExpanded');
  return expanded ? <ItemCardZones {...props} /> : null;
}

function ItemCardZones(props: ItemCardProps & { className?: string }) {
  const { tabIndex, onAfterAction, onMenuOpenChange, options, className } = props;
  const { key, actions, node, entries, command, skills, readOnly } = useItemCard(props);
  // Copying a reference, here or on another row's card, doesn't re-render
  // this one, so look again whenever a menu closes or the pointer arrives.
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  if (!node) return null;

  const button = (id: string, face: 'icon' | 'both', extra?: string) => {
    const c = command(id);
    return c && <CommandButton key={id} command={c} face={face} tabIndex={tabIndex} className={extra} />;
  };
  const dropdown = (label: string, icon: string, ids: readonly string[], unavailable?: string) => {
    const items = ids.flatMap((id): TreeContextMenuEntry[] => {
      if (id === '-') return [{ kind: 'separator', key: id }];
      const entry = entries.get(id);
      return entry ? [{ ...entry, label: CARD_LABELS[id] ?? entry.label, icon: undefined }] : [];
    });
    if (!items.some((e) => e.kind === 'item') && !unavailable) return null;
    return (
      <CardDropdown
        key={label}
        label={label}
        icon={icon}
        items={items}
        unavailable={unavailable}
        tabIndex={tabIndex}
        onOpenChange={(open) => { if (!open) refresh(); onMenuOpenChange?.(open); }}
      />
    );
  };
  const canMove = !readOnly && options.allowStructuralMoves !== false;
  const hasReference = entries.has('paste-link-after');

  const itemPills: readonly ReactNode[][] = [
    [
      button('open-details', 'both'),
      button('rename', 'icon'),
      dropdown('Reveal in', 'eye', REVEAL),
      ...(options.contextCommands ?? []).map((c) => {
        const contextCommand = command(c.key);
        return contextCommand && (
          <CommandButton
            key={c.key}
            command={contextCommand}
            face="icon"
            tabIndex={tabIndex}
            className={c.active ? 'is-active' : undefined}
          />
        );
      }),
    ],
    [
      readOnly ? null : dropdown('Add', 'add', ADD),
      canMove ? dropdown('Move', 'arrow-swap', MOVE) : null,
    ],
    [
      dropdown('Copy', 'copy', COPY),
      readOnly ? null : dropdown('Paste', 'clippy', PASTE, hasReference ? undefined : 'Copy a reference first'),
    ],
    [button('delete', 'icon', 'is-danger'), button('remove-link', 'icon', 'is-danger')],
  ];
  const newSession = button('start-new-session', 'both');

  return (
    <div
      className={cn('noggin-card-zones', className)}
      role="group"
      aria-label="All actions"
      onPointerEnter={refresh}
      {...cardEvents}
    >
      <span className="noggin-card-zone-label">Item</span>
      <div className="noggin-card-zone">
        {itemPills.map((pill, i) => (
          pill.some(Boolean) ? <span key={i} className="noggin-card-pill">{pill}</span> : null
        ))}
      </div>
      {!readOnly && (
        <>
          <span className="noggin-card-zone-label">State</span>
          <div className="noggin-card-zone">
            <StateButtons
              actions={actions}
              itemKey={key}
              tabIndex={tabIndex}
              onAfterChange={onAfterAction}
              glyphSize={14}
              className="noggin-card-pill"
            />
          </div>
        </>
      )}
      {(skills.length > 0 || newSession) && (
        <>
          <span className="noggin-card-zone-label">Agent</span>
          <div className="noggin-card-zone">
            {skills.length > 0 && (
              <span className="noggin-card-pill noggin-card-skills" role="group" aria-label="Skills">
                <span>
                  {skills.map((skill) => (
                    <span key={skill.id} className="noggin-card-keep">
                      <MinorSeparator />
                      <CommandButton command={skill} face="label" tabIndex={tabIndex} />
                    </span>
                  ))}
                </span>
              </span>
            )}
            {newSession && <span className="noggin-card-pill">{newSession}</span>}
          </div>
        </>
      )}
    </div>
  );
}

function CardDropdown({ label, icon, items, unavailable, tabIndex, onOpenChange }: {
  label: string;
  icon: string;
  items: readonly TreeContextMenuEntry[];
  /** Why the whole dropdown can't be used right now. */
  unavailable?: string;
  tabIndex?: number;
  onOpenChange?: (open: boolean) => void;
}) {
  const dismissedByPointer = useRef(false);
  const disabled = Boolean(unavailable) || items.every((e) => e.kind !== 'item' || e.disabled);
  return (
    <DropdownMenu.Root
      modal={false}
      onOpenChange={(open) => {
        if (open) dismissedByPointer.current = false;
        onOpenChange?.(open);
      }}
    >
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="noggin-card-btn noggin-card-dropdown"
          title={unavailable}
          disabled={disabled}
          tabIndex={tabIndex}
          onMouseDown={keepFocus}
        >
          <Icon name={icon} />
          <span>{label}</span>
          <Icon name="chevron-down" className="noggin-card-caret" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="ctx-menu noggin-card-menu"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          onPointerDownOutside={() => { dismissedByPointer.current = true; }}
          onCloseAutoFocus={(e) => {
            // Leave focus alone for the mouse, in the tree, and when the
            // action opened an inline title editor.
            if (
              dismissedByPointer.current
              || tabIndex === -1
              || document.querySelector('.noggin-row-rename, .noggin-details-title-edit')
            ) {
              e.preventDefault();
            }
          }}
          {...cardEvents}
        >
          {items.map((entry, i, all) => (
            <Fragment key={entry.key}>{renderRadixDropdownItem(entry, i, all, true)}</Fragment>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

// ── Right-click card ─────────────────────────────────────────────────

/** Which item the floating card is for, since it can cover the row it came from. */
function ItemCardName({ options }: { options: ItemCardOptions }) {
  const { node } = buildItemCommands(options);
  if (!node) return null;
  return (
    <span className="noggin-item-context-name" title={node.title}>
      <span className="row-label">{node.path}</span>
      {node.title}
    </span>
  );
}
function pointRect(x: number, y: number): DOMRect {
  const rect = { x, y, top: y, left: x, right: x, bottom: y, width: 0, height: 0 };
  return { ...rect, toJSON: () => rect };
}

export interface ItemContextCardProps {
  options: ItemCardOptions;
  /** Called when the user right-clicks to open the card. */
  onOpen?: () => void;
  /**
   * For lists whose rows can't be selected: show the recommended actions at
   * the row's right edge while it's hovered or has keyboard focus.
   */
  hoverTools?: boolean;
  children: ReactElement<HTMLAttributes<HTMLElement>>;
}

// Narrow lists leave room for the title.
const HOVER_LIMIT = 2;

/**
 * Wraps an item row so right-clicking it opens the item's card at the
 * pointer. The popover only mounts while open.
 */
export function ItemContextCard({ options, onOpen, hoverTools = false, children }: ItemContextCardProps) {
  const [anchor, setAnchor] = useState<{ id: string; fromChevron: boolean } | null>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const childMenuOpenRef = useRef(false);
  const chevronRef = useRef<HTMLElement | null>(null);
  const virtualRef = useRef({ getBoundingClientRect: () => pointRect(0, 0) });

  const close = useCallback(() => {
    childMenuOpenRef.current = false;
    setAnchor(null);
  }, []);
  const onMenuOpenChange = useCallback((open: boolean) => { childMenuOpenRef.current = open; }, []);
  // Escape and outside clicks close an open dropdown first, then the card.
  const keepWhileMenuOpen = (e: Event) => { if (childMenuOpenRef.current) e.preventDefault(); };
  const fromChevron = anchor?.fromChevron === true;

  const existing = children.props;
  const trigger = cloneElement(children, {
    ...(anchor ? { 'data-card-open': 'true' } : {}),
    onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
      existing.onContextMenu?.(e);
      if (e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      const { clientX: x, clientY: y } = e;
      virtualRef.current = { getBoundingClientRect: () => pointRect(x, y) };
      setAnchor({ id: `${x},${y}`, fromChevron: false });
      onOpen?.();
    },
    ...(hoverTools ? {
      onPointerEnter: () => setHovered(true),
      onPointerLeave: () => setHovered(false),
      onFocus: (e: ReactFocusEvent<HTMLElement>) => { if (e.target.matches(':focus-visible')) setFocused(true); },
      onBlur: (e: ReactFocusEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      },
    } : {}),
  } as HTMLAttributes<HTMLElement>, ...(hoverTools ? [
    existing.children,
    hovered || focused || fromChevron ? (
      <ItemCardTools
        key="card-tools"
        options={options}
        limit={HOVER_LIMIT}
        className="noggin-card-tools--hover"
        popover={{
          open: fromChevron,
          onToggle: (chevron) => {
            if (fromChevron) { close(); return; }
            chevronRef.current = chevron;
            virtualRef.current = { getBoundingClientRect: () => chevron.getBoundingClientRect() };
            setAnchor({ id: 'chevron', fromChevron: true });
          },
        }}
      />
    ) : null,
  ] : []));

  return (
    <>
      {trigger}
      {anchor && (
        <Popover.Root
          key={anchor.id}
          open
          modal={false}
          onOpenChange={(next) => { if (!next) close(); }}
        >
          <Popover.Anchor virtualRef={virtualRef} />
          <Popover.Portal>
            <Popover.Content
              className="noggin-item-context-card"
              side="bottom"
              align={fromChevron ? 'end' : 'start'}
              sideOffset={4}
              collisionPadding={8}
              aria-label="Item actions"
              onOpenAutoFocus={(e) => { e.preventDefault(); }}
              onCloseAutoFocus={(e) => {
                if (document.querySelector('.noggin-row-rename, .noggin-details-title-edit')) e.preventDefault();
              }}
              onPointerDownOutside={keepWhileMenuOpen}
              onInteractOutside={(e) => {
                keepWhileMenuOpen(e);
                // The chevron closes its own card; don't close it here and let the click reopen it.
                if (fromChevron && chevronRef.current?.contains(e.target as Node)) e.preventDefault();
              }}
              onEscapeKeyDown={keepWhileMenuOpen}
              {...cardEvents}
            >
              {fromChevron ? (
                <ItemCardZones options={options} onAfterAction={close} onMenuOpenChange={onMenuOpenChange} />
              ) : (
                <>
                  <div className="noggin-item-context-head">
                    <ItemCardTools options={options} onAfterAction={close} />
                    <ItemCardName options={options} />
                  </div>
                  <ItemCardActions options={options} onAfterAction={close} onMenuOpenChange={onMenuOpenChange} />
                </>
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </>
  );
}
