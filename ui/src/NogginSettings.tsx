import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactElement } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Collaborator, Noggin } from '@noggin/engine';
import { SETTINGS, type SettingId, type SettingValue } from '@noggin/settings';
import { collaboratorColor, collaboratorDisplayName, collaboratorIcon } from './activity';
import { Icon } from './Icon';
import { COLLABORATOR_GROUPS, collaboratorGroupOf } from './NogginCollaborators';
import { NogginNoteEditor } from './NogginNoteEditor';
import { NogginSection, useMemorySectionState } from './NogginSection';
import { fileUriToFsPath } from './nogginStackStore';
import { useSetting } from './settings';
import { toTreeRowLabel } from './internal/TreeToolbar';
import type { NogginWorkflowActions, NogginWorkflowRun } from './types';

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

/** @public Props for {@link NogginSettings}. */
export interface NogginSettingsProps {
  /** Toolbar button that opens the global settings dialog. */
  trigger: ReactElement;
}

/** @public Machine-wide global settings, saved through {@link NogginSettingsProvider}. */
export function NogginSettings({ trigger }: NogginSettingsProps) {
  const [open, setOpen] = useState(false);
  const [userInstructions, setUserInstructions] = useSetting('agent.instructions');
  const [displayOpen, setDisplayOpen] = useMemorySectionState('settings:global:display', true);
  const [agentOpen, setAgentOpen] = useMemorySectionState('settings:global:agent', true);
  const [instructionsOpen, setInstructionsOpen] = useMemorySectionState('settings:global:instructions', true);
  const [todosOpen, setTodosOpen] = useMemorySectionState('settings:global:todos', true);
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
            <NogginSection title="Display" role="group" collapsible open={displayOpen} onOpenChange={setDisplayOpen}>
              <ChoiceSetting
                id="theme"
                label="Theme"
                options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]}
              />
              <BooleanSetting id="tree.stateColoredTitles" label="Color titles by state" />
              <BooleanSetting
                id="panes.autoCollapseOnOpen"
                label="Collapse other panes when opening a noggin"
                description={SETTINGS['panes.autoCollapseOnOpen'].description}
              />
              <BooleanSetting
                id="ui.ignoreReducedMotion"
                label="Ignore Windows prefers-reduced-motion controls"
                description={SETTINGS['ui.ignoreReducedMotion'].description}
              />
            </NogginSection>
            <NogginSection
              title="Agent co-maintenance"
              role="group"
              collapsible
              open={agentOpen}
              onOpenChange={setAgentOpen}
              description="Agent hooks apply to Copilot sessions. Session-start context applies to new sessions."
            >
              {AGENT_SETTINGS.map(({ id, label }) => (
                <BooleanSetting
                  key={id}
                  id={id}
                  label={label}
                  description={SETTINGS[id].description.replace(/^Copilot extension: /, '')}
                />
              ))}
            </NogginSection>
            <NogginSection
              title="Instructions for agents"
              role="group"
              collapsible
              open={instructionsOpen}
              onOpenChange={setInstructionsOpen}
              description="How agents should keep all your noggins up to date."
            >
              <InstructionsField
                placeholder="How agents should keep all your noggins up to date…"
                saved={userInstructions}
                save={(text) => setUserInstructions(text)}
              />
            </NogginSection>
            <NogginSection title="Agent todos" role="group" collapsible open={todosOpen} onOpenChange={setTodosOpen}>
              <BooleanSetting id="agentTodos.enabled" label="Show the agent todos panel" />
            </NogginSection>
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
  /** Optional workflow runs scoped to this noggin (archived workflows appear alongside archived collaborators). */
  workflowRuns?: readonly NogginWorkflowRun[];
  /** Optional workflow host callbacks used to restore archived workflow runs. */
  workflowActions?: NogginWorkflowActions;
  /** Optional host handler to open the backing noggin file when `location` is a `file://` URI. */
  onOpenLocation?: (location: string) => void | Promise<void>;
  /** Header button that opens this noggin's settings dialog. Omit when controlling `open` externally. */
  trigger?: ReactElement;
  /** Controlled open state (when omitted, managed internally by `trigger`). */
  open?: boolean;
  /** Controlled open-state change handler. */
  onOpenChange?: (open: boolean) => void;
}

interface ArchivedCollaboratorRow {
  readonly id: string;
  readonly name: string;
  readonly color: number | null;
  readonly icon: string;
  readonly lastSeenAt: string;
  readonly workflowRun?: NogginWorkflowRun;
}

