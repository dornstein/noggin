// Text exchanged with a chat about its noggin cards.

import { BUILT_IN_NOTIFICATION_ACTIONS } from '../settings/src/notifications.ts';

const ACTION_DONE = {
  close_item: 'the item is closed',
  archive_session: 'this chat is being archived',
  close_and_archive: 'the item is closed, and this chat is being archived',
};
const REPLY_START = 'Reply from the noggin to "';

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
