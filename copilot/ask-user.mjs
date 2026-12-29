// noggin's replacement for Copilot's built-in `ask_user` tool: the same
// parameters, and the same results, waiting for the user in between. Only where
// the question shows up differs. It's a facade over `noggin_notify`, so the
// question goes up as a card in the noggin; when there's no noggin to show it
// in, it's passed on to the chat's own form unchanged.
//
// Free of the Copilot SDK so it can be unit-tested directly.

import { answerResultText } from './card-messages.mjs';
import { normalizeUri } from './host-state.mjs';

// The built-in tool's definition, word for word (@microsoft/copilot-sdk 2.0.15,
// `askUserVariant: 'elicitation'`, which VS Code uses). Keep it that way: agents
// and skills are written for the built-in.
const string = (description) => ({ type: 'string', description });
const strings = (description) => ({ type: 'array', items: { type: 'string' }, ...(description ? { description } : {}) });
const TITLE = string('Human-readable label for the field.');
const HELP = string('Help text describing the field.');
const SELECTED = 'Default value selected when the form is first shown.';
const POPULATED = 'Default value populated in the input when the form is first shown.';
const field = (type, properties, required, description) => ({
  type: 'object',
  properties: { type, title: TITLE, description: HELP, ...properties },
  required: ['type', ...required],
  additionalProperties: false,
  description,
});
const typed = (value) => ({ type: 'string', const: value });
const titled = (description) => ({
  type: 'array',
  items: {
    type: 'object',
    properties: {
      const: string('Value submitted when this option is selected.'),
      title: string('Display label for this option.'),
    },
    required: ['const', 'title'],
    additionalProperties: false,
  },
  description,
});
const multiSelect = (items, required) => field(typed('array'), {
  items: { type: 'object', properties: items, required, additionalProperties: false, description: 'Schema applied to each item in the array.' },
  default: strings('Default values selected when the form is first shown.'),
}, ['items'], 'Multi-select string field without a minimum or maximum selection count. The user can also add one freeform value outside the listed options.');

export const ASK_USER_DECLARATION = {
  name: 'ask_user',
  title: 'Asking user',
  description: 'Ask the user a question and wait for their response.\nUse this tool when you need to ask the user questions during execution. This allows you to:\n1. Gather user preferences or requirements\n2. Clarify ambiguous instructions\n3. Get decisions on implementation choices as you work\n4. Collect multiple related pieces of information in a single interaction',
  parameters: {
    type: 'object',
    properties: {
      message: string('A message describing what information you need from the user. Be clear and specific.'),
      requestedSchema: {
        type: 'object',
        properties: {
          properties: {
            type: 'object',
            additionalProperties: {
              anyOf: [
                field(typed('string'), {
                  enum: strings('Suggested string values. The user can also provide a freeform answer.'),
                  enumNames: strings('Optional display labels for each suggested value, in the same order as `enum`.'),
                  default: string(SELECTED),
                }, ['enum'], 'Single-select string field with suggested values and a freeform option.'),
                field(typed('string'), {
                  oneOf: titled('Suggested options, each with a value and a display label. The user can also provide a freeform answer.'),
                  default: string(SELECTED),
                }, ['oneOf'], 'Single-select string field with labeled suggestions and a freeform option.'),
                multiSelect({ type: typed('string'), enum: strings('Values shown in the multi-select.') }, ['type', 'enum']),
                multiSelect({ anyOf: titled('Values shown in the multi-select, each with a value and display label.') }, ['anyOf']),
                field(typed('boolean'), { default: { type: 'boolean', description: SELECTED } }, [], 'Yes/no field. The user can also provide a freeform answer, so the response may be a string instead of a boolean.'),
                field(typed('string'), { default: string(POPULATED) }, [], 'Free-text string field without length, pattern, or format restrictions.'),
                field({ type: 'string', enum: ['number', 'integer'], description: 'Numeric-style field to present. The user may still provide freeform text.' }, { default: { type: 'number', description: POPULATED } }, [], 'Numeric-style field without type or range enforcement on the user\'s response.'),
              ],
              description: 'Definition for a single elicitation form field.',
            },
          },
        },
        required: ['properties'],
        additionalProperties: false,
        description: 'A form definition. Field metadata controls presentation but does not constrain the user\'s response.',
      },
    },
    required: ['message', 'requestedSchema'],
  },
  // Only where the built-in tool is on. Older runtimes know just the first flag.
  overridesBuiltInTool: true,
  onlyOverridesBuiltInTool: true,
  skipPermission: true,
};

const UNAVAILABLE = 'The user is not available to respond and will review your work later. Work autonomously and make good decisions. If the request is genuinely ambiguous or unresolvable, stop and call task_complete summarizing the ambiguity rather than proceeding on an unfounded assumption.';

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const failure = (message) => ({ textResultForLlm: message, resultType: 'failure', error: message });

const listed = (values, names) => values.map((value, i) => ({ value, ...(names?.[i] && names[i] !== value ? { label: names[i] } : {}) }));
const consts = (options) => options.map((o) => ({ value: o?.const, ...(o?.title && o.title !== o.const ? { label: o.title } : {}) }));

function optionsOf(schema) {
  if (Array.isArray(schema?.enum)) return listed(schema.enum, schema.enumNames);
  const titledOptions = schema?.oneOf ?? schema?.anyOf;
  return Array.isArray(titledOptions) ? consts(titledOptions) : [];
}

