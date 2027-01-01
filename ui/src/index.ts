// Public surface of @noggin/ui. Hosts import from here.
//
// Imports of plain `.ts` siblings carry explicit `.js` extensions so
// this file is consumable from TypeScript projects under
// `moduleResolution: node16/nodenext`. The `.tsx` component imports are
// left bare on purpose — adding `.js` would force consumers to set
// `"jsx"` in their tsconfig even when they only ever pull in pure-data
// types. Bundler resolution in ui's own tsconfig and in vite/esbuild
// bundles accepts both forms.

export { Icon } from './Icon';
export { WorkspaceFolderIcon } from './WorkspaceFolderIcon';
export type { WorkspaceFolderIconProps } from './WorkspaceFolderIcon';
export { startWork, cancelWork, retryWork, dismissWork, clearFailed, itemSpot, nogginSpot, quickAddSpot, SESSION_WORK, useWork, useIsWaiting, setBackgroundWait } from './work.js';
export { openDropped } from './internal/nogginWork';
export type { BackgroundWait, Work, WorkNames, WorkOptions, WorkSpec } from './work.js';
export { WorkIndicator, WorkButton, MayFinishProvider } from './WorkIndicator';
export type { WorkIndicatorProps, WorkButtonProps } from './WorkIndicator';
export { NogginBanner } from './NogginBanner';
export type { NogginBannerProps } from './NogginBanner';
export { Splitter } from './Splitter';
export type { SplitterProps } from './Splitter';
export { NogginTree, gestureForKey, shouldInterceptFromRename } from './NogginTree';
export type {
  NogginTreeProps,
  NogginTreeHandlers,
  NogginTreeClassNames,
} from './NogginTree';
export { NogginDetails, NogginDetailsDialog } from './NogginDetails';
export type {
  NogginDetailsProps,
  NogginDetailsDialogProps,
  NogginDetailsHandlers,
  NogginDetailsClassNames,
} from './NogginDetails';
export { NogginInstructions } from './NogginInstructions';
export type { NogginInstructionsProps } from './NogginInstructions';
export { NogginSection, useMemorySectionState, resetMemorySectionStates } from './NogginSection';
export type { NogginSectionProps } from './NogginSection';
export { NogginSettings, NogginInstructionsDialog } from './NogginSettings';
export type { AppSettingId, NogginSettingsProps, NogginInstructionsDialogProps } from './NogginSettings';
export { GlobalSettingsPalette } from './GlobalSettingsPalette';
export type { GlobalSettingsPaletteProps, OpenNogginProperties } from './GlobalSettingsPalette';
export { EXPORT_MARKDOWN_LABEL, NogginExportDialog } from './NogginExportDialog';
export type { NogginExportDialogProps } from './NogginExportDialog';
export { NogginCollaborators, partitionCollaborators } from './NogginCollaborators';
export type { NogginCollaboratorsProps, RankedCollaborator } from './NogginCollaborators';
export { AboutSkillDialog } from './AboutSkillDialog';
export type { AboutSkillDialogProps } from './AboutSkillDialog';
export { ManageSkillsDialog } from './ManageSkillsDialog';
export type { ManageSkillsDialogProps, ManageSkillsTarget } from './ManageSkillsDialog';
export { NogginSkillsProvider, useSkillExecution } from './NogginSkillsProvider';
export type { NogginSkillsProviderProps, NogginSkillExecutionContextValue } from './NogginSkillsProvider';
export {
  NogginNotificationsProvider,
  useNogginNotifications,
  useNotificationsForNoggin,
} from './NogginNotificationsProvider';
export type {
  NogginNotificationsProviderProps,
  NogginNotificationsContextValue,
  NogginNotificationActionRequest,
  NogginNotification,
  NogginNotificationActionKind,
  NogginNotificationChoice,
  ScopedNogginNotifications,
} from './NogginNotificationsProvider';
export { SkillSplitButton } from './SkillSplitButton';
export type { SkillSplitButtonProps } from './SkillSplitButton';
export { NogginSlice } from './NogginSlice';
export type { NogginSliceProps } from './NogginSlice';
export { buildNogginSlice } from './sliceTree.js';
export type {
  NogginSliceItem,
  NogginSliceNode,
  BuildNogginSliceOptions,
} from './sliceTree.js';
export {
  createNogginActions,
} from './actions';
export type {
  NogginActions,
  NogginItemKey,
  RenameResult,
  ToggleDoneResult,
  SetStatusResult,
  SetPausedResult,
  SetArchivedResult,
  SetDescriptionResult,
  DeleteResult,
  AddResult,
  QuickAddOptions,
  MoveResult,
  AppendNoteResult,
  LinkResult,
  PrerequisiteResult,
  AttachmentResult,
  CopiedReference,
} from './actions';
export { buildTreeMenuEntries } from './buildTreeMenuEntries';
export type { BuildTreeMenuEntriesOptions } from './buildTreeMenuEntries';
/**
 * `DropdownActionsMenu` is the generic kebab-style menu Radix
 * wrapper hosts use when they want the same popup chrome
 * `NogginDetails`/`NogginTree` use for their built-in menus, but
 * with a host-supplied trigger element. Pass a `buildEntries`
 * callback returning `TreeContextMenuEntry[]` (supports `item`,
 * `checkbox`, `radio`, `header`, `separator`).
 */
