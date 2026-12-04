// The declared list of settings. A setting that isn't listed here can't be
// read or written. Each one is either `global` (one value for the machine)
// or `noggin` (one value per noggin, keyed by the noggin's location) —
// never both, and there's no override chain between the two.

/** @public Where a setting's value lives. */
export type SettingKind = 'global' | 'noggin';

/** @public The JSON type of a setting's value. */
export type SettingType = 'boolean' | 'number' | 'string';

/** @public One entry in {@link SETTINGS}. */
export interface SettingDefinition {
  readonly id: string;
  readonly kind: SettingKind;
  readonly type: SettingType;
  readonly default: boolean | number | string;
  readonly description: string;
}

/** @public Every setting noggin knows about, keyed by id. */
export const SETTINGS = {
  'tree.show': {
    id: 'tree.show',
    kind: 'global',
    type: 'string',
    default: 'path',
    description: 'What each tree row shows before its title: \'none\', \'position\', \'path\', or \'key\'.',
  },
  'theme': {
    id: 'theme',
    kind: 'global',
    type: 'string',
    default: 'system',
    description: 'Color theme for hosts that offer a Theme menu: \'system\' (follow the OS), \'light\', or \'dark\'.',
  },
} as const satisfies Record<string, SettingDefinition>;

/** @public A declared setting id. */
export type SettingId = keyof typeof SETTINGS;

type ValueOfType<T extends SettingType> =
  T extends 'boolean' ? boolean : T extends 'number' ? number : string;

/** @public The value type of setting `K`. */
export type SettingValue<K extends SettingId> = ValueOfType<(typeof SETTINGS)[K]['type']>;

/** @public True when `id` is a declared setting. */
export function isSettingId(id: unknown): id is SettingId {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(SETTINGS, id);
}

/** @public True when `value` has the JSON type `type`. */
export function matchesSettingType(type: SettingType, value: unknown): boolean {
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  return typeof value === type;
}
