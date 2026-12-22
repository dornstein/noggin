// Shared context for skill split controls (in menus and toolbars): supplies
// host execution capabilities (`canRunInNestedSession`,
// `canRunInCurrentSession`), the `skills.runIn` setting, and built-in
// AboutSkillDialog / ManageSkillsDialog.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Noggin } from '@noggin/engine';

import { AboutSkillDialog } from './AboutSkillDialog';
import { ManageSkillsDialog, type ManageSkillsTarget } from './ManageSkillsDialog';
import { useSetting } from './settings';
import type { NogginSkillOption } from './types';

export interface NogginSkillExecutionContextValue {
  readonly canRunInNestedSession: boolean;
  readonly canRunInCurrentSession: boolean;
  readonly onAboutSkill: (skill: NogginSkillOption) => void;
  readonly onManageSkills?: (noggin: Noggin | null, target?: ManageSkillsTarget) => void;
  readonly onEditSkill?: (skill: NogginSkillOption, noggin?: Noggin | null) => void;
}

const DEFAULT_CONTEXT: NogginSkillExecutionContextValue = {
  canRunInNestedSession: false,
  canRunInCurrentSession: true,
  onAboutSkill: () => {},
};

const NogginSkillsContext = createContext<NogginSkillExecutionContextValue>(DEFAULT_CONTEXT);

export interface NogginSkillsProviderProps {
  /** Whether launching a nested session inside the current Host Session is supported. */
  canRunInNestedSession?: boolean;
  /** Whether running in the current attached session (`session.send`) is supported. */
  canRunInCurrentSession?: boolean;
  /** Optional custom handler for `About skill…`. Omit to use the built-in {@link AboutSkillDialog}. */
  onAboutSkill?: (skill: NogginSkillOption) => void;
  /** Optional custom handler for `Manage skills…` / `Edit skill…`. Omit to use the built-in {@link ManageSkillsDialog}. */
  onManageSkills?: (noggin: Noggin | null, target?: ManageSkillsTarget) => void;
  children: ReactNode;
}

/**
 * @public
 * Supplies host skill execution capabilities and mounts the shared
 * {@link AboutSkillDialog} and {@link ManageSkillsDialog} for every split
 * skill menu row and {@link SkillSplitButton} inside `children`.
 */
export function NogginSkillsProvider({
  canRunInNestedSession = false,
  canRunInCurrentSession = true,
  onAboutSkill,
  onManageSkills,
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

  const value = useMemo<NogginSkillExecutionContextValue>(() => ({
    canRunInNestedSession,
    canRunInCurrentSession,
    onAboutSkill: handleAbout,
    onManageSkills: handleManage,
    onEditSkill: handleEdit,
  }), [canRunInNestedSession, canRunInCurrentSession, handleAbout, handleManage, handleEdit]);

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

/** Read current skill execution capabilities and actions, plus the `skills.runIn` setting. */
export function useSkillExecution() {
  const ctx = useContext(NogginSkillsContext);
  const [runIn] = useSetting('skills.runIn');
  return { ...ctx, runIn };
}
