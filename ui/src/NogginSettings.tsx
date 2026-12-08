import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Noggin } from '@noggin/engine';
import { SETTINGS, type SettingId, type SettingValue } from '@noggin/settings';
import { Icon } from './Icon';
import { NogginNoteEditor } from './NogginNoteEditor';
import { useSetting } from './settings';
import { StateGlyph, STATE_NAME, type ItemState } from './internal/StateGlyph';
import { toTreeRowLabel, toTreeView } from './internal/TreeToolbar';

const AGENT_SETTINGS = [
  { id: 'agent.sessionStartContext', label: 'Context at session start' },
  { id: 'agent.promptContext', label: 'Context on each prompt' },
  { id: 'agent.midTurnNudge', label: 'Remind mid-turn after edits or todo changes' },
  { id: 'agent.stopCheck', label: 'Require an update before finishing' },
  { id: 'agent.nextPromptReminder', label: 'Remind on the next prompt' },
  { id: 'agent.changeSummary', label: 'Chat change summaries' },
  { id: 'agent.subagentContext', label: 'Context for helper agents' },
] as const;

type BooleanSettingId = {
  [K in SettingId]: SettingValue<K> extends boolean ? K : never;
}[SettingId];

const STATES: readonly ItemState[] = ['draft', 'ready', 'in_progress', 'done', 'paused', 'waiting', 'archived'];
const AGENT_TODO_STATES: readonly ItemState[] = ['ready', 'in_progress', 'done', 'paused', 'waiting'];

/** @public Props for {@link NogginSettings}. */
export interface NogginSettingsProps {
  /** Toolbar button that opens the global settings dialog. */
  trigger: ReactElement;
}

/** @public Machine-wide global settings, saved through {@link NogginSettingsProvider}. */
export function NogginSettings({ trigger }: NogginSettingsProps) {
  const [open, setOpen] = useState(false);
  const [userInstructions, setUserInstructions] = useSetting('agent.instructions');
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-settings"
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
          <div className="noggin-settings-body">
            <fieldset className="noggin-settings-section">
              <legend>Display</legend>
              <ChoiceSetting
                id="theme"
                label="Theme"
                options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]}
              />
              <BooleanSetting id="tree.stateColoredTitles" label="Color titles by state" />
              <BooleanSetting
                id="ui.ignoreReducedMotion"
                label="Ignore Windows prefers-reduced-motion controls"
                description={SETTINGS['ui.ignoreReducedMotion'].description}
              />
            </fieldset>
            <fieldset className="noggin-settings-section">
              <legend>Agent co-maintenance</legend>
              <p className="noggin-settings-help">Agent hooks apply to Copilot sessions. Session-start context applies to new sessions.</p>
              {AGENT_SETTINGS.map(({ id, label }) => (
                <BooleanSetting
                  key={id}
                  id={id}
                  label={label}
                  description={SETTINGS[id].description.replace(/^Copilot extension: /, '')}
                />
              ))}
            </fieldset>
            <fieldset className="noggin-settings-section">
              <legend>Instructions for agents</legend>
              <p className="noggin-settings-help">How agents should keep all your noggins up to date.</p>
              <InstructionsField
                placeholder="How agents should keep all your noggins up to date…"
                saved={userInstructions}
                save={(text) => setUserInstructions(text)}
              />
            </fieldset>
            <fieldset className="noggin-settings-section">
              <legend>Agent todos</legend>
              <BooleanSetting id="agentTodos.enabled" label="Show the agent todos panel" />
            </fieldset>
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

/** @public Props for {@link PerNogginSettings}. */
export interface PerNogginSettingsProps {
  /** The open noggin whose per-noggin settings and instructions are edited. */
  noggin: Noggin | null;
  /** Location key for per-noggin settings; defaults to `noggin.location`. */
  location?: string | null;
  /** Header button that opens this noggin's settings dialog. */
  trigger: ReactElement;
}

