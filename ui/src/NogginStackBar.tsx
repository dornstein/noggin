// NogginStackBar — slim top action bar shared by Copilot Canvas and
// Electron Desktop.
//
// Supports two left-side layouts:
//   - Switcher mode (`openNoggins` provided): active noggin title + dropdown
//     menu listing open noggins (each with hover-to-close `×`), a separator,
//     and `New noggin…` / `Open noggin…` menu items, plus a direct close `×`
//     for the active noggin.
//   - Legacy stack-bar mode (`openNoggins` omitted): standalone `New` and
//     `Open` buttons.
//   Right: optional active-folder indicator, optional host slot, global
//          settings gear.

import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Icon } from './Icon';
import { WorkspaceFolderIcon } from './WorkspaceFolderIcon';
import { cn } from './cn';
import { NogginSettings } from './NogginSettings';
import { WorkButton, WorkIndicator } from './WorkIndicator';
import { NEW_NOGGIN_SPOT, OPEN_NOGGIN_SPOT, renameNoggin } from './internal/nogginWork';
import { SETTINGS_SPOT } from './settings';
import { nogginSpot, type WorkOptions } from './work.js';
import {
  displayLocationLabel,
  normalizeStackUri,
  normalizeWorkspacePath,
  relativePathInWorkspace,
} from './nogginStackStore';

/** @public One open noggin entry displayed in {@link NogginStackBar}'s switcher dropdown. */
export interface NogginSwitcherEntry {
  readonly uri: string;
  readonly title?: string | null;
  readonly readOnly?: boolean;
  readonly missing?: boolean;
  readonly itemsDone?: number | null;
  readonly itemsTotal?: number | null;
}

/** @public Props for {@link NogginStackBar}. */
export interface NogginStackBarProps {
  /** Open the New noggin dialog. */
  readonly onNew?: () => void;
  /** Open the Open noggin dialog. */
  readonly onOpen: () => void;
  /**
   * Open noggins shown in the top-rail active-noggin switcher dropdown.
   * When provided, replaces the standalone New / Open buttons with the
   * active noggin switcher + direct close button.
   */
  readonly openNoggins?: readonly NogginSwitcherEntry[];
  /**
   * When true, this host allows at most one open noggin at a time: the title
   * trigger stays in the top bar (with direct close when open), and its menu
   * offers only New noggin… and Open noggin… without an open-noggins list.
   */
  readonly singleNoggin?: boolean;
  /** Currently active (selected) noggin URI when `openNoggins` is provided. */
  readonly activeUri?: string | null;
  /** Called when the user selects an open noggin from the switcher dropdown. */
  readonly onSelectNoggin?: (uri: string) => void;
  /** Called when the user closes an open noggin from the top rail or switcher dropdown. */
  readonly onCloseNoggin?: (uri: string) => void;
  /** Called when the user renames the active noggin inline in the top rail (used in `singleNoggin` mode). */
  readonly onRenameNoggin?: (uri: string, nextTitle: string, opts: WorkOptions) => Promise<unknown>;
  /** Optional workspace folder used to shorten untitled in-workspace noggin labels in the switcher. Defaults to `workspacePath`. */
  readonly labelWorkspacePath?: string | null;
  /** Optional attached workspace folder path. Shown right-aligned when set. */
  readonly workspacePath?: string | null;
  /** Increment to replay the workspace-change transition (e.g. on cross-session reveal). */
  readonly workspaceTransitionKey?: number;
  /** Called when the user clicks the right-aligned workspace folder pill (typically opens Open -> Workspace). */
  readonly onBrowseWorkspace?: () => void;
  /** Optional host-specific right-side controls rendered before the global settings gear. */
  readonly rightTools?: ReactNode;
  /** Whether Global Settings is enabled (default true). */
  readonly settingsEnabled?: boolean;
  /** Optional custom global settings trigger/element; defaults to `<NogginSettings />`. */
  readonly settingsControl?: ReactNode;
  readonly className?: string;
}

