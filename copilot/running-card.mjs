// The running card for a skill launched from the canvas.
//
// Creating a nested Host Chat takes the Host seconds, so the card goes up
// before the launch starts, under a provisional collaborator id, and is handed
// to the real chat once that exists. From then on it follows the skill's
// request (settings/src/requests.ts).

import { PENDING_COLLABORATOR_PREFIX, identifyRequests, updateRun, withdrawRequest } from '../settings/src/requests.ts';

let launches = 0;

/**
 * Run `launch()` with a running card up from the start. A failed launch takes
 * the card down again, unless its chat has started on it anyway, and rethrows; trouble with the card itself is only logged.
 *
 * @param {object} options
 * @param {() => import('../settings/src/notifications.ts').NotificationStore} options.getStore
 * @param {string} options.nogginUri
 * @param {string} [options.itemKey]
 * @param {string} options.skillName
 * @param {{ collaboratorName?: string, startedForSkill?: boolean }} [options.chat]  What's known about its chat before the launch.
 * @param {string} options.request  Text the launched prompt contains, so its chat can claim the card.
 * @param {(launch: { setRequest: (request: string) => Promise<void> }) => Promise<any>} options.launch
 *   `setRequest` replaces `request` when the prompt turns out to be recorded differently.
 * @param {(result: any) => object | Promise<object>} options.identify The chat a launch result runs in,
 *   as `{ collaboratorId?, collaboratorName?, sessionLink?, isNestedSession?, startedForSkill? }`.
 * @param {Set<string>} [options.sending]  Holds the card's id while the launch is going.
 * @param {() => void} [options.onShown]
 * @param {(message: string) => void} [options.logWarning]
 */
export async function launchWithRunningCard({
  getStore,
  nogginUri,
  itemKey,
  skillName,
  chat = {},
  request,
  launch,
  identify,
  sending = new Set(),
  onShown = () => {},
  logWarning = () => {},
}) {
  launches += 1;
  const provisionalId = `${PENDING_COLLABORATOR_PREFIX}${skillName}-${Date.now()}-${launches}`;
  const guard = async (what, run) => {
    try {
      return await run();
    } catch (error) {
      logWarning(`noggin: couldn't ${what} running indicator: ${error?.message ?? error}`);
      return null;
    }
  };

  let isOver = false;

  // Not awaited before launching, so a slow store can't hold up the skill.
  const posted = guard('post', async () => {
    const card = await getStore().post({
      kind: 'running',
      nogginUri,
      ...(itemKey ? { itemKey } : {}),
      collaboratorId: provisionalId,
      ...chat,
      skillName,
      run: { origin: 'item', phase: 'starting', request },
    });
    onShown();
    return card;
  });

  let result;
  void posted.then((card) => { if (card && !isOver) sending.add(card.id); });
  try {
    result = await launch({
      setRequest: async (next) => {
        const card = await posted;
        if (card) await guard('update', () => updateRun(getStore(), card.id, { request: next }));
      },
    });
  } catch (error) {
    const card = await posted;
    if (card) {
      await guard('clear', () => withdrawRequest(getStore(), card.id));
      sending.delete(card.id);
    }
    throw error;
  } finally {
    isOver = true;
  }

  const card = await posted;
  if (card) {
    await guard('link', async () => {
      await identifyRequests(getStore(), await identify(result), card.id);
      await updateRun(getStore(), card.id, { delivered: true });
    });
    sending.delete(card.id);
  }
  return result;
}
