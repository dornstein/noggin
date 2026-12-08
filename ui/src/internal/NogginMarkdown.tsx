import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { Attachment, Noggin } from '@noggin/engine';
import type { NogginNode } from '../types';
import { Icon } from '../Icon';
import { cn } from '../cn';
import { renderMarkdown } from '../markdown';
import { itemFor, projectTree } from '../treeOps';
import { attachmentIconName, formatAttachmentDisplay, isHttpUrl } from './attachments';
import { StateGlyph, STATE_MARK, STATE_NAME, stateOf } from './StateGlyph';
import { rowLabelText, type MarkdownMode, type TreeRowLabel } from './TreeToolbar';

interface DocumentRow {
  node: NogginNode;
  depth: number;
}

function documentRows(nodes: readonly NogginNode[], depth = 0): DocumentRow[] {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(node.linkTo ? [] : documentRows(node.children, depth + 1)),
  ]);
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
  { show, includeNotes, location }: { show: TreeRowLabel; includeNotes: boolean; location?: string | null },
): string {
  const rows = documentRows(projectTree(noggin));
  const canonical = new Map(rows.filter(({ node }) => !node.linkTo).map(({ node }) => [node.key, node]));
  const blocks: string[] = [`# ${documentTitle(noggin, location)}`];

  if (rows.length === 0) {
    blocks.push('This noggin has no items.');
  } else {
    for (const { node, depth } of rows) {
      const state = stateOf(node);
      const label = rowLabelText(node, show);
      const hashes = '#'.repeat(Math.min(depth + 2, 6));
      const heading = [label, STATE_MARK[state], node.title || '(untitled)'].filter(Boolean).join(' ');
      blocks.push(`${hashes} ${heading}`);

      if (node.linkTo) {
        const target = canonical.get(node.linkTo);
        blocks.push(target ? `Linked item · ${linkedItemHint(target, includeNotes)}` : 'Linked item');
        continue;
      }

      const item = itemFor(noggin, node.key);
      const prerequisites = (item?.after ?? []).flatMap((key) => {
        const prerequisite = canonical.get(key);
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

export function NogginMarkdown({ noggin, location, show, mode = 'preview', includeNotes = true, onOpenAttachment, style }: {
  noggin: Noggin;
  location?: string | null;
  show: TreeRowLabel;
  mode?: MarkdownMode;
  includeNotes?: boolean;
  onOpenAttachment?: (attachment: Attachment) => void;
  style?: CSSProperties;
}) {
  const instanceId = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ id: string; itemKey?: string; offset: number } | null>(null);
  const [revision, setRevision] = useState(0);
  const [activeKey, setActiveKey] = useState<string>();
  const contentsJump = useRef<string | null>(null);
  const rows = useMemo(() => documentRows(projectTree(noggin)), [noggin, revision]);
  const sourceText = useMemo(
    () => (mode === 'source' ? formatNogginMarkdown(noggin, { show, includeNotes, location }) : ''),
    [mode, noggin, revision, show, includeNotes, location],
  );
  const canonical = new Map(rows.filter(({ node }) => !node.linkTo).map(({ node }) => [node.key, node]));
  const idFor = (key: string) => `${instanceId}-item-${key}`;
  const instructionsId = `${instanceId}-instructions`;

  const rememberPosition = useCallback(() => {
    const root = scroller.current;
    if (!root) return;
    const top = root.getBoundingClientRect().top;
    let current: HTMLElement | undefined;
    for (const element of root.querySelectorAll<HTMLElement>('[data-reading-anchor]')) {
      // scrollTop rounds to whole pixels when a section jump lands.
      if (current && element.getBoundingClientRect().top > top + 25) break;
      current = element;
    }
    anchor.current = root.scrollTop > 0 && current
      ? { id: current.id, itemKey: current.dataset.itemKey, offset: current.getBoundingClientRect().top - top }
      : null;
    setActiveKey(current?.dataset.itemKey);
  }, []);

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
    const held = anchor.current;
    const element = held
      ? document.getElementById(held.id) ?? (held.itemKey ? document.getElementById(idFor(held.itemKey)) : null)
      : null;
    if (held && element && root.contains(element)) {
      root.scrollTop += element.getBoundingClientRect().top - root.getBoundingClientRect().top - held.offset;
    }
    rememberPosition();
  }, [rows, show, includeNotes, rememberPosition]);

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

  const contents = rows.filter(({ depth }) => depth < 2);
  const activePath = rows.find(({ node }) => node.key === activeKey)?.node.path;
  const hasInstructions = noggin.instructions.trim().length > 0;
  const outlineLink = ({ node, depth }: DocumentRow) => (
    <a
      key={node.key}
      href={`#${idFor(node.key)}`}
      className={cn('noggin-markdown-outline-link', depth > 0 && 'is-child')}
      aria-current={activeKey === node.key || (depth === 1 && activePath?.startsWith(`${node.path}.`)) ? 'location' : undefined}
      onClick={(event) => jumpTo(idFor(node.key), event)}
    >
      <span className={cn('noggin-state', stateOf(node))} title={STATE_NAME[stateOf(node)]}>
        <StateGlyph state={stateOf(node)} size={13} />
      </span>
      <span>{rowLabelText(node, show)} {node.title || '(untitled)'}</span>
    </a>
  );

  return (
    <div
      ref={scroller}
      className={cn(
        'noggin-tree-body noggin-markdown',
        !includeNotes && 'noggin-markdown--no-notes',
        mode === 'source' && 'noggin-markdown--source',
      )}
      style={style}
      tabIndex={0}
      role="region"
      aria-label="Read-only Markdown view"
      onScroll={mode === 'preview' ? rememberPosition : undefined}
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
                    {contents.map(({ node }) => (
                      <DropdownMenu.Item
                        key={node.key}
                        className="ctx-item"
                        onSelect={() => { contentsJump.current = idFor(node.key); }}
                      >
                        <span className={cn('noggin-state', stateOf(node))} aria-hidden="true">
                          <StateGlyph state={stateOf(node)} size={13} />
                        </span>
                        <span>{rowLabelText(node, show)} {node.title || '(untitled)'}</span>
                      </DropdownMenu.Item>
                    ))}
                    {hasInstructions && (
                      <DropdownMenu.Item className="ctx-item" onSelect={() => { contentsJump.current = instructionsId; }}>Instructions</DropdownMenu.Item>
                    )}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            </div>
          )}
          <h1 className="noggin-markdown-title">{documentTitle(noggin, location)}</h1>
          {rows.length === 0 && <p className="noggin-markdown-empty">This noggin has no items.</p>}
          {rows.map(({ node, depth }) => {
            const state = stateOf(node);
            const item = itemFor(noggin, node.key);
            const target = node.linkTo ? canonical.get(node.linkTo) : undefined;
            const label = rowLabelText(node, show);
            const prerequisites = (item?.after ?? []).flatMap((key) => {
              const prerequisite = canonical.get(key);
              return prerequisite ? [prerequisite] : [];
            });
            return (
              <section
                key={node.key}
                className={cn('noggin-markdown-item', depth === 0 && 'is-root', state === 'done' && 'is-done')}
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
                >
                  {label && <span className="noggin-markdown-path">{label}</span>}
                  <span className={cn('noggin-state', state)} title={STATE_NAME[state]}>
                    <span className="noggin-sr-only">{STATE_NAME[state]}: </span>
                    <StateGlyph state={state} size={depth === 0 ? 20 : 16} />
                  </span>
                  {target ? (
                    <a href={`#${idFor(target.key)}`} onClick={(event) => jumpTo(idFor(target.key), event)}>
                      {node.title || '(untitled)'} <Icon name="link" />
                    </a>
                  ) : <span>{node.title || '(untitled)'}</span>}
                </div>
                {node.linkTo ? (
                  <p className="noggin-markdown-relation">
                    Linked item{target && (
                      <>
                        {' '}&middot;{' '}
                        <a href={`#${idFor(target.key)}`} onClick={(event) => jumpTo(idFor(target.key), event)}>
                          {linkedItemHint(target, includeNotes)}
                        </a>
                      </>
                    )}
                  </p>
                ) : (
                  <>
                    {prerequisites.length > 0 && (
                      <div className="noggin-markdown-relation">
                        {state === 'waiting' ? 'Waiting on' : 'Prerequisites'}
                        <ul>
                          {prerequisites.map((prerequisite) => (
                            <li key={prerequisite.key}>
                              <a href={`#${idFor(prerequisite.key)}`} onClick={(event) => jumpTo(idFor(prerequisite.key), event)}>
                                <span className={cn('noggin-state', stateOf(prerequisite))} title={STATE_NAME[stateOf(prerequisite)]}>
                                  <StateGlyph state={stateOf(prerequisite)} size={12} />
                                </span>
                                {prerequisite.path} {prerequisite.title || '(untitled)'}
                              </a>
                            </li>
                          ))}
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
                            const canClick = Boolean(onOpenAttachment) || isHttpUrl(att.target);
                            return (
                              <li key={att.target}>
                                {canClick ? (
                                  <a
                                    href={isHttpUrl(att.target) ? att.target : '#'}
                                    target={isHttpUrl(att.target) && !onOpenAttachment ? '_blank' : undefined}
                                    rel={isHttpUrl(att.target) && !onOpenAttachment ? 'noopener noreferrer' : undefined}
                                    title={display.tooltip}
                                    onClick={(event) => {
                                      if (onOpenAttachment) {
                                        event.preventDefault();
                                        onOpenAttachment(att);
                                      }
                                    }}
                                  >
                                    <Icon name={icon} />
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
  );
}
