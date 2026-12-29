// The item card: the actions for one item, the same everywhere they appear.
//
//   <ItemCardTools>    recommended actions and the "..." button, in one
//                      tinted bubble on the selected row's title line
//   <ItemContextCard>  wraps a row so hovering it shows that bubble over the
//                      row, and right-clicking it opens every action at the
//                      pointer
//
// Both open the same popover: states across the top, then what you do to the
// item beside what an agent can do with it.
//
// Commands come from `buildItemCommands`, so labels, handlers, and disabled
// rules match the host menus. What's recommended is decided in
// recommendItemActions.ts.

import {
  cloneElement,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type HTMLAttributes,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { useSkillExecution } from '../NogginSkillsProvider';
import { useSetting } from '../settings';
import type { TreeContextMenuEntry } from '../types';
import { itemSpot, SESSION_WORK, useIsWaiting } from '../work.js';
import {
  buildItemCommands,
  isActionsReadOnly,
  type BuildItemCommandsOptions,
} from './itemCommands';
import { isRecommendableCommand, recommendItemActions } from './recommendItemActions';
import { resolveEffectiveSkillMode, SKILL_MODE_META } from './skillMenu';
import { SkillName } from './SkillName';
import { changeState, StateButtons, type StateChoice } from './StateButtons';
import { StateGlyph, STATE_NAME, type ItemState } from './StateGlyph';
import { VIEW_OPTIONS } from './treeViews';

const MAX_RECENT_COMMANDS = 20;

type ItemEntry = Extract<TreeContextMenuEntry, { kind: 'item' }>;

/** What a row passes to its card: the same options its host menu is built from. */
export type ItemCardOptions = Omit<
  BuildItemCommandsOptions,
  'copyKey' | 'onCopyAsLink' | 'linkSourceKey' | 'onAfterMenuClick'
>;

interface ItemCardProps {
  options: ItemCardOptions;
  /** Fired after any action runs (e.g. closing the popover). */
  onAfterAction?: () => void;
}

export interface ItemCardToolsProps {
  options: ItemCardOptions;
  /** -1 inside the tree, which handles the keyboard itself. */
  tabIndex?: number;
  /** How many states and commands to recommend (the usual number when omitted). */
  limit?: number;
  /** Fired when the popover with every action opens or closes. */
  onOpenChange?: (open: boolean) => void;
  /** Lay it over the row it's directly inside, instead of taking space on the title line. */
  overRow?: boolean;
}

interface CardCommand {
  readonly id: string;
  readonly isSkill?: boolean;
  readonly label: string;
  readonly title: string;
  /** Said along with the title in the tooltip. */
  readonly shortcut?: string;
  readonly description?: string;
  readonly icon?: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}

const ADD = ['add-before', 'add-after', 'add-child'];
const MOVE = ['move-up', 'move-down', 'promote', 'demote', 'move-first', 'move-last'];
const COPY = ['copy-link', 'copy-key'];
const PASTE = ['paste-link-after', 'paste-link-inside', 'add-prerequisite'];
const REVEAL = VIEW_OPTIONS.map((view) => `reveal-${view.value}`);

/** Shorter names for entries whose row already says the verb, and the full name where the menu's has none. */
const CARD_LABELS: Record<string, { label: string; title?: string }> = {
  'open-details': { label: 'Details' },
  'start-new-session': { label: 'New session' },
  'add-before': { label: 'Above', title: 'Add above' },
  'add-after': { label: 'Below', title: 'Add below' },
  'add-child': { label: 'Inside', title: 'Add inside' },
  'move-up': { label: 'Up', title: 'Move up' },
  'move-down': { label: 'Down', title: 'Move down' },
  promote: { label: 'Outdent', title: 'Outdent' },
  demote: { label: 'Indent', title: 'Indent' },
  'move-first': { label: 'First', title: 'Move to first' },
  'move-last': { label: 'Last', title: 'Move to last' },
  'copy-link': { label: 'Reference' },
  'copy-key': { label: 'Key' },
  'paste-link-after': { label: 'Link below', title: 'Paste link below' },
  'paste-link-inside': { label: 'Link inside' },
  'add-prerequisite': { label: 'As prerequisite' },
  ...Object.fromEntries(VIEW_OPTIONS.map(({ value, label }) => [`reveal-${value}`, { label, title: `Show in ${label}` }])),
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

  const { node, menuEntries, skillMenu } = buildItemCommands({
    ...options,
    onCopyAsLink: actions.copiedReference.set,
    linkSourceKey: actions.copiedReference.get(),
    onAfterMenuClick: onAfterAction,
  });
  const entries = collectEntries(menuEntries);
  // The ring itself shows in place of the item's state symbol.
  const startingSession = useIsWaiting(itemSpot(node?.linkTo ?? key), SESSION_WORK);

  const record = (id: string) => {
    if (!isRecommendableCommand(id) || recent[0] === id) return;
    setRecent([id, ...recent.filter((other) => other !== id)].slice(0, MAX_RECENT_COMMANDS));
  };
  const command = (id: string): CardCommand | null => {
    const entry = entries.get(id);
    if (!entry) return null;
    const { label = entry.label, title = entry.label } = CARD_LABELS[id] ?? {};
    return {
      id,
      label,
      title,
      shortcut: entry.shortcut,
      icon: entry.icon,
      disabled: entry.disabled || (id === 'start-new-session' && startingSession),
      onClick: () => { record(id); entry.onClick(); },
    };
  };
  const skills: CardCommand[] = (skillMenu?.skills ?? []).map((skill) => {
    const id = `skill:${skill.name}`;
    const where = SKILL_MODE_META[mode].actionLabel;
    return {
      id,
      isSkill: true,
      label: skill.name,
      description: skill.description,
      title: skill.description ? `${skill.description} (${where})` : where,
      onClick: () => {
        record(id);
        options.onBeforeMenuClick?.();
        skillMenu!.onRunSkill(skill, skillMenu!.target, mode);
        onAfterAction?.();
      },
    };
  });

  return { key, actions, node, recent, command, skills, readOnly: isActionsReadOnly(actions) };
}

/**
 * Clicks inside the card never select, open, or drag the row around it. Events
 * in the popover reach that row too, since React passes them through portals.
 */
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
  face: 'icon' | 'label' | 'both' | 'described';
  tabIndex?: number;
  className?: string;
}) {
  const showIcon = (face === 'icon' || face === 'both') && Boolean(command.icon);
  return (
    <button
      type="button"
      className={cn('noggin-card-btn', className)}
      title={command.shortcut ? `${command.title} (${command.shortcut})` : command.title}
      aria-label={command.isSkill ? `Run skill ${command.label}` : command.title}
      disabled={command.disabled}
      tabIndex={tabIndex}
      onMouseDown={keepFocus}
      onClick={command.onClick}
    >
      {showIcon && <Icon name={command.icon!} />}
      {(face !== 'icon' || !showIcon) && (
        command.isSkill ? <SkillName name={command.label} /> : <span>{command.label}</span>
      )}
      {face === 'described' && command.description && (
        <span className="noggin-actions-skill-desc">{command.description}</span>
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
function hugFirstLine(box: HTMLElement) {
  box.style.width = '';
  const rects = Array.from(box.children, (child) => child.getBoundingClientRect());
  const first = rects[0];
  // Nothing has a size while the card is in a hidden container.
  if (!first?.height) return;
  const shown = rects.filter((rect) => rect.top < first.bottom);
  if (shown.length < rects.length) box.style.width = `${Math.ceil(shown.at(-1)!.right - first.left)}px`;
}

const ROW_TITLE = '.title, .noggin-slice-title, .noggin-slice-title-strong';
/** What stays in reach beside a title: people and chats (each has a hover card), counts, and times. */
const KEEP_CLEAR = '.noggin-row-activity-group, .noggin-notif-badge, .noggin-orient-actors, .noggin-slice-row-right, .noggin-pulse-cue';

/**
 * Puts tools that lie over a row on the first line of its title, at the right
 * edge or, if that would cover any of KEEP_CLEAR, just left of it. They take
 * at most 55% of the title's room, like the selected row's.
 */
function placeOverRow(tools: HTMLElement, box: HTMLElement) {
  const row = tools.parentElement;
  const title = row?.querySelector(ROW_TITLE);
  const { style } = tools;
  style.right = style.maxWidth = '';
  const edge = tools.getBoundingClientRect();
  if (!row || !title || !edge.height) {
    hugFirstLine(box);
    return;
  }
  const rowRect = row.getBoundingClientRect();
  const titleRect = title.getBoundingClientRect();
  const fitBefore = (right: number) => {
    style.maxWidth = `${Math.max(0, right - titleRect.left) * 0.55}px`;
    hugFirstLine(box);
  };
  const lineHeight = parseFloat(getComputedStyle(title).lineHeight) || titleRect.height;
  style.top = `${titleRect.top - rowRect.top + Math.min(lineHeight, titleRect.height) / 2}px`;
  fitBefore(edge.right);
  const { left } = tools.getBoundingClientRect();
  const covered = Array.from(row.querySelectorAll(KEEP_CLEAR), (el) => el.getBoundingClientRect())
    .filter((rect) => rect.width > 0 && rect.right > left);
  if (covered.length === 0) return;
  const right = Math.min(...covered.map((rect) => rect.left)) - 6;
  fitBefore(right);
  style.right = `${rowRect.right - right}px`;
}

function useToolsLayout(contents: string, overRow: boolean) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    const tools = box?.parentElement;
    const container = tools?.parentElement;
    if (!box || !tools || !container) return;
    const fit = () => { if (overRow) placeOverRow(tools, box); else hugFirstLine(box); };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(container);
    return () => observer.disconnect();
  }, [contents, overRow]);
  return ref;
}

/** Recommended actions and the "..." button for the rest, for the title line of a selected row. */
export function ItemCardTools({ options, tabIndex, limit, onOpenChange, overRow = false }: ItemCardToolsProps) {
  const { key, actions, node, recent, command, skills, readOnly } = useItemCard({ options });
  const [open, setOpen] = useState(false);
  const openedByKeyboard = useRef(false);
  const changeOpen = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };
  // Fixed while the card stays up, so buttons don't move under the pointer.
  const [shownRecent] = useState(recent);
  const always = (options.contextCommands ?? []).filter((c) => c.recommended).map((c) => c.key);
  const commands = [...always.map(command), command('rename'), ...skills, command('start-new-session')]
    .filter((c): c is CardCommand => c !== null && !c.disabled);
  const recommended = node && recommendItemActions({
    item: node,
    canChangeState: !readOnly,
    available: commands.map((c) => c.id),
    recent: shownRecent,
    always,
    limit,
  });
  const recommendedRef = useToolsLayout([...recommended?.states ?? [], ...recommended?.commands ?? []].join(), overRow);
  if (!node || !recommended) return null;
  const isSkill = (id: string | undefined) => id?.startsWith('skill:') === true;
  const shownState = (choice: StateChoice): ItemState => (
    choice === 'pending' ? (node.waiting ? 'waiting' : 'ready') : choice
  );

  return (
    <span className={cn('noggin-card-tools', overRow && 'noggin-card-tools--hover')} role="group" aria-label="Recommended actions" {...cardEvents}>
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
              tabIndex={tabIndex}
              onMouseDown={keepFocus}
              onClick={() => { void changeState(actions, key, choice); }}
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
              <CommandButton command={commands.find((c) => c.id === id)!} face="icon" tabIndex={tabIndex} />
            </span>
          );
        })}
      </span>
      {recommended.states.length + recommended.commands.length > 0 && <Separator />}
      <Popover.Root open={open} onOpenChange={changeOpen}>
        <Popover.Trigger asChild>
          <button
            type="button"
            className="noggin-card-more"
            title="More actions"
            aria-label="More actions"
            tabIndex={tabIndex}
            onMouseDown={keepFocus}
            onClick={(e) => { openedByKeyboard.current = e.detail === 0; }}
          >
            <Icon name="ellipsis" />
          </button>
        </Popover.Trigger>
        <ActionsPopover
          options={options}
          align="end"
          onAfterAction={() => changeOpen(false)}
          // The mouse leaves focus where it was, so the tree keeps its keyboard.
          onOpenAutoFocus={(e) => { if (!openedByKeyboard.current) e.preventDefault(); }}
          onCloseAutoFocus={(e) => {
            // An action may have moved focus itself, e.g. into a title editor.
            const focused = document.activeElement;
            if (!openedByKeyboard.current || (focused && focused !== document.body)) e.preventDefault();
          }}
        />
      </Popover.Root>
    </span>
  );
}

