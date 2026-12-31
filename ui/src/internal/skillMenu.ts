// Shared layer-grouped menu builder, run modes, and appliesTo filtering and
// labels for noggin skills, so every skill surface behaves the same.

import { skillAppliesTo, type SkillAppliesTo } from '@noggin/engine/skills';
import type {
  NogginNode,
  NogginSkillLayer,
  NogginSkillOption,
  NogginSkillRunMode,
  NogginSkillItemTarget,
  TreeContextMenuEntry,
} from '../types.js';

export const SKILL_LAYER_GROUPS: ReadonlyArray<{ layer: NogginSkillLayer; label: string }> = [
  { layer: 'noggin', label: 'This noggin' },
  { layer: 'user', label: 'All my noggins' },
  { layer: 'builtin', label: 'Built-in' },
];

export interface SkillModeDescriptor {
  readonly mode: NogginSkillRunMode;
  readonly label: string;
  readonly badgeLabel: string;
  readonly actionLabel: string;
  readonly icon: string;
}

export const SKILL_MODE_ORDER: readonly NogginSkillRunMode[] = ['nested', 'chat'];

export const SKILL_MODE_META: Record<NogginSkillRunMode, SkillModeDescriptor> = {
  nested: {
    mode: 'nested',
    label: 'Run in nested chat',
    badgeLabel: 'Nested',
    actionLabel: 'Run in nested chat',
    icon: 'type-hierarchy-sub',
  },
  chat: {
    mode: 'chat',
    label: 'Run in current chat',
    badgeLabel: 'Current',
    actionLabel: 'Run in current chat',
    icon: 'comment-discussion',
  },
};

export interface SkillCapabilities {
  readonly canRunInNestedSession?: boolean;
  readonly canRunInCurrentSession?: boolean;
}

/** The mode a skill runs in: the `skills.runIn` setting, or what this host can do when that's unavailable. */
export function resolveEffectiveSkillMode(
  savedMode: string | undefined,
  caps: SkillCapabilities = {},
): NogginSkillRunMode {
  const canNested = caps.canRunInNestedSession === true;
  const canCurrent = caps.canRunInCurrentSession !== false;
  if (savedMode === 'nested' && canNested) return 'nested';
  if (savedMode === 'chat' && canCurrent) return 'chat';
  if (canNested) return 'nested';
  return 'chat';
}

export function isSkillModeAvailable(mode: NogginSkillRunMode, caps: SkillCapabilities = {}): boolean {
  if (mode === 'nested') return caps.canRunInNestedSession === true;
  return caps.canRunInCurrentSession !== false;
}

export function filterPaneSkills(skills: readonly NogginSkillOption[] | undefined): NogginSkillOption[] {
  if (!skills || skills.length === 0) return [];
  return skills.filter((s) => s.scope === 'noggin' || s.scope === 'both');
}

/** Skills offered on `item`: item-scoped, with every `appliesTo` condition met. */
export function filterItemSkills(
  skills: readonly NogginSkillOption[] | undefined,
  item: Pick<NogginNode, 'status' | 'waiting' | 'paused' | 'archived'>,
): NogginSkillOption[] {
  if (!skills || skills.length === 0) return [];
  return skills.filter((s) => (s.scope === 'item' || s.scope === 'both') && skillAppliesTo(s, item));
}

/** Status choices for `appliesTo`, in canonical order, with the labels every skill surface uses. */
export const APPLIES_TO_STATUS_OPTIONS: readonly { value: NogginNode['status']; label: string }[] = [
  { value: 'draft', label: 'Draft' },
  { value: 'pending', label: 'Not started' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
];

export const APPLIES_TO_FLAG_OPTIONS = [
  { value: 'waiting', label: 'Waiting' },
  { value: 'paused', label: 'Paused' },
  { value: 'archived', label: 'Archived' },
] as const;

/** One label per `appliesTo` condition, e.g. `['Not started or In progress', 'Not waiting']`. */
export function appliesToLabels(appliesTo: SkillAppliesTo | undefined): string[] {
  if (!appliesTo) return [];
  const { status } = appliesTo;
  return [
    ...(status ? [APPLIES_TO_STATUS_OPTIONS.filter((o) => status.includes(o.value)).map((o) => o.label).join(' or ')] : []),
    ...APPLIES_TO_FLAG_OPTIONS.filter((o) => appliesTo[o.value] !== undefined)
      .map((o) => (appliesTo[o.value] ? o.label : `Not ${o.label.toLowerCase()}`)),
  ];
}

/** Build layer-grouped menu entries (`header` + `skill-split`) for a list of skills. */
export function buildSkillMenuEntries(
  skills: readonly NogginSkillOption[],
  onSelect: (skill: NogginSkillOption, mode: NogginSkillRunMode, from?: Element) => void,
  target?: NogginSkillItemTarget,
): TreeContextMenuEntry[] {
  const entries: TreeContextMenuEntry[] = [];
  for (const { layer, label } of SKILL_LAYER_GROUPS) {
    const items = skills.filter((s) => s.layer === layer);
    if (items.length === 0) continue;
    entries.push({ kind: 'header', key: `skill-layer:${layer}`, label });
    for (const skill of items) {
      entries.push({
        kind: 'skill-split',
        key: `skill:${skill.name}`,
        skill,
        ...(target ? { target } : {}),
        onRun: (mode, from) => onSelect(skill, mode, from),
      });
    }
  }
  return entries;
}