function formatArchivedLastActive(ts: string): string {
  const ms = Date.parse(ts);
  if (!Number.isFinite(ms)) return '';
  const diffMin = Math.max(1, Math.floor((Date.now() - ms) / 60_000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 14) return `${diffDay}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** @public Settings and agent instructions scoped to one open noggin. */
export function PerNogginSettings({
  noggin,
  location,
  workflowRuns,
  workflowActions,
  onOpenLocation,
  trigger,
  open: controlledOpen,
  onOpenChange,
}: PerNogginSettingsProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const settingsLocation = location ?? noggin?.location ?? undefined;
  const filePath = settingsLocation ? fileUriToFsPath(settingsLocation) : null;
  const [titleOpen, setTitleOpen] = useMemorySectionState('settings:noggin:title', true);
  const [displayOpen, setDisplayOpen] = useMemorySectionState('settings:noggin:display', true);
  const [instructionsOpen, setInstructionsOpen] = useMemorySectionState('settings:noggin:instructions', true);
  const [archivedOpen, setArchivedOpen] = useMemorySectionState('settings:noggin:archived', true);
  const [docTitle, setDocTitle] = useState(() => noggin?.title ?? '');
  const [docInstructions, setDocInstructions] = useState(() => noggin?.instructions ?? '');
  const [collaborators, setCollaborators] = useState<readonly Collaborator[]>(() => noggin?.collaborators ?? []);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  useEffect(() => {
    if (!noggin) {
      setDocTitle('');
      setDocInstructions('');
      setCollaborators([]);
      return;
    }
    setDocTitle(noggin.title ?? '');
    setDocInstructions(noggin.instructions);
    setCollaborators(noggin.collaborators ?? []);
    const sub = noggin.onDidChange((changes) => {
      if (changes.some((c) => c.kind === 'title')) setDocTitle(noggin.title ?? '');
      if (changes.some((c) => c.kind === 'instructions')) setDocInstructions(noggin.instructions);
      if (changes.some((c) => c.kind === 'collaborators')) setCollaborators(noggin.collaborators ?? []);
    });
    return () => sub.dispose();
  }, [noggin]);

  const archivedCollaborators = useMemo<ArchivedCollaboratorRow[]>(() => {
    const workflowById = new Map<string, NogginWorkflowRun>();
    for (const run of workflowRuns ?? []) {
      workflowById.set(run.collaboratorId, run);
    }
    const rows: ArchivedCollaboratorRow[] = [];
    const seen = new Set<string>();
    for (const c of collaborators) {
      const workflowRun = workflowById.get(c.id);
      if (!c.archived && !workflowRun?.archived) continue;
      seen.add(c.id);
      rows.push({
        id: c.id,
        name: c.name || workflowRun?.displayName || workflowRun?.skillName || collaboratorDisplayName(c.id),
        color: c.color,
        icon: collaboratorIcon(c.id),
        lastSeenAt: workflowRun?.updatedAt && workflowRun.updatedAt > c.lastSeenAt ? workflowRun.updatedAt : c.lastSeenAt,
        ...(workflowRun ? { workflowRun } : {}),
      });
    }
    for (const run of workflowRuns ?? []) {
      if (!run.archived || seen.has(run.collaboratorId)) continue;
      seen.add(run.collaboratorId);
      rows.push({
        id: run.collaboratorId,
        name: run.displayName || run.skillName || collaboratorDisplayName(run.collaboratorId),
        color: null,
        icon: collaboratorIcon(run.collaboratorId),
        lastSeenAt: run.updatedAt,
        workflowRun: run,
      });
    }
    rows.sort((a, b) => {
      const ta = Date.parse(a.lastSeenAt);
      const tb = Date.parse(b.lastSeenAt);
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
    return rows;
  }, [collaborators, workflowRuns]);

  const archivedCollaboratorGroups = useMemo(
    () => COLLABORATOR_GROUPS
      .map((group) => ({
        ...group,
        rows: archivedCollaborators.filter(
          (row) => collaboratorGroupOf(row.id, Boolean(row.workflowRun)) === group.kind,
        ),
      }))
      .filter((group) => group.rows.length > 0),
    [archivedCollaborators],
  );

  const handleRestoreCollaborator = async (row: ArchivedCollaboratorRow) => {
    setRestoreError(null);
    setRestoringId(row.id);
    try {
      if (row.workflowRun && workflowActions?.onRestore) {
        await workflowActions.onRestore(row.workflowRun);
      } else if (noggin && !noggin.readOnly) {
        await noggin.archiveCollaborator({ id: row.id, archived: false });
      }
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : String(err));
    } finally {
      setRestoringId((cur) => (cur === row.id ? null : cur));
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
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
            {settingsLocation && filePath && onOpenLocation ? (
              <>
                Applies only to{' '}
                <button
                  type="button"
                  className="noggin-settings-file-link"
                  title={`Open ${filePath}`}
                  onClick={() => { void onOpenLocation(settingsLocation); }}
                >
                  <span>{filePath}</span>
                  <Icon name="go-to-file" />
                </button>
                .
              </>
            ) : settingsLocation ? (
              `Applies only to ${settingsLocation}.`
            ) : (
              'Applies only to this noggin.'
            )}
          </Dialog.Description>
          <div className="noggin-settings-body">
            {noggin && (
              <NogginSection title="Title" role="group" collapsible open={titleOpen} onOpenChange={setTitleOpen}>
                <TitleField
                  saved={docTitle}
                  placeholder={settingsLocation ?? 'Optional display title for this noggin'}
                  readOnly={noggin.readOnly === true}
                  save={async (title) => { await noggin.setTitle({ title }); }}
                />
              </NogginSection>
            )}
            <NogginSection title="Item display" role="group" collapsible open={displayOpen} onOpenChange={setDisplayOpen}>
              <ChoiceSetting
                id="item.titlePrefix"
                noggin={settingsLocation}
                label="Title prefix"
                description="Shown before each item title across views and chat summaries."
                options={[['none', 'None'], ['position', 'Position'], ['path', 'Path'], ['key', 'Key']]}
              />
            </NogginSection>
            {noggin && (
              <NogginSection
                title="Instructions for agents"
                role="group"
                collapsible
                open={instructionsOpen}
                onOpenChange={setInstructionsOpen}
                description="How agents should keep this noggin up to date. Stored in the noggin and layered on top of your global instructions."
              >
                <InstructionsField
                  placeholder="How agents should keep this noggin up to date…"
                  saved={docInstructions}
                  save={async (text) => { await noggin.setInstructions({ text }); }}
                />
              </NogginSection>
            )}
            {noggin && (
              <NogginSection
                title="Archived collaborators"
                role="group"
                collapsible
                open={archivedOpen}
                onOpenChange={setArchivedOpen}
                badge={archivedCollaborators.length > 0 ? (
                  <span className="noggin-section-card-count" aria-label={`${archivedCollaborators.length} archived`}>
                    {archivedCollaborators.length}
                  </span>
                ) : undefined}
                description="Hidden from the toolbar and inactive menu. Their names and colors stay intact in item history."
              >
                {restoreError && (
                  <div className="noggin-settings-error" role="alert">Could not restore: {restoreError}</div>
                )}
                {archivedCollaborators.length === 0 ? (
                  <p className="noggin-settings-archived-empty">No archived collaborators.</p>
                ) : (
                  <div className="noggin-settings-archived-groups" role="list" aria-label="Archived collaborators">
                    {archivedCollaboratorGroups.map((group, groupIndex) => (
                      <Fragment key={group.kind}>
                        {groupIndex > 0 && <div className="noggin-settings-archived-sep" role="separator" />}
                        <div className="noggin-settings-archived-group">
                          <div className="noggin-settings-archived-group-header">{group.label}</div>
                          {group.rows.map((row) => {
                            const canRestore = Boolean((row.workflowRun && workflowActions?.onRestore) || !noggin.readOnly);
                            const lastActive = formatArchivedLastActive(row.lastSeenAt);
                            return (
                              <div key={row.id} role="listitem" className="noggin-settings-archived-row">
                                <span
                                  className="noggin-settings-archived-icon"
                                  style={{ color: collaboratorColor(row.id, row.color) }}
                                  aria-hidden="true"
                                >
                                  <Icon name={row.icon} />
                                </span>
                                <div className="noggin-settings-archived-info" title={row.id}>
                                  <span className="noggin-settings-archived-name">{row.name}</span>
                                  {lastActive && (
                                    <span className="noggin-settings-archived-meta">Last active {lastActive}</span>
                                  )}
                                </div>
                                {canRestore && (
                                  <button
                                    type="button"
                                    className="noggin-dialog-btn small"
                                    disabled={restoringId === row.id}
                                    aria-label={`Restore ${row.name}`}
                                    onClick={() => { void handleRestoreCollaborator(row); }}
                                  >
                                    Restore
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </Fragment>
                    ))}
                  </div>
                )}
              </NogginSection>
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

function ChoiceSetting({ id, noggin, label, description, options }: {
  id: 'theme' | 'item.titlePrefix';
  noggin?: string;
  label: string;
  description?: string;
  options: readonly (readonly [string, string])[];
}) {
  const [value, setValue, error] = useSetting(id, noggin);
  const shown = id === 'item.titlePrefix' ? toTreeRowLabel(value) : value;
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
