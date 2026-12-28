// Bottom-left floating pill palette for global & document-level canvas actions
// (Properties, Close noggin, New noggin, Open noggin, Global settings, Send
// feedback), left-aligned with ViewLensIsland. At rest it is a 30px icon pill; on hover
// or keyboard focus it expands smoothly rightward to reveal each action's
// label without shifting icons.

import { useEffect, useId, useState, type ReactElement } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Icon } from './Icon';
import { NogginSettings, type NogginSettingsProps } from './NogginSettings';
import { cn } from './cn';
import { copyText } from './internal/clipboard';
import { useHoverExpandPalette } from './internal/useHoverExpandPalette';
import { displayLocationLabel } from './nogginStackStore';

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
  readonly onRenameNoggin?: (uri: string, nextTitle: string) => void | Promise<void>;
  /** Show the noggin's source, given its `sourceUri`. */
  readonly onViewSource?: (sourceUri: string) => void | Promise<void>;
  /** Close the currently open noggin. */
  readonly onCloseNoggin?: (uri: string) => void;
  /** Open the New noggin dialog. */
  readonly onNew?: () => void;
  /** Open the Open noggin dialog. */
  readonly onOpen?: () => void;
  /** Start sending feedback. Available with or without an open noggin. */
  readonly onSendFeedback?: () => void;
  /** Disable opening Global Settings (e.g. before SettingsStore connects). */
  readonly disabled?: boolean;
  /** See {@link NogginSettingsProps}. */
  readonly appSettings?: NogginSettingsProps['appSettings'];
  /** See {@link NogginSettingsProps}. */
  readonly agentSettingsDescription?: string;
  readonly className?: string;
}

/** @public Floating bottom-left pill palette for Properties, Close, New, Open, and Global Settings. */
export function GlobalSettingsPalette({
  openNoggin = null,
  onRenameNoggin,
  onViewSource,
  onCloseNoggin,
  onNew,
  onOpen,
  onSendFeedback,
  disabled = false,
  appSettings,
  agentSettingsDescription,
  className,
}: GlobalSettingsPaletteProps): ReactElement {
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const { expanded, collapseNow, containerProps } = useHoverExpandPalette({
    pinnedOpen: propertiesOpen,
  });
  const titleInputId = useId();
  const [titleDraft, setTitleDraft] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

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
    setSaveState('idle');
    setSaveError(null);
  }, [openUri, savedTitle]);

  useEffect(() => {
    if (propertiesOpen) {
      setTitleDraft(savedTitle);
      setSaveState('idle');
      setSaveError(null);
      setCopiedUri(false);
    }
  }, [propertiesOpen, savedTitle]);

  useEffect(() => {
    if (saveState !== 'saved') return;
    const t = window.setTimeout(() => setSaveState('idle'), 1800);
    return () => window.clearTimeout(t);
  }, [saveState]);

  useEffect(() => {
    if (!copiedUri) return;
    const t = window.setTimeout(() => setCopiedUri(false), 1800);
    return () => window.clearTimeout(t);
  }, [copiedUri]);

  const commitTitle = async () => {
    if (!canRename || !openUri || !onRenameNoggin) return;
    const next = titleDraft.trim();
    if (next === savedTitle) return;
    setSaveState('idle');
    setSaveError(null);
    try {
      await onRenameNoggin(openUri, next);
      setSaveState('saved');
    } catch (err) {
      setSaveState('error');
      setSaveError(err instanceof Error ? err.message : String(err));
    }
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
                <span className="noggin-palette-icon" aria-hidden="true">
                  <Icon name="info" />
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
                    {saveState === 'saved' && (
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
                    onBlur={() => { void commitTitle(); }}
                    onKeyDown={(event) => {
                      event.stopPropagation();
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void commitTitle();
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
                  {saveState === 'error' && saveError && (
                    <div className="noggin-properties-error" role="alert">{saveError}</div>
                  )}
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
                  <button
                    type="button"
                    className="noggin-dialog-btn noggin-properties-source-btn"
                    title="Open what this noggin is stored in"
                    onClick={() => {
                      setPropertiesOpen(false);
                      collapseNow();
                      void onViewSource(sourceUri);
                    }}
                  >
                    <Icon name="go-to-file" /> View source
                  </button>
                )}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>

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
        <button
          type="button"
          className="noggin-global-settings-island-btn"
          aria-label="New noggin"
          title="Create a new noggin"
          onClick={(event) => {
            collapseNow();
            onNew();
            if (event.detail > 0) event.currentTarget.blur();
          }}
        >
          <span className="noggin-palette-icon" aria-hidden="true">
            <Icon name="add" />
          </span>
          <span className="noggin-global-settings-island-text">
            <span className="noggin-global-settings-island-text-inner">
              <span className="noggin-palette-label">New noggin…</span>
            </span>
          </span>
        </button>
      )}
      {onOpen && (
        <button
          type="button"
          className="noggin-global-settings-island-btn"
          aria-label="Open noggin"
          title="Open a noggin (Ctrl+K)"
          onClick={(event) => {
            collapseNow();
            onOpen();
            if (event.detail > 0) event.currentTarget.blur();
          }}
        >
          <span className="noggin-palette-icon" aria-hidden="true">
            <Icon name="folder-opened" />
          </span>
          <span className="noggin-global-settings-island-text">
            <span className="noggin-global-settings-island-text-inner">
              <span className="noggin-palette-label">Open noggin…</span>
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
          <button
            type="button"
            className="noggin-global-settings-island-btn"
            aria-label="Global settings"
            title="Global settings"
            disabled={disabled}
            onClick={(event) => {
              collapseNow();
              if (event.detail > 0) event.currentTarget.blur();
            }}
          >
            <span className="noggin-palette-icon" aria-hidden="true">
              <Icon name="settings-gear" />
            </span>
            <span className="noggin-global-settings-island-text">
              <span className="noggin-global-settings-island-text-inner">
                <span className="noggin-palette-label">Global settings</span>
              </span>
            </span>
          </button>
        )}
      />
      {onSendFeedback && (
        <button
          type="button"
          className="noggin-global-settings-island-btn"
          aria-label="Send feedback"
          title="Send feedback"
          onClick={(event) => {
            collapseNow();
            onSendFeedback();
            if (event.detail > 0) event.currentTarget.blur();
          }}
        >
          <span className="noggin-palette-icon" aria-hidden="true">
            <Icon name="feedback" />
          </span>
          <span className="noggin-global-settings-island-text">
            <span className="noggin-global-settings-island-text-inner">
              <span className="noggin-palette-label">Send feedback…</span>
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
