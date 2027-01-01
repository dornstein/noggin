/** @public Where a person's IDs can be looked up. */
export type AccountSource = 'git' | 'github' | 'entra';

/** @public One of the IDs a person can work under. */
export interface Person {
  /** `person:<kind>/<ID>`, as saved in noggins. */
  readonly id: string;
  /** What the account is known by: an email address or a login. */
  readonly label?: string;
  /** The person's own name. */
  readonly name?: string;
}

/**
 * @public
 * Where the person's choices are kept. A `SettingsStore` from
 * `@noggin/settings` is one.
 */
export interface IdentityChoices {
  get<K extends IdentityChoice>(id: K, noggin?: string): any;
  set<K extends IdentityChoice>(id: K, value: any, noggin?: string): Promise<unknown>;
}

/** @public `identity.mine` is a `Person[]`. `identity.current` is one ID, for one noggin. */
export type IdentityChoice = 'identity.mine' | 'identity.current';

/** @public What a command printed, or undefined if it couldn't be run or failed. */
export type RunCommand = (
  command: string,
  args: readonly string[],
  options?: { readonly env?: Record<string, string | undefined>; readonly signal?: AbortSignal },
) => Promise<string | undefined>;

/** @public Options for {@link createIdentity}. */
export interface CreateIdentityOptions {
  readonly choices: IdentityChoices;
  /** Runs a command. Defaults to really running it. */
  readonly run?: RunCommand;
  /** Told about problems that don't stop anything, such as not being able to save a choice. */
  readonly onError?: (error: Error) => void;
}

/** @public */
export interface Identity {
  /** Who the person works as in a noggin. The first time, picks one and saves it. */
  current(location: string): Promise<Person>;
  /** The person's IDs from one source. For git, the one for the noggin's folder is first. */
  find(location: string, source: AccountSource, options?: { readonly signal?: AbortSignal }): Promise<readonly Person[]>;
  /**
   * Looks for the person's own IDs among a noggin's. Only looks where nothing
   * of the person's is known yet, and only once.
   */
  recognize(location: string, ids: readonly string[]): Promise<void>;
}

/** @public */
export declare const ACCOUNT_SOURCES: readonly AccountSource[];

/** @public */
export declare function createIdentity(options: CreateIdentityOptions): Identity;