export { DropdownActionsMenu } from './internal/TreeContextMenuView.js';
export { StateGlyph, stateOf, underlyingStateOf, stateLabelOf, STATE_NAME, STATE_MARK } from './internal/StateGlyph.js';
export type { ItemState, LiveItemState } from './internal/StateGlyph.js';
export { StateButtons, changeState } from './internal/StateButtons';
export type { StateButtonsProps, StateChoice } from './internal/StateButtons';
export { cn } from './cn.js';
export type {
  NogginNode,
  NogginDetailsItem,
  NogginRelatedItem,
  NogginMoveIntent,
  TreeContextMenuEntry,
  TreeContextMenuRenderProps,
  NogginSkillScope,
  NogginSkillLayer,
  NogginSkillOption,
  NogginSkillItemTarget,
  NogginSkillRunMode,
} from './types.js';
export { renderMarkdown } from './markdown.js';
export type { RenderMarkdownOptions } from './markdown.js';
export {
  projectTree,
  findById,
  keyFromRowId,
  rowIdNear,
  parentOfId,
  siblingsOfId,
  nodeIdAtPath,
  findByPath,
  detailsItemAt,
  siblingsOf,
  parentOf,
  prevSibling,
  nextSibling,
  firstSibling,
  lastSibling,
} from './treeOps.js';
// `RemoteNoggin` (and its `openRemoteNoggin` helper) live in
// `@noggin/rpc` \u2014 hosts that need it import from there directly so
// engine code (which imports `node:crypto`) never enters the
// browser-bundled barrel graph.

export { errorText, uiErrorMessage } from './errors.js';
export type { RenderableError } from './errors.js';

// Settings: hosts supply a SettingsStore; components use useSetting.
export { NogginIdentityProvider } from './NogginIdentityProvider';
export type { AccountSource, FindPeople, NogginIdentityProviderProps, OwnPerson } from './NogginIdentityProvider';
export { NogginSettingsProvider, useSetting } from './settings';
export type { NogginSettingsProviderProps } from './settings';
export { useNogginTheme } from './theme';
export type { NogginTheme } from './theme';
export {
  useAgentActivity,
  projectItemActivity,
  resolveRowAttention,
  collaboratorOf,
  collaboratorDisplayName,
  collaboratorIcon,
  COLLABORATOR_ICON_OPTIONS,
  COLLABORATOR_COLOR_OPTIONS,
  PRESENCE_THRESHOLDS,
  PRESENCE_LABEL,
  presenceLevelForAge,
  presenceLevelOf,
  nextPresenceChangeMs,
  lastActiveAt,
  newerTimestamp,
  presenceOf,
  presenceOfChangesInMs,
} from './activity.js';
export type {
  ActivityPhase,
  CollaboratorColorOption,
  CollaboratorIconOption,
  ItemActivity,
  LiveCollaboratorActivity,
  LiveCollaboratorPresenceMap,
  PlacedRowActivity,
  PresenceLevel,
  PresenceThreshold,
  ProjectItemActivityOptions,
  RowActivity,
  RowActivityKind,
} from './activity.js';
export {
  CollaboratorPresenceProvider,
  useCollaboratorPresence,
  useCollaboratorLiveActivity,
  useCollaboratorSession,
  useConnectedSession,
  useIsConnectedCollaborator,
} from './collaboratorPresence';
export type {
  CollaboratorPresenceProviderProps,
  ConnectedSessionInfo,
} from './collaboratorPresence';
export type { CollaboratorAttachment, CollaboratorDetails, CollaboratorReading, SettingId, SettingValue, SettingsStore } from '@noggin/settings';

