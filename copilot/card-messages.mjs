// Text exchanged with a chat about its noggin cards.

import { BUILT_IN_NOTIFICATION_ACTIONS, isSameNotificationScope } from '../settings/src/notifications.ts';
import { isEndingOf, isFor, isWorkOf } from '../settings/src/requests.ts';

/** How long a running card can go without an update before the agent is reminded. */
export const PROGRESS_INTERVAL_MS = 2 * 60_000;
/** The same, for a card that doesn't say anything about the work yet. */
export const FIRST_STATUS_MS = 20_000;

const ACTION_DONE = {
  close_item: 'the item is closed',
  archive_session: 'this chat is being archived',
  close_and_archive: 'the item is closed, and this chat is being archived',
};
const REPLY_START = 'Reply from the noggin to "';
const OWN_WORDS = 'You: ';

/** What a reply's card says until the agent posts a status: the user's own answer. */
export const replyCardSummary = (text) => `${OWN_WORDS}${text}`;
const hasStatus = ({ summary }) => Boolean(summary) && !summary.startsWith(OWN_WORDS);

const valueText = (value) => (Array.isArray(value) ? value.join(', ') : String(value));

/** An answer as the user's message: one line per question if there were several, then anything they typed besides. */
export function answerMessageText({ values = {}, text }) {
  const answered = Object.entries(values);
  const lines = answered.length === 1
    ? valueText(answered[0][1])
    : answered.map(([name, value]) => `${name}: ${valueText(value)}`).join('\n');
  return [lines, text].filter(Boolean).join('\n\n') || 'Left everything unanswered.';
}

/** An answer as the result of the call that waited for it, in the words of Copilot's own `ask_user`. */
export function answerResultText({ values, text, action }) {
  if (action) return `The user clicked "${BUILT_IN_NOTIFICATION_ACTIONS[action].label}" instead of answering. That's done: ${ACTION_DONE[action]}.`;
  const answered = Object.entries(values ?? {});
  if (answered.length === 0) return text ? `User responded: ${text}` : 'User accepted but provided no values.';
  const lines = answered.length === 1
    ? valueText(answered[0][1])
    : answered.map(([name, value]) => `${name}=${valueText(value)}`).join(', ');
  return `User responded: ${lines}${text ? `\n\nThe user added: ${text}` : ''}`;
}

/** The message a card reply is delivered as. Names the question, since a chat can have several waiting. */
export function cardReplyMessage({ summary, itemKey, text }) {
  return `${REPLY_START}${summary}"${itemKey ? ` (item \`${itemKey}\`)` : ''}:\n\n${text}`;
}

const FIRST_STATUS = 'one line on what you\'re looking into or about to do, specific to this request ("Checking which of the 6 open sub-items still need a decision", not "Starting" or "Running the plan skill")';

const runningCall = ({ nogginUri, itemKey, skillName }) => `\`noggin_notify\` with ${[
  ...(nogginUri ? [`\`noggin: "${nogginUri}"\``] : []),
  ...(itemKey ? [`\`itemKey: "${itemKey}"\``] : []),
  '`running: true`',
  ...(skillName ? [`\`skill: "${skillName}"\``] : []),
].join(', ')}, and \`summary\`${itemKey ? '' : skillName ? ' (plus `itemKey` if this is about one item)' : ' (no `itemKey`)'}`;

/** Which card to update. It already knows its skill. */
const cardOf = ({ nogginUri, itemKey }) => ({ nogginUri, itemKey });

/**
 * Asks the agent to say what it's doing from the start, and how it's getting on
 * during longer work. `skillName` is for a run that has no card yet.
 */
export function progressRequest(target) {
  return `Keep the user posted on the card that shows you're working. Alongside your very first tool call, however short the work, call ${runningCall(target)}: ${FIRST_STATUS}. Update it as soon as you know what the work really involves, when you move to a new phase, and at least about every two minutes: what's done and what you're doing now. These calls are quiet, so make them alongside your other calls instead of stopping for them.`;
}

