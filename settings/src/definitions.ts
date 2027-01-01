// The declared list of settings. A setting that isn't listed here can't be
// read or written. Each one is either `global` (one value for the machine)
// or `noggin` (one value per noggin, keyed by the noggin's location) —
// never both, and there's no override chain between the two.

/** @public Where a setting's value lives. */
export type SettingKind = 'global' | 'noggin';

/** @public Scope of a custom noggin skill record stored in settings. */
export type SkillSettingScope = 'noggin' | 'item' | 'both';

/** @public Which items a custom skill is offered on. A condition left out doesn't matter; every condition given must match. */
export interface SkillSettingAppliesTo {
  readonly status?: readonly ('draft' | 'pending' | 'in_progress' | 'done')[];
  readonly waiting?: boolean;
  readonly paused?: boolean;
  readonly archived?: boolean;
}

/** @public One custom skill stored in the `agent.skills` global setting. */
export interface SkillSettingRecord {
  readonly name: string;
  readonly description: string;
  readonly scope: SkillSettingScope;
  readonly appliesTo?: SkillSettingAppliesTo;
  readonly body: string;
}

/** @public One of the IDs a person can work under, in the `identity.mine` setting. */
export interface PersonSettingRecord {
  /** `person:<kind>/<ID>`, as saved in noggins. */
  readonly id: string;
  /** What the account is known by: an email address or a login. */
  readonly label?: string;
  /** The person's own name. */
  readonly name?: string;
}

/** @public The JSON type of a setting's value. */
export type SettingType = 'boolean' | 'number' | 'string' | 'string[]' | 'skill[]' | 'person[]';

/** @public One entry in {@link SETTINGS}. */
export interface SettingDefinition {
  readonly id: string;
  readonly kind: SettingKind;
  readonly type: SettingType;
  readonly default: boolean | number | string | readonly string[] | readonly SkillSettingRecord[] | readonly PersonSettingRecord[];
  readonly description: string;
}

