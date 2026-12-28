import { useEffect, useId, useMemo, useRef, useState, type ReactElement, type RefObject } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Noggin } from '@noggin/engine';
import { SETTINGS, type SettingId, type SettingValue } from '@noggin/settings';
import { Icon } from './Icon';
import { NogginNoteEditor } from './NogginNoteEditor';
import { NogginSection, useMemorySectionState } from './NogginSection';
import { displayLocationLabel } from './nogginStackStore';
import { useSetting } from './settings';

const THEME_OPTIONS = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] as const;

const GLOBAL_INSTRUCTIONS_DESCRIPTION = 'How agents should keep all your noggins up to date.';
const NOGGIN_INSTRUCTIONS_DESCRIPTION = 'How agents should keep this noggin up to date. Stored in the noggin and layered on top of your global instructions.';

const AGENT_SETTINGS = [
  { id: 'agent.sessionStartContext', label: 'Context at session start' },
  { id: 'agent.promptContext', label: 'Context on each prompt' },
  { id: 'agent.midTurnNudge', label: 'Remind mid-turn after edits or todo changes' },
  { id: 'agent.progressReminder', label: 'Remind when a progress update is due' },
  { id: 'agent.stopCheck', label: 'Require an update before finishing' },
  { id: 'agent.nextPromptReminder', label: 'Remind on the next prompt' },
  { id: 'agent.changeSummary', label: 'Chat change summaries' },
  { id: 'agent.subagentContext', label: 'Context for helper agents' },
  { id: 'agent.replaceAskUser', label: 'Agents ask questions in the noggin' },
] as const;

const RUN_IN_OPTIONS = [
  ['nested', 'Nested session'],
  ['chat', 'Current session'],
] as const;

