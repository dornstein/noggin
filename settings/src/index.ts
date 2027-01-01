// Public surface of @noggin/settings: platform-neutral (no Node or DOM
// APIs). The Node file store lives at `@noggin/settings/file`; the
// browser-storage store at `@noggin/settings/browser`.

export {
  SETTINGS,
  isSettingId,
  matchesSettingType,
  sameSettingValue,
  type SettingDefinition,
  type SettingId,
  type SettingKind,
  type SettingType,
  type SettingValue,
  type SkillSettingAppliesTo,
  type PersonSettingRecord,
  type SkillSettingRecord,
  type SkillSettingScope,
} from './definitions.ts';
export { NogginSettingsError, type NogginSettingsErrorCode } from './errors.ts';
export type {
  CollaboratorAttachment,
  CollaboratorChanges,
  CollaboratorDetails,
  CollaboratorReading,
  CollaboratorStore,
} from './collaborators.ts';
export { nogginSettingsKey } from './normalize.ts';
export {
  SETTINGS_FORMAT,
  SETTINGS_FORMAT_VERSION,
  type SettingsDocument,
} from './document.ts';
export {
  checkSettingAccess,
  checkSettingValue,
  settingsSnapshot,
  type SetSettingOptions,
  type SettingChange,
  type SettingsDisposable,
  type SettingsStore,
} from './store.ts';
export {
  NOTIFICATIONS_FORMAT,
  NOTIFICATIONS_VERSION,
  MAX_STORED_NOTIFICATIONS,
  MAX_NOTIFICATION_CHOICES,
  BUILT_IN_NOTIFICATION_ACTIONS,
  normalizeNotificationUri,
  cleanNotificationAnswer,
  sanitizeNotification,
  emptyNotificationsDocument,
  sanitizeNotificationsDocument,
  applyPostNotification,
  applyDismissNotifications,
  filterNotifications,
  findStaleItemNotificationIds,
  reconcileStaleItemNotifications,
  createMemoryNotificationStore,
  type NogginNotificationActionKind,
  type NogginNotificationKind,
  type NogginNotificationAnswer,
  type NogginNotificationChoice,
  type NogginNotificationField,
  type NogginNotificationFieldOption,
  type NogginNotificationFieldType,
  type NogginNotificationValue,
  type NogginNotification,
  type NogginEndedRequest,
  type NogginRunState,
  type PostNotificationInput,
  type DismissNotificationInput,
  type NotificationItemHistoryEntry,
  type NotificationItemState,
  type FindStaleItemNotificationsOptions,
  type ListNotificationsFilter,
  type NotificationsDocument,
  type NotificationDisposable,
  type NotificationStore,
} from './notifications.ts';
export {
  giveAnswer,
  releaseQuestions,
  waitForAnswer,
  type QuestionOutcome,
} from './questions.ts';
export {
  REQUEST_MARKER_PREFIX,
  claimRequest,
  declareRunning,
  hideRunning,
  identifyRequests,
  isFor,
  isPendingCollaborator,
  resolveAnswered,
  setBlocked,
  markPosted,
  settleRequests,
  updateRun,
  withdrawRequest,
  type RequestChat,
  type RequestOutcome,
} from './requests.ts';
