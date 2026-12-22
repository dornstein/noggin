// The "<skill> running" card shown under an item while a canvas-launched skill
// runs.
//
// Creating a nested Host Chat takes the Host seconds, so the card goes up
// before the launch starts, under a provisional collaborator id, and is handed
// to the real chat once that exists. Handing over keeps the card's id and start
// time, so it neither flickers nor restarts its timer.

let launches = 0;

/**
 * Run `launch()` with a running card up from the start. A failed launch takes
 * the card down again and rethrows; trouble with the card itself is only logged.
 *
 * @param {object} options
 * @param {() => import('../settings/src/notifications.ts').NotificationStore} options.getStore
 * @param {string} options.nogginUri
 * @param {string} [options.itemKey]
 * @param {string} options.skillName
 * @param {() => Promise<any>} options.launch
 * @param {(result: any) => object | Promise<object>} options.identify The chat a launch result runs in,
 *   as `{ collaboratorId?, collaboratorName?, sessionLink?, isNestedSession? }`.
 * @param {() => void} [options.onShown]
 * @param {(message: string) => void} [options.logWarning]
 */
export async function launchWithRunningCard({
  getStore,
  nogginUri,
  itemKey,
  skillName,
  launch,
  identify,
  onShown = () => {},
  logWarning = () => {},
}) {
  launches += 1;
  // The store clears `pending-` cards itself when a skill reports back before its launch returns.
  const provisionalId = `agent:copilot/pending-${skillName}-${Date.now()}-${launches}`;
  const guard = async (what, run) => {
    try {
      return await run();
    } catch (error) {
      logWarning(`noggin: couldn't ${what} running indicator: ${error?.message ?? error}`);
      return null;
    }
  };

  // Not awaited before launching, so a slow store can't hold up the skill.
  const posted = guard('post', async () => {
    const card = await getStore().post({
      kind: 'running',
      nogginUri,
      ...(itemKey ? { itemKey } : {}),
      collaboratorId: provisionalId,
      skillName,
      summary: `Running ${skillName}…`,
      allowReply: false,
    });
    onShown();
    return card;
  });

  let result;
  try {
    result = await launch();
  } catch (error) {
    const card = await posted;
    if (card) await guard('clear', () => getStore().dismiss({ id: card.id, kind: 'running' }));
    throw error;
  }

  if (await posted) {
    await guard('link', async () => {
      await getStore().patchIdentity({
        matchCollaboratorIds: [provisionalId],
        ...(await identify(result)),
      });
    });
  }
  return result;
}
