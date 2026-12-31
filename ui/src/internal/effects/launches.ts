/** How long a new chat can take to turn up on the item it was started from. */
const EXPECTED_WITHIN_MS = 90_000;

const launches = new Map<string, number>();

/** The user is starting a chat from an item. */
export function noteChatLaunch(itemKey: string): void {
  launches.set(itemKey, Date.now());
}

/** Whether a chat that has just turned up on an item was started from there. Says yes once. */
export function takeChatLaunch(itemKey: string): boolean {
  const at = launches.get(itemKey);
  launches.delete(itemKey);
  return at !== undefined && Date.now() - at < EXPECTED_WITHIN_MS;
}
