// TEMPORARY (vscode#351856): what a card shows in place of the way to answer when
// a bug in VS Code would keep the answer from reaching the chat that asked.
// The background, and when and how to take this out, is in
// copilot/refused-replies.mjs.

import type { ReactNode } from 'react';

import { Icon } from '../Icon';

const BUG_URL = 'https://github.com/microsoft/vscode/issues/351856';

export const REFUSED_REPLY = "Can't answer from here: VS Code bug";

/** On a closed card. `children` is the button that opens the chat. */
export function RefusedReplyMark({ children }: { children?: ReactNode }) {
  return (
    <span className="noggin-notif-refused-mark">
      <Icon name="warning" title={REFUSED_REPLY} />
      {children}
    </span>
  );
}

/** On an open card, where the reply box would be. */
export function RefusedReplyNotice({ children }: { children?: ReactNode }) {
  return (
    <div className="noggin-notif-refused" role="note">
      <Icon name="warning" />
      <span className="noggin-notif-refused-text">
        Can't answer from here:{' '}
        <a href={BUG_URL} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>VS Code bug</a>
      </span>
      {children}
    </div>
  );
}