/** The same, for a message that's a reply to one of this chat's cards. '' for any other. */
export function cardReplyGuidance(prompt, notifications) {
  if (!prompt.startsWith(REPLY_START)) return '';
  const card = notifications.find((n) => (n.kind === 'running' && isFor(n, prompt)) || isEndingOf(n, prompt));
  return card ? progressRequest(cardOf(card)) : '';
}

/**
 * Tells the agent when the card showing its work is overdue for an update,
 * which is sooner when it hasn't said anything about the work yet.
 * A card's `updatedAt` moves when its work starts, when the agent posts
 * progress, and when the chat stops waiting for the user.
 *
 * @param {object} deps
 * @param {() => Pick<import('../settings/src/notifications.ts').NotificationStore, 'list'>} deps.getStore
 * @param {() => import('../settings/src/requests.ts').RequestChat | null} deps.getChat
 * @param {() => readonly string[]} [deps.getOtherIds]  Cards for the chat's other requests, which the agent isn't on.
 * @param {() => number} [deps.now]
 * @returns {() => string} the reminder, or '' when none is due
 */
export function createProgressReminder({ getStore, getChat, getOtherIds = () => [], now = Date.now }) {
  let reminded = { id: '', at: 0 };
  return () => {
    const time = now();
    const chat = getChat();
    if (!chat) return '';
    const all = getStore().list();
    const otherIds = getOtherIds();
    // A question the agent is waiting on shows instead of the card.
    const isAsking = (card) => all.some((n) => n.wait && isSameNotificationScope(n, card));
    const cards = all.filter((n) => isWorkOf(n, chat) && !otherIds.includes(n.id)
      && !n.run?.hidden && n.run?.phase !== 'blocked' && !isAsking(n));
    if (cards.length === 0) return '';
    const latest = cards.reduce((a, b) => (Date.parse(b.updatedAt) > Date.parse(a.updatedAt) ? b : a));
    const wasReminded = reminded.id === latest.id;
    const needsFirst = !hasStatus(latest);
    const since = Math.max(Date.parse(latest.updatedAt), wasReminded ? reminded.at : 0);
    if (time - since < (needsFirst && !wasReminded ? FIRST_STATUS_MS : PROGRESS_INTERVAL_MS)) return '';
    reminded = { id: latest.id, at: time };
    if (needsFirst) {
      return `noggin: the card showing your work doesn't say what you're doing yet. Unless you've just posted that, alongside your next tool call, call ${runningCall(cardOf(latest))}: ${FIRST_STATUS}. Skip it if you're about to finish.`;
    }
    return `noggin: the user hasn't had a progress update on this work for over two minutes. Alongside your next tool call, call ${runningCall(cardOf(latest))}, one line on what's done and what you're doing now. Skip it if you're about to finish.`;
  };
}

/** True for messages that already say which card they answer, and for the runtime's own notices. */
const needsNoReminder = (prompt) => prompt.startsWith(REPLY_START) || prompt.trimStart().startsWith('<system_notification>');

/**
 * Tells the agent which of its notifications are still up when the user types
 * something, so it can clear the ones that settles. '' when there's nothing to say.
 */
export function waitingCardsReminder(prompt, notifications) {
  // One that a call is waiting on is that call's business.
  const waiting = notifications.filter((n) => n.kind !== 'running' && !n.wait);
  if (waiting.length === 0 || needsNoReminder(String(prompt ?? ''))) return '';
  return [
    'Notifications from this chat still waiting for the user in the noggin:',
    ...waiting.map((n) => `- ${n.itemKey ? `item \`${n.itemKey}\`` : 'noggin-level'}: "${n.summary}"`),
    '',
    'They stay up until they\'re dealt with. If this message settles one, clear it with `noggin_notify` (its `itemKey` and `dismiss: true`; add `running: true` if you\'re now working on that item). Leave the others.',
  ].join('\n');
}
