// Opens the panel by itself, once, when a chat first works with the noggin.
//
// Not when the chat starts: until then the panel has nothing of this chat's to
// show, and many chats never need it.

/**
 * @param {object} deps
 * @param {() => boolean} deps.isEnabled
 * @param {() => Promise<boolean>} deps.hasOpened whether this chat has ever had the panel open
 * @param {() => Promise<boolean>} deps.isOpen
 * @param {(nogginUri: string) => Promise<void>} deps.open
 * @param {(error: unknown) => void} deps.onError
 */
export function createAutoOpen({ isEnabled, hasOpened, isOpen, open, onError }) {
  let decided = false;
  return {
    /** The chat added or changed an item in this noggin, or put up a card. */
    async itemTouched(nogginUri) {
      if (decided || !isEnabled()) return;
      decided = true;
      try {
        if (await hasOpened() || await isOpen()) return;
        await open(nogginUri);
      } catch (error) {
        onError(error);
      }
    },
  };
}
