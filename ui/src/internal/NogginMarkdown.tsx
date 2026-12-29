import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Toolbar from '@radix-ui/react-toolbar';
import type { Attachment, Noggin } from '@noggin/engine';
import type { NogginNode } from '../types';
import { Icon } from '../Icon';
import { WorkIndicator } from '../WorkIndicator';
import { cn } from '../cn';
import { attachmentSpot, type WorkOptions } from '../work.js';
import { renderMarkdown } from '../markdown';
import { itemFor, projectTree } from '../treeOps';
import { attachmentIconName, formatAttachmentDisplay, isHttpUrl } from './attachments';
import { copyText } from './clipboard';
import { externalItemDragProps, type RowDragStartHandler } from './itemDrag';
import {
  filterTreeWithContext,
  hiddenBranchKeysOf,
  itemMatchesCollaborators,
  nodeMatchesSearch,
  parseHiddenStates,
  waitingGatedKeysOf,
  type HiddenStateEntry,
} from './collaboratorFilter';
import { ItemStateIcon } from './ItemStateIcon';
import { useOpenAttachment } from './nogginWork';
import { STATE_MARK, stateLabelOf, stateOf, underlyingStateOf } from './StateGlyph';
import { MARKDOWN_MODE_OPTIONS, rowLabelText, toMarkdownMode, type MarkdownMode, type TreeRowLabel } from './TreeToolbar';
import { getNogginViewStates } from './viewStateStore';

interface DocumentRow {
  node: NogginNode;
  depth: number;
}

const EMPTY_COLLABORATORS: ReadonlySet<string> = new Set();

function documentRows(nodes: readonly NogginNode[], depth = 0): DocumentRow[] {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(node.linkTo ? [] : documentRows(node.children, depth + 1)),
  ]);
}

function projectMarkdownDocument(
  noggin: Noggin,
  {
    hiddenStates,
    selectedCollaborators,
    search,
  }: {
    hiddenStates?: readonly HiddenStateEntry[];
    selectedCollaborators?: ReadonlySet<string>;
    search?: string;
  } = {},
) {
  const allNodes = projectTree(noggin);
  const allRows = documentRows(allNodes);
  const allCanonical = new Map(
    allRows.filter(({ node }) => !node.linkTo).map(({ node }) => [node.key, node]),
  );
  const { hiddenItems, hiddenBranches } = parseHiddenStates(hiddenStates);
  const selected = selectedCollaborators ?? EMPTY_COLLABORATORS;
  const term = (search ?? '').trim().toLowerCase();
  const hasFilters = hiddenItems.size > 0 || selected.size > 0 || term.length > 0;

  if (!hasFilters) {
    return {
      rows: allRows,
      contextKeys: new Set<string>(),
      allCanonical,
      visibleKeys: new Set(allCanonical.keys()),
      hasFilters: false,
      hadAnyItems: allRows.length > 0,
    };
  }

  const hiddenBranchKeys = hiddenBranchKeysOf(allNodes, hiddenBranches);
  const waitingGatedKeys = hiddenItems.has('waiting') ? waitingGatedKeysOf(allNodes) : null;
  const { nodes: filtered, contextKeys } = filterTreeWithContext(
    allNodes,
    (node) => !hiddenItems.has(stateOf(node))
      && !(waitingGatedKeys?.has(node.linkTo ?? node.key))
      && itemMatchesCollaborators(noggin, node.linkTo ?? node.key, selected)
      && nodeMatchesSearch(node, term),
    {
      skipLinkChildren: true,
      ...(hiddenBranches.size > 0
        ? {
            pruneSubtree: (node) => hiddenBranches.has(stateOf(node))
              || hiddenBranchKeys.has(node.linkTo ?? node.key),
          }
        : {}),
    },
  );
  const rows = documentRows(filtered);
  const visibleKeys = new Set(
    rows.filter(({ node }) => !node.linkTo).map(({ node }) => node.key),
  );
  return {
    rows,
    contextKeys,
    allCanonical,
    visibleKeys,
    hasFilters: true,
    hadAnyItems: allRows.length > 0,
  };
}

