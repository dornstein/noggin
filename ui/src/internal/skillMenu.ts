// Shared layer-grouped menu builder, per-skill remembered mode store, and
// copy-prompt formatter for noggin skills. Used by the pane header Skills
// dropdown, hover-bar Skills dropdown, item context menu's "Run skill"
// submenu, and standalone SkillSplitButton controls so every surface shares
// one visual encoding and behavior.

import { useSyncExternalStore } from 'react';
import type {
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
  readonly actionLabel: string;
  readonly icon: string;
}

export const SKILL_MODE_ORDER: readonly NogginSkillRunMode[] = ['workflow', 'session', 'chat', 'copy'];

export const SKILL_MODE_META: Record<NogginSkillRunMode, SkillModeDescriptor> = {
  workflow: {
    mode: 'workflow',
    label: 'Run as workflow',
    actionLabel: 'Run as workflow',
    icon: 'zap',
  },
  session: {
    mode: 'session',
    label: 'Run in new session',
    actionLabel: 'Run in new session',
    icon: 'comment-add',
  },
  chat: {
    mode: 'chat',
    label: 'Run in chat',
    actionLabel: 'Run in chat',
    icon: 'comment-discussion',
  },
  copy: {
    mode: 'copy',
    label: 'Copy prompt',
    actionLabel: 'Copy prompt',
    icon: 'copy',
  },
};

export interface SkillCapabilities {
  readonly canRunWorkflows?: boolean;
  readonly canRunInNewSession?: boolean;
  readonly canRunInChat?: boolean;
}

/** Resolve which mode executes when a skill's remembered mode may be unavailable in the current host. */
export function resolveEffectiveSkillMode(
  savedMode: NogginSkillRunMode | undefined,
  caps: SkillCapabilities = {},
): NogginSkillRunMode {
  const canWorkflow = caps.canRunWorkflows !== false;
  const canNewSession = caps.canRunInNewSession === true;
  const canChat = caps.canRunInChat !== false;
  if (savedMode === 'workflow' && canWorkflow) return 'workflow';
  if (savedMode === 'session' && canNewSession) return 'session';
  if (savedMode === 'chat' && canChat) return 'chat';
  if (savedMode === 'copy') return 'copy';
  if (canWorkflow) return 'workflow';
  if (canChat) return 'chat';
  if (canNewSession) return 'session';
  return 'copy';
}

export function isSkillModeAvailable(mode: NogginSkillRunMode, caps: SkillCapabilities = {}): boolean {
  if (mode === 'workflow') return caps.canRunWorkflows !== false;
  if (mode === 'session') return caps.canRunInNewSession === true;
  if (mode === 'chat') return caps.canRunInChat !== false;
  return true;
}

/** Format a concise, editable chat prompt copied to the clipboard by `Copy prompt` mode. */
export function formatSkillCopyPrompt(opts: {
  skill: Pick<NogginSkillOption, 'name'>;
  target?: NogginSkillItemTarget;
}): string {
  const { skill, target } = opts;
  if (!target) return `Run noggin skill \`${skill.name}\``;
  const label = target.path
    ? `${target.path} ${target.title || '(untitled)'}`
    : (target.title || '(untitled)');
  return `Run noggin skill \`${skill.name}\` on ${label} [${target.key}]`;
}

// ── Per-skill remembered mode store (localStorage-backed + reactive) ────

const SKILL_MODES_STORAGE_KEY = 'noggin.skillModes.v1';

const modeListeners = new Set<() => void>();
let cachedModes: Record<string, NogginSkillRunMode> | null = null;

function isValidMode(value: unknown): value is NogginSkillRunMode {
  return value === 'workflow' || value === 'session' || value === 'chat' || value === 'copy';
}

function readModesFromStorage(): Record<string, NogginSkillRunMode> {
  if (cachedModes) return cachedModes;
  const out: Record<string, NogginSkillRunMode> = {};
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(SKILL_MODES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed)) {
            if (isValidMode(v)) out[k] = v;
          }
        }
      }
    }
  } catch {
    /* ignore storage errors in restricted environments */
  }
  cachedModes = out;
  return cachedModes;
}

export function getStoredSkillMode(skillName: string): NogginSkillRunMode | undefined {
  return readModesFromStorage()[skillName];
}

export function setStoredSkillMode(skillName: string, mode: NogginSkillRunMode): void {
  const prev = readModesFromStorage();
  if (prev[skillName] === mode) return;
  cachedModes = { ...prev, [skillName]: mode };
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SKILL_MODES_STORAGE_KEY, JSON.stringify(cachedModes));
    }
  } catch {
    /* ignore storage errors */
  }
  for (const fn of [...modeListeners]) fn();
}

/** Reset the in-memory skill mode cache (useful in unit tests). */
export function resetStoredSkillModes(): void {
  cachedModes = null;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(SKILL_MODES_STORAGE_KEY);
    }
  } catch {
    /* ignore */
  }
  for (const fn of [...modeListeners]) fn();
}

function subscribeSkillModes(listener: () => void): () => void {
  modeListeners.add(listener);
  return () => { modeListeners.delete(listener); };
}

/** Subscribe to the remembered execution mode for one skill name. */
export function useStoredSkillMode(skillName: string): NogginSkillRunMode | undefined {
  return useSyncExternalStore(
    subscribeSkillModes,
    () => getStoredSkillMode(skillName),
    () => undefined,
  );
}

export function filterPaneSkills(skills: readonly NogginSkillOption[] | undefined): NogginSkillOption[] {
  if (!skills || skills.length === 0) return [];
  return skills.filter((s) => s.scope === 'noggin' || s.scope === 'both');
}

export function filterItemSkills(skills: readonly NogginSkillOption[] | undefined): NogginSkillOption[] {
  if (!skills || skills.length === 0) return [];
  return skills.filter((s) => s.scope === 'item' || s.scope === 'both');
}

/** Build layer-grouped menu entries (`header` + `skill-split`) for a list of skills. */
export function buildSkillMenuEntries(
  skills: readonly NogginSkillOption[],
  onSelect: (skill: NogginSkillOption, mode: NogginSkillRunMode) => void,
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
        onRun: (mode) => onSelect(skill, mode),
      });
    }
  }
  return entries;
}
