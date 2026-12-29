// Whether VS Code is keeping noggin waiting for what it regularly asks (chat
// names and status), for the panel to show. Says nothing while answers come
// quickly.

const QUIET_MS = 1_000;
/** Nobody asks while no panel is showing or the computer sleeps, so a longer gap than this isn't waiting. */
const GAP_MS = 15_000;

/** @param {{ now?: () => number }} [deps] */
export function createVsCodeWait({ now = Date.now } = {}) {
  const listeners = new Set();
  /** When the first question since the last answer was asked. */
  let waitingSince = null;
  let answeredAt = null;
  let failedAt = null;
  let isAsking = false;
  let isShown = false;
  let timer;

  const hasStoppedAsking = () => !isAsking && failedAt !== null && now() - failedAt > GAP_MS;

  const read = () => (isShown && !hasStoppedAsking()
    ? { waitingMs: now() - waitingSince, ageMs: answeredAt === null ? null : now() - answeredAt }
    : null);

  function show(next) {
    clearTimeout(timer);
    if (next === isShown) return;
    isShown = next;
    for (const listener of [...listeners]) listener(read());
  }

  function stopWaiting() {
    waitingSince = null;
    show(false);
  }

  return {
    /** @returns {import('./canvas/panel-requests.ts').VsCodeWait | null} */
    read,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    asked() {
      if (hasStoppedAsking()) stopWaiting();
      isAsking = true;
      if (waitingSince !== null) return;
      waitingSince = now();
      timer = setTimeout(() => show(true), QUIET_MS);
      timer.unref?.();
    },
    answered() {
      isAsking = false;
      answeredAt = now();
      stopWaiting();
    },
    /** Does nothing when it was already answered. */
    failed(error) {
      if (!isAsking) return;
      isAsking = false;
      failedAt = now();
      // There may be no VS Code here to wait for.
      if (error?.code === 'unavailable' && answeredAt === null) stopWaiting();
    },
  };
}