// ── Every action ─────────────────────────────────────────────────────

interface ActionsPopoverProps extends ItemCardProps, Pick<
  Popover.PopoverContentProps,
  'align' | 'onOpenAutoFocus' | 'onCloseAutoFocus'
> {
  /** Name the item, for when the popover can cover the row it came from. */
  showName?: boolean;
}

function ActionsPopover({ options, onAfterAction, showName, ...content }: ActionsPopoverProps) {
  return (
    <Popover.Portal>
      <Popover.Content
        className="noggin-actions-popover"
        side="bottom"
        sideOffset={4}
        collisionPadding={8}
        aria-label="Item actions"
        {...content}
        {...cardEvents}
        onMouseDown={keepFocus}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
      >
        {showName && <ItemCardName options={options} />}
        <AllActions options={options} onAfterAction={onAfterAction} />
      </Popover.Content>
    </Popover.Portal>
  );
}

/** One labeled row of related commands. Renders nothing without any. */
function ActionRow({ label, children }: { label: string; children: readonly ReactNode[] }) {
  if (!children.some(Boolean)) return null;
  return (
    <div className="noggin-actions-row" role="group" aria-label={label}>
      <span className="noggin-actions-row-label" aria-hidden="true">{label}</span>
      <span className="noggin-actions-chips">{children}</span>
    </div>
  );
}

