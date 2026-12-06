import { useId, useState, type ReactElement } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { SETTINGS, type SettingId, type SettingValue } from '@noggin/settings';
import { Icon } from './Icon';
import { useSetting } from './settings';
import { StateGlyph, STATE_NAME, type ItemState } from './internal/StateGlyph';
import { toTreeRowLabel, toTreeView } from './internal/TreeToolbar';

const AGENT_SETTINGS = [
  { id: 'agent.sessionStartContext', label: 'Context at session start' },
  { id: 'agent.promptContext', label: 'Context on each prompt' },
  { id: 'agent.midTurnNudge', label: 'Remind when agent todos change' },
  { id: 'agent.stopCheck', label: 'Require an update before finishing' },
  { id: 'agent.nextPromptReminder', label: 'Remind on the next prompt' },
  { id: 'agent.changeSummary', label: 'Chat change summaries' },
  { id: 'agent.subagentContext', label: 'Context for helper agents' },
] as const;

type BooleanSettingId = {
  [K in SettingId]: SettingValue<K> extends boolean ? K : never;
}[SettingId];

const STATES: readonly ItemState[] = ['ready', 'in_progress', 'done', 'paused', 'waiting'];

/** @public Props for {@link NogginSettings}. */
export interface NogginSettingsProps {
  /** Toolbar button that opens the dialog. */
  trigger: ReactElement;
  /** Opens the host's existing agent-instructions editor. */
  onOpenInstructions?: () => void;
}

/** @public Machine-wide settings, saved through {@link NogginSettingsProvider}. */
export function NogginSettings({ trigger, onOpenInstructions }: NogginSettingsProps) {
  const [open, setOpen] = useState(false);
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
              <Icon name="settings-gear" /> Settings
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="noggin-dialog-btn" aria-label="Close settings" title="Close settings">
                <Icon name="close" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="noggin-settings-description">
            Changes save automatically for all your noggins on this machine.
          </Dialog.Description>
          <div className="noggin-settings-body">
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
              <legend>Display</legend>
              <ChoiceSetting
                id="theme"
                label="Theme"
                options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]}
              />
              <ChoiceSetting
                id="tree.show"
                label="Show before each title"
                options={[['none', 'None'], ['position', 'Position'], ['path', 'Path'], ['key', 'Key']]}
              />
              <ChoiceSetting
                id="tree.view"
                label="Tree view"
                options={[['natural', 'Natural'], ['flow', 'Flow'], ['timeline', 'Timeline']]}
              />
              <BooleanSetting id="tree.stateColoredTitles" label="Color titles by state" />
              <StateFilters id="tree.hiddenStates" label="Visible item states" />
            </fieldset>
            <fieldset className="noggin-settings-section">
              <legend>Agent todos</legend>
              <BooleanSetting id="agentTodos.open" label="Expand the agent todos panel" />
              <StateFilters id="agentTodos.hiddenStatuses" label="Visible todo states" />
            </fieldset>
          </div>
          <div className="noggin-dialog-buttons">
            {onOpenInstructions && (
              <button
                type="button"
                className="noggin-dialog-btn"
                onClick={() => { setOpen(false); onOpenInstructions(); }}
              >
                <Icon name="book" /> Instructions for agents
              </button>
            )}
            <Dialog.Close asChild>
              <button type="button" className="noggin-dialog-btn primary">Done</button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SettingError({ error }: { error: string | null }) {
  return error ? <div className="noggin-settings-error" role="alert">Not saved: {error}</div> : null;
}

function BooleanSetting({ id, label, description }: {
  id: BooleanSettingId;
  label: string;
  description?: string;
}) {
  const [value, setValue, error] = useSetting(id);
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

function ChoiceSetting({ id, label, options }: {
  id: 'theme' | 'tree.show' | 'tree.view';
  label: string;
  options: readonly (readonly [string, string])[];
}) {
  const [value, setValue, error] = useSetting(id);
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

function StateFilters({ id, label }: {
  id: 'tree.hiddenStates' | 'agentTodos.hiddenStatuses';
  label: string;
}) {
  const [hidden, setHidden, error] = useSetting(id);
  const states = id === 'agentTodos.hiddenStatuses' ? [...STATES, 'unknown'] as const : STATES;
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
