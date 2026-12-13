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
  readonly crown: ReactNode;
  readonly skillsButton?: ReactNode;
  readonly skillMenuEntries?: readonly TreeContextMenuEntry[];
  readonly settingsButton?: ReactNode;
  readonly onOpenSettings?: () => void;
  readonly settingsDisabled?: boolean;
  readonly paneLabel: string;
  readonly buildPaneMenuEntries: () => TreeContextMenuEntry[];
  readonly setHostedInToolbar: (hosted: boolean) => void;
}

export const NogginPaneToolsContext = createContext<NogginPaneToolsContextValue | null>(null);

export function useNogginPaneTools(): NogginPaneToolsContextValue | null {
  return useContext(NogginPaneToolsContext);
}
