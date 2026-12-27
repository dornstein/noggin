// VS Code starts a chat's extensions before it has finished registering the
// chat, and can't say which session it's in until then. That usually takes
// under a second, but took nine after a full restart. So until the Host has
// answered once, a failed lookup is asked again instead of being reported.
//
// The asking happens on the side, so nothing that needs the lookup waits for it.

const FIRST_RETRY_MS = 500;
const MAX_RETRY_MS = 3_000;
const PATIENCE_MS = 30_000;

/**
 * @param {{ retry: () => void, now?: () => number }} deps
 */
export function createHostReadiness({ retry, now = Date.now }) {
  let answered = false;
  let firstFailureAt;
  let delay = FIRST_RETRY_MS;
  let timer;
  return {
    answered() {
      answered = true;
      clearTimeout(timer);
      timer = undefined;
    },
    /** @returns {boolean} Whether to report the failure. If not, another lookup is on its way. */
    failed() {
      if (answered) return true;
      firstFailureAt ??= now();
      if (now() - firstFailureAt >= PATIENCE_MS) return true;
      if (!timer) {
        timer = setTimeout(() => {
          timer = undefined;
          retry();
        }, delay);
        timer.unref?.();
        delay = Math.min(delay * 2, MAX_RETRY_MS);
      }
      return false;
    },
  };
}
