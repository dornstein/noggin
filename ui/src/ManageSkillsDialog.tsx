// Master-detail dialog for viewing built-in skills and creating, editing,
// or deleting custom skills across `This noggin` (`doc.skills`) and
// `All my noggins` (`agent.skills` in ~/.noggin/settings.json).

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Noggin } from '@noggin/engine';
import {
  BUILTIN_SKILLS,
  MAX_SKILL_NAME_LENGTH,
  cloneSkills,
  formatSkillAppliesTo,
  isBuiltinSkillName,
  isValidSkillName,
  normalizeSkillAppliesTo,
  type NogginSkill,
  type SkillAppliesTo,
} from '@noggin/engine/skills';

import { Icon } from './Icon';
import { NogginNoteEditor } from './NogginNoteEditor';
import { WorkButton } from './WorkIndicator';
import { cn } from './cn';
import { APPLIES_TO_FLAG_OPTIONS, APPLIES_TO_STATUS_OPTIONS, appliesToLabels } from './internal/skillMenu';
import { SkillName } from './internal/SkillName';
import { renderMarkdown } from './markdown';
import { useSavedSetting } from './settings';
import type { NogginSkillLayer, NogginSkillScope } from './types';
import { clearFailed, nogginSpot, startWork, useIsWaiting } from './work.js';

/** @public Optional initial selection when opening {@link ManageSkillsDialog}. */
export interface ManageSkillsTarget {
  readonly layer: NogginSkillLayer;
  /** Existing skill name to select; omit with `isNew: true` to open a blank draft in `layer`. */
  readonly name?: string;
  readonly isNew?: boolean;
}

/** @public Props for {@link ManageSkillsDialog}. */
export interface ManageSkillsDialogProps {
  open: boolean;
  /** Active noggin whose `This noggin` skills layer is edited (null/readOnly disables noggin-layer writes). */
  noggin: Noggin | null;
  /** Optional initial skill or new-skill draft to focus when opened. */
  initialTarget?: ManageSkillsTarget | null;
  onClose: () => void;
}

type EditableLayer = 'noggin' | 'user';

type Selection =
  | { kind: 'existing'; layer: NogginSkillLayer; name: string }
  | { kind: 'new'; layer: EditableLayer };

const LAYER_LABELS: Record<NogginSkillLayer, string> = {
  noggin: 'This noggin',
  user: 'All my noggins',
  builtin: 'Built-in',
};

const SCOPE_LABELS: Record<NogginSkillScope, string> = {
  noggin: 'Whole noggin',
  item: 'Item',
  both: 'Both',
};

const SCOPE_SHORT: Record<NogginSkillScope, string> = {
  noggin: 'noggin',
  item: 'item',
  both: 'both',
};

const SCOPE_OPTIONS: readonly { value: NogginSkillScope; label: string }[] = [
  { value: 'noggin', label: 'Noggin' },
  { value: 'item', label: 'Item' },
  { value: 'both', label: 'Both' },
];

const FLAG_CHOICES: readonly { value: boolean | undefined; label: string }[] = [
  { value: undefined, label: 'Either' },
  { value: true, label: 'Yes' },
  { value: false, label: 'No' },
];

const LINE_BREAK_RE = /[\r\n]/;

function defaultSelection(
  nogginSkills: readonly NogginSkill[],
  userSkills: readonly NogginSkill[],
): Selection {
  if (nogginSkills.length > 0) return { kind: 'existing', layer: 'noggin', name: nogginSkills[0].name };
  if (userSkills.length > 0) return { kind: 'existing', layer: 'user', name: userSkills[0].name };
  return { kind: 'existing', layer: 'builtin', name: BUILTIN_SKILLS[0].name };
}

/**
 * @public
 * Manage custom skills across `This noggin` and `All my noggins`, and inspect
 * read-only `Built-in` skills. Warns whenever a custom skill shares a name with
 * a built-in skill and hides it.
 */