/** @public Every setting noggin knows about, keyed by id. */
export const SETTINGS = {
  'item.titlePrefix': {
    id: 'item.titlePrefix',
    kind: 'noggin',
    type: 'string',
    default: 'path',
    description: 'Prefix shown before each item title across views and chat summaries: \'none\', \'position\', \'path\', or \'key\'.',
  },
  'tree.hiddenStates': {
    id: 'tree.hiddenStates',
    kind: 'noggin',
    type: 'string[]',
    default: ['archived'],
    description: 'Item states the tree hides: any of \'draft\', \'ready\', \'in_progress\', \'done\', \'paused\', \'waiting\', \'archived\' (paused and archived hide their whole branch; waiting hides unstarted descendants).',
  },
  'tree.autoFold': {
    id: 'tree.autoFold',
    kind: 'noggin',
    type: 'boolean',
    default: false,
    description: 'Automatically collapse paused/archived branches, waiting branches without active work, and uniform draft or done branches.',
  },
  'tree.view': {
    id: 'tree.view',
    kind: 'noggin',
    type: 'string',
    default: 'natural',
    description: 'How the tree lays out items: \'orient\' (orientation summary), \'natural\' (the noggin\'s own outline), \'flow\' (grouped by state), or \'timeline\' (recently observed changes).',
  },
  'tree.stateColoredTitles': {
    id: 'tree.stateColoredTitles',
    kind: 'global',
    type: 'boolean',
    default: true,
    description: 'Whether each tree row\'s title takes its state icon\'s color.',
  },
  'tree.wordWrap': {
    id: 'tree.wordWrap',
    kind: 'global',
    type: 'boolean',
    default: false,
    description: 'Wrap long item titles onto multiple lines instead of clipping them.',
  },
  'item.recentCommands': {
    id: 'item.recentCommands',
    kind: 'global',
    type: 'string[]',
    default: [],
    description: 'Item card: recently used actions, newest first (used to recommend actions).',
  },
  'menus.pinned': {
    id: 'menus.pinned',
    kind: 'global',
    type: 'string[]',
    default: [],
    description: 'Submenus kept open inside their menu.',
  },
  'quickAdd.action': {
    id: 'quickAdd.action',
    kind: 'global',
    type: 'string',
    default: 'add',
    description: 'What the quick add button does, remembered from its menu: \'add\', \'child\', \'peer\', \'new-session\', or \'skill:<name>\'.',
  },
  'quickAdd.collapsed': {
    id: 'quickAdd.collapsed',
    kind: 'global',
    type: 'boolean',
    default: false,
    description: 'Show quick add as a "+" while it isn\'t in use.',
  },
  'skills.runIn': {
    id: 'skills.runIn',
    kind: 'global',
    type: 'string',
    default: 'nested',
    description: 'Where skills run when you click them: \'nested\' (a new chat nested under this one) or \'chat\' (the current chat).',
  },
  'ui.ignoreReducedMotion': {
    id: 'ui.ignoreReducedMotion',
    kind: 'global',
    type: 'boolean',
    default: false,
    description: 'Keep noggin animations running even when the OS or RDP reports prefers-reduced-motion.',
  },
  'ui.animations': {
    id: 'ui.animations',
    kind: 'global',
    type: 'string',
    default: 'neuron',
    description: 'How noggin shows what just changed: \'off\', \'simple\', \'neuron\', \'cell\', or \'droplet\'. The last three use \'simple\' where WebGL 2 isn\'t available.',
  },
  'theme': {
    id: 'theme',
    kind: 'global',
    type: 'string',
    default: 'system',
    description: 'Color theme for hosts that offer a Theme menu: \'system\' (follow the OS), \'light\', or \'dark\'.',
  },
  'panes.autoCollapseOnOpen': {
    id: 'panes.autoCollapseOnOpen',
    kind: 'global',
    type: 'boolean',
    default: true,
    description: 'Collapse other expanded noggin panes when opening a noggin.',
  },
  'noggin.openInNewChats': {
    id: 'noggin.openInNewChats',
    kind: 'global',
    type: 'boolean',
    default: true,
    description: 'The first time a new chat adds or changes an item, open the noggin next to it, showing only that chat\'s items.',
  },
  'recents': {
    id: 'recents',
    kind: 'global',
    type: 'string[]',
    default: [],
    description: 'Recently opened noggin URIs, most recent first, shared across hosts on this machine.',
  },
  'agentTodos.enabled': {
    id: 'agentTodos.enabled',
    kind: 'global',
    type: 'boolean',
    default: true,
    description: 'Whether the Agent todos panel is shown.',
  },
  'agentTodos.open': {
    id: 'agentTodos.open',
    kind: 'global',
    type: 'boolean',
    default: true,
    description: 'Whether the Agent todos panel is expanded.',
  },
  'agentTodos.hiddenStatuses': {
    id: 'agentTodos.hiddenStatuses',
    kind: 'global',
    type: 'string[]',
    default: [],
    description: 'Statuses the Agent todos panel filters out: any of \'ready\', \'in_progress\', \'done\', \'paused\', \'waiting\', \'unknown\'.',
  },
  'demos.enabled': {
    id: 'demos.enabled',
    kind: 'global',
    type: 'boolean',
    default: false,
    description: 'Show a bar at the bottom for playing short demos of how noggin works.',
  },
  'agent.instructions': {
    id: 'agent.instructions',
    kind: 'global',
    type: 'string',
    default: '',
    description: 'Your instructions (markdown) for how agents keep all your noggins up to date. Each noggin can add its own on top.',
  },
  'agent.skills': {
    id: 'agent.skills',
    kind: 'global',
    type: 'skill[]',
    default: [] as readonly SkillSettingRecord[],
    description: 'Your custom noggin skills available across all your noggins on this machine.',
  },
  'agent.sessionStartContext': {
    id: 'agent.sessionStartContext',
    kind: 'global',
    type: 'boolean',
    default: true,
    description: 'At the start of a chat, give the agent the noggin protocol, your and the noggin\'s instructions, and which noggin file is in use.',
  },
  'agent.promptContext': {
    id: 'agent.promptContext',
    kind: 'global',
    type: 'boolean',
    default: true,
    description: 'With each prompt, list the open items this chat changed last. From the second message on, if the chat hasn\'t worked on any item, remind the agent to start or add one. Also give the agent the full context again when it hasn\'t had it yet, after a compaction, or when the instructions change.',
  },
  'agent.midTurnNudge': {
    id: 'agent.midTurnNudge',
    kind: 'global',
    type: 'boolean',
    default: true,
    description: 'Mid-turn, remind the agent to update the noggin when its todo list changes or once per turn after file edits while the noggin has not changed.',
  },
  'agent.progressReminder': {
    id: 'agent.progressReminder',
    kind: 'global',
    type: 'boolean',
    default: true,
    description: 'While the noggin shows an agent as working, remind the agent to post a one-line status when it hasn\'t said what it\'s doing soon after starting, or hasn\'t posted for about two minutes.',
  },
  'agent.stopCheck': {
    id: 'agent.stopCheck',
    kind: 'global',
    type: 'boolean',
    default: false,
    description: 'When a turn that edited files ends without changing the noggin, send the agent back once to reconcile it. Costs an extra model turn. In apps that collapse finished replies, the follow-up turn can fold the agent\'s real answer behind the collapsed steps.',
  },
  'agent.nextPromptReminder': {
    id: 'agent.nextPromptReminder',
    kind: 'global',
    type: 'boolean',
    default: false,
    description: 'When the previous turn did work without changing the noggin, remind the agent to reconcile it before the new request.',
  },
  'agent.changeSummary': {
    id: 'agent.changeSummary',
    kind: 'global',
    type: 'boolean',
    default: true,
    description: 'Keep the protocol rule that a reply which changed the noggin ends with a one-line summary of the changes.',
  },
  'agent.subagentContext': {
    id: 'agent.subagentContext',
    kind: 'global',
    type: 'boolean',
    default: false,
    description: 'Give helper agents the same noggin context as the main agent.',
  },
  'agent.replaceAskUser': {
    id: 'agent.replaceAskUser',
    kind: 'global',
    type: 'boolean',
    default: true,
    description: 'When an agent asks you a question, show it as a card in the noggin instead of a form in the chat. The agent waits for your answer either way. You still get the form when there\'s no noggin to show it in. Turning this on applies to new chats.',
  },
  'identity.current': {
    id: 'identity.current',
    kind: 'noggin',
    type: 'string',
    default: '',
    description: 'Which of your IDs you work under in this noggin. Chosen for you the first time it\'s needed.',
  },
  'identity.mine': {
    id: 'identity.mine',
    kind: 'global',
    type: 'person[]',
    default: [] as readonly PersonSettingRecord[],
    description: 'IDs known to be yours: found on this computer, or typed in. Changes made under any of them are shown as yours.',
  },
  'identity.unnamedIsOther': {
    id: 'identity.unnamedIsOther',
    kind: 'noggin',
    type: 'boolean',
    default: false,
    description: 'The changes saved in this noggin as \'user\', before noggin could tell people apart, are someone else\'s.',
  },
} as const satisfies Record<string, SettingDefinition>;