// NogginList — public multi-noggin browser component + controller +
// provider-type registry. See ./NogginList.tsx for the visual
// contract and ./nogginListStore.ts for the store API.
export { NogginList } from './NogginList';
export type {
  NogginListProps,
  NogginListClassNames,
} from './NogginList';
export {
  createNogginListStore,
  defaultNogginListPrefs,
} from './nogginListStore.js';
export type {
  NogginListStore,
  NogginListEntry,
  NogginListPrefs,
  CreateNogginListStoreOptions,
} from './nogginListStore.js';
export {
  createNogginProviderRegistry,
  defaultNogginProviders,
} from './nogginProviderRegistry.js';
export type {
  NogginProviderType,
  NogginProviderPicker,
  NogginProviderTypeReader,
  NogginProviderTypeRegistry,
} from './nogginProviderRegistry.js';
export { applyListPrefs, completionStatusOf } from './applyListPrefs.js';
export type { NogginListCompletionStatus } from './applyListPrefs.js';
// MRU manager — host-owned URI usage log. Drives NogginList's
// `recent` prop, sort modes, and the "Recent ▸" submenu.
export { createMRUManager } from './mruManager.js';
export type {
  MRUManager,
  MRUReader,
  CreateMRUManagerOptions,
} from './mruManager.js';

// Multi-noggin stackable panes & unified browser — shared across hosts
// (Copilot Canvas and Electron Desktop).
export {
  createNogginStackStore,
  normalizeStackUri,
  fileUriToFsPath,
  displayLocationLabel,
  normalizeWorkspacePath,
  isUriInWorkspace,
  relativePathInWorkspace,
  rewriteGithubBlobUrl,
  touchRecentUri,
  folderDisplayName,
  slugifyNogginFilename,
} from './nogginStackStore.js';
export type {
  NogginStackEntry,
  NogginStackSnapshot,
  ClosedNogginPane,
  OpenPaneOptions,
  CreateNogginStackStoreOptions,
  NogginStackStore,
} from './nogginStackStore.js';
export { NogginPaneStack, NogginPane } from './NogginPaneStack';
export type {
  NogginPaneData,
  StackDropOpenPayload,
  NogginPaneProps,
  NogginPaneStackProps,
} from './NogginPaneStack';
export { NogginStackBar } from './NogginStackBar';
export type { NogginStackBarProps, NogginSwitcherEntry } from './NogginStackBar';
export { NogginEmptyLauncher } from './NogginEmptyLauncher';
export type {
  NogginBrowserEntry,
  NogginEmptyLauncherProps,
} from './NogginEmptyLauncher';
export { NogginOpenDialog } from './NogginOpenDialog';
export type { NogginOpenDialogProps } from './NogginOpenDialog';
export { NogginNewDialog } from './NogginNewDialog';
export type { NogginNewDialogProps } from './NogginNewDialog';

// Demos: short things noggin shows by doing them, and the bar they're
// played from.
export { DemoBar } from './demos/DemoBar';
export type { DemoBarProps } from './demos/DemoBar';
export { DEMOS } from './demos/index.js';
export type { DemoApp, ShowForNowOptions } from './demos/app.js';
export type { Demo, Stage } from './demos/framework.js';