/** One property of the form definition as a `noggin_notify` field. */
function fieldFrom([name, property]) {
  const schema = isObject(property) ? property : {};
  const isList = schema.type === 'array';
  const options = optionsOf(isList ? schema.items : schema).filter((o) => typeof o.value === 'string');
  const type = options.length > 0
    ? (isList ? 'multiselect' : 'select')
    : ({ boolean: 'boolean', number: 'number', integer: 'number' }[schema.type] ?? 'text');
  return {
    name,
    type,
    ...(schema.title ? { label: schema.title } : {}),
    ...(schema.description ? { description: schema.description } : {}),
    ...(options.length > 0 ? { options } : {}),
    ...(schema.default !== undefined ? { default: schema.default } : {}),
  };
}

/** A card's headline is one line of plain text, and its body is Markdown. */
function splitMessage(message) {
  const [first, ...rest] = message.trim().split(/\r?\n/);
  const summary = first
    .replace(/^\s*(?:#{1,6}|[-*>])\s+/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`)(.+?)\1/g, '$2')
    .trim();
  // The body keeps what the headline can't show.
  const body = (/\]\([^)]*\)/.test(first) ? message : rest.join('\n')).trim();
  return { summary: summary || first.trim(), ...(body ? { body } : {}) };
}

/** What `noggin_notify` is called with for an `ask_user` call. */
export function notificationFrom({ message, requestedSchema }) {
  const fields = Object.entries(requestedSchema.properties).map(fieldFrom);
  return {
    ...splitMessage(message),
    ...(fields.length > 0 ? { fields } : { choices: [{ label: 'OK', primary: true }] }),
    wait: true,
  };
}

/**
 * @param {object} deps
 * @param {() => boolean} deps.isEnabled  The `agent.replaceAskUser` setting.
 * @param {() => Promise<boolean>} deps.isAutopilot
 * @param {() => Promise<string | null>} deps.getOpenNoggin  URI of the noggin this chat shows, or would if its panel were open.
 * @param {() => { nogginUri: string, itemKey?: string } | null} deps.getWorkingItem  The item this chat is shown as working on. Asked after `getOpenNoggin`, which finds out which chat this is; so is `isNestedChat`.
 * @param {() => boolean} deps.isNestedChat
 * @param {() => Promise<boolean>} deps.isCanvasOpen  Whether the user has the panel, if only behind another tab.
 * @param {(uri: string) => Promise<boolean>} deps.openCanvas  False if it couldn't.
 * @param {(input: object, invocation: object) => Promise<string | object>} deps.notify  The `noggin_notify` tool's handler.
 * @param {(request: object) => Promise<{ action: string, content?: Record<string, unknown> }>} deps.openForm
 */
export function createAskUserTool({
  isEnabled,
  isAutopilot,
  getOpenNoggin,
  getWorkingItem,
  isNestedChat,
  isCanvasOpen,
  openCanvas,
  notify,
  openForm,
}) {
  let showing = null;
  /** Shared by questions asked together, so one can't reopen the panel another has just opened. */
  function showCanvas(noggin) {
    showing ??= (async () => await isCanvasOpen() || await openCanvas(noggin))().finally(() => { showing = null; });
    return showing;
  }

  /** Where in a noggin to ask, or null when it has to be the chat's own form. */
  async function findPlace() {
    if (!isEnabled()) return null;
    // Nobody is there to answer, and the Host answers its own form for them.
    if (await isAutopilot().catch(() => false)) return null;
    const open = await getOpenNoggin();
    const working = getWorkingItem();
    // The user follows a nested chat from the noggin it was started in, which is open in another chat.
    const noggin = isNestedChat() ? working?.nogginUri ?? open : open;
    if (!noggin) return null;
    if (!isNestedChat() && !await showCanvas(noggin)) return null;
    const isThere = working?.itemKey && normalizeUri(working.nogginUri) === normalizeUri(noggin);
    return { noggin, ...(isThere ? { itemKey: working.itemKey } : {}) };
  }

  async function askInForm({ message, requestedSchema }) {
    let response;
    try {
      response = await openForm({ message, requestedSchema: { type: 'object', ...requestedSchema } });
    } catch (error) {
      return failure(`Couldn't show the user the question (${error?.message ?? error}). Ask it in your reply instead, and end your turn.`);
    }
    if (response?.action === 'accept') return answerResultText({ values: response.content });
    return response?.action === 'decline' ? UNAVAILABLE : 'User cancelled the request.';
  }

  return {
    ...ASK_USER_DECLARATION,
    handler: async (args, invocation) => {
      if (typeof args?.message !== 'string') return failure('Invalid input: "message": Required');
      if (!isObject(args.requestedSchema?.properties)) return failure('Invalid input: "requestedSchema": Required, with the form\'s fields in "properties"');
      const place = args.message.trim() ? await findPlace().catch(() => null) : null;
      if (!place) return askInForm(args);
      const result = await notify({ ...place, ...notificationFrom(args) }, invocation);
      // It never went up, so the user hasn't seen it yet.
      return typeof result === 'string' ? result : askInForm(args);
    },
  };
}

/**
 * Join the session with `askUser` among the tools, or without it when it can't
 * be registered. Another extension may have replaced the tool already, and
 * that fails the whole join, which would take the rest of noggin with it.
 *
 * @template T
 * @param {(extraTools: object[]) => Promise<T>} join
 * @param {object} askUser
 * @param {(message: string) => void} log
 * @returns {Promise<T>}
 */
export async function joinWithAskUser(join, askUser, log) {
  try {
    return await join([askUser]);
  } catch (error) {
    const reason = String(error?.message ?? error);
    if (!reason.includes(askUser.name)) throw error;
    log(`noggin: couldn't replace ask_user, so questions stay in the chat: ${reason}`);
    return join([]);
  }
}
