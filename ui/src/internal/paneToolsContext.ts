// Internal context allowing NogginPane to hand its per-pane crown (title +
// settings/collapse/close) and skills/actions menu down into TreeToolbar
// whenever a live NogginTree is mounted inside the pane.
// When the pane is collapsed or has no mounted tree (loading / missing / error),
// the pane header retains the tools so the user is never stranded.

import { createContext, useContext, type ReactNode } from 'react';
import type { Noggin } from '@noggin/engine';
import type { TreeContextMenuEntry } from '../types';

export interface NogginPaneToolsContextValue {
  readonly noggin?: Noggin | null;
  /** True when hosted as the single active noggin (uses twin floating side islands + bottom collaborator dock). */
  readonly single?: boolean;
  readonly crown: ReactNode;
  readonly skillsButton?: ReactNode;
  readonly skillsMenuOpen?: boolean;
  readonly skillMenuEntries?: readonly TreeContextMenuEntry[];
  readonly instructionsButton?: ReactNode;
  readonly onOpenInstructions?: () => void;
  readonly instructionsDisabled?: boolean;
  readonly hasInstructions?: boolean;
  readonly globalSettingsPalette?: ReactNode;
  readonly paneLabel: string;
  readonly buildPaneMenuEntries: () => TreeContextMenuEntry[];
  readonly setHostedInToolbar: (hosted: boolean) => void;
}

export const NogginPaneToolsContext = createContext<NogginPaneToolsContextValue | null>(null);

export function useNogginPaneTools(): NogginPaneToolsContextValue | null {
  return useContext(NogginPaneToolsContext);
}
