// Bottom-left floating pill palette for global & document-level canvas actions
// (Properties, who you work as, Close noggin, New noggin, Open noggin, Export, Global settings, Send
// feedback), left-aligned with ViewLensIsland. At rest it is a 30px icon pill; on hover
// or keyboard focus it expands smoothly rightward to reveal each action's
// label without shifting icons.

import { useEffect, useId, useState, type ReactElement } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Icon } from './Icon';
import { collaboratorIcon } from './activity';
import { useFindPeople, usePersonChoice } from './NogginIdentityProvider';
import { EXPORT_MARKDOWN_LABEL } from './NogginExportDialog';
import { NogginSettings, type NogginSettingsProps } from './NogginSettings';
import { WorkButton, WorkIndicator, useMayFinish } from './WorkIndicator';
import { cn } from './cn';
import { copyText } from './internal/clipboard';
import { NEW_NOGGIN_SPOT, OPEN_NOGGIN_SPOT, renameNoggin, useViewSource } from './internal/nogginWork';
import { PersonMenu, accountLabel } from './internal/PersonMenu';
import { useHoverExpandPalette } from './internal/useHoverExpandPalette';
import { displayLocationLabel } from './nogginStackStore';
import { SETTINGS_SPOT } from './settings';
import { nogginSpot, startWork, type WorkOptions } from './work.js';

/** @public Metadata for the currently open noggin surfaced in {@link GlobalSettingsPalette}'s Properties popover. */
export interface OpenNogginProperties {
  readonly uri: string;
  readonly title?: string | null;
  readonly readOnly?: boolean;
  /** The noggin's `sourceUri`. Without one, there's no View source button. */
  readonly sourceUri?: string;
  readonly missing?: boolean;
  readonly itemsDone?: number | null;
  readonly itemsTotal?: number | null;
}

/** @public Props for {@link GlobalSettingsPalette}. */
export interface GlobalSettingsPaletteProps {
  /** Currently open noggin, when one is open (enables Properties and Close noggin). */
  readonly openNoggin?: OpenNogginProperties | null;
  /** Rename the currently open noggin inline from the Properties popover. */
  readonly onRenameNoggin?: (uri: string, nextTitle: string, opts: WorkOptions) => Promise<unknown>;
  /** Show the noggin's source, given its `sourceUri`. */
  readonly onViewSource?: (sourceUri: string, opts: WorkOptions) => Promise<unknown>;
  /** Close the currently open noggin. */
  readonly onCloseNoggin?: (uri: string) => void;
  /** Open the New noggin dialog. */
  readonly onNew?: () => void;
  /** Open the Open noggin dialog. */
  readonly onOpen?: () => void;
  /** Open the Markdown export dialog for the open noggin. */
  readonly onExport?: () => void;
  /** Start sending feedback. Available with or without an open noggin. */
  readonly onSendFeedback?: (opts: WorkOptions) => Promise<unknown>;
  /** Disable opening Global Settings (e.g. before SettingsStore connects). */
  readonly disabled?: boolean;
  /** See {@link NogginSettingsProps}. */
  readonly appSettings?: NogginSettingsProps['appSettings'];
  /** See {@link NogginSettingsProps}. */
  readonly agentSettingsDescription?: string;
  readonly className?: string;
}

/** Who the person works as in the open noggin, and the menu to change it. */
function PersonRow({ location, onOpenChange }: { location: string; onOpenChange: (open: boolean) => void }) {
  const { current, spot } = usePersonChoice(location);
  const name = current ? current.name || accountLabel(current) : 'you';
  return (
    <PersonMenu location={location} side="right" onOpenChange={onOpenChange}>
      <button
        type="button"
        className="noggin-global-settings-island-btn"
        aria-label={`Work in this noggin as ${current ? accountLabel(current) : name}`}
        title={`Work in this noggin as ${current ? accountLabel(current) : name}`}
      >
        <span className="noggin-palette-icon">
          <WorkIndicator spots={[spot]} passive>
            <Icon name={current ? collaboratorIcon(current.id, undefined, current.name || current.label) : 'account'} />
          </WorkIndicator>
        </span>
        <span className="noggin-global-settings-island-text">
          <span className="noggin-global-settings-island-text-inner noggin-person-row-text">
            <span className="noggin-palette-label">{name}</span>
            <Icon name="chevron-right" />
          </span>
        </span>
      </button>
    </PersonMenu>
  );
}

