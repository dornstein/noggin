/** @public Stable codes for {@link NogginSettingsError}. */
export type NogginSettingsErrorCode =
  /** The id isn't in the declared settings list. */
  | 'unknown-setting'
  /** The value doesn't have the setting's declared type. */
  | 'invalid-value'
  /** A per-noggin setting was read or written without a noggin. */
  | 'noggin-required'
  /** A global setting was read or written with a noggin. */
  | 'noggin-not-allowed'
  /** The noggin location can't be turned into a settings key. */
  | 'invalid-noggin'
  /** The settings file isn't a noggin settings file this version understands. */
  | 'corrupt-settings'
  /** Reading or writing the settings file failed. */
  | 'settings-io';

/** @public Thrown (and reported) by settings stores. Always has a stable `code`. */
export class NogginSettingsError extends Error {
  readonly code: NogginSettingsErrorCode;

  constructor(code: NogginSettingsErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'NogginSettingsError';
    this.code = code;
  }
}