export function ManageSkillsDialog({
  open,
  noggin,
  initialTarget,
  onClose,
}: ManageSkillsDialogProps) {
  const [nogginSkills, setNogginSkills] = useState<readonly NogginSkill[]>(() => noggin?.skills ?? []);
  useEffect(() => {
    setNogginSkills(noggin?.skills ?? []);
    if (!noggin) return;
    const sub = noggin.onDidChange((changes) => {
      if (changes.some((c) => c.kind === 'skills')) {
        setNogginSkills(noggin.skills ?? []);
      }
    });
    return () => sub.dispose();
  }, [noggin]);

  const [userSkills, saveUserSkills] = useSavedSetting('agent.skills');
  const userSkillsRef = useRef(userSkills);
  userSkillsRef.current = userSkills;
  const spot = nogginSpot(noggin?.location, 'skills');
  const saving = useIsWaiting(spot, ['save', 'delete']);
  const canEditNoggin = Boolean(noggin && !noggin.readOnly);

  const [selection, setSelection] = useState<Selection>(() => defaultSelection(nogginSkills, userSkills));
  const [draftName, setDraftName] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftScope, setDraftScope] = useState<NogginSkillScope>('noggin');
  const [draftAppliesTo, setDraftAppliesTo] = useState<SkillAppliesTo>({});
  const [draftBody, setDraftBody] = useState('');
  const [editorRev, setEditorRev] = useState(0);
  const [editorTab, setEditorTab] = useState<'write' | 'preview'>('write');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saved, setSaved] = useState(false);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;

  const nameInputId = useId();
  const descInputId = useId();
  const prevOpenRef = useRef(false);

  const draftChanged = () => {
    setSaved(false);
    clearFailed(spot, ['save', 'delete']);
  };

  const loadDraftFromSelection = (
    nextSel: Selection,
    nSkills: readonly NogginSkill[],
    uSkills: readonly NogginSkill[],
  ) => {
    setSelection(nextSel);
    setConfirmDelete(false);
    draftChanged();
    setEditorTab('write');
    if (nextSel.kind === 'new') {
      setDraftName('');
      setDraftDescription('');
      setDraftScope('noggin');
      setDraftAppliesTo({});
      setDraftBody('');
      setEditorRev((r) => r + 1);
      return;
    }
    const source = nextSel.layer === 'noggin'
      ? nSkills
      : nextSel.layer === 'user'
        ? uSkills
        : BUILTIN_SKILLS;
    const found = source.find((s) => s.name.toLowerCase() === nextSel.name.toLowerCase());
    if (found) {
      setDraftName(found.name);
      setDraftDescription(found.description);
      setDraftScope(found.scope);
      setDraftAppliesTo(found.appliesTo ?? {});
      setDraftBody(found.body);
      setEditorRev((r) => r + 1);
    }
  };

  // Initialize selection whenever the dialog transitions to open.
  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (!justOpened) return;
    const currentNoggin = noggin?.skills ?? [];
    let next: Selection;
    if (initialTarget?.isNew && (initialTarget.layer === 'noggin' || initialTarget.layer === 'user')) {
      next = { kind: 'new', layer: initialTarget.layer };
    } else if (initialTarget?.name) {
      next = { kind: 'existing', layer: initialTarget.layer, name: initialTarget.name };
    } else {
      next = defaultSelection(currentNoggin, userSkills);
    }
    loadDraftFromSelection(next, currentNoggin, userSkills);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTarget]);

  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 2200);
    return () => clearTimeout(t);
  }, [saved]);

  const hiddenBuiltins = useMemo(() => {
    const map = new Map<string, EditableLayer>();
    for (const s of userSkills) map.set(s.name.toLowerCase(), 'user');
    for (const s of nogginSkills) map.set(s.name.toLowerCase(), 'noggin');
    return map;
  }, [nogginSkills, userSkills]);

  if (!open) return null;

  const selectedBuiltin = selection.kind === 'existing' && selection.layer === 'builtin'
    ? BUILTIN_SKILLS.find((s) => s.name.toLowerCase() === selection.name.toLowerCase()) ?? BUILTIN_SKILLS[0]
    : null;

  const selectedCustom: NogginSkill | null = selection.kind === 'existing' && selection.layer !== 'builtin'
    ? (selection.layer === 'noggin' ? nogginSkills : userSkills).find(
        (s) => s.name.toLowerCase() === selection.name.toLowerCase(),
      ) ?? null
    : null;

  const isEditingCustom = selection.kind === 'new' || (selection.kind === 'existing' && selection.layer !== 'builtin');
  const editableLayer: EditableLayer = selection.layer === 'user' ? 'user' : 'noggin';
  const layerReadOnly = editableLayer === 'noggin' && !canEditNoggin;

  const trimmedName = draftName.trim();
  const trimmedDesc = draftDescription.trim();
  const trimmedBody = draftBody.trim();

  const layerList = editableLayer === 'noggin' ? nogginSkills : userSkills;
  const originalName = selection.kind === 'existing' ? selection.name : null;

  const draftStatuses = draftAppliesTo.status ?? APPLIES_TO_STATUS_OPTIONS.map((o) => o.value);
  const toggleStatus = (value: (typeof draftStatuses)[number]) => {
    const status = draftStatuses.includes(value)
      ? draftStatuses.filter((s) => s !== value)
      : [...draftStatuses, value];
    const { status: _previous, ...flags } = draftAppliesTo;
    setDraftAppliesTo(status.length === APPLIES_TO_STATUS_OPTIONS.length ? flags : { ...flags, status });
    draftChanged();
  };
  const effectiveAppliesTo = draftScope === 'noggin' ? undefined : draftAppliesTo;
  const neverApplies = Boolean(
    effectiveAppliesTo
    && draftStatuses.length === 1 && draftStatuses[0] === 'done'
    && (effectiveAppliesTo.waiting || effectiveAppliesTo.paused),
  );

  let validationError: string | null = null;
  if (isEditingCustom) {
    if (!trimmedName) {
      validationError = 'Name is required.';
    } else if (!isValidSkillName(trimmedName)) {
      validationError = `Use lowercase letters, digits, and hyphens (1–${MAX_SKILL_NAME_LENGTH} chars).`;
    } else if (
      layerList.some(
        (s) => s.name.toLowerCase() === trimmedName.toLowerCase()
          && (!originalName || s.name.toLowerCase() !== originalName.toLowerCase()),
      )
    ) {
      validationError = `A skill named "${trimmedName}" already exists in ${LAYER_LABELS[editableLayer]}.`;
    } else if (LINE_BREAK_RE.test(trimmedDesc)) {
      validationError = 'Description must be a single line.';
    } else if (neverApplies) {
      validationError = 'Done items are never waiting or paused, so this would match nothing.';
    } else if (!trimmedBody) {
      validationError = 'Instructions are required.';
    }
  }

  const isDirty = selection.kind === 'new'
    ? Boolean(trimmedName || trimmedDesc || trimmedBody)
    : Boolean(
        selectedCustom
        && (
          trimmedName !== selectedCustom.name
          || trimmedDesc !== selectedCustom.description
          || draftScope !== selectedCustom.scope
          || formatSkillAppliesTo(effectiveAppliesTo) !== formatSkillAppliesTo(selectedCustom.appliesTo)
          || trimmedBody !== selectedCustom.body
        ),
      );

  const hidesBuiltin = isEditingCustom && Boolean(trimmedName) && isBuiltinSkillName(trimmedName);

  const handleSave = () => {
    if (!isEditingCustom || layerReadOnly || validationError || saving) return;
    setSaved(false);
    const appliesTo = normalizeSkillAppliesTo(effectiveAppliesTo);
    const record: NogginSkill = {
      name: trimmedName,
      description: trimmedDesc,
      scope: draftScope,
      ...(appliesTo ? { appliesTo } : {}),
      body: trimmedBody,
    };
    const renameFrom = originalName && originalName.toLowerCase() !== record.name.toLowerCase()
      ? originalName
      : undefined;
    void startWork({ spot, name: 'save', doing: 'Saving the skill' }, async (signal) => {
      if (editableLayer === 'noggin') {
        if (!noggin) throw new Error('No open noggin to save to.');
        await noggin.setSkill({ ...record, ...(renameFrom ? { renameFrom } : {}) }, { signal });
      } else {
        const next = cloneSkills(userSkillsRef.current);
        if (renameFrom) {
          const fromIdx = next.findIndex((s) => s.name.toLowerCase() === renameFrom.toLowerCase());
          if (fromIdx === -1) throw new Error(`Skill "${renameFrom}" no longer exists.`);
          next[fromIdx] = record;
        } else {
          const existingIdx = next.findIndex((s) => s.name.toLowerCase() === record.name.toLowerCase());
          if (existingIdx !== -1) next[existingIdx] = record;
          else next.push(record);
        }
        await saveUserSkills(next, { signal });
      }
    }).then(() => {
      if (selectionRef.current !== selection) return;
      setSelection({ kind: 'existing', layer: editableLayer, name: record.name });
      // Keep anything typed since.
      setDraftName((now) => (now === draftName ? record.name : now));
      setDraftDescription((now) => (now === draftDescription ? record.description : now));
      setDraftBody((now) => (now === draftBody ? record.body : now));
      setConfirmDelete(false);
      setSaved(true);
    });
  };

  const handleDelete = () => {
    if (selection.kind !== 'existing' || selection.layer === 'builtin' || layerReadOnly || saving) return;
    setSaved(false);
    const { layer, name: targetName } = selection;
    void startWork({ spot, name: 'delete', doing: 'Deleting the skill' }, async (signal) => {
      if (layer === 'noggin') {
        if (!noggin) throw new Error('No open noggin.');
        const { skills } = await noggin.deleteSkill({ name: targetName }, { signal });
        return { nextNoggin: skills, nextUser: userSkillsRef.current };
      }
      const nextUser = cloneSkills(userSkillsRef.current)
        .filter((s) => s.name.toLowerCase() !== targetName.toLowerCase());
      await saveUserSkills(nextUser, { signal });
      return { nextNoggin: nogginSkills, nextUser };
    }).then(({ nextNoggin, nextUser }) => {
      if (selectionRef.current !== selection) return;
      loadDraftFromSelection(defaultSelection(nextNoggin, nextUser), nextNoggin, nextUser);
    });
  };

  const handleRevert = () => {
    if (selection.kind === 'new') {
      loadDraftFromSelection({ kind: 'new', layer: editableLayer }, nogginSkills, userSkills);
    } else {
      loadDraftFromSelection(selection, nogginSkills, userSkills);
    }
  };

  const isSelected = (layer: NogginSkillLayer, name: string) =>
    selection.kind === 'existing'
    && selection.layer === layer
    && selection.name.toLowerCase() === name.toLowerCase();

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="noggin-dialog-overlay" />
        <Dialog.Content
          className="noggin-dialog noggin-manage-skills-dialog"
          aria-describedby={undefined}
          onKeyDown={(e) => { e.stopPropagation(); }}
        >
          <div className="noggin-settings-header">
            <Dialog.Title className="noggin-dialog-title noggin-about-skill-title">
              <Icon name="sparkle" className="noggin-about-skill-title-icon" />
              <span>Skills</span>
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="noggin-dialog-btn" aria-label="Close skills" title="Close">
                <Icon name="close" />
              </button>
            </Dialog.Close>
          </div>

          <div className="noggin-manage-skills-body">
            <aside className="noggin-manage-skills-rail" aria-label="Skill layers">
              <div className="noggin-manage-skills-group">
                <div className="noggin-manage-skills-group-hdr">
                  <span>This noggin</span>
                  {canEditNoggin && (
                    <button
                      type="button"
                      className="noggin-manage-skills-new-btn"
                      onClick={() => loadDraftFromSelection({ kind: 'new', layer: 'noggin' }, nogginSkills, userSkills)}
                    >
                      + New
                    </button>
                  )}
                </div>
                {nogginSkills.length === 0 && !(selection.kind === 'new' && selection.layer === 'noggin') ? (
                  <div className="noggin-manage-skills-empty">None</div>
                ) : (
                  <>
                    {nogginSkills.map((s) => (
                      <button
                        key={`noggin:${s.name}`}
                        type="button"
                        className={cn('noggin-manage-skills-rail-item', isSelected('noggin', s.name) && 'is-active')}
                        onClick={() => loadDraftFromSelection({ kind: 'existing', layer: 'noggin', name: s.name }, nogginSkills, userSkills)}
                      >
                        <SkillName name={s.name} />
                        <span className="noggin-manage-skills-rail-meta">{SCOPE_SHORT[s.scope]}</span>
                      </button>
                    ))}
                    {selection.kind === 'new' && selection.layer === 'noggin' && (
                      <div className="noggin-manage-skills-rail-item is-active is-draft">
                        <SkillName name={trimmedName || 'new-skill'} />
                        <span className="noggin-manage-skills-rail-meta">unsaved</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="noggin-manage-skills-group">
                <div className="noggin-manage-skills-group-hdr">
                  <span>All my noggins</span>
                  <button
                    type="button"
                    className="noggin-manage-skills-new-btn"
                    onClick={() => loadDraftFromSelection({ kind: 'new', layer: 'user' }, nogginSkills, userSkills)}
                  >
                    + New
                  </button>
                </div>
                {userSkills.length === 0 && !(selection.kind === 'new' && selection.layer === 'user') ? (
                  <div className="noggin-manage-skills-empty">None</div>
                ) : (
                  <>
                    {userSkills.map((s) => (
                      <button
                        key={`user:${s.name}`}
                        type="button"
                        className={cn('noggin-manage-skills-rail-item', isSelected('user', s.name) && 'is-active')}
                        onClick={() => loadDraftFromSelection({ kind: 'existing', layer: 'user', name: s.name }, nogginSkills, userSkills)}
                      >
                        <SkillName name={s.name} />
                        <span className="noggin-manage-skills-rail-meta">{SCOPE_SHORT[s.scope]}</span>
                      </button>
                    ))}
                    {selection.kind === 'new' && selection.layer === 'user' && (
                      <div className="noggin-manage-skills-rail-item is-active is-draft">
                        <SkillName name={trimmedName || 'new-skill'} />
                        <span className="noggin-manage-skills-rail-meta">unsaved</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="noggin-manage-skills-group">
                <div className="noggin-manage-skills-group-hdr">
                  <span>Built-in</span>
                  <Icon name="lock" className="noggin-manage-skills-lock" />
                </div>
                {BUILTIN_SKILLS.map((s) => {
                  const hiddenBy = hiddenBuiltins.get(s.name.toLowerCase());
                  return (
                    <button
                      key={`builtin:${s.name}`}
                      type="button"
                      className={cn(
                        'noggin-manage-skills-rail-item',
                        isSelected('builtin', s.name) && 'is-active',
                        hiddenBy && 'is-hidden-builtin',
                      )}
                      onClick={() => loadDraftFromSelection({ kind: 'existing', layer: 'builtin', name: s.name }, nogginSkills, userSkills)}
                    >
                      <SkillName name={s.name} />
                      <span className="noggin-manage-skills-rail-meta">{hiddenBy ? 'hidden' : SCOPE_SHORT[s.scope]}</span>
                    </button>
                  );
                })}
              </div>
            </aside>

            <div className="noggin-manage-skills-editor">
              {selectedBuiltin ? (
                <div className="noggin-manage-skills-readonly">
                  <div className="noggin-manage-skills-top">
                    <div className="noggin-manage-skills-badges">
                      <SkillName name={selectedBuiltin.name} />
                      <span className="noggin-about-skill-badge">{LAYER_LABELS.builtin}</span>
                      <span className="noggin-about-skill-badge">{SCOPE_LABELS[selectedBuiltin.scope]}</span>
                      {appliesToLabels(selectedBuiltin.appliesTo).map((label) => (
                        <span key={label} className="noggin-about-skill-badge">{label}</span>
                      ))}
                      <span className="noggin-about-skill-badge">
                        <Icon name="lock" /> Read-only
                      </span>
                    </div>
                  </div>
                  {hiddenBuiltins.has(selectedBuiltin.name.toLowerCase()) && (
                    <div className="noggin-manage-skills-warn" role="status">
                      <Icon name="warning" />
                      <span>
                        Hidden by a custom skill with the same name in{' '}
                        <strong>{LAYER_LABELS[hiddenBuiltins.get(selectedBuiltin.name.toLowerCase())!]}</strong>.
                      </span>
                    </div>
                  )}
                  {selectedBuiltin.description && (
                    <p className="noggin-about-skill-description">{selectedBuiltin.description}</p>
                  )}
                  <section className="noggin-about-skill-instructions" aria-label="Skill instructions">
                    <div className="noggin-about-skill-instructions-head">Instructions</div>
                    <div
                      className="noggin-about-skill-instructions-body noggin-md"
                      dangerouslySetInnerHTML={{ __html: renderMarkdown(selectedBuiltin.body) }}
                    />
                  </section>
                </div>
              ) : (
                <div className="noggin-manage-skills-form">
                  <div className="noggin-manage-skills-top">
                    <div className="noggin-manage-skills-badges">
                      <span className={cn('noggin-about-skill-badge', `is-layer-${editableLayer}`)}>
                        {LAYER_LABELS[editableLayer]}
                      </span>
                      <span className="noggin-about-skill-badge">{SCOPE_LABELS[draftScope]}</span>
                      {layerReadOnly && (
                        <span className="noggin-about-skill-badge">
                          <Icon name="lock" /> Read-only
                        </span>
                      )}
                    </div>
                    {saved && (
                      <span className="noggin-instructions-status" role="status">
                        <Icon name="check" /> Saved
                      </span>
                    )}
                  </div>

                  {hidesBuiltin && (
                    <div className="noggin-manage-skills-warn" role="alert">
                      <Icon name="warning" />
                      <span>
                        <SkillName name={trimmedName} /> has the same name as a built-in skill and hides it until deleted or renamed.
                      </span>
                    </div>
                  )}

                  <div className="noggin-manage-skills-row">
                    <div className="noggin-manage-skills-field">
                      <label htmlFor={nameInputId} className="noggin-manage-skills-label">
                        <span>Name</span>
                        <span className="noggin-manage-skills-hint">a-z, 0-9, -</span>
                      </label>
                      <input
                        id={nameInputId}
                        type="text"
                        className="noggin-manage-skills-input noggin-manage-skills-input-mono"
                        value={draftName}
                        disabled={layerReadOnly}
                        placeholder="release-check"
                        onChange={(e) => { setDraftName(e.target.value); draftChanged(); }}
                      />
                    </div>

                    <div className="noggin-manage-skills-field">
                      <span className="noggin-manage-skills-label">Scope</span>
                      <div className="noggin-manage-skills-seg" role="group" aria-label="Skill scope">
                        {SCOPE_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            className={cn('noggin-manage-skills-seg-btn', draftScope === opt.value && 'is-active')}
                            disabled={layerReadOnly}
                            aria-pressed={draftScope === opt.value}
                            onClick={() => { setDraftScope(opt.value); draftChanged(); }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {draftScope !== 'noggin' && (
                    <div className="noggin-manage-skills-field">
                      <span className="noggin-manage-skills-label">Applies to items that are</span>
                      <div className="noggin-manage-skills-applies">
                        <div className="noggin-manage-skills-seg" role="group" aria-label="Status">
                          {APPLIES_TO_STATUS_OPTIONS.map((opt) => {
                            const on = draftStatuses.includes(opt.value);
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                className={cn('noggin-manage-skills-seg-btn', on && 'is-active')}
                                disabled={layerReadOnly || (on && draftStatuses.length === 1)}
                                aria-pressed={on}
                                onClick={() => toggleStatus(opt.value)}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                        {APPLIES_TO_FLAG_OPTIONS.map((flag) => (
                          <div key={flag.value} className="noggin-manage-skills-flag">
                            <span>{flag.label}</span>
                            <div className="noggin-manage-skills-seg" role="group" aria-label={flag.label}>
                              {FLAG_CHOICES.map((choice) => {
                                const on = draftAppliesTo[flag.value] === choice.value;
                                return (
                                  <button
                                    key={choice.label}
                                    type="button"
                                    className={cn('noggin-manage-skills-seg-btn', on && 'is-active')}
                                    disabled={layerReadOnly}
                                    aria-pressed={on}
                                    onClick={() => {
                                      setDraftAppliesTo({ ...draftAppliesTo, [flag.value]: choice.value });
                                      draftChanged();
                                    }}
                                  >
                                    {choice.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="noggin-manage-skills-field">
                    <label htmlFor={descInputId} className="noggin-manage-skills-label">Description</label>
                    <input
                      id={descInputId}
                      type="text"
                      className="noggin-manage-skills-input"
                      value={draftDescription}
                      disabled={layerReadOnly}
                      placeholder="Short one-line summary shown in menus and agent catalogs"
                      onChange={(e) => { setDraftDescription(e.target.value); draftChanged(); }}
                    />
                  </div>

                  <div className="noggin-manage-skills-field noggin-manage-skills-field-body">
                    <div className="noggin-manage-skills-label">
                      <span>Instructions (Markdown)</span>
                      <div className="noggin-manage-skills-tabs" role="tablist">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={editorTab === 'write'}
                          className={cn('noggin-manage-skills-tab', editorTab === 'write' && 'is-active')}
                          onClick={() => setEditorTab('write')}
                        >
                          Write
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={editorTab === 'preview'}
                          className={cn('noggin-manage-skills-tab', editorTab === 'preview' && 'is-active')}
                          onClick={() => setEditorTab('preview')}
                        >
                          Preview
                        </button>
                      </div>
                    </div>
                    {editorTab === 'write' ? (
                      <NogginNoteEditor
                        key={editorRev}
                        initialValue={draftBody}
                        placeholder="Write skill instructions in markdown…"
                        onChange={(text) => { setDraftBody(text); draftChanged(); }}
                        onSubmit={handleSave}
                        hideActions
                        showPreview={false}
                        autoFocus={false}
                        allowEmpty
                      />
                    ) : (
                      <div
                        className="noggin-about-skill-instructions-body noggin-md noggin-manage-skills-preview"
                        dangerouslySetInnerHTML={{
                          __html: trimmedBody ? renderMarkdown(trimmedBody) : '<p class="noggin-preview-placeholder">Nothing to preview.</p>',
                        }}
                      />
                    )}
                  </div>

                  {validationError && isDirty && !saving && (
                    <div className="noggin-manage-skills-validation" role="alert">{validationError}</div>
                  )}

                  <div className="noggin-manage-skills-footer">
                    <div className="noggin-manage-skills-footer-left">
                      {selection.kind === 'existing' && !layerReadOnly && (
                        confirmDelete ? (
                          <div className="noggin-manage-skills-confirm">
                            <span>Delete?</span>
                            <WorkButton
                              spot={spot}
                              name="delete"
                              className="noggin-dialog-btn noggin-manage-skills-danger"
                              onClick={handleDelete}
                            >
                              Confirm
                            </WorkButton>
                            <button
                              type="button"
                              className="noggin-dialog-btn"
                              disabled={saving}
                              onClick={() => {
                                setConfirmDelete(false);
                                clearFailed(spot, 'delete');
                              }}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="noggin-dialog-btn noggin-manage-skills-danger"
                            disabled={saving}
                            onClick={() => setConfirmDelete(true)}
                          >
                            Delete
                          </button>
                        )
                      )}
                    </div>
                    <div className="noggin-manage-skills-footer-right">
                      {isDirty && (
                        <button
                          type="button"
                          className="noggin-dialog-btn"
                          disabled={saving}
                          onClick={handleRevert}
                        >
                          Revert
                        </button>
                      )}
                      <WorkButton
                        spot={spot}
                        name="save"
                        className="noggin-dialog-btn primary"
                        disabled={layerReadOnly || Boolean(validationError) || !isDirty}
                        onClick={handleSave}
                      >
                        Save
                      </WorkButton>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