/** @public Floating bottom-left pill palette for global actions. */
export function GlobalSettingsPalette({
  openNoggin = null,
  onRenameNoggin,
  onViewSource,
  onCloseNoggin,
  onNew,
  onOpen,
  onExport,
  onSendFeedback,
  disabled = false,
  appSettings,
  agentSettingsDescription,
  className,
}: GlobalSettingsPaletteProps): ReactElement {
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const [personOpen, setPersonOpen] = useState(false);
  const canChoosePerson = useFindPeople() !== null;
  const { expanded, collapseNow, containerProps } = useHoverExpandPalette({
    pinnedOpen: propertiesOpen || personOpen,
  });
  const titleInputId = useId();
  const [titleDraft, setTitleDraft] = useState('');
  const [titleSaved, setTitleSaved] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);
  const mayFinish = useMayFinish();
  const viewSource = useViewSource(onViewSource);

  const openUri = openNoggin?.uri ?? null;
  const savedTitle = (openNoggin?.title ?? '').trim();
  const canRename = Boolean(openNoggin && onRenameNoggin && !openNoggin.readOnly && !openNoggin.missing);
  const sourceUri = openNoggin?.sourceUri;
  const locationDisplay = openUri ? displayLocationLabel(openUri) : '';
  const hasCounts = Boolean(
    openNoggin
    && !openNoggin.missing
    && typeof openNoggin.itemsDone === 'number'
    && typeof openNoggin.itemsTotal === 'number',
  );

  useEffect(() => {
    if (!openUri) {
      setPropertiesOpen(false);
      return;
    }
    setTitleDraft(savedTitle);
    setTitleSaved(false);
  }, [openUri, savedTitle]);

  useEffect(() => {
    if (propertiesOpen) {
      setTitleDraft(savedTitle);
      setTitleSaved(false);
      setCopiedUri(false);
    }
  }, [propertiesOpen, savedTitle]);

  useEffect(() => {
    if (!titleSaved) return;
    const t = window.setTimeout(() => setTitleSaved(false), 1800);
    return () => window.clearTimeout(t);
  }, [titleSaved]);

  useEffect(() => {
    if (!copiedUri) return;
    const t = window.setTimeout(() => setCopiedUri(false), 1800);
    return () => window.clearTimeout(t);
  }, [copiedUri]);

  const commitTitle = () => {
    if (!canRename || !openUri || !onRenameNoggin) return;
    const next = titleDraft.trim();
    if (next === savedTitle) return;
    setTitleSaved(false);
    void renameNoggin(openUri, (opts) => onRenameNoggin(openUri, next, opts)).then(() => setTitleSaved(true));
  };

  const hasOpenActions = Boolean(openNoggin);
  const hasFileActions = Boolean(onNew || onOpen);

  return (
    <div
      className={cn(
        'noggin-island',
        'noggin-island--vertical',
        'noggin-palette',
        'noggin-palette--left',
        'noggin-global-settings-island',
        expanded && 'is-expanded',
        className,
      )}
      data-expanded={expanded ? 'true' : undefined}
      role="toolbar"
      aria-label="Global actions"
      aria-orientation="vertical"
      {...containerProps}
    >
      {openNoggin && (
        <>
          <Popover.Root open={propertiesOpen} onOpenChange={setPropertiesOpen}>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="noggin-global-settings-island-btn"
                aria-label="Noggin properties"
                title={savedTitle ? `Properties — ${savedTitle}` : 'Noggin properties'}
              >
                <span className="noggin-palette-icon">
                  <WorkIndicator
                    spots={[nogginSpot(openNoggin.uri, 'title'), ...(sourceUri ? [nogginSpot(sourceUri, 'source')] : [])]}
                    passive
                  >
                    <Icon name="info" />
                  </WorkIndicator>
                </span>
                <span className="noggin-global-settings-island-text">
                  <span className="noggin-global-settings-island-text-inner">
                    <span className="noggin-palette-label">Properties</span>
                  </span>
                </span>
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                className="noggin-properties-popover"
                side="right"
                align="end"
                sideOffset={8}
                collisionPadding={8}
                onKeyDown={(event) => { event.stopPropagation(); }}
              >
                <div className="noggin-properties-header">
                  <span className="noggin-properties-heading">Noggin properties</span>
                  <div className="noggin-properties-badges">
                    {openNoggin.readOnly && (
                      <span className="noggin-properties-badge">
                        <Icon name="lock-small" /> Read-only
                      </span>
                    )}
                    {openNoggin.missing && (
                      <span className="noggin-properties-badge is-warning">Missing</span>
                    )}
                    {hasCounts && (
                      <span className="noggin-properties-badge">
                        {openNoggin.itemsDone}/{openNoggin.itemsTotal} done
                      </span>
                    )}
                  </div>
                </div>

                <div className="noggin-properties-field">
                  <div className="noggin-properties-label-row">
                    <label htmlFor={titleInputId} className="noggin-properties-label">Title</label>
                    <WorkIndicator spots={[nogginSpot(openNoggin.uri, 'title')]} />
                    {titleSaved && (
                      <span className="noggin-properties-status" role="status">
                        <Icon name="check" /> Saved
                      </span>
                    )}
                  </div>
                  <input
                    id={titleInputId}
                    type="text"
                    className="noggin-properties-input"
                    value={titleDraft}
                    placeholder={locationDisplay || 'Untitled noggin'}
                    disabled={!canRename}
                    onChange={(event) => setTitleDraft(event.currentTarget.value)}
                    onBlur={commitTitle}
                    onKeyDown={(event) => {
                      event.stopPropagation();
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        commitTitle();
                      } else if (event.key === 'Escape') {
                        event.preventDefault();
                        if (titleDraft !== savedTitle) {
                          setTitleDraft(savedTitle);
                        } else {
                          setPropertiesOpen(false);
                        }
                      }
                    }}
                  />
                </div>

                <div className="noggin-properties-field">
                  <span className="noggin-properties-label">Location</span>
                  <div className="noggin-properties-location-row">
                    <span className="noggin-properties-location-text" title={openNoggin.uri}>
                      {locationDisplay}
                    </span>
                    <button
                      type="button"
                      className="noggin-properties-copy-btn"
                      aria-label="Copy noggin URI"
                      title={copiedUri ? 'Copied URI' : 'Copy URI'}
                      onClick={() => {
                        copyText(openNoggin.uri, () => setCopiedUri(true));
                      }}
                    >
                      <Icon name={copiedUri ? 'check' : 'copy'} />
                    </button>
                  </div>
                </div>

                {sourceUri && onViewSource && (
                  <WorkButton
                    spot={nogginSpot(sourceUri, 'source')}
                    className="noggin-dialog-btn noggin-properties-source-btn"
                    title="Open what this noggin is stored in"
                    icon={<Icon name="go-to-file" />}
                    onClick={() => {
                      void viewSource(sourceUri).then(() => {
                        setPropertiesOpen(false);
                        collapseNow();
                      });
                    }}
                  >
                    {' '}View source
                  </WorkButton>
                )}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>

          {canChoosePerson && !openNoggin.readOnly && !openNoggin.missing && (
            <PersonRow key={openNoggin.uri} location={openNoggin.uri} onOpenChange={setPersonOpen} />
          )}

          {onCloseNoggin && (
            <button
              type="button"
              className="noggin-global-settings-island-btn"
              aria-label="Close noggin"
              title="Close noggin"
              onClick={(event) => {
                setPropertiesOpen(false);
                collapseNow();
                onCloseNoggin(openNoggin.uri);
                if (event.detail > 0) event.currentTarget.blur();
              }}
            >
              <span className="noggin-palette-icon" aria-hidden="true">
                <Icon name="close" />
              </span>
              <span className="noggin-global-settings-island-text">
                <span className="noggin-global-settings-island-text-inner">
                  <span className="noggin-palette-label">Close noggin</span>
                </span>
              </span>
            </button>
          )}
        </>
      )}
      {hasOpenActions && hasFileActions && (
        <span className="noggin-global-settings-island-sep" role="separator" aria-hidden="true" />
      )}
      {onNew && (
        <WorkButton
          spot={NEW_NOGGIN_SPOT}
          icon={<Icon name="add" />}
          iconClassName="noggin-palette-icon"
          className="noggin-global-settings-island-btn"
          aria-label="New noggin"
          title="Create a new noggin"
          onClick={(event) => {
            collapseNow();
            onNew();
            if (event.detail > 0) event.currentTarget.blur();
          }}
        >
          <span className="noggin-global-settings-island-text">
            <span className="noggin-global-settings-island-text-inner">
              <span className="noggin-palette-label">New noggin…</span>
            </span>
          </span>
        </WorkButton>
      )}
      {onOpen && (
        <WorkButton
          spot={OPEN_NOGGIN_SPOT}
          icon={<Icon name="folder-opened" />}
          iconClassName="noggin-palette-icon"
          className="noggin-global-settings-island-btn"
          aria-label="Open noggin"
          title="Open a noggin (Ctrl+K)"
          onClick={(event) => {
            collapseNow();
            onOpen();
            if (event.detail > 0) event.currentTarget.blur();
          }}
        >
          <span className="noggin-global-settings-island-text">
            <span className="noggin-global-settings-island-text-inner">
              <span className="noggin-palette-label">Open noggin…</span>
            </span>
          </span>
        </WorkButton>
      )}
      {openNoggin && onExport && (
        <button
          type="button"
          className="noggin-global-settings-island-btn"
          aria-label={EXPORT_MARKDOWN_LABEL}
          title={EXPORT_MARKDOWN_LABEL}
          onClick={() => {
            collapseNow();
            onExport();
          }}
        >
          <span className="noggin-palette-icon" aria-hidden="true"><Icon name="export" /></span>
          <span className="noggin-global-settings-island-text">
            <span className="noggin-global-settings-island-text-inner">
              <span className="noggin-palette-label">{EXPORT_MARKDOWN_LABEL}</span>
            </span>
          </span>
        </button>
      )}
      {(hasFileActions || hasOpenActions) && (
        <span className="noggin-global-settings-island-sep" role="separator" aria-hidden="true" />
      )}
      <NogginSettings
        appSettings={appSettings}
        agentSettingsDescription={agentSettingsDescription}
        trigger={(
          <WorkButton
            spot={SETTINGS_SPOT}
            className="noggin-global-settings-island-btn"
            icon={<Icon name="settings-gear" />}
            iconClassName="noggin-palette-icon"
            aria-label="Global settings"
            title="Global settings"
            disabled={disabled}
            onClick={(event) => {
              collapseNow();
              if (event.detail > 0) event.currentTarget.blur();
            }}
          >
            <span className="noggin-global-settings-island-text">
              <span className="noggin-global-settings-island-text-inner">
                <span className="noggin-palette-label">Global settings</span>
              </span>
            </span>
          </WorkButton>
        )}
      />
      {onSendFeedback && (
        <WorkButton
          spot="feedback"
          className="noggin-global-settings-island-btn"
          icon={<Icon name="feedback" />}
          iconClassName="noggin-palette-icon"
          aria-label="Send feedback"
          title="Send feedback"
          onClick={(event) => {
            collapseNow();
            void startWork(
              { spot: 'feedback', doing: 'Opening the feedback page', mayFinish },
              (signal) => onSendFeedback({ signal }),
            );
            if (event.detail > 0) event.currentTarget.blur();
          }}
        >
          <span className="noggin-global-settings-island-text">
            <span className="noggin-global-settings-island-text-inner">
              <span className="noggin-palette-label">Send feedback…</span>
            </span>
          </span>
        </WorkButton>
      )}
    </div>
  );
}
