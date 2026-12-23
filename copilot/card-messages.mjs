// Text exchanged with a chat about its noggin cards.

const REPLY_START = 'Reply from the noggin to "';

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
  const waiting = notifications.filter((n) => n.kind !== 'running');
  if (waiting.length === 0 || needsNoReminder(String(prompt ?? ''))) return '';
  return [
    'Notifications from this chat still waiting for the user in the noggin:',
    ...waiting.map((n) => `- ${n.itemKey ? `item \`${n.itemKey}\`` : 'noggin-level'}: "${n.summary}"`),
    '',
    'They stay up until they\'re dealt with. If this message settles one, clear it with `noggin_notify` (its `itemKey` and `dismiss: true`; add `running: true` if you\'re now working on that item). Leave the others.',
  ].join('\n');
}