/** States across the top, then the item's own actions beside the agent's. */
function AllActions({ options, onAfterAction }: ItemCardProps) {
  const { key, actions, node, command, skills, readOnly } = useItemCard({ options, onAfterAction });
  if (!node) return null;

  const chip = (id: string, face: 'icon' | 'label' = 'label', className?: string) => {
    const c = command(id);
    return c && <CommandButton key={id} command={c} face={face} className={cn('noggin-actions-chip', className)} />;
  };
  const chips = (ids: readonly string[]) => ids.map((id) => chip(id));
  const contextChips = (mutates: boolean) => (options.contextCommands ?? [])
    .filter((c) => Boolean(c.mutates) === mutates)
    .map((c) => chip(c.key, 'label', cn(c.active && 'is-active', c.danger && 'is-danger')));
  const canMove = !readOnly && options.allowStructuralMoves !== false;
  const newSession = command('start-new-session');

  return (
    <div className="noggin-actions" role="group" aria-label="All actions">
      <StateButtons
        actions={actions}
        itemKey={key}
        onAfterChange={onAfterAction}
        glyphSize={16}
        showNames
        className="noggin-actions-states"
      />
      <div className="noggin-actions-columns">
        <section aria-label="Item">
          <h3 className="noggin-actions-heading">Item</h3>
          <ActionRow label="Open">{[chip('open-details'), ...contextChips(false)]}</ActionRow>
          {!readOnly && (
            <>
              <ActionRow label="Edit">
                {[
                  options.onRequestRename && chip('rename'),
                  ...contextChips(true),
                  chip('delete', 'label', 'is-danger'),
                  chip('remove-link', 'label', 'is-danger'),
                ]}
              </ActionRow>
              <ActionRow label="Add">{chips(ADD)}</ActionRow>
            </>
          )}
          {canMove && (
            <ActionRow label="Move">
              {MOVE.map((id) => chip(id, id === 'move-first' || id === 'move-last' ? 'label' : 'icon'))}
            </ActionRow>
          )}
          <ActionRow label="Copy">{chips(COPY)}</ActionRow>
          {!readOnly && <ActionRow label="Paste">{chips(PASTE)}</ActionRow>}
          <ActionRow label="Show in">{chips(REVEAL)}</ActionRow>
        </section>
        {(skills.length > 0 || newSession) && (
          <section aria-label="Agent">
            <h3 className="noggin-actions-heading">Agent</h3>
            {skills.map((skill) => (
              <CommandButton key={skill.id} command={skill} face="described" className="noggin-actions-line" />
            ))}
            {newSession && (
              <CommandButton command={newSession} face="both" className="noggin-actions-line noggin-actions-session" />
            )}
          </section>
        )}
      </div>
    </div>
  );
}