function switcherEntryLabel(
  entry: NogginSwitcherEntry,
  labelWorkspacePath: string | null | undefined,
): { text: string; fullDisplay: string; isPath: boolean; relPath: string | null } {
  const fullDisplay = displayLocationLabel(entry.uri);
  const trimmedTitle = (entry.title ?? '').trim();
  if (trimmedTitle) {
    return { text: trimmedTitle, fullDisplay, isPath: false, relPath: null };
  }
  const relPath = relativePathInWorkspace(entry.uri, labelWorkspacePath);
  if (relPath) {
    return { text: relPath, fullDisplay, isPath: true, relPath };
  }
  return { text: fullDisplay, fullDisplay, isPath: true, relPath: null };
}

function renderEntryText(label: ReturnType<typeof switcherEntryLabel>): ReactNode {
  if (label.relPath) {
    return (
      <>
        <span className="noggin-pane-rel-prefix">{label.relPath.slice(0, 2)}</span>
        {label.relPath.slice(2)}
      </>
    );
  }
  return label.text;
}

/** @public Top action bar for a noggin workspace host. */
export function NogginStackBar({
  onNew,
  onOpen,
  openNoggins,
  singleNoggin = false,
  activeUri,
  onSelectNoggin,
  onCloseNoggin,
  onRenameNoggin,
  labelWorkspacePath,
  workspacePath,
  workspaceTransitionKey = 0,
  onBrowseWorkspace,
  rightTools,
  settingsEnabled = true,
  settingsControl,
  className,
}: NogginStackBarProps): ReactElement {
  const ws = normalizeWorkspacePath(workspacePath);
  const labelWs = labelWorkspacePath !== undefined ? labelWorkspacePath : workspacePath;
  const [menuOpen, setMenuOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const [tickSeq, setTickSeq] = useState(0);
  const prevWsRef = useRef<string | null>(ws);
  const prevKeyRef = useRef<number>(workspaceTransitionKey);

  useEffect(() => {
    const wsChanged = prevWsRef.current !== ws;
    const keyChanged = prevKeyRef.current !== workspaceTransitionKey;
    const hadPrevWs = Boolean(prevWsRef.current);
    prevWsRef.current = ws;
    prevKeyRef.current = workspaceTransitionKey;
    if (!ws) return;
    if ((wsChanged && hadPrevWs) || keyChanged) {
      setTickSeq((s) => s + 1);
    }
  }, [ws, workspaceTransitionKey]);

  const useSwitcher = openNoggins !== undefined;
  const activeNorm = activeUri ? normalizeStackUri(activeUri) : null;
  const activeEntry = useSwitcher
    ? ((activeNorm ? openNoggins.find((e) => normalizeStackUri(e.uri) === activeNorm) : null)
      ?? openNoggins[0]
      ?? null)
    : null;
  const activeLabel = activeEntry ? switcherEntryLabel(activeEntry, labelWs) : null;
  const canInlineRename = Boolean(
    singleNoggin && activeEntry && onRenameNoggin && !activeEntry.readOnly && !activeEntry.missing,
  );

  useEffect(() => {
    setEditingTitle(false);
  }, [activeEntry?.uri]);

  useEffect(() => {
    if (!editingTitle) return;
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
  }, [editingTitle]);

  const startInlineRename = () => {
    if (!canInlineRename || !activeEntry) return;
    setMenuOpen(false);
    setTitleDraft((activeEntry.title ?? '').trim());
    setEditingTitle(true);
  };

  const commitInlineRename = () => {
    if (!editingTitle || !activeEntry || !onRenameNoggin) {
      setEditingTitle(false);
      return;
    }
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    const prev = (activeEntry.title ?? '').trim();
    if (trimmed === prev) return;
    const { uri } = activeEntry;
    void renameNoggin(uri, (opts) => onRenameNoggin(uri, trimmed, opts));
  };

  return (
    <div className={cn('noggin-stack-bar', useSwitcher && 'noggin-stack-bar--switcher', className)} role="toolbar" aria-label="Noggin stack actions">
      <div className="noggin-stack-bar-left">
        {useSwitcher ? (
          <div className="noggin-stack-switcher">
            {singleNoggin ? (
              activeEntry && activeLabel ? (
                canInlineRename ? (
                  editingTitle ? (
                    <input
                      ref={titleInputRef}
                      type="text"
                      className="noggin-stack-switcher-title-input"
                      aria-label="Noggin title"
                      value={titleDraft}
                      placeholder={activeLabel.fullDisplay}
                      onChange={(e) => setTitleDraft(e.currentTarget.value)}
                      onBlur={commitInlineRename}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitInlineRename();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingTitle(false);
                        }
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="noggin-stack-switcher-trigger noggin-stack-switcher-trigger--editable"
                      aria-label={`Active noggin: ${activeLabel.text}`}
                      title={`${activeLabel.fullDisplay} — click to rename`}
                      onClick={startInlineRename}
                    >
                      <span className={cn('noggin-stack-switcher-title', activeLabel.isPath && 'is-path')}>
                        {renderEntryText(activeLabel)}
                      </span>
                    </button>
                  )
                ) : (
                  <span
                    className="noggin-stack-switcher-trigger noggin-stack-switcher-trigger--static"
                    title={activeLabel.fullDisplay}
                  >
                    <span className={cn('noggin-stack-switcher-title', activeLabel.isPath && 'is-path')}>
                      {renderEntryText(activeLabel)}
                    </span>
                    {activeEntry.readOnly && (
                      <span className="noggin-stack-pane-readonly" title="Read-only" aria-label="Read-only">
                        <Icon name="lock-small" />
                      </span>
                    )}
                    {activeEntry.missing && (
                      <span className="noggin-stack-pane-missing-pill">Missing</span>
                    )}
                  </span>
                )
              ) : (
                <span className="noggin-stack-switcher-trigger noggin-stack-switcher-trigger--static is-empty">
                  <span className="noggin-stack-switcher-placeholder">No open noggin</span>
                </span>
              )
            ) : (
            <DropdownMenu.Root open={menuOpen} onOpenChange={setMenuOpen}>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className={cn(
                    'noggin-stack-switcher-trigger',
                    !activeEntry && 'is-empty',
                  )}
                  aria-label={activeLabel ? `Active noggin: ${activeLabel.text}` : 'Noggin menu'}
                  title={activeLabel
                    ? `${activeLabel.fullDisplay} — ${singleNoggin ? 'open or create a noggin' : 'switch, open, or create a noggin'}`
                    : 'Open or create a noggin'}
                >
                  {activeLabel ? (
                    <span className={cn('noggin-stack-switcher-title', activeLabel.isPath && 'is-path')}>
                      {renderEntryText(activeLabel)}
                    </span>
                  ) : (
                    <span className="noggin-stack-switcher-placeholder">No open noggin</span>
                  )}
                  {activeEntry?.readOnly && (
                    <span className="noggin-stack-pane-readonly" title="Read-only" aria-label="Read-only">
                      <Icon name="lock-small" />
                    </span>
                  )}
                  {activeEntry?.missing && (
                    <span className="noggin-stack-pane-missing-pill">Missing</span>
                  )}
                  <Icon name="chevron-down" className="noggin-stack-switcher-chevron" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  className="ctx-menu noggin-switcher-menu"
                  align="start"
                  sideOffset={4}
                  collisionPadding={8}
                  onKeyDown={(e) => { e.stopPropagation(); }}
                >
                  {!singleNoggin && openNoggins.length > 0 && (
                    <>
                      {openNoggins.map((entry) => {
                        const isActive = activeEntry !== null
                          && normalizeStackUri(entry.uri) === normalizeStackUri(activeEntry.uri);
                        const label = switcherEntryLabel(entry, labelWs);
                        const hasCounts = !entry.missing
                          && typeof entry.itemsDone === 'number'
                          && typeof entry.itemsTotal === 'number';
                        return (
                          <div
                            key={entry.uri}
                            className={cn('noggin-switcher-row', isActive && 'is-active')}
                          >
                            <DropdownMenu.Item
                              className="ctx-item noggin-switcher-item"
                              aria-current={isActive ? 'true' : undefined}
                              onSelect={() => {
                                if (!isActive) onSelectNoggin?.(entry.uri);
                              }}
                            >
                              <span className="ctx-icon" aria-hidden="true">
                                {isActive ? <Icon name="check" /> : null}
                              </span>
                              <span
                                className={cn('noggin-switcher-item-label', label.isPath && 'is-path')}
                                title={label.fullDisplay}
                              >
                                {renderEntryText(label)}
                              </span>
                              {entry.readOnly && (
                                <span className="noggin-stack-pane-readonly" title="Read-only" aria-hidden="true">
                                  <Icon name="lock-small" />
                                </span>
                              )}
                              {entry.missing ? (
                                <span className="noggin-switcher-item-hint">Missing</span>
                              ) : hasCounts ? (
                                <span className="noggin-switcher-item-hint">
                                  {entry.itemsDone}/{entry.itemsTotal}
                                </span>
                              ) : null}
                            </DropdownMenu.Item>
                            {onCloseNoggin && (
                              <button
                                type="button"
                                className="noggin-switcher-row-close"
                                aria-label={`Close ${label.text}`}
                                title={`Close ${label.text}`}
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  onCloseNoggin(entry.uri);
                                  if (openNoggins.length <= 1) setMenuOpen(false);
                                }}
                              >
                                <Icon name="close" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                      <DropdownMenu.Separator className="ctx-sep" />
                    </>
                  )}
                  {onNew && (
                    <DropdownMenu.Item
                      className="ctx-item"
                      onSelect={() => { onNew(); }}
                    >
                      <span className="ctx-icon" aria-hidden="true">
                        <Icon name="add" />
                      </span>
                      <span className="ctx-label">New noggin…</span>
                    </DropdownMenu.Item>
                  )}
                  <DropdownMenu.Item
                    className="ctx-item"
                    onSelect={() => { onOpen(); }}
                  >
                    <span className="ctx-icon" aria-hidden="true">
                      <Icon name="folder-opened" />
                    </span>
                    <span className="ctx-label">Open noggin…</span>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            )}

            {canInlineRename && activeEntry && !editingTitle && (
              <WorkIndicator spots={[nogginSpot(activeEntry.uri, 'title')]} />
            )}
            {activeEntry && activeLabel && onCloseNoggin && (
              <button
                type="button"
                className="noggin-stack-pane-tool noggin-stack-switcher-close"
                aria-label={`Close ${activeLabel.text}`}
                title={`Close ${activeLabel.text}`}
                onClick={() => onCloseNoggin(activeEntry.uri)}
              >
                <Icon name="close" />
              </button>
            )}
          </div>
        ) : (
          <>
            {onNew && (
              <WorkButton
                spot={NEW_NOGGIN_SPOT}
                icon={<Icon name="add" />}
                className="noggin-stack-browse-btn"
                title="Create a new noggin"
                onClick={onNew}
              >
                <span>New</span>
              </WorkButton>
            )}
            <WorkButton
              spot={OPEN_NOGGIN_SPOT}
              icon={<Icon name="folder-opened" />}
              className="noggin-stack-browse-btn"
              title="Open an existing noggin"
              onClick={onOpen}
            >
              <span>Open</span>
            </WorkButton>
          </>
        )}
      </div>

      <div className="noggin-stack-bar-right">
        {ws && (
          <button
            key={tickSeq > 0 ? `ws-${tickSeq}` : 'ws-init'}
            type="button"
            className={cn(
              'noggin-stack-workspace-pill',
              tickSeq > 0 && 'noggin-stack-workspace-pill--tick',
            )}
            title={`Active folder: ${ws} — click to open workspace noggins`}
            onClick={onBrowseWorkspace ?? onOpen}
          >
            <span className="noggin-stack-workspace-icon" data-workspace-pill-icon="true">
              <WorkspaceFolderIcon size={13} />
            </span>
            <span className="noggin-stack-workspace-text">{ws}</span>
          </button>
        )}
        {rightTools}
        {settingsControl !== undefined ? settingsControl : (
          <NogginSettings
            trigger={(
              <WorkButton
                spot={SETTINGS_SPOT}
                className="noggin-stack-pane-tool"
                icon={<Icon name="settings-gear" />}
                aria-label="Global settings"
                title="Global settings"
                disabled={!settingsEnabled}
              />
            )}
          />
        )}
      </div>
    </div>
  );
}