function formatNoteTimestamp(timestamp: string): string {
  return new Date(timestamp).toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function linkedItemHint(target: NogginNode, includeNotes: boolean): string {
  if (includeNotes) return `See ${target.path} for notes and children`;
  return target.children.length > 0 ? `See ${target.path} for children` : `See ${target.path}`;
}

function documentTitle(noggin: Noggin, fallbackLocation?: string | null): string {
  return noggin.title || fallbackLocation || noggin.location || 'Noggin';
}

export function formatNogginMarkdown(
  noggin: Noggin,
  {
    show,
    includeNotes,
    location,
    hiddenStates,
    selectedCollaborators,
    search,
  }: {
    show: TreeRowLabel;
    includeNotes: boolean;
    location?: string | null;
    hiddenStates?: readonly HiddenStateEntry[];
    selectedCollaborators?: ReadonlySet<string>;
    search?: string;
  },
): string {
  const { rows, contextKeys, allCanonical, hasFilters, hadAnyItems } = projectMarkdownDocument(noggin, {
    hiddenStates,
    selectedCollaborators,
    search,
  });
  const blocks: string[] = [`# ${documentTitle(noggin, location)}`];

  if (rows.length === 0) {
    blocks.push(hadAnyItems && hasFilters ? 'No items match the current filters.' : 'This noggin has no items.');
  } else {
    for (const { node, depth } of rows) {
      const state = stateOf(node);
      const label = rowLabelText(node, show);
      const hashes = '#'.repeat(Math.min(depth + 2, 6));
      const heading = [label, STATE_MARK[state], node.title || '(untitled)'].filter(Boolean).join(' ');
      blocks.push(`${hashes} ${heading}`);

      if (contextKeys.has(node.key)) {
        continue;
      }

      if (node.linkTo) {
        const target = allCanonical.get(node.linkTo);
        blocks.push(target ? `Linked item · ${linkedItemHint(target, includeNotes)}` : 'Linked item');
        continue;
      }

      const item = itemFor(noggin, node.key);
      if (item?.description?.trim()) {
        blocks.push(item.description.trim());
      }
      const prerequisites = (item?.after ?? []).flatMap((key) => {
        const prerequisite = allCanonical.get(key);
        return prerequisite ? [prerequisite] : [];
      });
      if (prerequisites.length > 0) {
        const prefix = state === 'waiting' ? 'Waiting on' : 'Prerequisites';
        const list = prerequisites
          .map((p) => `${STATE_MARK[stateOf(p)]} ${p.path} ${p.title || '(untitled)'}`)
          .join(', ');
        blocks.push(`${prefix}: ${list}`);
      }

      const attachments = item?.attachments ?? [];
      if (attachments.length > 0) {
        const list = attachments
          .map((a) => `[${a.label || formatAttachmentDisplay(a).primary}](${a.target})`)
          .join(', ');
        blocks.push(`Attachments: ${list}`);
      }

      if (includeNotes) {
        const sortedNotes = [...(item?.history ?? [])]
          .filter((entry): entry is Extract<typeof entry, { kind: 'note' }> => entry.kind === 'note')
          .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
        for (const note of sortedNotes) {
          const body = note.text.trim();
          blocks.push(body ? `*${formatNoteTimestamp(note.timestamp)}*\n\n${body}` : `*${formatNoteTimestamp(note.timestamp)}*`);
        }
      }
    }
  }

  const instructions = noggin.instructions.trim();
  if (instructions) {
    blocks.push('## Instructions', instructions);
  }

  return blocks.join('\n\n') + '\n';
}

export function NogginMarkdown({
  noggin,
  fileKey,
  location,
  show,
  mode = 'preview',
  onModeChange,
  includeNotes = true,
  onIncludeNotesChange,
  hiddenStates,
  selectedCollaborators,
  search,
  onRowDragStart,
  onOpenAttachment,
  style,
}: {
  noggin: Noggin;
  fileKey?: string | null;
  location?: string | null;
  show: TreeRowLabel;
  mode?: MarkdownMode;
  onModeChange?: (mode: MarkdownMode) => void;
  includeNotes?: boolean;
  onIncludeNotesChange?: (includeNotes: boolean) => void;
  hiddenStates?: readonly HiddenStateEntry[];
  selectedCollaborators?: ReadonlySet<string>;
  search?: string;
  onRowDragStart?: RowDragStartHandler;
  onOpenAttachment?: (attachment: Attachment, opts: WorkOptions) => Promise<unknown>;
  style?: CSSProperties;
}) {
  const openAttachment = useOpenAttachment(onOpenAttachment);
  const instanceId = useId();
  const stateKey = fileKey ?? location;
  const savedMarkdown = getNogginViewStates(noggin, stateKey).markdown;
  const scroller = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ id?: string; itemKey?: string; isInstructions?: boolean; offset: number } | null>(
    savedMarkdown.anchor ? { ...savedMarkdown.anchor } : null,
  );
  const restoredTargetRef = useRef<{ noggin: Noggin; stateKey: string | null | undefined } | null>(null);
  const [revision, setRevision] = useState(0);
  const [activeKey, setActiveKey] = useState<string | undefined>(() => savedMarkdown.activeKey);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const contentsJump = useRef<string | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const projected = useMemo(
    () => projectMarkdownDocument(noggin, { hiddenStates, selectedCollaborators, search }),
    [noggin, revision, hiddenStates, selectedCollaborators, search],
  );
  const { rows, contextKeys, allCanonical, visibleKeys, hasFilters, hadAnyItems } = projected;
  const sourceText = useMemo(
    () => (mode === 'source'
      ? formatNogginMarkdown(noggin, {
          show,
          includeNotes,
          location,
          hiddenStates,
          selectedCollaborators,
          search,
        })
      : ''),
    [mode, noggin, revision, show, includeNotes, location, hiddenStates, selectedCollaborators, search],
  );
  const idFor = (key: string) => `${instanceId}-item-${key}`;
  const instructionsId = `${instanceId}-instructions`;

  const rememberPosition = useCallback(() => {
    const root = scroller.current;
    if (!root) return;
    const cached = getNogginViewStates(noggin, stateKey).markdown;
    cached.scrollTop = root.scrollTop;
    if (mode !== 'preview') return;
    const top = root.getBoundingClientRect().top;
    let current: HTMLElement | undefined;
    for (const element of root.querySelectorAll<HTMLElement>('[data-reading-anchor]')) {
      // scrollTop rounds to whole pixels when a section jump lands.
      if (current && element.getBoundingClientRect().top > top + 25) break;
      current = element;
    }
    const nextAnchor = root.scrollTop > 0 && current
      ? {
          id: current.id,
          itemKey: current.dataset.itemKey,
          isInstructions: current.id === instructionsId,
          offset: current.getBoundingClientRect().top - top,
        }
      : null;
    anchor.current = nextAnchor;
    cached.anchor = nextAnchor
      ? { itemKey: nextAnchor.itemKey, isInstructions: nextAnchor.isInstructions, offset: nextAnchor.offset }
      : null;
    cached.activeKey = current?.dataset.itemKey;
    setActiveKey(current?.dataset.itemKey);
  }, [noggin, stateKey, mode, instructionsId]);

  useLayoutEffect(() => {
    const sub = noggin.onDidChange(() => {
      rememberPosition();
      setRevision((value) => value + 1);
    });
    return () => sub.dispose();
  }, [noggin, rememberPosition]);

  useLayoutEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const cached = getNogginViewStates(noggin, stateKey).markdown;
    const isInitialRestore = restoredTargetRef.current?.noggin !== noggin
      || restoredTargetRef.current?.stateKey !== stateKey;
    if (isInitialRestore) {
      restoredTargetRef.current = { noggin, stateKey };
      anchor.current = cached.anchor ? { ...cached.anchor } : null;
    }
    const held = anchor.current;
    const element = held && mode === 'preview'
      ? (held.id ? document.getElementById(held.id) : null)
        ?? (held.isInstructions ? document.getElementById(instructionsId) : null)
        ?? (held.itemKey ? document.getElementById(idFor(held.itemKey)) : null)
      : null;
    if (isInitialRestore) {
      if (held && element && root.contains(element) && element.getBoundingClientRect().height > 0) {
        root.scrollTop += element.getBoundingClientRect().top - root.getBoundingClientRect().top - held.offset;
      } else if (cached.scrollTop > 0) {
        root.scrollTop = cached.scrollTop;
      }
    } else if (held && element && root.contains(element)) {
      root.scrollTop += element.getBoundingClientRect().top - root.getBoundingClientRect().top - held.offset;
    }
    rememberPosition();
  }, [rows, show, includeNotes, mode, noggin, stateKey, instructionsId, rememberPosition]);

  useLayoutEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const measure = () => root.style.setProperty('--noggin-markdown-height', `${root.clientHeight}px`);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const jumpTo = (id: string, event?: MouseEvent<HTMLAnchorElement>) => {
    if (event && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0)) return;
    event?.preventDefault();
    const root = scroller.current;
    const element = document.getElementById(id);
    if (!root || !element || !root.contains(element)) return;
    root.scrollTop += element.getBoundingClientRect().top - root.getBoundingClientRect().top - 24;
    element.focus({ preventScroll: true });
    rememberPosition();
  };

  const handleCopy = () => {
    const text = formatNogginMarkdown(noggin, {
      show,
      includeNotes,
      location,
      hiddenStates,
      selectedCollaborators,
      search,
    });
    copyText(text, () => {
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 1200);
    });
  };

  const contents = rows.filter(({ depth }) => depth < 2);
  const activePath = rows.find(({ node }) => node.key === activeKey)?.node.path;
  const hasInstructions = noggin.instructions.trim().length > 0;
  const outlineLink = ({ node, depth }: DocumentRow) => {
    const displayState = underlyingStateOf(node);
    const isArchived = node.archived === true;
    const label = stateLabelOf(node);
    return (
      <a
        key={node.key}
        href={`#${idFor(node.key)}`}
        className={cn(
          'noggin-markdown-outline-link',
          depth > 0 && 'is-child',
          contextKeys.has(node.key) && 'is-context',
        )}
        aria-current={activeKey === node.key || (depth === 1 && activePath?.startsWith(`${node.path}.`)) ? 'location' : undefined}
        onClick={(event) => jumpTo(idFor(node.key), event)}
        {...externalItemDragProps(node, onRowDragStart, { clearBrowserData: true })}
      >
        <ItemStateIcon passive item={node} state={displayState} archived={isArchived} size={13} className={cn('noggin-state', displayState, isArchived && 'is-archived')} title={label} />
        <span>{rowLabelText(node, show)} {node.title || '(untitled)'}</span>
      </a>
    );
  };

  return (
    <div className="noggin-tree-body noggin-markdown-shell" style={style}>
      <Toolbar.Root className="noggin-markdown-subbar" aria-label="Markdown options">
        <div className="noggin-markdown-options">
          {onModeChange && (
            <Toolbar.ToggleGroup
              type="single"
              aria-label="Markdown display"
              className="noggin-markdown-mode"
              value={mode}
              onValueChange={(value) => { if (value) onModeChange(toMarkdownMode(value)); }}
            >
              {MARKDOWN_MODE_OPTIONS.map((option) => (
                <Toolbar.ToggleItem
                  key={option.value}
                  value={option.value}
                  className="noggin-tree-toolbar-toggle"
                  title={option.title}
                >
                  <Icon name={option.icon} />
                  <span>{option.label}</span>
                </Toolbar.ToggleItem>
              ))}
            </Toolbar.ToggleGroup>
          )}
          {onIncludeNotesChange && (
            <Toolbar.Button
              className="noggin-tree-toolbar-toggle"
              aria-pressed={includeNotes}
              data-state={includeNotes ? 'on' : 'off'}
              title={includeNotes ? 'Hide item notes' : 'Include item notes'}
              onClick={() => onIncludeNotesChange(!includeNotes)}
            >
              <Icon name="note" />
              <span>Notes</span>
            </Toolbar.Button>
          )}
          <Toolbar.Button
            className="noggin-tree-toolbar-toggle"
            aria-label={copied ? 'Copied markdown' : 'Copy markdown'}
            title={copied ? 'Copied markdown to clipboard' : 'Copy markdown to clipboard'}
            onClick={handleCopy}
          >
            <Icon name={copied ? 'check' : 'copy'} />
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </Toolbar.Button>
        </div>
        <span className="noggin-markdown-readonly" title="Read-only view">
          <Icon name="lock" /> <span className="noggin-markdown-readonly-label">Read only</span>
        </span>
      </Toolbar.Root>
      <div
        ref={scroller}
        className={cn(
          'noggin-markdown',
          !includeNotes && 'noggin-markdown--no-notes',
          mode === 'source' && 'noggin-markdown--source',
        )}
        tabIndex={0}
        role="region"
        aria-label="Read-only Markdown view"
        onScroll={rememberPosition}
      >
        {mode === 'source' ? (
          <pre className="noggin-markdown-source" aria-label="Markdown source">
            <code>{sourceText}</code>
          </pre>
        ) : (
        <div className="noggin-markdown-layout">
          <nav className="noggin-markdown-outline" aria-label="Document outline">
            <div className="noggin-markdown-outline-label">On this page</div>
            {contents.map(outlineLink)}
            {hasInstructions && (
              <a href={`#${instructionsId}`} onClick={(event) => jumpTo(instructionsId, event)}>Instructions</a>
            )}
          </nav>
          <article className="noggin-markdown-document" aria-label="Noggin document">
            {(rows.length > 0 || hasInstructions) && (
              <div className="noggin-markdown-contents">
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <button type="button" className="noggin-markdown-contents-trigger">
                      On this page <Icon name="chevron-down" />
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      className="ctx-menu noggin-markdown-contents-menu"
                      align="start"
                      sideOffset={6}
                      collisionPadding={8}
                      onCloseAutoFocus={(event) => {
                        // Wait until Radix releases the menu's focus trap.
                        const destination = contentsJump.current;
                        contentsJump.current = null;
                        if (destination) {
                          event.preventDefault();
                          jumpTo(destination);
                        }
                      }}
                    >
                      {contents.map(({ node }) => {
                        const displayState = underlyingStateOf(node);
                        const isArchived = node.archived === true;
                        return (
                          <DropdownMenu.Item
                            key={node.key}
                            className="ctx-item"
                            onSelect={() => { contentsJump.current = idFor(node.key); }}
                          >
                            <ItemStateIcon passive item={node} state={displayState} archived={isArchived} size={13} className={cn('noggin-state', displayState, isArchived && 'is-archived')} aria-hidden="true" />
                            <span>{rowLabelText(node, show)} {node.title || '(untitled)'}</span>
                          </DropdownMenu.Item>
                        );
                      })}
                      {hasInstructions && (
                        <DropdownMenu.Item className="ctx-item" onSelect={() => { contentsJump.current = instructionsId; }}>Instructions</DropdownMenu.Item>
                      )}
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              </div>
            )}
            <h1 className="noggin-markdown-title">{documentTitle(noggin, location)}</h1>
            {rows.length === 0 && (
              <p className="noggin-markdown-empty">
                {hadAnyItems && hasFilters ? 'No items match the current filters.' : 'This noggin has no items.'}
              </p>
            )}
            {rows.map(({ node, depth }) => {
              const displayState = underlyingStateOf(node);
              const isArchived = node.archived === true;
              const stateLabel = stateLabelOf(node);
              const isContext = contextKeys.has(node.key);
              const item = itemFor(noggin, node.key);
              const target = node.linkTo ? allCanonical.get(node.linkTo) : undefined;
              const targetVisible = Boolean(target && visibleKeys.has(target.key));
              const label = rowLabelText(node, show);
              const prerequisites = isContext
                ? []
                : (item?.after ?? []).flatMap((key) => {
                    const prerequisite = allCanonical.get(key);
                    return prerequisite ? [prerequisite] : [];
                  });
              return (
                <section
                  key={node.key}
                  className={cn(
                    'noggin-markdown-item',
                    depth === 0 && 'is-root',
                    displayState === 'done' && 'is-done',
                    isContext && 'is-context',
                  )}
                  style={{ '--noggin-markdown-depth': Math.min(depth, 2) } as CSSProperties}
                >
                  <div
                    id={idFor(node.key)}
                    className="noggin-markdown-item-title"
                    role="heading"
                    aria-level={Math.min(depth + 2, 6)}
                    tabIndex={-1}
                    data-reading-anchor=""
                    data-item-key={node.key}
                    {...externalItemDragProps(node, onRowDragStart, { clearBrowserData: true })}
                  >
                    {label && <span className="noggin-markdown-path">{label}</span>}
                    <ItemStateIcon item={node} state={displayState} archived={isArchived} size={depth === 0 ? 20 : 16} className={cn('noggin-state', displayState, isArchived && 'is-archived')} title={stateLabel}>
                      <span className="noggin-sr-only">{stateLabel}: </span>
                    </ItemStateIcon>
                    {target && targetVisible ? (
                      <a href={`#${idFor(target.key)}`} onClick={(event) => jumpTo(idFor(target.key), event)}>
                        {node.title || '(untitled)'} <Icon name="link" />
                      </a>
                    ) : target ? (
                      <span>{node.title || '(untitled)'} <Icon name="link" /></span>
                    ) : <span>{node.title || '(untitled)'}</span>}
                  </div>
                  {isContext ? null : node.linkTo ? (
                    <p className="noggin-markdown-relation">
                      Linked item{target && (
                        <>
                          {' '}&middot;{' '}
                          {targetVisible ? (
                            <a
                              href={`#${idFor(target.key)}`}
                              onClick={(event) => jumpTo(idFor(target.key), event)}
                              {...externalItemDragProps(target, onRowDragStart, { clearBrowserData: true })}
                            >
                              {linkedItemHint(target, includeNotes)}
                            </a>
                          ) : (
                            <span {...externalItemDragProps(target, onRowDragStart)}>
                              {linkedItemHint(target, includeNotes)}
                            </span>
                          )}
                        </>
                      )}
                    </p>
                  ) : (
                    <>
                      {item?.description?.trim() && (
                        <div
                          className="noggin-markdown-description markdown-body"
                          dangerouslySetInnerHTML={{ __html: renderMarkdown(item.description, { breaks: false }) }}
                        />
                      )}
                      {prerequisites.length > 0 && (
                        <div className="noggin-markdown-relation">
                          {displayState === 'waiting' && !isArchived ? 'Waiting on' : 'Prerequisites'}
                          <ul>
                            {prerequisites.map((prerequisite) => {
                              const prereqState = underlyingStateOf(prerequisite);
                              const prereqArchived = prerequisite.archived === true;
                              const prereqLabel = stateLabelOf(prerequisite);
                              const prereqContent = (
                                <>
                                  <ItemStateIcon passive item={prerequisite} state={prereqState} archived={prereqArchived} size={12} className={cn('noggin-state', prereqState, prereqArchived && 'is-archived')} title={prereqLabel} />
                                  {prerequisite.path} {prerequisite.title || '(untitled)'}
                                </>
                              );
                              return (
                                <li key={prerequisite.key}>
                                  {visibleKeys.has(prerequisite.key) ? (
                                    <a
                                      href={`#${idFor(prerequisite.key)}`}
                                      onClick={(event) => jumpTo(idFor(prerequisite.key), event)}
                                      {...externalItemDragProps(prerequisite, onRowDragStart, { clearBrowserData: true })}
                                    >
                                      {prereqContent}
                                    </a>
                                  ) : (
                                    <span {...externalItemDragProps(prerequisite, onRowDragStart)}>
                                      {prereqContent}
                                    </span>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                      {!!item?.attachments?.length && (
                        <div className="noggin-markdown-relation">
                          Attachments
                          <ul>
                            {item.attachments.map((att) => {
                              const display = formatAttachmentDisplay(att);
                              const icon = attachmentIconName(att.target);
                              const canClick = Boolean(openAttachment) || isHttpUrl(att.target);
                              return (
                                <li key={att.target}>
                                  {canClick ? (
                                    <a
                                      href={isHttpUrl(att.target) ? att.target : '#'}
                                      target={isHttpUrl(att.target) && !openAttachment ? '_blank' : undefined}
                                      rel={isHttpUrl(att.target) && !openAttachment ? 'noopener noreferrer' : undefined}
                                      title={display.tooltip}
                                      onClick={(event) => {
                                        if (openAttachment) {
                                          event.preventDefault();
                                          openAttachment(att);
                                        }
                                      }}
                                    >
                                      <WorkIndicator spots={[attachmentSpot(att.target)]}>
                                        <Icon name={icon} />
                                      </WorkIndicator>
                                      {display.primary}
                                    </a>
                                  ) : (
                                    <span title={display.tooltip}>
                                      <Icon name={icon} />
                                      {display.primary}
                                    </span>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                      {includeNotes && (item?.history ?? [])
                        .filter((entry): entry is Extract<typeof entry, { kind: 'note' }> => entry.kind === 'note')
                        .map((note, index) => ({ note, index }))
                        .sort((a, b) => Date.parse(a.note.timestamp) - Date.parse(b.note.timestamp))
                        .map(({ note, index }) => (
                          <div
                            key={index}
                            id={`${idFor(node.key)}-note-${index}`}
                            className="noggin-markdown-note"
                            data-reading-anchor=""
                            data-item-key={node.key}
                          >
                            <time dateTime={note.timestamp} title={new Date(note.timestamp).toLocaleString()}>
                              {formatNoteTimestamp(note.timestamp)}
                            </time>
                            <div className="markdown-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(note.text) }} />
                          </div>
                        ))}
                    </>
                  )}
                </section>
              );
            })}
            {hasInstructions && (
              <section className="noggin-markdown-item is-root">
                <h2 id={instructionsId} className="noggin-markdown-item-title" tabIndex={-1} data-reading-anchor="">Instructions</h2>
                <div className="markdown-body" dangerouslySetInnerHTML={{ __html: renderMarkdown(noggin.instructions) }} />
              </section>
            )}
          </article>
        </div>
        )}
      </div>
    </div>
  );
}
