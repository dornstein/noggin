// Shared context for skill split controls (in menus and toolbars): supplies
// host execution capabilities (`canRunWorkflows`, `canRunInNewSession`,
// `canRunInChat`), per-skill mode lookup/update, prompt copying, and a
// built-in read-only AboutSkillDialog.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Noggin } from '@noggin/engine';

import { AboutSkillDialog } from './AboutSkillDialog';
import { ManageSkillsDialog, type ManageSkillsTarget } from './ManageSkillsDialog';
import { copyText } from './internal/clipboard';
import {
  formatSkillCopyPrompt,
  getStoredSkillMode,
  setStoredSkillMode,
  useStoredSkillMode,
} from './internal/skillMenu';
import type { NogginSkillItemTarget, NogginSkillOption, NogginSkillRunMode } from './types';

export interface NogginSkillExecutionContextValue {
  readonly canRunWorkflows: boolean;
  readonly canRunInNewSession: boolean;
  readonly canRunInChat: boolean;
  readonly getSkillMode: (skillName: string) => NogginSkillRunMode | undefined;
  readonly setSkillMode: (skillName: string, mode: NogginSkillRunMode) => void;
  readonly onAboutSkill: (skill: NogginSkillOption) => void;
  readonly onManageSkills?: (noggin: Noggin | null, target?: ManageSkillsTarget) => void;
  readonly onEditSkill?: (skill: NogginSkillOption, noggin?: Noggin | null) => void;
  readonly copySkillPrompt: (skill: NogginSkillOption, target?: NogginSkillItemTarget, onDone?: () => void) => void;
}

const defaultCopyPrompt = (
  skill: NogginSkillOption,
  target?: NogginSkillItemTarget,
  onDone?: () => void,
) => {
  copyText(formatSkillCopyPrompt({ skill, target }), () => { onDone?.(); });
};

const DEFAULT_CONTEXT: NogginSkillExecutionContextValue = {
  canRunWorkflows: true,
  canRunInNewSession: false,
  canRunInChat: true,
  getSkillMode: getStoredSkillMode,
  setSkillMode: setStoredSkillMode,
  onAboutSkill: () => {},
  copySkillPrompt: defaultCopyPrompt,
};

const NogginSkillsContext = createContext<NogginSkillExecutionContextValue>(DEFAULT_CONTEXT);

export interface NogginSkillsProviderProps {
  /** Whether Dynamic Workflow execution is supported in this host/session. */
  canRunWorkflows?: boolean;
  /** Whether launching a new session (`session.rpc.management.create` or host `create_session`) is supported. */
  canRunInNewSession?: boolean;
  /** Whether attached-chat execution is supported in this host/session. */
  canRunInChat?: boolean;
  /** Optional custom handler for `About skill…`. Omit to use the built-in {@link AboutSkillDialog}. */
  onAboutSkill?: (skill: NogginSkillOption) => void;
  /** Optional custom handler for `Manage skills…` / `Edit skill…`. Omit to use the built-in {@link ManageSkillsDialog}. */
  onManageSkills?: (noggin: Noggin | null, target?: ManageSkillsTarget) => void;
  /** Optional custom copy-prompt handler (defaults to copying `formatSkillCopyPrompt(...)`). */
  onCopySkillPrompt?: (skill: NogginSkillOption, target?: NogginSkillItemTarget) => void;
  children: ReactNode;
}

/**
 * @public
 * Supplies host skill execution capabilities and mounts the shared
 * {@link AboutSkillDialog} and {@link ManageSkillsDialog} for every split
 * skill menu row and {@link SkillSplitButton} inside `children`.
 */
export function NogginSkillsProvider({
  canRunWorkflows = true,
  canRunInNewSession = false,
  canRunInChat = true,
  onAboutSkill,
  onManageSkills,
  onCopySkillPrompt,
  children,
}: NogginSkillsProviderProps) {
  const [aboutSkill, setAboutSkill] = useState<NogginSkillOption | null>(null);
  const [manageState, setManageState] = useState<{ noggin: Noggin | null; target: ManageSkillsTarget | null } | null>(null);

  const handleAbout = useCallback((skill: NogginSkillOption) => {
    if (onAboutSkill) onAboutSkill(skill);
    else setAboutSkill(skill);
  }, [onAboutSkill]);

  const handleManage = useCallback((noggin: Noggin | null, target?: ManageSkillsTarget) => {
    if (onManageSkills) onManageSkills(noggin, target);
    else setManageState({ noggin, target: target ?? null });
  }, [onManageSkills]);

  const handleEdit = useCallback((skill: NogginSkillOption, noggin?: Noggin | null) => {
    handleManage(noggin ?? null, { layer: skill.layer, name: skill.name });
  }, [handleManage]);

  const handleCopy = useCallback((
    skill: NogginSkillOption,
    target?: NogginSkillItemTarget,
    onDone?: () => void,
  ) => {
    if (onCopySkillPrompt) {
      onCopySkillPrompt(skill, target);
      onDone?.();
    } else {
      defaultCopyPrompt(skill, target, onDone);
    }
  }, [onCopySkillPrompt]);

  const value = useMemo<NogginSkillExecutionContextValue>(() => ({
    canRunWorkflows,
    canRunInNewSession,
    canRunInChat,
    getSkillMode: getStoredSkillMode,
    setSkillMode: setStoredSkillMode,
    onAboutSkill: handleAbout,
    onManageSkills: handleManage,
    onEditSkill: handleEdit,
    copySkillPrompt: handleCopy,
  }), [canRunWorkflows, canRunInNewSession, canRunInChat, handleAbout, handleManage, handleEdit, handleCopy]);

  return (
    <NogginSkillsContext.Provider value={value}>
      {children}
      {!onAboutSkill && (
        <AboutSkillDialog
          open={Boolean(aboutSkill)}
          skill={aboutSkill}
          onClose={() => setAboutSkill(null)}
        />
      )}
      {!onManageSkills && (
        <ManageSkillsDialog
          open={Boolean(manageState)}
          noggin={manageState?.noggin ?? null}
          initialTarget={manageState?.target ?? null}
          onClose={() => setManageState(null)}
        />
      )}
    </NogginSkillsContext.Provider>
  );
}

/** Read current skill execution capabilities and actions, plus subscribe to one skill's remembered mode. */
export function useSkillExecution(skillName?: string) {
  const ctx = useContext(NogginSkillsContext);
  const storedMode = useStoredSkillMode(skillName ?? '');
  return {
    ...ctx,
    savedMode: skillName ? storedMode : undefined,
  };
}