function tokenizeQuery(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function matchesTokens(
  tokens: readonly string[],
  parts: readonly (string | null | undefined)[],
): boolean {
  if (tokens.length === 0) return true;
  const haystack = parts.filter(Boolean).join(' ').toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

type BooleanSettingId = {
  [K in SettingId]: SettingValue<K> extends boolean ? K : never;
}[SettingId];

/** @public A setting only some apps use, shown by {@link NogginSettings} when the app says it uses it. */
export type AppSettingId = 'skills.runIn' | 'agentTodos.enabled' | (typeof AGENT_SETTINGS)[number]['id'];

/** @public Props for {@link NogginSettings}. */
export interface NogginSettingsProps {
  /** Toolbar button that opens the global settings dialog. */
  trigger: ReactElement;
  /** Which settings that only some apps use this app does. The rest are left out. */
  appSettings?: readonly AppSettingId[];
  /** What the app has to say about its "Agent co-maintenance" settings. */
  agentSettingsDescription?: string;
}

const NO_APP_SETTINGS: readonly AppSettingId[] = [];

/** @public Machine-wide global settings, saved through {@link NogginSettingsProvider}. */
export function NogginSettings({
  trigger, appSettings = NO_APP_SETTINGS, agentSettingsDescription,
}: NogginSettingsProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [userInstructions, setUserInstructions] = useSetting('agent.instructions');
  const [displayOpen, setDisplayOpen] = useMemorySectionState('settings:global:display', true);
  const [skillsOpen, setSkillsOpen] = useMemorySectionState('settings:global:skills', true);
  const [agentOpen, setAgentOpen] = useMemorySectionState('settings:global:agent', true);
  const [instructionsOpen, setInstructionsOpen] = useMemorySectionState('settings:global:instructions', true);
  const [todosOpen, setTodosOpen] = useMemorySectionState('settings:global:todos', true);

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const trimmedQuery = query.trim();
  const tokens = useMemo(() => tokenizeQuery(query), [query]);
  const isSearching = tokens.length > 0;

  const showTheme = matchesTokens(tokens, [
    'Display', 'theme', 'Theme', SETTINGS.theme.description, ...THEME_OPTIONS.flat(),
  ]);
  const showStateColoredTitles = matchesTokens(tokens, [
    'Display', 'tree.stateColoredTitles', 'Color titles by state', SETTINGS['tree.stateColoredTitles'].description,
  ]);
  const showWordWrap = matchesTokens(tokens, [
    'Display', 'tree.wordWrap', 'Word wrap', SETTINGS['tree.wordWrap'].description,
  ]);
  const showAutoCollapse = matchesTokens(tokens, [
    'Display', 'panes.autoCollapseOnOpen', 'Collapse other panes when opening a noggin', SETTINGS['panes.autoCollapseOnOpen'].description,
  ]);
  const showIgnoreReducedMotion = matchesTokens(tokens, [
    'Display', 'ui.ignoreReducedMotion', 'Ignore Windows prefers-reduced-motion controls', SETTINGS['ui.ignoreReducedMotion'].description,
  ]);
  const showDisplaySection = showTheme || showStateColoredTitles || showWordWrap || showAutoCollapse || showIgnoreReducedMotion;

  const visibleAgentSettings = useMemo(
    () => AGENT_SETTINGS.filter(({ id, label }) => appSettings.includes(id) && matchesTokens(tokens, [
      'Agent co-maintenance', agentSettingsDescription, id, label, SETTINGS[id].description,
    ])),
    [tokens, appSettings, agentSettingsDescription],
  );
  const showAgentSection = visibleAgentSettings.length > 0;

  const showSkillsSection = appSettings.includes('skills.runIn') && matchesTokens(tokens, [
    'Skills', 'skills.runIn', 'Run skills in', SETTINGS['skills.runIn'].description, ...RUN_IN_OPTIONS.flat(),
  ]);

  const showInstructionsSection = matchesTokens(tokens, [
    'Instructions for agents', GLOBAL_INSTRUCTIONS_DESCRIPTION, 'agent.instructions', SETTINGS['agent.instructions'].description,
  ]);

  const showTodosSection = appSettings.includes('agentTodos.enabled') && matchesTokens(tokens, [
    'Agent todos', 'agentTodos.enabled', 'Show the agent todos panel', SETTINGS['agentTodos.enabled'].description,
  ]);

  const hasMatches = showDisplaySection || showSkillsSection || showAgentSection || showInstructionsSection || showTodosSection;

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-settings"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            searchInputRef.current?.focus();
          }}
          onEscapeKeyDown={(event) => {
            if (query && document.activeElement === searchInputRef.current) {
              event.preventDefault();
              setQuery('');
            }
          }}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <div className="noggin-settings-header">
            <Dialog.Title className="noggin-dialog-title">
              <Icon name="settings-gear" /> Global settings
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="noggin-dialog-btn" aria-label="Close settings" title="Close settings">
                <Icon name="close" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="noggin-settings-description">
            Applies to all your noggins on this machine.
          </Dialog.Description>
          <SettingsSearchField inputRef={searchInputRef} value={query} onChange={setQuery} />
          <div className="noggin-settings-body">
            {showDisplaySection && (
              <NogginSection
                title="Display"
                role="group"
                collapsible={!isSearching}
                open={isSearching ? true : displayOpen}
                onOpenChange={setDisplayOpen}
              >
                {showTheme && (
                  <ChoiceSetting
                    id="theme"
                    label="Theme"
                    options={THEME_OPTIONS}
                  />
                )}
                {showStateColoredTitles && (
                  <BooleanSetting id="tree.stateColoredTitles" label="Color titles by state" />
                )}
                {showWordWrap && (
                  <BooleanSetting
                    id="tree.wordWrap"
                    label="Word wrap"
                    description={SETTINGS['tree.wordWrap'].description}
                  />
                )}
                {showAutoCollapse && (
                  <BooleanSetting
                    id="panes.autoCollapseOnOpen"
                    label="Collapse other panes when opening a noggin"
                    description={SETTINGS['panes.autoCollapseOnOpen'].description}
                  />
                )}
                {showIgnoreReducedMotion && (
                  <BooleanSetting
                    id="ui.ignoreReducedMotion"
                    label="Ignore Windows prefers-reduced-motion controls"
                    description={SETTINGS['ui.ignoreReducedMotion'].description}
                  />
                )}
              </NogginSection>
            )}
            {showSkillsSection && (
              <NogginSection
                title="Skills"
                role="group"
                collapsible={!isSearching}
                open={isSearching ? true : skillsOpen}
                onOpenChange={setSkillsOpen}
              >
                <ChoiceSetting id="skills.runIn" label="Run skills in" options={RUN_IN_OPTIONS} />
              </NogginSection>
            )}
            {showAgentSection && (
              <NogginSection
                title="Agent co-maintenance"
                role="group"
                collapsible={!isSearching}
                open={isSearching ? true : agentOpen}
                onOpenChange={setAgentOpen}
                description={agentSettingsDescription}
              >
                {visibleAgentSettings.map(({ id, label }) => (
                  <BooleanSetting
                    key={id}
                    id={id}
                    label={label}
                    description={SETTINGS[id].description}
                  />
                ))}
              </NogginSection>
            )}
            {showInstructionsSection && (
              <NogginSection
                title="Instructions for agents"
                role="group"
                collapsible={!isSearching}
                open={isSearching ? true : instructionsOpen}
                onOpenChange={setInstructionsOpen}
                description={GLOBAL_INSTRUCTIONS_DESCRIPTION}
              >
                <InstructionsField
                  placeholder="How agents should keep all your noggins up to date…"
                  saved={userInstructions}
                  save={(text) => setUserInstructions(text)}
                />
              </NogginSection>
            )}
            {showTodosSection && (
              <NogginSection
                title="Agent todos"
                role="group"
                collapsible={!isSearching}
                open={isSearching ? true : todosOpen}
                onOpenChange={setTodosOpen}
              >
                <BooleanSetting id="agentTodos.enabled" label="Show the agent todos panel" />
              </NogginSection>
            )}
            {!hasMatches && (
              <div className="noggin-settings-empty" role="status">
                No settings matching &ldquo;{trimmedQuery}&rdquo;.
              </div>
            )}
          </div>
          <div className="noggin-dialog-buttons">
            <Dialog.Close asChild>
              <button type="button" className="noggin-dialog-btn primary">Done</button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** @public Props for {@link NogginInstructionsDialog}. */
export interface NogginInstructionsDialogProps {
  /** The open noggin whose per-noggin agent instructions are edited. */
  noggin: Noggin | null;
  /** Show the noggin's source, given its `sourceUri`. */
  onViewSource?: (sourceUri: string) => void | Promise<void>;
  /** Optional trigger button that opens this dialog. Omit when controlling `open` externally. */
  trigger?: ReactElement;
  /** Controlled open state (when omitted, managed internally by `trigger`). */
  open?: boolean;
  /** Controlled open-state change handler. */
  onOpenChange?: (open: boolean) => void;
}

/** @public Dialog for editing agent instructions stored in one open noggin. */
export function NogginInstructionsDialog({
  noggin,
  onViewSource,
  trigger,
  open: controlledOpen,
  onOpenChange,
}: NogginInstructionsDialogProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const sourceUri = noggin?.sourceUri;
  const [docInstructions, setDocInstructions] = useState(() => noggin?.instructions ?? '');

  useEffect(() => {
    if (!noggin) {
      setDocInstructions('');
      return;
    }
    setDocInstructions(noggin.instructions);
    const sub = noggin.onDidChange((changes) => {
      if (changes.some((c) => c.kind === 'instructions')) setDocInstructions(noggin.instructions);
    });
    return () => sub.dispose();
  }, [noggin]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-settings noggin-instructions-dialog"
          onKeyDown={(event) => event.stopPropagation()}
        >
          <div className="noggin-settings-header">
            <Dialog.Title className="noggin-dialog-title">
              <Icon name="book" /> Instructions for agents
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                type="button"
                className="noggin-dialog-btn"
                aria-label="Close instructions for agents"
                title="Close instructions for agents"
              >
                <Icon name="close" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="noggin-settings-description">
            {NOGGIN_INSTRUCTIONS_DESCRIPTION}
            {sourceUri && onViewSource ? (
              <>
                {' '}Stored in{' '}
                <button
                  type="button"
                  className="noggin-settings-file-link"
                  title="View source"
                  onClick={() => { void onViewSource(sourceUri); }}
                >
                  <span>{displayLocationLabel(sourceUri)}</span>
                  <Icon name="go-to-file" />
                </button>
                .
              </>
            ) : null}
          </Dialog.Description>
          <div className="noggin-settings-body">
            {noggin && (
              <InstructionsField
                placeholder="How agents should keep this noggin up to date…"
                saved={docInstructions}
                readOnly={noggin.readOnly === true}
                save={async (text) => { await noggin.setInstructions({ text }); }}
              />
            )}
          </div>
          <div className="noggin-dialog-buttons">
            <Dialog.Close asChild>
              <button type="button" className="noggin-dialog-btn primary">Done</button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SettingsSearchField({
  inputRef,
  value,
  onChange,
  placeholder = 'Search settings…',
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="noggin-settings-search-wrap">
      <Icon name="search" className="noggin-settings-search-icon" />
      <input
        ref={inputRef}
        type="search"
        className="noggin-settings-search-input"
        aria-label="Search settings"
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      {value && (
        <button
          type="button"
          className="noggin-settings-search-clear"
          aria-label="Clear search"
          title="Clear search (Esc)"
          onMouseDown={(event) => { event.preventDefault(); }}
          onClick={() => {
            onChange('');
            inputRef.current?.focus();
          }}
        >
          <Icon name="close" />
        </button>
      )}
    </div>
  );
}

type SaveStatus = { kind: 'saved' } | { kind: 'error'; message: string } | null;

function InstructionsField({ placeholder, saved, save, readOnly = false, autoFocus = false }: {
  placeholder: string;
  saved: string;
  save: (text: string) => void | Promise<void>;
  readOnly?: boolean;
  autoFocus?: boolean;
}) {
  const saveRef = useRef(save);
  saveRef.current = save;
  const lastSaved = useRef(saved);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    if (saved !== lastSaved.current) {
      lastSaved.current = saved;
      setRev((r) => r + 1);
    }
  }, [saved]);

  const [status, setStatus] = useState<SaveStatus>(null);
  useEffect(() => {
    if (status?.kind !== 'saved') return;
    const t = setTimeout(() => setStatus(null), 2000);
    return () => clearTimeout(t);
  }, [status]);

  const onSubmit = async (text: string) => {
    if (readOnly) return;
    lastSaved.current = text;
    setStatus(null);
    try {
      await saveRef.current(text);
      setStatus({ kind: 'saved' });
    } catch (err) {
      setStatus({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="noggin-settings-field">
      {status?.kind === 'saved' && (
        <div className="noggin-instructions-status" role="status">
          <Icon name="check" /> Saved
        </div>
      )}
      {status?.kind === 'error' && (
        <div className="noggin-instructions-error" role="alert">{status.message}</div>
      )}
      {readOnly ? (
        <p className="noggin-settings-help">
          {saved.trim() ? saved : 'No instructions recorded for this read-only noggin.'}
        </p>
      ) : (
        <NogginNoteEditor
          key={rev}
          initialValue={saved}
          placeholder={placeholder}
          onSubmit={(text) => { void onSubmit(text); }}
          submitLabel="Save"
          submitIcon="save"
          allowEmpty
          autoFocus={autoFocus && rev === 0}
        />
      )}
    </div>
  );
}

function SettingError({ error }: { error: string | null }) {
  return error ? <div className="noggin-settings-error" role="alert">Not saved: {error}</div> : null;
}

function BooleanSetting({ id, noggin, label, description }: {
  id: BooleanSettingId;
  noggin?: string;
  label: string;
  description?: string;
}) {
  const [value, setValue, error] = useSetting(id, noggin);
  const descriptionId = useId();
  return (
    <div className="noggin-settings-field">
      <label className="noggin-settings-toggle">
        <input
          type="checkbox"
          checked={value}
          aria-describedby={description ? descriptionId : undefined}
          onChange={(event) => setValue(event.currentTarget.checked)}
        />
        <span>{label}</span>
      </label>
      {description && <p id={descriptionId} className="noggin-settings-help">{description}</p>}
      <SettingError error={error} />
    </div>
  );
}

function ChoiceSetting({ id, noggin, label, description, options }: {
  id: 'theme' | 'skills.runIn';
  noggin?: string;
  label: string;
  description?: string;
  options: readonly (readonly [string, string])[];
}) {
  const [value, setValue, error] = useSetting(id, noggin);
  const shown = value;
  const controlId = useId();
  const descriptionId = useId();
  return (
    <div className="noggin-settings-field">
      <div className="noggin-settings-choice">
        <label htmlFor={controlId}>{label}</label>
        <select
          id={controlId}
          value={shown}
          aria-describedby={description ? descriptionId : undefined}
          onChange={(event) => setValue(event.currentTarget.value)}
        >
          {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
      </div>
      {description && <p id={descriptionId} className="noggin-settings-help">{description}</p>}
      <SettingError error={error} />
    </div>
  );
}
