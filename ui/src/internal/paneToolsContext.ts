// Internal context allowing NogginPane to hand its per-pane tools
// (settings gear, pane actions menu, close button) down into TreeToolbar's
// right-hand tab (tab 3) whenever a live NogginTree is mounted inside the pane.
// When the pane is collapsed or has no mounted tree (loading / missing / error),
// the pane header retains the tools so the user is never stranded.

import { createContext, useContext, type ReactNode } from 'react';
import type { TreeContextMenuEntry } from '../types';

export interface NogginPaneToolsContextValue {
  readonly crown: ReactNode;
  readonly settingsButton: ReactNode;
  readonly paneLabel: string;
  readonly buildPaneMenuEntries: () => TreeContextMenuEntry[];
  readonly setHostedInToolbar: (hosted: boolean) => void;
}

export const NogginPaneToolsContext = createContext<NogginPaneToolsContextValue | null>(null);

export function useNogginPaneTools(): NogginPaneToolsContextValue | null {
  return useContext(NogginPaneToolsContext);
}