/** @public A declared setting id. */
export type SettingId = keyof typeof SETTINGS;

type ValueOfType<T extends SettingType> =
  T extends 'boolean' ? boolean
    : T extends 'number' ? number
      : T extends 'string[]' ? readonly string[]
        : T extends 'skill[]' ? readonly SkillSettingRecord[]
          : T extends 'person[]' ? readonly PersonSettingRecord[]
            : string;

/** @public The value type of setting `K`. */
export type SettingValue<K extends SettingId> = ValueOfType<(typeof SETTINGS)[K]['type']>;

/** @public True when `id` is a declared setting. */
export function isSettingId(id: unknown): id is SettingId {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(SETTINGS, id);
}

const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKILL_LINE_BREAK_RE = /[\r\n]/;

const APPLIES_TO_STATUSES = ['draft', 'pending', 'in_progress', 'done'];
const APPLIES_TO_FLAGS = ['waiting', 'paused', 'archived'];

function isSkillAppliesTo(value: unknown): value is SkillSettingAppliesTo {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(([key, v]) => (key === 'status'
    ? Array.isArray(v) && v.length > 0 && v.every((s) => APPLIES_TO_STATUSES.includes(s))
    : APPLIES_TO_FLAGS.includes(key) && typeof v === 'boolean'));
}

function isSkillRecord(value: unknown): value is SkillSettingRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (typeof v.name !== 'string' || v.name.length < 1 || v.name.length > 64 || !SKILL_NAME_RE.test(v.name)) return false;
  if (typeof v.description !== 'string' || SKILL_LINE_BREAK_RE.test(v.description)) return false;
  if (v.scope !== 'noggin' && v.scope !== 'item' && v.scope !== 'both') return false;
  if (typeof v.body !== 'string' || !v.body.trim()) return false;
  if (v.appliesTo !== undefined && (v.scope === 'noggin' || !isSkillAppliesTo(v.appliesTo))) return false;
  return true;
}

function isPersonRecord(value: unknown): value is PersonSettingRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { id, label, name } = value as Record<string, unknown>;
  return typeof id === 'string' && /^person:[a-z]+\/\S+$/.test(id)
    && [label, name].every((text) => text === undefined || typeof text === 'string');
}

/** @public True when `value` has the JSON type `type`. */
export function matchesSettingType(type: SettingType, value: unknown): boolean {
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'string[]') return Array.isArray(value) && value.every((v) => typeof v === 'string');
  if (type === 'skill[]') {
    if (!Array.isArray(value)) return false;
    const seen = new Set<string>();
    for (const v of value) {
      if (!isSkillRecord(v)) return false;
      const key = v.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
    }
    return true;
  }
  if (type === 'person[]') {
    return Array.isArray(value) && value.every(isPersonRecord) && new Set(value.map((v) => v.id)).size === value.length;
  }
  return typeof value === type;
}

function sameEntry(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameEntry(v, b[i]));
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const ao = a as Record<string, unknown>;
    const bo = b as Record<string, unknown>;
    const aKeys = Object.keys(ao);
    const bKeys = Object.keys(bo);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((k) => Object.prototype.hasOwnProperty.call(bo, k) && sameEntry(ao[k], bo[k]));
  }
  return false;
}

/** @public True when two setting values are equal; lists compare element by element. */
export function sameSettingValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameEntry(v, b[i]));
  }
  return Object.is(a, b);
}