/** @public Settings and agent instructions scoped to one open noggin. */
export function PerNogginSettings({ noggin, location, trigger }: PerNogginSettingsProps) {
  const [open, setOpen] = useState(false);
  const settingsLocation = location ?? noggin?.location ?? undefined;
  const [docTitle, setDocTitle] = useState(() => noggin?.title ?? '');
  const [docInstructions, setDocInstructions] = useState(() => noggin?.instructions ?? '');

  useEffect(() => {
    if (!noggin) {
      setDocTitle('');
      setDocInstructions('');
      return;
    }
    setDocTitle(noggin.title ?? '');
    setDocInstructions(noggin.instructions);
    const sub = noggin.onDidChange((changes) => {
      if (changes.some((c) => c.kind === 'title')) setDocTitle(noggin.title ?? '');
      if (changes.some((c) => c.kind === 'instructions')) setDocInstructions(noggin.instructions);
    });
    return () => sub.dispose();
  }, [noggin]);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-settings"
          onKeyDown={(event) => event.stopPropagation()}
        >
          <div className="noggin-settings-header">
            <Dialog.Title className="noggin-dialog-title">
              <Icon name="settings-gear" /> Noggin settings
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="noggin-dialog-btn" aria-label="Close noggin settings" title="Close noggin settings">
                <Icon name="close" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="noggin-settings-description">
            {settingsLocation ? `Applies only to ${settingsLocation}.` : 'Applies only to this noggin.'}
          </Dialog.Description>
          <div className="noggin-settings-body">
            {noggin && (
              <fieldset className="noggin-settings-section">
                <legend>Title</legend>
                <TitleField
                  saved={docTitle}
                  placeholder={settingsLocation ?? 'Optional display title for this noggin'}
                  readOnly={noggin.readOnly === true}
                  save={async (title) => { await noggin.setTitle({ title }); }}
                />
              </fieldset>
            )}
            <fieldset className="noggin-settings-section">
              <legend>Tree display</legend>
              <ChoiceSetting
                id="tree.show"
                noggin={settingsLocation}
                label="Show before each title"
                options={[['none', 'None'], ['position', 'Position'], ['path', 'Path'], ['key', 'Key']]}
              />
              <ChoiceSetting
                id="tree.view"
                noggin={settingsLocation}
                label="Tree view"
                options={[['orient', 'Orient'], ['natural', 'Natural'], ['flow', 'Flow'], ['timeline', 'Pulse'], ['markdown', 'Markdown']]}
              />
              <StateFilters
                id="tree.hiddenStates"
                noggin={settingsLocation}
                label="Visible item states"
              />
              <BooleanSetting
                id="tree.autoFold"
                noggin={settingsLocation}
                label="Auto-fold matching details"
                description="Collapse done, paused, waiting, and archived branches whose descendants all share the same state."
              />
            </fieldset>
            {noggin && (
              <fieldset className="noggin-settings-section">
                <legend>Instructions for agents</legend>
                <p className="noggin-settings-help">
                  How agents should keep this noggin up to date. Stored in the noggin and layered on top of your global instructions.
                </p>
                <InstructionsField
                  placeholder="How agents should keep this noggin up to date…"
                  saved={docInstructions}
                  save={async (text) => { await noggin.setInstructions({ text }); }}
                />
              </fieldset>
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

type SaveStatus = { kind: 'saved' } | { kind: 'error'; message: string } | null;

function TitleField({ saved, placeholder, readOnly, save }: {
  saved: string;
  placeholder: string;
  readOnly: boolean;
  save: (title: string) => void | Promise<void>;
}) {
  const inputId = useId();
  const [draft, setDraft] = useState(saved);
  const [status, setStatus] = useState<SaveStatus>(null);

  useEffect(() => {
    setDraft(saved);
  }, [saved]);

  useEffect(() => {
    if (status?.kind !== 'saved') return;
    const t = setTimeout(() => setStatus(null), 2000);
    return () => clearTimeout(t);
  }, [status]);

  const commit = async (nextRaw: string) => {
    const next = nextRaw.trim();
    if (next === saved) return;
    setStatus(null);
    try {
      await save(next);
      setStatus({ kind: 'saved' });
    } catch (err) {
      setStatus({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="noggin-settings-field">
      <div className="noggin-settings-title-row">
        <label htmlFor={inputId} className="noggin-sr-only">Noggin title</label>
        <input
          id={inputId}
          type="text"
          className="noggin-settings-text-input"
          value={draft}
          placeholder={placeholder}
          disabled={readOnly}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={() => { void commit(draft); }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void commit(draft);
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setDraft(saved);
            }
          }}
        />
        {status?.kind === 'saved' && (
          <span className="noggin-instructions-status" role="status">
            <Icon name="check" /> Saved
          </span>
        )}
      </div>
      <p className="noggin-settings-help">Shown in the header instead of the URI. Leave blank to show the URI.</p>
      {status?.kind === 'error' && (
        <div className="noggin-instructions-error" role="alert">{status.message}</div>
      )}
    </div>
  );
}

function InstructionsField({ placeholder, saved, save }: {
  placeholder: string;
  saved: string;
  save: (text: string) => void | Promise<void>;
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
      <NogginNoteEditor
        key={rev}
        initialValue={saved}
        placeholder={placeholder}
        onSubmit={(text) => { void onSubmit(text); }}
        submitLabel="Save"
        submitIcon="save"
        allowEmpty
        autoFocus={false}
      />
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

function ChoiceSetting({ id, noggin, label, options }: {
  id: 'theme' | 'tree.show' | 'tree.view';
  noggin?: string;
  label: string;
  options: readonly (readonly [string, string])[];
}) {
  const [value, setValue, error] = useSetting(id, noggin);
  const shown = id === 'tree.show' ? toTreeRowLabel(value) : id === 'tree.view' ? toTreeView(value) : value;
  const controlId = useId();
  return (
    <div className="noggin-settings-field">
      <div className="noggin-settings-choice">
        <label htmlFor={controlId}>{label}</label>
        <select id={controlId} value={shown} onChange={(event) => setValue(event.currentTarget.value)}>
          {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>
      </div>
      <SettingError error={error} />
    </div>
  );
}

function StateFilters({ id, noggin, label }: {
  id: 'tree.hiddenStates' | 'agentTodos.hiddenStatuses';
  noggin?: string;
  label: string;
}) {
  const [hidden, setHidden, error] = useSetting(id, noggin);
  const states = id === 'agentTodos.hiddenStatuses' ? [...AGENT_TODO_STATES, 'unknown'] as const : STATES;
  return (
    <fieldset className="noggin-settings-states">
      <legend>{label}</legend>
      <div className="noggin-settings-state-options">
        {states.map((state) => (
          <label key={state} className="noggin-settings-toggle">
            <input
              type="checkbox"
              checked={!hidden.includes(state)}
              onChange={(event) => setHidden(event.currentTarget.checked
                ? hidden.filter((s) => s !== state)
                : [...hidden, state])}
            />
            <span className={`noggin-state ${state}`} aria-hidden="true">
              {state === 'unknown' ? '?' : <StateGlyph state={state} />}
            </span>
            <span>{state === 'unknown' ? 'Unknown status' : STATE_NAME[state]}</span>
          </label>
        ))}
      </div>
      <SettingError error={error} />
    </fieldset>
  );
}