// ── Right-click card ─────────────────────────────────────────────────

/** Which item the popover is for, since it can cover the row it came from. */
function ItemCardName({ options }: { options: ItemCardOptions }) {
  const { node } = buildItemCommands(options);
  if (!node) return null;
  return (
    <div className="noggin-actions-name" title={node.title}>
      <span className="row-label">{node.path}</span>
      {node.title}
    </div>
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
   * Show the recommended actions over the row while it's hovered or has
   * keyboard focus. Leave out for a selected row, which has its own.
   */
  hoverTools?: boolean;
  /** Passed to those actions. */
  toolsLimit?: number;
  toolsTabIndex?: number;
  children: ReactElement<HTMLAttributes<HTMLElement>>;
}

/** For lists too narrow to show the usual number of actions beside a title. */
export const NARROW_TOOLS_LIMIT = 2;

/** Wraps an item row: hovering it can show its tools, and right-clicking it opens every action at the pointer. */
export function ItemContextCard({
  options, onOpen, hoverTools = false, toolsLimit, toolsTabIndex, children,
}: ItemContextCardProps) {
  const [anchor, setAnchor] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const rowRef = useRef<HTMLElement | null>(null);
  const virtualRef = useRef({ getBoundingClientRect: () => pointRect(0, 0) });
  // An open popover counts as inside the row, and closing under the pointer doesn't report leaving it.
  const recheckHover = useCallback(() => setHovered(rowRef.current?.matches(':hover') ?? false), []);
  const close = useCallback(() => {
    setAnchor(null);
    recheckHover();
  }, [recheckHover]);
  // Selecting the row takes these tools away, along with their popover.
  if (!hoverTools && toolsOpen) setToolsOpen(false);

  const existing = children.props;
  const trigger = cloneElement(children, {
    ...(anchor || toolsOpen ? { 'data-card-open': 'true' } : {}),
    onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
      existing.onContextMenu?.(e);
      if (e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      const { clientX: x, clientY: y } = e;
      virtualRef.current = { getBoundingClientRect: () => pointRect(x, y) };
      setAnchor(`${x},${y}`);
      onOpen?.();
    },
    // Tracked while the row is selected too, so it's right when that ends.
    onPointerEnter: (e: ReactPointerEvent<HTMLElement>) => {
      // A tap would land on a button that wasn't there when the finger came down.
      if (e.pointerType === 'touch') return;
      rowRef.current = e.currentTarget;
      setHovered(true);
    },
    onPointerLeave: () => setHovered(false),
    onFocus: (e: ReactFocusEvent<HTMLElement>) => { if (e.target.matches(':focus-visible')) setFocused(true); },
    onBlur: (e: ReactFocusEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
    },
  } as HTMLAttributes<HTMLElement>,
  // Always these two, so what's in the row isn't rebuilt when it's selected.
  existing.children,
  hoverTools && (hovered || focused || toolsOpen) ? (
    <ItemCardTools
      key="card-tools"
      options={options}
      limit={toolsLimit}
      tabIndex={toolsTabIndex}
      overRow
      onOpenChange={(open) => {
        setToolsOpen(open);
        if (!open) recheckHover();
      }}
    />
  ) : null);

  return (
    <>
      {trigger}
      {anchor && (
        <Popover.Root key={anchor} open onOpenChange={(next) => { if (!next) close(); }}>
          <Popover.Anchor virtualRef={virtualRef} />
          <ActionsPopover
            options={options}
            align="start"
            showName
            onAfterAction={close}
            onOpenAutoFocus={(e) => { e.preventDefault(); }}
          />
        </Popover.Root>
      )}
    </>
  );
}
