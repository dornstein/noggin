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

/** Its card goes up before the skill's chat starts. Any later, and nobody would connect it with the menu. */
const CARD_WITHIN_MS = 5_000;

let skillLaunch: { location: string; from: DOMRect; at: number } | null = null;

/** The user is running a skill on a whole noggin, by picking `from` in a menu that's about to close. */
export function noteSkillLaunch(location: string, from: Element): void {
  skillLaunch = { location, from: from.getBoundingClientRect(), at: Date.now() };
}

/** Where in the window the user picked the skill whose card has just turned up on this noggin. Says so once. */
export function takeSkillLaunch(location: string | null): DOMRect | null {
  const launch = skillLaunch;
  if (!launch || launch.location !== location) return null;
  skillLaunch = null;
  return Date.now() - launch.at < CARD_WITHIN_MS ? launch.from : null;
}
